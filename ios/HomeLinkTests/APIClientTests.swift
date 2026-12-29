import XCTest
@testable import HomeLink

/// Unit tests of the API client against a stubbed URLProtocol (not the real server).
final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var handler: ((URLRequest) -> (Int, Data))?
    nonisolated(unsafe) static var requests: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        var req = request
        if req.httpBody == nil, let stream = req.httpBodyStream {
            stream.open()
            var data = Data()
            let buf = UnsafeMutablePointer<UInt8>.allocate(capacity: 4096)
            while stream.hasBytesAvailable { let n = stream.read(buf, maxLength: 4096); if n <= 0 { break }; data.append(buf, count: n) }
            buf.deallocate()
            stream.close()
            req.httpBody = data
        }
        StubProtocol.requests.append(req)
        let (status, body) = StubProtocol.handler?(req) ?? (500, Data())
        let res = HTTPURLResponse(url: req.url!, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@MainActor
final class APIClientTests: XCTestCase {
    private var store: MemoryStore!
    private var client: APIClient!

    private nonisolated static func auth(_ access: String, _ refresh: String) -> Data {
        Data(#"{"user":{"id":"u1","email":"a@example.test","displayName":"A","emailVerified":true,"platformRole":"none","createdAt":"2026-01-01T00:00:00Z"},"accessToken":"\#(access)","accessTokenExpiresAt":"x","refreshToken":"\#(refresh)"}"#.utf8)
    }

    override func setUp() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        store = MemoryStore()
        client = APIClient(baseURL: URL(string: "https://api.test/")!, store: store, session: URLSession(configuration: config))
        StubProtocol.requests = []
    }

    func testLoginStoresRefreshTokenAndSendsNativeHeader() async throws {
        StubProtocol.handler = { _ in (200, Self.auth("A1", String(repeating: "R", count: 40))) }
        let user = try await HomeLinkService(api: client).login(email: " a@example.test ", password: "correct horse battery")
        XCTAssertEqual(user.id, "u1")
        XCTAssertEqual(StubProtocol.requests.first?.value(forHTTPHeaderField: "X-HL-Client"), "native")
        XCTAssertEqual(store.get(APIClient.refreshKey), String(repeating: "R", count: 40))
        XCTAssertEqual(client.accessToken, "A1")
    }

    func testExpiredAccessTokenRefreshesOnceAndRetries() async throws {
        store.set(APIClient.refreshKey, String(repeating: "O", count: 40))
        client.adopt(try APIClient.decoder.decode(AuthResponse.self, from: Self.auth("STALE", String(repeating: "O", count: 40))))
        var refreshes = 0
        StubProtocol.handler = { req in
            if req.url!.path.hasSuffix("/auth/refresh") {
                refreshes += 1
                return (200, Self.auth("FRESH", String(repeating: "N", count: 40)))
            }
            if req.value(forHTTPHeaderField: "Authorization") == "Bearer FRESH" {
                return (200, Data(#"{"items":[]}"#.utf8))
            }
            return (401, Data(#"{"error":{"code":"unauthorized","message":"expired"}}"#.utf8))
        }
        let items: Items<GatewayDTO> = try await client.get("api/v1/home-link/households/h1/gateways")
        XCTAssertEqual(items.items.count, 0)
        XCTAssertEqual(refreshes, 1)
        XCTAssertEqual(store.get(APIClient.refreshKey), String(repeating: "N", count: 40))
    }

    func testRejectedRefreshForgetsTokenAndReportsSessionLoss() async throws {
        store.set(APIClient.refreshKey, String(repeating: "X", count: 40))
        var lost = false
        client.onSessionLost = { lost = true }
        StubProtocol.handler = { _ in (401, Data(#"{"error":{"code":"unauthorized","message":"Session expired"}}"#.utf8)) }
        do {
            let _: MeResponse = try await client.get("api/v1/auth/me")
            XCTFail("expected failure")
        } catch let e as APIError {
            XCTAssertEqual(e.status, 401)
        }
        XCTAssertTrue(lost)
        XCTAssertNil(store.get(APIClient.refreshKey))
    }

    func testUnansweredRefreshKeepsTheSession() async throws {
        client.adopt(try APIClient.decoder.decode(AuthResponse.self, from: Self.auth("STALE", String(repeating: "K", count: 40))))
        var lost = false
        client.onSessionLost = { lost = true }
        StubProtocol.handler = { req in (req.url!.path.hasSuffix("/auth/refresh") ? 503 : 401, Data("{}".utf8)) }
        do {
            let _: MeResponse = try await client.get("api/v1/auth/me")
            XCTFail("expected failure")
        } catch let e as APIError {
            XCTAssertTrue(e.isOffline)
        }
        XCTAssertFalse(lost)
        XCTAssertEqual(store.get(APIClient.refreshKey), String(repeating: "K", count: 40))
        XCTAssertEqual(client.savedUser?.id, "u1")
        _ = client.forget()
        XCTAssertNil(client.savedUser)
    }

    func testServerErrorMessageIsSurfaced() async throws {
        StubProtocol.handler = { _ in (403, Data(#"{"error":{"code":"forbidden","message":"Your role cannot do that"}}"#.utf8)) }
        do {
            let _: Items<GatewayDTO> = try await client.get("api/v1/home-link/households/h1/gateways")
            XCTFail("expected failure")
        } catch let e as APIError {
            XCTAssertEqual(e.code, "forbidden")
            XCTAssertEqual(e.message, "Your role cannot do that")
        }
    }

    func testDiagnosticsCommandBodyAndIdempotencyKey() async throws {
        StubProtocol.handler = { _ in
            (202, Data(#"{"id":"c1","gatewayId":"g1","type":"diagnostics.run","label":"Run","status":"queued","requestedBy":"A","createdAt":"2026-01-01T00:00:00Z"}"#.utf8))
        }
        _ = try await HomeLinkService(api: client).runDiagnostics("h1", gateway: "g1", checks: ["dns"], dnsName: " example.com ")
        let req = try XCTUnwrap(StubProtocol.requests.last)
        let key = try XCTUnwrap(req.value(forHTTPHeaderField: "Idempotency-Key"))
        XCTAssertNotNil(key.range(of: "^[A-Za-z0-9_-]{8,64}$", options: .regularExpression))
        XCTAssertEqual(String(data: req.httpBody ?? Data(), encoding: .utf8), #"{"params":{"checks":["dns"],"dnsName":"example.com"},"type":"diagnostics.run"}"#)
    }

    func testMarkAllReadNamesTheHousehold() async throws {
        StubProtocol.handler = { _ in (200, Data(#"{"updated":1}"#.utf8)) }
        try await HomeLinkService(api: client).markAllRead("h1")
        XCTAssertEqual(String(data: StubProtocol.requests.last?.httpBody ?? Data(), encoding: .utf8), #"{"householdId":"h1"}"#)
    }

    func testSigningOutDuringARefreshStaysSignedOut() async throws {
        client.adopt(try APIClient.decoder.decode(AuthResponse.self, from: Self.auth("STALE", String(repeating: "K", count: 40))))
        let store = self.store!
        StubProtocol.handler = { _ in
            store.set(APIClient.refreshKey, nil)
            return (200, Self.auth("NEW", String(repeating: "N", count: 40)))
        }
        guard case .rejected = await client.refresh() else { return XCTFail("the late answer was used") }
        XCTAssertNil(store.get(APIClient.refreshKey))
    }

    private static let homeId = String(repeating: "a", count: 24)
    private nonisolated static func households(_ id: String) -> Data {
        Data(#"{"items":[{"id":"\#(id)","name":"Home","timezone":"UTC","role":"owner","permissions":[],"createdAt":"2026-01-01T00:00:00Z"}]}"#.utf8)
    }

    func testAnEndedSessionLeavesNothingForTheNextPerson() async throws {
        let auth = try APIClient.decoder.decode(AuthResponse.self, from: Self.auth("A", String(repeating: "K", count: 40)))
        client.adopt(auth)
        let model = AppModel(service: HomeLinkService(api: client))
        let home = Self.homeId
        StubProtocol.handler = { req in
            req.url!.path.hasSuffix("/households") ? (200, Self.households(home)) : (200, Data(#"{"items":[],"unread":0}"#.utf8))
        }
        await model.signedIn(auth.user)
        XCTAssertEqual(model.current?.id, home)

        StubProtocol.handler = { _ in (401, Data("{}".utf8)) }
        _ = try? await model.service.gateways(home)
        XCTAssertEqual(model.phase, .signedOut(expired: true))
        XCTAssertTrue(model.households.isEmpty)
        XCTAssertNil(model.selectedId)
        // Nor in the offline copy: with no connection there is nothing to show.
        StubProtocol.handler = { _ in (503, Data("{}".utf8)) }
        client.adopt(auth)
        StubProtocol.handler = { req in (req.url!.path.hasSuffix("/auth/refresh") ? 503 : 401, Data("{}".utf8)) }
        do {
            _ = try await model.service.households()
            XCTFail("old data was shown")
        } catch let e as APIError {
            XCTAssertTrue(e.isOffline)
        }
    }

    func testALinkOpenedBeforeLoadingIsFollowedAfterwards() async throws {
        let auth = try APIClient.decoder.decode(AuthResponse.self, from: Self.auth("A", String(repeating: "K", count: 40)))
        client.adopt(auth)
        let model = AppModel(service: HomeLinkService(api: client))
        let home = Self.homeId
        StubProtocol.handler = { req in
            req.url!.path.hasSuffix("/households") ? (200, Self.households(home)) : (200, Data(#"{"items":[],"unread":0}"#.utf8))
        }
        model.open(url: URL(string: "homelink://h/\(home)/notifications")!)
        XCTAssertNil(model.pendingSection)
        await model.signedIn(auth.user)
        XCTAssertEqual(model.pendingSection, "notifications")
        await model.signOut()
        XCTAssertNil(model.pendingSection)
    }
}
