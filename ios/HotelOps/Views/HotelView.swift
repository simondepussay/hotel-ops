// Un hôtel ouvert : les onglets dépendent du métier, comme sur le site (app/src/pages/hotel.js).
//   客室 : tout le monde      リクエスト : droit « requests »      予約 : droit « front »
//   統計 : droit « manage »   その他 : infos, équipe (director), réglages, compte
import SwiftUI

/// Ouvrir une chambre par son code QR (depuis la liste, la carte, une demande ou le scanner).
struct RoomRef: Hashable {
    let code: String
}

struct HotelView: View {
    let hotelId: String
    @State private var store: HotelStore
    @Environment(\.scenePhase) private var scenePhase

    init(hotelId: String) {
        self.hotelId = hotelId
        _store = State(initialValue: HotelStore(hotelId: hotelId))
    }

    var body: some View {
        Group {
            if store.detail != nil {
                tabs
            } else if let error = store.error {
                NavigationStack {
                    ContentUnavailableView {
                        Label(t("error"), systemImage: "wifi.exclamationmark")
                    } description: {
                        Text(error)
                    } actions: {
                        Button(t("retry")) { Task { await store.loadAll() } }
                        if Session.shared.isDirector {
                            Button(t("hotels")) { Session.shared.openHotelId = nil }
                        } else {
                            Button(t("logout"), role: .destructive) { Session.shared.logout() }
                        }
                    }
                }
            } else {
                ProgressView()
            }
        }
        .overlay(alignment: .top) {
            if let banner = store.banner {
                Label(banner, systemImage: "bell.badge.fill")
                    .font(.subheadline.bold())
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.orange, in: Capsule())
                    .foregroundStyle(.white)
                    .shadow(radius: 6)
                    .padding(.top, 4)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .onTapGesture { store.banner = nil }
            }
        }
        .animation(.spring, value: store.banner)
        .task {
            await store.loadAll()
            store.startLive()
        }
        .onDisappear { store.stopLive() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { store.resumeLive() }
        }
    }

    private var tabs: some View {
        TabView {
            RoomsTab(store: store)
                .tabItem { Label(t("tabRooms"), systemImage: "square.grid.2x2") }
                .badge(store.can("front") ? store.unreadCount : 0)

            if store.can("requests") {
                NavigationStack { RequestsView(store: store) }
                    .tabItem { Label(t("tabRequests"), systemImage: "tray.full") }
                    .badge(store.openRequestCount)
            }
            if store.can("front") {
                NavigationStack { BookingsView(store: store) }
                    .tabItem { Label(t("tabBookings"), systemImage: "calendar") }
            }
            if store.can("manage") {
                NavigationStack { StatsView(store: store) }
                    .tabItem { Label(t("tabStats"), systemImage: "chart.bar") }
            }
            NavigationStack { MoreView(store: store) }
                .tabItem { Label(t("tabMore"), systemImage: "ellipsis.circle") }
                .badge(store.openRepairCount)
        }
        .alert(t("error"), isPresented: .init(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("OK") { store.error = nil }
        } message: {
            Text(store.error ?? "")
        }
    }
}
