package com.arungastudio.homelink.ui

import com.arungastudio.homelink.data.api.HouseholdDto
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlin.math.roundToInt

fun HouseholdDto.can(permission: String) = permissions.contains(permission)

fun parseInstant(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
fun relativeTime(iso: String?, now: Instant = Instant.now()): String {
    val t = parseInstant(iso) ?: return "never"
    return relativeMillis(Duration.between(t, now).toMillis())
}

fun relativeMillis(ms: Long): String {
    val s = ms / 1000
    return when {
        s < 45 -> "just now"
        s < 90 -> "1 minute ago"
        s < 3600 -> "${(s / 60.0).roundToInt()} minutes ago"
        s < 5400 -> "1 hour ago"
        s < 86400 -> "${(s / 3600.0).roundToInt()} hours ago"
        s < 172800 -> "yesterday"
        else -> "${(s / 86400.0).roundToInt()} days ago"
    }
}

/** "in 3 days", or "expired". */
fun timeUntil(iso: String?, now: Instant = Instant.now()): String {
    val s = Duration.between(now, parseInstant(iso) ?: return "—").seconds
    return when {
        s <= 0 -> "expired"
        s < 5400 -> "in ${maxOf(1, (s / 60.0).roundToInt())} min"
        s < 129_600 -> "in ${(s / 3600.0).roundToInt()} hours"
        else -> "in ${(s / 86400.0).roundToInt()} days"
    }
}

fun dateTime(iso: String?): String {
    val t = parseInstant(iso) ?: return "—"
    return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(t)
}

fun ms(v: Double?): String = if (v == null) "—" else "${v.roundToInt()} ms"

fun durationText(sec: Long?): String = when {
    sec == null -> "ongoing"
    sec < 60 -> "${sec}s"
    sec < 3600 -> "${sec / 60} min"
    else -> "${sec / 3600} h ${(sec % 3600) / 60} min"
}

val INCIDENT_LABELS = mapOf(
    "gateway_offline" to "Gateway offline",
    "internet_outage" to "Internet outage",
    "dns_failure" to "Name lookups failing",
    "latency_degraded" to "Slow connections",
    "packet_loss" to "Failed connection attempts",
)

val CHECK_LABELS = mapOf(
    "gateway" to "Local gateway",
    "dns" to "DNS lookup",
    "internet" to "Internet reachability",
    "latency" to "Latency",
)

val COMMAND_STATUS_LABELS = mapOf(
    "queued" to "Waiting for gateway",
    "delivered" to "Running on gateway",
    "succeeded" to "Completed",
    "failed" to "Finished with problems",
    "rejected" to "Rejected by gateway",
    "expired" to "Gateway did not pick it up",
    "timed_out" to "Timed out",
    "cancelled" to "Cancelled",
)

val HEALTH_LABELS = mapOf("healthy" to "Healthy", "degraded" to "Degraded", "down" to "Down", "unknown" to "No data yet")

/** Password rules shared with the server: 12–128 characters. */
fun passwordProblem(pw: String): String? = when {
    pw.length < 12 -> "Use at least 12 characters."
    pw.length > 128 -> "Use at most 128 characters."
    else -> null
}

private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
fun isEmail(s: String) = EMAIL.matches(s.trim())
