import SwiftUI

struct LoginView: View {
    @State private var session = Session.shared
    @State private var prefs = Prefs.shared
    @State private var username = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @FocusState private var focus: Field?

    private enum Field { case username, password }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 8) {
                        Image(systemName: "building.2.crop.circle.fill")
                            .font(.system(size: 64))
                            .foregroundStyle(.tint)
                        Text(t("appName")).font(.largeTitle.bold())
                        Text(t("loginLead")).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }

                Section {
                    TextField(t("username"), text: $username)
                        .textContentType(.username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focus, equals: .username)
                        .submitLabel(.next)
                        .onSubmit { focus = .password }
                    SecureField(t("password"), text: $password)
                        .textContentType(.password)
                        .focused($focus, equals: .password)
                        .submitLabel(.go)
                        .onSubmit { Task { await login() } }
                }

                if let error {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        Task { await login() }
                    } label: {
                        HStack {
                            Spacer()
                            if busy { ProgressView() } else { Text(t("login")).bold() }
                            Spacer()
                        }
                    }
                    .disabled(busy || username.isEmpty || password.isEmpty)
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(t("guestOnWeb"))
                        Text(t("noAccount"))
                    }
                }

                Section {
                    Picker(t("language"), selection: $prefs.lang) {
                        ForEach(Lang.allCases) { Text($0.label).tag($0) }
                    }
                    Picker(t("server"), selection: $session.server) {
                        ForEach(Server.allCases) { Text($0.label).tag($0) }
                    }
                }
            }
        }
    }

    private func login() async {
        guard !username.isEmpty, !password.isEmpty else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await session.login(username: username.trimmingCharacters(in: .whitespaces), password: password)
        } catch {
            self.error = error.localizedDescription
        }
    }
}
