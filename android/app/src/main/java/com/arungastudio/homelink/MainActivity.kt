package com.arungastudio.homelink

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.arungastudio.homelink.data.auth.SessionState
import com.arungastudio.homelink.data.repo.Prefs
import com.arungastudio.homelink.ui.AppViewModel
import com.arungastudio.homelink.ui.UiState
import com.arungastudio.homelink.ui.components.ErrorState
import com.arungastudio.homelink.ui.components.LoadingState
import com.arungastudio.homelink.ui.components.Muted
import com.arungastudio.homelink.ui.nav.AppShell
import com.arungastudio.homelink.ui.screens.AuthScreen
import com.arungastudio.homelink.ui.screens.OnboardingScreen
import com.arungastudio.homelink.ui.theme.HomeLinkTheme
import com.arungastudio.homelink.ui.theme.LocalTokens
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : FragmentActivity() {
    private val app: AppViewModel by viewModels()
    @Inject lateinit var prefs: Prefs

    /** Household and section from a homelink://h/<id>/<section> link. */
    private var deepLink by mutableStateOf<Pair<String, String?>?>(null)
    private var unlocked by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        splash.setKeepOnScreenCondition { app.sessionState.value is SessionState.Loading }
        enableEdgeToEdge()
        readDeepLink(intent)
        unlocked = !prefs.biometricLock
        setContent {
            val theme by app.theme.collectAsStateWithLifecycle()
            HomeLinkTheme(theme) {
                Box(Modifier.fillMaxSize().background(LocalTokens.current.background)) {
                    if (!unlocked) LockScreen(::promptUnlock) else Root(theme)
                }
            }
        }
        if (!unlocked) promptUnlock()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readDeepLink(intent)
    }

    private fun readDeepLink(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "homelink" || uri.host != "h") return
        val parts = uri.pathSegments
        val id = parts.getOrNull(0)?.takeIf { Regex("^[a-f0-9]{24}$").matches(it) } ?: return
        deepLink = id to parts.getOrNull(1)
    }

    private fun promptUnlock() {
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                unlocked = true
            }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock Home Link")
                .setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
                .build(),
        )
    }

    @Composable
    private fun Root(theme: String) {
        val session by app.sessionState.collectAsStateWithLifecycle()
        val households by app.households.collectAsStateWithLifecycle()
        val selected by app.selectedId.collectAsStateWithLifecycle()
        val unread by app.unread.collectAsStateWithLifecycle()
        var creating by remember { mutableStateOf(false) }

        LaunchedEffect(deepLink, households) {
            val link = deepLink ?: return@LaunchedEffect
            val list = (households as? UiState.Ready)?.data ?: return@LaunchedEffect
            if (list.any { it.id == link.first }) app.select(link.first)
        }

        when (val s = session) {
            SessionState.Loading -> LoadingState("Signing you in…")
            is SessionState.SignedOut -> AuthScreen(expired = s.expired)
            is SessionState.SignedIn -> when (val h = households) {
                UiState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingState() }
                is UiState.Error -> Column(Modifier.padding(16.dp).statusBarsPadding()) { ErrorState(h.message) { app.loadHouseholds() } }
                is UiState.Ready -> {
                    val current = h.data.firstOrNull { it.id == selected }
                    if (current == null || creating) {
                        OnboardingScreen(
                            onCreated = { id -> creating = false; app.select(id); app.loadHouseholds() },
                            onSignOut = { app.signOut() },
                        )
                    } else {
                        AppShell(
                            user = s.user,
                            households = h.data,
                            household = current,
                            unread = unread,
                            theme = theme,
                            startSection = deepLink?.takeIf { it.first == current.id }?.second,
                            onSelectHousehold = app::select,
                            onRefreshUnread = { app.refreshUnread() },
                            onTheme = app::setTheme,
                            onSignOut = { app.signOut() },
                            onAccountGone = app::onAccountGone,
                            onCreateHousehold = { creating = true },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun LockScreen(onUnlock: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text("Home Link is locked")
        Muted("Unlock with your fingerprint, face or screen lock.")
        Spacer(Modifier.height(16.dp))
        Button(onClick = onUnlock) { Text("Unlock") }
    }
}
