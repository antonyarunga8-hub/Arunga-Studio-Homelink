package com.arungastudio.homelink.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.EnrollmentDto
import com.arungastudio.homelink.data.api.GatewayDto
import com.arungastudio.homelink.data.api.HouseholdDto
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.*
import com.arungastudio.homelink.ui.components.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class GatewaysViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<List<GatewayDto>>>(UiState.Loading); private set
    var enrollment by mutableStateOf<EnrollmentDto?>(null); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set
    var notice by mutableStateOf<String?>(null); private set

    fun load(h: String) = viewModelScope.launch {
        state = try {
            UiState.Ready(repo.gateways(h))
        } catch (e: ApiException) {
            state.afterFailure(e)
        }
    }

    private fun act(block: suspend () -> Unit) = viewModelScope.launch {
        busy = true
        error = null
        notice = null
        try {
            block()
        } catch (e: ApiException) {
            error = e.message
        } finally {
            busy = false
        }
    }

    fun pair(h: String, name: String) = act { enrollment = repo.createEnrollment(h, name) }
    fun remove(h: String, g: String, done: () -> Unit) = act {
        repo.removeGateway(h, g)
        load(h).join()
        done()
    }
    fun command(h: String, g: GatewayDto, type: String) = act {
        repo.runCommand(h, g.id, type)
        notice = if (g.status == "online") "Sent. The gateway picks it up on its next check-in (within about a minute)."
        else "Saved. The gateway is ${g.status}; if it does not reconnect within 10 minutes the request expires."
    }
    fun dismissEnrollment() { enrollment = null }
}

@Composable
fun GatewaysScreen(household: HouseholdDto, vm: GatewaysViewModel = hiltViewModel()) {
    if (!household.can("gateways.read")) {
        Column(Modifier.padding(16.dp)) { PermissionDenied("gateway details") }
        return
    }
    RefreshWhileVisible(household.id) { vm.load(household.id).join() }
    var removing by remember { mutableStateOf<GatewayDto?>(null) }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("Gateways", household.name) }
        if (household.can("gateways.enroll")) item { PairCard(vm.enrollment, vm.busy, { vm.pair(household.id, it) }, vm::dismissEnrollment) }
        item { InlineError(vm.error) }
        vm.notice?.let { n -> item { Muted(n) } }
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id) } }
            is UiState.Ready -> {
                item { RefreshProblem(s.refreshError) { vm.load(household.id) } }
                val active = s.data.filter { it.status != "revoked" }
                if (active.isEmpty()) item { EmptyState("No gateways", "Pair a gateway to start monitoring this household's network.") }
                items(active, key = { it.id }) { g ->
                    GatewayCard(
                        g,
                        canCommand = household.can("commands.run"),
                        canRemove = household.can("gateways.remove"),
                        busy = vm.busy,
                        onCommand = { type -> vm.command(household.id, g, type) },
                        onRemove = { removing = g },
                    )
                }
            }
        }
    }
    removing?.let { g ->
        ConfirmDialog(
            title = "Remove “${g.name}”?",
            body = "Its key is revoked immediately and the agent stops reporting. Its devices and history are deleted from this household. This cannot be undone; to monitor again you would pair it afresh.",
            confirmLabel = "Remove gateway",
            destructive = true,
            busy = vm.busy,
            error = vm.error,
            onConfirm = { vm.remove(household.id, g.id) { removing = null } },
            onDismiss = { removing = null },
        )
    }
}

@Composable
private fun PairCard(enrollment: EnrollmentDto?, busy: Boolean, onPair: (String) -> Unit, onDone: () -> Unit) {
    var name by remember { mutableStateOf("") }
    GlassCard {
        Eyebrow("Pair a gateway")
        if (enrollment == null) {
            Muted("Creates a one-time pairing code, valid for 15 minutes. Run the Home Link agent on your router or an always-on computer and enter the code there.")
            Muted("Once paired, members of this household can see the devices on this network, including devices used by other people at home. Let them know, and use Home Link only on networks you are responsible for.")
            OutlinedTextField(name, { name = it.take(60) }, label = { Text("Gateway name") }, placeholder = { Text("e.g. Living-room router") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            Button(onClick = { onPair(name) }, enabled = name.isNotBlank() && !busy) { Text("Create pairing code") }
        } else {
            Text("Pairing code for ${enrollment.gatewayName}", style = MaterialTheme.typography.titleMedium)
            SelectionContainer { Text(enrollment.enrollmentCode, fontFamily = FontFamily.Monospace, fontSize = 22.sp, modifier = Modifier.padding(vertical = 8.dp)) }
            Muted("Expires ${dateTime(enrollment.expiresAt)}. It works once and is never shown again.")
            Text("homelink-agent enroll --api <server> --code ${enrollment.enrollmentCode}", fontFamily = FontFamily.Monospace, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
            TextButton(onClick = onDone) { Text("Done") }
        }
    }
}

@Composable
private fun GatewayCard(g: GatewayDto, canCommand: Boolean, canRemove: Boolean, busy: Boolean, onCommand: (String) -> Unit, onRemove: () -> Unit) {
    GlassCard {
        if (g.isDevelopment) Pill("Development · simulated devices", Tone.Warn)
        Text(g.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            StatusDot(gatewayTone(g.status))
            Spacer(Modifier.width(8.dp))
            Muted("${g.status.replaceFirstChar { it.uppercase() }} · seen ${relativeTime(g.lastSeenAt)}")
        }
        if (g.status == "offline") Muted("No check-in for a while. Make sure the gateway has power and internet, and the agent is running.")
        if (g.updateAvailable) Muted("A newer agent version is available.")
        Spacer(Modifier.height(6.dp))
        KeyValue("Agent", listOfNotNull(g.agentVersion, g.platform).joinToString(" · ").ifEmpty { "—" })
        KeyValue("Key fingerprint", g.keyFingerprint ?: "—")
        KeyValue("Key rotated", g.keyRotatedAt?.let { dateTime(it) } ?: "Never (original pairing key)")
        KeyValue("Paired", dateTime(g.createdAt))
        if (canCommand && "commands.v1" in g.capabilities && g.status != "pending") {
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onCommand("status.refresh") }, enabled = !busy) { Text("Refresh status") }
                if ("devices.read" in g.capabilities) OutlinedButton(onClick = { onCommand("inventory.refresh") }, enabled = !busy) { Text("Refresh devices") }
            }
        }
        if (canRemove) TextButton(onClick = onRemove, enabled = !busy, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) { Text("Remove gateway") }
    }
}
