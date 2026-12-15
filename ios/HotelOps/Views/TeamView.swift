// Équipe de l'hôtel (director seulement) : ajouter un employé, changer son métier ou son mot de passe, le supprimer.
// Le métier compte tout de suite (l'API le relit à chaque requête) ; un nouveau mot de passe déconnecte l'employé.
import SwiftUI

struct TeamView: View {
    let store: HotelStore
    @State private var adding = false
    @State private var passwordFor: StaffMember?
    @State private var newPassword = ""
    @State private var deleting: StaffMember?
    @State private var message: String?

    private let jobs = ["front", "housekeeping", "manager"]
    private var base: String { "hotels/\(pathPart(store.hotelId))/staff" }

    var body: some View {
        List {
            Section {
                ForEach(store.detail?.staff ?? []) { s in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            VStack(alignment: .leading) {
                                Text(s.name).font(.headline)
                                Text("@\(s.username)").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if s.disabled { Text(t("disabled")).font(.caption).foregroundStyle(.red) }
                            Menu {
                                Picker(t("job"), selection: .init(get: { s.job }, set: { job in Task { await setJob(s, job) } })) {
                                    ForEach(jobs, id: \.self) { Label(t("job_" + $0), systemImage: jobSymbol($0)).tag($0) }
                                }
                                Button { passwordFor = s } label: { Label(t("resetPassword"), systemImage: "key") }
                                Button(role: .destructive) { deleting = s } label: { Label(t("delete"), systemImage: "trash") }
                            } label: {
                                Label(t("job_" + s.job), systemImage: jobSymbol(s.job))
                                    .font(.subheadline.bold())
                                    .padding(.horizontal, 10).padding(.vertical, 6)
                                    .background(Color.accentColor.opacity(0.12), in: Capsule())
                            }
                        }
                    }
                }
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(jobs, id: \.self) { Text("\(t("job_" + $0)) : \(t("jobHint_" + $0))") }
                }
            }
        }
        .navigationTitle(t("tabTeam"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Label(t("addStaff"), systemImage: "person.badge.plus") }
            }
        }
        .sheet(isPresented: $adding) { AddStaffSheet(store: store) }
        .alert(t("resetPassword"), isPresented: .init(get: { passwordFor != nil }, set: { if !$0 { passwordFor = nil } }), presenting: passwordFor) { s in
            SecureField(t("newPassword"), text: $newPassword)
            Button(t("save")) { Task { await setPassword(s) } }
            Button(t("cancel"), role: .cancel) { newPassword = "" }
        } message: { s in
            Text(s.name)
        }
        .confirmationDialog(deleting.map { t("confirmDeleteStaff", $0.name) } ?? "",
                            isPresented: .init(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible, presenting: deleting) { s in
            Button(t("delete"), role: .destructive) { Task { await remove(s) } }
        }
        .alert(message ?? "", isPresented: .init(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button("OK") {}
        }
    }

    private func jobSymbol(_ job: String) -> String {
        switch job {
        case "housekeeping": "bubbles.and.sparkles"
        case "manager": "person.badge.shield.checkmark"
        default: "bell"
        }
    }

    private func setJob(_ s: StaffMember, _ job: String) async {
        do {
            let _: API.Empty = try await API.shared.patch("\(base)/\(pathPart(s.username))", ["job": job])
        } catch {
            store.error = error.localizedDescription
        }
        await store.loadDetail()
    }

    private func setPassword(_ s: StaffMember) async {
        let pw = newPassword
        newPassword = ""
        do {
            let _: API.Empty = try await API.shared.patch("\(base)/\(pathPart(s.username))", ["password": pw])
            message = t("passwordChanged")
        } catch {
            store.error = error.localizedDescription
        }
    }

    private func remove(_ s: StaffMember) async {
        do {
            try await API.shared.delete("\(base)/\(pathPart(s.username))")
        } catch {
            store.error = error.localizedDescription
        }
        await store.loadDetail()
    }
}

struct AddStaffSheet: View {
    let store: HotelStore
    @Environment(\.dismiss) private var dismiss
    @State private var username = ""
    @State private var name = ""
    @State private var password = ""
    @State private var job = "front"
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                TextField(t("username"), text: $username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField(t("name"), text: $name)
                SecureField(t("newPassword"), text: $password)
                Picker(t("job"), selection: $job) {
                    ForEach(["front", "housekeeping", "manager"], id: \.self) { Text(t("job_" + $0)).tag($0) }
                }
                Section { Text(t("jobHint_" + job)).font(.footnote).foregroundStyle(.secondary) }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle(t("addStaff"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(t("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(t("create")) { Task { await create() } }
                        .disabled(busy || username.isEmpty || password.isEmpty)
                }
            }
        }
    }

    private func create() async {
        busy = true
        defer { busy = false }
        do {
            let _: API.Empty = try await API.shared.post("hotels/\(pathPart(store.hotelId))/staff",
                                                          ["username": username, "name": name, "password": password, "job": job])
            await store.loadDetail()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
