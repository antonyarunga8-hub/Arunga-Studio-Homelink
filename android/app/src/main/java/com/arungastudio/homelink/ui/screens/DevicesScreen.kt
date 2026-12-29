package com.arungastudio.homelink.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.DeviceDetailResponse
import com.arungastudio.homelink.data.api.DeviceDto
import com.arungastudio.homelink.data.api.HouseholdDto
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.*
import com.arungastudio.homelink.ui.components.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class DevicesViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<List<DeviceDto>>>(UiState.Loading); private set

    fun load(h: String) = viewModelScope.launch {
        if (state is UiState.Error) state = UiState.Loading
        state = try {
            val l = repo.devices(h)
            UiState.Ready(l.data.items, l.cachedAt)
        } catch (e: ApiException) {
            state.afterFailure(e)
        }
    }
}

/** Filters by name, hostname, IP or (unmasked) MAC; masked MACs are never searchable. */
fun filterDevices(list: List<DeviceDto>, query: String, filter: String): List<DeviceDto> {
    val q = query.trim().lowercase()
    return list.filter { d ->
        val matchesFilter = when (filter) {
            "online" -> d.shownPresence == "online"
            "offline" -> d.shownPresence == "offline"
            "unnamed" -> d.label == null
            else -> true
        }
        val matchesQuery = q.isEmpty() || listOfNotNull(d.displayName, d.label, d.hostname, d.ipv4, if (d.macMasked) null else d.mac)
            .any { it.lowercase().contains(q) }
        matchesFilter && matchesQuery
    }.sortedWith(compareByDescending<DeviceDto> { it.online }.thenBy { it.displayName.lowercase() })
}

@Composable
fun DevicesScreen(household: HouseholdDto, onOpen: (String) -> Unit, vm: DevicesViewModel = hiltViewModel()) {
    if (!household.can("devices.read")) {
        Column(Modifier.padding(16.dp)) { PermissionDenied("the device list") }
        return
    }
    RefreshWhileVisible(household.id) { vm.load(household.id).join() }
    var query by rememberSaveable { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("all") }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("Connected devices", household.name) }
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id) } }
            is UiState.Ready -> {
                item { OfflineBanner(s.cachedAt) }
                item { RefreshProblem(s.refreshError) { vm.load(household.id) } }
                if (s.data.any { it.source == "simulated" }) item { Pill("Simulated development data", Tone.Warn) }
                item {
                    OutlinedTextField(query, { query = it }, label = { Text("Search name or IP") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("all" to "All", "online" to "Online", "offline" to "Offline", "unnamed" to "Unnamed").forEach { (k, label) ->
                            FilterChip(selected = filter == k, onClick = { filter = k }, label = { Text(label) })
                        }
                    }
                }
                val shown = filterDevices(s.data, query, filter)
                if (s.data.isEmpty()) {
                    item { EmptyState("No devices yet", "Devices appear after the gateway sends its first inventory. This can take a few minutes after pairing.") }
                } else if (shown.isEmpty()) {
                    item { EmptyState("No matches", "Try a different search or filter.") }
                }
                items(shown, key = { it.id }) { d -> DeviceRow(d) { onOpen(d.id) } }
            }
        }
    }
}

@Composable
private fun DeviceRow(d: DeviceDto, onClick: () -> Unit) {
    GlassCard(Modifier.clickable(role = Role.Button, onClickLabel = "Open device details", onClick = onClick)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StatusDot(when (d.shownPresence) { "online" -> Tone.Good; "unknown" -> Tone.Warn; else -> Tone.Neutral })
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(d.displayName, style = MaterialTheme.typography.bodyMedium)
                Muted(listOfNotNull(presenceText(d), d.ipv4, connectionText(d)).joinToString(" · "))
            }
            if (d.restricted) Pill("Private")
        }
    }
}

fun presenceText(d: DeviceDto): String = when (d.shownPresence) {
    "online" -> "Online"
    "unknown" -> "Not confirmed"
    else -> "Offline"
}

fun connectionText(d: DeviceDto): String = when (d.connection) {
    "wifi" -> "Wi-Fi" + (d.band?.let { " $it" } ?: "")
    "ethernet" -> "Ethernet"
    else -> "Unknown link"
}

@HiltViewModel
class DeviceDetailViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<DeviceDetailResponse>>(UiState.Loading); private set
    var saving by mutableStateOf(false); private set
    var saveError by mutableStateOf<String?>(null); private set

    fun load(h: String, d: String) = viewModelScope.launch {
        state = try {
            UiState.Ready(repo.device(h, d))
        } catch (e: ApiException) {
            state.afterFailure(e)
        }
    }

    fun rename(h: String, d: String, label: String?) = viewModelScope.launch {
        saving = true
        saveError = null
        try {
            val updated = repo.renameDevice(h, d, label)
            (state as? UiState.Ready)?.let { state = UiState.Ready(it.data.copy(device = updated)) }
        } catch (e: ApiException) {
            saveError = e.message
        } finally {
            saving = false
        }
    }
}

@Composable
fun DeviceDetailScreen(household: HouseholdDto, deviceId: String, vm: DeviceDetailViewModel = hiltViewModel()) {
    LaunchedEffect(deviceId) { vm.load(household.id, deviceId) }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxSize()) {
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id, deviceId) } }
            is UiState.Ready -> {
                val d = s.data.device
                item { ScreenTitle(d.displayName, "Device") }
                item {
                    GlassCard {
                        KeyValue("Status", if (d.shownPresence == "online") "Online" else "${presenceText(d)} · last seen ${relativeTime(d.lastSeenAt)}")
                        KeyValue("Connection", connectionText(d))
                        d.signalDbm?.let { KeyValue("Signal", "$it dBm") }
                        KeyValue("IP address", d.ipv4 ?: "—")
                        KeyValue("Hardware address", d.mac + if (d.macMasked) " (partly hidden for your role)" else "")
                        d.hostname?.let { KeyValue("Reported name", it) }
                        KeyValue("First seen", dateTime(d.firstSeenAt))
                        KeyValue(
                            "Identity",
                            when (d.identity) {
                                "simulated" -> "Simulated development device"
                                "labelled" -> "Named by a household member"
                                else -> "Only what the router reported"
                            },
                        )
                        if (d.randomizedMac) {
                            Spacer(Modifier.height(6.dp))
                            Muted("This device uses a private (randomised) hardware address, common on phones. It may appear as a new device if it changes.")
                        }
                    }
                }
                if (household.can("devices.update")) item { RenameCard(d.label, vm.saving, vm.saveError) { vm.rename(household.id, deviceId, it) } }
                if (s.data.events.isNotEmpty()) {
                    item {
                        GlassCard {
                            Eyebrow("Connection history")
                            s.data.events.take(12).forEach { e ->
                                KeyValue(
                                    when (e.type) { "online" -> "Came online"; "offline" -> "Went offline"; else -> "First discovered" },
                                    dateTime(e.at),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RenameCard(current: String?, saving: Boolean, error: String?, onSave: (String?) -> Unit) {
    var text by remember(current) { mutableStateOf(current ?: "") }
    GlassCard {
        Eyebrow("Name")
        OutlinedTextField(text, { text = it.take(60) }, label = { Text("Friendly name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        InlineError(error)
        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { onSave(text) }, enabled = !saving && text.trim() != (current ?: "")) { Text(if (saving) "Saving…" else "Save name") }
            if (current != null) OutlinedButton(onClick = { onSave(null) }, enabled = !saving) { Text("Clear") }
        }
    }
}
