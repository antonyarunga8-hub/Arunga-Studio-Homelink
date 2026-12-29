import SwiftUI

/// Translucent glass card. Uses system materials so contrast adapts to
/// light/dark mode and Increase Contrast / Reduce Transparency settings.
struct GlassCard<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 8) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(18)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Brand.lightBlue.opacity(0.18)))
    }
}

struct Eyebrow: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text.uppercased()).font(.caption2.weight(.semibold)).tracking(1.2).foregroundStyle(.secondary) }
}

struct Pill: View {
    let text: String
    var tone: Tone = .neutral
    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .foregroundStyle(tone.color)
            .padding(.horizontal, 10).padding(.vertical, 3)
            .background(tone.color.opacity(0.12), in: Capsule())
            .overlay(Capsule().strokeBorder(tone.color.opacity(0.35)))
    }
}

struct StatusDot: View {
    let tone: Tone
    var body: some View { Circle().fill(tone.color).frame(width: 10, height: 10).accessibilityHidden(true) }
}

struct HealthRing: View {
    let score: Int?
    let status: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown: Double = 0

    var body: some View {
        let label = Format.healthLabels[status] ?? status
        ZStack {
            Circle().stroke(Brand.lightBlue.opacity(0.2), lineWidth: 12)
            Circle().trim(from: 0, to: shown).stroke(Tone.health(status).color, style: StrokeStyle(lineWidth: 12, lineCap: .round)).rotationEffect(.degrees(-90))
            VStack(spacing: 0) {
                Text(score.map(String.init) ?? "—").font(.system(size: 34, weight: .semibold, design: .rounded))
                Text(label).font(.caption).foregroundStyle(Tone.health(status).color)
            }
        }
        .frame(width: 124, height: 124)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(score.map { "Network health \($0) out of 100, \(label)" } ?? "Network health unknown")
        .onAppear { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.9)) { shown = Double(score ?? 0) / 100 } }
        .onChange(of: score) { _, new in shown = Double(new ?? 0) / 100 }
    }
}

struct LoadingView: View {
    var text = "Loading…"
    var body: some View { HStack(spacing: 10) { ProgressView(); Text(text).foregroundStyle(.secondary) }.frame(maxWidth: .infinity).padding() }
}

struct ErrorCard: View {
    let message: String
    var retry: (() -> Void)?
    var body: some View {
        GlassCard {
            Text(message.localizedCaseInsensitiveContains("reach") ? "You're offline" : "Something went wrong").font(.headline)
            Text(message)
            if let retry { Button("Try again", action: retry).buttonStyle(.bordered) }
        }
    }
}

struct EmptyCard: View {
    let title: String
    let message: String
    var body: some View {
        GlassCard {
            Text(title).font(.headline)
            Text(message).font(.subheadline).foregroundStyle(.secondary)
        }
    }
}

struct PermissionDeniedCard: View {
    let what: String
    var body: some View { EmptyCard(title: "Not available for your role", message: "Your role in this household does not include \(what). Ask the household owner if you need access.") }
}

struct OfflineBanner: View {
    let cachedAt: Date?
    var body: some View {
        if let cachedAt {
            Text("Offline — showing data saved \(Format.relative(cachedAt)). It refreshes when you reconnect.")
                .font(.footnote).padding(12).frame(maxWidth: .infinity, alignment: .leading)
                .background(Brand.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
        }
    }
}

/// Shown above data that stayed on screen although refreshing it failed.
struct RefreshProblem: View {
    let message: String?
    let retry: () -> Void
    var body: some View {
        if let message {
            VStack(alignment: .leading, spacing: 6) {
                Text("Couldn't refresh, so this may be out of date. \(message)")
                Button("Try again", action: retry)
            }
            .font(.footnote).padding(12).frame(maxWidth: .infinity, alignment: .leading)
            .background(Brand.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
        }
    }
}

extension View {
    /// Loads now and then every minute while the screen is shown.
    func keepFresh(_ id: String, _ load: @escaping @MainActor () async -> Void) -> some View {
        task(id: id) {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }
}

struct DevDataBanner: View {
    var body: some View {
        Text("Development gateway connected. Device inventory from it is simulated. Internet, latency and DNS results are real measurements from the machine running the development agent, not from a router.")
            .font(.footnote).padding(12).frame(maxWidth: .infinity, alignment: .leading)
            .background(Brand.amber.opacity(0.10), in: RoundedRectangle(cornerRadius: 14))
            .accessibilityLabel("Note: development data. Device inventory is simulated.")
    }
}

struct KeyValueRow: View {
    let key: String
    let value: String
    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(key).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
            Text(value).frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.subheadline)
        .accessibilityElement(children: .combine)
    }
}

struct Metric: View {
    let label: String
    let value: String
    var note: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Eyebrow(label)
            Text(value).font(.title2.weight(.semibold))
            if let note { Text(note).font(.caption).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Loading/error/cached state shared by screens.
enum Phase<T> {
    case loading
    case failed(String)
    case ready(T, cachedAt: Date?)

    /// What to show after a failed load: data on screen stays, with a message
    /// saying it was not refreshed, unless access to it was lost.
    func afterFailure(_ error: Error) -> (Phase<T>, String?) {
        if Task.isCancelled { return (self, nil) } // the person left the screen
        let status = (error as? APIError)?.status
        if case .ready = self, status != 403, status != 404 { return (self, error.localizedDescription) }
        return (.failed(error.localizedDescription), nil)
    }
}
