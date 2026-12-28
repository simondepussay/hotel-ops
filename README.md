# Hotel Ops

Web app de gestion d'hôtel pensée pour le Japon (hôtels, ryokan). Un **seul QR code par chambre** :

- le **client** le scanne sans compte, tape son code séjour, puis fait des demandes (serviettes, ménage, produits, problème) et **chatte avec le staff** dans sa langue (11 langues : japonais, anglais, chinois simplifié et traditionnel, coréen, français, espagnol, allemand, thaï, vietnamien, indonésien) : les messages sont traduits automatiquement dans les deux sens ;
- le **staff**, connecté, scanne le même QR et arrive sur la gestion de la chambre : à faire / fait, dernier ménage, commentaires, consommations, historique, arrivée et départ du client ;
- le **director** crée l'hôtel, les chambres et les comptes staff, avec un **rôle** pour chacun : フロント (réception), 清掃 (ménage, qui ne voit ni le code séjour ni le chat) ou マネージャー (responsable, qui peut aussi modifier les infos, les installations et la carte). Il peut changer le rôle et le mot de passe. Il imprime les QR, active le **mode chronométré** (scan au début et à la fin du ménage, puis difficulté) et suit les **statistiques** : chambres faites par jour, temps moyen par employé et par chambre, et un **tableau de bord des demandes** (nombre, heures, types, langues, temps de réponse, export CSV).

Le director écrit aussi les **infos de l'hôtel** (petit-déjeuner, Wi-Fi, bain, départ…) à partir de modèles. Elles sont traduites une fois à l'enregistrement, et le client les lit dans sa langue après avoir tapé son code séjour. Les noms de réseau, mots de passe et numéros restent tels quels. Le modèle **周辺観光** liste les lieux des alentours (minutes à pied, une phrase, bouton de carte), avec le nom japonais à montrer au taxi. L'hôtel peut y ajouter des **coupons des commerces voisins** : le client les montre en boutique, et le commerçant peut les valider avec son code PIN (une fois par séjour). Chaque commerce a sa page, sans compte, avec ses chiffres. Hotel Ops ne touche jamais l'argent. Le modèle **よくある質問** regroupe les questions fréquentes : quand un client écrit dans le chat une question qui y ressemble, la réponse lui est proposée tout de suite, et le staff la voit comme réponse possible, à insérer d'un clic. Le director peut aussi activer les **réponses de l'IA** (Azure OpenAI), désactivées par défaut : brouillons pour le staff, ou réponse automatique la nuit et quand personne ne répond, à partir des seules infos de l'hôtel. Quand il faut une action du staff, l'IA le dit au client et prévient la réception, qui peut reprendre la main d'un clic.

La réception peut **importer en CSV les arrivées** exportées de son PMS (UTF-8 ou Shift_JIS, sans nom de client) : chaque chambre affiche « 本日到着 » ou « 本日出発 », le nombre de personnes et la langue.

Le staff enregistre les **objets trouvés** avec une photo, la chambre ou le lieu ; la réception note s'ils ont été rendus, remis à la police ou jetés.

Le director peut activer le **contrôle après le ménage** (点検) : une chambre faite attend la validation de la réception ou du responsable, qui peut la renvoyer au ménage avec la raison.

Il peut aussi activer l'**enquête de fin de séjour** : pendant son séjour, le client note le séjour, la propreté et l'accueil (1 à 5 étoiles) et peut laisser un commentaire, traduit pour le staff. Le jour du départ, l'enquête passe en haut de sa page. Une note basse prévient le responsable, et les résultats sont dans l'onglet 統計 (export CSV).

Le staff indique d'un bouton l'**affluence** des lieux partagés (大浴場, sauna, laverie, salle du petit-déjeuner…) : 空き, やや混雑, 混雑 ou 休止中. Le client la voit sur sa page, avec l'heure de la mise à jour.

Les **pannes** se signalent avec une photo (onglet 修理) et se suivent jusqu'à la réparation (未対応, 対応中, 修理済), avec des notes. Une panne peut rendre la chambre **hors service** : elle est signalée dans la liste des chambres, avec un avertissement si une arrivée y est prévue. Une demande « 不具合 » d'un client devient une panne d'un bouton.

Le client peut **joindre une photo** à un message ou à une demande (ce qui est cassé, ce qu'il cherche), et la réception peut en envoyer une dans le chat. Les photos d'un séjour sont effacées au départ du client.

L'interface du staff existe en **japonais, anglais, français, vietnamien et indonésien**, pour les employés étrangers. Le director active les langues en plus dans 設定 : les messages des clients sont alors aussi traduits dans ces langues.

Un **catalogue « sur la note »** (boissons, snacks, souvenirs, services payants) permet au client de commander depuis sa chambre : la commande arrive comme une demande, et le montant s'ajoute à la note de la chambre, réglée au départ (pas de paiement en ligne). La réception voit la note sur la page de la chambre ; le tableau de bord montre les ventes.

Un **dictionnaire de noms propres** (réglage du director) évite que la traduction automatique change le nom de l'hôtel, d'un bain ou d'un lieu (« 湯けむり橋 » devenait « steaming bridge ») : nom d'origine en japonais et en chinois, forme latine dans les autres langues. Un essai montre le résultat avant d'enregistrer.

Le staff reçoit une **notification push** même app fermée : nouvelle demande, message d'un client (réception seulement), annonce d'urgence. Elle s'active avec la cloche de la barre du haut. Sur iPhone, il faut d'abord ajouter le site à l'écran d'accueil.

En cas de séisme, d'incendie, d'évacuation ou de coupure, la réception envoie une **annonce d'urgence** : un bandeau rouge apparaît tout de suite en haut de l'écran de chaque client, dans sa langue, même avant le code séjour. Les consignes types sont déjà écrites dans les 11 langues, donc l'annonce ne dépend pas de la traduction automatique.

Dans les réglages, le director indique le **téléphone de la réception** et le **numéro interne** depuis la chambre. Le client voit une carte « Appeler la réception », avant et après le code séjour : le numéro interne pour le téléphone de la chambre, et un bouton qui appelle depuis son portable. Les deux sont utiles, car beaucoup de touristes ont une carte SIM sans appels.

Le client peut aussi **réserver un créneau** (bain privé, activité) pour aujourd'hui ou demain. Le director crée les installations à partir de modèles, et le staff voit le planning, réserve pour une chambre qui appelle la réception, ou annule. Deux clients ne peuvent jamais prendre la même place.

Le director dessine une **carte simple de l'hôtel**, étage par étage : un bouton pose toutes les chambres le long d'un couloir, puis il ajoute la réception, le bain, l'ascenseur… en touchant les cases. Le staff peut voir ses chambres sur la carte, colorées selon le ménage, et le client y trouve sa chambre et les lieux de l'hôtel.

Pendant qu'il attend, le client peut jouer à un petit **jeu des paires** avec les objets de la chambre (clé, serviette, thé…). Le jeu tourne entièrement sur son téléphone, sans rien envoyer.

Le staff reçoit une **alerte** (son, vibration, bandeau) à chaque nouvelle demande ou nouveau message. Les chambres sont **groupées par étage**, et chaque étage se replie d'un appui.

Langues : staff et director en 日本語 (par défaut), English, Français ; client en 日本語, English, 中文, 한국어, Français, Español, Deutsch.

Le staff et le director ont aussi une **app iPhone** (SwiftUI, dossier `ios/`), qui utilise la même API. Le ménage s'y fait en deux gestes depuis la liste des chambres. Comment l'ouvrir dans Xcode : [ios/README.md](ios/README.md).

Architecture et plan des phases : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

En ligne : https://orange-coast-0d9dde800.5.azurestaticapps.net

## Stack

- Front : JavaScript simple + Vite (`app/`)
- API : Azure Functions v4, Node, JavaScript (`api/`)
- Données : Azure Table Storage (Azurite en local)
- Temps réel : Azure Web PubSub (le serveur envoie, les navigateurs écoutent)
- Traduction : Azure AI Translator
- Hébergement : Azure Static Web Apps
- App iPhone (staff et director) : SwiftUI (`ios/`), même API

## Lancer en local

Il faut Node 20 ou plus récent et [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local).

```bash
npm run setup   # installe tout et crée api/local.settings.json
npm run dev     # Azurite + API (7071) + site (5180)
```

Ensuite, ouvrir http://localhost:5180, créer un compte director, puis un hôtel et des chambres.

Pour une démo, `npm run seed:demo` crée un compte director avec 3 hôtels fictifs déjà remplis (chambres, staff, séjours, demandes, chats, carte, infos, réservations, statistiques). Identifiants et détails : [scripts/seed-demo/README.md](scripts/seed-demo/README.md).

Sans clés Translator et Web PubSub dans `api/local.settings.json`, tout marche quand même : les messages ne sont pas traduits, et les pages se rafraîchissent toutes les 15 à 20 secondes au lieu d'être en temps réel.

Pour tester le client et le staff en même temps sur un ordinateur, ouvrir le staff sur `localhost:5180` et le client sur `127.0.0.1:5180`. Ce sont deux origines différentes, donc la connexion staff n'est pas partagée.

Pour tester sur un téléphone, il doit être sur le même Wi-Fi. Ouvrir l'adresse « Network » affichée par Vite. Les QR imprimés pointent vers l'adresse utilisée au moment de l'impression.

## Démo en ligne

`/demo/{clé}` montre l'écran de la réception et le téléphone du client côte à côte. Chaque visite crée son propre petit hôtel fictif, sans mot de passe : inutilisable après 24 h, puis effacé quand quelqu'un d'autre ouvre la démo. Limites : 40 démos par jour, environ 80 actions par démo, pas d'IA. En local : <http://localhost:5180/demo/demo-locale-0000>.

## Tests

```bash
npm test        # la vraie API sur une base Azurite jetable (ports 11000 à 11002), rien ne sort de la machine
```

Ils couvrent ce qui ne doit jamais casser dans un hôtel : code séjour, demandes, chat, droits de chaque métier, cloisonnement entre hôtels, effacement des données au départ. GitHub les lance à chaque PR et avant chaque mise en ligne : **si un test échoue, rien n'est déployé**.

## Déploiement (Azure)

| Ressource | Nom | Région |
|---|---|---|
| Groupe de ressources | `rg-hotel-ops` | Japan East (métadonnées seulement) |
| Static Web App (Free) | `hotel-ops` | East Asia |
| Compte de stockage (Table Storage) | `hotelops76bb47` | Korea Central |
| Web PubSub (Free) | `hotelops-pubsub` | Korea Central |
| Translator (F0, 2 M caractères par mois) | `hotelops-translator` | Korea Central |

L'abonnement étudiant n'autorise pas Japan East pour les ressources. Korea Central est donc la région autorisée la plus proche du Japon.

L'API lit ces réglages, définis dans la Static Web App et jamais versionnés :
- `TABLES_CONNECTION` : chaîne de connexion du compte de stockage ;
- `AUTH_SECRET` : secret aléatoire qui signe les jetons ;
- `WEBPUBSUB_CONNECTION` : chaîne de connexion de Web PubSub (optionnel : sans elle, pas de temps réel) ;
- `TRANSLATOR_KEY` et `TRANSLATOR_REGION` : clé et région de Translator (optionnels : sans eux, pas de traduction) ;
- `DEMO_KEY` : clé de la démo en ligne, au moins 16 caractères (optionnel : sans elle, pas de démo). Le lien à donner est `/demo/{DEMO_KEY}` ; changer la clé coupe les anciens liens ;
- `ALERT_WEBHOOK_URL` : adresse d'un webhook Discord ou Slack, prévenu quand le serveur a une erreur 500 (optionnel ; le message ne contient que le nom de la route et le type d'erreur) ;
- `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` : clés des notifications push au staff (optionnelles : sans elles, pas de notification app fermée). `npm run setup` en crée pour le local ; pour la production, en générer une paire à part (`npx web-push generate-vapid-keys` dans `api/`). Changer de clés oblige chaque employé à réactiver la cloche.

Chaque push sur `main` déclenche [.github/workflows/deploy.yml](.github/workflows/deploy.yml). Le workflow a besoin du secret GitHub `AZURE_STATIC_WEB_APPS_API_TOKEN`, qui est le jeton de déploiement de la SWA.

Déploiement manuel, si besoin :

```bash
npm run build
npx @azure/static-web-apps-cli deploy ./app/dist --api-location ./api --api-language node --api-version 20 \
  --deployment-token "$(az staticwebapp secrets list -n hotel-ops -g rg-hotel-ops --query properties.apiKey -o tsv)" --env production
```
