package com.arungastudio.homelink.ui.screens

import android.content.Intent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.BuildConfig
import com.arungastudio.homelink.data.api.*
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.*
import com.arungastudio.homelink.ui.components.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

data class MembersData(val members: List<MemberDto>, val invitations: List<InvitationDto>)

/** Roles an actor may grant: strictly lower than their own; never owner. */
fun grantableRoles(actor: HouseholdRole): List<HouseholdRole> =
    HouseholdRole.entries.filter { it != HouseholdRole.OWNER && it.rank < actor.rank }

fun canManage(actor: HouseholdRole, target: HouseholdRole): Boolean = actor.rank > target.rank

@HiltViewModel
class MembersViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var state by mutableStateOf<UiState<MembersData>>(UiState.Loading); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set
    var created by mutableStateOf<InvitationDto?>(null); private set

    fun load(h: String, canInvite: Boolean) = viewModelScope.launch {
        state = try {
            val members = repo.members(h)
            val invitations = if (canInvite) repo.invitations(h).filter { it.status == "pending" } else emptyList()
            UiState.Ready(MembersData(members, invitations))
        } catch (e: ApiException) {
            state.afterFailure(e)
        }
    }

    private fun act(h: String, canInvite: Boolean, block: suspend () -> Unit) = viewModelScope.launch {
        busy = true
        error = null
        try {
            block()
            load(h, canInvite).join()
        } catch (e: ApiException) {
            error = e.message
        } finally {
            busy = false
        }
    }

    fun invite(h: String, role: String, hours: Int) = act(h, true) { created = repo.createInvitation(h, role, hours) }
    fun revoke(h: String, id: String) = act(h, true) { repo.revokeInvitation(h, id) }
    fun setRole(h: String, u: String, role: String, canInvite: Boolean) = act(h, canInvite) { repo.updateMemberRole(h, u, role) }
    fun remove(h: String, u: String, canInvite: Boolean, done: () -> Unit) = act(h, canInvite) { repo.removeMember(h, u); done() }
    fun clearCreated() { created = null }
}

@Composable
fun MembersScreen(household: HouseholdDto, vm: MembersViewModel = hiltViewModel()) {
    if (!household.can("members.read")) {
        Column(Modifier.padding(16.dp)) { PermissionDenied("the member list") }
        return
    }
    val canInvite = household.can("members.invite")
    val canManageMembers = household.can("members.manage")
    val me = HouseholdRole.of(household.role) ?: HouseholdRole.VIEWER
    LaunchedEffect(household.id) { vm.load(household.id, canInvite) }
    var removing by remember { mutableStateOf<MemberDto?>(null) }
    val context = LocalContext.current

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("Members & access", household.name) }
        item { InlineError(vm.error) }
        when (val s = vm.state) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.load(household.id, canInvite) } }
            is UiState.Ready -> {
                item { RefreshProblem(s.refreshError) { vm.load(household.id, canInvite) } }
                items(s.data.members, key = { it.userId }) { m ->
                    val role = HouseholdRole.of(m.role) ?: HouseholdRole.VIEWER
                    GlassCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(m.displayName + if (m.isYou) " (you)" else "", style = MaterialTheme.typography.bodyMedium)
                                Muted(listOfNotNull(m.email, "joined ${relativeTime(m.joinedAt)}").joinToString(" · "))
                            }
                            Pill(role.label, if (role == HouseholdRole.OWNER) Tone.Accent else Tone.Neutral)
                        }
                        if (canManageMembers && !m.isYou && canManage(me, role)) {
                            Spacer(Modifier.height(8.dp))
                            RolePicker(grantableRoles(me), role, enabled = !vm.busy) { vm.setRole(household.id, m.userId, it.wire, canInvite) }
                            TextButton(onClick = { removing = m }, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) { Text("Remove from household") }
                        }
                    }
                }
                if (canInvite) {
                    item { InviteCard(grantableRoles(me), vm.busy) { role, hours -> vm.invite(household.id, role, hours) } }
                    vm.created?.token?.let { token ->
                        item {
                            val link = "${BuildConfig.WEB_BASE_URL.trimEnd('/')}/invite#token=$token"
                            GlassCard {
                                Text("Invitation created", style = MaterialTheme.typography.titleMedium)
                                Muted("Share this link with the person you're inviting. It is shown only once and works for one person.")
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                                    Button(onClick = {
                                        val send = Intent(Intent.ACTION_SEND).apply {
                                            type = "text/plain"
                                            putExtra(Intent.EXTRA_TEXT, "Join ${household.name} on Home Link: $link")
                                        }
                                        context.startActivity(Intent.createChooser(send, "Share invitation"))
                                    }) { Text("Share link") }
                                    TextButton(onClick = vm::clearCreated) { Text("Done") }
                                }
                            }
                        }
                    }
                    if (s.data.invitations.isNotEmpty()) item { Eyebrow("Pending invitations") }
                    items(s.data.invitations, key = { it.id }) { inv ->
                        GlassCard {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(HouseholdRole.label(inv.role), style = MaterialTheme.typography.bodyMedium)
                                    Muted("${inv.email ?: "anyone with the link"} · expires ${timeUntil(inv.expiresAt)}")
                                }
                                TextButton(onClick = { vm.revoke(household.id, inv.id) }, enabled = !vm.busy) { Text("Revoke") }
                            }
                        }
                    }
                }
            }
        }
    }
    removing?.let { m ->
        ConfirmDialog(
            title = "Remove ${m.displayName}?",
            body = "They lose access to this household straight away. You can invite them again later.",
            confirmLabel = "Remove",
            destructive = true,
            busy = vm.busy,
            error = vm.error,
            onConfirm = { vm.remove(household.id, m.userId, canInvite) { removing = null } },
            onDismiss = { removing = null },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RolePicker(options: List<HouseholdRole>, current: HouseholdRole, enabled: Boolean, onPick: (HouseholdRole) -> Unit) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { if (enabled) open = it }) {
        OutlinedTextField(
            value = current.label, onValueChange = {}, readOnly = true, label = { Text("Role") }, enabled = enabled,
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth(),
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { r -> DropdownMenuItem(text = { Text(r.label) }, onClick = { open = false; if (r != current) onPick(r) }) }
        }
    }
}

@Composable
private fun InviteCard(roles: List<HouseholdRole>, busy: Boolean, onInvite: (String, Int) -> Unit) {
    var role by remember(roles) { mutableStateOf(roles.firstOrNull { it == HouseholdRole.MEMBER } ?: roles.lastOrNull()) }
    var hours by remember { mutableIntStateOf(72) }
    GlassCard {
        Eyebrow("Invite someone")
        if (role == null) {
            Muted("Your role cannot grant any roles.")
            return@GlassCard
        }
        RolePicker(roles, role!!, enabled = !busy) { role = it }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
            listOf(24 to "1 day", 72 to "3 days", 168 to "7 days").forEach { (h, label) -> FilterChip(selected = hours == h, onClick = { hours = h }, label = { Text(label) }) }
        }
        Spacer(Modifier.height(8.dp))
        Button(onClick = { onInvite(role!!.wire, hours) }, enabled = !busy) { Text("Create invitation") }
    }
}
