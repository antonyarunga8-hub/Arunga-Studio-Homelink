import Foundation
import LocalAuthentication
import Observation
import SwiftUI

enum SessionPhase: Equatable {
    case loading
    case signedOut(expired: Bool)
    case signedIn(UserDTO)
}

/// App-wide state: session, households, current selection and preferences.
@MainActor
@Observable
final class AppModel {
    let service: HomeLinkService
    var phase: SessionPhase = .loading
    var households: [HouseholdDTO] = []
    var householdsCachedAt: Date?
    var householdsError: String?
    var householdsLoaded = false
    private(set) var selectedId: String?
    var unread = 0
    private(set) var theme: String
    private(set) var biometricLock: Bool
    var unlocked: Bool
    var pendingSection: String?
    /// A link opened before the households were loaded.
    private var pendingLink: URL?

    var current: HouseholdDTO? { households.first { $0.id == selectedId } }

    var colorScheme: ColorScheme? {
        switch theme {
        case "light": .light
        case "dark": .dark
        default: nil
        }
    }

    init(service: HomeLinkService) {
        self.service = service
        selectedId = UserDefaults.standard.string(forKey: "lastHousehold")
        theme = UserDefaults.standard.string(forKey: "theme") ?? "system"
        let lock = UserDefaults.standard.bool(forKey: "biometricLock")
        biometricLock = lock
        unlocked = !lock
        service.api.onSessionLost = { [weak self] in
            guard let self, case .signedIn = self.phase else { return }
            self.reset(expired: true)
        }
    }

    func select(_ id: String?) {
        selectedId = id
        UserDefaults.standard.set(id, forKey: "lastHousehold")
        unread = 0
        if id != nil { Task { await refreshUnread() } }
    }

    func setTheme(_ value: String) {
        theme = value
        UserDefaults.standard.set(value, forKey: "theme")
    }

    func setBiometricLock(_ on: Bool) {
        biometricLock = on
        UserDefaults.standard.set(on, forKey: "biometricLock")
    }

    static func live() -> AppModel {
        let info = Bundle.main.infoDictionary
        let base = URL(string: info?["HLAPIBaseURL"] as? String ?? "") ?? URL(string: "http://localhost:4000/")!
        return AppModel(service: HomeLinkService(api: APIClient(baseURL: base, store: KeychainStore())))
    }

    static var webBaseURL: String { (Bundle.main.infoDictionary?["HLWebBaseURL"] as? String) ?? "http://localhost:5173/" }

    /// iOS keeps Keychain items when an app is deleted, but not its settings. A token
    /// without this marker is from an earlier installation: end that session, so that
    /// deleting the app signs out whoever used it. Runs once per installation, and only
    /// when the app is on screen: before the first unlock the settings cannot be read.
    func endSessionFromEarlierInstall(_ defaults: UserDefaults = .standard) async {
        guard !defaults.bool(forKey: "installed") else { return }
        if service.api.hasRefreshToken { await service.signOut() }
        defaults.set(true, forKey: "installed")
    }

    func restore() async {
        guard service.api.hasRefreshToken else {
            reset(expired: false)
            return
        }
        switch await service.api.refresh() {
        case .refreshed(let user):
            phase = .signedIn(user)
            await loadHouseholds()
        case .rejected: reset(expired: true)
        case .offline:
            // Nobody rejected the session: open with saved data; the first request that gets through refreshes it.
            guard let user = service.api.savedUser else {
                phase = .signedOut(expired: false)
                return
            }
            phase = .signedIn(user)
            await loadHouseholds()
        }
    }

    func signedIn(_ user: UserDTO) async {
        phase = .signedIn(user)
        await loadHouseholds()
    }

    func loadHouseholds() async {
        do {
            let loaded = try await service.households()
            guard case .signedIn = phase else { return } // signed out while loading
            households = loaded.data
            householdsCachedAt = loaded.cachedAt
            householdsError = nil
            householdsLoaded = true
            if current == nil { select(households.first?.id) }
            if let link = pendingLink {
                pendingLink = nil
                open(url: link)
            }
            await refreshUnread()
        } catch {
            householdsError = error.localizedDescription
        }
    }

    /// Counts the selected household only, like the Alerts screen the number sits on.
    func refreshUnread() async {
        guard let id = selectedId else { return }
        if let n = try? await service.unreadCount(id), id == selectedId { unread = n }
    }

    func profileChanged(_ user: UserDTO) {
        if case .signedIn = phase { phase = .signedIn(user) }
    }

    func signOut() async {
        await service.signOut()
        reset()
    }

    /// Forgets everything about the person who was signed in, however their session ended.
    func reset(expired: Bool = false) {
        service.clearCache()
        households = []
        householdsLoaded = false
        householdsError = nil
        select(nil)
        pendingLink = nil
        pendingSection = nil
        phase = .signedOut(expired: expired)
    }

    func open(url: URL) {
        // homelink://h/<householdId>/<section>
        guard url.scheme == "homelink", url.host == "h" else { return }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard let id = parts.first, id.range(of: "^[a-f0-9]{24}$", options: .regularExpression) != nil else { return }
        guard householdsLoaded else {
            pendingLink = url
            return
        }
        guard households.contains(where: { $0.id == id }) else { return }
        if id != selectedId { select(id) }
        pendingSection = parts.count > 1 ? parts[1] : nil
    }

    func unlock() {
        let ctx = LAContext()
        var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            // No passcode set any more: the lock cannot work, so turn it off. After any
            // other problem the app stays locked and the person can try again.
            if err?.code == LAError.Code.passcodeNotSet.rawValue {
                setBiometricLock(false)
                unlocked = true
            }
            return
        }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Home Link") { ok, _ in
            Task { @MainActor in if ok { self.unlocked = true } }
        }
    }
}
