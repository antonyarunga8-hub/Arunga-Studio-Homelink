import LocalAuthentication
import SwiftUI

struct MoreView: View {
    let user: UserDTO
    let household: HouseholdDTO

    var body: some View {
        List {
            NavigationLink { GatewaysView(household: household) } label: { Label("Gateways", systemImage: "wifi.router") }
            NavigationLink { MembersView(household: household) } label: { Label("Members & access", systemImage: "person.2") }
            NavigationLink { AccountView(user: user) } label: { Label("Account & security", systemImage: "person.crop.circle") }
            Text("Household settings, alert preferences and the activity log are in the Home Link web app.").font(.footnote).foregroundStyle(.secondary)
        }
        .navigationTitle("More")
    }
}

// MARK: Gateways

struct GatewaysView: View {
    let household: HouseholdDTO
    @Environment(AppModel.self) private var model
    @State private var phase: Phase<[GatewayDTO]> = .loading
    @State private var refreshError: String?
    @State private var newName = ""
    @State private var enrollment: EnrollmentDTO?
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var removing: GatewayDTO?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if !household.can("gateways.read") {
                    PermissionDeniedCard(what: "gateway details")
                } else {
                    if household.can("gateways.enroll") { pairCard }
                    if let error { FieldError(error) }
                    if let notice { Text(notice).font(.footnote).foregroundStyle(.secondary) }
                    switch phase {
                    case .loading: LoadingView()
                    case .failed(let m): ErrorCard(message: m) { Task { await load() } }
                    case .ready(let list, _):
                        RefreshProblem(message: refreshError) { Task { await load() } }
                        let active = list.filter { $0.status != "revoked" }
                        if active.isEmpty { EmptyCard(title: "No gateways", message: "Pair a gateway to start monitoring this household's network.") }
                        ForEach(active) { gatewayCard($0) }
                    }
                }
            }
            .padding()
        }
        .background(BrandBackground())
        .navigationTitle("Gateways")
        .refreshable { await load() }
        .keepFresh(household.id) { await load() }
        .confirmationDialog("Remove “\(removing?.name ?? "")”?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Remove gateway", role: .destructive) {
                if let g = removing { act { try await model.service.removeGateway(household.id, g.id); await load() } }
            }
        } message: {
            Text("Its key is revoked immediately and the agent stops reporting. Its devices and history are deleted from this household. This cannot be undone.")
        }
    }

    private var pairCard: some View {
        GlassCard {
            Eyebrow("Pair a gateway")
            if let e = enrollment {
                Text("Pairing code for \(e.gatewayName)").font(.headline)
                Text(e.enrollmentCode).font(.system(.title2, design: .monospaced)).textSelection(.enabled)
                Text("Expires \(Format.dateTime(e.expiresAt)). It works once and is never shown again.").font(.caption).foregroundStyle(.secondary)
                Text("homelink-agent enroll --api <server> --code \(e.enrollmentCode)").font(.system(.caption, design: .monospaced)).textSelection(.enabled)
                Button("Done") { enrollment = nil }
            } else {
                Text("Creates a one-time pairing code, valid for 15 minutes. Run the Home Link agent on your router or an always-on computer and enter the code there.").font(.subheadline).foregroundStyle(.secondary)
                Text("Once paired, members of this household can see the devices on this network, including devices used by other people at home. Let them know, and use Home Link only on networks you are responsible for.").font(.footnote).foregroundStyle(.secondary)
                TextField("Gateway name, e.g. Living-room router", text: $newName).textFieldStyle(.roundedBorder)
                Button("Create pairing code") { act { enrollment = try await model.service.createEnrollment(household.id, name: String(newName.prefix(60))) } }
                    .buttonStyle(.borderedProminent).disabled(busy || newName.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }

    private func gatewayCard(_ g: GatewayDTO) -> some View {
        GlassCard {
            if g.isDevelopment { Pill(text: "Development · simulated devices", tone: .warn) }
            Text(g.name).font(.headline)
            HStack { StatusDot(tone: Tone.gateway(g.status)); Text("\(g.status.capitalized) · seen \(Format.relative(g.lastSeenAt))").font(.subheadline).foregroundStyle(.secondary) }
            if g.status == "offline" { Text("No check-in for a while. Make sure the gateway has power and internet, and the agent is running.").font(.caption).foregroundStyle(.secondary) }
            if g.updateAvailable ?? false { Text("A newer agent version is available.").font(.caption).foregroundStyle(.secondary) }
            KeyValueRow(key: "Agent", value: [g.agentVersion, g.platform].compactMap { $0 }.joined(separator: " · ").ifEmpty("—"))
            KeyValueRow(key: "Key fingerprint", value: g.keyFingerprint ?? "—")
            KeyValueRow(key: "Key rotated", value: g.keyRotatedAt.map { Format.dateTime($0) } ?? "Never (original pairing key)")
            KeyValueRow(key: "Paired", value: Format.dateTime(g.createdAt))
            if household.can("commands.run") && g.capabilities.contains("commands.v1") && g.status != "pending" {
                HStack {
                    Button("Refresh status") { command(g, "status.refresh") }.buttonStyle(.bordered)
                    if g.capabilities.contains("devices.read") { Button("Refresh devices") { command(g, "inventory.refresh") }.buttonStyle(.bordered) }
                }
                .disabled(busy)
            }
            if household.can("gateways.remove") { Button("Remove gateway", role: .destructive) { removing = g } }
        }
    }

    private func command(_ g: GatewayDTO, _ type: String) {
        act {
            _ = try await model.service.runCommand(household.id, gateway: g.id, type: type)
            notice = g.status == "online"
                ? "Sent. The gateway picks it up on its next check-in (within about a minute)."
                : "Saved. The gateway is \(g.status); if it does not reconnect within 10 minutes the request expires."
        }
    }

    private func load() async {
        do {
            phase = .ready(try await model.service.gateways(household.id), cachedAt: nil)
            refreshError = nil
        } catch {
            (phase, refreshError) = phase.afterFailure(error)
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        busy = true
        error = nil
        notice = nil
        Task {
            defer { busy = false }
            do { try await work() } catch { self.error = error.localizedDescription }
        }
    }
}

extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}

// MARK: Members

struct MembersView: View {
    let household: HouseholdDTO
    @Environment(AppModel.self) private var model
    @State private var members: [MemberDTO] = []
    @State private var invitations: [InvitationDTO] = []
    @State private var loadError: String?
    @State private var loaded = false
    @State private var busy = false
    @State private var error: String?
    @State private var inviteRole: HouseholdRole = .member
    @State private var inviteHours = 72
    @State private var createdLink: String?
    @State private var removing: MemberDTO?

    private var me: HouseholdRole { HouseholdRole(rawValue: household.role) ?? .viewer }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if !household.can("members.read") {
                    PermissionDeniedCard(what: "the member list")
                } else if let loadError, !loaded {
                    ErrorCard(message: loadError) { Task { await load() } }
                } else if !loaded {
                    LoadingView()
                } else {
                    RefreshProblem(message: loadError) { Task { await load() } }
                    if let error { FieldError(error) }
                    ForEach(members) { m in memberCard(m) }
                    if household.can("members.invite") && !me.grantable.isEmpty { inviteCard }
                    if !invitations.isEmpty { Eyebrow("Pending invitations") }
                    ForEach(invitations) { inv in
                        GlassCard {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(HouseholdRole.label(inv.role))
                                    Text("\(inv.email ?? "anyone with the link") · expires \(Format.dateTime(inv.expiresAt))").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button("Revoke") { act { try await model.service.revokeInvitation(household.id, inv.id) } }.disabled(busy)
                            }
                        }
                    }
                }
            }
            .padding()
        }
        .background(BrandBackground())
        .navigationTitle("Members & access")
        .refreshable { await load() }
        .task { await load() }
        .confirmationDialog("Remove \(removing?.displayName ?? "")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Remove", role: .destructive) { if let m = removing { act { try await model.service.removeMember(household.id, user: m.userId) } } }
        } message: {
            Text("They lose access to this household straight away. You can invite them again later.")
        }
    }

    private func memberCard(_ m: MemberDTO) -> some View {
        let role = HouseholdRole(rawValue: m.role) ?? .viewer
        return GlassCard {
            HStack {
                VStack(alignment: .leading) {
                    Text(m.displayName + (m.isYou ? " (you)" : ""))
                    Text([m.email, "joined \(Format.relative(m.joinedAt))"].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Pill(text: role.label, tone: role == .owner ? .accent : .neutral)
            }
            if household.can("members.manage") && !m.isYou && me.canManage(role) {
                Picker("Role", selection: Binding(get: { role }, set: { new in act { try await model.service.setRole(household.id, user: m.userId, role: new.rawValue) } })) {
                    ForEach(me.grantable, id: \.self) { Text($0.label).tag($0) }
                }
                .disabled(busy)
                Button("Remove from household", role: .destructive) { removing = m }
            }
        }
    }

    private var inviteCard: some View {
        GlassCard {
            Eyebrow("Invite someone")
            Picker("Role", selection: $inviteRole) { ForEach(me.grantable, id: \.self) { Text($0.label).tag($0) } }
            Picker("Expires in", selection: $inviteHours) { Text("1 day").tag(24); Text("3 days").tag(72); Text("7 days").tag(168) }.pickerStyle(.segmented)
            Button("Create invitation") {
                act {
                    let inv = try await model.service.createInvitation(household.id, role: inviteRole.rawValue, hours: inviteHours)
                    if let token = inv.token { createdLink = AppModel.webBaseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/invite#token=" + token }
                }
            }
            .buttonStyle(.borderedProminent).disabled(busy)
            if let link = createdLink {
                Text("Share this link with the person you're inviting. It is shown only once and works for one person.").font(.caption).foregroundStyle(.secondary)
                ShareLink(item: link, message: Text("Join \(household.name) on Home Link")) { Label("Share invitation", systemImage: "square.and.arrow.up") }
            }
        }
        .onAppear { if !me.grantable.contains(inviteRole) { inviteRole = me.grantable.last ?? .viewer } }
    }

    private func load() async {
        do {
            members = try await model.service.members(household.id)
            invitations = household.can("members.invite") ? try await model.service.invitations(household.id).filter { $0.status == "pending" } : []
            loaded = true
            loadError = nil
        } catch {
            if !Task.isCancelled { loadError = error.localizedDescription }
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await work()
                await load()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

// MARK: Account

struct AccountView: View {
    let user: UserDTO
    @Environment(AppModel.self) private var model
    @State private var name = ""
    @State private var currentPw = ""
    @State private var newPw = ""
    @State private var sessions: [SessionDTO] = []
    @State private var sessionsFailed = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var exportFile: URL?
    @State private var deleting = false
    @State private var deletePw = ""
    @State private var deleteConfirm = ""

    var body: some View {
        Form {
            if let error { Section { FieldError(error) } }
            if let notice { Section { Text(notice).font(.footnote) } }
            Section("Profile") {
                TextField("Display name", text: $name)
                Button("Save name") { act { model.profileChanged(try await model.service.updateProfile(name: name)); notice = "Name saved." } }
                    .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty || name == user.displayName)
                LabeledContent("Email", value: user.email)
                if user.emailVerified { Pill(text: "Verified", tone: .good) } else {
                    Button("Send verification email") { act { try await model.service.requestEmailVerification(); notice = "Verification email requested. Open the link on any device." } }
                }
            }
            Section("Appearance") {
                Picker("Theme", selection: Binding(get: { model.theme }, set: { model.setTheme($0) })) {
                    Text("Match system").tag("system"); Text("Light").tag("light"); Text("Dark").tag("dark")
                }
            }
            Section {
                Toggle("Lock with Face ID, Touch ID or passcode", isOn: Binding(get: { model.biometricLock }, set: { model.setBiometricLock($0) }))
                    // Always possible to turn off.
                    .disabled(!model.biometricLock && !LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil))
            } header: { Text("This device") } footer: { Text("Alerts appear in the app; push notifications need provider credentials that are not set up yet.") }
            Section("Change password") {
                SecureField("Current password", text: $currentPw).textContentType(.password)
                SecureField("New password (at least 12 characters)", text: $newPw).textContentType(.newPassword)
                if !newPw.isEmpty, let p = Format.passwordProblem(newPw) { FieldError(p) }
                Button("Change password") {
                    act {
                        try await model.service.changePassword(current: currentPw, new: newPw)
                        currentPw = ""
                        newPw = ""
                        notice = "Password changed. Other devices have been signed out."
                        sessions = (try? await model.service.sessions()) ?? sessions
                    }
                }
                .disabled(busy || currentPw.isEmpty || Format.passwordProblem(newPw) != nil)
            }
            Section("Where you're signed in") {
                if sessionsFailed { FieldError("Couldn't load the list of signed-in devices.") }
                ForEach(sessions) { s in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(Format.describeAgent(s.userAgent))
                            Text("Active \(Format.relative(s.lastUsedAt))").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if s.current { Pill(text: "This device", tone: .accent) } else {
                            Button("Sign out") { act { try await model.service.revokeSession(s.id); sessions = try await model.service.sessions() } }
                        }
                    }
                }
                Button("Sign out") { Task { await model.signOut() } }
                Button("Sign out everywhere") { act { try await model.service.signOutEverywhere(); model.reset() } }
            }
            Section {
                Button("Export my data") {
                    act {
                        let data = try await model.service.exportAccount()
                        let url = FileManager.default.temporaryDirectory.appendingPathComponent("homelink-export.json")
                        try data.write(to: url, options: [.atomic, .completeFileProtection])
                        exportFile = url
                    }
                }
                if let exportFile { ShareLink(item: exportFile) { Label("Save or share the export", systemImage: "square.and.arrow.up") } }
                Button("Delete account", role: .destructive) { deleting = true }
            } header: { Text("Your data") } footer: { Text("Download a copy of the personal data Home Link holds about you, or delete your account.") }
        }
        .scrollContentBackground(.hidden)
        .background(BrandBackground())
        .navigationTitle("Account & security")
        .task {
            name = user.displayName
            do { sessions = try await model.service.sessions() } catch { sessionsFailed = !Task.isCancelled }
        }
        .onDisappear {
            // Do not leave a copy of the export behind.
            if let exportFile { try? FileManager.default.removeItem(at: exportFile) }
            exportFile = nil
        }
        .alert("Delete your account?", isPresented: $deleting) {
            SecureField("Password", text: $deletePw)
            TextField("Type DELETE to confirm", text: $deleteConfirm)
            Button("Delete account", role: .destructive) {
                guard deleteConfirm == "DELETE", !deletePw.isEmpty else { error = "Enter your password and type DELETE to confirm."; return }
                act { try await model.service.deleteAccount(password: deletePw); model.reset() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your account and memberships are removed. Households you own must be transferred or deleted first. This cannot be undone.")
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        busy = true
        error = nil
        notice = nil
        Task {
            defer { busy = false }
            do { try await work() } catch { self.error = error.localizedDescription }
        }
    }
}
