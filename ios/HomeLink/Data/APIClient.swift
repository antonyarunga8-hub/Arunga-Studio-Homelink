import Foundation

struct APIError: Error, LocalizedError, Equatable {
    let code: String
    let message: String
    let status: Int
    var errorDescription: String? { message }
    var isOffline: Bool { code == "offline" }
}

/// Serialises token refreshes: refresh tokens rotate on every use and the
/// server revokes the whole family if an old one is presented twice.
actor TokenRefresher {
    private var inFlight: Task<Bool, Never>?
    func run(_ work: @escaping @Sendable () async -> Bool) async -> Bool {
        if let inFlight { return await inFlight.value }
        let task = Task { await work() }
        inFlight = task
        let ok = await task.value
        inFlight = nil
        return ok
    }
}

/// Talks to the Home Link API. The access token lives in memory only; the
/// refresh token lives in the Keychain.
@MainActor
final class APIClient {
    static let refreshKey = "refresh_token"
    static let userKey = "user"

    let baseURL: URL
    private let session: URLSession
    private let store: SecretStore
    private let refresher = TokenRefresher()
    private(set) var accessToken: String?
    /// Called when the server rejects the session (expired, revoked or reused).
    var onSessionLost: (@MainActor () -> Void)?

    static let decoder = JSONDecoder()
    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        return e
    }()

    init(baseURL: URL, store: SecretStore, session: URLSession = URLSession(configuration: .ephemeral)) { // ephemeral: no copies of answers on disk
        self.baseURL = baseURL
        self.store = store
        self.session = session
    }

    var hasRefreshToken: Bool { store.get(Self.refreshKey) != nil }

    func adopt(_ auth: AuthResponse) {
        accessToken = auth.accessToken
        if let r = auth.refreshToken { store.set(Self.refreshKey, r) }
        saveUser(auth.user)
    }

    /// The profile is kept beside the token so the app can open offline and show its saved data.
    func saveUser(_ user: UserDTO) {
        store.set(Self.userKey, (try? Self.encoder.encode(user)).flatMap { String(data: $0, encoding: .utf8) })
    }

    var savedUser: UserDTO? {
        guard let json = store.get(Self.userKey) else { return nil }
        return try? Self.decoder.decode(UserDTO.self, from: Data(json.utf8))
    }

    func forget() -> String? {
        let token = store.get(Self.refreshKey)
        accessToken = nil
        store.set(Self.refreshKey, nil)
        store.set(Self.userKey, nil)
        return token
    }

    enum RefreshOutcome { case refreshed(UserDTO), rejected, offline }

    func refresh() async -> RefreshOutcome {
        guard let token = store.get(Self.refreshKey) else { return .rejected }
        var req = URLRequest(url: baseURL.appendingPathComponent("api/v1/auth/refresh"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("native", forHTTPHeaderField: "X-HL-Client")
        req.httpBody = try? Self.encoder.encode(["refreshToken": token])
        do {
            let (data, res) = try await session.data(for: req)
            let status = (res as? HTTPURLResponse)?.statusCode ?? 0
            // Signed out (or in as someone else) while waiting: this answer is no longer wanted.
            guard store.get(Self.refreshKey) == token else { return .rejected }
            if status == 401 || status == 403 {
                _ = forget()
                return .rejected
            }
            guard (200..<300).contains(status) else { return .offline }
            let auth = try Self.decoder.decode(AuthResponse.self, from: data)
            adopt(auth)
            return .refreshed(auth.user)
        } catch {
            return .offline
        }
    }

    /// Sends a request; on 401 refreshes once (shared with concurrent callers) and retries.
    func send(_ method: String, _ path: String, body: Encodable? = nil, headers: [String: String] = [:]) async throws -> Data {
        let (data, status) = try await perform(method, path, body: body, headers: headers)
        if status == 401, !path.hasPrefix("api/v1/auth/login"), !path.hasPrefix("api/v1/auth/register") {
            let stale = accessToken
            let ok = await refresher.run { @MainActor [weak self] in
                guard let self else { return false }
                // Another request already refreshed while this one was in flight.
                if self.accessToken != stale { return true }
                return await self.refreshForRetry()
            }
            guard ok else {
                // A rejected refresh forgets the token. If it is still here the server gave no answer: stay signed in.
                if hasRefreshToken {
                    throw APIError(code: "offline", message: "Can't reach Home Link. Check your connection and try again.", status: 0)
                }
                onSessionLost?()
                throw APIError(code: "unauthorized", message: "Your session ended. Please sign in again.", status: 401)
            }
            let (retryData, retryStatus) = try await perform(method, path, body: body, headers: headers)
            return try check(retryData, retryStatus)
        }
        return try check(data, status)
    }

    private func refreshForRetry() async -> Bool {
        if case .refreshed = await refresh() { return true }
        return false
    }

    func get<T: Decodable>(_ path: String) async throws -> T { try Self.decoder.decode(T.self, from: try await send("GET", path)) }

    func post<T: Decodable>(_ path: String, _ body: Encodable? = nil, headers: [String: String] = [:]) async throws -> T {
        try Self.decoder.decode(T.self, from: try await send("POST", path, body: body, headers: headers))
    }

    private func perform(_ method: String, _ path: String, body: Encodable?, headers: [String: String]) async throws -> (Data, Int) {
        var req = URLRequest(url: URL(string: path, relativeTo: baseURL)!)
        req.httpMethod = method
        req.timeoutInterval = 30
        req.setValue("native", forHTTPHeaderField: "X-HL-Client")
        req.setValue("HomeLink-iOS/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0")", forHTTPHeaderField: "User-Agent")
        if let token = accessToken { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try Self.encoder.encode(AnyEncodable(body))
        }
        do {
            let (data, res) = try await session.data(for: req)
            return (data, (res as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            throw APIError(code: "offline", message: "Can't reach Home Link. Check your connection and try again.", status: 0)
        }
    }

    private func check(_ data: Data, _ status: Int) throws -> Data {
        if (200..<300).contains(status) { return data.isEmpty ? Data("{}".utf8) : data }
        if let parsed = try? Self.decoder.decode(APIErrorBody.self, from: data) {
            throw APIError(code: parsed.error.code, message: parsed.error.message, status: status)
        }
        switch status {
        case 403: throw APIError(code: "forbidden", message: "Your role in this household does not allow that.", status: status)
        case 429: throw APIError(code: "rate_limited", message: "Too many attempts. Wait a moment and try again.", status: status)
        default: throw APIError(code: "http_\(status)", message: "The server could not complete the request (\(status)).", status: status)
        }
    }
}

struct AnyEncodable: Encodable {
    private let encodeFn: (Encoder) throws -> Void
    init(_ wrapped: Encodable) { encodeFn = wrapped.encode }
    func encode(to encoder: Encoder) throws { try encodeFn(encoder) }
}

struct Empty: Decodable {}
