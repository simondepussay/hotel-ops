// Affluence des lieux partagés (大浴場, サウナ…) en haut de l'onglet 客室 : un appui en passant devant suffit.
// Les clients le voient sur leur page (api/src/lib/crowd.js). Les lieux se choisissent sur le web (設定).
import SwiftUI

struct CrowdPanel: View {
    let store: HotelStore
    let places: [CrowdPlace]
    @AppStorage("crowdOpen") private var open = true

    var body: some View {
        DisclosureGroup(isExpanded: $open) {
            ForEach(places) { p in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(t("crowd_" + p.kind)).font(.subheadline.bold())
                        Spacer()
                        Text(p.status.isEmpty ? t("crowdNone") : "\(Fmt.ago(p.at)) · \(p.by)")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    HStack(spacing: 6) {
                        ForEach(CrowdPlace.statuses, id: \.self) { s in
                            Button { Task { await store.setCrowd(p.kind, s) } } label: {
                                Text(t("crowdS_" + s))
                                    .font(.caption.bold())
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.7)
                                    .frame(maxWidth: .infinity, minHeight: 30)
                            }
                            .buttonStyle(.bordered)
                            .tint(p.status == s ? CrowdPanel.color(s) : .secondary)
                            .accessibilityAddTraits(p.status == s ? .isSelected : [])
                        }
                    }
                }
                .padding(.vertical, 2)
            }
            Text(t("crowdHelp")).font(.caption).foregroundStyle(.secondary)
        } label: {
            HStack(spacing: 8) {
                Label(t("crowdTitle"), systemImage: "person.3.sequence").font(.subheadline.bold())
                if !open {
                    // Replié : une ligne de résumé (« 大浴場 空き · サウナ 混雑 »).
                    Text(places.map { "\(t("crowd_" + $0.kind)) \($0.status.isEmpty ? "—" : t("crowdS_" + $0.status))" }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
    }

    static func color(_ status: String) -> Color {
        switch status {
        case "free": RoomStatus.done.color
        case "some": .orange
        case "busy": RoomStatus.todo.color
        default: .gray
        }
    }
}
