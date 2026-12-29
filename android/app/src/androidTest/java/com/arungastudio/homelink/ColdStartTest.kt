package com.arungastudio.homelink

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.arungastudio.homelink.data.api.HomeLinkJson
import com.arungastudio.homelink.data.api.UserDto
import com.arungastudio.homelink.data.auth.KeystoreSecretStore
import com.arungastudio.homelink.data.auth.SessionManager
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Starts the real app (real Hilt graph, Keystore, Room and main thread) with no
 * server to talk to. Android stops an app that uses the network on its main
 * thread, which JVM unit tests cannot notice.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class ColdStartTest {
    @get:Rule val rule = createEmptyComposeRule()
    private val store = KeystoreSecretStore(ApplicationProvider.getApplicationContext())

    @After
    fun forget() {
        store.put(SessionManager.REFRESH_KEY, null)
        store.put(SessionManager.USER_KEY, null)
    }

    @Test
    fun opensWithASavedSessionWhenTheServerCannotBeReached() {
        val user = UserDto(id = "u1", email = "test@example.test", displayName = "Test", emailVerified = true, createdAt = "2026-01-01T00:00:00Z")
        store.put(SessionManager.REFRESH_KEY, "x".repeat(43))
        store.put(SessionManager.USER_KEY, HomeLinkJson.encodeToString(UserDto.serializer(), user))
        ActivityScenario.launch(MainActivity::class.java).use {
            // Nothing saved yet, so the household list reports the connection problem.
            rule.waitUntilAtLeastOneExists(hasText("Try again"), 45_000)
            rule.onNodeWithText("You're offline").assertExists()
        }
    }
}
