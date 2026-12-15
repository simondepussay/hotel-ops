// Onglet 客室 : les chambres groupées par étage, ou sur la carte.
// Pensé pour le ménage sur le terrain : le bouton d'action est sur la ligne de la chambre.
//   - mode chronométré : « 開始 » (1er geste), puis la difficulté « かんたん / ふつう / たいへん » qui termine (2e geste) ;
//   - sans chrono : « 完了 » en un seul geste.
// Un glissement sur la ligne fait la même chose, et « 未清掃に戻す » corrige une erreur.
import SwiftUI

struct RoomsTab: View {
    let store: HotelStore
    @State private var path: [RoomRef] = []
    @AppStorage("roomsFilter") private var filter = "all"
    @AppStorage("roomsView") private var mode = "list"
    @State private var folded: Set<String> = []
    @State private var scanning = false

    private var hotel: Hotel? { store.hotel }
    private var timing: Bool { hotel?.timingMode ?? false }
    private var hasMap: Bool { !(hotel?.plan?.floors.isEmpty ?? true) }

    private var shown: [Room] {
        filter == "all" ? store.rooms : store.rooms.filter { $0.status.rawValue == filter }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    filters
                    if hasMap {
                        Picker(t("viewMap"), selection: $mode) {
                            Label(t("viewList"), systemImage: "list.bullet").tag("list")
                            Label(t("viewMap"), systemImage: "map").tag("map")
                        }
                        .pickerStyle(.segmented)
                    }
                }
                .listRowSeparator(.hidden)

                if store.rooms.isEmpty {
                    ContentUnavailableView(t("noRooms"), systemImage: "bed.double")
                } else if mode == "map" && hasMap {
                    RoomsMapView(store: store, shownIds: Set(shown.map(\.id))) { path.append(RoomRef(code: $0.code)) }
                } else if shown.isEmpty {
                    Text(t("noRoomsFilter")).foregroundStyle(.secondary)
                } else {
                    ForEach(floors(shown), id: \.0) { floor, rooms in
                        floorSection(floor, rooms)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(hotel?.name ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if Session.shared.isDirector {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            Session.shared.openHotelId = nil
                        } label: {
                            Label(t("hotels"), systemImage: "building.2")
                        }
                    }
                }
                if QRScannerView.isAvailable {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { scanning = true } label: { Label(t("scanQr"), systemImage: "qrcode.viewfinder") }
                    }
                }
            }
            .refreshable { await store.loadAll() }
            .navigationDestination(for: RoomRef.self) { RoomDetailView(store: store, code: $0.code) }
            .sheet(isPresented: $scanning) {
                QRScannerSheet { code in
                    scanning = false
                    path = [RoomRef(code: code)]
                }
            }
        }
    }

    // MARK: - Filtres

    private var filters: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(["all", "todo", "cleaning", "done"], id: \.self) { f in
                    let count = f == "all" ? store.rooms.count : store.rooms.filter { $0.status.rawValue == f }.count
                    let color = RoomStatus(rawValue: f)?.color ?? .accentColor
                    Button {
                        filter = f
                    } label: {
                        Text("\(t(f)) \(count)")
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .foregroundStyle(filter == f ? .white : color)
                            .background(filter == f ? color : color.opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(filter == f ? .isSelected : [])
                }
            }
        }
    }

    // MARK: - Étages

    /// Étages dans l'ordre numérique (B1, 1, 2, 10…), chambres déjà triées par numéro par l'API.
    private func floors(_ rooms: [Room]) -> [(String, [Room])] {
        let groups = Dictionary(grouping: rooms) { $0.floor ?? "" }
        return groups.sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }
    }

    @ViewBuilder
    private func floorSection(_ floor: String, _ rooms: [Room]) -> some View {
        let open = !folded.contains(floor)
        let done = rooms.filter { $0.status == .done }.count
        Section {
            if open {
                ForEach(rooms) { room in
                    RoomRow(room: room, timing: timing, canClean: store.can("clean"), showUnread: store.can("front"),
                            open: { path.append(RoomRef(code: room.code)) },
                            act: { status, difficulty in Task { await store.setStatus(room, status, difficulty: difficulty) } })
                }
            }
        } header: {
            Button {
                withAnimation {
                    if open { folded.insert(floor) } else { folded.remove(floor) }
                }
            } label: {
                HStack {
                    Image(systemName: open ? "chevron.down" : "chevron.right").font(.caption.bold())
                    Text(floor.isEmpty ? t("noFloor") : t("floorLabel", floor)).font(.headline)
                    Spacer()
                    Text("\(done)/\(rooms.count)").monospacedDigit()
                }
                .foregroundStyle(.primary)
            }
            .buttonStyle(.plain)
        }
    }
}

/// Une chambre dans la liste : numéro et état à gauche (toucher ouvre la chambre), action à droite.
struct RoomRow: View {
    let room: Room
    let timing: Bool
    let canClean: Bool
    let showUnread: Bool
    let open: () -> Void
    let act: (RoomStatus, Difficulty?) -> Void

    private var finishing: Bool { canClean && timing && room.status == .cleaning }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Button(action: open) {
                    HStack(spacing: 10) {
                        RoundedRectangle(cornerRadius: 3).fill(room.status.color).frame(width: 6)
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(room.number).font(.title2.bold().monospacedDigit())
                                if room.occupied {
                                    Image(systemName: "person.fill").foregroundStyle(.secondary).accessibilityLabel(t("occupied"))
                                }
                                if showUnread && room.chatUnread > 0 {
                                    HStack(spacing: 3) {
                                        Image(systemName: "bubble.left.fill")
                                        Text("\(room.chatUnread)")
                                    }
                                    .font(.caption.bold())
                                    .padding(.horizontal, 6).padding(.vertical, 2)
                                    .background(Color.accentColor, in: Capsule())
                                    .foregroundStyle(.white)
                                }
                            }
                            subtitle
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if canClean && !finishing { action }
            }
            // En cours de ménage (mode chronométré) : la difficulté termine la chambre, en un seul geste.
            if finishing {
                HStack(spacing: 8) {
                    ForEach(Difficulty.allCases) { d in
                        Button { act(.done, d) } label: {
                            HStack(spacing: 4) {
                                Image(systemName: d.symbol)
                                Text(t(d.rawValue)).lineLimit(1).minimumScaleFactor(0.7)
                            }
                            .font(.subheadline.bold())
                            .frame(maxWidth: .infinity, minHeight: 40)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(d.color)
                        .accessibilityLabel("\(t("finishCleaning")) \(room.number) · \(t(d.rawValue))")
                    }
                }
            }
        }
        .padding(.vertical, 2)
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            if canClean {
                if timing && room.status != .cleaning {
                    Button { act(.cleaning, nil) } label: { Label(t("start"), systemImage: "play.fill") }.tint(.accentColor)
                } else if !timing && room.status != .done {
                    Button { act(.done, nil) } label: { Label(t("finish"), systemImage: "checkmark") }.tint(RoomStatus.done.color)
                }
            }
        }
        .swipeActions(edge: .trailing) {
            if canClean && room.status != .todo {
                Button { act(.todo, nil) } label: { Label(t("markTodo"), systemImage: "arrow.uturn.backward") }.tint(.gray)
            }
        }
    }

    @ViewBuilder private var subtitle: some View {
        if room.status == .cleaning, let start = Fmt.date(room.cleaningStartedAt) {
            TimelineView(.periodic(from: .now, by: 1)) { ctx in
                Label(Fmt.duration(max(0, Int(ctx.date.timeIntervalSince(start)))), systemImage: "stopwatch")
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(RoomStatus.cleaning.color)
            }
        } else {
            HStack(spacing: 4) {
                Text(room.status.label).foregroundStyle(room.status.color).bold()
                Text("· \(Fmt.ago(room.lastCleanedAt))").foregroundStyle(.secondary)
            }
            .font(.subheadline)
            .lineLimit(1)
        }
    }

    @ViewBuilder private var action: some View {
        if timing {
            switch room.status {
            case .todo:
                Button { act(.cleaning, nil) } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "play.fill")
                        Text(t("start"))
                    }
                    .font(.headline).frame(minWidth: 84, minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .accessibilityLabel("\(t("startCleaning")) \(room.number)")
            case .cleaning:
                EmptyView()
            case .done:
                Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(RoomStatus.done.color)
                    .accessibilityHidden(true)
            }
        } else if room.status != .done {
            Button { act(.done, nil) } label: {
                HStack(spacing: 6) {
                    Image(systemName: "checkmark")
                    Text(t("finish"))
                }
                .font(.headline).frame(minWidth: 84, minHeight: 36)
            }
            .buttonStyle(.borderedProminent)
            .tint(RoomStatus.done.color)
            .accessibilityLabel("\(t("markDone")) \(room.number)")
        } else {
            Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(RoomStatus.done.color)
                .accessibilityHidden(true)
        }
    }
}
