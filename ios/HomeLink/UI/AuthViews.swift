import SwiftUI

struct AuthView: View {
    let expired: Bool
    @Environment(AppModel.self) private var model
    @State private var mode = "login"
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var touched = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?

    private var emailError: String? { touched && !Format.isEmail(email) ? "Enter a valid email address." : nil }
    private var passwordError: String? {
        guard touched else { return nil }
        if mode == "register" { return Format.passwordProblem(password) }
        if mode == "login" && password.isEmpty { return "Enter your password." }
        return nil
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Eyebrow("ArungaStudio")
                Text("Home Link").font(.largeTitle.weight(.semibold))
                if expired {
                    Text("Your session ended. Please sign in again.")
                        .font(.footnote).padding(12).frame(maxWidth: .infinity, alignment: .leading)
                        .background(Brand.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
                }
                GlassCard {
                    Text(mode == "register" ? "Create your account" : mode == "reset" ? "Reset your password" : "Sign in").font(.headline)
                    if mode == "register" {
                        TextField("Your name", text: $name).textContentType(.name).textFieldStyle(.roundedBorder)
                        if touched && name.trimmingCharacters(in: .whitespaces).isEmpty { FieldError("Tell us what to call you.") }
                    }
                    TextField("Email", text: $email)
                        .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .textFieldStyle(.roundedBorder)
                    if let emailError { FieldError(emailError) }
                    if mode != "reset" {
                        SecureField("Password", text: $password)
                            .textContentType(mode == "register" ? .newPassword : .password).textFieldStyle(.roundedBorder)
                        if let passwordError { FieldError(passwordError) } else if mode == "register" { Text("At least 12 characters.").font(.caption).foregroundStyle(.secondary) }
                    }
                    if let error { FieldError(error) }
                    if let notice, mode == "reset" { Text(notice).font(.footnote).foregroundStyle(Brand.teal) }
                    Button(action: submit) {
                        Text(busy ? "Please wait…" : mode == "register" ? "Create account" : mode == "reset" ? "Send reset link" : "Sign in").frame(maxWidth: .infinity, minHeight: 32)
                    }
                    .buttonStyle(.borderedProminent).disabled(busy)
                    HStack {
                        Button(mode == "login" ? "Create an account" : "Back to sign in") { mode = mode == "login" ? "register" : "login"; touched = false; error = nil }
                        Spacer()
                        if mode == "login" { Button("Forgot password?") { mode = "reset"; touched = false; error = nil } }
                    }
                    .font(.subheadline)
                }
                Text("Home Link monitors your home network through a gateway you pair. It never opens your router to the internet.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .padding(24)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
        }
    }

    private func submit() {
        touched = true
        let valid = Format.isEmail(email) && (mode == "reset" || (mode == "login" ? !password.isEmpty : Format.passwordProblem(password) == nil && !name.trimmingCharacters(in: .whitespaces).isEmpty))
        guard valid else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                switch mode {
                case "register": await model.signedIn(try await model.service.register(name: name, email: email, password: password))
                case "reset":
                    try await model.service.requestPasswordReset(email: email)
                    notice = "If an account exists for that address, a reset link is on its way. Open it on any device to choose a new password."
                default: await model.signedIn(try await model.service.login(email: email, password: password))
                }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

struct FieldError: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.caption).foregroundStyle(Brand.red) }
}

struct OnboardingView: View {
    var onDone: () -> Void
    @Environment(AppModel.self) private var model
    @State private var name = ""
    @State private var invite = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Eyebrow("Welcome")
                Text("Set up your household").font(.title.weight(.semibold))
                GlassCard {
                    Text("A household holds your gateways, devices and the people who can see them. You will be its owner.").font(.subheadline).foregroundStyle(.secondary)
                    TextField("Household name, e.g. Kilimani home", text: $name).textFieldStyle(.roundedBorder)
                    Button("Create household") { act { let h = try await model.service.createHousehold(name: name); return h.id } }
                        .buttonStyle(.borderedProminent).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                GlassCard {
                    Text("Joining someone else's household?").font(.headline)
                    Text("Paste the invitation link or code they sent you.").font(.subheadline).foregroundStyle(.secondary)
                    TextField("Invitation link or code", text: $invite).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    Button("Join household") { act { try await model.service.acceptInvitation(token: Format.inviteToken(invite) ?? "").householdId } }
                        .buttonStyle(.bordered).disabled(busy || Format.inviteToken(invite) == nil)
                }
                if let error { FieldError(error) }
                if !model.households.isEmpty { Button("Cancel", action: onDone) }
                Button("Sign out") { Task { await model.signOut() } }
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
    }

    private func act(_ work: @escaping () async throws -> String) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let id = try await work()
                await model.loadHouseholds()
                model.select(id)
                onDone()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
