import Foundation

enum Format {
    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoPlain = ISO8601DateFormatter()

    static func date(_ s: String?) -> Date? {
        guard let s else { return nil }
        return iso.date(from: s) ?? isoPlain.date(from: s)
    }

    static func relative(_ s: String?, now: Date = Date()) -> String {
        guard let d = date(s) else { return "never" }
        return relative(d, now: now)
    }

    static func relative(_ d: Date, now: Date = Date()) -> String {
        let s = now.timeIntervalSince(d)
        switch s {
        case ..<45: return "just now"
        case ..<90: return "1 minute ago"
        case ..<3600: return "\(Int((s / 60).rounded())) minutes ago"
        case ..<5400: return "1 hour ago"
        case ..<86400: return "\(Int((s / 3600).rounded())) hours ago"
        case ..<172_800: return "yesterday"
        default: return "\(Int((s / 86400).rounded())) days ago"
        }
    }

    static func dateTime(_ s: String?) -> String {
        guard let d = date(s) else { return "—" }
        return d.formatted(date: .abbreviated, time: .shortened)
    }

    static func ms(_ v: Double?) -> String { v.map { "\(Int($0.rounded())) ms" } ?? "—" }

    static func duration(_ sec: Double?) -> String {
        guard let sec else { return "ongoing" }
        let s = Int(sec)
        if s < 60 { return "\(s)s" }
        if s < 3600 { return "\(s / 60) min" }
        return "\(s / 3600) h \((s % 3600) / 60) min"
    }

    static func passwordProblem(_ pw: String) -> String? {
        if pw.count < 12 { return "Use at least 12 characters." }
        if pw.count > 128 { return "Use at most 128 characters." }
        return nil
    }

    static func isEmail(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespaces).range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#, options: .regularExpression) != nil }

    /// Accepts a full invite link (…/invite#token=XYZ) or the bare token.
    static func inviteToken(_ input: String) -> String? {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        var raw = trimmed
        if let r = trimmed.range(of: "token=") { raw = String(trimmed[r.upperBound...]) }
        raw = String(raw.split(separator: "&").first ?? "")
        return raw.range(of: "^[A-Za-z0-9_-]{32,64}$", options: .regularExpression) != nil ? raw : nil
    }

    static let healthLabels = ["healthy": "Healthy", "degraded": "Degraded", "down": "Down", "unknown": "No data yet"]
    static let incidentLabels = [
        "gateway_offline": "Gateway offline", "internet_outage": "Internet outage", "dns_failure": "Name lookups failing",
        "latency_degraded": "Slow connections", "packet_loss": "Failed connection attempts",
    ]
    static let checkLabels: [(String, String)] = [("gateway", "Local gateway"), ("dns", "DNS lookup"), ("internet", "Internet reachability"), ("latency", "Latency")]
    static let commandStatus = [
        "queued": "Waiting for gateway", "delivered": "Running on gateway", "succeeded": "Completed", "failed": "Finished with problems",
        "rejected": "Rejected by gateway", "expired": "Gateway did not pick it up", "timed_out": "Timed out", "cancelled": "Cancelled",
    ]

    static func describeAgent(_ ua: String?) -> String {
        guard let ua, !ua.isEmpty else { return "Unknown device" }
        if ua.hasPrefix("HomeLink-iOS") { return "Home Link app on iPhone" }
        if ua.hasPrefix("HomeLink-Android") { return "Home Link app on Android" }
        let browser = ua.contains("Edg/") ? "Edge" : ua.contains("Chrome/") ? "Chrome" : ua.contains("Firefox/") ? "Firefox" : ua.contains("Safari/") ? "Safari" : "Browser"
        let os = ua.contains("Windows") ? "Windows" : ua.contains("Android") ? "Android" : (ua.contains("iPhone") || ua.contains("iPad")) ? "iOS" : ua.contains("Mac OS") ? "macOS" : ua.contains("Linux") ? "Linux" : nil
        return os.map { "\(browser) on \($0)" } ?? browser
    }
}
