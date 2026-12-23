package com.arungastudio.homelink.data.auth

import com.arungastudio.homelink.data.api.AuthResponse
import com.arungastudio.homelink.data.api.RefreshRequest
import com.arungastudio.homelink.data.api.UserDto
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
 * so refreshes are serialised with a mutex.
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
        _state.value = SessionState.SignedIn(res.user)
    }

    fun updateUser(user: UserDto) {
        if (_state.value is SessionState.SignedIn) _state.value = SessionState.SignedIn(user)
    }

    /** Restores a session at app start. */
    suspend fun restore() {
        if (!hasRefreshToken) {
            _state.value = SessionState.SignedOut()
            return
        }
        when (refresh(staleToken = null)) {
            RefreshOutcome.Refreshed -> Unit
            RefreshOutcome.Rejected -> _state.value = SessionState.SignedOut(expired = true)
            // Offline at start-up: stay signed out of the UI but keep the token
            // so the next attempt can restore the session.
            RefreshOutcome.NetworkError -> _state.value = SessionState.SignedOut(expired = false)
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
        if (staleToken != null && current != null && current != staleToken) return RefreshOutcome.Refreshed
        val token = store.get(REFRESH_KEY) ?: return signOutLocked(expired = true)
        val body = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(token))
            .toRequestBody("application/json".toMediaType())
        val req = Request.Builder().url(baseUrl + "api/v1/auth/refresh").post(body).build()
        try {
            bareClient.newCall(req).execute().use { res ->
                if (res.code == 401 || res.code == 403) return signOutLocked(expired = true)
                if (!res.isSuccessful) return RefreshOutcome.NetworkError
                val parsed = json.decodeFromString(AuthResponse.serializer(), res.body!!.string())
                accessToken = parsed.accessToken
                parsed.refreshToken?.let { store.put(REFRESH_KEY, it) }
                _state.value = SessionState.SignedIn(parsed.user)
                return RefreshOutcome.Refreshed
            }
        } catch (e: java.io.IOException) {
            return RefreshOutcome.NetworkError
        }
    }

    private fun signOutLocked(expired: Boolean): RefreshOutcome {
        accessToken = null
        store.put(REFRESH_KEY, null)
        _state.value = SessionState.SignedOut(expired)
        return RefreshOutcome.Rejected
    }

    /** The refresh token to hand to /logout, then forgets everything locally. */
    fun clear(): String? {
        val token = store.get(REFRESH_KEY)
        accessToken = null
        store.put(REFRESH_KEY, null)
        _state.value = SessionState.SignedOut()
        return token
    }

    companion object {
        const val REFRESH_KEY = "refresh_token"
    }
}
