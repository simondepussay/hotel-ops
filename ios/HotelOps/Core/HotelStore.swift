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
    private(set) var repairs: [Repair] = []
    private(set) var lost: [LostItem] = []
    var error: String?
    /// Bandeau d'alerte (nouvelle demande, nouveau message), effacé au bout de quelques secondes.
    var banner: String?
    /// Augmente à chaque signal « message » : l'écran de chat ouvert recharge son fil.
    private(set) var messageTick = 0
    private(set) var lastMessageRoomId: String?
    /// Augmente quand le catalogue change (signal « catalog ») : l'écran des produits ouvert le recharge.
    private(set) var catalogTick = 0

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
    var openRepairCount: Int { repairs.filter { $0.status != "done" }.count }
    var storedLostCount: Int { lost.filter { $0.status == "stored" }.count }
    var unreadCount: Int { rooms.reduce(0) { $0 + $1.chatUnread } }

    private var base: String { "hotels/\(pathPart(hotelId))" }

    // MARK: - Chargement

    func loadAll() async {
        await loadDetail()
        async let r: Void = loadRequests()
        async let b: Void = loadPlanning()
        async let p: Void = loadRepairs()
        async let l: Void = loadLost()
        _ = await (r, b, p, l)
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

    func loadRepairs() async {
        guard can("clean") else { return }
        if let res: RepairsResponse = try? await API.shared.get("\(base)/repairs") {
            if res.items != repairs { repairs = res.items }
        }
    }

    func loadLost() async {
        guard can("clean") else { return }
        if let res: LostResponse = try? await API.shared.get("\(base)/lost") {
            if res.items != lost { lost = res.items }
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
            await loadRepairs() // la chambre concernée (hors service) arrive par un signal « room »
        case "lost":
            await loadLost()
        case "crowd":
            await loadDetail()
        case "catalog":
            catalogTick += 1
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

    // MARK: Pannes et objets trouvés

    /// Signaler une panne. `photo` : data URL JPEG déjà réduite. `requestId` : depuis une demande « 不具合 » d'un client.
    func createRepair(text: String, roomId: String?, place: String, photo: String?, outOfService: Bool, requestId: String? = nil) async -> Bool {
        var body: [String: Any] = ["text": text, "place": place, "outOfService": outOfService]
        if let roomId { body["roomId"] = roomId }
        if let photo { body["photo"] = photo }
        if let requestId { body["requestId"] = requestId }
        return await perform(reload: loadRepairs) { let _: API.Empty = try await API.shared.post("\(self.base)/repairs", body) }
    }

    func updateRepair(_ r: Repair, status: String? = nil, note: String = "", outOfService: Bool? = nil) async -> Bool {
        var body: [String: Any] = [:]
        if let status { body["status"] = status }
        if !note.isEmpty { body["note"] = note }
        if let outOfService { body["outOfService"] = outOfService }
        return await perform(reload: loadRepairs) { let _: API.Empty = try await API.shared.patch("\(self.base)/repairs/\(pathPart(r.id))", body) }
    }

    func deleteRepair(_ r: Repair) async {
        _ = await perform(reload: loadRepairs) { try await API.shared.delete("\(self.base)/repairs/\(pathPart(r.id))") }
    }

    func createLost(text: String, roomId: String?, place: String, photo: String?) async -> Bool {
        var body: [String: Any] = ["text": text, "place": place]
        if let roomId { body["roomId"] = roomId }
        if let photo { body["photo"] = photo }
        return await perform(reload: loadLost) { let _: API.Empty = try await API.shared.post("\(self.base)/lost", body) }
    }

    func updateLost(_ item: LostItem, status: String, note: String = "") async -> Bool {
        await perform(reload: loadLost) { let _: API.Empty = try await API.shared.patch("\(self.base)/lost/\(pathPart(item.id))", ["status": status, "note": note]) }
    }

    func deleteLost(_ item: LostItem) async {
        _ = await perform(reload: loadLost) { try await API.shared.delete("\(self.base)/lost/\(pathPart(item.id))") }
    }

    func photoPath(repair r: Repair) -> String { "\(base)/repairs/\(pathPart(r.id))/photo" }
    func photoPath(lost item: LostItem) -> String { "\(base)/lost/\(pathPart(item.id))/photo" }

    /// Appel, vibration de réussite, rechargement ; l'erreur s'affiche dans l'alerte de l'hôtel.
    private func perform(reload: () async -> Void, _ call: () async throws -> Void) async -> Bool {
        do {
            try await call()
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            await reload()
            await loadDetail()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    // MARK: Affluence et catalogue

    /// Affluence d'un lieu (tout le staff). L'écran change tout de suite, l'API renvoie la liste à jour.
    func setCrowd(_ kind: String, _ status: String) async {
        do {
            let _: API.Empty = try await API.shared.put("\(base)/crowd/\(pathPart(kind))", ["status": status])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            self.error = error.localizedDescription
        }
        await loadDetail()
    }

    /// Annuler une commande (erreur, produit épuisé) : elle sort de la note du séjour. Droit « front ».
    func cancelOrder(_ r: GuestRequest) async {
        do {
            let _: API.Empty = try await API.shared.patch("\(base)/requests/\(pathPart(r.id))", ["status": "cancelled"])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            self.error = error.localizedDescription
        }
        await loadRequests()
    }

    func loadProducts() async -> [Product]? {
        (try? await API.shared.get("\(base)/products", as: ProductsResponse.self))?.products
    }

    /// Créer (`product` nil) ou modifier un produit. Nom et description sont traduits par l'API.
    func saveProduct(_ product: Product?, name: String, text: String, price: Int, icon: String) async -> Bool {
        let body: [String: Any] = ["name": name, "text": text, "price": price, "icon": icon]
        return await perform(reload: {}) {
            if let product {
                let _: API.Empty = try await API.shared.patch("\(self.base)/products/\(pathPart(product.id))", body)
            } else {
                let _: API.Empty = try await API.shared.post("\(self.base)/products", body)
            }
        }
    }

    func setProductActive(_ product: Product, _ active: Bool) async {
        _ = await perform(reload: {}) { let _: API.Empty = try await API.shared.patch("\(self.base)/products/\(pathPart(product.id))", ["active": active]) }
    }

    func deleteProduct(_ product: Product) async {
        _ = await perform(reload: {}) { try await API.shared.delete("\(self.base)/products/\(pathPart(product.id))") }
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
