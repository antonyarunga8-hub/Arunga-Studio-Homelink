import Foundation

/// Data plus, when it came from the offline cache, when it was saved.
struct Loaded<T> {
    let data: T
    let cachedAt: Date?
}

/// Every Home Link call the app makes. Authorisation is enforced by the server.
@MainActor
final class HomeLinkService {
    let api: APIClient
    private let cacheDir: URL

    init(api: APIClient) {
        self.api = api
        cacheDir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("homelink", isDirectory: true)
        try? FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)
    }

    // MARK: Offline cache (last good responses; cleared on sign-out)

    private func cacheURL(_ key: String) -> URL { cacheDir.appendingPathComponent(key.replacingOccurrences(of: ":", with: "_") + ".json") }

    private func cached<T: Codable>(_ key: String, _ load: () async throws -> T) async throws -> Loaded<T> {
        do {
            let fresh = try await load()
            // Signed out while this was loading: leave nothing behind for the next person.
            if api.hasRefreshToken, let data = try? JSONEncoder().encode(fresh) {
                try? data.write(to: cacheURL(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            return Loaded(data: fresh, cachedAt: nil)
        } catch let e as APIError where e.isOffline {
            let url = cacheURL(key)
            guard let data = try? Data(contentsOf: url), let value = try? JSONDecoder().decode(T.self, from: data) else { throw e }
            let saved = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? Date()
            return Loaded(data: value, cachedAt: saved)
        }
    }

    func clearCache() {
        try? FileManager.default.removeItem(at: cacheDir)
        try? FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)
    }

    private func h(_ id: String) -> String { "api/v1/home-link/households/\(id)" }

    // MARK: Auth & account

    func login(email: String, password: String) async throws -> UserDTO {
        let auth: AuthResponse = try await api.post("api/v1/auth/login", ["email": email.trimmingCharacters(in: .whitespaces), "password": password])
        api.adopt(auth)
        return auth.user
    }

    func register(name: String, email: String, password: String) async throws -> UserDTO {
        let auth: AuthResponse = try await api.post("api/v1/auth/register", [
            "displayName": name.trimmingCharacters(in: .whitespaces), "email": email.trimmingCharacters(in: .whitespaces), "password": password,
        ])
        api.adopt(auth)
        return auth.user
    }

    func requestPasswordReset(email: String) async throws {
        _ = try await api.send("POST", "api/v1/auth/password/reset/request", body: ["email": email.trimmingCharacters(in: .whitespaces)])
    }

    func signOut() async {
        let token = api.forget()
        clearCache()
        if let token { _ = try? await api.send("POST", "api/v1/auth/logout", body: ["refreshToken": token]) }
    }

    func signOutEverywhere() async throws {
        _ = try await api.send("POST", "api/v1/auth/sessions/revoke-all")
        _ = api.forget()
        clearCache()
    }

    func updateProfile(name: String) async throws -> UserDTO {
        let r: MeResponse = try await decode(api.send("PATCH", "api/v1/auth/me", body: ["displayName": name.trimmingCharacters(in: .whitespaces)]))
        api.saveUser(r.user)
        return r.user
    }

    func changePassword(current: String, new: String) async throws {
        let auth: AuthResponse = try await api.post("api/v1/auth/password/change", ["currentPassword": current, "newPassword": new])
        api.adopt(auth)
    }

    func requestEmailVerification() async throws { _ = try await api.send("POST", "api/v1/auth/email/verify/request") }
    func sessions() async throws -> [SessionDTO] { (try await api.get("api/v1/auth/sessions") as Items<SessionDTO>).items }
    func revokeSession(_ id: String) async throws { _ = try await api.send("DELETE", "api/v1/auth/sessions/\(id)") }
    func exportAccount() async throws -> Data { try await api.send("GET", "api/v1/home-link/account/export") }

    func deleteAccount(password: String) async throws {
        _ = try await api.send("POST", "api/v1/home-link/account/delete", body: ["password": password, "confirm": "DELETE"])
        _ = api.forget()
        clearCache()
    }

    // MARK: Households

    func households() async throws -> Loaded<[HouseholdDTO]> {
        let l: Loaded<CodableItems<HouseholdDTO>> = try await cached("households") { CodableItems(items: try await api.get("api/v1/home-link/households") as Items<HouseholdDTO>) }
        return Loaded(data: l.data.items, cachedAt: l.cachedAt)
    }

    func createHousehold(name: String) async throws -> HouseholdDTO {
        let tz = TimeZone.current.identifier.contains("/") ? TimeZone.current.identifier : "Africa/Nairobi"
        return try await api.post("api/v1/home-link/households", ["name": name.trimmingCharacters(in: .whitespaces), "timezone": tz])
    }

    func overview(_ id: String) async throws -> Loaded<OverviewDTO> { try await cached("overview:\(id)") { try await api.get("\(h(id))/overview") } }
    func networkSummary(_ id: String) async throws -> NetworkSummary { try await api.get("\(h(id))/network/summary?hours=24") }
    func incidents(_ id: String) async throws -> [IncidentDTO] { (try await api.get("\(h(id))/incidents?limit=20") as Items<IncidentDTO>).items }
    func troubleshoot(_ id: String) async throws -> TroubleshootResponse { try await api.get("\(h(id))/troubleshoot") }

    func devices(_ id: String) async throws -> Loaded<[DeviceDTO]> {
        let l: Loaded<CodableItems<DeviceDTO>> = try await cached("devices:\(id)") { CodableItems(items: try await api.get("\(h(id))/devices") as Items<DeviceDTO>) }
        return Loaded(data: l.data.items, cachedAt: l.cachedAt)
    }

    func device(_ id: String, _ deviceId: String) async throws -> DeviceDetail { try await api.get("\(h(id))/devices/\(deviceId)") }

    func renameDevice(_ id: String, _ deviceId: String, label: String?) async throws -> DeviceDTO {
        let trimmed = label?.trimmingCharacters(in: .whitespaces)
        let body = LabelBody(label: (trimmed?.isEmpty ?? true) ? nil : trimmed)
        return try await decode(api.send("PATCH", "\(h(id))/devices/\(deviceId)", body: body))
    }

    func gateways(_ id: String) async throws -> [GatewayDTO] { (try await api.get("\(h(id))/gateways") as Items<GatewayDTO>).items }
    func createEnrollment(_ id: String, name: String) async throws -> EnrollmentDTO { try await api.post("\(h(id))/gateways/enrollments", ["gatewayName": name]) }
    func removeGateway(_ id: String, _ g: String) async throws { _ = try await api.send("DELETE", "\(h(id))/gateways/\(g)") }

    func commands(_ id: String) async throws -> [CommandDTO] { (try await api.get("\(h(id))/commands?limit=15") as Items<CommandDTO>).items }

    func runDiagnostics(_ id: String, gateway: String, checks: [String], dnsName: String?) async throws -> CommandDTO {
        let name = dnsName?.trimmingCharacters(in: .whitespaces)
        let body = DiagnosticsBody(params: .init(checks: checks, dnsName: (name?.isEmpty ?? true) ? nil : name))
        return try await api.post("\(h(id))/gateways/\(gateway)/commands", body, headers: ["Idempotency-Key": UUID().uuidString])
    }

    func runCommand(_ id: String, gateway: String, type: String) async throws -> CommandDTO {
        try await api.post("\(h(id))/gateways/\(gateway)/commands", SimpleCommandBody(type: type), headers: ["Idempotency-Key": UUID().uuidString])
    }

    // MARK: Members

    func members(_ id: String) async throws -> [MemberDTO] { (try await api.get("\(h(id))/members") as Items<MemberDTO>).items }
    func setRole(_ id: String, user: String, role: String) async throws { _ = try await api.send("PATCH", "\(h(id))/members/\(user)", body: ["role": role]) }
    func removeMember(_ id: String, user: String) async throws { _ = try await api.send("DELETE", "\(h(id))/members/\(user)") }
    func invitations(_ id: String) async throws -> [InvitationDTO] { (try await api.get("\(h(id))/invitations") as Items<InvitationDTO>).items }

    func createInvitation(_ id: String, role: String, hours: Int) async throws -> InvitationDTO {
        (try await api.post("\(h(id))/invitations", InviteBody(role: role, expiresInHours: hours)) as CreateInvitationResponse).invitation
    }

    func revokeInvitation(_ id: String, _ invitation: String) async throws { _ = try await api.send("DELETE", "\(h(id))/invitations/\(invitation)") }
    func acceptInvitation(token: String) async throws -> AcceptInvitationResponse { try await api.post("api/v1/home-link/invitations/accept", ["token": token]) }

    // MARK: Notifications

    func notifications(_ id: String) async throws -> Loaded<NotificationList> {
        try await cached("notifications:\(id)") { try await api.get("api/v1/home-link/notifications?householdId=\(id)&limit=50") }
    }

    func unreadCount(_ id: String) async throws -> Int { (try await api.get("api/v1/home-link/notifications?householdId=\(id)&unread=true&limit=1") as NotificationList).unread }
    func markRead(_ id: String) async throws { _ = try await api.send("POST", "api/v1/home-link/notifications/\(id)/read") }
    func markAllRead(_ id: String) async throws { _ = try await api.send("POST", "api/v1/home-link/notifications/read-all", body: ["householdId": id]) }

    private func decode<T: Decodable>(_ data: Data) throws -> T { try APIClient.decoder.decode(T.self, from: data) }
}

struct CodableItems<T: Codable>: Codable { let items: [T] }
extension CodableItems { init(items: Items<T>) { self.items = items.items } }

private struct LabelBody: Encodable {
    let label: String?
    // Send an explicit null to clear the name.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(label, forKey: .label)
    }
    enum CodingKeys: String, CodingKey { case label }
}

struct DiagnosticsBody: Encodable {
    struct Params: Encodable { let checks: [String]; let dnsName: String? }
    var type = "diagnostics.run"
    let params: Params
}

private struct SimpleCommandBody: Encodable {
    let type: String
    let params: [String: String] = [:]
}

private struct InviteBody: Encodable { let role: String; let expiresInHours: Int }
