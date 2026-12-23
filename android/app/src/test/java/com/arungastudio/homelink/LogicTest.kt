package com.arungastudio.homelink

import com.arungastudio.homelink.data.api.DeviceDto
import com.arungastudio.homelink.data.api.HouseholdRole
import com.arungastudio.homelink.ui.passwordProblem
import com.arungastudio.homelink.ui.relativeMillis
import com.arungastudio.homelink.ui.screens.canManage
import com.arungastudio.homelink.ui.screens.describeAgent
import com.arungastudio.homelink.ui.screens.extractInviteToken
import com.arungastudio.homelink.ui.screens.filterDevices
import com.arungastudio.homelink.ui.screens.grantableRoles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private fun device(id: String, name: String, mac: String, masked: Boolean, online: Boolean = true, label: String? = null) = DeviceDto(
        id = id, gatewayId = "g", displayName = name, label = label, mac = mac, macMasked = masked, connection = "wifi",
        online = online, category = "unknown", categorySource = "unclassified", source = "measured", identity = "discovered",
        firstSeenAt = "2026-01-01T00:00:00Z", lastSeenAt = "2026-01-01T00:00:00Z",
    )

    @Test
    fun maskedMacsAreNotSearchable() {
        val list = listOf(device("1", "Phone", "aa:bb:**:**:**:01", masked = true), device("2", "TV", "aa:bb:cc:dd:ee:02", masked = false))
        assertEquals(listOf("2"), filterDevices(list, "aa:bb", "all").map { it.id })
        assertEquals(listOf("1"), filterDevices(list, "phone", "all").map { it.id })
    }

    @Test
    fun filtersAndSortsOnlineFirst() {
        val list = listOf(device("1", "b", "x", false, online = false), device("2", "a", "y", false, online = true, label = "a"))
        assertEquals(listOf("2", "1"), filterDevices(list, "", "all").map { it.id })
        assertEquals(listOf("1"), filterDevices(list, "", "unnamed").map { it.id })
        assertEquals(listOf("1"), filterDevices(list, "", "offline").map { it.id })
    }

    @Test
    fun roleGrantsMatchServerRules() {
        assertEquals(listOf(HouseholdRole.ADMIN, HouseholdRole.NETWORK_MANAGER, HouseholdRole.MEMBER, HouseholdRole.VIEWER), grantableRoles(HouseholdRole.OWNER))
        assertEquals(listOf(HouseholdRole.NETWORK_MANAGER, HouseholdRole.MEMBER, HouseholdRole.VIEWER), grantableRoles(HouseholdRole.ADMIN))
        assertTrue(grantableRoles(HouseholdRole.VIEWER).isEmpty())
        assertFalse(canManage(HouseholdRole.ADMIN, HouseholdRole.ADMIN))
        assertTrue(canManage(HouseholdRole.ADMIN, HouseholdRole.MEMBER))
        assertFalse(canManage(HouseholdRole.MEMBER, HouseholdRole.OWNER))
    }

    @Test
    fun inviteTokensAreExtractedFromLinksOrCodes() {
        val t = "A".repeat(43)
        assertEquals(t, extractInviteToken("https://app.example/invite#token=$t"))
        assertEquals(t, extractInviteToken("  $t "))
        assertNull(extractInviteToken("https://evil.example/invite#token=../../etc"))
        assertNull(extractInviteToken("short"))
    }

    @Test
    fun passwordRulesMatchServer() {
        assertEquals("Use at least 12 characters.", passwordProblem("short"))
        assertNull(passwordProblem("twelve chars"))
        assertEquals("Use at most 128 characters.", passwordProblem("x".repeat(129)))
    }

    @Test
    fun relativeTimeIsHuman() {
        assertEquals("just now", relativeMillis(10_000))
        assertEquals("5 minutes ago", relativeMillis(5 * 60_000))
        assertEquals("3 hours ago", relativeMillis(3 * 3_600_000))
        assertEquals("yesterday", relativeMillis(30 * 3_600_000))
    }

    @Test
    fun sessionsAreDescribedReadably() {
        assertEquals("Home Link app on Android", describeAgent("HomeLink-Android/0.1.0 (Android 15)"))
        assertEquals("Chrome on Windows", describeAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"))
        assertEquals("Unknown device", describeAgent(null))
    }
}
