// Les chambres sur la carte de l'hôtel (dessinée par le director sur le web), colorées selon le ménage.
// Même lecture que app/src/map.js : un quadrillage par étage, chaque case est vide, couloir, chambre ou lieu.
import SwiftUI

struct RoomsMapView: View {
    let store: HotelStore
    let shownIds: Set<String>
    let open: (Room) -> Void

    private let size: CGFloat = 52

    var body: some View {
        let byId = Dictionary(uniqueKeysWithValues: store.rooms.map { ($0.id, $0) })
        let floors = store.hotel?.plan?.floors ?? []
        let placed = Set(floors.flatMap(\.cells).compactMap(\.r))
        ForEach(floors) { floor in
            Section(t("floorLabel", floor.name)) {
                ScrollView(.horizontal, showsIndicators: false) {
                    grid(floor, byId)
                        .padding(.vertical, 4)
                }
                .listRowInsets(EdgeInsets(top: 4, leading: 8, bottom: 4, trailing: 8))
            }
        }
        let missing = store.rooms.filter { !placed.contains($0.id) }
        if !missing.isEmpty {
            Text("\(t("mapNotPlaced")) \(missing.map(\.number).joined(separator: ", "))")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private func grid(_ floor: MapFloor, _ byId: [String: Room]) -> some View {
        let at = Dictionary(floor.cells.map { ("\($0.x),\($0.y)", $0) }, uniquingKeysWith: { a, _ in a })
        return VStack(spacing: 2) {
            ForEach(0..<floor.rows, id: \.self) { y in
                HStack(spacing: 2) {
                    ForEach(0..<floor.cols, id: \.self) { x in
                        cell(at["\(x),\(y)"], byId)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func cell(_ c: MapCell?, _ byId: [String: Room]) -> some View {
        if let c, c.t == "room", let id = c.r, let room = byId[id] {
            Button { open(room) } label: {
                VStack(spacing: 1) {
                    Text(room.number).font(.caption.bold().monospacedDigit()).lineLimit(1).minimumScaleFactor(0.6)
                    HStack(spacing: 2) {
                        if room.occupied { Image(systemName: "person.fill") }
                        if store.can("front") && room.chatUnread > 0 { Image(systemName: "bubble.left.fill") }
                    }
                    .font(.system(size: 9))
                }
                .foregroundStyle(.white)
                .frame(width: size, height: size)
                .background(room.status.color, in: RoundedRectangle(cornerRadius: 6))
                .opacity(shownIds.contains(room.id) ? 1 : 0.25)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(t("roomN", room.number)) · \(room.status.label)\(room.occupied ? " · " + t("occupied") : "")")
        } else if let c, c.t == "hall" {
            Rectangle().fill(Color.secondary.opacity(0.15)).frame(width: size, height: size)
        } else if let c, c.t != "room" {
            let label = c.tr?[Prefs.shared.lang.rawValue] ?? c.label
            VStack(spacing: 1) {
                Image(systemName: Symbols.place(c.t)).font(.body)
                if let label { Text(label).font(.system(size: 8)).lineLimit(2).minimumScaleFactor(0.6) }
            }
            .foregroundStyle(Color.accentColor)
            .frame(width: size, height: size)
            .background(Color.accentColor.opacity(0.1), in: RoundedRectangle(cornerRadius: 6))
        } else {
            Color.clear.frame(width: size, height: size)
        }
    }
}
