// Statistiques (director et マネージャー), comme l'onglet 統計 du site : ménage (chambres faites, temps moyen),
// demandes (temps de réponse, heures, types, ventes « sur la note ») et enquête de fin de séjour.
import SwiftUI
import Charts

struct StatsView: View {
    let store: HotelStore
    @State private var days = 30
    @AppStorage("statsKind") private var kind = "cleaning"
    @State private var stats: Stats?
    @State private var requestStats: RequestStats?
    @State private var surveyStats: SurveyStats?
    @State private var deletingAnswer: SurveyStats.Answer?
    @State private var error: String?

    var body: some View {
        List {
            Picker("", selection: $kind) {
                Text(t("statsCleaning")).tag("cleaning")
                Text(t("statsRequests")).tag("requests")
                Text(t("statsSurvey")).tag("survey")
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
            Picker("", selection: $days) {
                ForEach([7, 30, 90], id: \.self) { Text(t("daysN", $0)).tag($0) }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if kind == "requests" {
                if let s = requestStats { RequestStatsSections(stats: s) } else { loadingOrError }
            } else if kind == "survey" {
                if let s = surveyStats {
                    SurveyStatsSections(stats: s) { deletingAnswer = $0 }
                } else { loadingOrError }
            } else if let s = stats {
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
            } else {
                loadingOrError
            }
        }
        .navigationTitle(t("tabStats"))
        .confirmationDialog(t("svDeleteConfirm"), isPresented: .init(get: { deletingAnswer != nil }, set: { if !$0 { deletingAnswer = nil } }), titleVisibility: .visible, presenting: deletingAnswer) { a in
            Button(t("delete"), role: .destructive) {
                Task {
                    do {
                        try await API.shared.delete("hotels/\(pathPart(store.hotelId))/surveys/\(pathPart(a.id))")
                    } catch {
                        self.error = error.localizedDescription
                    }
                    await load()
                }
            }
        }
        .task(id: "\(kind)-\(days)") { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            let base = "hotels/\(pathPart(store.hotelId))"
            switch kind {
            case "requests": requestStats = try await API.shared.get("\(base)/requests-stats?days=\(days)")
            case "survey": surveyStats = try await API.shared.get("\(base)/surveys?days=\(days)")
            default: stats = try await API.shared.get("\(base)/stats?days=\(days)")
            }
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    @ViewBuilder
    private var loadingOrError: some View {
        if let error {
            Text(error).foregroundStyle(.red)
        } else {
            ProgressView().frame(maxWidth: .infinity)
        }
    }

    private func tile(_ title: String, _ value: String, _ symbol: String) -> some View {
        StatTile(title: title, value: value, symbol: symbol)
    }
}

struct StatTile: View {
    let title: String
    let value: String
    let symbol: String
    var detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: symbol).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.title.bold().monospacedDigit()).lineLimit(1).minimumScaleFactor(0.6)
            if let detail { Text(detail).font(.caption).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
    }
}
