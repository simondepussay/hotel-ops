// Dates, durées et couleurs communes à tous les écrans.
import SwiftUI

enum Fmt {
    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoPlain = ISO8601DateFormatter()

    static func date(_ s: String?) -> Date? {
        guard let s, !s.isEmpty else { return nil }
        return iso.date(from: s) ?? isoPlain.date(from: s)
    }

    /// « il y a 3 h », dans la langue choisie.
    static func ago(_ s: String?) -> String {
        guard let d = date(s) else { return t("never") }
        let f = RelativeDateTimeFormatter()
        f.locale = Prefs.shared.lang.locale
        f.unitsStyle = .short
        f.dateTimeStyle = .named
        if abs(d.timeIntervalSinceNow) < 60 { return f.localizedString(fromTimeInterval: 0) }
        return f.localizedString(for: d, relativeTo: .now)
    }

    /// Date et heure courtes (historique, demandes).
    static func dateTime(_ s: String?) -> String {
        guard let d = date(s) else { return "" }
        return d.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened).locale(Prefs.shared.lang.locale))
    }

    static func time(_ s: String?) -> String {
        guard let d = date(s) else { return "" }
        return d.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(Prefs.shared.lang.locale))
    }

    /// 1551 → « 25:51 » ; au-delà d'une heure « 1:02:03 ».
    /// Montant en yens, comme le site : ¥1,200.
    static func yen(_ n: Int) -> String {
        "¥" + n.formatted(.number.locale(Locale(identifier: "ja_JP")))
    }

    static func duration(_ sec: Int?) -> String {
        guard let sec else { return "—" }
        let h = sec / 3600, m = (sec % 3600) / 60, s = sec % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
    }
}

extension RoomStatus {
    /// Mêmes couleurs que le site (app/src/style.css).
    var color: Color {
        switch self {
        case .todo: Color(red: 0.898, green: 0.325, blue: 0.294) // #e5534b
        case .cleaning: Color(red: 0.878, green: 0.631, blue: 0.0) // #e0a100
        case .done: Color(red: 0.122, green: 0.541, blue: 0.298) // #1f8a4c
        }
    }

    var symbol: String {
        switch self {
        case .todo: "circle.dashed"
        case .cleaning: "sparkles"
        case .done: "checkmark.circle.fill"
        }
    }

    var label: String { t(rawValue) }
}

enum Difficulty: String, CaseIterable, Identifiable {
    case easy, normal, hard
    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .easy: "face.smiling"
        case .normal: "minus.circle"
        case .hard: "flame"
        }
    }

    var color: Color {
        switch self {
        case .easy: RoomStatus.done.color
        case .normal: .accentColor
        case .hard: RoomStatus.todo.color
        }
    }
}

/// Icônes SF Symbols pour les icônes du site (demandes, infos, installations, lieux de la carte).
enum Symbols {
    static func requestKind(_ kind: String) -> String {
        switch kind {
        case "towels": "hands.and.sparkles"
        case "cleaning": "bubbles.and.sparkles"
        case "amenities": "cart"
        case "problem": "exclamationmark.triangle"
        case "order": "takeoutbag.and.cup.and.straw"
        default: "text.bubble"
        }
    }

    static func icon(_ name: String) -> String {
        switch name {
        case "bath": "bathtub"
        case "sparkle": "sparkles"
        case "utensils": "fork.knife"
        case "cup": "cup.and.saucer"
        case "bed": "bed.double"
        case "car": "car"
        case "key": "key"
        case "bell": "bell"
        case "door": "door.left.hand.open"
        case "clock": "clock"
        case "phone": "phone"
        case "wifi": "wifi"
        case "map": "map"
        case "shop": "bag"
        case "bottle": "waterbottle"
        case "star": "star"
        default: "info.circle"
        }
    }

    static func place(_ t: String) -> String {
        switch t {
        case "front": "bell"
        case "bath": "bathtub"
        case "restaurant": "fork.knife"
        case "elevator": "arrow.up.arrow.down.square"
        case "stairs": "stairs"
        case "toilet": "toilet"
        case "exit": "door.left.hand.open"
        case "exitTo": "arrow.right.square"
        case "shop": "bag"
        case "vending": "cup.and.saucer"
        default: "info.circle"
        }
    }
}

/// Nom d'une langue du client, dans la langue de l'interface (« English », « 中文 »…).
func languageName(_ code: String?) -> String {
    guard let code, !code.isEmpty else { return "—" }
    let names = ["ja": "日本語", "en": "English", "zh": "简体中文", "zh-Hant": "繁體中文", "ko": "한국어", "fr": "Français", "es": "Español", "de": "Deutsch", "th": "ไทย", "vi": "Tiếng Việt", "id": "Bahasa Indonesia"]
    return names[code] ?? code
}
