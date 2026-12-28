// Catalogue « ajouté à la note » (director et マネージャー) : produits que les clients commandent depuis leur chambre.
// Pas de paiement en ligne : la commande arrive comme une demande et s'ajoute à la note du séjour.
import SwiftUI

struct ProductsView: View {
    let store: HotelStore
    @State private var products: [Product]?
    @State private var editing: Product?
    @State private var adding = false
    @State private var deleting: Product?

    var body: some View {
        List {
            Section {
                if let products {
                    if products.isEmpty { Text(t("catalogEmpty")).foregroundStyle(.secondary) }
                    ForEach(products) { p in
                        Button { editing = p } label: { row(p) }
                            .foregroundStyle(.primary)
                            .swipeActions(edge: .trailing) {
                                Button(t("delete"), role: .destructive) { deleting = p }
                                Button(p.active ? t("productHide") : t("productShow")) {
                                    Task { await store.setProductActive(p, !p.active); await load() }
                                }
                                .tint(.gray)
                            }
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            } footer: {
                Text(t("catalogHelp"))
            }
        }
        .navigationTitle(t("catalog"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Label(t("productAdd"), systemImage: "plus") }
            }
        }
        .sheet(isPresented: $adding, onDismiss: { Task { await load() } }) { ProductForm(store: store, product: nil) }
        .sheet(item: $editing, onDismiss: { Task { await load() } }) { ProductForm(store: store, product: $0) }
        .confirmationDialog(t("productDeleteConfirm", deleting?.name ?? ""), isPresented: .init(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting) { p in
            Button(t("delete"), role: .destructive) { Task { await store.deleteProduct(p); await load() } }
        }
        .task(id: store.catalogTick) { await load() }
        .refreshable { await load() }
    }

    private func row(_ p: Product) -> some View {
        HStack(spacing: 12) {
            Image(systemName: Symbols.icon(p.icon)).frame(width: 28).foregroundStyle(Color.accentColor)
            VStack(alignment: .leading, spacing: 2) {
                Text(p.name).font(.headline)
                if !p.text.isEmpty { Text(p.text).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(Fmt.yen(p.price)).font(.headline.monospacedDigit())
                if !p.active { Text(t("productHidden")).font(.caption.bold()).foregroundStyle(.secondary) }
            }
        }
        .opacity(p.active ? 1 : 0.55)
    }

    private func load() async {
        if let list = await store.loadProducts() { products = list } else if products == nil { products = [] }
    }
}

struct ProductForm: View {
    let store: HotelStore
    let product: Product?
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var text = ""
    @State private var price = ""
    @State private var icon = "shop"
    @State private var busy = false

    private var priceValue: Int? { Int(price.trimmingCharacters(in: .whitespaces)) }
    private var valid: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty && (priceValue ?? -1) >= 0 }

    var body: some View {
        NavigationStack {
            Form {
                Section(t("productName")) { TextField(t("productNamePlaceholder"), text: $name) }
                Section(t("productText")) { TextField("", text: $text, axis: .vertical).lineLimit(1...4) }
                Section(t("productPrice")) {
                    TextField("500", text: $price).keyboardType(.numberPad)
                }
                Section(t("productIcon")) {
                    Picker(t("productIcon"), selection: $icon) {
                        ForEach(Product.icons, id: \.self) { Image(systemName: Symbols.icon($0)).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }
            }
            .navigationTitle(product == nil ? t("productAdd") : t("productEdit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(t("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(t("save")) {
                        busy = true
                        Task {
                            let ok = await store.saveProduct(product, name: name.trimmingCharacters(in: .whitespaces), text: text, price: priceValue ?? 0, icon: icon)
                            busy = false
                            if ok { dismiss() }
                        }
                    }
                    .disabled(!valid || busy)
                }
            }
            .disabled(busy)
            .onAppear {
                if let p = product { name = p.name; text = p.text; price = String(p.price); icon = p.icon }
            }
        }
    }
}
