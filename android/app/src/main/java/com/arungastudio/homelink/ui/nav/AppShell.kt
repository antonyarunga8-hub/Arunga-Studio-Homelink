package com.arungastudio.homelink.ui.nav

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.arungastudio.homelink.data.api.HouseholdDto
import com.arungastudio.homelink.data.api.HouseholdRole
import com.arungastudio.homelink.data.api.UserDto
import com.arungastudio.homelink.ui.components.*
import com.arungastudio.homelink.ui.screens.*
import com.arungastudio.homelink.ui.theme.LocalTokens

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("overview", "Overview", Icons.Filled.Home),
    Tab("devices", "Devices", Icons.Filled.Devices),
    Tab("diagnostics", "Diagnostics", Icons.Filled.NetworkCheck),
    Tab("alerts", "Alerts", Icons.Filled.Notifications),
    Tab("more", "More", Icons.Filled.Menu),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppShell(
    user: UserDto,
    households: List<HouseholdDto>,
    household: HouseholdDto,
    unread: Int,
    theme: String,
    startSection: String?,
    onSectionOpened: () -> Unit,
    onSelectHousehold: (String) -> Unit,
    onRefreshUnread: () -> Unit,
    onTheme: (String) -> Unit,
    onSignOut: () -> Unit,
    onAccountGone: () -> Unit,
    onCreateHousehold: () -> Unit,
    nav: NavHostController = rememberNavController(),
) {
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route ?: "overview"
    val isTab = TABS.any { it.route == route }
    var pickerOpen by remember { mutableStateOf(false) }

    LaunchedEffect(startSection) {
        when (startSection) {
            "notifications" -> nav.navigate("alerts") { launchSingleTop = true }
            "diagnostics" -> nav.navigate("diagnostics") { launchSingleTop = true }
            "gateways" -> nav.navigate("gateways") { launchSingleTop = true }
            "devices" -> nav.navigate("devices") { launchSingleTop = true }
        }
        if (startSection != null) onSectionOpened()
    }

    Scaffold(
        containerColor = Color.Transparent,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
                navigationIcon = {
                    if (!isTab) IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
                },
                title = {
                    Column(Modifier.clickable(role = Role.Button, onClickLabel = "Switch household") { pickerOpen = true }) {
                        Text(household.name, style = MaterialTheme.typography.titleMedium)
                        Muted("Your role: ${HouseholdRole.label(household.role)} ▾")
                    }
                },
            )
        },
        bottomBar = {
            NavigationBar(containerColor = LocalTokens.current.glass) {
                TABS.forEach { t ->
                    NavigationBarItem(
                        selected = route == t.route,
                        onClick = {
                            nav.navigate(t.route) {
                                popUpTo("overview") { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = {
                            if (t.route == "alerts" && unread > 0) {
                                BadgedBox(badge = { Badge { Text(if (unread > 99) "99+" else unread.toString()) } }) { Icon(t.icon, contentDescription = null) }
                            } else {
                                Icon(t.icon, contentDescription = null)
                            }
                        },
                        label = { Text(t.label, letterSpacing = 0.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        modifier = if (t.route == "alerts" && unread > 0) Modifier.background(Color.Transparent) else Modifier,
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            NavHost(nav, startDestination = "overview") {
                composable("overview") { OverviewScreen(household.id, onDevices = { nav.navigate("devices") }, onGateways = { nav.navigate("gateways") }) }
                composable("devices") { DevicesScreen(household, onOpen = { nav.navigate("device/$it") }) }
                composable("device/{id}", arguments = listOf(navArgument("id") { type = NavType.StringType })) {
                    DeviceDetailScreen(household, it.arguments?.getString("id").orEmpty())
                }
                composable("diagnostics") { DiagnosticsScreen(household) }
                composable("alerts") { AlertsScreen(household, onChanged = onRefreshUnread) }
                composable("more") { MoreScreen(household, onOpen = { r -> nav.navigate(r) }) }
                composable("gateways") { GatewaysScreen(household) }
                composable("members") { MembersScreen(household) }
                composable("account") { AccountScreen(user, theme, onTheme, onSignOut, onAccountGone) }
            }
        }
    }

    if (pickerOpen) {
        AlertDialog(
            onDismissRequest = { pickerOpen = false },
            title = { Text("Households") },
            text = {
                LazyColumn {
                    items(households.size) { i ->
                        val h = households[i]
                        ListItem(
                            headlineContent = { Text(h.name) },
                            supportingContent = { Text(HouseholdRole.label(h.role)) },
                            leadingContent = { RadioButton(selected = h.id == household.id, onClick = null) },
                            modifier = Modifier.selectable(h.id == household.id, role = Role.RadioButton) {
                                pickerOpen = false
                                if (h.id != household.id) onSelectHousehold(h.id)
                            },
                        )
                    }
                }
            },
            confirmButton = { TextButton(onClick = { pickerOpen = false; onCreateHousehold() }) { Text("New household") } },
            dismissButton = { TextButton(onClick = { pickerOpen = false }) { Text("Close") } },
        )
    }
}

@Composable
fun MoreScreen(household: HouseholdDto, onOpen: (String) -> Unit) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxSize()) {
        item { ScreenTitle("More", household.name) }
        item { MoreRow("Gateways", "Pair, check and remove gateways", Icons.Filled.Router) { onOpen("gateways") } }
        item { MoreRow("Members & access", "Who can see this household, and their roles", Icons.Filled.Group) { onOpen("members") } }
        item { MoreRow("Account & security", "Profile, password, sessions, your data", Icons.Filled.Person) { onOpen("account") } }
        item { Muted("Household settings, alert preferences and the activity log are in the HomeLink web app.") }
    }
}

@Composable
private fun MoreRow(title: String, body: String, icon: ImageVector, onClick: () -> Unit) {
    GlassCard(Modifier.clickable(role = Role.Button, onClick = onClick)) {
        Row {
            Icon(icon, contentDescription = null, tint = LocalTokens.current.accent)
            Spacer(Modifier.width(14.dp))
            Column {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Muted(body)
            }
        }
    }
}
