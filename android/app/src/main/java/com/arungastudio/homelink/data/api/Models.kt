package com.arungastudio.homelink.data.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/*
 * Wire models mirroring packages/contracts/src/api.ts. Unknown fields are
 * ignored (see Json config) so the server can add fields without breaking
 * older app versions.
 */

@Serializable
data class ApiErrorBody(val error: ApiErrorDetail)

@Serializable
data class ApiErrorDetail(val code: String, val message: String, val requestId: String? = null)

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    val displayName: String,
    val emailVerified: Boolean,
    val platformRole: String = "none",
    val createdAt: String,
)

@Serializable
data class AuthResponse(
    val user: UserDto,
    val accessToken: String,
    val accessTokenExpiresAt: String,
    val refreshToken: String? = null,
)

@Serializable data class LoginRequest(val email: String, val password: String)
@Serializable data class RegisterRequest(val email: String, val password: String, val displayName: String)
@Serializable data class RefreshRequest(val refreshToken: String)
@Serializable data class EmailRequest(val email: String)
@Serializable data class ProfileUpdate(val displayName: String)
@Serializable data class ChangePasswordRequest(val currentPassword: String, val newPassword: String)
@Serializable data class DeleteAccountRequest(val password: String?, val confirm: String = "DELETE")
@Serializable data class MeResponse(val user: UserDto)

@Serializable
data class HouseholdDto(
    val id: String,
    val name: String,
    val timezone: String,
    val role: String,
    val permissions: List<String>,
    val createdAt: String,
)

@Serializable data class CreateHouseholdRequest(val name: String, val timezone: String)

@Serializable
data class GatewayDto(
    val id: String,
    val name: String,
    val kind: String,
    val isDevelopment: Boolean,
    val status: String,
    val agentVersion: String? = null,
    val platform: String? = null,
    val capabilities: List<String> = emptyList(),
    val keyFingerprint: String? = null,
    val lastSeenAt: String? = null,
    val lastTelemetryAt: String? = null,
    val createdAt: String,
    val keyRotatedAt: String? = null,
    val bufferedReports: Int? = null,
    val updateAvailable: Boolean = false,
    val revokedAt: String? = null,
)

@Serializable data class EnrollmentRequest(val gatewayName: String)
@Serializable data class EnrollmentDto(val enrollmentCode: String, val gatewayName: String, val expiresAt: String)

@Serializable
data class DeviceDto(
    val id: String,
    val gatewayId: String,
    val displayName: String,
    val label: String? = null,
    val hostname: String? = null,
    val mac: String,
    val macMasked: Boolean,
    val ipv4: String? = null,
    val connection: String,
    val band: String? = null,
    val signalDbm: Int? = null,
    val online: Boolean,
    /** online, offline or unknown (no recent list from the gateway). Absent from older servers. */
    val presence: String? = null,
    val category: String,
    val categorySource: String,
    val source: String,
    val identity: String,
    val group: String? = null,
    val ownerLabel: String? = null,
    val restricted: Boolean = false,
    val randomizedMac: Boolean = false,
    val firstSeenAt: String,
    val lastSeenAt: String,
) {
    val shownPresence: String get() = presence ?: if (online) "online" else "offline"
}

@Serializable data class DeviceEventDto(val type: String, val at: String)
@Serializable data class DeviceDetailResponse(val device: DeviceDto, val events: List<DeviceEventDto> = emptyList())

/** Clearing a name needs an explicit JSON null, which `explicitNulls = false` would drop from a nullable field. */
@Serializable
data class DeviceRename(val label: JsonElement) {
    companion object {
        fun of(name: String?) = DeviceRename(name?.trim()?.ifEmpty { null }?.let(::JsonPrimitive) ?: JsonNull)
    }
}

@Serializable
data class TelemetryPointDto(
    val observedAt: String,
    val receivedAt: String,
    val gatewayId: String,
    val internetReachable: Boolean,
    val medianLatencyMs: Double? = null,
    val packetLossPct: Double = 0.0,
    val dnsOk: Boolean,
    val dnsLatencyMs: Double? = null,
    val deviceCount: Int = 0,
    val onlineDeviceCount: Int = 0,
    val devicesSource: String = "measured",
    val gatewayUptimeSec: Long? = null,
    val isStale: Boolean = false,
)

@Serializable data class DeviceCounts(val total: Int, val online: Int, val unknown: Int = 0, val source: String? = null)
@Serializable data class HealthDto(val score: Int? = null, val status: String, val reasons: List<String> = emptyList())

@Serializable
data class OverviewDto(
    val household: HouseholdDto,
    val generatedAt: String,
    val gateways: List<GatewayDto>,
    val latest: TelemetryPointDto? = null,
    val devices: DeviceCounts,
    val health: HealthDto,
    val hasDevelopmentData: Boolean,
)

@Serializable
data class NetworkSummaryDto(
    val windowHours: Int,
    val reports: Int,
    val reachableReports: Int,
    val availabilityPct: Double? = null,
    val medianLatencyMs: Double? = null,
    val lastCheckAt: String? = null,
    val lastSuccessfulCheckAt: String? = null,
    val openIncidents: Int,
    val incidents: Int,
)

@Serializable
data class IncidentDto(
    val id: String,
    val gatewayId: String,
    val kind: String,
    val startedAt: String,
    val endedAt: String? = null,
    val durationSec: Long? = null,
    val peakValue: Double? = null,
)

@Serializable
data class TroubleshootFinding(
    val id: String,
    val severity: String,
    val title: String,
    val observation: String,
    val hypothesis: String? = null,
    val confidence: String,
    val steps: List<String> = emptyList(),
)

@Serializable
data class TroubleshootReport(
    val engine: String,
    val generatedAt: String,
    val evidenceSufficient: Boolean,
    val summary: String,
    val findings: List<TroubleshootFinding>,
    val limitations: List<String> = emptyList(),
)

@Serializable data class AiAvailability(val available: Boolean, val provider: String, val reason: String? = null)
@Serializable data class TroubleshootResponse(val report: TroubleshootReport, val ai: AiAvailability)

@Serializable
data class CommandDto(
    val id: String,
    val gatewayId: String,
    val type: String,
    val label: String,
    val status: String,
    val disruptive: Boolean,
    val requestedBy: String,
    val createdAt: String,
    val expiresAt: String,
    val deliveredAt: String? = null,
    val completedAt: String? = null,
    val result: JsonObject? = null,
    val error: String? = null,
) {
    val inFlight: Boolean get() = status == "queued" || status == "delivered"
}

@Serializable data class DiagnosticsParams(val checks: List<String>, val dnsName: String? = null)
@Serializable data class DiagnosticsCommand(val type: String = "diagnostics.run", val params: DiagnosticsParams)
@Serializable data class SimpleCommand(val type: String, val params: JsonObject = JsonObject(emptyMap()))

@Serializable
data class DiagnosticCheckResult(
    val check: String,
    val outcome: String,
    val latencyMs: Double? = null,
    val detail: String = "",
    val measuredAt: String = "",
)

@Serializable
data class NotificationDto(
    val id: String,
    val householdId: String,
    val type: String,
    val severity: String,
    val title: String,
    val body: String,
    val createdAt: String,
    val readAt: String? = null,
    val link: String? = null,
)

@Serializable
data class NotificationList(val items: List<NotificationDto>, val unread: Int = 0, val nextBefore: String? = null)

@Serializable
data class ReadAllRequest(val householdId: String)

@Serializable
data class MemberDto(
    val userId: String,
    val displayName: String,
    val email: String? = null,
    val role: String,
    val joinedAt: String,
    val isYou: Boolean,
)

@Serializable data class MemberRoleUpdate(val role: String)

@Serializable
data class InvitationDto(
    val id: String,
    val role: String,
    val email: String? = null,
    val createdAt: String,
    val expiresAt: String,
    val status: String,
    val createdBy: String,
    val token: String? = null,
)

@Serializable data class CreateInvitationRequest(val role: String, val expiresInHours: Int, val email: String? = null)
@Serializable data class CreateInvitationResponse(val invitation: InvitationDto, val emailDelivery: String? = null)
@Serializable data class InvitationTokenRequest(val token: String)

@Serializable
data class InvitationPreviewDto(
    val householdName: String,
    val role: String,
    val invitedBy: String,
    val expiresAt: String,
    val emailRestricted: Boolean,
)

@Serializable data class AcceptInvitationResponse(val householdId: String, val role: String)

@Serializable
data class SessionDto(
    val id: String,
    val createdAt: String,
    val lastUsedAt: String,
    val expiresAt: String,
    val userAgent: String? = null,
    val current: Boolean,
)

@Serializable data class ItemList<T>(val items: List<T>)

/** Household roles, highest first, with the labels the web app uses. */
enum class HouseholdRole(val wire: String, val label: String, val rank: Int) {
    @SerialName("owner") OWNER("owner", "Owner", 4),
    @SerialName("admin") ADMIN("admin", "Administrator", 3),
    @SerialName("network_manager") NETWORK_MANAGER("network_manager", "Network manager", 2),
    @SerialName("member") MEMBER("member", "Member", 1),
    @SerialName("viewer") VIEWER("viewer", "Guest (read-only)", 0);

    companion object {
        fun of(wire: String): HouseholdRole? = entries.firstOrNull { it.wire == wire }
        fun label(wire: String): String = of(wire)?.label ?: wire
    }
}
