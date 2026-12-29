package com.arungastudio.homelink

import com.arungastudio.homelink.data.api.ApiException
import com.arungastudio.homelink.data.api.BearerInterceptor
import com.arungastudio.homelink.data.api.ClientHeaderInterceptor
import com.arungastudio.homelink.data.api.HomeLinkApi
import com.arungastudio.homelink.data.api.HomeLinkJson
import com.arungastudio.homelink.data.api.RefreshAuthenticator
import com.arungastudio.homelink.data.auth.MemorySecretStore
import com.arungastudio.homelink.data.auth.SessionManager
import com.arungastudio.homelink.data.auth.SessionState
import com.arungastudio.homelink.data.db.CacheDao
import com.arungastudio.homelink.data.db.CachedResponse
import com.arungastudio.homelink.data.repo.Repository
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.atomic.AtomicInteger

/**
 * Session and API client behaviour against a local MockWebServer that plays
 * the Home Link API. These are unit tests of the client; the real server is
 * covered by the server's own integration tests.
 */
class SessionAndApiTest {
    private lateinit var server: MockWebServer
    private lateinit var store: MemorySecretStore
    private lateinit var session: SessionManager
    private lateinit var api: HomeLinkApi

    private fun auth(access: String, refresh: String) =
        """{"user":{"id":"u1","email":"a@example.test","displayName":"A","emailVerified":true,"platformRole":"none","createdAt":"2026-01-01T00:00:00Z"},"accessToken":"$access","accessTokenExpiresAt":"2026-01-01T00:15:00Z","refreshToken":"$refresh"}"""

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        store = MemorySecretStore()
        val base = server.url("/").toString()
        val bare = OkHttpClient.Builder().addInterceptor(ClientHeaderInterceptor("test")).build()
        session = SessionManager(store, bare, base, HomeLinkJson)
        val client = OkHttpClient.Builder()
            .addInterceptor(ClientHeaderInterceptor("test"))
            .addInterceptor(BearerInterceptor(session))
            .authenticator(RefreshAuthenticator(session))
            .build()
        api = Retrofit.Builder().baseUrl(base).client(client)
            .addConverterFactory(HomeLinkJson.asConverterFactory("application/json".toMediaType()))
            .build().create(HomeLinkApi::class.java)
    }

    @After
    fun tearDown() = server.shutdown()

    @Test
    fun loginStoresRotatingRefreshTokenAndSendsNativeHeader() = runTest {
        server.enqueue(MockResponse().setBody(auth("A1", "R1".repeat(20))))
        val repo = Repository(api, session, FakeCache())
        repo.login("a@example.test", "correct horse battery")
        val req = server.takeRequest()
        assertEquals("native", req.getHeader("X-HL-Client"))
        assertEquals("R1".repeat(20), store.get(SessionManager.REFRESH_KEY))
        assertEquals("A1", session.accessToken)
        assertTrue(session.state.value is SessionState.SignedIn)
    }

    @Test
    fun expiredAccessTokenIsRefreshedOnceAndRequestRetried() = runTest {
        store.put(SessionManager.REFRESH_KEY, "OLD".repeat(15))
        session.onAuthenticated(HomeLinkJson.decodeFromString(com.arungastudio.homelink.data.api.AuthResponse.serializer(), auth("STALE", "OLD".repeat(15))))
        val refreshes = AtomicInteger()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.path == "/api/v1/auth/refresh" -> {
                    refreshes.incrementAndGet()
                    assertTrue(request.body.readUtf8().contains("OLD".repeat(15)))
                    MockResponse().setBody(auth("FRESH", "NEW".repeat(15)))
                }
                request.getHeader("Authorization") == "Bearer FRESH" -> MockResponse().setBody("""{"user":{"id":"u1","email":"a@example.test","displayName":"A","emailVerified":true,"createdAt":"2026-01-01T00:00:00Z"}}""")
                else -> MockResponse().setResponseCode(401).setBody("""{"error":{"code":"unauthorized","message":"Token expired"}}""")
            }
        }
        // Several calls fail at once; the refresh token must be spent only once.
        val results = (1..4).map { async { api.me() } }.awaitAll()
        assertEquals(4, results.size)
        assertEquals(1, refreshes.get())
        assertEquals("NEW".repeat(15), store.get(SessionManager.REFRESH_KEY))
    }

    @Test
    fun rejectedRefreshSignsOutAndForgetsToken() = runTest {
        store.put(SessionManager.REFRESH_KEY, "REUSED".repeat(8))
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"unauthorized","message":"Session expired"}}"""))
        session.restore()
        assertEquals(SessionState.SignedOut(expired = true), session.state.value)
        assertNull(store.get(SessionManager.REFRESH_KEY))
    }

    private fun decodeAuth(access: String, refresh: String) =
        HomeLinkJson.decodeFromString(com.arungastudio.homelink.data.api.AuthResponse.serializer(), auth(access, refresh))

    /** A new process: only what is in the secret store survives. */
    private fun restarted() = SessionManager(store, OkHttpClient(), server.url("/").toString(), HomeLinkJson)

    @Test
    fun offlineAtStartOpensTheAppWithTheSavedAccount() = runTest {
        session.onAuthenticated(decodeAuth("A", "KEEP".repeat(10)))
        val next = restarted()
        server.shutdown()
        next.restore()
        assertEquals("u1", (next.state.value as SessionState.SignedIn).user.id)
        assertNull(next.accessToken)
        assertEquals("KEEP".repeat(10), store.get(SessionManager.REFRESH_KEY))
    }

    @Test
    fun signingOutForgetsTheSavedAccount() = runTest {
        session.onAuthenticated(decodeAuth("A", "R".repeat(40)))
        session.clear()
        assertNull(store.get(SessionManager.USER_KEY))
        server.shutdown()
        val next = restarted()
        next.restore()
        assertEquals(SessionState.SignedOut(), next.state.value)
    }

    @Test
    fun aRefreshWithoutAnAnswerIsAConnectionProblemNotASignOut() = runTest {
        session.onAuthenticated(decodeAuth("STALE", "R".repeat(40)))
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) =
                MockResponse().setResponseCode(if (request.path == "/api/v1/auth/refresh") 503 else 401).setBody("{}")
        }
        try {
            Repository(api, session, FakeCache()).gateways("h1")
            throw AssertionError("expected failure")
        } catch (e: ApiException) {
            assertEquals("offline", e.code)
        }
        assertTrue(session.state.value is SessionState.SignedIn)
    }

    @Test
    fun refreshingNeverRunsOnTheCallersThread() = kotlinx.coroutines.runBlocking {
        // On a phone the caller is the main thread, where a network call crashes the app.
        store.put(SessionManager.REFRESH_KEY, "R".repeat(40))
        server.enqueue(MockResponse().setBody(auth("A", "N".repeat(40))))
        var usedThread: Thread? = null
        val client = OkHttpClient.Builder().addInterceptor { chain -> usedThread = Thread.currentThread(); chain.proceed(chain.request()) }.build()
        SessionManager(store, client, server.url("/").toString(), HomeLinkJson).restore()
        assertTrue(usedThread != null && usedThread !== Thread.currentThread())
        assertEquals("N".repeat(40), store.get(SessionManager.REFRESH_KEY))
    }

    @Test
    fun aWifiSignInPageIsNotTakenForAnAnswer() = runTest {
        session.onAuthenticated(decodeAuth("A", "KEEP".repeat(10)))
        server.enqueue(MockResponse().setBody("<html>Welcome to the hotel</html>"))
        val next = restarted()
        next.restore()
        assertTrue(next.state.value is SessionState.SignedIn)
        assertEquals("KEEP".repeat(10), store.get(SessionManager.REFRESH_KEY))
    }

    @Test
    fun signingOutDuringARefreshStaysSignedOut() = runTest {
        session.onAuthenticated(decodeAuth("STALE", "R".repeat(40)))
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                session.clear()
                return MockResponse().setBody(auth("NEW", "N".repeat(40)))
            }
        }
        session.refresh("STALE")
        assertEquals(SessionState.SignedOut(), session.state.value)
        assertNull(store.get(SessionManager.REFRESH_KEY))
        assertNull(session.accessToken)
    }

    @Test
    fun markingAllReadNamesTheHousehold() = runTest {
        server.enqueue(MockResponse().setBody("""{"updated":1}"""))
        runCatching { Repository(api, session, FakeCache()).markAllRead("h1") }
        assertEquals("""{"householdId":"h1"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun clearingADeviceNameSendsAnExplicitNull() = runTest {
        repeat(2) { server.enqueue(MockResponse().setResponseCode(500)) }
        val repo = Repository(api, session, FakeCache())
        runCatching { repo.renameDevice("h1", "d1", null) }
        assertEquals("""{"label":null}""", server.takeRequest().body.readUtf8())
        runCatching { repo.renameDevice("h1", "d1", " TV ") }
        assertEquals("""{"label":"TV"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun serverErrorMessagesReachTheUser() = runTest {
        server.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":{"code":"forbidden","message":"Your role cannot do that"}}"""))
        val repo = Repository(api, session, FakeCache())
        try {
            repo.gateways("0123456789abcdef01234567")
            throw AssertionError("expected failure")
        } catch (e: ApiException) {
            assertEquals("forbidden", e.code)
            assertEquals("Your role cannot do that", e.message)
            assertEquals(403, e.status)
        }
    }

    @Test
    fun overviewFallsBackToCacheOnlyWhenOffline() = runTest {
        val cache = FakeCache()
        val repo = Repository(api, session, cache)
        val body = """{"household":{"id":"h1","name":"Home","timezone":"Africa/Nairobi","role":"owner","permissions":[],"createdAt":"2026-01-01T00:00:00Z"},
            "generatedAt":"2026-01-01T00:00:00Z","gateways":[],"latest":null,"devices":{"total":0,"online":0,"source":null},
            "health":{"score":null,"status":"unknown","reasons":[]},"hasDevelopmentData":false,"futureField":1}"""
        server.enqueue(MockResponse().setBody(body))
        val fresh = repo.overview("h1")
        assertNull(fresh.cachedAt)
        assertEquals("Home", fresh.data.household.name)

        server.shutdown()
        val offline = repo.overview("h1")
        assertTrue(offline.cachedAt != null)
        assertEquals("Home", offline.data.household.name)
    }

    @Test
    fun commandsCarryAnIdempotencyKey() = runTest {
        session.onAuthenticated(HomeLinkJson.decodeFromString(com.arungastudio.homelink.data.api.AuthResponse.serializer(), auth("A", "R".repeat(40))))
        server.enqueue(
            MockResponse().setResponseCode(202).setBody(
                """{"id":"c1","gatewayId":"g1","type":"diagnostics.run","label":"Run network diagnostics","params":{},"status":"queued","disruptive":false,"requestedBy":"A","createdAt":"2026-01-01T00:00:00Z","expiresAt":"2026-01-01T00:10:00Z"}""",
            ),
        )
        Repository(api, session, FakeCache()).runDiagnostics("h1", "g1", listOf("dns"), " example.com ")
        val req = server.takeRequest()
        val key = req.getHeader("Idempotency-Key")!!
        assertTrue(Regex("^[A-Za-z0-9_-]{8,64}$").matches(key))
        val sent = req.body.readUtf8()
        assertEquals("""{"type":"diagnostics.run","params":{"checks":["dns"],"dnsName":"example.com"}}""", sent)
        assertEquals("Bearer A", req.getHeader("Authorization"))
    }
}

class FakeCache : CacheDao {
    private val map = HashMap<String, CachedResponse>()
    override suspend fun get(key: String) = map[key]
    override suspend fun put(entry: CachedResponse) { map[entry.key] = entry }
    override suspend fun clear() = map.clear()
}
