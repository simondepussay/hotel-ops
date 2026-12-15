// Hotel Ops pour iPhone : l'app du staff et du director.
// La vue client (QR + code séjour) reste sur le web : le client n'a rien à installer.
import SwiftUI

@main
struct HotelOpsApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

struct RootView: View {
    @State private var session = Session.shared
    @State private var prefs = Prefs.shared

    var body: some View {
        Group {
            if let user = session.user, session.token != nil {
                if user.role == "staff", let hotelId = user.hotelId {
                    HotelView(hotelId: hotelId)
                } else if let hotelId = session.openHotelId {
                    HotelView(hotelId: hotelId)
                } else {
                    HotelsOverviewView()
                }
            } else {
                LoginView()
            }
        }
        // L'interface change de langue tout de suite, sans relancer l'app.
        .id(prefs.lang)
        .environment(\.locale, prefs.lang.locale)
        .onAppear {
            API.shared.onLoggedOut = { Session.shared.logout() }
        }
    }
}
