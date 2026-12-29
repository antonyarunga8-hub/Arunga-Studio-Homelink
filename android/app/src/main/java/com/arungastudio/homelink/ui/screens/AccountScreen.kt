package com.arungastudio.homelink.ui.screens

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.SessionDto
import com.arungastudio.homelink.data.api.UserDto
import com.arungastudio.homelink.data.repo.Prefs
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.UiState
import com.arungastudio.homelink.ui.components.*
import com.arungastudio.homelink.ui.passwordProblem
import com.arungastudio.homelink.ui.relativeTime
import com.arungastudio.homelink.work.AlertSyncWorker
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Weak biometrics are enough here (no key depends on them) and, unlike strong ones, combine with the screen lock on every Android version. */
const val LOCK_AUTHENTICATORS = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL

@HiltViewModel
class AccountViewModel @Inject constructor(private val repo: Repository, val prefs: Prefs) : ViewModel() {
    var sessions by mutableStateOf<UiState<List<SessionDto>>>(UiState.Loading); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set
    var notice by mutableStateOf<String?>(null); private set

    fun loadSessions() = viewModelScope.launch {
        sessions = try {
            UiState.Ready(repo.sessions())
        } catch (e: ApiException) {
            UiState.Error(e.message, e.code)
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

    fun saveName(name: String) = act { repo.updateProfile(name); notice = "Name saved." }
    fun verifyEmail() = act { repo.requestEmailVerification(); notice = "Verification email requested. Open the link on any device." }
    fun changePassword(current: String, new: String, done: () -> Unit) = act {
        repo.changePassword(current, new)
        notice = "Password changed. Other devices have been signed out."
        loadSessions()
        done()
    }
    fun revoke(id: String) = act { repo.revokeSession(id); loadSessions() }
    fun signOutEverywhere(after: () -> Unit) = act { repo.signOutEverywhere(); after() }
    fun export(open: () -> java.io.OutputStream?) = act {
        repo.exportAccount(open)
        notice = "Your data was saved as JSON."
    }
    fun delete(password: String, after: () -> Unit) = act { repo.deleteAccount(password); after() }
}

@Composable
fun AccountScreen(user: UserDto, theme: String, onTheme: (String) -> Unit, onSignOut: () -> Unit, onAccountGone: () -> Unit, vm: AccountViewModel = hiltViewModel()) {
    LaunchedEffect(Unit) { vm.loadSessions() }
    val context = LocalContext.current
    var name by remember(user.displayName) { mutableStateOf(user.displayName) }
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }
    var deleting by remember { mutableStateOf(false) }
    var biometric by remember { mutableStateOf(vm.prefs.biometricLock) }
    var alerts by remember { mutableStateOf(vm.prefs.backgroundAlerts) }
    val biometricAvailable = remember {
        BiometricManager.from(context).canAuthenticate(LOCK_AUTHENTICATORS) == BiometricManager.BIOMETRIC_SUCCESS
    }
    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        alerts = granted
        vm.prefs.backgroundAlerts = granted
        AlertSyncWorker.schedule(context, granted)
    }
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) vm.export { context.contentResolver.openOutputStream(uri) }
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("Account & security") }
        item {
            InlineError(vm.error)
            vm.notice?.let { Muted(it) }
        }
        item {
            GlassCard {
                Eyebrow("Profile")
                OutlinedTextField(name, { name = it.take(80) }, label = { Text("Display name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(onClick = { vm.saveName(name) }, enabled = !vm.busy && name.isNotBlank() && name.trim() != user.displayName, modifier = Modifier.padding(top = 8.dp)) { Text("Save name") }
                Spacer(Modifier.height(10.dp))
                Text(user.email, style = MaterialTheme.typography.bodyMedium)
                if (user.emailVerified) Pill("Verified", Tone.Good) else {
                    Pill("Not verified", Tone.Warn)
                    TextButton(onClick = vm::verifyEmail, enabled = !vm.busy, contentPadding = PaddingValues(0.dp)) { Text("Send verification email") }
                }
            }
        }
        item {
            GlassCard {
                Eyebrow("Appearance")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("system" to "Match system", "light" to "Light", "dark" to "Dark").forEach { (k, label) ->
                        FilterChip(selected = theme == k, onClick = { onTheme(k) }, label = { Text(label) })
                    }
                }
            }
        }
        item {
            GlassCard {
                Eyebrow("This device")
                SettingSwitch(
                    "Lock with fingerprint, face or screen lock",
                    if (biometricAvailable) "Asked when you open Home Link, or come back after a minute. Also hides the app in the recent apps list." else "Set up a screen lock on this phone to use this.",
                    // Always possible to turn off, even if the phone's screen lock was removed since.
                    checked = biometric, enabled = biometricAvailable || biometric,
                ) { on -> biometric = on; vm.prefs.biometricLock = on }
                SettingSwitch(
                    "Background alerts",
                    "Checks for new alerts about every 15 minutes while you're signed in. Not instant push.",
                    checked = alerts, enabled = true,
                ) { on ->
                    if (on && Build.VERSION.SDK_INT >= 33 && !AlertSyncWorker.canNotify(context)) {
                        notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    } else {
                        alerts = on
                        vm.prefs.backgroundAlerts = on
                        AlertSyncWorker.schedule(context, on)
                    }
                }
            }
        }
        item {
            GlassCard {
                Eyebrow("Change password")
                OutlinedTextField(currentPw, { currentPw = it }, label = { Text("Current password") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                val problem = if (newPw.isNotEmpty()) passwordProblem(newPw) else null
                OutlinedTextField(newPw, { newPw = it }, label = { Text("New password") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    isError = problem != null, supportingText = { Text(problem ?: "At least 12 characters.") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = { vm.changePassword(currentPw, newPw) { currentPw = ""; newPw = "" } },
                    enabled = !vm.busy && currentPw.isNotEmpty() && newPw.isNotEmpty() && problem == null,
                ) { Text("Change password") }
            }
        }
        item { Eyebrow("Where you're signed in") }
        when (val s = vm.sessions) {
            UiState.Loading -> item { LoadingState() }
            is UiState.Error -> item { ErrorState(s.message) { vm.loadSessions() } }
            is UiState.Ready -> items(s.data, key = { it.id }) { sess ->
                GlassCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(describeAgent(sess.userAgent), style = MaterialTheme.typography.bodyMedium)
                            Muted("Active ${relativeTime(sess.lastUsedAt)}")
                        }
                        if (sess.current) Pill("This device", Tone.Accent) else TextButton(onClick = { vm.revoke(sess.id) }, enabled = !vm.busy) { Text("Sign out") }
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onSignOut) { Text("Sign out") }
                OutlinedButton(onClick = { vm.signOutEverywhere(onAccountGone) }, enabled = !vm.busy) { Text("Sign out everywhere") }
            }
        }
        item {
            GlassCard {
                Eyebrow("Your data")
                Muted("Download a copy of the personal data Home Link holds about you, or delete your account.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    OutlinedButton(onClick = { exportLauncher.launch("homelink-export.json") }, enabled = !vm.busy) { Text("Export my data") }
                    TextButton(onClick = { deleting = true }, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) { Text("Delete account") }
                }
            }
        }
    }

    if (deleting) {
        var pw by remember { mutableStateOf("") }
        var confirm by remember { mutableStateOf("") }
        ConfirmDialog(
            title = "Delete your account?",
            body = "Your account and memberships are removed. Households you own must be transferred or deleted first. This cannot be undone.",
            confirmLabel = "Delete account",
            destructive = true,
            busy = vm.busy,
            error = vm.error,
            confirmEnabled = pw.isNotEmpty() && confirm == "DELETE",
            onConfirm = { vm.delete(pw) { deleting = false; onAccountGone() } },
            onDismiss = { deleting = false },
            extra = {
                Column {
                    OutlinedTextField(pw, { pw = it }, label = { Text("Password") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                    OutlinedTextField(confirm, { confirm = it }, label = { Text("Type DELETE to confirm") }, singleLine = true)
                }
            },
        )
    }
}

@Composable
private fun SettingSwitch(title: String, body: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onChange).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium)
            Muted(body)
        }
        Switch(checked = checked, onCheckedChange = null, enabled = enabled)
    }
}

/** A readable label for a session's user agent. */
fun describeAgent(ua: String?): String {
    if (ua.isNullOrBlank()) return "Unknown device"
    if (ua.startsWith("HomeLink-Android")) return "Home Link app on Android"
    if (ua.startsWith("HomeLink-iOS")) return "Home Link app on iPhone"
    val browser = when {
        "Edg/" in ua -> "Edge"
        "Chrome/" in ua -> "Chrome"
        "Firefox/" in ua -> "Firefox"
        "Safari/" in ua -> "Safari"
        else -> "Browser"
    }
    val os = when {
        "Windows" in ua -> "Windows"
        "Android" in ua -> "Android"
        "iPhone" in ua || "iPad" in ua -> "iOS"
        "Mac OS" in ua -> "macOS"
        "Linux" in ua -> "Linux"
        else -> null
    }
    return if (os != null) "$browser on $os" else browser
}
