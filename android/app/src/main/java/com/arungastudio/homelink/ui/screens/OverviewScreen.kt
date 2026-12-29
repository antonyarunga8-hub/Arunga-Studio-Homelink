package com.arungastudio.homelink.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.IncidentDto
import com.arungastudio.homelink.data.api.NetworkSummaryDto
import com.arungastudio.homelink.data.api.OverviewDto
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.*
import com.arungastudio.homelink.ui.components.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

data class OverviewData(val overview: OverviewDto, val summary: NetworkSummaryDto?, val incidents: List<IncidentDto>)

@HiltViewModel
class OverviewViewModel @javax.inject.Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<OverviewData>>(UiState.Loading); private set
    var refreshing by mutableStateOf(false); private set

    fun load(h: String, quiet: Boolean = false) = viewModelScope.launch {
        if (!quiet && state !is UiState.Ready) state = UiState.Loading
        refreshing = quiet
        try {
            val o = repo.overview(h)
            val canNetwork = o.data.household.can("network.read")
            // History is optional: offline we still show the cached overview.
            val summary = if (canNetwork && o.cachedAt == null) runCatching { repo.networkSummary(h, 24) }.getOrNull() else null
            val incidents = if (canNetwork && o.cachedAt == null) runCatching { repo.incidents(h) }.getOrDefault(emptyList()) else emptyList()
            state = UiState.Ready(OverviewData(o.data, summary, incidents), o.cachedAt)
        } catch (e: ApiException) {
            if (state !is UiState.Ready || !quiet) state = UiState.Error(e.message, e.code)
        } finally {
            refreshing = false
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OverviewScreen(householdId: String, onDevices: () -> Unit, onGateways: () -> Unit, vm: OverviewViewModel = hiltViewModel()) {
    LaunchedEffect(householdId) {
        vm.load(householdId)
        // Gentle auto-refresh while the screen is visible (agent reports every minute).
        while (true) {
            delay(60_000)
            vm.load(householdId, quiet = true)
        }
    }
    PullToRefreshBox(isRefreshing = vm.refreshing, onRefresh = { vm.load(householdId, quiet = true) }) {
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.fillMaxSize()) {
            when (val s = vm.state) {
                UiState.Loading -> item { LoadingState() }
                is UiState.Error -> item { ErrorState(s.message) { vm.load(householdId) } }
                is UiState.Ready -> {
                    val o = s.data.overview
                    item { ScreenTitle("Network overview", o.household.name) }
                    item { OfflineBanner(s.cachedAt) }
                    if (o.hasDevelopmentData) item { DevDataBanner() }
                    if (o.gateways.isEmpty()) {
                        item {
                            EmptyState(
                                "No gateway paired yet",
                                "Home Link needs a gateway agent running on your router or a computer on your network before it can show anything.",
                            ) { if (o.household.can("gateways.read")) Button(onClick = onGateways) { Text("Pair a gateway") } }
                        }
                    } else {
                        item { HealthCard(o) }
                        item { MetricsCard(o) }
                        item { DevicesCard(o, onDevices) }
                        item { GatewaysCard(o, onGateways) }
                        s.data.summary?.let { sum -> item { SummaryCard(sum) } }
                        if (s.data.incidents.isNotEmpty()) item { IncidentsCard(s.data.incidents) }
                    }
                }
            }
        }
    }
}

@Composable
private fun HealthCard(o: OverviewDto) {
    var explain by remember { mutableStateOf(false) }
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            HealthRing(o.health.score, o.health.status)
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Eyebrow("Network health")
                Text(
                    when (o.health.status) {
                        "healthy" -> "Your connection looks good"
                        "degraded" -> "Your connection is degraded"
                        "down" -> "Your internet looks down"
                        else -> "Waiting for measurements"
                    },
                    style = MaterialTheme.typography.titleMedium,
                )
                o.health.reasons.take(2).forEach { Muted(it) }
            }
        }
        val latest = o.latest
        if (latest != null) {
            Spacer(Modifier.height(8.dp))
            Muted(if (latest.isStale) "Last report ${relativeTime(latest.observedAt)} — this may be out of date." else "Last report ${relativeTime(latest.observedAt)}")
        }
        TextButton(onClick = { explain = !explain }, contentPadding = PaddingValues(0.dp)) { Text(if (explain) "Hide how this is calculated" else "How is this calculated?") }
        if (explain) {
            Muted(
                "The score starts at 100 and drops for internet probes that fail, failed DNS lookups, median connection time above 100 ms and lost probes. " +
                    "It describes the gateway's connection to the internet only — not Wi-Fi coverage or any single device.",
            )
        }
    }
}

@Composable
private fun MetricsCard(o: OverviewDto) {
    val l = o.latest
    GlassCard {
        Row(Modifier.fillMaxWidth()) {
            Metric("Latency", ms(l?.medianLatencyMs), "Median TCP connect", Modifier.weight(1f))
            Metric("Probe loss", l?.let { "${it.packetLossPct.roundToInt()}%" } ?: "—", "Failed probes", Modifier.weight(1f))
        }
        Spacer(Modifier.height(14.dp))
        Row(Modifier.fillMaxWidth()) {
            Metric("DNS", when { l == null -> "—"; l.dnsOk -> "Resolving"; else -> "Failing" }, l?.dnsLatencyMs?.let { ms(it) }, Modifier.weight(1f))
            Metric("Gateway uptime", l?.gatewayUptimeSec?.let { durationText(it) } ?: "—", if (l?.gatewayUptimeSec == null) "Not reported" else null, Modifier.weight(1f))
        }
    }
}

@Composable
private fun DevicesCard(o: OverviewDto, onDevices: () -> Unit) {
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Eyebrow("Devices")
                Text("${o.devices.online} online of ${o.devices.total}", style = MaterialTheme.typography.titleMedium)
                if (o.devices.unknown > 0) Muted("${o.devices.unknown} not confirmed: no recent device list from the gateway.")
            }
            if (o.devices.source == "simulated") Pill("Simulated", Tone.Warn)
        }
        if (o.household.can("devices.read")) TextButton(onClick = onDevices, contentPadding = PaddingValues(0.dp)) { Text("Explore devices") }
    }
}

@Composable
private fun GatewaysCard(o: OverviewDto, onGateways: () -> Unit) {
    GlassCard {
        Eyebrow("Gateways")
        o.gateways.forEach { g ->
            Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                StatusDot(gatewayTone(g.status))
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(g.name, style = MaterialTheme.typography.bodyMedium)
                    Muted("${g.status.replaceFirstChar { it.uppercase() }} · seen ${relativeTime(g.lastSeenAt)}")
                }
            }
        }
        if (o.household.can("gateways.read")) TextButton(onClick = onGateways, contentPadding = PaddingValues(0.dp)) { Text("Manage gateways") }
    }
}

@Composable
private fun SummaryCard(s: NetworkSummaryDto) {
    GlassCard {
        Eyebrow("Last ${s.windowHours} hours")
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth()) {
            Metric("Internet available", s.availabilityPct?.let { "${(it * 10).roundToInt() / 10.0}%" } ?: "—", "${s.reachableReports} of ${s.reports} checks", Modifier.weight(1f))
            Metric("Median latency", ms(s.medianLatencyMs), null, Modifier.weight(1f))
        }
        Spacer(Modifier.height(8.dp))
        Muted("Last successful check ${relativeTime(s.lastSuccessfulCheckAt)} · ${s.incidents} incident(s), ${s.openIncidents} ongoing")
    }
}

@Composable
private fun IncidentsCard(items: List<IncidentDto>) {
    GlassCard {
        Eyebrow("Recent incidents")
        items.take(6).forEach { i ->
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(INCIDENT_LABELS[i.kind] ?: i.kind, style = MaterialTheme.typography.bodyMedium)
                    Muted("Started ${relativeTime(i.startedAt)}")
                }
                if (i.endedAt == null) Pill("Ongoing", Tone.Bad) else Pill("Recovered · ${durationText(i.durationSec)}", Tone.Good)
            }
        }
    }
}
