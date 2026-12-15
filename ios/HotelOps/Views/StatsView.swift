// Statistiques du ménage (director et マネージャー) : chambres faites par jour, temps moyen par employé et par chambre.
import SwiftUI
import Charts

struct StatsView: View {
    let store: HotelStore
    @State private var days = 30
    @State private var stats: Stats?
    @State private var error: String?

    var body: some View {
        List {
            Picker("", selection: $days) {
                ForEach([7, 30, 90], id: \.self) { Text(t("daysN", $0)).tag($0) }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if let s = stats {
                Section {
                    HStack {
                        tile(t("roomsDone"), "\(s.total)", "checkmark.circle.fill")
                        tile(t("avgTime"), Fmt.duration(s.avgSec), "stopwatch")
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
                if s.total == 0 {
                    Text(t("noStats")).foregroundStyle(.secondary)
                } else {
                    Section(t("perDay")) {
                        Chart(s.byDay) { d in
                            BarMark(x: .value("date", Fmt.date(d.date + "T00:00:00Z") ?? .now, unit: .day),
                                    y: .value(t("roomsDone"), d.count))
                                .foregroundStyle(Color.accentColor)
                        }
                        .frame(height: 180)
                        .padding(.vertical, 8)
                    }
                    Section {
                        ForEach(s.byStaff) { p in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(p.name).font(.headline)
                                    Spacer()
                                    Text("\(p.count)").font(.headline.monospacedDigit())
                                }
                                HStack(spacing: 10) {
                                    Label(Fmt.duration(p.avgSec), systemImage: "stopwatch")
                                    Label("\(p.easy)", systemImage: Difficulty.easy.symbol)
                                    Label("\(p.normal)", systemImage: Difficulty.normal.symbol)
                                    Label("\(p.hard)", systemImage: Difficulty.hard.symbol).foregroundStyle(p.hard > 0 ? Difficulty.hard.color : .secondary)
                                }
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(.secondary)
                            }
                        }
                    } header: {
                        Text(t("perStaff"))
                    } footer: {
                        Text(t("timedHint"))
                    }
                    Section(t("perRoom")) {
                        ForEach(s.byRoom.prefix(20)) { r in
                            HStack {
                                Text(t("roomN", r.number))
                                Spacer()
                                if r.hard > 0 { Label("\(r.hard)", systemImage: Difficulty.hard.symbol).foregroundStyle(Difficulty.hard.color) }
                                Text(Fmt.duration(r.avgSec)).monospacedDigit().frame(minWidth: 60, alignment: .trailing)
                            }
                        }
                    }
                }
            } else if let error {
                Text(error).foregroundStyle(.red)
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .navigationTitle(t("tabStats"))
        .task(id: days) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            stats = try await API.shared.get("hotels/\(pathPart(store.hotelId))/stats?days=\(days)")
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func tile(_ title: String, _ value: String, _ symbol: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: symbol).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.title.bold().monospacedDigit())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
    }
}
