// Planning des installations réservables (bain privé, activité…) pour aujourd'hui et demain.
// La réception voit qui a réservé, réserve pour une chambre occupée (client qui appelle) et annule.
// Créer ou modifier une installation se fait sur le web.
import SwiftUI

struct BookingsView: View {
    let store: HotelStore
    @State private var dayIndex = 0
    @State private var slotChoice: Slot?
    @State private var roomPicker: Slot?

    struct Slot: Identifiable {
        var id: String { "\(facility.id)_\(start)" }
        let facility: Facility
        let date: String
        let start: Int
        let bookings: [Booking]
        let past: Bool
        var free: Int { max(0, facility.capacity - bookings.count) }
    }

    private var lang: String { Prefs.shared.lang.rawValue }

    var body: some View {
        List {
            if let p = store.planning, p.days.count > dayIndex {
                Picker("", selection: $dayIndex) {
                    Text(t("bkToday")).tag(0)
                    Text(t("bkTomorrow")).tag(1)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())

                if p.facilities.isEmpty {
                    Text(t("bkEmptyStaff")).foregroundStyle(.secondary)
                }
                let day = p.days[dayIndex]
                ForEach(p.facilities) { f in
                    Section {
                        ForEach(slots(f, day, p.now)) { slotRow($0) }
                    } header: {
                        Label(name(f), systemImage: Symbols.icon(f.icon))
                    } footer: {
                        Text("\(f.from)–\(f.to) · \(f.slotMin)\(t("min")) · \(t("bkPlaces", f.capacity))")
                    }
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .navigationTitle(t("tabBookings"))
        .refreshable { await store.loadPlanning() }
        .confirmationDialog(slotChoice.map { "\(name($0.facility)) \(Facility.hhmm($0.start))" } ?? "",
                            isPresented: .init(get: { slotChoice != nil }, set: { if !$0 { slotChoice = nil } }),
                            titleVisibility: .visible, presenting: slotChoice) { slot in
            if slot.free > 0 && !slot.past {
                Button(t("bkAdd")) { roomPicker = slot }
            }
            ForEach(slot.bookings) { b in
                Button(t("bkCancel", b.roomNumber), role: .destructive) {
                    Task { await store.cancelBooking(b) }
                }
            }
        }
        .sheet(item: $roomPicker) { slot in
            RoomPickerSheet(rooms: store.rooms.filter(\.occupied), title: "\(name(slot.facility)) \(Facility.hhmm(slot.start))") { room in
                roomPicker = nil
                Task { await store.book(facilityId: slot.facility.id, date: slot.date, start: Facility.hhmm(slot.start), roomId: room.id) }
            }
        }
    }

    private func name(_ f: Facility) -> String {
        (f.lang != lang ? f.tr[lang]?.title : nil) ?? f.name
    }

    private func slots(_ f: Facility, _ day: BookingDay, _ now: LocalNow) -> [Slot] {
        f.slots.map { s in
            let hhmm = Facility.hhmm(s)
            return Slot(facility: f, date: day.date, start: s,
                        bookings: day.bookings.filter { $0.facilityId == f.id && $0.start == hhmm },
                        past: day.date == now.date && s <= now.min)
        }
    }

    private func slotRow(_ slot: Slot) -> some View {
        Button {
            if !(slot.past && slot.bookings.isEmpty) { slotChoice = slot }
        } label: {
            HStack(alignment: .top) {
                Text("\(Facility.hhmm(slot.start))–\(Facility.hhmm(slot.start + slot.facility.slotMin))")
                    .font(.body.monospacedDigit())
                    .foregroundStyle(slot.past ? .secondary : .primary)
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    if !slot.bookings.isEmpty {
                        HStack(spacing: 4) {
                            ForEach(slot.bookings) { b in
                                Text(b.roomNumber)
                                    .font(.caption.bold().monospacedDigit())
                                    .padding(.horizontal, 6).padding(.vertical, 2)
                                    .background(Color.accentColor.opacity(b.by == "guest" ? 0.15 : 0.3), in: Capsule())
                                    .accessibilityLabel("\(t("roomN", b.roomNumber)), \(b.by == "guest" ? t("bkByGuest") : t("bkByStaff"))")
                            }
                        }
                    }
                    Text(slot.past ? t("bkPast") : slot.free == 0 ? t("bkFull") : t("bkFree", slot.free))
                        .font(.caption)
                        .foregroundStyle(slot.past ? Color.secondary : slot.free == 0 ? RoomStatus.todo.color : RoomStatus.done.color)
                }
            }
        }
        .foregroundStyle(.primary)
    }
}

/// Choix d'une chambre occupée (pour réserver au nom d'un client).
struct RoomPickerSheet: View {
    let rooms: [Room]
    let title: String
    let pick: (Room) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if rooms.isEmpty { Text(t("bkNoOccupied")).foregroundStyle(.secondary) }
                ForEach(rooms) { r in
                    Button { pick(r) } label: {
                        HStack {
                            Text(t("roomN", r.number)).font(.headline)
                            Spacer()
                            if let l = r.guestLang { Text(languageName(l)).foregroundStyle(.secondary) }
                        }
                    }
                    .foregroundStyle(.primary)
                }
            }
            .navigationTitle(t("bkChooseRoom"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    VStack {
                        Text(t("bkChooseRoom")).font(.headline)
                        Text(title).font(.caption).foregroundStyle(.secondary)
                    }
                }
                ToolbarItem(placement: .cancellationAction) { Button(t("cancel")) { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
