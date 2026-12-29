import Foundation

// Wire models mirroring packages/contracts/src/api.ts. Decoding ignores
// unknown keys, so the server can add fields without breaking the app.

struct APIErrorBody: Decodable { let error: APIErrorDetail }
struct APIErrorDetail: Decodable { let code: String; let message: String }

struct UserDTO: Codable, Equatable {
    let id: String
    let email: String
    let displayName: String
    let emailVerified: Bool
    let platformRole: String?
    let createdAt: String
}

struct AuthResponse: Codable {
    let user: UserDTO
    let accessToken: String
    let accessTokenExpiresAt: String
    let refreshToken: String?
}

struct MeResponse: Decodable { let user: UserDTO }
struct Items<T: Decodable>: Decodable { let items: [T] }

struct HouseholdDTO: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let timezone: String
    let role: String
    let permissions: [String]
    let createdAt: String
    func can(_ p: String) -> Bool { permissions.contains(p) }
}

struct GatewayDTO: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let kind: String
    let isDevelopment: Bool
    let status: String
    let agentVersion: String?
    let platform: String?
    let capabilities: [String]
    let keyFingerprint: String?
    let lastSeenAt: String?
    let createdAt: String
    let keyRotatedAt: String?
    let updateAvailable: Bool?
}

struct EnrollmentDTO: Decodable { let enrollmentCode: String; let gatewayName: String; let expiresAt: String }

struct DeviceDTO: Codable, Identifiable, Equatable {
    let id: String
    let gatewayId: String
    let displayName: String
    let label: String?
    let hostname: String?
    let mac: String
    let macMasked: Bool
    let ipv4: String?
    let connection: String
    let band: String?
    let signalDbm: Int?
    let online: Bool
    /// online, offline or unknown (no recent list from the gateway). Absent from older servers.
    var presence: String? = nil
    let source: String
    let identity: String
    let restricted: Bool?
    let randomizedMac: Bool?
    let firstSeenAt: String
    let lastSeenAt: String

    var shownPresence: String { presence ?? (online ? "online" : "offline") }
    var presenceText: String { shownPresence == "online" ? "Online" : shownPresence == "unknown" ? "Not confirmed" : "Offline" }
}

struct DeviceEventDTO: Decodable, Hashable { let type: String; let at: String }
struct DeviceDetail: Decodable { let device: DeviceDTO; let events: [DeviceEventDTO] }

struct TelemetryPoint: Codable, Equatable {
    let observedAt: String
    let internetReachable: Bool
    let medianLatencyMs: Double?
    let packetLossPct: Double
    let dnsOk: Bool
    let dnsLatencyMs: Double?
    let gatewayUptimeSec: Double?
    let isStale: Bool?
}

struct DeviceCounts: Codable, Equatable { let total: Int; let online: Int; var unknown: Int? = nil; let source: String? }
struct Health: Codable, Equatable { let score: Int?; let status: String; let reasons: [String] }

struct OverviewDTO: Codable, Equatable {
    let household: HouseholdDTO
    let generatedAt: String
    let gateways: [GatewayDTO]
    let latest: TelemetryPoint?
    let devices: DeviceCounts
    let health: Health
    let hasDevelopmentData: Bool
}

struct NetworkSummary: Decodable {
    let windowHours: Int
    let reports: Int
    let reachableReports: Int
    let availabilityPct: Double?
    let medianLatencyMs: Double?
    let lastSuccessfulCheckAt: String?
    let openIncidents: Int
    let incidents: Int
}

struct IncidentDTO: Decodable, Identifiable { let id: String; let kind: String; let startedAt: String; let endedAt: String?; let durationSec: Double? }

struct Finding: Decodable, Identifiable {
    let id: String
    let severity: String
    let title: String
    let observation: String
    let hypothesis: String?
    let confidence: String
    let steps: [String]
}

struct TroubleshootReport: Decodable { let engine: String; let summary: String; let findings: [Finding]; let limitations: [String] }
struct AIAvailability: Decodable { let available: Bool; let reason: String? }
struct TroubleshootResponse: Decodable { let report: TroubleshootReport; let ai: AIAvailability }

struct DiagnosticCheck: Decodable, Hashable { let check: String; let outcome: String; let latencyMs: Double?; let detail: String }
struct CommandResult: Decodable { let checks: [DiagnosticCheck]? }

struct CommandDTO: Decodable, Identifiable {
    let id: String
    let gatewayId: String
    let type: String
    let label: String
    let status: String
    let requestedBy: String
    let createdAt: String
    let result: CommandResult?
    let error: String?
    var inFlight: Bool { status == "queued" || status == "delivered" }
}

struct NotificationDTO: Codable, Identifiable, Equatable {
    let id: String
    let householdId: String
    let type: String
    let severity: String
    let title: String
    let body: String
    let createdAt: String
    let readAt: String?
}

struct NotificationList: Codable, Equatable { let items: [NotificationDTO]; let unread: Int }

struct MemberDTO: Decodable, Identifiable {
    let userId: String
    let displayName: String
    let email: String?
    let role: String
    let joinedAt: String
    let isYou: Bool
    var id: String { userId }
}

struct InvitationDTO: Decodable, Identifiable {
    let id: String
    let role: String
    let email: String?
    let expiresAt: String
    let status: String
    let token: String?
}

struct CreateInvitationResponse: Decodable { let invitation: InvitationDTO }
struct AcceptInvitationResponse: Decodable { let householdId: String; let role: String }

struct SessionDTO: Decodable, Identifiable {
    let id: String
    let lastUsedAt: String
    let userAgent: String?
    let current: Bool
}

/// Household roles, highest first, with the labels the web app uses.
enum HouseholdRole: String, CaseIterable {
    case owner, admin, network_manager, member, viewer

    var label: String {
        switch self {
        case .owner: "Owner"
        case .admin: "Administrator"
        case .network_manager: "Network manager"
        case .member: "Member"
        case .viewer: "Guest (read-only)"
        }
    }

    var rank: Int {
        switch self {
        case .owner: 4
        case .admin: 3
        case .network_manager: 2
        case .member: 1
        case .viewer: 0
        }
    }

    static func label(_ wire: String) -> String { HouseholdRole(rawValue: wire)?.label ?? wire }

    /// Roles this role may grant: strictly lower, never owner (matches the server).
    var grantable: [HouseholdRole] { HouseholdRole.allCases.filter { $0 != .owner && $0.rank < rank } }
    func canManage(_ other: HouseholdRole) -> Bool { rank > other.rank }
}
