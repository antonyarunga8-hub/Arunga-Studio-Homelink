package com.arungastudio.homelink.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.repo.Repository
import com.arungastudio.homelink.ui.components.*
import com.arungastudio.homelink.ui.isEmail
import com.arungastudio.homelink.ui.passwordProblem
import com.arungastudio.homelink.ui.theme.LocalTokens
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import java.time.ZoneId
import javax.inject.Inject

@HiltViewModel
class AuthViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set
    var notice by mutableStateOf<String?>(null); private set

    private fun run(block: suspend () -> Unit) = viewModelScope.launch {
        busy = true
        error = null
        try {
            block()
        } catch (e: ApiException) {
            error = e.message
        } finally {
            busy = false
        }
    }

    fun login(email: String, password: String) = run { repo.login(email, password) }
    fun register(name: String, email: String, password: String) = run { repo.register(name, email, password) }
    fun reset(email: String) = run {
        repo.requestPasswordReset(email)
        notice = "If an account exists for that address, a reset link is on its way. Open it on any device to choose a new password."
    }
    fun clearError() { error = null }
}

@Composable
fun AuthScreen(expired: Boolean, vm: AuthViewModel = hiltViewModel()) {
    var mode by rememberSaveable { mutableStateOf("login") }
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var touched by remember { mutableStateOf(false) }

    val emailErr = if (touched && !isEmail(email)) "Enter a valid email address." else null
    val pwErr = if (touched && mode == "register") passwordProblem(password) else if (touched && password.isEmpty() && mode == "login") "Enter your password." else null
    val nameErr = if (touched && mode == "register" && name.isBlank()) "Tell us what to call you." else null

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp).imePadding(),
        verticalArrangement = Arrangement.Center,
    ) {
        BrandLogo()
        Spacer(Modifier.height(24.dp))
        if (expired) {
            OfflineNotice("Your session ended. Please sign in again.")
            Spacer(Modifier.height(12.dp))
        }
        GlassCard {
            Text(
                when (mode) { "register" -> "Create your account"; "reset" -> "Reset your password"; else -> "Sign in" },
                style = MaterialTheme.typography.titleMedium,
            )
            Spacer(Modifier.height(12.dp))
            if (mode == "register") {
                OutlinedTextField(name, { name = it }, label = { Text("Your name") }, singleLine = true, isError = nameErr != null,
                    supportingText = nameErr?.let { { Text(it) } }, modifier = Modifier.fillMaxWidth())
            }
            OutlinedTextField(
                email, { email = it }, label = { Text("Email") }, singleLine = true, isError = emailErr != null,
                supportingText = emailErr?.let { { Text(it) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth(),
            )
            if (mode != "reset") {
                OutlinedTextField(
                    password, { password = it }, label = { Text("Password") }, singleLine = true, isError = pwErr != null,
                    supportingText = { Text(pwErr ?: if (mode == "register") "At least 12 characters." else "") },
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            InlineError(vm.error)
            vm.notice?.takeIf { mode == "reset" }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = LocalTokens.current.good, modifier = Modifier.padding(top = 6.dp)) }
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    touched = true
                    val ok = isEmail(email) && when (mode) {
                        "register" -> name.isNotBlank() && passwordProblem(password) == null
                        "login" -> password.isNotEmpty()
                        else -> true
                    }
                    if (!ok) return@Button
                    when (mode) {
                        "register" -> vm.register(name, email, password)
                        "reset" -> vm.reset(email)
                        else -> vm.login(email, password)
                    }
                },
                enabled = !vm.busy,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(if (vm.busy) "Please wait…" else when (mode) { "register" -> "Create account"; "reset" -> "Send reset link"; else -> "Sign in" })
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { mode = if (mode == "login") "register" else "login"; touched = false; vm.clearError() }) {
                    Text(if (mode == "login") "Create an account" else "Back to sign in")
                }
                if (mode == "login") TextButton(onClick = { mode = "reset"; touched = false; vm.clearError() }) { Text("Forgot password?") }
            }
        }
        Spacer(Modifier.height(16.dp))
        Muted("HomeLink monitors your home network through a gateway you pair. It never opens your router to the internet.")
    }
}

@Composable
fun OfflineNotice(text: String) {
    val t = LocalTokens.current
    Surface(color = t.warn.copy(alpha = 0.12f), shape = MaterialTheme.shapes.medium) {
        Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.fillMaxWidth().padding(12.dp))
    }
}

@HiltViewModel
class OnboardingViewModel @Inject constructor(private val repo: Repository) : ViewModel() {
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set

    fun create(name: String, onDone: (String) -> Unit) = viewModelScope.launch {
        busy = true
        error = null
        try {
            val tz = runCatching { ZoneId.systemDefault().id }.getOrNull()?.takeIf { it.contains('/') } ?: "Africa/Nairobi"
            onDone(repo.createHousehold(name, tz).id)
        } catch (e: ApiException) {
            error = e.message
        } finally {
            busy = false
        }
    }

    fun accept(token: String, onDone: (String) -> Unit) = viewModelScope.launch {
        busy = true
        error = null
        try {
            onDone(repo.acceptInvitation(token).householdId)
        } catch (e: ApiException) {
            error = e.message
        } finally {
            busy = false
        }
    }
}

/** Shown when the signed-in user has no household yet, or adds another one ([onCancel] is then set). */
@Composable
fun OnboardingScreen(onCreated: (String) -> Unit, onSignOut: () -> Unit, onCancel: (() -> Unit)? = null, vm: OnboardingViewModel = hiltViewModel()) {
    BackHandler(enabled = onCancel != null) { onCancel?.invoke() }
    var name by rememberSaveable { mutableStateOf("") }
    var invite by rememberSaveable { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp).imePadding(), verticalArrangement = Arrangement.Center) {
        if (onCancel == null) {
            BrandLogo()
            Spacer(Modifier.height(24.dp))
            ScreenTitle("Set up your household", "Welcome")
        } else ScreenTitle("Add a household")
        GlassCard {
            Muted("A household holds your gateways, devices and the people who can see them. You will be its owner.")
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(name, { name = it.take(80) }, label = { Text("Household name") }, placeholder = { Text("e.g. Kilimani home") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(12.dp))
            Button(onClick = { vm.create(name, onCreated) }, enabled = name.isNotBlank() && !vm.busy, modifier = Modifier.fillMaxWidth()) { Text("Create household") }
        }
        Spacer(Modifier.height(16.dp))
        GlassCard {
            Text("Joining someone else's household?", style = MaterialTheme.typography.titleMedium)
            Muted("Paste the invitation link or code they sent you.")
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(invite, { invite = it }, label = { Text("Invitation link or code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            val token = extractInviteToken(invite)
            OutlinedButton(onClick = { token?.let { vm.accept(it, onCreated) } }, enabled = token != null && !vm.busy) { Text("Join household") }
        }
        InlineError(vm.error)
        Spacer(Modifier.height(16.dp))
        if (onCancel != null) TextButton(onClick = onCancel) { Text("Cancel") }
        else TextButton(onClick = onSignOut) { Text("Sign out") }
    }
}

/** Accepts a full invite link (…/invite#token=XYZ) or the bare token. */
fun extractInviteToken(input: String): String? {
    val raw = input.trim().substringAfter("token=", input.trim()).substringBefore('&')
    return raw.takeIf { Regex("^[A-Za-z0-9_-]{32,64}$").matches(it) }
}
