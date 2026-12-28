// Photos des pannes et des objets trouvés : prise (appareil photo ou photothèque), réduction, affichage.
// Comme le site (app/src/photos.js) : la photo est réduite avant l'envoi (côté long 1280 px, JPEG ≈ 200 Ko)
// et envoyée en « data URL ». Elle n'est jamais publique : on la relit par l'API, avec le jeton.
import SwiftUI
import PhotosUI

enum PhotoData {
    /// Image réduite → « data:image/jpeg;base64,… », ce qu'attend l'API (lib/photos.js).
    static func dataURL(_ image: UIImage, maxSide: CGFloat = 1280) -> String? {
        let size = image.size
        let scale = min(1, maxSide / max(size.width, size.height))
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: target, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        guard let jpeg = small.jpegData(compressionQuality: 0.6) else { return nil }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
    }
}

/// Deux boutons : « 写真を撮る » (appareil photo, s'il y en a un) et la photothèque. Aperçu de la photo choisie.
struct PhotoField: View {
    @Binding var image: UIImage?
    @State private var item: PhotosPickerItem?
    @State private var camera = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let image {
                Image(uiImage: image)
                    .resizable().scaledToFill()
                    .frame(maxWidth: .infinity, maxHeight: 220)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(alignment: .topTrailing) {
                        Button { self.image = nil; item = nil } label: {
                            Image(systemName: "xmark.circle.fill").font(.title2).symbolRenderingMode(.palette)
                                .foregroundStyle(.white, .black.opacity(0.6))
                        }
                        .padding(6)
                        .accessibilityLabel(t("photoRemove"))
                    }
            }
            HStack(spacing: 10) {
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button { camera = true } label: {
                        Label(image == nil ? t("lostPhoto") : t("lostPhotoChange"), systemImage: "camera.fill").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
                PhotosPicker(selection: $item, matching: .images) {
                    Label(t("photoLibrary"), systemImage: "photo.on.rectangle").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
        }
        .onChange(of: item) { _, new in
            guard let new else { return }
            Task {
                if let data = try? await new.loadTransferable(type: Data.self), let img = UIImage(data: data) { image = img }
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker { image = $0 }.ignoresSafeArea()
        }
    }
}

/// Appareil photo d'iOS (UIImagePickerController) : il n'existe pas d'équivalent SwiftUI.
struct CameraPicker: UIViewControllerRepresentable {
    let onPick: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onPick(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

/// Photo enregistrée (panne, objet trouvé), relue par l'API avec le jeton. Un toucher l'affiche en grand.
struct RemotePhoto: View {
    let path: String
    var size: CGFloat = 64
    @State private var image: UIImage?
    @State private var failed = false
    @State private var big = false

    private static let cache = NSCache<NSString, UIImage>()

    var body: some View {
        Group {
            if let image {
                Button { big = true } label: {
                    Image(uiImage: image).resizable().scaledToFill()
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("photoOpen"))
            } else if failed {
                Image(systemName: "photo").foregroundStyle(.secondary)
            } else {
                ProgressView()
            }
        }
        .frame(width: size, height: size)
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .task(id: path) { await load() }
        .fullScreenCover(isPresented: $big) {
            ZStack(alignment: .topTrailing) {
                Color.black.ignoresSafeArea()
                if let image { Image(uiImage: image).resizable().scaledToFit().frame(maxWidth: .infinity, maxHeight: .infinity) }
                Button { big = false } label: {
                    Image(systemName: "xmark.circle.fill").font(.largeTitle).symbolRenderingMode(.palette).foregroundStyle(.white, .white.opacity(0.3))
                }
                .padding()
                .accessibilityLabel(t("close"))
            }
        }
    }

    private func load() async {
        if let cached = Self.cache.object(forKey: path as NSString) {
            image = cached
            return
        }
        do {
            let data = try await API.shared.data(path)
            if let img = UIImage(data: data) {
                Self.cache.setObject(img, forKey: path as NSString)
                image = img
            } else {
                failed = true
            }
        } catch {
            failed = true
        }
    }
}

/// Choix de la chambre (ou « お部屋以外 » avec un lieu libre), commun aux pannes et aux objets trouvés.
struct RoomOrPlaceFields: View {
    let rooms: [Room]
    @Binding var roomId: String
    @Binding var place: String
    let placePlaceholder: String

    var body: some View {
        Picker(t("lostRoom"), selection: $roomId) {
            Text(t("lostNoRoom")).tag("")
            ForEach(rooms) { Text(t("roomN", $0.number)).tag($0.id) }
        }
        if roomId.isEmpty {
            TextField(placePlaceholder, text: $place)
        }
    }
}

/// Nombre de jours depuis une date ISO (« 保管3日 », « 3日経過 »).
func daysSince(_ iso: String?) -> Int {
    guard let d = Fmt.date(iso) else { return 0 }
    return max(0, Int(Date.now.timeIntervalSince(d) / 86_400))
}
