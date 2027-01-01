import SwiftUI

@main
struct HomeLinkApp: App {
    @State private var model = AppModel.live()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(model.colorScheme)
                .tint(Brand.electricBlue)
                .task {
                    await model.endSessionFromEarlierInstall()
                    await model.restore()
                }
                .onOpenURL { model.open(url: $0) }
                .onChange(of: scenePhase) { _, phase in
                    // Re-lock when the app goes to the background.
                    if phase == .background, model.biometricLock { model.unlocked = false }
                }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @State private var creating = false

    var body: some View {
        ZStack {
            BrandBackground()
            if !model.unlocked {
                VStack(spacing: 12) {
                    BrandLogo().padding(.bottom, 12)
                    Text("HomeLink is locked").font(.title3.weight(.semibold))
                    Text("Unlock with Face ID, Touch ID or your passcode.").foregroundStyle(.secondary)
                    Button("Unlock") { model.unlock() }.buttonStyle(.borderedProminent)
                }
                .padding()
                .onAppear { model.unlock() }
            } else {
                switch model.phase {
                case .loading:
                    LoadingView(text: "Signing you in…")
                case .signedOut(let expired):
                    AuthView(expired: expired)
                case .signedIn(let user):
                    if !model.householdsLoaded && model.householdsError == nil {
                        LoadingView()
                    } else if let error = model.householdsError, model.current == nil {
                        ErrorCard(message: error) { Task { await model.loadHouseholds() } }.padding()
                    } else if let household = model.current, !creating {
                        MainTabs(user: user, household: household, onNewHousehold: { creating = true })
                    } else {
                        OnboardingView(onDone: { creating = false })
                    }
                }
            }
        }
    }
}
