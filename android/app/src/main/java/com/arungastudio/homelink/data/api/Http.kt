package com.arungastudio.homelink.data.api

import com.arungastudio.homelink.data.auth.SessionManager
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import retrofit2.HttpException
import java.io.IOException

val HomeLinkJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
    coerceInputValues = true
}

/** Identifies the client so the server returns refresh tokens in the body. */
class ClientHeaderInterceptor(private val userAgent: String) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response = chain.proceed(
        chain.request().newBuilder()
            .header("X-HL-Client", "native")
            .header("User-Agent", userAgent)
            .build(),
    )
}

class BearerInterceptor(private val session: SessionManager) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val token = session.accessToken ?: return chain.proceed(chain.request())
        return chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer $token").build())
    }
}

/** On 401, refreshes once (serialised) and retries; gives up on a second 401. */
class RefreshAuthenticator(private val session: SessionManager) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (response.priorResponse != null) return null
        val path = response.request.url.encodedPath
        if (path.contains("/auth/login") || path.contains("/auth/register") || path.contains("/auth/refresh")) return null
        val failed = response.request.header("Authorization")?.removePrefix("Bearer ")
        val outcome = runBlocking { session.refresh(staleToken = failed) }
        // No answer is not a rejection: report it as a connection problem so saved data is shown.
        if (outcome == SessionManager.RefreshOutcome.NetworkError) throw IOException("Session refresh got no answer")
        if (outcome != SessionManager.RefreshOutcome.Refreshed) return null
        val token = session.accessToken ?: return null
        return response.request.newBuilder().header("Authorization", "Bearer $token").build()
    }
}

/** A failure with a message that is safe to show to the user. */
class ApiException(val code: String, override val message: String, val status: Int) : Exception(message)

/** Turns any API failure into an [ApiException] with a readable message. */
fun Throwable.toApiException(): ApiException = when (this) {
    is ApiException -> this
    is HttpException -> {
        val body = try {
            response()?.errorBody()?.string()
        } catch (_: Exception) {
            null
        }
        val parsed = body?.let { runCatching { HomeLinkJson.decodeFromString(ApiErrorBody.serializer(), it) }.getOrNull() }
        when {
            parsed != null -> ApiException(parsed.error.code, parsed.error.message, code())
            code() == 401 -> ApiException("unauthorized", "Your session ended. Please sign in again.", 401)
            code() == 403 -> ApiException("forbidden", "Your role in this household does not allow that.", 403)
            code() == 429 -> ApiException("rate_limited", "Too many attempts. Wait a moment and try again.", 429)
            else -> ApiException("http_${code()}", "The server could not complete the request (${code()}).", code())
        }
    }
    is IOException -> ApiException("offline", "Can't reach Home Link. Check your connection and try again.", 0)
    is kotlinx.serialization.SerializationException -> ApiException("bad_response", "The server sent a response this app version does not understand.", 0)
    else -> ApiException("unknown", message ?: "Something went wrong.", 0)
}

/** Throws [ApiException] for an unsuccessful bodiless response. */
fun retrofit2.Response<*>.requireSuccess() {
    if (!isSuccessful) throw HttpException(this).toApiException()
}
