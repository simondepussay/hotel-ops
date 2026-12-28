// Onglet その他 : infos de l'hôtel (lecture), équipe et mode chronométré (director), compte et langue.
import SwiftUI

struct MoreView: View {
    let store: HotelStore

    var body: some View {
        List {
            if store.can("clean") {
                Section {
                    NavigationLink { RepairsView(store: store) } label: {
                        Label(t("tabRepairs"), systemImage: "wrench.and.screwdriver").badge(store.openRepairCount)
                    }
                    NavigationLink { LostView(store: store) } label: {
                        Label(t("tabLost"), systemImage: "bag").badge(store.storedLostCount)
                    }
                }
            }
            Section {
                NavigationLink { InfoView(store: store) } label: { Label(t("tabInfo"), systemImage: "info.circle") }
                if store.can("manage") {
                    NavigationLink { ProductsView(store: store) } label: { Label(t("catalog"), systemImage: "takeoutbag.and.cup.and.straw") }
                }
                if Session.shared.isDirector {
                    NavigationLink { TeamView(store: store) } label: { Label(t("tabTeam"), systemImage: "person.3") }
                }
            }
            if Session.shared.isDirector, let hotel = store.hotel {
                Section {
                    Toggle(isOn: .init(get: { hotel.timingMode }, set: { on in Task { await store.setTimingMode(on) } })) {
                        Label(t("timingMode"), systemImage: "stopwatch")
                    }
                } footer: {
                    Text(t("timingHelp"))
                }
                Section {
                    Button { Session.shared.openHotelId = nil } label: { Label(t("switchHotel"), systemImage: "building.2") }
                }
            }
            AccountSections(store: store)
        }
        .navigationTitle(t("tabMore"))
    }
}

/// Compte, langue et accès au web : sur l'onglet その他, et en feuille sur la liste des hôtels.
struct AccountView: View {
    let store: HotelStore?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List { AccountSections(store: store) }
            .navigationTitle(t("account"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(t("close")) { dismiss() } } }
    }
}

struct AccountSections: View {
    let store: HotelStore?
    @State private var prefs = Prefs.shared
    @State private var confirmLogout = false

    var body: some View {
        Section(t("account")) {
            if let user = Session.shared.user {
                VStack(alignment: .leading) {
                    Text(user.name).font(.headline)
                    Text("@\(user.username) · \(user.role == "director" ? t("role_director") : t("job_" + (user.job ?? "front")))")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Picker(t("language"), selection: $prefs.lang) {
                ForEach(Lang.allCases) { Text($0.label).tag($0) }
            }
            LabeledContent(t("server"), value: Session.shared.server.label)
        }
        // Les réglages qui restent sur le web ne concernent que le director et la マネージャー.
        if store?.can("manage") ?? Session.shared.isDirector {
            webSection
        }
        Section {
            Button(role: .destructive) { confirmLogout = true } label: {
                Label(t("logout"), systemImage: "rectangle.portrait.and.arrow.right")
            }
            .confirmationDialog(t("logoutConfirm"), isPresented: $confirmLogout, titleVisibility: .visible) {
                Button(t("logout"), role: .destructive) { Session.shared.logout() }
            }
        }
    }

    private var webSection: some View {
        Section {
            Link(destination: Session.shared.server.webURL) { Label(t("openWeb"), systemImage: "safari") }
        } header: {
            Text(t("onWeb"))
        } footer: {
            Text(t("onWebText"))
        }
    }
}

/// Infos de l'hôtel pour les clients (lecture seule ici : le staff s'en sert pour répondre au téléphone).
struct InfoView: View {
    let store: HotelStore
    @State private var items: [InfoItem]?
    @State private var original = false

    private var lang: String { Prefs.shared.lang.rawValue }

    var body: some View {
        List {
            Section {
                if let items {
                    if items.isEmpty { Text(t("infoEmptyStaff")).foregroundStyle(.secondary) }
                    ForEach(items) { i in
                        let tr = (!original && i.lang != lang) ? i.tr[lang] : nil
                        VStack(alignment: .leading, spacing: 6) {
                            Label(tr?.title ?? i.title, systemImage: Symbols.icon(i.icon)).font(.headline)
                            if !i.text.isEmpty { Text(tr?.text ?? i.text).textSelection(.enabled) }
                        }
                        .padding(.vertical, 4)
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            } footer: {
                Text(t("infoStaffLead"))
            }
        }
        .navigationTitle(t("tabInfo"))
        .toolbar {
            if lang != "ja" {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(original ? t("showTranslation") : t("showOriginal")) { original.toggle() }
                }
            }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        if let res: InfoResponse = try? await API.shared.get("hotels/\(pathPart(store.hotelId))/info") {
            items = res.items
        } else if items == nil {
            items = []
        }
    }
}
