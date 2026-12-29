package com.arungastudio.homelink.data.repo

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/** Non-secret app preferences. */
@Singleton
class Prefs @Inject constructor(@ApplicationContext context: Context) {
    private val p = context.getSharedPreferences("homelink_prefs", Context.MODE_PRIVATE)

    var lastHouseholdId: String?
        get() = p.getString("last_household", null)
        set(v) = p.edit().putString("last_household", v).apply()

    var biometricLock: Boolean
        get() = p.getBoolean("biometric_lock", false)
        set(v) = p.edit().putBoolean("biometric_lock", v).apply()

    var backgroundAlerts: Boolean
        get() = p.getBoolean("background_alerts", false)
        // Turning alerts on again starts fresh instead of repeating what was missed.
        set(v) = p.edit().putBoolean("background_alerts", v).remove("last_alerted_at").apply()

    /** createdAt of the newest notification already shown as a system alert. */
    var lastAlertedAt: String?
        get() = p.getString("last_alerted_at", null)
        set(v) = p.edit().putString("last_alerted_at", v).apply()

    /** "system", "light" or "dark". */
    var theme: String
        get() = p.getString("theme", "system") ?: "system"
        set(v) = p.edit().putString("theme", v).apply()

    fun clearAccountState() {
        p.edit().remove("last_household").remove("last_alerted_at").putBoolean("background_alerts", false).apply()
    }
}
