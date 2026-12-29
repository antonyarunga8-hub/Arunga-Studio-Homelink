package com.arungastudio.homelink.data.repo

import com.arungastudio.homelink.data.api.*
import com.arungastudio.homelink.data.auth.SessionManager
import com.arungastudio.homelink.data.db.CacheDao
import com.arungastudio.homelink.data.db.CachedResponse
import com.arungastudio.homelink.data.auth.SessionState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import java.io.OutputStream
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/** Data plus, when it came from the offline cache, when it was saved. */
data class Loaded<T>(val data: T, val cachedAt: Long? = null)

@Singleton
class Repository @Inject constructor(
    private val api: HomeLinkApi,
    private val session: SessionManager,
    private val cache: CacheDao,
) {
    private suspend fun <T> call(block: suspend () -> T): T = try {
        block()
    } catch (e: Throwable) {
        if (e is kotlinx.coroutines.CancellationException) throw e
        throw e.toApiException()
    }

    /** Network first; on a connection failure falls back to the last saved copy. */
    private suspend fun <T> cached(key: String, serializer: KSerializer<T>, block: suspend () -> T): Loaded<T> {
        return try {
            val fresh = call(block)
            // Signed out while this was loading: leave nothing behind for the next person.
            if (session.state.value !is SessionState.SignedOut) {
                cache.put(CachedResponse(key, HomeLinkJson.encodeToString(serializer, fresh), System.currentTimeMillis()))
            }
            Loaded(fresh)
        } catch (e: ApiException) {
            if (e.code != "offline") throw e
            val saved = cache.get(key) ?: throw e
            Loaded(HomeLinkJson.decodeFromString(serializer, saved.json), saved.savedAt)
        }
    }

    /* ---------- Auth ---------- */
    suspend fun login(email: String, password: String) = call { api.login(LoginRequest(email.trim(), password)) }.also(session::onAuthenticated)
    suspend fun register(name: String, email: String, password: String) =
        call { api.register(RegisterRequest(email.trim(), password, name.trim())) }.also(session::onAuthenticated)
    suspend fun requestPasswordReset(email: String) = call { api.requestPasswordReset(EmailRequest(email.trim())).requireSuccess() }

    suspend fun signOut() {
        val token = session.clear()
        cache.clear()
        if (token != null) runCatching { api.logout(RefreshRequest(token)) }
    }

    /** Forgets saved data after a session ended without the user signing out. */
    suspend fun clearCache() = cache.clear()

    suspend fun signOutEverywhere() {
        call { api.revokeAllSessions().requireSuccess() }
        session.clear()
        cache.clear()
    }

    suspend fun refreshUser() = call { api.me() }.also { session.updateUser(it.user) }.user
    suspend fun updateProfile(name: String) = call { api.updateProfile(ProfileUpdate(name.trim())) }.also { session.updateUser(it.user) }.user
    suspend fun changePassword(current: String, new: String) = call { api.changePassword(ChangePasswordRequest(current, new)) }.also(session::onAuthenticated)
    suspend fun requestEmailVerification() = call { api.requestEmailVerification().requireSuccess() }
    suspend fun sessions() = call { api.sessions() }.items
    suspend fun revokeSession(id: String) = call { api.revokeSession(id).requireSuccess() }

    /** Opens the destination and copies on a background thread; both can be slow. */
    suspend fun exportAccount(open: () -> OutputStream?) = call {
        withContext(Dispatchers.IO) {
            api.exportAccount().use { body ->
                val out = runCatching(open).getOrNull() ?: throw ApiException("io", "Could not open the file to save to.", 0)
                out.use { body.byteStream().use { input -> input.copyTo(it) } }
            }
        }
    }

    suspend fun deleteAccount(password: String) {
        call { api.deleteAccount(DeleteAccountRequest(password)).requireSuccess() }
        session.clear()
        cache.clear()
    }

    /* ---------- Households ---------- */
    suspend fun households() = cached("households", ItemList.serializer(HouseholdDto.serializer())) { api.households() }
    suspend fun createHousehold(name: String, timezone: String) = call { api.createHousehold(CreateHouseholdRequest(name.trim(), timezone)) }
    suspend fun overview(h: String) = cached("overview:$h", OverviewDto.serializer()) { api.overview(h) }
    suspend fun networkSummary(h: String, hours: Int) = call { api.networkSummary(h, hours) }
    suspend fun incidents(h: String) = call { api.incidents(h) }.items
    suspend fun troubleshoot(h: String) = call { api.troubleshoot(h) }

    suspend fun devices(h: String) = cached("devices:$h", ItemList.serializer(DeviceDto.serializer())) { api.devices(h) }
    suspend fun device(h: String, d: String) = call { api.device(h, d) }
    suspend fun renameDevice(h: String, d: String, label: String?) =
        call { api.updateDevice(h, d, DeviceRename.of(label)) }

    suspend fun gateways(h: String) = call { api.gateways(h) }.items
    suspend fun createEnrollment(h: String, name: String) = call { api.createEnrollment(h, EnrollmentRequest(name.trim())) }
    suspend fun removeGateway(h: String, g: String) = call { api.removeGateway(h, g).requireSuccess() }

    suspend fun commands(h: String) = call { api.commands(h) }.items
    suspend fun runDiagnostics(h: String, g: String, checks: List<String>, dnsName: String?) =
        call { api.runDiagnostics(h, g, UUID.randomUUID().toString(), DiagnosticsCommand(params = DiagnosticsParams(checks, dnsName?.trim()?.ifEmpty { null }))) }
    suspend fun runCommand(h: String, g: String, type: String) =
        call { api.runCommand(h, g, UUID.randomUUID().toString(), SimpleCommand(type)) }

    /* ---------- Members ---------- */
    suspend fun members(h: String) = call { api.members(h) }.items
    suspend fun updateMemberRole(h: String, u: String, role: String) = call { api.updateMember(h, u, MemberRoleUpdate(role)).requireSuccess() }
    suspend fun removeMember(h: String, u: String) = call { api.removeMember(h, u).requireSuccess() }
    suspend fun invitations(h: String) = call { api.invitations(h) }.items
    suspend fun createInvitation(h: String, role: String, hours: Int) = call { api.createInvitation(h, CreateInvitationRequest(role, hours)) }.invitation
    suspend fun revokeInvitation(h: String, i: String) = call { api.revokeInvitation(h, i).requireSuccess() }
    suspend fun previewInvitation(token: String) = call { api.previewInvitation(InvitationTokenRequest(token)) }
    suspend fun acceptInvitation(token: String) = call { api.acceptInvitation(InvitationTokenRequest(token)) }

    /* ---------- Notifications ---------- */
    suspend fun notifications(h: String?) = cached("notifications:${h ?: "all"}", NotificationList.serializer()) { api.notifications(householdId = h) }
    suspend fun unreadNotifications(h: String? = null) = call { api.notifications(householdId = h, unread = "true", limit = 20) }
    suspend fun markRead(id: String) = call { api.markRead(id) }
    suspend fun markAllRead(h: String) = call { api.markAllRead(ReadAllRequest(h)).requireSuccess() }
}
