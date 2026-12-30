import XCTest
@testable import HomeLink

@MainActor
final class ReinstallTests: XCTestCase {
    private let probe = "reinstall_probe"

    /// Normally checks the rule itself. CI also runs this test twice more on a simulator,
    /// deleting the app in between, to check the real Keychain (REINSTALL_PHASE).
    func testASessionFromAnEarlierInstallationIsForgotten() async throws {
        let keychain = KeychainStore()
        switch ProcessInfo.processInfo.environment["REINSTALL_PHASE"] {
        case "before":
            // Let the running app finish its own start first.
            try await waitUntil { UserDefaults.standard.bool(forKey: "installed") }
            keychain.set(probe, "kept")
            keychain.set(APIClient.refreshKey, "old-session")
            XCTAssertEqual(keychain.get(APIClient.refreshKey), "old-session", "the Keychain does not work in this build")
        case "after":
            XCTAssertEqual(keychain.get(probe), "kept", "iOS removed the Keychain item, so there was nothing to fix")
            // Nothing is called here: the app itself must have dropped the session when it started.
            try await waitUntil { UserDefaults.standard.bool(forKey: "installed") }
            XCTAssertNil(keychain.get(APIClient.refreshKey))
            keychain.set(probe, nil)
        default:
            let suite = "reinstall-\(UUID().uuidString)"
            let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
            defer { defaults.removePersistentDomain(forName: suite) }
            let store = MemoryStore()
            let url = try XCTUnwrap(URL(string: "https://api.homelink.invalid/"))
            let model = AppModel(service: HomeLinkService(api: APIClient(baseURL: url, store: store)))
            store.set(APIClient.refreshKey, "old-session")
            await model.endSessionFromEarlierInstall(defaults)
            XCTAssertNil(store.get(APIClient.refreshKey))
            // The next start of the same installation keeps its session.
            store.set(APIClient.refreshKey, "new-session")
            await model.endSessionFromEarlierInstall(defaults)
            XCTAssertEqual(store.get(APIClient.refreshKey), "new-session")
        }
    }

    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0..<150 where !condition() { try await Task.sleep(for: .milliseconds(200)) }
        XCTAssertTrue(condition(), "timed out")
    }
}
