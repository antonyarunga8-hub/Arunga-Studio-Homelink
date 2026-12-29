package com.arungastudio.homelink.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.HouseholdDto
import com.arungastudio.homelink.data.api.NotificationList
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.UiState
import com.arungastudio.homelink.ui.afterFailure
import com.arungastudio.homelink.ui.components.*
import com.arungastudio.homelink.ui.relativeTime
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class AlertsViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<NotificationList>>(UiState.Loading); private set
    var actionError by mutableStateOf<String?>(null); private set

    fun load(h: String) = viewModelScope.launch {
        state = try {
            val l = repo.notifications(h)
            UiState.Ready(l.data, l.cachedAt)
        } catch (e: ApiException) {
            state.afterFailure(e)
        }
    }

    fun markRead(h: String, id: String, after: () -> Unit) = viewModelScope.launch {
        actionError = null
        try {
            repo.markRead(id)
            load(h).join()
            after()
        } catch (e: ApiException) {
            actionError = e.message
        }
    }

    fun markAll(h: String, after: () -> Unit) = viewModelScope.launch {
        actionError = null
        try {
            repo.markAllRead(h)
            load(h).join()
            after()
        } catch (e: ApiException) {
            actionError = e.message
        }
    }
}

@Composable
fun AlertsScreen(household: HouseholdDto, onChanged: () -> Unit, vm: AlertsViewModel = hiltViewModel()) {
    RefreshWhileVisible(household.id) {
        vm.load(household.id).join()
        onChanged()
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxSize()) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { ScreenTitle("Alerts", household.name) }
                val unread = (vm.state as? UiState.Ready)?.data?.unread ?: 0
                if (unread > 0) TextButton(onClick = { vm.markAll(household.id, onChanged) }) { Text("Mark all read") }
            }
        }
        item { InlineError(vm.actionError) }
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id) } }
            is UiState.Ready -> {
                item { OfflineBanner(s.cachedAt) }
                item { RefreshProblem(s.refreshError) { vm.load(household.id) } }
                if (s.data.items.isEmpty()) item { EmptyState("No alerts", "You'll see alerts here when a gateway goes offline, a new device joins or the connection degrades.") }
                items(s.data.items, key = { it.id }) { n ->
                    GlassCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (n.readAt == null) {
                                StatusDot(Tone.Accent)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(n.title, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                            Pill(n.severity.replaceFirstChar { it.uppercase() }, severityTone(n.severity))
                        }
                        Muted(n.body)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Muted(relativeTime(n.createdAt), Modifier.weight(1f))
                            if (n.readAt == null && s.cachedAt == null) TextButton(onClick = { vm.markRead(household.id, n.id, onChanged) }) { Text("Mark read") }
                        }
                    }
                }
                item { Muted("Alert preferences (which types and how severe) are set per household in the web app. Email and push delivery are not available yet.") }
            }
        }
    }
}
