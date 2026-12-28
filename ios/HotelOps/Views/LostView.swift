// Objets trouvés (忘れ物), comme l'onglet du site (app/src/pages/hotel-lost.js) :
//   - tout le staff enregistre un objet (photo, chambre ou lieu) : c'est surtout le ménage qui les trouve ;
//   - la réception note ce qu'il est devenu : 返却済, 警察へ届出 ou 処分, avec une note ;
//   - le responsable supprime une erreur de saisie (la photo avec).
import SwiftUI

struct LostView: View {
    let store: HotelStore
    @State private var showClosed = false
    @State private var adding = false

    var body: some View {
        let stored = store.lost.filter { $0.status == "stored" }
        let list = showClosed ? store.lost.filter { $0.status != "stored" } : stored
        List {
            Picker("", selection: $showClosed) {
                Text("\(t("lostStored")) \(stored.count)").tag(false)
                Text(t("lostClosed")).tag(true)
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if list.isEmpty {
                Text(showClosed ? t("lostEmptyClosed") : t("lostEmpty")).foregroundStyle(.secondary)
            }
            ForEach(list) { item in
                NavigationLink { LostDetailView(store: store, id: item.id) } label: { LostRow(store: store, item: item) }
            }
        }
        .navigationTitle(t("tabLost"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Label(t("lostAdd"), systemImage: "plus") }
            }
        }
        .refreshable { await store.loadLost() }
        .task { await store.loadLost() }
        .sheet(isPresented: $adding) { LostForm(store: store) }
    }
}

struct LostRow: View {
    let store: HotelStore
    let item: LostItem

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if item.hasPhoto { RemotePhoto(path: store.photoPath(lost: item), size: 56) }
            VStack(alignment: .leading, spacing: 4) {
                Text(item.text).font(.headline).lineLimit(2)
                Text(item.roomNumber.map { t("roomN", $0) } ?? (item.place.isEmpty ? "—" : item.place)).foregroundStyle(.secondary)
                HStack(spacing: 6) {
                    if item.status == "stored" {
                        let days = daysSince(item.foundAt)
                        // Mis en évidence à partir de 7 jours, comme sur le web.
                        Text(t("lostDays", days)).foregroundStyle(days >= 7 ? RoomStatus.todo.color : .secondary).bold(days >= 7)
                    } else {
                        Badge(text: t("lost_" + item.status), color: RoomStatus.done.color, filled: false)
                    }
                    Text(Fmt.dateTime(item.foundAt)).foregroundStyle(.secondary)
                }
                .font(.caption)
            }
        }
        .padding(.vertical, 2)
    }
}

struct LostDetailView: View {
    let store: HotelStore
    let id: String
    @State private var note = ""
    @State private var busy = false
    @State private var confirmDelete = false
    @Environment(\.dismiss) private var dismiss

    private var item: LostItem? { store.lost.first { $0.id == id } }

    var body: some View {
        Group {
            if let item { content(item) } else { ContentUnavailableView(t("err_not_found"), systemImage: "bag") }
        }
        .navigationTitle(t("tabLost"))
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(t("lostDeleteConfirm"), isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(t("lostDelete"), role: .destructive) {
                guard let item else { return }
                Task { await store.deleteLost(item); dismiss() }
            }
        }
    }

    private func content(_ item: LostItem) -> some View {
        List {
            Section {
                if item.hasPhoto { RemotePhoto(path: store.photoPath(lost: item), size: 260).frame(maxWidth: .infinity) }
                Text(item.text).font(.title3)
                LabeledContent(t("lostRoom"), value: item.roomNumber.map { t("roomN", $0) } ?? (item.place.isEmpty ? "—" : item.place))
                LabeledContent(t("lostFoundBy"), value: "\(item.foundBy) · \(Fmt.dateTime(item.foundAt))")
                if item.status == "stored" {
                    Text(t("lostDays", daysSince(item.foundAt))).foregroundStyle(.secondary)
                }
            }

            if item.status != "stored" {
                Section {
                    Badge(text: t("lost_" + item.status), color: RoomStatus.done.color, filled: true)
                    if !item.note.isEmpty { Text(item.note) }
                    Text("\(item.closedBy) · \(Fmt.dateTime(item.closedAt))").font(.caption).foregroundStyle(.secondary)
                    if store.can("front") {
                        Button { Task { await set(item, "stored") } } label: { Label(t("lostReopen"), systemImage: "arrow.uturn.backward") }
                    }
                }
            } else if store.can("front") {
                Section {
                    TextField(t("lostNote"), text: $note, axis: .vertical).lineLimit(1...4)
                    ForEach(LostItem.closedStatuses, id: \.self) { s in
                        Button { Task { await set(item, s) } } label: {
                            Label(t("lost_" + s), systemImage: s == "returned" ? "hand.raised.fill" : s == "police" ? "building.columns.fill" : "trash")
                        }
                    }
                }
            }

            if store.can("manage") {
                Section { Button(t("lostDelete"), role: .destructive) { confirmDelete = true } }
            }
        }
        .disabled(busy)
    }

    private func set(_ item: LostItem, _ status: String) async {
        busy = true
        if await store.updateLost(item, status: status, note: note.trimmingCharacters(in: .whitespacesAndNewlines)) { note = "" }
        busy = false
    }
}

struct LostForm: View {
    let store: HotelStore
    var roomId: String = ""
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var room = ""
    @State private var place = ""
    @State private var image: UIImage?
    @State private var busy = false

    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                Section { PhotoField(image: $image) }
                Section(t("lostText")) {
                    TextField(t("lostTextPlaceholder"), text: $text, axis: .vertical).lineLimit(1...4)
                }
                Section {
                    RoomOrPlaceFields(rooms: store.rooms, roomId: $room, place: $place, placePlaceholder: t("lostPlacePlaceholder"))
                }
            }
            .navigationTitle(t("lostAdd"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(t("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(t("lostSave")) { Task { await save() } }.disabled(trimmed.isEmpty || busy)
                }
            }
            .onAppear { room = roomId }
        }
    }

    private func save() async {
        busy = true
        let photo = image.flatMap { PhotoData.dataURL($0) }
        if await store.createLost(text: trimmed, roomId: room.isEmpty ? nil : room, place: room.isEmpty ? place : "", photo: photo) {
            dismiss()
        }
        busy = false
    }
}
