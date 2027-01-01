import SwiftUI

struct MainTabs: View {
    let user: UserDTO
    let household: HouseholdDTO
    var onNewHousehold: () -> Void
    @Environment(AppModel.self) private var model
    @State private var tab = "overview"

    var body: some View {
        TabView(selection: $tab) {
            NavigationStack { OverviewView(household: household, openTab: { tab = $0 }).householdToolbar(household, onNewHousehold) }
                .tabItem { Label("Overview", systemImage: "house") }.tag("overview")
            NavigationStack { DevicesView(household: household).householdToolbar(household, onNewHousehold) }
                .tabItem { Label("Devices", systemImage: "laptopcomputer.and.iphone") }.tag("devices")
            NavigationStack { DiagnosticsView(household: household).householdToolbar(household, onNewHousehold) }
                .tabItem { Label("Diagnostics", systemImage: "stethoscope") }.tag("diagnostics")
            NavigationStack { AlertsView(household: household).householdToolbar(household, onNewHousehold) }
                .tabItem { Label("Alerts", systemImage: "bell") }.tag("alerts")
                .badge(model.unread)
            NavigationStack { MoreView(user: user, household: household).householdToolbar(household, onNewHousehold) }
                .tabItem { Label("More", systemImage: "ellipsis.circle") }.tag("more")
        }
        .id(household.id)
        .onAppear(perform: applyPending)
        .onChange(of: model.pendingSection) { _, _ in applyPending() }
    }

    private func applyPending() {
        guard let s = model.pendingSection else { return }
        switch s {
        case "notifications": tab = "alerts"
        case "diagnostics": tab = "diagnostics"
        case "devices": tab = "devices"
        case "gateways": tab = "more"
        default: break
        }
        model.pendingSection = nil
    }
}

private struct HouseholdToolbar: ViewModifier {
    let household: HouseholdDTO
    let onNew: () -> Void
    @Environment(AppModel.self) private var model

    func body(content: Content) -> some View {
        content
            .scrollContentBackground(.hidden)
            .background(BrandBackground())
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        ForEach(model.households) { h in
                            Button { model.select(h.id) } label: {
                                if h.id == household.id { Label("\(h.name) · \(HouseholdRole.label(h.role))", systemImage: "checkmark") } else { Text("\(h.name) · \(HouseholdRole.label(h.role))") }
                            }
                        }
                        Divider()
                        Button("New household", action: onNew)
                    } label: {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(household.name).font(.headline)
                            Text("Your role: \(HouseholdRole.label(household.role))").font(.caption)
                                .foregroundStyle(Color(uiColor: .secondaryLabel)) // .secondary would dim the button tint until unreadable
                        }
                    }
                    .accessibilityLabel("Household \(household.name). Switch household")
                }
            }
    }
}

extension View {
    func householdToolbar(_ h: HouseholdDTO, _ onNew: @escaping () -> Void) -> some View { modifier(HouseholdToolbar(household: h, onNew: onNew)) }
}

// MARK: Overview

struct OverviewView: View {
    let household: HouseholdDTO
    var openTab: (String) -> Void
    @Environment(AppModel.self) private var model
    @State private var phase: Phase<OverviewDTO> = .loading
    @State private var refreshError: String?
    @State private var summary: NetworkSummary?
    @State private var incidents: [IncidentDTO] = []
    @State private var explain = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                switch phase {
                case .loading: LoadingView()
                case .failed(let m): ErrorCard(message: m) { Task { await load() } }
                case .ready(let o, let cachedAt):
                    OfflineBanner(cachedAt: cachedAt)
                    RefreshProblem(message: refreshError) { Task { await load() } }
                    if o.hasDevelopmentData { DevDataBanner() }
                    if o.gateways.isEmpty {
                        EmptyCard(title: "No gateway paired yet", message: "HomeLink needs a gateway agent running on your router or a computer on your network before it can show anything." + (household.can("gateways.enroll") ? " Pair one under More → Gateways." : " Someone who manages this household can pair one."))
                    } else {
                        health(o)
                        metrics(o)
                        GlassCard {
                            HStack {
                                Eyebrow("Devices")
                                Spacer()
                                if o.devices.source == "simulated" { Pill(text: "Simulated", tone: .warn) }
                            }
                            Text("\(o.devices.online) online of \(o.devices.total)").font(.headline)
                            if let n = o.devices.unknown, n > 0 { Text("\(n) not confirmed: no recent device list from the gateway.").font(.caption).foregroundStyle(.secondary) }
                            if household.can("devices.read") { Button("Explore devices") { openTab("devices") } }
                        }
                        GlassCard {
                            Eyebrow("Gateways")
                            ForEach(o.gateways) { g in
                                HStack {
                                    StatusDot(tone: Tone.gateway(g.status))
                                    VStack(alignment: .leading) {
                                        Text(g.name)
                                        Text("\(g.status.capitalized) · seen \(Format.relative(g.lastSeenAt))").font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                                .accessibilityElement(children: .combine)
                            }
                        }
                        if let s = summary {
                            GlassCard {
                                Eyebrow("Last \(s.windowHours) hours")
                                HStack {
                                    Metric(label: "Internet available", value: s.availabilityPct.map { String(format: "%.1f%%", $0) } ?? "—", note: "\(s.reachableReports) of \(s.reports) checks")
                                    Metric(label: "Median latency", value: Format.ms(s.medianLatencyMs))
                                }
                                Text("Last successful check \(Format.relative(s.lastSuccessfulCheckAt)) · \(s.incidents) incident(s), \(s.openIncidents) ongoing").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        if !incidents.isEmpty {
                            GlassCard {
                                Eyebrow("Recent incidents")
                                ForEach(incidents.prefix(6)) { i in
                                    HStack {
                                        VStack(alignment: .leading) {
                                            Text(Format.incidentLabels[i.kind] ?? i.kind)
                                            Text("Started \(Format.relative(i.startedAt))").font(.caption).foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        if i.endedAt == nil { Pill(text: "Ongoing", tone: .bad) } else { Pill(text: "Recovered · \(Format.duration(i.durationSec))", tone: .good) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .padding()
        }
        .navigationTitle("Overview")
        .refreshable { await load() }
        .keepFresh(household.id) { await load() } // agents report about once a minute
    }

    private func load() async {
        do {
            let o = try await model.service.overview(household.id)
            if household.can("network.read") && o.cachedAt == nil {
                summary = try? await model.service.networkSummary(household.id)
                incidents = (try? await model.service.incidents(household.id)) ?? []
            }
            phase = .ready(o.data, cachedAt: o.cachedAt)
            refreshError = nil
        } catch {
            (phase, refreshError) = phase.afterFailure(error)
        }
    }

    private func health(_ o: OverviewDTO) -> some View {
        GlassCard {
            HStack(spacing: 16) {
                HealthRing(score: o.health.score, status: o.health.status)
                VStack(alignment: .leading, spacing: 4) {
                    Eyebrow("Network health")
                    Text(o.health.status == "healthy" ? "Your connection looks good" : o.health.status == "degraded" ? "Your connection is degraded" : o.health.status == "down" ? "Your internet looks down" : "Waiting for measurements").font(.headline)
                    ForEach(o.health.reasons.prefix(2), id: \.self) { Text($0).font(.caption).foregroundStyle(.secondary) }
                }
            }
            if let l = o.latest {
                Text((l.isStale ?? false) ? "Last report \(Format.relative(l.observedAt)) — this may be out of date." : "Last report \(Format.relative(l.observedAt))").font(.caption).foregroundStyle(.secondary)
            }
            DisclosureGroup("How is this calculated?", isExpanded: $explain) {
                Text("The score starts at 100 and drops for internet probes that fail, failed DNS lookups, median connection time above 100 ms and lost probes. It describes the gateway's connection to the internet only — not Wi-Fi coverage or any single device.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            .font(.subheadline)
        }
    }

    private func metrics(_ o: OverviewDTO) -> some View {
        let l = o.latest
        return GlassCard {
            HStack {
                Metric(label: "Latency", value: Format.ms(l?.medianLatencyMs), note: "Median TCP connect")
                Metric(label: "Probe loss", value: l.map { "\(Int($0.packetLossPct.rounded()))%" } ?? "—", note: "Failed probes")
            }
            HStack {
                Metric(label: "DNS", value: l == nil ? "—" : (l!.dnsOk ? "Resolving" : "Failing"), note: l?.dnsLatencyMs.map { Format.ms($0) })
                Metric(label: "Gateway uptime", value: l?.gatewayUptimeSec.map { Format.duration($0) } ?? "—", note: l?.gatewayUptimeSec == nil ? "Not reported" : nil)
            }
        }
    }
}

// MARK: Devices

struct DevicesView: View {
    let household: HouseholdDTO
    @Environment(AppModel.self) private var model
    @State private var phase: Phase<[DeviceDTO]> = .loading
    @State private var refreshError: String?
    @State private var query = ""
    @State private var filter = "all"

    static func filter(_ list: [DeviceDTO], query: String, filter: String) -> [DeviceDTO] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return list.filter { d in
            let f: Bool = switch filter {
            case "online": d.shownPresence == "online"
            case "offline": d.shownPresence == "offline"
            case "unnamed": d.label == nil
            default: true
            }
            // Masked hardware addresses are never searchable.
            let fields = [d.displayName, d.label, d.hostname, d.ipv4, d.macMasked ? nil : d.mac].compactMap { $0?.lowercased() }
            return f && (q.isEmpty || fields.contains { $0.contains(q) })
        }
        .sorted { ($0.online ? 0 : 1, $0.displayName.lowercased()) < ($1.online ? 0 : 1, $1.displayName.lowercased()) }
    }

    var body: some View {
        Group {
            if !household.can("devices.read") {
                ScrollView { PermissionDeniedCard(what: "the device list").padding() }
            } else {
                List {
                    switch phase {
                    case .loading: LoadingView().listRowBackground(Color.clear)
                    case .failed(let m): ErrorCard(message: m) { Task { await load() } }.listRowBackground(Color.clear)
                    case .ready(let devices, let cachedAt):
                        if cachedAt != nil { OfflineBanner(cachedAt: cachedAt).listRowBackground(Color.clear) }
                        if refreshError != nil { RefreshProblem(message: refreshError) { Task { await load() } }.listRowBackground(Color.clear) }
                        if devices.contains(where: { $0.source == "simulated" }) { Pill(text: "Simulated development data", tone: .warn).listRowBackground(Color.clear) }
                        Picker("Filter", selection: $filter) {
                            Text("All").tag("all"); Text("Online").tag("online"); Text("Offline").tag("offline"); Text("Unnamed").tag("unnamed")
                        }
                        .pickerStyle(.segmented).listRowBackground(Color.clear)
                        let shown = Self.filter(devices, query: query, filter: filter)
                        if devices.isEmpty {
                            EmptyCard(title: "No devices yet", message: "Devices appear after the gateway sends its first inventory.").listRowBackground(Color.clear)
                        } else if shown.isEmpty {
                            EmptyCard(title: "No matches", message: "Try a different search or filter.").listRowBackground(Color.clear)
                        }
                        ForEach(shown) { d in
                            NavigationLink { DeviceDetailView(household: household, deviceId: d.id) } label: {
                                HStack {
                                    StatusDot(tone: d.shownPresence == "online" ? .good : d.shownPresence == "unknown" ? .warn : .neutral)
                                    VStack(alignment: .leading) {
                                        Text(d.displayName)
                                        Text([d.presenceText, d.ipv4, Self.connection(d)].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    if d.restricted ?? false { Pill(text: "Private") }
                                }
                            }
                            .listRowBackground(Color.clear)
                        }
                    }
                }
                .listStyle(.plain)
                .searchable(text: $query, prompt: "Search name or IP")
                .refreshable { await load() }
            }
        }
        .navigationTitle("Devices")
        .keepFresh(household.id) { await load() }
    }

    static func connection(_ d: DeviceDTO) -> String {
        switch d.connection {
        case "wifi": "Wi-Fi" + (d.band.map { " \($0)" } ?? "")
        case "ethernet": "Ethernet"
        default: "Unknown link"
        }
    }

    private func load() async {
        do {
            let l = try await model.service.devices(household.id)
            phase = .ready(l.data, cachedAt: l.cachedAt)
            refreshError = nil
        } catch {
            (phase, refreshError) = phase.afterFailure(error)
        }
    }
}

struct DeviceDetailView: View {
    let household: HouseholdDTO
    let deviceId: String
    @Environment(AppModel.self) private var model
    @State private var phase: Phase<DeviceDetail> = .loading
    @State private var name = ""
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                switch phase {
                case .loading: LoadingView()
                case .failed(let m): ErrorCard(message: m) { Task { await load() } }
                case .ready(let detail, _):
                    let d = detail.device
                    GlassCard {
                        KeyValueRow(key: "Status", value: d.shownPresence == "online" ? "Online" : "\(d.presenceText) · last seen \(Format.relative(d.lastSeenAt))")
                        KeyValueRow(key: "Connection", value: DevicesView.connection(d))
                        if let s = d.signalDbm { KeyValueRow(key: "Signal", value: "\(s) dBm") }
                        KeyValueRow(key: "IP address", value: d.ipv4 ?? "—")
                        KeyValueRow(key: "Hardware address", value: d.mac + (d.macMasked ? " (partly hidden for your role)" : ""))
                        if let h = d.hostname { KeyValueRow(key: "Reported name", value: h) }
                        KeyValueRow(key: "First seen", value: Format.dateTime(d.firstSeenAt))
                        KeyValueRow(key: "Identity", value: d.identity == "simulated" ? "Simulated development device" : d.identity == "labelled" ? "Named by a household member" : "Only what the router reported")
                        if d.randomizedMac ?? false {
                            Text("This device uses a private (randomised) hardware address, common on phones. It may appear as a new device if it changes.").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if household.can("devices.update") {
                        GlassCard {
                            Eyebrow("Name")
                            TextField("Friendly name", text: $name).textFieldStyle(.roundedBorder)
                            if let error { FieldError(error) }
                            HStack {
                                Button(saving ? "Saving…" : "Save name") { save(name) }.buttonStyle(.borderedProminent)
                                    .disabled(saving || name.trimmingCharacters(in: .whitespaces) == (d.label ?? ""))
                                if d.label != nil { Button("Clear") { save(nil) }.disabled(saving) }
                            }
                        }
                    }
                    if !detail.events.isEmpty {
                        GlassCard {
                            Eyebrow("Connection history")
                            ForEach(detail.events.prefix(12), id: \.self) { e in
                                KeyValueRow(key: e.type == "online" ? "Came online" : e.type == "offline" ? "Went offline" : "First discovered", value: Format.dateTime(e.at))
                            }
                        }
                    }
                }
            }
            .padding()
        }
        .background(BrandBackground())
        .navigationTitle(phaseTitle)
        .task { await load() }
    }

    private var phaseTitle: String {
        if case .ready(let d, _) = phase { return d.device.displayName }
        return "Device"
    }

    private func load() async {
        do {
            let d = try await model.service.device(household.id, deviceId)
            name = d.device.label ?? ""
            phase = .ready(d, cachedAt: nil)
        } catch {
            (phase, self.error) = phase.afterFailure(error)
        }
    }

    private func save(_ label: String?) {
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do {
                _ = try await model.service.renameDevice(household.id, deviceId, label: String((label ?? "").prefix(60)))
                await load()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

// MARK: Diagnostics

struct DiagnosticsView: View {
    let household: HouseholdDTO
    @Environment(AppModel.self) private var model
    @State private var report: TroubleshootResponse?
    @State private var gateways: [GatewayDTO] = []
    @State private var commands: [CommandDTO] = []
    @State private var commandsFailed = false
    @State private var loadError: String?
    @State private var gatewayId: String?
    @State private var checks: Set<String> = ["gateway", "dns", "internet", "latency"]
    @State private var dnsName = ""
    @State private var running = false
    @State private var runError: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if !household.can("network.read") {
                    PermissionDeniedCard(what: "network diagnostics")
                } else if let loadError, report == nil {
                    ErrorCard(message: loadError) { Task { await load() } }
                } else if let r = report {
                    RefreshProblem(message: loadError) { Task { await load() } }
                    GlassCard {
                        Eyebrow("What we can see")
                        Text(r.report.summary).font(.headline)
                        ForEach(r.report.findings) { f in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack { Pill(text: f.severity.capitalized, tone: Tone.severity(f.severity)); Text(f.title).font(.subheadline.weight(.semibold)) }
                                Text(f.observation).font(.caption).foregroundStyle(.secondary)
                                if let h = f.hypothesis { Text("Likely cause (\(f.confidence) confidence): \(h)").font(.caption).foregroundStyle(.secondary) }
                                ForEach(f.steps, id: \.self) { Text("• \($0)").font(.caption) }
                            }
                            .padding(.top, 6)
                        }
                        Text("Built-in rules engine (\(r.report.engine)). AI assistance: \(r.ai.available ? "available." : "not available — \(r.ai.reason ?? "no AI provider is configured.")")")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    if household.can("diagnostics.run") { runCard }
                    Eyebrow("Recent diagnostics and commands")
                    if commandsFailed { FieldError("Couldn't load the latest results.") } else if commands.isEmpty { Text("Nothing has been run yet.").font(.subheadline).foregroundStyle(.secondary) }
                    ForEach(commands) { CommandCard(command: $0) }
                } else {
                    LoadingView()
                }
            }
            .padding()
        }
        .navigationTitle("Diagnostics")
        .refreshable { await load() }
        .task(id: household.id) {
            await load()
            // Every 3 s while a command is in flight, so its result appears by itself; otherwise every minute.
            var idle = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                if Task.isCancelled { break }
                if commands.contains(where: { $0.inFlight }) {
                    await loadCommands()
                } else {
                    idle += 1
                    if idle >= 20 { idle = 0; await load() }
                }
            }
        }
    }

    private var usable: [GatewayDTO] { gateways.filter { $0.capabilities.contains("diagnostics.connectivity") && $0.capabilities.contains("commands.v1") } }

    private var runCard: some View {
        GlassCard {
            Eyebrow("On demand")
            Text("Run diagnostics now").font(.headline)
            if usable.isEmpty {
                Text("No paired gateway can run diagnostics. Gateways need agent 0.2.0 or newer.").font(.subheadline).foregroundStyle(.secondary)
            } else {
                if usable.count > 1 {
                    Picker("Gateway", selection: Binding(get: { gatewayId ?? usable.first?.id }, set: { gatewayId = $0 })) {
                        ForEach(usable) { Text($0.name).tag(Optional($0.id)) }
                    }
                }
                ForEach(Format.checkLabels, id: \.0) { pair in
                    Toggle(pair.1, isOn: Binding(get: { checks.contains(pair.0) }, set: { on in if on { checks.insert(pair.0) } else { checks.remove(pair.0) } }))
                }
                TextField("Name to look up (optional), e.g. example.com", text: $dnsName)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).textFieldStyle(.roundedBorder)
                if let runError { FieldError(runError) }
                Button(running ? "Sending…" : "Run diagnostics") { run() }.buttonStyle(.borderedProminent).disabled(running || checks.isEmpty)
                Text("Checks run on the gateway against fixed public test servers. Results are a one-off test, not continuous monitoring.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func load() async {
        do {
            report = try await model.service.troubleshoot(household.id)
            gateways = try await model.service.gateways(household.id).filter { $0.status != "revoked" }
            await loadCommands()
            loadError = nil
        } catch {
            if !Task.isCancelled { loadError = error.localizedDescription }
        }
    }

    private func loadCommands() async {
        do {
            commands = try await model.service.commands(household.id)
            commandsFailed = false
        } catch {
            if !Task.isCancelled { commandsFailed = true }
        }
    }

    private func run() {
        guard let g = gatewayId ?? usable.first?.id else { return }
        running = true
        runError = nil
        Task {
            defer { running = false }
            do {
                _ = try await model.service.runDiagnostics(household.id, gateway: g, checks: Format.checkLabels.map(\.0).filter { checks.contains($0) }, dnsName: dnsName)
                await loadCommands()
            } catch {
                runError = error.localizedDescription
            }
        }
    }
}

struct CommandCard: View {
    let command: CommandDTO
    var body: some View {
        GlassCard {
            HStack {
                VStack(alignment: .leading) {
                    Text(command.label)
                    Text("by \(command.requestedBy) · \(Format.relative(command.createdAt))").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Pill(text: Format.commandStatus[command.status] ?? command.status, tone: command.status == "succeeded" ? .good : command.inFlight ? .accent : command.status == "cancelled" ? .neutral : .warn)
            }
            if let checks = command.result?.checks {
                ForEach(checks, id: \.self) { c in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(Format.checkLabels.first { $0.0 == c.check }?.1 ?? c.check).font(.subheadline)
                            Text(c.detail + (c.latencyMs.map { " (\(Format.ms($0)))" } ?? "")).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Pill(text: c.outcome == "pass" ? "Pass" : c.outcome == "fail" ? "Fail" : c.outcome == "unsupported" ? "Not supported" : c.outcome,
                             tone: c.outcome == "pass" ? .good : c.outcome == "fail" ? .bad : .neutral)
                    }
                    .accessibilityElement(children: .combine)
                }
            } else if let e = command.error {
                Text(e).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

// MARK: Alerts

struct AlertsView: View {
    let household: HouseholdDTO
    @Environment(AppModel.self) private var model
    @State private var phase: Phase<NotificationList> = .loading
    @State private var refreshError: String?
    @State private var actionError: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let actionError { FieldError(actionError) }
                switch phase {
                case .loading: LoadingView()
                case .failed(let m): ErrorCard(message: m) { Task { await load() } }
                case .ready(let list, let cachedAt):
                    OfflineBanner(cachedAt: cachedAt)
                    RefreshProblem(message: refreshError) { Task { await load() } }
                    if list.items.isEmpty { EmptyCard(title: "No alerts", message: "You'll see alerts here when a gateway goes offline, a new device joins or the connection degrades.") }
                    ForEach(list.items) { n in
                        GlassCard {
                            HStack {
                                if n.readAt == nil { StatusDot(tone: .accent).accessibilityLabel("Unread") }
                                Text(n.title).font(.subheadline.weight(.semibold))
                                Spacer()
                                Pill(text: n.severity.capitalized, tone: Tone.severity(n.severity))
                            }
                            Text(n.body).font(.subheadline).foregroundStyle(.secondary)
                            HStack {
                                Text(Format.relative(n.createdAt)).font(.caption).foregroundStyle(.secondary)
                                Spacer()
                                if n.readAt == nil && cachedAt == nil { Button("Mark read") { act { try await model.service.markRead(n.id) } }.font(.caption) }
                            }
                        }
                    }
                    Text("Alert preferences are set per household in the web app. Email and push delivery are not available yet; the app shows alerts when you open it.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding()
        }
        .navigationTitle("Alerts")
        .toolbar {
            if unreadHere > 0 {
                ToolbarItem(placement: .topBarTrailing) { Button("Mark all read") { act { try await model.service.markAllRead(household.id) } } }
            }
        }
        .refreshable { await load() }
        .keepFresh(household.id) {
            await load()
            await model.refreshUnread()
        }
    }

    private var unreadHere: Int {
        if case .ready(let list, _) = phase { return list.unread }
        return 0
    }

    private func load() async {
        do {
            let l = try await model.service.notifications(household.id)
            phase = .ready(l.data, cachedAt: l.cachedAt)
            refreshError = nil
        } catch {
            (phase, refreshError) = phase.afterFailure(error)
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        Task {
            do {
                try await work()
                actionError = nil
                await load()
                await model.refreshUnread()
            } catch {
                actionError = error.localizedDescription
            }
        }
    }
}
