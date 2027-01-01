package com.arungastudio.homelink

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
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

    /** Headings stand on the background, not on a Material surface, and were black in the dark theme. */
    @Test
    fun textOnTheBackgroundIsReadableInBothThemes() {
        val seen = mutableListOf<Pair<Color, Color>>()
        rule.setContent {
            for (theme in listOf("dark", "light")) HomeLinkTheme(theme) { seen += LocalContentColor.current to MaterialTheme.colorScheme.background }
        }
        rule.waitForIdle()
        assertTrue(seen.size >= 2)
        for ((text, background) in seen) {
            val (low, high) = listOf(text.luminance(), background.luminance()).sorted()
            assertTrue("contrast of $text on $background", (high + 0.05f) / (low + 0.05f) >= 7f)
        }
    }

    @Test
    fun errorStateOffersRetry() {
        var retried = false
        rule.setContent { HomeLinkTheme { ErrorState("Can't reach HomeLink. Check your connection and try again.") { retried = true } } }
        rule.onNodeWithText("You're offline").assertIsDisplayed()
        rule.onNodeWithText("Try again").performClick()
        assertTrue(retried)
    }
}
