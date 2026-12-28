// Demandes des clients (serviettes, ménage, produits, problème…). Le texte libre est déjà traduit par l'API.
import SwiftUI

struct RequestsView: View {
    let store: HotelStore
    @State private var showDone = false
    @State private var original: Set<String> = []
    @State private var repairFrom: GuestRequest?
    @State private var cancelling: GuestRequest?

    private var lang: String { Prefs.shared.lang.rawValue }

    var body: some View {
        // Les commandes annulées vont avec les demandes traitées.
        let list = store.requests.filter { ($0.status != "open") == showDone }
        List {
            Picker("", selection: $showDone) {
                Text("\(t("openRequests")) \(store.openRequestCount)").tag(false)
                Text(t("doneRequests")).tag(true)
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if list.isEmpty {
                Text(t("noRequests")).foregroundStyle(.secondary)
            }
            ForEach(list) { r in
                row(r)
                    .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                        if r.status == "open" {
                            Button { Task { await store.setRequest(r, done: true) } } label: {
                                Label(t("requestDone"), systemImage: "checkmark")
                            }
                            .tint(RoomStatus.done.color)
                        } else if r.status == "done" {
                            Button { Task { await store.setRequest(r, done: false) } } label: {
                                Label(t("reopen"), systemImage: "arrow.uturn.backward")
                            }
                        }
                    }
            }
        }
        .navigationTitle(t("tabRequests"))
        .refreshable { await store.loadRequests() }
        .navigationDestination(for: RoomRef.self) { RoomDetailView(store: store, code: $0.code) }
        .sheet(item: $repairFrom) { RepairForm(store: store, request: $0) }
        .confirmationDialog(t("orderCancelConfirm"), isPresented: .init(get: { cancelling != nil }, set: { if !$0 { cancelling = nil } }), titleVisibility: .visible, presenting: cancelling) { r in
            Button(t("orderCancel"), role: .destructive) { Task { await store.cancelOrder(r) } }
        }
    }

    private func row(_ r: GuestRequest) -> some View {
        let translated = r.lang != lang ? r.tr[lang] : nil
        let showOriginal = original.contains(r.id) || translated == nil
        let room = store.rooms.first { $0.id == r.roomId }
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                if let room {
                    NavigationLink(value: RoomRef(code: room.code)) {
                        Text(t("roomN", r.roomNumber)).font(.headline)
                    }
                    .buttonStyle(.borderless)
                } else {
                    Text(t("roomN", r.roomNumber)).font(.headline)
                }
                Spacer()
                Text(Fmt.ago(r.at)).font(.caption).foregroundStyle(.secondary)
            }
            Label(t("kind_" + r.kind), systemImage: Symbols.requestKind(r.kind))
                .font(.subheadline.bold())
                .foregroundStyle(r.kind == "problem" ? RoomStatus.todo.color : .primary)
            if let items = r.items, !items.isEmpty {
                OrderLinesView(items: items, total: r.total, cancelled: r.status == "cancelled")
            }
            if !r.text.isEmpty {
                Text(showOriginal ? r.text : translated ?? r.text)
                if translated != nil {
                    Button(original.contains(r.id) ? t("showTranslation") : t("showOriginal")) {
                        if original.contains(r.id) { original.remove(r.id) } else { original.insert(r.id) }
                    }
                    .font(.caption.bold())
                    .buttonStyle(.borderless)
                }
            }
            // Une demande « 不具合 » devient une panne d'un bouton (texte japonais et photo repris par l'API).
            if r.kind == "problem" && r.status == "open" {
                Button { repairFrom = r } label: {
                    Label(t("repairFromRequestBtn"), systemImage: "wrench.and.screwdriver").font(.subheadline.bold())
                }
                .buttonStyle(.bordered)
            }
            if r.kind == "order" && r.status == "open" && store.can("front") {
                Button(role: .destructive) { cancelling = r } label: {
                    Label(t("orderCancel"), systemImage: "xmark").font(.subheadline)
                }
                .buttonStyle(.borderless)
                .tint(.red)
            }
            if r.status == "open" {
                Button {
                    Task { await store.setRequest(r, done: true) }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "checkmark")
                        Text(t("requestDone"))
                    }
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .tint(RoomStatus.done.color)
            } else if r.status == "cancelled" {
                Label([t("orderCancelled"), r.doneBy].compactMap { $0 }.joined(separator: " · "), systemImage: "xmark.circle").font(.caption).foregroundStyle(.secondary)
            } else if let by = r.doneBy {
                Label(by, systemImage: "checkmark.circle.fill").font(.caption).foregroundStyle(RoomStatus.done.color)
            }
        }
        .padding(.vertical, 4)
    }
}

/// Lignes d'une commande du catalogue (nom tel que l'hôtel l'a écrit, quantité, prix figé) et total.
struct OrderLinesView: View {
    let items: [OrderLine]
    let total: Int?
    var cancelled = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(items, id: \.self) { i in
                HStack {
                    Text("\(i.name) ×\(i.qty)")
                    Spacer()
                    Text(Fmt.yen(i.price * i.qty)).monospacedDigit()
                }
            }
            if let total {
                Divider()
                HStack {
                    Text(t("orderTotal")).bold()
                    Spacer()
                    Text(Fmt.yen(total)).bold().monospacedDigit()
                }
            }
        }
        .font(.subheadline)
        .strikethrough(cancelled)
        .foregroundStyle(cancelled ? .secondary : .primary)
        .padding(10)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
    }
}
