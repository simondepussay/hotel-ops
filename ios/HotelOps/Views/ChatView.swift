// Chat avec le client d'une chambre. Les messages sont traduits par l'API à l'envoi (Azure Translator) :
// chacun lit dans sa langue, avec un bouton « 原文 » pour voir le texte d'origine.
import SwiftUI

struct ChatView: View {
    let store: HotelStore
    let code: String
    let roomNumber: String

    @State private var messages: [ChatMessage] = []
    @State private var guestLang: String?
    @State private var original: Set<String> = []
    @State private var text = ""
    @State private var sending = false
    @State private var loaded = false

    private var lang: String { Prefs.shared.lang.rawValue }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 10) {
                    if loaded && messages.isEmpty {
                        Text(t("chatEmpty")).foregroundStyle(.secondary).padding(.top, 40)
                    }
                    ForEach(messages) { bubble($0) }
                }
                .padding()
            }
            .defaultScrollAnchor(.bottom)
            .onChange(of: messages.count) { _, _ in
                if let last = messages.last { withAnimation { proxy.scrollTo(last.id, anchor: .bottom) } }
            }
        }
        .safeAreaInset(edge: .bottom) { composer }
        // Plus de place pour écrire : la barre d'onglets se cache pendant le chat.
        .toolbar(.hidden, for: .tabBar)
        .navigationTitle(t("roomN", roomNumber))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let guestLang {
                ToolbarItem(placement: .topBarTrailing) {
                    Text(t("guestSpeaks", languageName(guestLang))).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .task { await load() }
        // Un signal « message » de cette chambre (ou une reconnexion) recharge le fil.
        .onChange(of: store.messageTick) { _, _ in
            if store.lastMessageRoomId == nil || store.lastMessageRoomId == store.rooms.first(where: { $0.code == code })?.id {
                Task { await load() }
            }
        }
    }

    private func load() async {
        do {
            let res: MessagesResponse = try await API.shared.get("r/\(pathPart(code))/messages")
            messages = res.messages
            guestLang = res.guestLang
        } catch is CancellationError {
        } catch {
            store.error = error.localizedDescription
        }
        loaded = true
    }

    private func send() async {
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else { return }
        sending = true
        defer { sending = false }
        do {
            let res: MessageResponse = try await API.shared.post("r/\(pathPart(code))/messages", ["text": body])
            text = ""
            if !messages.contains(where: { $0.id == res.message.id }) { messages.append(res.message) }
        } catch {
            store.error = error.localizedDescription
        }
    }

    private func bubble(_ m: ChatMessage) -> some View {
        let mine = m.from == "staff"
        let translated = m.lang != lang ? m.tr[lang] : nil
        let showOriginal = original.contains(m.id) || translated == nil
        return HStack {
            if mine { Spacer(minLength: 40) }
            VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                Text(mine ? (m.byName ?? "") : t("guestLabel"))
                    .font(.caption.bold())
                    .foregroundStyle(.secondary)
                Text(showOriginal ? m.text : translated ?? m.text)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(mine ? Color.accentColor : Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                    .foregroundStyle(mine ? .white : .primary)
                    .textSelection(.enabled)
                HStack(spacing: 8) {
                    Text(Fmt.time(m.at))
                    if translated != nil {
                        Button(showOriginal && original.contains(m.id) ? t("showTranslation") : t("showOriginal")) {
                            if original.contains(m.id) { original.remove(m.id) } else { original.insert(m.id) }
                        }
                        .font(.caption.bold())
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            if !mine { Spacer(minLength: 40) }
        }
        .id(m.id)
    }

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(t("chatPlaceholder"), text: $text, axis: .vertical)
                .lineLimit(1...5)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
            Button {
                Task { await send() }
            } label: {
                if sending {
                    ProgressView().frame(width: 36, height: 36)
                } else {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 34))
                }
            }
            .disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .accessibilityLabel(t("send"))
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.bar)
    }
}
