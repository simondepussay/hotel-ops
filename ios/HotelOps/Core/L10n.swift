// Textes de l'interface staff / director, en 日本語 (par défaut), English et Français,
// comme le site (app/src/i18n/staff.js). Les mots sont repris du site pour que le staff s'y retrouve.
import Foundation
import Observation

enum Lang: String, CaseIterable, Identifiable {
    case ja, en, fr

    var id: String { rawValue }

    var label: String {
        switch self {
        case .ja: "日本語"
        case .en: "English"
        case .fr: "Français"
        }
    }

    var locale: Locale { Locale(identifier: rawValue) }

    /// Comme le site : le japonais, sauf si l'iPhone est réglé en français ou en anglais.
    static var device: Lang {
        let first = Locale.preferredLanguages.first ?? "ja"
        if first.hasPrefix("fr") { return .fr }
        if first.hasPrefix("en") { return .en }
        return .ja
    }
}

@Observable
final class Prefs {
    static let shared = Prefs()

    var lang: Lang {
        didSet { UserDefaults.standard.set(lang.rawValue, forKey: "lang") }
    }

    private init() {
        lang = Lang(rawValue: UserDefaults.standard.string(forKey: "lang") ?? "") ?? .device
    }
}

/// Texte traduit. `{n}` dans le texte est remplacé par `n`.
func t(_ key: String, _ n: CustomStringConvertible? = nil) -> String {
    let lang = Prefs.shared.lang
    guard let row = strings[key] else { return key }
    let i = lang == .ja ? 0 : lang == .en ? 1 : 2
    let s = row[i]
    if let n { return s.replacingOccurrences(of: "{n}", with: n.description) }
    return s
}

private let strings: [String: [String]] = [
    // Connexion
    "appName": ["Hotel Ops", "Hotel Ops", "Hotel Ops"],
    "login": ["ログイン", "Log in", "Se connecter"],
    "logout": ["ログアウト", "Log out", "Déconnexion"],
    "logoutConfirm": ["ログアウトしますか？", "Log out?", "Se déconnecter ?"],
    "username": ["ユーザーID", "Username", "Identifiant"],
    "password": ["パスワード", "Password", "Mot de passe"],
    "server": ["接続先", "Server", "Serveur"],
    "serverProduction": ["本番", "Production", "Production"],
    "serverLocal": ["ローカル（開発用）", "Local (development)", "Local (développement)"],
    "loginLead": ["スタッフ・管理者用アプリ", "For staff and managers", "Pour le staff et le director"],
    "guestOnWeb": [
        "お客様は客室のQRコードから、Webでご利用いただけます。",
        "Guests use the room's QR code, on the web.",
        "Les clients passent par le QR de la chambre, sur le web.",
    ],
    "noAccount": [
        "管理者アカウントの作成はWeb版で行います。",
        "Manager accounts are created on the web.",
        "Le compte director se crée sur le web.",
    ],

    // Hôtels (director)
    "myHotels": ["マイホテル", "My hotels", "Mes hôtels"],
    "hotels": ["ホテル一覧", "Hotels", "Hôtels"],
    "allHotels": ["全ホテル", "All hotels", "Tous les hôtels"],
    "noHotels": [
        "ホテルがまだありません。Web版で作成してください。",
        "No hotel yet. Create one on the web.",
        "Pas encore d'hôtel. Créez-le sur le web.",
    ],
    "roomsLeft": ["残り{n}室", "{n} left", "{n} restantes"],
    "occupiedN": ["滞在中 {n}", "{n} occupied", "{n} occupées"],
    "cleaningN": ["清掃中 {n}", "{n} cleaning", "{n} en cours"],
    "openRequestsN": ["未対応のリクエスト {n}", "{n} open requests", "{n} demandes à traiter"],
    "unreadN": ["未読メッセージ {n}", "{n} unread messages", "{n} messages non lus"],
    "cleanedRooms": ["室 清掃済", "clean", "faites"],
    "allDone": ["すべて清掃済", "All clean", "Tout est fait"],

    // Onglets
    "tabRooms": ["客室", "Rooms", "Chambres"],
    "tabRequests": ["リクエスト", "Requests", "Demandes"],
    "tabBookings": ["予約", "Bookings", "Réservations"],
    "tabStats": ["統計", "Stats", "Stats"],
    "tabMore": ["その他", "More", "Plus"],
    "tabInfo": ["案内", "Hotel info", "Infos"],
    "tabTeam": ["スタッフ", "Team", "Équipe"],

    // Chambres
    "all": ["すべて", "All", "Toutes"],
    "todo": ["未清掃", "To clean", "À faire"],
    "cleaning": ["清掃中", "Cleaning", "En cours"],
    "done": ["清掃済", "Clean", "Faite"],
    "occupied": ["滞在中", "Occupied", "Occupée"],
    "room": ["客室", "Room", "Chambre"],
    "roomN": ["{n}号室", "Room {n}", "Chambre {n}"],
    "floorLabel": ["{n}階", "Floor {n}", "Étage {n}"],
    "noFloor": ["階なし", "No floor", "Sans étage"],
    "viewList": ["一覧", "List", "Liste"],
    "viewMap": ["マップ", "Map", "Carte"],
    "noRooms": [
        "客室がまだありません。Web版の「設定」から追加してください。",
        "No rooms yet. Add them on the web, in Settings.",
        "Pas encore de chambre. Ajoutez-les sur le web, dans Réglages.",
    ],
    "noRoomsFilter": ["この条件の客室はありません。", "No room matches.", "Aucune chambre."],
    "noMap": [
        "まだマップがありません。Web版の「マップ」で作れます。",
        "No map yet. Draw it on the web, in Map.",
        "Pas encore de carte. Elle se dessine sur le web, onglet Carte.",
    ],
    "mapNotPlaced": ["マップにない客室：", "Not on the map:", "Pas sur la carte :"],
    "start": ["開始", "Start", "Démarrer"],
    "finish": ["完了", "Done", "Terminé"],
    "startCleaning": ["清掃を開始", "Start cleaning", "Commencer le ménage"],
    "finishCleaning": ["清掃を終了", "Finish cleaning", "Terminer le ménage"],
    "finishHow": ["終わったら、難しさを押してください", "When finished, tap how it went", "Une fois fini, touchez la difficulté"],
    "markDone": ["清掃完了にする", "Mark as clean", "Marquer comme faite"],
    "markTodo": ["未清掃に戻す", "Back to “to clean”", "Remettre à faire"],
    "easy": ["かんたん", "Easy", "Facile"],
    "normal": ["ふつう", "Normal", "Normal"],
    "hard": ["たいへん", "Hard", "Difficile"],
    "elapsed": ["経過時間", "Elapsed", "Temps écoulé"],
    "lastCleaned": ["前回の清掃", "Last cleaned", "Dernier ménage"],
    "never": ["未実施", "Never", "Jamais"],
    "byName": ["担当 {n}", "by {n}", "par {n}"],
    "timingOn": ["計測モード", "Timing mode", "Mode chronométré"],

    // Séjour
    "stayPin": ["お客様に伝える滞在コード", "Stay code to give the guest", "Code séjour à donner au client"],
    "checkin": ["チェックイン", "Check-in", "Arrivée client"],
    "checkout": ["チェックアウト", "Check-out", "Départ"],
    "confirmCheckout": [
        "チェックアウトしますか？滞在コードは使えなくなります。",
        "Check out? The stay code will stop working.",
        "Confirmer le départ ? Le code séjour ne marchera plus.",
    ],
    "noStay": ["滞在なし", "No guest", "Pas de client"],
    "roomOccupied": ["お客様が滞在中です", "A guest is staying here", "Un client séjourne ici"],

    // Commentaires et historique
    "addComment": ["コメントを追加", "Add a comment", "Ajouter un commentaire"],
    "catCleaning": ["清掃", "Cleaning", "Ménage"],
    "catConsumption": ["消費", "Consumption", "Consommation"],
    "catRoom": ["客室", "Room", "Chambre"],
    "commentPlaceholder": ["ここに入力…", "Type here…", "Écrire ici…"],
    "send": ["送信", "Send", "Envoyer"],
    "history": ["履歴", "History", "Historique"],
    "noHistory": ["まだ何もありません。", "Nothing yet.", "Rien pour l'instant."],
    "ev_cleaning_start": ["清掃開始", "Cleaning started", "Ménage commencé"],
    "ev_cleaning_done": ["清掃終了", "Cleaning finished", "Ménage terminé"],
    "ev_status_todo": ["未清掃に戻した", "Set back to “to clean”", "Remise à faire"],
    "ev_checkin": ["チェックイン", "Check-in", "Arrivée client"],
    "ev_checkout": ["チェックアウト", "Check-out", "Départ"],
    "ev_inspect_ok": ["点検OK", "Inspection approved", "Contrôle validé"],
    "ev_inspect_redo": ["点検：やり直し", "Inspection: redo", "Contrôle : à refaire"],

    // Contrôle après le ménage (点検)
    "inspect": ["点検待ち", "To inspect", "À contrôler"],
    "inspected": ["点検済", "Inspected", "Contrôlée"],
    "inspectTitle": ["点検", "Inspection", "Contrôle"],
    "inspectWaiting": ["清掃済です。点検を待っています。", "Cleaned. Waiting for inspection.", "Ménage fait. En attente du contrôle."],
    "inspectOk": ["点検OK", "Approve", "Valider"],
    "inspectRedo": ["やり直し", "Redo", "À refaire"],
    "inspectRedoPlaceholder": ["やり直しの理由（必須）：例）浴室に髪の毛、タオル不足", "Reason (required): e.g. hair in the bathroom, missing towels", "Raison (obligatoire) : ex. cheveux dans la salle de bain, serviettes manquantes"],
    "redoNote": ["やり直し", "Redo", "À refaire"],

    // Pannes : chambre hors service
    "oos": ["使用不可", "Out of service", "Hors service"],
    "outOfServiceLong": ["このお部屋は使用不可です（修理中）", "This room is out of service (repair)", "Cette chambre est hors service (panne)"],
    "oosArrival": ["到着予定あり：部屋替えを", "Arrival planned: change room", "Arrivée prévue : changer de chambre"],

    // Arrivées et départs du jour (import CSV)
    "today": ["本日", "Today", "Aujourd'hui"],
    "planArrivals": ["到着", "Arrivals", "Arrivées"],
    "planDepartures": ["出発", "Departures", "Départs"],
    "planArriveToday": ["本日到着", "Arriving today", "Arrivée aujourd'hui"],
    "planDepartToday": ["本日出発", "Departing today", "Départ aujourd'hui"],
    "planStaying": ["連泊中", "Staying guest", "Client qui reste"],
    "planArriveShort": ["着", "Arr", "Arr."],
    "planDepartShort": ["発", "Dep", "Dép."],
    "planGuests": ["{n}名", "{n} pax", "{n} pers."],
    "planTitle": ["本日の予定", "Today's plan", "Prévu aujourd'hui"],
    "planDates": ["日程", "Dates", "Dates"],
    "planNote": ["備考", "Note", "Remarque"],

    // Pannes (修理) et objets trouvés (忘れ物)
    "tabRepairs": ["修理", "Repairs", "Pannes"],
    "repairAdd": ["不具合を報告", "Report a problem", "Signaler une panne"],
    "repairText": ["どこが、どう壊れていますか", "What is broken?", "Qu’est-ce qui est cassé ?"],
    "repairTextPlaceholder": ["例：エアコンが冷えない、シャワーのお湯が出ない", "E.g. the AC is not cooling, no hot water in the shower", "Ex. : la clim ne refroidit pas, pas d’eau chaude à la douche"],
    "repairPlacePlaceholder": ["例：2階廊下、大浴場", "E.g. 2F corridor, large bath", "Ex. : couloir du 2e, bain commun"],
    "repairSave": ["報告する", "Report", "Signaler"],
    "repairOos": ["このお部屋は使用不可", "This room is out of service", "Cette chambre est hors service"],
    "repairOosHelp": ["修理済になるまで、客室一覧に「使用不可」と表示します。", "Until it is repaired, the room list shows “out of service”.", "Jusqu’à la réparation, la liste des chambres affiche « hors service »."],
    "repairFromRequest": ["お客様の「不具合」リクエストから作成します。", "Created from a guest’s “problem” request.", "Créée à partir de la demande « problème » d’un client."],
    "repairFromRequestBtn": ["修理に登録", "Create a repair", "Créer une panne"],
    "repairNote": ["メモ（任意）：業者に連絡済、部品待ち など", "Note (optional): contractor called, part ordered…", "Note (facultatif) : artisan appelé, pièce commandée…"],
    "repair_open": ["未対応", "To do", "À traiter"],
    "repair_doing": ["対応中", "In progress", "En cours"],
    "repair_done": ["修理済", "Repaired", "Réparé"],
    "repairTo_open": ["未対応に戻す", "Reopen", "Rouvrir"],
    "repairTo_doing": ["対応中にする", "Mark in progress", "Passer en cours"],
    "repairTo_done": ["修理済にする", "Mark repaired", "Marquer réparé"],
    "repairOosOn": ["使用不可にする", "Set out of service", "Mettre hors service"],
    "repairOosOff": ["使用可能に戻す", "Back in service", "Remettre en service"],
    "repairDeleteConfirm": ["この報告を削除しますか？写真も削除されます。", "Delete this report? The photo is deleted too.", "Supprimer ce signalement ? La photo sera supprimée aussi."],
    "repairGuest": ["お客様から", "From a guest", "Signalé par un client"],
    "repairBy": ["報告者", "Reported by", "Signalé par"],
    "repairDays": ["{n}日経過", "{n} days open", "depuis {n} j"],
    "repairOpenList": ["未修理", "To repair", "À réparer"],
    "repairEmpty": ["未修理の不具合はありません。", "Nothing to repair.", "Aucune panne à réparer."],
    "repairEmptyDone": ["修理済の記録はまだありません。", "No repairs recorded yet.", "Aucune réparation enregistrée."],
    "repairReport": ["このお部屋の不具合を報告", "Report a problem in this room", "Signaler une panne dans cette chambre"],
    "tabLost": ["忘れ物", "Lost & found", "Objets trouvés"],
    "lostAdd": ["忘れ物を登録", "Log an item", "Enregistrer un objet"],
    "lostPhoto": ["写真を撮る", "Take a photo", "Prendre une photo"],
    "lostPhotoChange": ["写真を変更", "Change photo", "Changer la photo"],
    "photoLibrary": ["写真を選ぶ", "Choose a photo", "Choisir une photo"],
    "photoRemove": ["写真を外す", "Remove photo", "Retirer la photo"],
    "photoOpen": ["写真を拡大", "Enlarge photo", "Agrandir la photo"],
    "lostText": ["何が見つかりましたか？", "What did you find?", "Qu’avez-vous trouvé ?"],
    "lostTextPlaceholder": ["例：黒いスマホ充電器", "e.g. black phone charger", "ex. chargeur de téléphone noir"],
    "lostRoom": ["お部屋", "Room", "Chambre"],
    "lostNoRoom": ["お部屋以外", "Not in a room", "Hors chambre"],
    "lostPlacePlaceholder": ["例：ロビー、大浴場", "e.g. lobby, large bath", "ex. hall, grand bain"],
    "lostSave": ["登録", "Save", "Enregistrer"],
    "lostStored": ["保管中", "Stored", "En stock"],
    "lostClosed": ["対応済み", "Closed", "Traités"],
    "lost_returned": ["返却済", "Returned", "Rendu"],
    "lost_police": ["警察へ届出", "Handed to police", "Remis à la police"],
    "lost_disposed": ["処分", "Disposed", "Jeté"],
    "lostNote": ["メモ（任意）：例）郵送・着払い", "Note (optional): e.g. sent by post", "Note (facultative) : ex. envoyé par la poste"],
    "lostReopen": ["保管中に戻す", "Back to stored", "Remettre en stock"],
    "lostDelete": ["削除", "Delete", "Supprimer"],
    "lostDeleteConfirm": ["この記録を削除しますか？写真も消えます。", "Delete this record? The photo will be deleted too.", "Supprimer cette fiche ? La photo sera effacée aussi."],
    "lostDays": ["保管{n}日", "Stored for {n} d", "En stock depuis {n} j"],
    "lostEmpty": ["保管中の忘れ物はありません", "No items stored", "Aucun objet en stock"],
    "lostEmptyClosed": ["対応済みの忘れ物はありません", "No closed items", "Aucun objet traité"],
    "lostFoundBy": ["発見", "Found by", "Trouvé par"],
    "err_photo_too_big": ["写真が大きすぎます", "Photo too large", "Photo trop lourde"],
    "err_bad_photo": ["写真を読み込めませんでした", "The photo could not be read", "Photo illisible"],

    // Annonce d'urgence
    "alertSend": ["緊急アナウンス", "Emergency announcement", "Annonce d’urgence"],
    "alertSendLead": ["お客様全員の画面に、それぞれの言語ですぐ表示されます。定型文は11言語で用意済みです。", "Shown at once on every guest’s screen, in their language. The standard texts are already written in all 11 languages.", "S’affiche tout de suite sur l’écran de tous les clients, dans leur langue. Les textes types sont déjà écrits dans les 11 langues."],
    "alertKind": ["種類", "Type", "Type"],
    "alertTemplate": ["お客様に表示される定型文", "Standard text shown to guests", "Texte type montré aux clients"],
    "alertExtra": ["追加メッセージ（任意）：集合場所、復旧の見込みなど", "Additional message (optional): assembly point, expected duration…", "Message ajouté (facultatif) : point de rassemblement, durée prévue…"],
    "alertExtraNeeded": ["「その他」はメッセージが必要です", "“Other” needs a message", "« Autre » demande un message"],
    "alertDo": ["全員に送信", "Send to all", "Envoyer à tous"],
    "alertConfirm": ["お客様全員にこのアナウンスを送信しますか？", "Send this announcement to all guests?", "Envoyer cette annonce à tous les clients ?"],
    "alertActive": ["緊急アナウンス中", "Emergency announcement active", "Annonce d’urgence en cours"],
    "alertEnd": ["終了する", "End", "Terminer"],
    "alertEndConfirm": ["アナウンスを終了しますか？お客様の画面から消えます。", "End the announcement? It disappears from guests’ screens.", "Terminer l’annonce ? Elle disparaît de l’écran des clients."],
    "alertK_earthquake": ["地震", "Earthquake", "Séisme"],
    "alertK_fire": ["火災", "Fire", "Incendie"],
    "alertK_evacuate": ["避難", "Evacuation", "Évacuation"],
    "alertK_outage": ["停電・断水", "Outage", "Coupure"],
    "alertK_other": ["その他", "Other", "Autre"],
    "alertB_earthquake": ["地震が発生しました。頭を守り、揺れが収まるまで落ち着いて待ってください。エレベーターは使わないでください。スタッフの案内に従ってください。", "An earthquake has occurred. Protect your head and stay calm until the shaking stops. Do not use the elevators. Follow the staff’s instructions.", "Un séisme a eu lieu. Protégez votre tête et restez calme jusqu’à la fin des secousses. N’utilisez pas les ascenseurs. Suivez les consignes du personnel."],
    "alertB_fire": ["火災が発生しました。エレベーターを使わず、非常口と階段から避難してください。煙を吸わないよう、姿勢を低くしてください。", "A fire has broken out. Do not use the elevators. Evacuate by the emergency exits and stairs. Stay low to avoid the smoke.", "Un incendie s’est déclaré. N’utilisez pas les ascenseurs. Évacuez par les sorties de secours et les escaliers. Restez bas pour éviter la fumée."],
    "alertB_evacuate": ["エレベーターは使わず、階段で建物の外の集合場所へ向かってください。スタッフの案内に従ってください。", "Do not use the elevators: take the stairs to the assembly point outside the building. Follow the staff’s instructions.", "N’utilisez pas les ascenseurs : prenez les escaliers jusqu’au point de rassemblement à l’extérieur. Suivez les consignes du personnel."],
    "alertB_outage": ["停電または断水が発生しています。お部屋でお待ちください。復旧したらお知らせします。", "There is a power or water outage. Please wait in your room. We will let you know when it is restored.", "Il y a une coupure d’électricité ou d’eau. Restez dans votre chambre. Nous vous préviendrons quand elle sera rétablie."],
    "avgTime": ["平均時間", "Average time", "Temps moyen"],

    // Chat
    "chat": ["チャット", "Chat", "Chat"],
    "chatEmpty": ["まだメッセージはありません。", "No messages yet.", "Pas encore de message."],
    "chatPlaceholder": ["返信を入力…（自動で翻訳）", "Reply… (translated automatically)", "Répondre… (traduit automatiquement)"],
    "showOriginal": ["原文", "Original", "Original"],
    "showTranslation": ["翻訳", "Translation", "Traduction"],
    "guestLabel": ["お客様", "Guest", "Client"],
    "guestSpeaks": ["お客様の言語：{n}", "Guest's language: {n}", "Langue du client : {n}"],

    // Demandes
    "openRequests": ["未対応", "Open", "À traiter"],
    "doneRequests": ["対応済み", "Done", "Traitées"],
    "requestDone": ["対応済みにする", "Mark as done", "Marquer traitée"],
    "reopen": ["未対応に戻す", "Reopen", "Rouvrir"],
    "noRequests": ["リクエストはありません。", "No requests.", "Aucune demande."],
    "kind_towels": ["タオル", "Towels", "Serviettes"],
    "kind_cleaning": ["清掃", "Cleaning", "Ménage"],
    "kind_amenities": ["アメニティ", "Amenities", "Produits"],
    "kind_problem": ["不具合", "Problem", "Problème"],
    "kind_other": ["その他", "Other", "Autre"],
    "kind_order": ["ご注文", "Order", "Commande"],

    // Commandes du catalogue (« ajoutées à la note »)
    "orderTotal": ["合計", "Total", "Total"],
    "orderCancelled": ["取消済", "Cancelled", "Annulée"],
    "orderCancel": ["注文を取り消す", "Cancel order", "Annuler la commande"],
    "orderCancelConfirm": ["この注文を取り消しますか？お部屋付けの明細からも外れます。", "Cancel this order? It will also be removed from the room bill.", "Annuler cette commande ? Elle sortira aussi de la note de la chambre."],
    "bill": ["お部屋付けの明細", "Room bill", "Note de la chambre"],
    "billTotal": ["合計（未精算）", "Total to collect", "Total à encaisser"],
    "billHelp": ["チェックアウトの際に、お客様から精算してください。", "Paid by the guest at check-out.", "À régler par le client au départ."],
    "catalog": ["お部屋付けの商品", "Room-bill catalogue", "Catalogue « sur la note »"],
    "catalogHelp": ["飲み物・軽食・おみやげ・有料サービスなど。お客様はお部屋から注文でき、代金はお部屋付けになります（オンライン決済はありません）。商品名と説明は自動で翻訳されます。", "Drinks, snacks, souvenirs, paid services… Guests order from their room and the amount is added to their bill (no online payment). Names and descriptions are translated automatically.", "Boissons, en-cas, souvenirs, services payants… Le client commande depuis sa chambre et le montant est ajouté à sa note (pas de paiement en ligne). Nom et description sont traduits automatiquement."],
    "catalogEmpty": ["まだ商品がありません。", "No products yet.", "Aucun produit pour l’instant."],
    "productName": ["商品名", "Name", "Nom"],
    "productNamePlaceholder": ["例：生ビール（中）", "e.g. 生ビール（中）", "ex. 生ビール（中）"],
    "productText": ["説明（任意）", "Description (optional)", "Description (facultatif)"],
    "productPrice": ["価格（円・税込）", "Price (yen, tax incl.)", "Prix (yens TTC)"],
    "productIcon": ["アイコン", "Icon", "Icône"],
    "productAdd": ["商品を追加", "Add a product", "Ajouter un produit"],
    "productEdit": ["商品を編集", "Edit product", "Modifier le produit"],
    "productHidden": ["非表示", "Hidden", "Masqué"],
    "productHide": ["非表示にする", "Hide", "Masquer"],
    "productShow": ["表示する", "Show", "Montrer"],
    "productDeleteConfirm": ["「{n}」を削除しますか？過去の注文には影響しません。", "Delete “{n}”? Past orders are not affected.", "Supprimer « {n} » ? Les commandes passées ne changent pas."],
    "ordersStats": ["お部屋付けの売上", "Room-bill sales", "Ventes « sur la note »"],
    "ordersCount": ["注文 {n} 件", "{n} orders", "{n} commandes"],
    "err_bad_price": ["価格を確認してください", "Check the price", "Vérifiez le prix"],
    "err_too_many_products": ["商品は40件までです", "40 products at most", "40 produits au maximum"],

    // Affluence
    "crowdTitle": ["混雑状況", "How busy", "Affluence"],
    "crowdHelp": ["通りがかりにタップするだけ。お客様のページに表示されます（3時間たつと「情報なし」）。", "Just tap it as you walk past. Guests see it on their page (after 3 h: “no information”).", "Un appui en passant devant suffit. Les clients le voient sur leur page (au bout de 3 h : « pas d’information »)."],
    "crowdNone": ["まだ入力されていません", "Not set yet", "Pas encore indiqué"],
    "crowd_bath": ["大浴場", "Large bath", "Bain commun"],
    "crowd_bath_m": ["大浴場（男湯）", "Large bath (men)", "Bain commun (hommes)"],
    "crowd_bath_f": ["大浴場（女湯）", "Large bath (women)", "Bain commun (femmes)"],
    "crowd_outdoor": ["露天風呂", "Outdoor bath", "Bain en plein air"],
    "crowd_sauna": ["サウナ", "Sauna", "Sauna"],
    "crowd_laundry": ["ランドリー", "Laundry", "Laverie"],
    "crowd_breakfast": ["朝食会場", "Breakfast room", "Salle du petit-déjeuner"],
    "crowdS_free": ["空き", "Quiet", "Libre"],
    "crowdS_some": ["やや混雑", "A little busy", "Un peu de monde"],
    "crowdS_busy": ["混雑", "Busy", "Plein"],
    "crowdS_closed": ["休止中", "Closed", "Fermé"],

    // Statistiques : demandes et enquête
    "statsCleaning": ["清掃", "Housekeeping", "Ménage"],
    "statsRequests": ["リクエスト", "Requests", "Demandes"],
    "statsSurvey": ["アンケート", "Survey", "Enquête"],
    "rqTotal": ["リクエスト", "Requests", "Demandes"],
    "rqOpen": ["対応待ち（現在）", "Waiting (now)", "En attente (maintenant)"],
    "rqAvg": ["平均対応時間", "Average response time", "Temps de réponse moyen"],
    "rqMedian": ["中央値 {n}", "median {n}", "médiane {n}"],
    "rqWithin15": ["15分以内", "Within 15 min", "En 15 min"],
    "rqNone": ["この期間のリクエストはありません。", "No requests in this period.", "Aucune demande sur cette période."],
    "rqPerDay": ["日別のリクエスト", "Requests per day", "Demandes par jour"],
    "rqByHour": ["時間帯", "By hour", "Par heure"],
    "rqByKind": ["種類", "By type", "Par type"],
    "rqByLang": ["お客様の言語", "Guest language", "Langue des clients"],
    "rqByRoom": ["リクエストの多い部屋", "Rooms with the most requests", "Chambres qui demandent le plus"],
    "svTotal": ["回答数", "Answers", "Réponses"],
    "svOverall": ["総合", "Overall", "Séjour"],
    "svClean": ["清潔さ", "Cleanliness", "Propreté"],
    "svStaff": ["スタッフ", "Staff", "Accueil"],
    "svStars": ["総合評価の内訳", "Overall ratings", "Notes du séjour"],
    "svComments": ["コメント", "Comments", "Commentaires"],
    "svShowAll": ["すべての回答を表示", "Show all answers", "Voir toutes les réponses"],
    "svShowComments": ["コメントだけ表示", "Show comments only", "Voir les commentaires"],
    "svNoComment": ["この期間のコメントはまだありません。", "No comments in this period yet.", "Aucun commentaire sur cette période."],
    "svNone": ["この期間の回答はまだありません。", "No answers in this period yet.", "Aucune réponse sur cette période."],
    "svOff": ["アンケートは今オフです。Webの設定でオンにできます。", "The survey is off. Turn it on in the web settings.", "L’enquête est désactivée. Elle s’active dans les réglages du site."],
    "svDeleteConfirm": ["この回答を削除しますか？元に戻せません。", "Delete this answer? This cannot be undone.", "Supprimer cette réponse ? C’est définitif."],

    // Réservations
    "bkToday": ["今日", "Today", "Aujourd'hui"],
    "bkTomorrow": ["明日", "Tomorrow", "Demain"],
    "bkFree": ["空き{n}", "{n} free", "{n} libre(s)"],
    "bkPlaces": ["定員{n}名", "{n} places", "{n} places"],
    "bkFull": ["満席", "Full", "Complet"],
    "bkPast": ["終了", "Past", "Passé"],
    "bkAdd": ["予約を入れる", "Add a booking", "Réserver"],
    "bkChooseRoom": ["客室を選択", "Choose a room", "Choisir une chambre"],
    "bkNoOccupied": ["滞在中の客室がありません。", "No occupied room.", "Aucune chambre occupée."],
    "bkCancel": ["{n}号室の予約を取り消す", "Cancel room {n}'s booking", "Annuler la réservation de la {n}"],
    "bkEmptyStaff": ["まだ予約できる施設がありません。", "No bookable facility yet.", "Pas encore d'installation réservable."],
    "bkByGuest": ["お客様が予約", "booked by the guest", "réservé par le client"],
    "bkByStaff": ["スタッフが予約", "booked by staff", "réservé par le staff"],

    // Infos
    "infoStaffLead": ["お客様に表示されている館内案内です。", "Hotel info shown to guests.", "Les infos que voient les clients."],
    "infoEmptyStaff": ["まだ案内はありません。", "No info yet.", "Pas encore d'info."],

    // Statistiques
    "roomsDone": ["清掃した客室", "Rooms cleaned", "Chambres faites"],
    "perDay": ["日別", "Per day", "Par jour"],
    "perStaff": ["スタッフ別", "Per employee", "Par employé"],
    "perRoom": ["客室別（時間の長い順）", "Per room (longest first)", "Par chambre (les plus longues d'abord)"],
    "timedHint": [
        "時間は計測モードがオンのときだけ記録されます。",
        "Times are only recorded when timing mode is on.",
        "Les temps ne sont mesurés qu'en mode chronométré.",
    ],
    "noStats": ["この期間の清掃記録はまだありません。", "No cleaning recorded in this period.", "Aucun ménage sur cette période."],
    "daysN": ["{n}日間", "{n} days", "{n} jours"],
    "timedN": ["計測 {n}件", "{n} timed", "{n} chronométrées"],

    // Équipe
    "addStaff": ["スタッフを追加", "Add a staff member", "Ajouter un employé"],
    "name": ["表示名", "Display name", "Nom affiché"],
    "job": ["役割", "Role", "Métier"],
    "role_director": ["管理者", "Director", "Director"],
    "job_front": ["フロント", "Front desk", "Réception"],
    "job_housekeeping": ["清掃", "Housekeeping", "Ménage"],
    "job_manager": ["マネージャー", "Manager", "Responsable"],
    "jobHint_front": [
        "客室・リクエスト・チェックイン／アウト・チャット・予約",
        "Rooms, requests, check-in/out, chat, bookings",
        "Chambres, demandes, arrivée/départ, chat, réservations",
    ],
    "jobHint_housekeeping": [
        "客室の清掃状態とリクエストだけ。滞在コードやチャットは見えません",
        "Room cleaning and requests only. No stay code, no chat",
        "Ménage et demandes seulement. Ni code séjour, ni chat",
    ],
    "jobHint_manager": [
        "フロントのすべて＋案内・施設・マップの編集と統計",
        "Everything the front desk does, plus editing info, facilities, map, and stats",
        "Tout ce que fait la réception, plus les infos, installations, carte et stats",
    ],
    "resetPassword": ["パスワードを変更", "Change password", "Changer le mot de passe"],
    "newPassword": ["新しいパスワード（6文字以上）", "New password (6+ characters)", "Nouveau mot de passe (6 caractères ou plus)"],
    "passwordChanged": [
        "変更しました。このスタッフは再ログインが必要です。",
        "Changed. This staff member must log in again.",
        "Changé. L'employé doit se reconnecter.",
    ],
    "delete": ["削除", "Delete", "Supprimer"],
    "confirmDeleteStaff": ["{n} を削除しますか？", "Delete {n}?", "Supprimer {n} ?"],
    "disabled": ["無効", "Disabled", "Désactivé"],

    // Plus
    "timingMode": ["計測モード", "Timing mode", "Mode chronométré"],
    "timingHelp": [
        "清掃の開始時と終了時に記録し、難しさを選びます。",
        "Record the start and end of each cleaning, then how hard it was.",
        "On note le début et la fin du ménage, puis la difficulté.",
    ],
    "language": ["言語", "Language", "Langue"],
    "account": ["アカウント", "Account", "Compte"],
    "onWeb": ["Web版で行うこと", "On the web", "Sur le web"],
    "onWebText": [
        "客室の追加、QRコードの印刷、マップ・案内・施設の編集は、パソコンのWeb版で行います。",
        "Adding rooms, printing QR codes, and editing the map, info and facilities are done on the web, on a computer.",
        "Ajouter des chambres, imprimer les QR, modifier la carte, les infos et les installations : sur le web, depuis un ordinateur.",
    ],
    "openWeb": ["Web版を開く", "Open the web app", "Ouvrir le site"],
    "switchHotel": ["ホテルを切り替える", "Switch hotel", "Changer d'hôtel"],

    // QR
    "scanQr": ["QRを読み取る", "Scan a QR code", "Scanner un QR"],
    "scanHint": ["客室のQRコードにカメラを向けてください", "Point the camera at a room's QR code", "Visez le QR d'une chambre"],
    "notRoomQr": ["このQRコードは客室のものではありません。", "This is not a room QR code.", "Ce QR n'est pas celui d'une chambre."],

    // Alertes
    "newRequest": ["新しいリクエスト：{n}号室", "New request: room {n}", "Nouvelle demande : chambre {n}"],
    "newMessage": ["新着メッセージ：{n}号室", "New message: room {n}", "Nouveau message : chambre {n}"],

    // Commun
    "cancel": ["キャンセル", "Cancel", "Annuler"],
    "save": ["保存", "Save", "Enregistrer"],
    "create": ["作成", "Create", "Créer"],
    "close": ["閉じる", "Close", "Fermer"],
    "retry": ["再読み込み", "Retry", "Réessayer"],
    "error": ["エラー", "Error", "Erreur"],
    "min": ["分", "min", "min"],

    // Erreurs (codes de l'API)
    "err_bad_credentials": ["ユーザーIDまたはパスワードが正しくありません。", "Wrong username or password.", "Identifiant ou mot de passe incorrect."],
    "err_not_logged_in": ["ログインが切れました。もう一度ログインしてください。", "You were logged out. Please log in again.", "Session expirée. Reconnectez-vous."],
    "err_forbidden": ["アクセスできません。", "Access denied.", "Accès refusé."],
    "err_server_error": ["サーバーエラーです。もう一度お試しください。", "Server error. Please try again.", "Erreur du serveur. Réessayez."],
    "err_network": ["接続がありません。", "No connection.", "Pas de connexion."],
    "err_room_not_found": ["客室が見つかりません。", "Room not found.", "Chambre introuvable."],
    "err_not_found": ["見つかりません。", "Not found.", "Introuvable."],
    "err_hotel_not_found": ["ホテルが見つかりません。", "Hotel not found.", "Hôtel introuvable."],
    "err_username_taken": ["このユーザーIDはすでに使われています。", "This username is taken.", "Cet identifiant est déjà pris."],
    "err_bad_username": ["ユーザーID：3〜32文字（a-z、0-9、. _ -）", "Username: 3–32 characters (a-z, 0-9, . _ -)", "Identifiant : 3 à 32 caractères (a-z, 0-9, . _ -)"],
    "err_weak_password": ["パスワードが短すぎます。", "Password too short.", "Mot de passe trop court."],
    "err_bad_job": ["役割が正しくありません", "Invalid role", "Métier invalide"],
    "err_no_stay": ["この客室は滞在中ではありません。", "No guest in this room.", "Pas de client dans cette chambre."],
    "err_slot_full": ["この時間は満席です。", "This slot is full.", "Ce créneau est complet."],
    "err_slot_past": ["この時間はもう始まっています。", "This slot has already started.", "Ce créneau a déjà commencé."],
    "err_already_booked": [
        "この客室は、同じ日にこの施設をすでに予約しています。",
        "This room already booked this facility that day.",
        "Cette chambre a déjà réservé cette installation ce jour-là.",
    ],
    "err_bad_date": ["今日か明日の予約だけできます。", "Only today or tomorrow.", "Seulement aujourd'hui ou demain."],
    "err_redo_reason_needed": ["やり直しの理由を書いてください", "Please give a reason", "Indiquez la raison"],
    "err_not_pending": ["このお部屋は点検待ちではありません。", "This room is not waiting for inspection.", "Cette chambre n'attend pas de contrôle."],
    "err_alert_text_needed": ["メッセージを入力してください", "Please write a message", "Écrivez un message"],
    "err_bad_slot": ["この時間は選べません。", "This time can't be chosen.", "Cet horaire n'est pas possible."],
]
