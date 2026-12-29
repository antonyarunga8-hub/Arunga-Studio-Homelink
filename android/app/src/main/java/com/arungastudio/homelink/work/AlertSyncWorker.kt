package com.arungastudio.homelink.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.hilt.work.HiltWorker
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.arungastudio.homelink.MainActivity
import com.arungastudio.homelink.R
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.NotificationDto
import com.arungastudio.homelink.data.auth.SessionManager
import com.arungastudio.homelink.data.repo.Prefs
import com.arungastudio.homelink.data.repo.Repository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.util.concurrent.TimeUnit

/**
 * Checks for new Home Link alerts about every 15 minutes (the shortest
 * interval Android allows for periodic work; the OS may defer it further to
 * save battery). This is polling, not push: push delivery needs Firebase Cloud
 * Messaging credentials that this project does not have yet.
 */
@HiltWorker
class AlertSyncWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val repo: Repository,
    private val session: SessionManager,
    private val prefs: Prefs,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        if (!prefs.backgroundAlerts || !session.hasRefreshToken) return Result.success()
        if (session.accessToken == null && session.refresh(null) != SessionManager.RefreshOutcome.Refreshed) return Result.retry()
        val list = try {
            repo.unreadNotifications()
        } catch (e: ApiException) {
            return if (e.code == "offline") Result.retry() else Result.success()
        }
        val since = prefs.lastAlertedAt
        val fresh = newAlerts(list.items, since)
        if (since == null) {
            // First run: only remember where we are; don't flood old alerts. "" sorts before every
            // date, so the first alert after an empty start is still shown.
            prefs.lastAlertedAt = list.items.maxOfOrNull { it.createdAt } ?: ""
            return Result.success()
        }
        if (fresh.isEmpty()) return Result.success()
        if (canNotify(applicationContext)) {
            ensureChannel(applicationContext)
            fresh.takeLast(5).forEach { n ->
                val intent = Intent(applicationContext, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("homelink://h/${n.householdId}/notifications")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val pending = PendingIntent.getActivity(applicationContext, n.id.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_launcher_foreground)
                    .setContentTitle(n.title)
                    .setContentText(n.body)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(n.body))
                    .setPriority(if (n.severity == "critical") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
                    .setContentIntent(pending)
                    .setAutoCancel(true)
                    .build()
                try {
                    NotificationManagerCompat.from(applicationContext).notify(n.id.hashCode(), notification)
                } catch (_: SecurityException) {
                    // Permission revoked between the check and the call.
                }
            }
        }
        prefs.lastAlertedAt = fresh.last().createdAt
        return Result.success()
    }

    companion object {
        /** Alerts newer than the last one shown, oldest first; none on the first run. */
        fun newAlerts(items: List<NotificationDto>, since: String?): List<NotificationDto> =
            if (since == null) emptyList() else items.filter { it.createdAt > since }.sortedBy { it.createdAt }

        const val CHANNEL_ID = "network_alerts"
        private const val WORK_NAME = "homelink-alert-sync"

        fun canNotify(context: Context): Boolean =
            Build.VERSION.SDK_INT < 33 ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        fun ensureChannel(context: Context) {
            val channel = NotificationChannel(CHANNEL_ID, context.getString(R.string.alerts_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
            channel.description = context.getString(R.string.alerts_channel_description)
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }

        fun schedule(context: Context, enabled: Boolean) {
            val wm = WorkManager.getInstance(context)
            if (!enabled) {
                wm.cancelUniqueWork(WORK_NAME)
                return
            }
            val request = PeriodicWorkRequestBuilder<AlertSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build())
                .build()
            wm.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
