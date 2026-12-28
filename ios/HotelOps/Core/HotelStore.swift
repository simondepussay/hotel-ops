// État d'un hôtel ouvert : chambres, demandes, planning des réservations.
// Tous les onglets lisent ce même objet ; le temps réel le recharge quand l'API envoie un signal.
import SwiftUI
import Observation
import AudioToolbox

@MainActor
@Observable
final class HotelStore {
    let hotelId: String
    private(set) var detail: HotelDetail?
    private(set) var requests: [GuestRequest] = []
    private(set) var planning: Planning?
    var error: String?
    /// Bandeau d'alerte (nouvelle demande, nouveau message), effacé au bout de quelques secondes.
    var banner: String?
    /// Augmente à chaque signal « message » : l'écran de chat ouvert recharge son fil.
    private(set) var messageTick = 0
    private(set) var lastMessageRoomId: String?

    private var live: LiveConnection?
    private var bannerTask: Task<Void, Never>?

    init(hotelId: String) {
        self.hotelId = hotelId
    }

    var me: Me? { detail?.me }
    var hotel: Hotel? { detail?.hotel }
    var rooms: [Room] { detail?.rooms ?? [] }
    func can(_ right: String) -> Bool { Rights.can(me, right) }

    var openRequestCount: Int { requests.filter { $0.status == "open" }.count }
    var unreadCount: Int { rooms.reduce(0) { $0 + $1.chatUnread } }

    private var base: String { "hotels/\(pathPart(hotelId))" }

    // MARK: - Chargement

    func loadAll() async {
        await loadDetail()
        async let r: Void = loadRequests()
        async let b: Void = loadPlanning()
        _ = await (r, b)
    }

    func loadDetail() async {
        do {
            let fresh: HotelDetail = try await API.shared.get(base)
            // On ne remplace que si quelque chose a changé : l'écran ne se redessine pas pour rien.
            if fresh != detail { detail = fresh }
            error = nil
        } catch is CancellationError {
        } catch {
            if detail == nil { self.error = error.localizedDescription }
        }
    }

    func loadRequests() async {
        guard can("requests") else { return }
        if let res: RequestsResponse = try? await API.shared.get("\(base)/requests") {
            if res.requests != requests { requests = res.requests }
        }
    }

    func loadPlanning() async {
        guard can("front") else { return }
        if let p: Planning = try? await API.shared.get("\(base)/bookings") {
            if p != planning { planning = p }
        }
    }

    // MARK: - Temps réel

    func startLive() {
        guard live == nil else { return }
        live = LiveConnection(hotelId: hotelId) { [weak self] signal in
            Task { await self?.handle(signal) }
        }
        live?.start()
    }

    func stopLive() {
        live?.stop()
        live = nil
    }

    func resumeLive() {
        live?.resume()
    }

    private func handle(_ s: LiveSignal) async {
        switch s.type {
        case "room":
            await loadDetail()
        case "request":
            if s.new == true, let n = s.roomNumber { alert(t("newRequest", n)) }
            await loadRequests()
        case "message":
            lastMessageRoomId = s.roomId
            messageTick += 1
            if s.from == "guest", can("front"), let n = s.roomNumber { alert(t("newMessage", n)) }
            await loadDetail()
        case "booking":
            await loadPlanning()
        case "alert":
            let before = hotel?.alert?.id
            await loadDetail()
            // Nouvelle annonce d'urgence : tout le staff est prévenu (sauf celui qui vient de l'envoyer).
            if let a = hotel?.alert, a.id != before, a.by != Session.shared.user?.name { alert(t("alertActive")) }
        case "repair":
            break // la chambre concernée arrive par un signal « room »
        default: // connected, poll : on recharge tout
            await loadAll()
            messageTick += 1
        }
    }

    /// Son, vibration et bandeau, comme les alertes du site (app/src/alerts.js).
    private func alert(_ text: String) {
        banner = text
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
        AudioServicesPlaySystemSound(1007)
        bannerTask?.cancel()
        bannerTask = Task {
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled { banner = nil }
        }
    }

    // MARK: - Actions

    /// Change l'état du ménage. L'écran change tout de suite, puis on relit la chambre renvoyée par l'API.
    func setStatus(_ room: Room, _ status: RoomStatus, difficulty: Difficulty? = nil) async {
        updateRoom(room.id) {
            $0.status = status
            $0.cleaningStartedAt = status == .cleaning ? ISO8601DateFormatter().string(from: .now) : nil
        }
        var body: [String: Any] = ["status": status.rawValue]
        if let difficulty { body["difficulty"] = difficulty.rawValue }
        do {
            let _: API.Empty = try await API.shared.post("r/\(pathPart(room.code))/status", body)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            self.error = error.localizedDescription
        }
        await loadDetail()
    }

    private func updateRoom(_ id: String, _ change: (inout Room) -> Void) {
        guard var d = detail, let i = d.rooms.firstIndex(where: { $0.id == id }) else { return }
        change(&d.rooms[i])
        detail = d
    }

    /// Contrôle après le ménage : validé, ou à refaire avec une raison (obligatoire).
    func inspect(_ room: Room, ok: Bool, text: String) async -> Bool {
        do {
            let _: API.Empty = try await API.shared.post("r/\(pathPart(room.code))/inspect", ["result": ok ? "ok" : "redo", "text": text])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            await loadDetail()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    /// Annonce d'urgence à tous les clients (et au staff). Droit « front ».
    func sendAlert(kind: String, text: String) async -> Bool {
        do {
            let _: API.Empty = try await API.shared.put("\(base)/alert", ["kind": kind, "text": text])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            await loadDetail()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    func endAlert() async {
        do {
            try await API.shared.delete("\(base)/alert")
        } catch {
            self.error = error.localizedDescription
        }
        await loadDetail()
    }

    func setRequest(_ r: GuestRequest, done: Bool) async {
        do {
            let _: API.Empty = try await API.shared.patch("\(base)/requests/\(pathPart(r.id))", ["status": done ? "done" : "open"])
        } catch {
            self.error = error.localizedDescription
        }
        await loadRequests()
    }

    func setTimingMode(_ on: Bool) async {
        do {
            let _: API.Empty = try await API.shared.patch(base, ["timingMode": on])
        } catch {
            self.error = error.localizedDescription
        }
        await loadDetail()
    }

    func book(facilityId: String, date: String, start: String, roomId: String) async {
        do {
            let _: API.Empty = try await API.shared.post("\(base)/bookings", ["facilityId": facilityId, "date": date, "start": start, "roomId": roomId])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            self.error = error.localizedDescription
        }
        await loadPlanning()
    }

    func cancelBooking(_ b: Booking) async {
        do {
            try await API.shared.delete("\(base)/bookings/\(pathPart(b.date))/\(pathPart(b.id))")
        } catch {
            self.error = error.localizedDescription
        }
        await loadPlanning()
    }
}
