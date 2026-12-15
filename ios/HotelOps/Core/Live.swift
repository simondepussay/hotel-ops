// Temps réel avec Azure Web PubSub, comme app/src/live.js.
// L'API donne une adresse WebSocket (GET hotels/{id}/live) qui permet seulement d'écouter le groupe de l'hôtel.
// Les signaux sont petits ({ type: 'room' }…) : l'app recharge alors ce qui a changé par l'API, qui vérifie les droits.
// Si le temps réel n'est pas configuré (`url` vaut null), l'écran se rafraîchit tout seul toutes les 15 secondes.
import Foundation

@MainActor
final class LiveConnection {
    private let hotelId: String
    private let onSignal: (LiveSignal) -> Void
    private var task: URLSessionWebSocketTask?
    private var loop: Task<Void, Never>?
    private var poll: Task<Void, Never>?
    private var delay: Double = 1
    private var stopped = false

    private(set) var connected = false

    init(hotelId: String, onSignal: @escaping (LiveSignal) -> Void) {
        self.hotelId = hotelId
        self.onSignal = onSignal
    }

    func start() {
        stopped = false
        guard loop == nil else { return }
        loop = Task { [weak self] in await self?.run() }
        // Filet de sécurité : sans WebSocket ouvert, on recharge régulièrement.
        if poll == nil {
            poll = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(15))
                    guard let self, !Task.isCancelled else { return }
                    if !self.connected { self.onSignal(LiveSignal(type: "poll", roomId: nil, roomNumber: nil, from: nil, new: nil, kind: nil)) }
                }
            }
        }
    }

    func stop() {
        stopped = true
        loop?.cancel()
        loop = nil
        poll?.cancel()
        poll = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        connected = false
    }

    /// Retour au premier plan : on recharge tout de suite et on rouvre le WebSocket s'il est fermé.
    func resume() {
        onSignal(LiveSignal(type: "connected", roomId: nil, roomNumber: nil, from: nil, new: nil, kind: nil))
        if !connected {
            loop?.cancel()
            loop = nil
            delay = 1
            start()
        }
    }

    private func run() async {
        while !stopped && !Task.isCancelled {
            var url: URL?
            do {
                let res: LiveResponse = try await API.shared.get("hotels/\(pathPart(hotelId))/live")
                guard let s = res.url else { return } // pas de temps réel : le sondage suffit
                url = URL(string: s)
            } catch {
                url = nil
            }
            if let url {
                await listen(url)
            }
            if stopped || Task.isCancelled { return }
            // Le jeton expire au bout de 2 h, ou le réseau coupe : on se reconnecte, de moins en moins vite.
            try? await Task.sleep(for: .seconds(delay))
            delay = min(delay * 2, 30)
        }
    }

    private func listen(_ url: URL) async {
        let ws = URLSession.shared.webSocketTask(with: url)
        task = ws
        ws.resume()
        defer {
            connected = false
            task = nil
        }
        // Un ping qui revient veut dire que la connexion est ouverte (Web PubSub n'envoie rien à l'ouverture).
        let open = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            ws.sendPing { error in c.resume(returning: error == nil) }
        }
        guard open, !Task.isCancelled else {
            ws.cancel(with: .goingAway, reason: nil)
            return
        }
        connected = true
        delay = 1
        // Des signaux ont pu être manqués pendant la coupure : on recharge.
        onSignal(LiveSignal(type: "connected", roomId: nil, roomNumber: nil, from: nil, new: nil, kind: nil))
        while !Task.isCancelled {
            do {
                let msg = try await ws.receive()
                let data: Data?
                switch msg {
                case .string(let s): data = s.data(using: .utf8)
                case .data(let d): data = d
                @unknown default: data = nil
                }
                if let data, let signal = try? JSONDecoder().decode(LiveSignal.self, from: data) {
                    onSignal(signal)
                }
            } catch {
                return
            }
        }
    }
}
