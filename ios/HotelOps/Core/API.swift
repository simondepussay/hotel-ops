// Client de l'API Hotel Ops : la même API que le site web (Azure Functions, dossier api/).
// Le jeton de connexion part dans l'en-tête `x-hotel-token`, exactement comme dans app/src/api.js :
// l'API n'a donc rien eu à changer pour l'iPhone.
import Foundation

/// Où se trouve l'API. En local, le simulateur iOS joint l'ordinateur sur localhost.
enum Server: String, CaseIterable, Identifiable {
    case production
    case local

    var id: String { rawValue }

    var baseURL: URL {
        switch self {
        case .production: URL(string: "https://orange-coast-0d9dde800.5.azurestaticapps.net/api/")!
        case .local: Self.localOverride ?? URL(string: "http://localhost:7071/api/")!
        }
    }

    /// En Debug seulement : autre API locale que le port 7071, pour tester une branche à côté du serveur habituel.
    /// `xcrun simctl spawn booted defaults write com.simondepussay.HotelOps localAPI http://localhost:7072/api/`
    private static var localOverride: URL? {
        #if DEBUG
        UserDefaults.standard.string(forKey: "localAPI").flatMap(URL.init(string:))
        #else
        nil
        #endif
    }

    /// Adresse du site web (pour les réglages qui restent sur le web : QR, carte, infos…).
    var webURL: URL {
        switch self {
        case .production: URL(string: "https://orange-coast-0d9dde800.5.azurestaticapps.net")!
        case .local: URL(string: "http://localhost:5180")!
        }
    }

    var label: String { self == .production ? t("serverProduction") : t("serverLocal") }
}

/// Erreur renvoyée par l'API ({ error: "code" }) ou erreur réseau (`network`).
struct APIError: LocalizedError {
    let status: Int
    let code: String

    var errorDescription: String? {
        let key = "err_" + code
        let text = t(key)
        return text == key ? t("err_server_error") : text
    }
}

@MainActor
final class API {
    static let shared = API()

    /// Appelé quand l'API répond « pas connecté » (compte supprimé, mot de passe changé…).
    var onLoggedOut: (() -> Void)?

    private let decoder = JSONDecoder()

    private var session: Session { Session.shared }

    func get<T: Decodable>(_ path: String, as: T.Type = T.self) async throws -> T {
        try await send(path, method: "GET", body: nil)
    }

    func post<T: Decodable>(_ path: String, _ body: [String: Any] = [:], as: T.Type = T.self) async throws -> T {
        try await send(path, method: "POST", body: body)
    }

    func patch<T: Decodable>(_ path: String, _ body: [String: Any], as: T.Type = T.self) async throws -> T {
        try await send(path, method: "PATCH", body: body)
    }

    func put<T: Decodable>(_ path: String, _ body: [String: Any], as: T.Type = T.self) async throws -> T {
        try await send(path, method: "PUT", body: body)
    }

    func delete(_ path: String) async throws {
        let _: Empty = try await send(path, method: "DELETE", body: nil)
    }

    /// Octets bruts (photos des pannes et des objets trouvés : jamais publiques, le jeton est nécessaire).
    func data(_ path: String) async throws -> Data {
        guard let url = URL(string: path, relativeTo: session.server.baseURL) else { throw APIError(status: 0, code: "bad_request") }
        var req = URLRequest(url: url, timeoutInterval: 20)
        if let token = session.token { req.setValue(token, forHTTPHeaderField: "x-hotel-token") }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw APIError(status: status, code: "not_found") }
        return data
    }

    /// Pour les routes dont on n'utilise pas la réponse ({ ok: true }).
    struct Empty: Decodable {}

    private func send<T: Decodable>(_ path: String, method: String, body: [String: Any]?) async throws -> T {
        guard let url = URL(string: path, relativeTo: session.server.baseURL) else {
            throw APIError(status: 0, code: "bad_request")
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        if let token = session.token { req.setValue(token, forHTTPHeaderField: "x-hotel-token") }
        if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body) }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch {
            if (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw APIError(status: 0, code: "network")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let code = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? "server_error"
            if status == 401 && code == "not_logged_in" { onLoggedOut?() }
            throw APIError(status: status, code: code)
        }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            #if DEBUG
            print("Décodage impossible pour \(path) : \(error)")
            #endif
            throw APIError(status: status, code: "server_error")
        }
    }
}

/// Code de la chambre dans un chemin d'API : les codes QR n'ont que A-Z et 2-9, mais on encode quand même.
func pathPart(_ s: String) -> String {
    s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? s
}
