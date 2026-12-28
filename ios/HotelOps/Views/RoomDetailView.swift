// Une chambre : état du ménage avec de gros boutons, séjour (code, arrivée, départ), chat, commentaires, historique.
// Même contenu que la vue staff du site (app/src/pages/room.js), avec les mêmes droits :
// sans le droit « front » (清掃), pas de code séjour ni de chat.
import SwiftUI

struct RoomDetailView: View {
    let store: HotelStore
    let code: String

    @State private var room: Room?
    @State private var hotel: Hotel?
    @State private var me: Me?
    @State private var events: [HistoryEvent] = []
    @State private var error: String?
    @State private var busy = false
    @State private var confirmCheckout = false
    @State private var category = "cleaning"
    @State private var comment = ""
    @State private var redoText = ""
    @State private var reporting = false
    @State private var logging = false
    @State private var bill: Bill?

    private var front: Bool { Rights.can(me, "front") }
    private var canClean: Bool { Rights.can(me, "clean") }
    /// La chambre telle que la liste la connaît : quand le temps réel la change, on recharge cette page.
    private var listed: Room? { store.rooms.first { $0.code == code } }

    var body: some View {
        Group {
            if let room, let hotel {
                content(room, hotel)
            } else if let error {
                ContentUnavailableView {
                    Label(t("error"), systemImage: "exclamationmark.triangle")
                } description: {
                    Text(error)
                } actions: {
                    Button(t("retry")) { Task { await load() } }
                }
            } else {
                ProgressView()
            }
        }
        .navigationTitle(room.map { t("roomN", $0.number) } ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .onChange(of: listed) { _, _ in Task { await load() } }
        .onChange(of: store.requests) { _, _ in Task { await loadBill() } } // nouvelle commande, commande annulée
        .refreshable { await load() }
    }

    private func load() async {
        do {
            let page: RoomPage = try await API.shared.get("r/\(pathPart(code))")
            guard page.view == "staff", let r = page.room else {
                error = t("err_forbidden")
                return
            }
            room = r
            hotel = page.hotel
            me = Me(role: page.role ?? "staff", job: page.job)
            events = page.events ?? []
            error = nil
            await loadBill()
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func run(_ action: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await action()
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            store.error = error.localizedDescription
        }
        await load()
        await store.loadDetail()
    }

    private func setStatus(_ status: RoomStatus, _ difficulty: Difficulty? = nil) async {
        await run {
            var body: [String: Any] = ["status": status.rawValue]
            if let difficulty { body["difficulty"] = difficulty.rawValue }
            let _: API.Empty = try await API.shared.post("r/\(pathPart(code))/status", body)
        }
    }

    /// Note du séjour (commandes du catalogue non annulées), pour la réception.
    private func loadBill() async {
        guard front, room?.occupied == true else { bill = nil; return }
        bill = try? await API.shared.get("r/\(pathPart(code))/bill")
    }

    // MARK: - Contenu

    private func content(_ room: Room, _ hotel: Hotel) -> some View {
        List {
            Section {
                banner(room)
                    .listRowInsets(EdgeInsets())
                if canClean {
                    actions(room, timing: hotel.timingMode)
                        .listRowSeparator(.hidden)
                }
            }

            if room.isOutOfService {
                Section {
                    Label(t("outOfServiceLong"), systemImage: "wrench.and.screwdriver.fill")
                        .font(.headline).foregroundStyle(RoomStatus.todo.color)
                    if listed?.plan?.arrive != nil {
                        Text(t("oosArrival")).bold().foregroundStyle(RoomStatus.todo.color)
                    }
                }
            }

            if room.toInspect { inspection(room) }

            if let plan = listed?.plan { todayPlan(plan) }

            stay(room)

            if front && room.occupied {
                Section {
                    NavigationLink {
                        ChatView(store: store, code: code, roomNumber: room.number)
                    } label: {
                        HStack {
                            Label(t("chat"), systemImage: "bubble.left.and.bubble.right.fill")
                            Spacer()
                            if room.chatUnread > 0 {
                                Text("\(room.chatUnread)").font(.caption.bold())
                                    .padding(.horizontal, 8).padding(.vertical, 2)
                                    .background(Color.accentColor, in: Capsule()).foregroundStyle(.white)
                            }
                            if let lang = room.guestLang {
                                Text(languageName(lang)).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }

            if let bill, !bill.orders.isEmpty {
                Section {
                    ForEach(bill.orders) { o in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(Fmt.dateTime(o.at)).font(.caption).foregroundStyle(.secondary)
                            OrderLinesView(items: o.items ?? [], total: nil)
                        }
                    }
                    HStack {
                        Text(t("billTotal")).font(.headline)
                        Spacer()
                        Text(Fmt.yen(bill.total)).font(.title3.bold().monospacedDigit())
                    }
                } header: {
                    Label(t("bill"), systemImage: "bag")
                } footer: {
                    Text(t("billHelp"))
                }
            }

            if canClean {
                Section {
                    Button { reporting = true } label: { Label(t("repairReport"), systemImage: "wrench.and.screwdriver") }
                    Button { logging = true } label: { Label(t("lostAdd"), systemImage: "bag") }
                }
                commentSection
            }

            history
        }
        .disabled(busy)
        .sheet(isPresented: $reporting) { RepairForm(store: store, roomId: room.id) }
        .sheet(isPresented: $logging) { LostForm(store: store, roomId: room.id) }
        .confirmationDialog(t("confirmCheckout"), isPresented: $confirmCheckout, titleVisibility: .visible) {
            Button(t("checkout"), role: .destructive) {
                Task { await run { let _: API.Empty = try await API.shared.post("r/\(pathPart(code))/checkout") } }
            }
        }
    }

    private func banner(_ room: Room) -> some View {
        VStack(spacing: 4) {
            Text(room.number).font(.system(size: 54, weight: .bold).monospacedDigit())
            Label(room.status.label, systemImage: room.status.symbol).font(.title3.bold())
            Text("\(t("lastCleaned")) : \(Fmt.ago(room.lastCleanedAt))\(room.lastCleanedBy.map { " · " + t("byName", $0) } ?? "")")
                .font(.footnote)
            if room.toInspect || room.inspected {
                Label(room.toInspect ? t("inspect") : t("inspected"), systemImage: room.toInspect ? "eye" : "checkmark.seal.fill")
                    .font(.subheadline.bold())
                    .padding(.horizontal, 10).padding(.vertical, 3)
                    .background(.white.opacity(0.22), in: Capsule())
            }
            if let note = room.redoNote, !note.isEmpty {
                Label("\(t("redoNote")) : \(note)", systemImage: "arrow.uturn.backward.circle.fill")
                    .font(.subheadline.bold())
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
            }
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 18)
        .background(room.status.color)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func actions(_ room: Room, timing: Bool) -> some View {
        if timing {
            if room.status == .cleaning {
                VStack(spacing: 12) {
                    if let start = Fmt.date(room.cleaningStartedAt) {
                        TimelineView(.periodic(from: .now, by: 1)) { ctx in
                            VStack {
                                Label(t("elapsed"), systemImage: "stopwatch").foregroundStyle(.secondary)
                                Text(Fmt.duration(max(0, Int(ctx.date.timeIntervalSince(start)))))
                                    .font(.system(size: 48, weight: .semibold).monospacedDigit())
                            }
                        }
                    }
                    Text(t("finishHow")).font(.headline)
                    HStack(spacing: 10) {
                        ForEach(Difficulty.allCases) { d in
                            Button { Task { await setStatus(.done, d) } } label: {
                                VStack(spacing: 6) {
                                    Image(systemName: d.symbol).font(.title)
                                    Text(t(d.rawValue)).font(.headline)
                                }
                                .frame(maxWidth: .infinity, minHeight: 76)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(d.color)
                            .accessibilityLabel("\(t("finishCleaning")) · \(t(d.rawValue))")
                        }
                    }
                }
                .padding(.vertical, 8)
            } else {
                VStack(spacing: 10) {
                    bigButton(t("startCleaning"), "play.fill", .accentColor) { await setStatus(.cleaning) }
                    if room.status == .done {
                        Button { Task { await setStatus(.todo) } } label: {
                            HStack(spacing: 6) {
                                Image(systemName: "arrow.uturn.backward")
                                Text(t("markTodo"))
                            }
                            .frame(maxWidth: .infinity, minHeight: 40)
                        }
                        .buttonStyle(.bordered)
                    }
                }
                .padding(.vertical, 8)
            }
        } else if room.status == .done {
            bigButton(t("markTodo"), "arrow.uturn.backward", .gray) { await setStatus(.todo) }
                .padding(.vertical, 8)
        } else {
            bigButton(t("markDone"), "checkmark", RoomStatus.done.color) { await setStatus(.done) }
                .padding(.vertical, 8)
        }
    }

    private func bigButton(_ title: String, _ symbol: String, _ color: Color, _ action: @escaping () async -> Void) -> some View {
        Button { Task { await action() } } label: {
            HStack(spacing: 8) {
                Image(systemName: symbol)
                Text(title)
            }
            .font(.title3.bold())
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 60)
        }
        .buttonStyle(.borderedProminent)
        .tint(color)
    }

    // MARK: - Contrôle après le ménage

    @ViewBuilder
    private func inspection(_ room: Room) -> some View {
        Section(t("inspectTitle")) {
            if front {
                TextField(t("inspectRedoPlaceholder"), text: $redoText, axis: .vertical).lineLimit(2...4)
                HStack(spacing: 10) {
                    Button { Task { await inspect(room, ok: true) } } label: {
                        Label(t("inspectOk"), systemImage: "checkmark.seal.fill").font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(RoomStatus.done.color)
                    Button { Task { await inspect(room, ok: false) } } label: {
                        Label(t("inspectRedo"), systemImage: "arrow.uturn.backward").font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(RoomStatus.todo.color)
                }
                .listRowSeparator(.hidden)
            } else {
                Label(t("inspectWaiting"), systemImage: "eye").foregroundStyle(.purple)
            }
        }
    }

    private func inspect(_ room: Room, ok: Bool) async {
        let text = redoText.trimmingCharacters(in: .whitespacesAndNewlines)
        // La raison d'une やり直し est obligatoire : on le dit tout de suite, sans appel à l'API.
        if !ok && text.isEmpty {
            store.error = t("err_redo_reason_needed")
            return
        }
        busy = true
        if await store.inspect(room, ok: ok, text: text) { redoText = "" }
        busy = false
        await load()
    }

    // MARK: - Arrivées et départs du jour

    @ViewBuilder
    private func todayPlan(_ plan: RoomPlan) -> some View {
        let rows: [(String, String, Arrival)] = [
            plan.arrive.map { (t("planArriveToday"), "airplane.arrival", $0) },
            plan.depart.map { (t("planDepartToday"), "airplane.departure", $0) },
            plan.stay.map { (t("planStaying"), "bed.double.fill", $0) },
        ].compactMap { $0 }
        Section(t("planTitle")) {
            ForEach(rows, id: \.0) { title, symbol, a in
                VStack(alignment: .leading, spacing: 4) {
                    Label(title, systemImage: symbol).font(.headline)
                    Text("\(t("planDates")) : \(a.arrival) → \(a.departure)").font(.subheadline)
                    let extra = [a.guests.map { t("planGuests", $0) }, a.lang.map { t("guestSpeaks", languageName($0)) }].compactMap { $0 }
                    if !extra.isEmpty { Text(extra.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary) }
                    if let note = a.note, !note.isEmpty { Text("\(t("planNote")) : \(note)").font(.subheadline) }
                }
            }
        }
    }

    // MARK: - Séjour

    @ViewBuilder
    private func stay(_ room: Room) -> some View {
        if !front {
            if room.occupied {
                Section { Label(t("roomOccupied"), systemImage: "person.fill") }
            }
        } else if room.occupied {
            Section(t("stayPin")) {
                Text(room.stayPin ?? "—")
                    .font(.system(size: 44, weight: .bold, design: .monospaced))
                    .kerning(8)
                    .frame(maxWidth: .infinity)
                    .textSelection(.enabled)
                Button(role: .destructive) { confirmCheckout = true } label: {
                    Label(t("checkout"), systemImage: "door.left.hand.open")
                }
            }
        } else {
            Section {
                Text(t("noStay")).foregroundStyle(.secondary)
                Button {
                    Task { await run { let _: API.Empty = try await API.shared.post("r/\(pathPart(code))/checkin") } }
                } label: {
                    Label(t("checkin"), systemImage: "bell.fill").bold()
                }
            }
        }
    }

    // MARK: - Commentaires

    private var commentSection: some View {
        Section(t("addComment")) {
            Picker(t("addComment"), selection: $category) {
                Text(t("catCleaning")).tag("cleaning")
                Text(t("catConsumption")).tag("consumption")
                Text(t("catRoom")).tag("room")
            }
            .pickerStyle(.segmented)
            TextField(t("commentPlaceholder"), text: $comment, axis: .vertical)
                .lineLimit(2...5)
            Button {
                let text = comment.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty else { return }
                Task {
                    await run {
                        let _: API.Empty = try await API.shared.post("r/\(pathPart(code))/comments", ["category": category, "text": text])
                        comment = ""
                    }
                }
            } label: {
                Label(t("send"), systemImage: "paperplane.fill")
            }
            .disabled(comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    // MARK: - Historique

    private var history: some View {
        Section {
            let durations = events.filter { $0.kind == "cleaning_done" }.compactMap(\.durationSec).filter { $0 > 0 }
            if !durations.isEmpty {
                Label("\(t("avgTime")) : \(Fmt.duration(durations.reduce(0, +) / durations.count)) (\(durations.count))", systemImage: "stopwatch")
            }
            if events.isEmpty {
                Text(t("noHistory")).foregroundStyle(.secondary)
            }
            ForEach(events) { e in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Label(eventTitle(e), systemImage: eventSymbol(e)).font(.subheadline.bold())
                        Spacer()
                        Text(Fmt.dateTime(e.at)).font(.caption).foregroundStyle(.secondary)
                    }
                    if let text = e.text, !text.isEmpty { Text(text) }
                    let extra = [e.byName, e.durationSec.map { Fmt.duration($0) }, e.difficulty.map { t($0) }].compactMap { $0 }
                    if !extra.isEmpty {
                        Text(extra.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        } header: {
            Text(t("history"))
        }
    }

    private func eventTitle(_ e: HistoryEvent) -> String {
        if e.kind == "comment" {
            switch e.category {
            case "cleaning": return t("catCleaning")
            case "consumption": return t("catConsumption")
            default: return t("catRoom")
            }
        }
        return t("ev_" + e.kind)
    }

    private func eventSymbol(_ e: HistoryEvent) -> String {
        switch e.kind {
        case "comment":
            switch e.category {
            case "cleaning": return "bubbles.and.sparkles"
            case "consumption": return "cup.and.saucer"
            default: return "bed.double"
            }
        case "cleaning_start": return "play.fill"
        case "cleaning_done": return "checkmark.circle.fill"
        case "status_todo": return "arrow.uturn.backward"
        case "checkin": return "bell.fill"
        case "checkout": return "door.left.hand.open"
        case "inspect_ok": return "checkmark.seal.fill"
        case "inspect_redo": return "arrow.uturn.backward.circle.fill"
        default: return "clock"
        }
    }
}
