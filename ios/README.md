# Hotel Ops pour iPhone

App native (SwiftUI) pour le **staff** et le **director**. Le client n'installe rien : il garde la page web ouverte par le QR de la chambre et le code séjour.

L'app appelle **la même API** que le site (`api/`, Azure Functions). Rien n'a changé côté API ni côté web.

## Ouvrir et lancer dans Xcode

Il faut Xcode 16 ou plus récent (testé avec Xcode 26). L'app vise iOS 17 et plus.

1. Ouvrir `ios/HotelOps.xcodeproj` dans Xcode.
2. Choisir la cible **HotelOps**, puis un simulateur (par exemple iPhone 17) ou son iPhone.
3. Pour un vrai iPhone seulement : onglet **Signing & Capabilities**, choisir son équipe (Team). Le champ est vide dans le dépôt, puisqu'il est public.
4. Lancer avec ⌘R.

À l'écran de connexion, choisir le **serveur** :
- **本番 / Production** : l'API en ligne (`https://orange-coast-0d9dde800.5.azurestaticapps.net`) ;
- **ローカル / Local** : l'API de développement sur `http://localhost:7071`. Le simulateur joint l'ordinateur sur `localhost`, donc ça marche directement.

### Tester avec le compte de démo local

```bash
npm run dev         # premier terminal : Azurite + API (7071) + site (5180)
npm run seed:demo   # second terminal : crée les 3 hôtels de démo
```

Pour tester une autre API locale (une branche lancée sur un autre port), en Debug seulement :

```bash
xcrun simctl spawn booted defaults write com.simondepussay.HotelOps localAPI http://localhost:7072/api/
```

(`defaults delete com.simondepussay.HotelOps localAPI` pour revenir au port 7071.)

Puis, dans l'app, choisir « Local » et se connecter avec un compte de [scripts/seed-demo/README.md](../scripts/seed-demo/README.md) : `demo` (director, 3 hôtels), `demo-asakusa-hk1` (清掃), `demo-komorebi-front` (フロント)…

Pour voir le temps réel, changer une chambre sur le web (`localhost:5180`) ou envoyer un message depuis la vue client (`127.0.0.1:5180/r/…`) : l'iPhone se met à jour tout seul et affiche une alerte.

## Ce que fait l'app

| Écran | Qui le voit | Contenu |
|---|---|---|
| マイホテル | director | Tous ses hôtels sur un écran : chambres faites / restantes, en cours, occupées, demandes à traiter, messages non lus |
| 客室 | tout le monde | Chambres par étage (repliables) ou sur la carte, filtres par état (dont 点検待ち et 使用不可), bouton d'action sur chaque ligne, étiquettes 使用不可 / 着 2名 / 発 et raison d'une やり直し, arrivées et départs du jour, annonce d'urgence (envoyer, terminer : droit `front`), panneau 混雑状況 (affluence des lieux choisis sur le web : 空き / やや混雑 / 混雑 / 休止中 d'un appui, droit `clean`), scanner de QR |
| Chambre | tout le monde | Gros boutons de ménage, chrono, contrôle après le ménage (点検OK / やり直し avec raison : droit `front`), chambre hors service, arrivée ou départ prévu aujourd'hui (dates, personnes, langue, remarque), code séjour, arrivée / départ, chat, note de la chambre (commandes du catalogue et total à encaisser, droit `front`), commentaires, historique, boutons « signaler une panne » et « enregistrer un objet trouvé » pour cette chambre |
| リクエスト | droit `requests` | Demandes à traiter / traitées, texte traduit avec « 原文 », bouton 「修理に登録」 sur une demande 不具合 (texte japonais et photo repris), commandes du catalogue avec leurs lignes et leur total, annulation d'une commande (droit `front`) |
| 予約 | droit `front` | Planning d'aujourd'hui et demain, réserver pour une chambre occupée, annuler |
| 統計 | droit `manage` | Sur 7, 30 ou 90 jours. 清掃 : chambres faites par jour, temps moyen par employé et par chambre. リクエスト : volume, temps de réponse (moyenne, médiane, part en 15 min), par jour, par heure, par type, ventes « sur la note », langues, chambres. アンケート : moyennes, étoiles, commentaires traduits, suppression d'une réponse |
| お部屋付けの商品 (dans その他) | droit `manage` | Catalogue « ajouté à la note » : ajouter, modifier (nom, description, prix, icône), masquer, supprimer |
| 修理 (dans その他) | droit `clean` | Pannes à réparer / réparées, avec photo : tout le staff signale (chambre ou lieu, chambre hors service) ; 未対応 → 対応中 → 修理済 avec une note et historique (droit `front`) ; suppression (droit `manage`) |
| 忘れ物 (dans その他) | droit `clean` | Objets en stock / traités, avec photo et nombre de jours (mis en évidence à partir de 7) ; 返却済 / 警察へ届出 / 処分 avec une note (droit `front`) ; suppression (droit `manage`) |
| その他 | tout le monde | Pannes et objets trouvés (avec leur nombre), infos de l'hôtel (lecture), équipe et mode chronométré (director), langue, déconnexion |

Les photos (pannes, objets trouvés) viennent de l'appareil photo ou de la photothèque. Elles sont réduites avant l'envoi (côté long 1280 px, JPEG), comme sur le web, et relues par l'API avec le jeton : elles ne sont jamais publiques.

Les droits sont les mêmes que sur le web (`Rights` dans `Core/Session.swift`, même table que `api/src/lib/auth.js`). L'app cache seulement ce qui ne sert pas : c'est toujours l'API qui refuse. Un compte 清掃 ne voit donc ni le code séjour, ni le chat, ni les réservations.

Langues de l'interface : 日本語 (par défaut), English, Français, comme le site. Le japonais est choisi sauf si l'iPhone est en français ou en anglais ; on peut changer dans その他.

### Le ménage en deux gestes

Sur la liste des chambres, l'action est **sur la ligne** : pas besoin d'ouvrir la chambre.

- **Mode chronométré** : « 開始 » démarre le chrono (1er geste). La ligne montre alors le temps écoulé et trois boutons かんたん / ふつう / たいへん : toucher la difficulté termine la chambre (2e geste).
- **Sans chrono** : « 完了 » marque la chambre faite, en un geste.
- Un glissement vers la droite fait la même chose ; vers la gauche, « 未清掃に戻す » corrige une erreur.

Sur un vrai iPhone, le bouton QR en haut de la liste ouvre l'appareil photo : scanner le QR imprimé ouvre directement la chambre, comme sur le web. Le simulateur n'a pas de caméra, donc le bouton n'y apparaît pas.

### Ce qui reste sur le web

Créer un compte director ou un hôtel, ajouter des chambres, imprimer les QR, dessiner la carte, écrire les infos et créer les installations réservables. Ce sont des tâches de bureau, plus simples sur un grand écran. L'onglet その他 a un lien vers le site.

## Choix techniques, et pourquoi

- **Pas de changement d'API.** Le web envoie déjà le jeton dans l'en-tête `x-hotel-token` (pas de cookie), donc une app native peut faire exactement pareil. Un seul code serveur pour les deux clients, et les mêmes contrôles de droits.
- **Le jeton est dans le trousseau (Keychain)**, pas dans `UserDefaults` : c'est l'endroit prévu par iOS pour un secret. L'identifiant et le mot de passe ne sont jamais gardés.
- **Temps réel** : comme `app/src/live.js`. L'app demande une adresse WebSocket à `GET hotels/{id}/live` (Web PubSub, écoute seulement), reçoit de petits signaux (`room`, `request`, `message`, `booking`, `alert`) et recharge ce qui a changé par l'API. Sans WebSocket, elle recharge toutes les 15 secondes, et tout de suite au retour au premier plan.
- **Alertes** : nouvelle demande ou nouveau message client → vibration, son et bandeau, comme les alertes du site. Ce ne sont pas des notifications push : elles marchent quand l'app est ouverte. Le push (APNs) demanderait un service de plus côté Azure.
- **`http://localhost`** est autorisé seulement pour le réseau local (`NSAllowsLocalNetworking` dans `Info.plist`) ; l'API en ligne reste en https.
- **Projet décrit en texte** : `project.yml` (XcodeGen) génère `HotelOps.xcodeproj`. Le `.xcodeproj` est aussi versionné, pour ouvrir le projet sans rien installer. Après avoir ajouté un fichier Swift, on peut soit l'ajouter dans Xcode, soit relancer `xcodegen` dans `ios/` (`brew install xcodegen`).
- Pas de dépendance externe : SwiftUI, Swift Charts (statistiques) et VisionKit (scanner de QR), tous fournis par iOS.

## Fichiers

```
ios/
  project.yml              description du projet (XcodeGen)
  HotelOps.xcodeproj       projet Xcode généré
  HotelOps/
    HotelOpsApp.swift      point d'entrée : connexion, liste des hôtels ou hôtel du staff
    Core/
      API.swift            appels à l'API, serveur production / local, erreurs
      Session.swift        connexion, jeton dans le Keychain, droits par métier
      HotelStore.swift     état d'un hôtel (chambres, demandes, planning) et actions
      Live.swift           temps réel (Web PubSub) avec rafraîchissement de secours
      Models.swift         objets JSON de l'API
      L10n.swift           textes JA / EN / FR
      Format.swift         dates, durées, couleurs et icônes
    Views/                 un fichier par écran (PhotoTools.swift : prise, réduction et affichage des photos)
```
