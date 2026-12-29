package com.arungastudio.homelink.data.api

import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Streaming

/** The Home Link REST API (v1). Every call is authorised and validated server-side. */
interface HomeLinkApi {
    /* ---------- Auth ---------- */
    @POST("api/v1/auth/login") suspend fun login(@Body body: LoginRequest): AuthResponse
    @POST("api/v1/auth/register") suspend fun register(@Body body: RegisterRequest): AuthResponse
    @POST("api/v1/auth/logout") suspend fun logout(@Body body: RefreshRequest): Response<Unit>
    @GET("api/v1/auth/me") suspend fun me(): MeResponse
    @PATCH("api/v1/auth/me") suspend fun updateProfile(@Body body: ProfileUpdate): MeResponse
    @POST("api/v1/auth/password/reset/request") suspend fun requestPasswordReset(@Body body: EmailRequest): Response<Unit>
    @POST("api/v1/auth/password/change") suspend fun changePassword(@Body body: ChangePasswordRequest): AuthResponse
    @POST("api/v1/auth/email/verify/request") suspend fun requestEmailVerification(): Response<Unit>
    @GET("api/v1/auth/sessions") suspend fun sessions(): ItemList<SessionDto>
    @DELETE("api/v1/auth/sessions/{id}") suspend fun revokeSession(@Path("id") id: String): Response<Unit>
    @POST("api/v1/auth/sessions/revoke-all") suspend fun revokeAllSessions(): Response<Unit>

    /* ---------- Account (privacy) ---------- */
    @Streaming @GET("api/v1/home-link/account/export") suspend fun exportAccount(): ResponseBody
    @POST("api/v1/home-link/account/delete") suspend fun deleteAccount(@Body body: DeleteAccountRequest): Response<Unit>

    /* ---------- Households ---------- */
    @GET("api/v1/home-link/households") suspend fun households(): ItemList<HouseholdDto>
    @POST("api/v1/home-link/households") suspend fun createHousehold(@Body body: CreateHouseholdRequest): HouseholdDto
    @GET("api/v1/home-link/households/{h}/overview") suspend fun overview(@Path("h") h: String): OverviewDto
    @GET("api/v1/home-link/households/{h}/network/summary") suspend fun networkSummary(@Path("h") h: String, @Query("hours") hours: Int): NetworkSummaryDto
    @GET("api/v1/home-link/households/{h}/incidents") suspend fun incidents(@Path("h") h: String, @Query("limit") limit: Int = 20): ItemList<IncidentDto>
    @GET("api/v1/home-link/households/{h}/troubleshoot") suspend fun troubleshoot(@Path("h") h: String): TroubleshootResponse

    @GET("api/v1/home-link/households/{h}/devices") suspend fun devices(@Path("h") h: String): ItemList<DeviceDto>
    @GET("api/v1/home-link/households/{h}/devices/{d}") suspend fun device(@Path("h") h: String, @Path("d") d: String): DeviceDetailResponse
    @PATCH("api/v1/home-link/households/{h}/devices/{d}") suspend fun updateDevice(@Path("h") h: String, @Path("d") d: String, @Body body: DeviceRename): DeviceDto

    @GET("api/v1/home-link/households/{h}/gateways") suspend fun gateways(@Path("h") h: String): ItemList<GatewayDto>
    @POST("api/v1/home-link/households/{h}/gateways/enrollments") suspend fun createEnrollment(@Path("h") h: String, @Body body: EnrollmentRequest): EnrollmentDto
    @DELETE("api/v1/home-link/households/{h}/gateways/{g}") suspend fun removeGateway(@Path("h") h: String, @Path("g") g: String): Response<Unit>

    @GET("api/v1/home-link/households/{h}/commands") suspend fun commands(@Path("h") h: String, @Query("limit") limit: Int = 15): ItemList<CommandDto>
    @POST("api/v1/home-link/households/{h}/gateways/{g}/commands")
    suspend fun runDiagnostics(@Path("h") h: String, @Path("g") g: String, @Header("Idempotency-Key") key: String, @Body body: DiagnosticsCommand): CommandDto
    @POST("api/v1/home-link/households/{h}/gateways/{g}/commands")
    suspend fun runCommand(@Path("h") h: String, @Path("g") g: String, @Header("Idempotency-Key") key: String, @Body body: SimpleCommand): CommandDto

    /* ---------- Members ---------- */
    @GET("api/v1/home-link/households/{h}/members") suspend fun members(@Path("h") h: String): ItemList<MemberDto>
    @PATCH("api/v1/home-link/households/{h}/members/{u}") suspend fun updateMember(@Path("h") h: String, @Path("u") u: String, @Body body: MemberRoleUpdate): Response<Unit>
    @DELETE("api/v1/home-link/households/{h}/members/{u}") suspend fun removeMember(@Path("h") h: String, @Path("u") u: String): Response<Unit>
    @GET("api/v1/home-link/households/{h}/invitations") suspend fun invitations(@Path("h") h: String): ItemList<InvitationDto>
    @POST("api/v1/home-link/households/{h}/invitations") suspend fun createInvitation(@Path("h") h: String, @Body body: CreateInvitationRequest): CreateInvitationResponse
    @DELETE("api/v1/home-link/households/{h}/invitations/{i}") suspend fun revokeInvitation(@Path("h") h: String, @Path("i") i: String): Response<Unit>
    @POST("api/v1/home-link/invitations/preview") suspend fun previewInvitation(@Body body: InvitationTokenRequest): InvitationPreviewDto
    @POST("api/v1/home-link/invitations/accept") suspend fun acceptInvitation(@Body body: InvitationTokenRequest): AcceptInvitationResponse

    /* ---------- Notifications ---------- */
    @GET("api/v1/home-link/notifications")
    suspend fun notifications(@Query("householdId") householdId: String? = null, @Query("unread") unread: String? = null, @Query("limit") limit: Int = 50): NotificationList
    @POST("api/v1/home-link/notifications/{id}/read") suspend fun markRead(@Path("id") id: String): NotificationDto
    @POST("api/v1/home-link/notifications/read-all") suspend fun markAllRead(@Body body: ReadAllRequest): Response<Unit>
}
