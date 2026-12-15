// Scanner du QR de la chambre, comme sur le site : le QR imprimé mène à https://<site>/r/<code>.
// L'app lit le code et ouvre la chambre directement. Utilise VisionKit (iPhone réel seulement :
// le simulateur n'a pas de caméra, le bouton n'y apparaît donc pas).
import SwiftUI
import VisionKit

struct QRScannerSheet: View {
    let found: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var wrong = false

    var body: some View {
        NavigationStack {
            QRScannerView { text in
                if let code = Self.roomCode(in: text) {
                    found(code)
                } else {
                    wrong = true
                }
            }
            .ignoresSafeArea()
            .overlay(alignment: .bottom) {
                Text(wrong ? t("notRoomQr") : t("scanHint"))
                    .font(.headline)
                    .padding()
                    .background(.thinMaterial, in: Capsule())
                    .padding(.bottom, 40)
            }
            .navigationTitle(t("scanQr"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(t("close")) { dismiss() } }
            }
        }
    }

    /// « https://…/r/HB5B6F2Y » → « HB5B6F2Y ». Accepte aussi le code seul.
    static func roomCode(in text: String) -> String? {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
        var candidate = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let range = candidate.range(of: "/r/") {
            candidate = String(candidate[range.upperBound...].prefix { $0 != "/" && $0 != "?" && $0 != "#" })
        }
        candidate = candidate.uppercased()
        guard candidate.count >= 6, candidate.count <= 12, candidate.unicodeScalars.allSatisfy(allowed.contains) else { return nil }
        return candidate
    }
}

struct QRScannerView: UIViewControllerRepresentable {
    let onScan: (String) -> Void

    @MainActor static var isAvailable: Bool {
        DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .fast,
            isHighlightingEnabled: true
        )
        vc.delegate = context.coordinator
        try? vc.startScanning()
        return vc
    }

    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onScan: onScan) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onScan: (String) -> Void
        private var last: String?

        init(onScan: @escaping (String) -> Void) { self.onScan = onScan }

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in addedItems {
                if case .barcode(let code) = item, let text = code.payloadStringValue, text != last {
                    last = text
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    onScan(text)
                    return
                }
            }
        }
    }
}
