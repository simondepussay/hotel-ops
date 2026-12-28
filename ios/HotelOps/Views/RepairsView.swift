// Pannes (修理), comme l'onglet du site (app/src/pages/hotel-repairs.js) :
//   - tout le staff signale (photo, chambre ou lieu, chambre hors service) ;
//   - la réception et le responsable suivent la réparation : 未対応 → 対応中 → 修理済, avec une note ;
//   - le responsable supprime une erreur de saisie.
import SwiftUI

struct RepairsView: View {
    let store: HotelStore
    @State private var showDone = false
    @State private var adding = false

    var body: some View {
        let open = store.repairs.filter { $0.status != "done" }
            // Chambres hors service d'abord, puis les plus anciennes.
            .sorted { ($0.outOfService ? 0 : 1, $0.reportedAt) < ($1.outOfService ? 0 : 1, $1.reportedAt) }
        let list = showDone ? store.repairs.filter { $0.status == "done" } : open
        List {
            Picker("", selection: $showDone) {
                Text("\(t("repairOpenList")) \(open.count)").tag(false)
                Text(t("repair_done")).tag(true)
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if list.isEmpty {
                Text(showDone ? t("repairEmptyDone") : t("repairEmpty")).foregroundStyle(.secondary)
            }
            ForEach(list) { r in
                NavigationLink { RepairDetailView(store: store, id: r.id) } label: { RepairRow(store: store, repair: r) }
            }
        }
        .navigationTitle(t("tabRepairs"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Label(t("repairAdd"), systemImage: "plus") }
            }
        }
        .refreshable { await store.loadRepairs() }
        .task { await store.loadRepairs() }
        .sheet(isPresented: $adding) { RepairForm(store: store) }
    }
}

struct RepairRow: View {
    let store: HotelStore
    let repair: Repair

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if repair.hasPhoto { RemotePhoto(path: store.photoPath(repair: repair), size: 56) }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(repair.roomNumber.map { t("roomN", $0) } ?? (repair.place.isEmpty ? "—" : repair.place)).font(.headline)
                    if repair.outOfService { Badge(text: t("oos"), color: RoomStatus.todo.color, filled: true) }
                }
                Text(repair.text).lineLimit(3)
                HStack(spacing: 6) {
                    Badge(text: t("repair_" + repair.status), color: repairColor(repair.status), filled: false)
                    if repair.status != "done" {
                        let days = daysSince(repair.reportedAt)
                        Text(t("repairDays", days)).foregroundStyle(days >= 3 ? RoomStatus.todo.color : .secondary).bold(days >= 3)
                    }
                    if repair.fromRequest { Text(t("repairGuest")).foregroundStyle(.secondary) }
                }
                .font(.caption)
            }
        }
        .padding(.vertical, 2)
    }
}

func repairColor(_ status: String) -> Color {
    switch status {
    case "open": RoomStatus.todo.color
    case "doing": RoomStatus.cleaning.color
    default: RoomStatus.done.color
    }
}

/// Une panne : photo en grand, historique, et pour la réception les étapes suivantes avec une note.
struct RepairDetailView: View {
    let store: HotelStore
    let id: String
    @State private var note = ""
    @State private var busy = false
    @State private var confirmDelete = false
    @Environment(\.dismiss) private var dismiss

    private var repair: Repair? { store.repairs.first { $0.id == id } }

    var body: some View {
        Group {
            if let r = repair { content(r) } else { ContentUnavailableView(t("err_not_found"), systemImage: "wrench.and.screwdriver") }
        }
        .navigationTitle(t("tabRepairs"))
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(t("repairDeleteConfirm"), isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(t("lostDelete"), role: .destructive) {
                guard let r = repair else { return }
                Task { await store.deleteRepair(r); dismiss() }
            }
        }
    }

    private func content(_ r: Repair) -> some View {
        List {
            Section {
                if r.hasPhoto {
                    RemotePhoto(path: store.photoPath(repair: r), size: 260).frame(maxWidth: .infinity)
                }
                Text(r.text).font(.title3)
                LabeledContent(t("lostRoom"), value: r.roomNumber.map { t("roomN", $0) } ?? (r.place.isEmpty ? "—" : r.place))
                LabeledContent(t("repairBy"), value: "\(r.reportedBy) · \(Fmt.dateTime(r.reportedAt))")
                HStack {
                    Badge(text: t("repair_" + r.status), color: repairColor(r.status), filled: true)
                    if r.outOfService { Badge(text: t("oos"), color: RoomStatus.todo.color, filled: false) }
                    if r.fromRequest { Text(t("repairGuest")).font(.caption).foregroundStyle(.secondary) }
                }
            }

            if store.can("front") {
                Section {
                    TextField(t("repairNote"), text: $note, axis: .vertical).lineLimit(1...4)
                    ForEach(Repair.statuses.filter { $0 != r.status }, id: \.self) { s in
                        Button { Task { await update(r, status: s) } } label: {
                            Label(t("repairTo_" + s), systemImage: s == "done" ? "checkmark.circle.fill" : s == "doing" ? "hammer.fill" : "arrow.uturn.backward")
                        }
                        .tint(repairColor(s))
                    }
                    if r.roomId != nil && r.status != "done" {
                        Button { Task { busy = true; _ = await store.updateRepair(r, outOfService: !r.outOfService); busy = false } } label: {
                            Label(r.outOfService ? t("repairOosOff") : t("repairOosOn"), systemImage: r.outOfService ? "bed.double.fill" : "nosign")
                        }
                    }
                }
                .disabled(busy)
            }

            Section(t("history")) {
                ForEach(Array(r.history.enumerated().reversed()), id: \.offset) { _, step in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(t("repair_" + step.status)).bold().foregroundStyle(repairColor(step.status))
                            Spacer()
                            Text(Fmt.dateTime(step.at)).font(.caption).foregroundStyle(.secondary)
                        }
                        if let n = step.note, !n.isEmpty { Text(n) }
                        Text(step.by).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }

            if store.can("manage") {
                Section {
                    Button(t("lostDelete"), role: .destructive) { confirmDelete = true }
                }
            }
        }
    }

    private func update(_ r: Repair, status: String) async {
        busy = true
        if await store.updateRepair(r, status: status, note: note.trimmingCharacters(in: .whitespacesAndNewlines)) { note = "" }
        busy = false
    }
}

/// Signaler une panne. Depuis une chambre (`roomId`) ou depuis une demande « 不具合 » d'un client (`request`).
struct RepairForm: View {
    let store: HotelStore
    var roomId: String = ""
    var request: GuestRequest?
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var room = ""
    @State private var place = ""
    @State private var image: UIImage?
    @State private var oos = false
    @State private var busy = false

    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                if request != nil {
                    Section { Label(t("repairFromRequest"), systemImage: "person.bubble").font(.subheadline) }
                }
                Section(t("repairText")) {
                    TextField(t("repairTextPlaceholder"), text: $text, axis: .vertical).lineLimit(2...6)
                }
                Section {
                    RoomOrPlaceFields(rooms: store.rooms, roomId: $room, place: $place, placePlaceholder: t("repairPlacePlaceholder"))
                    if !room.isEmpty {
                        Toggle(t("repairOos"), isOn: $oos)
                        if oos { Text(t("repairOosHelp")).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                Section { PhotoField(image: $image) }
            }
            .navigationTitle(t("repairAdd"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(t("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(t("repairSave")) { Task { await save() } }.disabled(trimmed.isEmpty || busy)
                }
            }
            .onAppear {
                room = request?.roomId ?? roomId
                if let request, text.isEmpty {
                    // Le texte japonais du client (traduit par l'API), comme sur le web.
                    text = request.lang == "ja" ? request.text : request.tr["ja"] ?? request.text
                }
            }
        }
    }

    private func save() async {
        busy = true
        let photo = image.flatMap { PhotoData.dataURL($0) }
        if await store.createRepair(text: trimmed, roomId: room.isEmpty ? nil : room, place: room.isEmpty ? place : "", photo: photo,
                                    outOfService: !room.isEmpty && oos, requestId: request?.id) {
            dismiss()
        }
        busy = false
    }
}
