import SwiftUI

/// ArungaStudio brand palette.
enum Brand {
    static let deepNavy = Color(red: 0x08 / 255, green: 0x14 / 255, blue: 0x26 / 255)
    static let navyBlue = Color(red: 0x10 / 255, green: 0x2B / 255, blue: 0x50 / 255)
    static let electricBlue = Color(red: 0x28 / 255, green: 0x7B / 255, blue: 0xFA / 255)
    static let lightBlue = Color(red: 0xA8 / 255, green: 0xD5 / 255, blue: 0xFF / 255)
    static let cloudWhite = Color(red: 0xF4 / 255, green: 0xF7 / 255, blue: 0xFC / 255)
    static let teal = Color(red: 0x0D / 255, green: 0x9B / 255, blue: 0x91 / 255)
    static let amber = Color(red: 0.89, green: 0.64, blue: 0.23)
    static let red = Color(red: 0.90, green: 0.28, blue: 0.30)
}

/// The HomeLink logo; the asset has a version for light and for dark backgrounds.
struct BrandLogo: View {
    var body: some View {
        Image("Logo").accessibilityLabel("HomeLink by ArungaStudio")
    }
}

struct BrandBackground: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        LinearGradient(
            colors: scheme == .dark ? [Brand.deepNavy, Color(red: 0.04, green: 0.11, blue: 0.22), Brand.deepNavy] : [Brand.cloudWhite, Color(red: 0.91, green: 0.95, blue: 0.99), Brand.cloudWhite],
            startPoint: .top, endPoint: .bottom
        )
        .ignoresSafeArea()
    }
}

enum Tone {
    case good, warn, bad, accent, neutral
    var color: Color {
        switch self {
        case .good: Brand.teal
        case .warn: Brand.amber
        case .bad: Brand.red
        case .accent: Brand.electricBlue
        case .neutral: .secondary
        }
    }

    static func gateway(_ s: String) -> Tone { s == "online" ? .good : s == "stale" ? .warn : (s == "offline" || s == "revoked") ? .bad : .neutral }
    static func health(_ s: String) -> Tone { s == "healthy" ? .good : s == "degraded" ? .warn : s == "down" ? .bad : .neutral }
    static func severity(_ s: String) -> Tone { s == "critical" ? .bad : s == "warning" ? .warn : s == "ok" ? .good : .accent }
}
