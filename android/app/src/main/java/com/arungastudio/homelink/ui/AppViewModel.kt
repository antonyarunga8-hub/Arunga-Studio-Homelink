package com.arungastudio.homelink.ui

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.HouseholdDto
import com.arungastudio.homelink.data.auth.SessionManager
import com.arungastudio.homelink.data.auth.SessionState
import com.arungastudio.homelink.data.repo.Prefs
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.work.AlertSyncWorker
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.launch
import javax.inject.Inject

/** App-wide state: the session, the user's households and which one is selected. */
@HiltViewModel
class AppViewModel @Inject constructor(
    private val session: SessionManager,
    private val repo: Repository,
    private val prefs: Prefs,
    @ApplicationContext private val context: Context,
) : ViewModel() {
    val sessionState: StateFlow<SessionState> = session.state

    private val _households = MutableStateFlow<UiState<List<HouseholdDto>>>(UiState.Loading)
    val households = _households.asStateFlow()

    private val _selectedId = MutableStateFlow(prefs.lastHouseholdId)
    val selectedId = _selectedId.asStateFlow()

    private val _unread = MutableStateFlow(0)
    val unread = _unread.asStateFlow()

    private val _theme = MutableStateFlow(prefs.theme)
    val theme = _theme.asStateFlow()

    init {
        viewModelScope.launch { session.restore() }
        viewModelScope.launch {
            session.state.distinctUntilChangedBy { (it as? SessionState.SignedIn)?.user?.id ?: it::class.simpleName }.collect {
                when (it) {
                    is SessionState.SignedIn -> loadHouseholds()
                    // Also when the server ended the session: nothing may be left for the next person.
                    is SessionState.SignedOut -> { forgetAccount(); repo.clearCache() }
                    SessionState.Loading -> Unit
                }
            }
        }
    }

    fun loadHouseholds() = viewModelScope.launch {
        if (_households.value !is UiState.Ready) _households.value = UiState.Loading
        try {
            val loaded = repo.households()
            if (session.state.value !is SessionState.SignedIn) return@launch
            val list = loaded.data.items
            _households.value = UiState.Ready(list, loaded.cachedAt)
            val current = _selectedId.value
            if (current == null || list.none { it.id == current }) select(list.firstOrNull()?.id)
            refreshUnread()
        } catch (e: ApiException) {
            if (session.state.value !is SessionState.SignedIn) return@launch
            val kept = _households.value.afterFailure(e)
            // A household created or joined just now is not in the old list, so that list is of no use.
            val usable = kept is UiState.Ready && kept.data.any { it.id == _selectedId.value }
            _households.value = if (usable) kept else UiState.Error(e.message, e.code)
        }
    }

    fun select(id: String?) {
        _selectedId.value = id
        prefs.lastHouseholdId = id
        _unread.value = 0
        refreshUnread()
    }

    /** Counts the selected household only, like the Alerts screen the number sits on. */
    fun refreshUnread() = viewModelScope.launch {
        val id = _selectedId.value ?: return@launch
        try {
            val count = repo.unreadNotifications(id).unread
            if (_selectedId.value == id) _unread.value = count
        } catch (_: ApiException) {
            // The badge keeps its last value; the Alerts screen itself reports the problem.
        }
    }

    fun setTheme(value: String) {
        prefs.theme = value
        _theme.value = value
    }

    fun signOut() = viewModelScope.launch {
        forgetAccount()
        repo.signOut()
    }

    fun onAccountGone() = forgetAccount()

    private fun forgetAccount() {
        AlertSyncWorker.schedule(context, false)
        prefs.clearAccountState()
        _households.value = UiState.Loading
        _selectedId.value = null
        _unread.value = 0
    }

    /* The app lock lives here so that rotating the phone does not ask again. */
    var unlocked by mutableStateOf(!prefs.biometricLock)
    private var leftAt: Long? = null

    fun onLeave(now: Long) {
        if (unlocked) leftAt = now
    }

    /** Locks again after a minute away; shorter trips, such as choosing a file, are not interrupted. */
    fun onReturn(now: Long) {
        val away = leftAt?.let { now - it } ?: return
        leftAt = null
        if (prefs.biometricLock && away >= RELOCK_AFTER_MS) unlocked = false
    }

    companion object {
        const val RELOCK_AFTER_MS = 60_000L
    }
}
