package com.arungastudio.homelink

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.arungastudio.homelink.ui.components.DevDataBanner
import com.arungastudio.homelink.ui.components.ErrorState
import com.arungastudio.homelink.ui.components.HealthRing
import com.arungastudio.homelink.ui.theme.HomeLinkTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Instrumented UI tests: need an emulator or device (connectedDebugAndroidTest). */
@RunWith(AndroidJUnit4::class)
class ComponentsUiTest {
    @get:Rule val rule = createComposeRule()

    @Test
    fun healthRingIsAnnouncedAsText() {
        rule.setContent { HomeLinkTheme { HealthRing(72, "degraded") } }
        rule.onNodeWithContentDescription("Network health 72 out of 100, Degraded").assertIsDisplayed()
    }

    @Test
    fun devBannerSaysDataIsSimulated() {
        rule.setContent { HomeLinkTheme { DevDataBanner() } }
        rule.onNodeWithContentDescription("Note: development data. Device inventory is simulated.").assertIsDisplayed()
    }

    @Test
    fun errorStateOffersRetry() {
        var retried = false
        rule.setContent { HomeLinkTheme { ErrorState("Can't reach Home Link. Check your connection and try again.") { retried = true } } }
        rule.onNodeWithText("You're offline").assertIsDisplayed()
        rule.onNodeWithText("Try again").performClick()
        assertTrue(retried)
    }
}
