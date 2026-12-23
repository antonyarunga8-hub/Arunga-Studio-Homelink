package com.arungastudio.homelink.ui

import android.content.Context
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
                if (it is SessionState.SignedIn) loadHouseholds()
            }
        }
    }

    fun loadHouseholds() = viewModelScope.launch {
        if (_households.value !is UiState.Ready) _households.value = UiState.Loading
        try {
            val loaded = repo.households()
            val list = loaded.data.items
            _households.value = UiState.Ready(list, loaded.cachedAt)
            val current = _selectedId.value
            if (current == null || list.none { it.id == current }) select(list.firstOrNull()?.id)
            refreshUnread()
        } catch (e: ApiException) {
            _households.value = UiState.Error(e.message, e.code)
        }
    }

    fun select(id: String?) {
        _selectedId.value = id
        prefs.lastHouseholdId = id
    }

    fun refreshUnread() = viewModelScope.launch {
        runCatching { repo.unreadNotifications() }.onSuccess { _unread.value = it.unread }
    }

    fun setTheme(value: String) {
        prefs.theme = value
        _theme.value = value
    }

    fun signOut() = viewModelScope.launch {
        AlertSyncWorker.schedule(context, false)
        prefs.clearAccountState()
        repo.signOut()
        _households.value = UiState.Loading
        _selectedId.value = null
    }

    fun onAccountGone() {
        AlertSyncWorker.schedule(context, false)
        prefs.clearAccountState()
        _households.value = UiState.Loading
        _selectedId.value = null
    }
}
