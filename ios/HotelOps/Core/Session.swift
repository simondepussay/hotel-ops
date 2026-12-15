// Connexion du staff ou du director. Le jeton est gardé dans le trousseau (Keychain) de l'iPhone,
// pas dans les réglages : c'est l'endroit prévu par iOS pour un secret.
import Foundation
import Security
import Observation

@MainActor
@Observable
final class Session {
    static let shared = Session()

    private(set) var token: String?
    private(set) var user: User?
    var server: Server {
        didSet { UserDefaults.standard.set(server.rawValue, forKey: "server") }
    }

    /// Hôtel ouvert par le director (le staff, lui, n'a qu'un hôtel).
    var openHotelId: String?

    private init() {
        server = Server(rawValue: UserDefaults.standard.string(forKey: "server") ?? "") ?? .production
        token = Keychain.read("token")
        if let data = UserDefaults.standard.data(forKey: "user") {
            user = try? JSONDecoder().decode(User.self, from: data)
        }
        if user == nil { token = nil }
    }

    var isDirector: Bool { user?.role == "director" }

    func login(username: String, password: String) async throws {
        let res: AuthResponse = try await API.shared.post("auth/login", ["username": username, "password": password])
        save(res)
    }

    private func save(_ res: AuthResponse) {
        token = res.token
        user = res.user
        Keychain.write("token", res.token)
        UserDefaults.standard.set(try? JSONEncoder().encode(res.user), forKey: "user")
    }

    func logout() {
        token = nil
        user = nil
        openHotelId = nil
        Keychain.write("token", nil)
        UserDefaults.standard.removeObject(forKey: "user")
    }
}

enum Keychain {
    private static let service = "HotelOps"

    static func read(_ key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ key: String, _ value: String?) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
        SecItemDelete(query as CFDictionary)
        guard let value else { return }
        var add = query
        add[kSecValueData as String] = Data(value.utf8)
        // Lisible après le premier déverrouillage : le temps réel se reconnecte même si l'écran s'éteint.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }
}

/// Ce que chaque métier peut faire. Même table que l'API (api/src/lib/auth.js) et le web (app/src/rights.js) :
/// l'app cache seulement ce qui est inutile, c'est l'API qui refuse vraiment.
enum Rights {
    static let jobs: [String: [String]] = [
        "front": ["clean", "requests", "front"],
        "housekeeping": ["clean", "requests"],
        "manager": ["clean", "requests", "front", "manage"],
    ]

    static func can(_ me: Me?, _ right: String) -> Bool {
        guard let me else { return false }
        if me.role == "director" { return true }
        return (jobs[me.job ?? "front"] ?? jobs["front"]!).contains(right)
    }
}
