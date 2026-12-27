// Les objets renvoyés par l'API (mêmes noms de champs que le JSON de api/src/lib/model.js et des routes).
import Foundation

struct User: Codable, Equatable {
    let username: String
    let name: String
    let role: String // "director" ou "staff"
    let job: String? // "front", "housekeeping", "manager" (staff seulement)
    let hotelId: String?
}

struct AuthResponse: Decodable {
    let token: String
    let user: User
}

/// Rôle et métier relus par l'API à chaque requête (`me` de GET hotels/{id}).
struct Me: Codable, Equatable {
    let role: String
    let job: String?
}

struct Hotel: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let timingMode: Bool
    let plan: Plan?
    /// Contrôle après le ménage (点検) : une chambre faite attend le contrôle de la réception.
    let inspection: Bool?
    /// Annonce d'urgence en cours (api/src/functions/alerts.js), ou nil.
    let alert: HotelAlert?
    /// Affluence des lieux choisis par le director (大浴場, サウナ…), déclarée par le staff d'un bouton.
    let crowd: [CrowdPlace]?
    /// Enquête de fin de séjour activée.
    let survey: Bool?
}

/// Un lieu partagé et son affluence (api/src/lib/crowd.js). `status` vide : pas encore indiqué.
struct CrowdPlace: Codable, Equatable, Identifiable {
    var id: String { kind }
    let kind: String // bath, bath_m, bath_f, outdoor, sauna, laundry, breakfast
    let status: String // free, some, busy, closed, ou ""
    let at: String
    let by: String

    static let statuses = ["free", "some", "busy", "closed"]
}

/// Annonce d'urgence : un type (titre et consigne écrits d'avance dans toutes les langues) et un message facultatif traduit.
struct HotelAlert: Codable, Equatable {
    let id: String
    let kind: String // earthquake, fire, evacuate, outage, other
    let text: String
    let lang: String?
    let tr: [String: String]
    let at: String
    let by: String

    static let kinds = ["earthquake", "fire", "evacuate", "outage", "other"]
}

struct Plan: Codable, Equatable {
    let floors: [MapFloor]
}

struct MapFloor: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let cols: Int
    let rows: Int
    let cells: [MapCell]
}

/// Une case de la carte : `t` vaut hall, room (avec `r` = id de la chambre) ou un lieu (front, bath…).
struct MapCell: Codable, Equatable {
    let x: Int
    let y: Int
    let t: String
    let r: String?
    let label: String?
    let tr: [String: String]?
}

enum RoomStatus: String, Codable, CaseIterable {
    case todo, cleaning, done
}

struct Room: Codable, Identifiable, Equatable, Hashable {
    let id: String
    let number: String
    let floor: String?
    let code: String
    var status: RoomStatus
    let lastCleanedAt: String?
    let lastCleanedBy: String?
    var cleaningStartedAt: String?
    let cleaningBy: String?
    let occupied: Bool
    let stayPin: String?
    let stayStartedAt: String?
    let guestLang: String?
    let chatUnread: Int
    /// '' (pas de contrôle), 'pending' (faite, à contrôler) ou 'ok' (contrôlée).
    let inspection: String?
    /// Raison d'un contrôle « à refaire », montrée jusqu'au ménage suivant.
    let redoNote: String?
    /// Panne en cours qui rend la chambre inutilisable (修理).
    let outOfService: Bool?
    /// Arrivée, départ ou client qui reste aujourd'hui (import CSV des arrivées). Seulement dans la liste des chambres.
    let plan: RoomPlan?

    var toInspect: Bool { status == .done && inspection == "pending" }
    var inspected: Bool { status == .done && inspection == "ok" }
    var isOutOfService: Bool { outOfService ?? false }
}

struct RoomPlan: Codable, Equatable, Hashable {
    let arrive: Arrival?
    let depart: Arrival?
    let stay: Arrival?
}

/// Une ligne de l'import CSV : jamais de nom de client, seulement les dates, le nombre de personnes et la langue.
struct Arrival: Codable, Equatable, Hashable {
    let roomNumber: String
    let arrival: String
    let departure: String
    let guests: Int?
    let lang: String?
    let note: String?
}

struct StaffMember: Codable, Identifiable, Equatable {
    var id: String { username }
    let username: String
    let name: String
    let job: String
    let disabled: Bool
}

struct HotelDetail: Codable, Equatable {
    var hotel: Hotel
    var rooms: [Room]
    let staff: [StaffMember]?
    let me: Me
}

struct HotelsResponse: Decodable {
    let hotels: [Hotel]
}

struct HistoryEvent: Codable, Identifiable, Equatable {
    let id: String
    let kind: String
    let at: String
    let byName: String?
    let text: String?
    let category: String?
    let durationSec: Int?
    let difficulty: String?
}

/// Réponse de GET r/{code} quand c'est le staff qui ouvre la chambre.
struct RoomPage: Decodable {
    let view: String
    let role: String?
    let job: String?
    let hotel: Hotel?
    let room: Room?
    let events: [HistoryEvent]?
}

struct GuestRequest: Codable, Identifiable, Equatable {
    let id: String
    let roomId: String
    let roomNumber: String
    let kind: String
    let text: String
    let lang: String?
    let tr: [String: String]
    let status: String // open / done (cancelled : commande annulée)
    let at: String
    let doneBy: String?
    /// Commande du catalogue (kind « order ») : lignes figées à la commande et total en yens.
    let items: [OrderLine]?
    let total: Int?
}

struct OrderLine: Codable, Equatable, Hashable {
    let name: String
    let price: Int
    let qty: Int
}

/// Note du séjour en cours : commandes non annulées (api/src/functions/catalog.js, r/{code}/bill).
struct Bill: Decodable, Equatable {
    let orders: [GuestRequest]
    let total: Int
}

/// Produit du catalogue « ajouté à la note ».
struct Product: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let text: String
    let price: Int
    let icon: String
    let active: Bool
    let lang: String?
    let tr: [String: TitleText]

    static let icons = ["cup", "utensils", "bottle", "shop", "sparkle", "bath", "star"]
}

struct ProductsResponse: Decodable {
    let products: [Product]
}

struct RequestsResponse: Decodable {
    let requests: [GuestRequest]
}

struct ChatMessage: Codable, Identifiable, Equatable {
    let id: String
    let from: String // guest / staff
    let byName: String?
    let text: String
    let lang: String?
    let tr: [String: String]
    let at: String
}

struct MessagesResponse: Decodable {
    let messages: [ChatMessage]
    let guestLang: String?
}

struct MessageResponse: Decodable {
    let message: ChatMessage
}

/// Traduction d'une info ou d'une installation : { title, text } par langue.
struct TitleText: Codable, Equatable {
    let title: String?
    let text: String?
}

struct Facility: Codable, Identifiable, Equatable {
    let id: String
    let icon: String
    let name: String
    let text: String
    let lang: String?
    let tr: [String: TitleText]
    let from: String
    let to: String
    let slotMin: Int
    let capacity: Int

    /// Débuts des créneaux en minutes, comme `slotsOf` dans api/src/functions/bookings.js.
    var slots: [Int] {
        guard let a = Self.minutes(from), let b = Self.minutes(to), slotMin > 0 else { return [] }
        return Array(stride(from: a, through: b - slotMin, by: slotMin))
    }

    static func minutes(_ hhmm: String) -> Int? {
        let p = hhmm.split(separator: ":")
        guard p.count == 2, let h = Int(p[0]), let m = Int(p[1]) else { return nil }
        return h * 60 + m
    }

    static func hhmm(_ min: Int) -> String {
        String(format: "%02d:%02d", min / 60, min % 60)
    }
}

struct Booking: Codable, Identifiable, Equatable {
    let id: String
    let date: String
    let facilityId: String
    let start: String
    let end: String
    let roomId: String
    let roomNumber: String
    let by: String
}

struct BookingDay: Codable, Equatable {
    let date: String
    let bookings: [Booking]
}

struct LocalNow: Codable, Equatable {
    let date: String
    let min: Int
}

struct Planning: Codable, Equatable {
    let facilities: [Facility]
    let days: [BookingDay]
    let now: LocalNow
}

struct InfoItem: Codable, Identifiable, Equatable {
    let id: String
    let icon: String
    let title: String
    let text: String
    let lang: String?
    let tr: [String: TitleText]
}

struct InfoResponse: Decodable {
    let items: [InfoItem]
}

struct Stats: Decodable {
    struct ByStaff: Decodable, Identifiable {
        var id: String { name }
        let name: String
        let count: Int
        let timed: Int
        let avgSec: Int?
        let easy: Int
        let normal: Int
        let hard: Int
    }

    struct ByRoom: Decodable, Identifiable {
        var id: String { number }
        let number: String
        let count: Int
        let avgSec: Int?
        let hard: Int
    }

    struct ByDay: Decodable, Identifiable {
        var id: String { date }
        let date: String
        let count: Int
    }

    let days: Int
    let total: Int
    let timedCount: Int
    let avgSec: Int?
    let byStaff: [ByStaff]
    let byRoom: [ByRoom]
    let byDay: [ByDay]
}

struct LiveResponse: Decodable {
    let url: String?
}

/// Signal temps réel envoyé par l'API ({ type: 'room' | 'request' | 'message' | 'booking', … }).
struct LiveSignal: Decodable {
    let type: String
    let roomId: String?
    let roomNumber: String?
    let from: String?
    let new: Bool?
    let kind: String?
}

/// Panne (修理) : api/src/functions/repairs.js.
struct Repair: Codable, Identifiable, Equatable {
    let id: String
    let text: String
    let roomId: String?
    let roomNumber: String?
    let place: String
    let hasPhoto: Bool
    let status: String // open / doing / done
    let outOfService: Bool
    let reportedAt: String
    let reportedBy: String
    let history: [RepairStep]
    let fromRequest: Bool

    static let statuses = ["open", "doing", "done"]
}

struct RepairStep: Codable, Equatable {
    let status: String
    let at: String
    let by: String
    let note: String?
}

struct RepairsResponse: Decodable {
    let items: [Repair]
}

/// Objet trouvé (忘れ物) : api/src/functions/lostfound.js.
struct LostItem: Codable, Identifiable, Equatable {
    let id: String
    let text: String
    let roomId: String?
    let roomNumber: String?
    let place: String
    let hasPhoto: Bool
    let foundAt: String
    let foundBy: String
    let status: String // stored / returned / police / disposed
    let note: String
    let closedAt: String?
    let closedBy: String

    static let closedStatuses = ["returned", "police", "disposed"]
}

struct LostResponse: Decodable {
    let items: [LostItem]
}

/// Tableau de bord des demandes (api/src/functions/requeststats.js), pour le director et la マネージャー.
struct RequestStats: Decodable {
    struct ByKind: Decodable, Identifiable {
        var id: String { kind }
        let kind: String
        let count: Int
        let avgSec: Int?
    }
    struct ByHour: Decodable, Identifiable {
        var id: Int { hour }
        let hour: Int
        let count: Int
    }
    struct ByLang: Decodable, Identifiable {
        var id: String { lang }
        let lang: String
        let count: Int
    }
    struct ByRoom: Decodable, Identifiable {
        var id: String { number }
        let number: String
        let count: Int
    }
    struct ByDay: Decodable, Identifiable {
        var id: String { date }
        let date: String
        let count: Int
    }
    struct Orders: Decodable {
        struct Top: Decodable, Identifiable {
            var id: String { name }
            let name: String
            let qty: Int
        }
        let count: Int
        let total: Int
        let top: [Top]
    }
    let total: Int
    let openNow: Int
    let timedCount: Int
    let avgSec: Int?
    let medianSec: Int?
    let within15: Int?
    let byKind: [ByKind]
    let byHour: [ByHour]
    let byLang: [ByLang]
    let byRoom: [ByRoom]
    let byDay: [ByDay]
    let orders: Orders?
}

/// Résultats de l'enquête de fin de séjour (api/src/functions/survey.js).
struct SurveyStats: Decodable {
    struct Averages: Decodable {
        let overall: Double?
        let clean: Double?
        let staff: Double?
    }
    struct StarCount: Decodable, Identifiable {
        var id: Int { n }
        let n: Int
        let count: Int
    }
    struct Answer: Decodable, Identifiable, Equatable {
        let id: String
        let roomNumber: String?
        let overall: Int?
        let clean: Int?
        let staff: Int?
        let comment: String
        let lang: String?
        let tr: [String: String]
        let at: String
    }
    let enabled: Bool
    let total: Int
    let averages: Averages
    let stars: [StarCount]
    let byLang: [RequestStats.ByLang]
    let answers: [Answer]
}
