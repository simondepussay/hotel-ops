// Sections de l'onglet 統計 pour les demandes et l'enquête (les chiffres viennent de l'API, comme sur le site).
import SwiftUI
import Charts

/// Tableau de bord des demandes : volume, temps de réponse, jours, heures, types, langues, chambres, ventes.
struct RequestStatsSections: View {
    let stats: RequestStats

    var body: some View {
        let s = stats
        Section {
            HStack {
                StatTile(title: t("rqTotal"), value: "\(s.total)", symbol: "tray.full", detail: "\(t("rqOpen")) \(s.openNow)")
                StatTile(title: t("rqAvg"), value: Fmt.duration(s.avgSec), symbol: "stopwatch",
                         detail: s.medianSec.map { t("rqMedian", Fmt.duration($0)) })
            }
            .fixedSize(horizontal: false, vertical: true)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
            if let w = s.within15 {
                HStack {
                    StatTile(title: t("rqWithin15"), value: "\(w) %", symbol: "bolt")
                    if let o = s.orders, o.count > 0 {
                        StatTile(title: t("ordersStats"), value: Fmt.yen(o.total), symbol: "bag", detail: t("ordersCount", o.count))
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
        }
        if s.total == 0 {
            Text(t("rqNone")).foregroundStyle(.secondary)
        } else {
            Section(t("rqPerDay")) {
                Chart(s.byDay) { d in
                    BarMark(x: .value("date", Fmt.date(d.date + "T00:00:00Z") ?? .now, unit: .day), y: .value(t("rqTotal"), d.count))
                        .foregroundStyle(Color.accentColor)
                }
                .frame(height: 160)
                .padding(.vertical, 8)
            }
            Section(t("rqByHour")) {
                // Quand il faut du monde à la réception.
                Chart(s.byHour) { h in
                    BarMark(x: .value("h", h.hour), y: .value(t("rqTotal"), h.count))
                        .foregroundStyle(Color.accentColor.opacity(0.8))
                }
                .chartXScale(domain: 0...23)
                .chartXAxis { AxisMarks(values: [0, 6, 12, 18, 23]) { v in AxisValueLabel { Text("\(v.as(Int.self) ?? 0)時") } } }
                .frame(height: 140)
                .padding(.vertical, 8)
            }
            Section(t("rqByKind")) {
                ForEach(s.byKind) { k in
                    HStack {
                        Label(t("kind_" + k.kind), systemImage: Symbols.requestKind(k.kind))
                        Spacer()
                        if k.avgSec != nil { Text(Fmt.duration(k.avgSec)).font(.caption.monospacedDigit()).foregroundStyle(.secondary) }
                        Text("\(k.count)").font(.headline.monospacedDigit()).frame(minWidth: 36, alignment: .trailing)
                    }
                }
            }
            if let o = s.orders, !o.top.isEmpty {
                Section(t("ordersStats")) {
                    ForEach(o.top) { p in
                        HStack { Text(p.name); Spacer(); Text("×\(p.qty)").monospacedDigit() }
                    }
                }
            }
            Section(t("rqByLang")) {
                ForEach(s.byLang) { l in
                    HStack { Text(languageName(l.lang == "?" ? nil : l.lang)); Spacer(); Text("\(l.count)").monospacedDigit() }
                }
            }
            Section(t("rqByRoom")) {
                ForEach(s.byRoom) { r in
                    HStack { Text(t("roomN", r.number)); Spacer(); Text("\(r.count)").monospacedDigit() }
                }
            }
        }
    }
}

/// Résultats de l'enquête : moyennes, étoiles, commentaires traduits (original dessous), suppression.
struct SurveyStatsSections: View {
    let stats: SurveyStats
    /// Demande la suppression (la confirmation est sur l'écran : une boîte attachée à une section ne s'ouvre pas).
    let askDelete: (SurveyStats.Answer) -> Void
    @State private var all = false

    private var lang: String { Prefs.shared.lang.rawValue }

    var body: some View {
        let s = stats
        if !s.enabled {
            Section { Label(t("svOff"), systemImage: "info.circle").foregroundStyle(.secondary) }
        }
        Section {
            HStack {
                StatTile(title: t("svTotal"), value: "\(s.total)", symbol: "person.2")
                StatTile(title: t("svOverall"), value: score(s.averages.overall), symbol: "star.fill")
            }
            .fixedSize(horizontal: false, vertical: true)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
            HStack {
                StatTile(title: t("svClean"), value: score(s.averages.clean), symbol: "sparkles")
                StatTile(title: t("svStaff"), value: score(s.averages.staff), symbol: "person.crop.circle.badge.checkmark")
            }
            .fixedSize(horizontal: false, vertical: true)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }
        if s.total == 0 {
            Text(t("svNone")).foregroundStyle(.secondary)
        } else {
            Section(t("svStars")) {
                let most = max(1, s.stars.map(\.count).max() ?? 1)
                ForEach(s.stars) { st in
                    HStack(spacing: 8) {
                        Text(String(repeating: "★", count: st.n)).font(.caption).foregroundStyle(.orange).frame(width: 70, alignment: .leading)
                        GeometryReader { g in
                            Capsule().fill(st.n <= 2 ? RoomStatus.todo.color : Color.accentColor)
                                .frame(width: st.count == 0 ? 0 : max(4, g.size.width * CGFloat(st.count) / CGFloat(most)))
                        }
                        .frame(height: 10)
                        Text("\(st.count)").font(.caption.monospacedDigit()).frame(minWidth: 30, alignment: .trailing)
                    }
                }
            }
            let shown = all ? s.answers : s.answers.filter { !$0.comment.isEmpty }
            Section {
                if shown.isEmpty { Text(t("svNoComment")).foregroundStyle(.secondary) }
                ForEach(shown) { a in answer(a) }
                Button(all ? t("svShowComments") : t("svShowAll")) { all.toggle() }
            } header: {
                Text(t("svComments"))
            }
            Section(t("rqByLang")) {
                ForEach(s.byLang) { l in
                    HStack { Text(languageName(l.lang == "?" ? nil : l.lang)); Spacer(); Text("\(l.count)").monospacedDigit() }
                }
            }
        }
    }

    private func score(_ v: Double?) -> String { v.map { String(format: "%.1f", $0) } ?? "—" }

    private func answer(_ a: SurveyStats.Answer) -> some View {
        let translated = a.lang != lang ? a.tr[lang] : nil
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text(String(repeating: "★", count: a.overall ?? 0) + String(repeating: "☆", count: 5 - (a.overall ?? 0)))
                    .foregroundStyle((a.overall ?? 5) <= 2 ? RoomStatus.todo.color : .orange)
                if let n = a.roomNumber { Text(t("roomN", n)).font(.caption.bold()) }
                Spacer()
                Text(Fmt.ago(a.at)).font(.caption).foregroundStyle(.secondary)
            }
            HStack(spacing: 12) {
                Text("\(t("svClean")) \(a.clean.map(String.init) ?? "—")")
                Text("\(t("svStaff")) \(a.staff.map(String.init) ?? "—")")
                Text(languageName(a.lang))
            }
            .font(.caption).foregroundStyle(.secondary)
            if !a.comment.isEmpty {
                Text(translated ?? a.comment)
                if translated != nil { Text(a.comment).font(.caption).foregroundStyle(.secondary) }
            }
        }
        .padding(.vertical, 2)
        .swipeActions {
            Button(t("delete"), role: .destructive) { askDelete(a) }
        }
    }
}
