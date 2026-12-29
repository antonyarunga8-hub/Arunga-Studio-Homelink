package com.arungastudio.homelink.data.auth

import com.arungastudio.homelink.data.api.AuthResponse
import com.arungastudio.homelink.data.api.RefreshRequest
import com.arungastudio.homelink.data.api.UserDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

sealed interface SessionState {
    data object Loading : SessionState
    data class SignedOut(val expired: Boolean = false) : SessionState
    data class SignedIn(val user: UserDto) : SessionState
}

/**
 * Owns the session. The short-lived access token is kept in memory only; the
 * refresh token is kept encrypted in [SecretStore]. Refresh tokens rotate on
 * every use and the server revokes the whole family if an old one is reused,
 * so refreshes are serialised with a mutex. The profile is stored beside the
 * token so the app can open offline and show its saved data.
 */
class SessionManager(
    private val store: SecretStore,
    private val bareClient: OkHttpClient,
    private val baseUrl: String,
    private val json: Json,
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Loading)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    @Volatile var accessToken: String? = null
        private set

    private val mutex = Mutex()

    val hasRefreshToken: Boolean get() = store.get(REFRESH_KEY) != null

    fun onAuthenticated(res: AuthResponse) {
        accessToken = res.accessToken
        res.refreshToken?.let { store.put(REFRESH_KEY, it) }
        signedIn(res.user)
    }

    fun updateUser(user: UserDto) {
        if (_state.value is SessionState.SignedIn) signedIn(user)
    }

    private fun signedIn(user: UserDto) {
        store.put(USER_KEY, json.encodeToString(UserDto.serializer(), user))
        _state.value = SessionState.SignedIn(user)
    }

    private fun savedUser(): UserDto? =
        store.get(USER_KEY)?.let { runCatching { json.decodeFromString(UserDto.serializer(), it) }.getOrNull() }

    /** Restores a session at app start. */
    suspend fun restore() {
        if (!hasRefreshToken) {
            _state.value = SessionState.SignedOut()
            return
        }
        when (refresh(staleToken = null)) {
            RefreshOutcome.Refreshed -> Unit
            RefreshOutcome.Rejected -> if (_state.value == SessionState.Loading) _state.value = SessionState.SignedOut(expired = true)
            // Offline at start-up: nobody rejected the session, so open the app with its
            // saved data. The first request that gets through refreshes the session.
            RefreshOutcome.NetworkError -> _state.value = savedUser()?.let { SessionState.SignedIn(it) } ?: SessionState.SignedOut()
        }
    }

    enum class RefreshOutcome { Refreshed, Rejected, NetworkError }

    /**
     * Exchanges the refresh token for a new pair. [staleToken] is the access
     * token that just failed; if another caller already refreshed, this
     * returns without spending the refresh token again.
     */
    suspend fun refresh(staleToken: String?): RefreshOutcome = mutex.withLock {
        val current = accessToken
        if (current != null && current != staleToken) return RefreshOutcome.Refreshed
        val token = store.get(REFRESH_KEY) ?: return signOutLocked(expired = true)
        val body = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(token))
            .toRequestBody("application/json".toMediaType())
        val req = Request.Builder().url(baseUrl + "api/v1/auth/refresh").post(body).build()
        // This blocks, and Android forbids network calls on the main thread. It must also
        // finish once sent: the old token is spent, so a lost answer would end the session.
        withContext(NonCancellable + Dispatchers.IO) { exchange(req, token) }
    }

    private fun exchange(req: Request, token: String): RefreshOutcome = try {
        bareClient.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            when {
                // Signed out (or in as someone else) while waiting: this answer is no longer wanted.
                store.get(REFRESH_KEY) != token -> RefreshOutcome.Rejected
                res.code == 401 || res.code == 403 -> signOutLocked(expired = true)
                !res.isSuccessful -> RefreshOutcome.NetworkError
                else -> {
                    val parsed = json.decodeFromString(AuthResponse.serializer(), body)
                    accessToken = parsed.accessToken
                    parsed.refreshToken?.let { store.put(REFRESH_KEY, it) }
                    signedIn(parsed.user)
                    RefreshOutcome.Refreshed
                }
            }
        }
    } catch (e: java.io.IOException) {
        RefreshOutcome.NetworkError
    } catch (e: SerializationException) {
        // Not our API answering, such as the sign-in page of a public Wi-Fi network.
        RefreshOutcome.NetworkError
    }

    private fun signOutLocked(expired: Boolean): RefreshOutcome {
        accessToken = null
        store.put(REFRESH_KEY, null)
        store.put(USER_KEY, null)
        _state.value = SessionState.SignedOut(expired)
        return RefreshOutcome.Rejected
    }

    /** The refresh token to hand to /logout, then forgets everything locally. */
    fun clear(): String? {
        val token = store.get(REFRESH_KEY)
        accessToken = null
        store.put(REFRESH_KEY, null)
        store.put(USER_KEY, null)
        _state.value = SessionState.SignedOut()
        return token
    }

    companion object {
        const val REFRESH_KEY = "refresh_token"
        const val USER_KEY = "user"
    }
}
