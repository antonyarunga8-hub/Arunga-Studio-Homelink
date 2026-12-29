import XCTest
@testable import HomeLink

final class LogicTests: XCTestCase {
    func testRoleGrantsMatchServer() {
        XCTAssertEqual(HouseholdRole.owner.grantable, [.admin, .network_manager, .member, .viewer])
        XCTAssertEqual(HouseholdRole.admin.grantable, [.network_manager, .member, .viewer])
        XCTAssertTrue(HouseholdRole.viewer.grantable.isEmpty)
        XCTAssertFalse(HouseholdRole.admin.canManage(.admin))
        XCTAssertEqual(HouseholdRole.label("viewer"), "Guest (read-only)")
    }

    func testInviteTokenExtraction() {
        let t = String(repeating: "A", count: 43)
        XCTAssertEqual(Format.inviteToken("https://app.example/invite#token=\(t)"), t)
        XCTAssertEqual(Format.inviteToken("  \(t)\n"), t)
        XCTAssertNil(Format.inviteToken("https://evil.example/invite#token=../../x"))
    }

    func testPasswordRules() {
        XCTAssertEqual(Format.passwordProblem("short"), "Use at least 12 characters.")
        XCTAssertNil(Format.passwordProblem("twelve chars"))
    }

    func testRelativeTime() {
        let now = Date()
        XCTAssertEqual(Format.relative(now.addingTimeInterval(-10), now: now), "just now")
        XCTAssertEqual(Format.relative(now.addingTimeInterval(-300), now: now), "5 minutes ago")
        XCTAssertEqual(Format.relative("2026-01-01T00:00:00.000Z", now: Format.date("2026-01-01T03:00:00Z")!), "3 hours ago")
    }

    func testMaskedMacsAreNotSearchable() throws {
        func device(_ id: String, _ mac: String, masked: Bool) throws -> DeviceDTO {
            try JSONDecoder().decode(DeviceDTO.self, from: Data("""
            {"id":"\(id)","gatewayId":"g","displayName":"D\(id)","mac":"\(mac)","macMasked":\(masked),"connection":"wifi","online":true,
             "source":"measured","identity":"discovered","firstSeenAt":"2026-01-01T00:00:00Z","lastSeenAt":"2026-01-01T00:00:00Z","futureField":1}
            """.utf8))
        }
        let list = [try device("1", "aa:bb:**:**:**:01", masked: true), try device("2", "aa:bb:cc:dd:ee:02", masked: false)]
        XCTAssertEqual(DevicesView.filter(list, query: "aa:bb", filter: "all").map(\.id), ["2"])
    }

    func testSessionDescriptions() {
        XCTAssertEqual(Format.describeAgent("HomeLink-iOS/0.1.0"), "Home Link app on iPhone")
        XCTAssertEqual(Format.describeAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36"), "Chrome on Windows")
    }

    func testAFailedRefreshKeepsDataButSaysSoUnlessAccessWasLost() {
        let shown = Phase<Int>.ready(1, cachedAt: nil)
        let (kept, message) = shown.afterFailure(APIError(code: "http_500", message: "down", status: 500))
        guard case .ready(1, _) = kept else { return XCTFail("data was dropped") }
        XCTAssertEqual(message, "down")
        let (lost, none) = shown.afterFailure(APIError(code: "forbidden", message: "no", status: 403))
        guard case .failed("no") = lost else { return XCTFail("data stayed after access was lost") }
        XCTAssertNil(none)
    }
}
