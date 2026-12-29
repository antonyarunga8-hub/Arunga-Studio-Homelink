package com.arungastudio.homelink.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.*
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.*
import com.arungastudio.homelink.ui.components.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import javax.inject.Inject

data class DiagnosticsData(val report: TroubleshootResponse, val gateways: List<GatewayDto>, val commands: List<CommandDto>, val commandsFailed: Boolean = false)

@HiltViewModel
class DiagnosticsViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<DiagnosticsData>>(UiState.Loading); private set
    var running by mutableStateOf(false); private set
    var runError by mutableStateOf<String?>(null); private set

    fun load(h: String) = viewModelScope.launch {
        try {
            val report = repo.troubleshoot(h)
            val gateways = repo.gateways(h).filter { it.status != "revoked" }
            val commands = try {
                repo.commands(h)
            } catch (_: ApiException) {
                null
            }
            val before = (state as? UiState.Ready)?.data?.commands.orEmpty()
            state = UiState.Ready(DiagnosticsData(report, gateways, commands ?: before, commandsFailed = commands == null))
        } catch (e: ApiException) {
            state = state.afterFailure(e)
        }
    }

    /** Every 3 s while a command is in flight, so its result appears by itself; otherwise every minute. */
    suspend fun keepFresh(h: String) {
        load(h).join()
        var idle = 0
        while (true) {
            delay(3_000)
            val busy = (state as? UiState.Ready)?.data?.commands?.any { it.inFlight } == true
            if (busy) {
                refreshCommands(h)
            } else if (++idle >= 20) {
                idle = 0
                load(h).join()
            }
        }
    }

    private suspend fun refreshCommands(h: String) {
        val list = try {
            repo.commands(h)
        } catch (_: ApiException) {
            null
        }
        (state as? UiState.Ready)?.let { s ->
            state = s.copy(data = s.data.copy(commands = list ?: s.data.commands, commandsFailed = list == null))
        }
    }

    fun run(h: String, g: String, checks: List<String>, dnsName: String?) = viewModelScope.launch {
        running = true
        runError = null
        try {
            repo.runDiagnostics(h, g, checks, dnsName)
            refreshCommands(h)
        } catch (e: ApiException) {
            runError = e.message
        } finally {
            running = false
        }
    }
}

@Composable
fun DiagnosticsScreen(household: HouseholdDto, vm: DiagnosticsViewModel = hiltViewModel()) {
    if (!household.can("network.read")) {
        Column(Modifier.padding(16.dp)) { PermissionDenied("network diagnostics") }
        return
    }
    RefreshWhileVisible(household.id) { vm.keepFresh(household.id) }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("Diagnostics", household.name) }
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id) } }
            is UiState.Ready -> {
                item { RefreshProblem(s.refreshError) { vm.load(household.id) } }
                item { ReportCard(s.data.report) }
                if (household.can("diagnostics.run")) {
                    item { RunCard(s.data.gateways, vm.running, vm.runError) { g, checks, dns -> vm.run(household.id, g, checks, dns) } }
                }
                item { Eyebrow("Recent diagnostics and commands") }
                if (s.data.commandsFailed) item { InlineError("Couldn't load the latest results.") }
                else if (s.data.commands.isEmpty()) item { Muted("Nothing has been run yet.") }
                items(s.data.commands, key = { it.id }) { CommandCard(it) }
            }
        }
    }
}

@Composable
private fun ReportCard(r: TroubleshootResponse) {
    GlassCard {
        Eyebrow("What we can see")
        Text(r.report.summary, style = MaterialTheme.typography.titleMedium)
        r.report.findings.forEach { f ->
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Pill(f.severity.replaceFirstChar { it.uppercase() }, severityTone(f.severity))
                Spacer(Modifier.width(8.dp))
                Text(f.title, style = MaterialTheme.typography.bodyMedium)
            }
            Muted(f.observation)
            f.hypothesis?.let { Muted("Likely cause (${f.confidence} confidence): $it") }
            f.steps.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall) }
        }
        Spacer(Modifier.height(10.dp))
        Muted(
            "Built-in rules engine (${r.report.engine}). AI assistance: " +
                if (r.ai.available) "available." else "not available — ${r.ai.reason ?: "no AI provider is configured"}.",
        )
    }
}

@Composable
private fun RunCard(gateways: List<GatewayDto>, running: Boolean, error: String?, onRun: (String, List<String>, String?) -> Unit) {
    val usable = gateways.filter { "diagnostics.connectivity" in it.capabilities && "commands.v1" in it.capabilities }
    // Keyed by id: a refresh must not undo the choice.
    var gatewayId by remember(usable.map { it.id }) { mutableStateOf(usable.firstOrNull()?.id) }
    var checks by remember { mutableStateOf(setOf("gateway", "dns", "internet", "latency")) }
    var dns by remember { mutableStateOf("") }
    GlassCard {
        Eyebrow("On demand")
        Text("Run diagnostics now", style = MaterialTheme.typography.titleMedium)
        if (usable.isEmpty()) {
            Muted("No paired gateway can run diagnostics. Gateways need agent 0.2.0 or newer.")
            return@GlassCard
        }
        if (usable.size > 1) {
            usable.forEach { g ->
                ChoiceRow(g.name, gatewayId == g.id, Role.RadioButton) { gatewayId = g.id }
            }
        }
        CHECK_LABELS.forEach { (k, label) ->
            ChoiceRow(label, k in checks, Role.Checkbox) { checks = if (k in checks) checks - k else checks + k }
        }
        OutlinedTextField(dns, { dns = it.take(253) }, label = { Text("Name to look up (optional)") }, placeholder = { Text("example.com") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        InlineError(error)
        Spacer(Modifier.height(8.dp))
        Button(onClick = { gatewayId?.let { onRun(it, checks.toList(), dns) } }, enabled = !running && checks.isNotEmpty() && gatewayId != null) {
            Text(if (running) "Sending…" else "Run diagnostics")
        }
        Muted("Checks run on the gateway against fixed public test servers. Results are a one-off test, not continuous monitoring.")
    }
}

private val checkListSerializer = ListSerializer(DiagnosticCheckResult.serializer())

@Composable
private fun CommandCard(c: CommandDto) {
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(c.label, style = MaterialTheme.typography.bodyMedium)
                Muted("by ${c.requestedBy} · ${relativeTime(c.createdAt)}")
            }
            Pill(
                COMMAND_STATUS_LABELS[c.status] ?: c.status,
                when (c.status) { "succeeded" -> Tone.Good; "queued", "delivered" -> Tone.Accent; "cancelled" -> Tone.Neutral; else -> Tone.Warn },
            )
        }
        val checks = (c.result?.get("checks") as? JsonArray)?.let { runCatching { HomeLinkJson.decodeFromJsonElement(checkListSerializer, it) }.getOrNull() }
        checks?.forEach { r ->
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(CHECK_LABELS[r.check] ?: r.check, style = MaterialTheme.typography.bodySmall)
                    Muted(r.detail + (r.latencyMs?.let { " (${ms(it)})" } ?: ""))
                }
                Pill(
                    when (r.outcome) { "pass" -> "Pass"; "fail" -> "Fail"; "unsupported" -> "Not supported"; else -> r.outcome },
                    when (r.outcome) { "pass" -> Tone.Good; "fail" -> Tone.Bad; else -> Tone.Neutral },
                )
            }
        }
        if (checks == null) c.error?.let { Muted(it) }
    }
}
