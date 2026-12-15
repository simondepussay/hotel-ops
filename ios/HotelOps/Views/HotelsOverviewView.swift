// Vue d'ensemble du director : tous ses hôtels sur un écran, avec l'avancement du ménage,
// les chambres occupées, les demandes à traiter et les messages non lus.
import SwiftUI

struct HotelsOverviewView: View {
    @State private var session = Session.shared
    @State private var hotels: [Hotel] = []
    @State private var details: [String: HotelDetail] = [:]
    @State private var openRequests: [String: Int] = [:]
    @State private var loaded = false
    @State private var error: String?
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            List {
                if hotels.count > 1 {
                    Section(t("allHotels")) {
                        summary(rooms: details.values.flatMap(\.rooms), requests: openRequests.values.reduce(0, +))
                    }
                }
                Section(hotels.count > 1 ? t("myHotels") : "") {
                    ForEach(hotels) { hotel in
                        Button {
                            session.openHotelId = hotel.id
                        } label: {
                            hotelCard(hotel)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .overlay {
                if !loaded {
                    ProgressView()
                } else if let error {
                    ContentUnavailableView {
                        Label(t("error"), systemImage: "wifi.exclamationmark")
                    } description: {
                        Text(error)
                    } actions: {
                        Button(t("retry")) { Task { await load() } }
                    }
                } else if hotels.isEmpty {
                    ContentUnavailableView(t("noHotels"), systemImage: "building.2")
                }
            }
            .navigationTitle(t("myHotels"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "person.crop.circle") }
                }
            }
            .sheet(isPresented: $showSettings) {
                NavigationStack { AccountView(store: nil) }
            }
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do {
            let res: HotelsResponse = try await API.shared.get("hotels")
            hotels = res.hotels
            error = nil
            // Le détail de chaque hôtel, en parallèle.
            await withTaskGroup(of: (String, HotelDetail?, Int?).self) { group in
                for h in res.hotels {
                    group.addTask {
                        let path = "hotels/\(pathPart(h.id))"
                        let d: HotelDetail? = try? await API.shared.get(path)
                        let r: RequestsResponse? = try? await API.shared.get("\(path)/requests")
                        return (h.id, d, r?.requests.filter { $0.status == "open" }.count)
                    }
                }
                for await (id, d, r) in group {
                    if let d { details[id] = d }
                    if let r { openRequests[id] = r }
                }
            }
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }

    private func hotelCard(_ hotel: Hotel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(hotel.name).font(.headline)
                Spacer()
                if hotel.timingMode {
                    Image(systemName: "stopwatch").foregroundStyle(.secondary)
                        .accessibilityLabel(t("timingOn"))
                }
                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
            }
            if let d = details[hotel.id] {
                summary(rooms: d.rooms, requests: openRequests[hotel.id] ?? 0)
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
    }

    private func summary(rooms: [Room], requests: Int) -> some View {
        let done = rooms.filter { $0.status == .done }.count
        let cleaning = rooms.filter { $0.status == .cleaning }.count
        let occupied = rooms.filter(\.occupied).count
        let unread = rooms.reduce(0) { $0 + $1.chatUnread }
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(done)").font(.title.bold().monospacedDigit())
                Text("/ \(rooms.count) \(t("cleanedRooms"))").foregroundStyle(.secondary)
                Spacer()
                Text(done == rooms.count ? t("allDone") : t("roomsLeft", rooms.count - done))
                    .font(.subheadline)
                    .foregroundStyle(done == rooms.count ? RoomStatus.done.color : RoomStatus.todo.color)
            }
            ProgressBar(rooms: rooms)
            FlowChips(items: [
                cleaning > 0 ? (t("cleaningN", cleaning), "sparkles", RoomStatus.cleaning.color) : nil,
                (t("occupiedN", occupied), "person.fill", Color.secondary),
                requests > 0 ? (t("openRequestsN", requests), "tray.full", Color.orange) : nil,
                unread > 0 ? (t("unreadN", unread), "bubble.left.fill", Color.accentColor) : nil,
            ].compactMap { $0 })
        }
    }
}

/// Barre à trois couleurs : faites, en cours, à faire.
struct ProgressBar: View {
    let rooms: [Room]

    var body: some View {
        let total = max(rooms.count, 1)
        GeometryReader { geo in
            HStack(spacing: 2) {
                ForEach(RoomStatus.allCases.reversed(), id: \.self) { s in
                    let n = rooms.filter { $0.status == s }.count
                    if n > 0 {
                        Rectangle().fill(s.color).frame(width: max(4, geo.size.width * CGFloat(n) / CGFloat(total) - 2))
                    }
                }
            }
        }
        .frame(height: 10)
        .clipShape(Capsule())
        .accessibilityHidden(true)
    }
}

struct FlowChips: View {
    let items: [(String, String, Color)]

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(items, id: \.0) { item in
                HStack(spacing: 4) {
                    Image(systemName: item.1)
                    Text(item.0)
                }
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                    .fixedSize()
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .foregroundStyle(item.2)
                    .background(item.2.opacity(0.12), in: Capsule())
            }
        }
    }
}

/// Pose les éléments en ligne et passe à la ligne suivante quand il n'y a plus de place.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(subviews, width: proposal.width ?? .infinity)
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(subviews, width: bounds.width) {
            var x = bounds.minX
            for i in row.indices {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var indices: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [Row] {
        var rows: [Row] = [Row()]
        for i in subviews.indices {
            let size = subviews[i].sizeThatFits(.unspecified)
            let extra = rows[rows.count - 1].indices.isEmpty ? size.width : size.width + spacing
            if rows[rows.count - 1].width + extra > width && !rows[rows.count - 1].indices.isEmpty {
                rows.append(Row())
            }
            let first = rows[rows.count - 1].indices.isEmpty
            rows[rows.count - 1].indices.append(i)
            rows[rows.count - 1].width += first ? size.width : size.width + spacing
            rows[rows.count - 1].height = max(rows[rows.count - 1].height, size.height)
        }
        return rows
    }
}
