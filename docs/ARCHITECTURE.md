# Hotel Ops — architecture et plan

Nom provisoire. Marché visé : les hôtels et ryokan au Japon.

## Les trois rôles

| Rôle | Compte ? | Ce qu'il fait |
|---|---|---|
| **Client** | Non. Il scanne le QR de la chambre et tape un **code séjour** à 4 chiffres | Faire des demandes, chatter avec le staff (avec traduction) |
| **Staff** | Oui, créé par le director | Voir les chambres à faire, marquer « fait », écrire des commentaires (ménage, consommation, chambre), lire l'historique, répondre aux demandes |
| **Director** | Oui, il s'inscrit lui-même | Tout ce que fait le staff, plus : créer des hôtels, dessiner le plan, créer les chambres et les comptes staff, choisir les modes |

### Les métiers du staff

Chaque compte staff a un **métier** (`job`), choisi par le director à la création et modifiable dans l'onglet « スタッフ ». Le métier donne des **droits** :

| Droit | Ce qu'il permet | フロント (`front`) | 清掃 (`housekeeping`) | マネージャー (`manager`) |
|---|---|:-:|:-:|:-:|
| `clean` | changer l'état du ménage, commenter une chambre | ✓ | ✓ | ✓ |
| `requests` | voir et traiter les demandes des clients | ✓ | ✓ | ✓ |
| `front` | arrivée / départ, code séjour, chat, réservations, annonces d'urgence, contrôle après le ménage | ✓ | | ✓ |
| `manage` | modifier infos, installations et carte, voir les statistiques (ménage et demandes) | | | ✓ |

- Le director a tous les droits. Créer des chambres, gérer l'équipe et les réglages de l'hôtel restent réservés au director.
- Un compte créé avant les métiers vaut `front` : il garde exactement les droits qu'il avait.
- **C'est l'API qui décide** (`can()` et `requireRight()`, `lib/auth.js`). L'app cache seulement les onglets et boutons inutiles (`app/src/rights.js`, même table).
- Le métier est relu dans la base à chaque requête, comme le reste du compte : un changement compte tout de suite, sans reconnexion. `GET hotels/{id}` renvoie `me: { role, job }`, pour que l'app affiche les bons onglets.
- Sans le droit `front`, l'API n'envoie ni le code séjour (`stayPin`) ni le nombre de messages non lus, et le chat répond 403. Le ménage voit seulement « お客様が滞在中です ».

## Un seul QR par chambre

Le QR mène à `https://<site>/r/<code-chambre>`. La page s'adapte à la personne qui la scanne :

- **Pas connecté :** vue client. Il choisit sa langue, tape le code séjour, puis fait ses demandes ou chatte.
- **Connecté en staff ou director de cet hôtel :** vue gestion de la chambre.

### Code séjour

1. À l'arrivée du client, le staff appuie sur « Arrivée client » sur la chambre. Le serveur génère un code à 4 chiffres (le `stayPin`) et un identifiant de séjour (le `stayId`).
2. Le client tape le code une seule fois. Il reçoit un jeton lié à ce `stayId`.
3. Au départ, le staff appuie sur « Départ ». Le `stayId` est effacé, donc tous les jetons de ce séjour deviennent invalides.
4. Protection contre les essais au hasard : après 5 codes faux, la chambre est bloquée 10 minutes.

## Stack (100 % Azure, JavaScript)

| Besoin | Service | Coût |
|---|---|---|
| Site + API | **Azure Static Web Apps** (Free) + Functions gérées (Node, JavaScript) | Gratuit |
| Base de données | **Azure Table Storage** (compte de stockage) | Quelques centimes par mois |
| Photos (objets trouvés) | **Azure Blob Storage** (même compte de stockage, conteneur privé) | Quelques centimes par mois |
| Chat en temps réel | **Azure Web PubSub** (Free : 20 connexions simultanées, 20 000 messages par jour) | Gratuit |
| Traduction du chat | **Azure AI Translator** (F0 : 2 M caractères par mois) | Gratuit |

Régions : la SWA est en East Asia. Le stockage, Web PubSub et Translator sont en Korea Central, car l'abonnement étudiant bloque Japan East.

Limite à surveiller : le plan Free de Web PubSub accepte 20 connexions en même temps, staff et clients compris. Pour un vrai hôtel, il faudra le plan Standard, payant.

En local, **Azurite** émule Table Storage et Blob Storage, sans Docker.

Front : JavaScript simple avec **Vite**, sans framework. Un petit routeur et un petit helper `h()` pour créer le DOM, ce qui évite `innerHTML` et donc les injections XSS.

Pourquoi Table Storage plutôt que Cosmos DB ? Toutes les données d'un hôtel se lisent par clé (hôtel → chambres, chambre → historique), donc pas besoin de requêtes complexes. Et Table Storage tourne en local sans Docker.

### Comptes staff et director

On gère l'authentification nous-mêmes :
- le mot de passe est haché avec `scrypt` (inclus dans Node) ;
- le jeton est signé avec HMAC et envoyé dans l'en-tête `x-hotel-token` (pas `Authorization`, que SWA peut réécrire).

Le staff se connecte avec un **identifiant** créé par le director. Pas besoin d'e-mail, beaucoup d'employés n'en donnent pas.

## Modèle de données (tables)

| Table | PartitionKey | RowKey | Contenu |
|---|---|---|---|
| `users` | `user` | identifiant (en minuscules) | hash, rôle, métier (`job`, pour le staff), nom, `hotelId` (pour le staff) |
| `hotels` | `hotel` | hotelId | nom, ownerId, réglages (`timingMode`), carte de l'hôtel (`plan`, JSON) |
| `rooms` | hotelId | roomId | numéro, étage, code QR, statut, dernier ménage, séjour en cours |
| `roomcodes` | `code` | code QR | hotelId, roomId (pour retrouver la chambre depuis le QR) |
| `events` | roomId | horodatage inversé | historique : ménages, commentaires, consommations |
| `requests` | hotelId | horodatage inversé | demandes des clients (texte libre traduit dans `tr`, heure de traitement `doneAt` pour le tableau de bord) |
| `messages` | stayId | horodatage croissant | chat d'un séjour : texte d'origine, langue détectée, traductions (`tr`). Effacé au départ du client |
| `cleanings` | hotelId | horodatage inversé | une ligne par « chambre faite » : qui, durée, difficulté (pour les statistiques) |
| `hotelinfo` | hotelId | identifiant `i…` | infos de l'hôtel pour les clients : icône, titre, texte, langue d'origine, traductions (`tr`), ordre, lieux des alentours (`places`, JSON) |
| `facilities` | hotelId | identifiant `f…` | installations réservables : icône, nom, description, traductions (`tr`), ouverture, fermeture, durée d'un créneau, places par créneau |
| `arrivals` | hotelId | `AAAA-MM-JJ_roomId` (date d'arrivée) | arrivées prévues importées en CSV : chambre, arrivée, départ, personnes, langue, remarque (pas de nom) |
| `shops` | `shop` | `s` + 12 hexa | commerces des coupons : hôtel, nom, code PIN, secret du lien de la page commerçant |
| `couponuses` | hotelId | `shopId\|stayId` | coupons utilisés (validés par le code PIN) : commerce, séjour, date, heure, langue du client |
| `couponfails` | hotelId | `AAAA-MM-JJ\|shopId\|stayId` | codes PIN faux du jour (`n`), 5 au plus |
| `couponviews` | hotelId | `AAAA-MM-JJ\|stayId\|infoId\|nom du lieu` | ouvertures de coupons, une par séjour, coupon et jour : date, info, nom du commerce |
| `surveys` | hotelId | stayId | enquête de fin de séjour : 3 notes de 1 à 5 (`overall`, `clean`, `staff`), commentaire traduit dans `tr`, chambre, langue (pas de nom) |
| `repairs` | hotelId | horodatage inversé | pannes : texte, chambre ou lieu, photo (Blob), état `open`/`doing`/`done`, `outOfService`, historique des étapes avec notes (`history`) |
| `lostfound` | hotelId | horodatage inversé | objets trouvés : description, chambre ou lieu, photo (nom du fichier Blob), qui l'a trouvé, ce qu'il est devenu |
| `pushsubs` | hotelId | empreinte de l'adresse push | un abonnement push par navigateur du staff : employé, adresse, clés, langue des notifications |
| `bookings` | `hotelId_AAAA-MM-JJ` | `facilityId_HHMM_place` | une ligne par place réservée : chambre, séjour, début, fin, qui a réservé (client ou staff) |

L'horodatage inversé (`9999999999999 - Date.now()`) fait sortir les éléments les plus récents en premier. Le chat utilise l'ordre croissant, pour lire le fil du plus ancien au plus récent.

## Chat et traduction

- Un fil par **séjour** (`stayId`). Au départ du client, les messages sont **effacés** (vie privée, loi APPI). Les demandes restent, car elles servent au suivi du travail.
- La traduction se fait **une seule fois, à l'envoi**, et elle est enregistrée avec le message :
  - un message du client est traduit en japonais, anglais et français, les langues du staff, plus le vietnamien et l'indonésien si le director les a activés (`staffLangs` sur l'hôtel, voir « Langues ») ;
  - un message du staff est traduit dans la langue du client, et aussi dans les langues du staff pour les autres employés.
- Le staff qui lit en vietnamien ou en indonésien voit l'anglais quand cette langue manque (langue pas activée, message plus ancien) : `pickTr` dans `app/src/chat.js`, `inLang` pour les notifications push.
- Le client a deux chinois : simplifié (`zh`, Chine continentale) et traditionnel (`zh-Hant`, Taïwan et Hong Kong). Translator les distingue aussi à la détection. Un texte traduit avant l'ajout du traditionnel n'a que le simplifié : le client en traditionnel voit alors le simplifié plutôt que l'original japonais, jusqu'au prochain enregistrement du texte.
- Translator détecte la langue réellement écrite. Si un client a choisi l'anglais mais écrit en chinois, la traduction reste juste.
- Chacun voit le message dans sa langue, avec un bouton « original ». Une erreur de traduction se repère toujours.
- Si Translator ne répond pas, le message part quand même, sans traduction.

## Infos de l'hôtel

- Le director écrit des infos pour les clients (petit-déjeuner, Wi-Fi, bain, départ…), en partant de 9 modèles qui remplissent l'icône et le titre. Il peut les modifier, les supprimer et changer leur ordre (40 au maximum). Le staff les lit seulement.
- Comme le chat, chaque info est traduite **une seule fois, à l'enregistrement**, dans les 11 langues client (dont le chinois simplifié et le traditionnel). Une modification ne relance la traduction que si le titre ou le texte change.
- Les « codes » ne sont pas traduits : un mot qui mélange chiffres et lettres ou signes (`abc12345`, `15:00`), ou tout en majuscules (`HOTEL-GUEST`), est protégé par la balise de dictionnaire de Translator. Sans ça, un nom de réseau Wi-Fi pouvait être modifié. Un nombre seul n'est pas protégé : sinon « 45分 » perdait son unité.
- Le client ne voit les infos qu'**après avoir tapé son code séjour** (le mot de passe Wi-Fi n'est pas public). Il les lit dans sa langue, avec un bouton « original ».

### Appeler la réception

- Deux champs de l'hôtel, modifiables par le director seulement (`PATCH hotels/{id}`) : `phone` (chiffres, espaces, tirets, parenthèses, « + » au début) et `extension`, le numéro interne depuis la chambre (chiffres, `*`, `#`). Un champ vide efface le numéro ; un numéro mal formé est refusé (`bad_phone`).
- Contrairement aux infos, ces numéros sont visibles **avant** le code séjour (`GET r/{code}` les renvoie dans `hotel`) : un client qui n'a pas son code doit pouvoir joindre la réception, et ce numéro est public.
- Le bouton du portable est un lien `tel:` (les séparateurs sont retirés). Le numéro interne est affiché en grand, parce que beaucoup de touristes ont une carte SIM sans appels.


### Alentours (周辺観光)

- Modèle « 周辺観光 » (icône épingle) : en plus du titre et du texte, une liste de **lieux** (12 au plus) : nom, nom en anglais ou rōmaji (facultatif), minutes à pied, une phrase, lien de carte (facultatif, `https://` seulement).
- **Le nom d'un lieu n'est pas traduit par Translator** : il se trompe trop sur les noms propres (浅草寺 → 仙草寺 en chinois traditionnel, 湯けむり橋 → « Pont à vapeur »). Le client en japonais ou en chinois lit le nom d'origine (lisible en kanji) ; les autres lisent le nom en anglais, avec le nom japonais dessous, à montrer au chauffeur de taxi. Seule la phrase est traduite.
- Bouton « Open map » : le lien donné par l'hôtel, sinon une recherche Google Maps sur le nom d'origine (`https://www.google.com/maps/search/?api=1&query=…`). Pas de clé d'API, pas de carte intégrée.
- Modifier seulement les minutes, le lien ou la date d'un coupon ne relance pas la traduction.
- **Coupons des commerces voisins** : chaque lieu peut avoir un coupon (80 caractères, traduit comme la phrase ; une phrase complète se traduit mieux) et une date de fin facultative. Le client voit une carte « Coupons » à l'accueil, puis le coupon sous le lieu ; « Montrer le coupon » l'affiche en plein écran pour le commerçant : nom du commerce et coupon en japonais, traduction, nom de l'hôtel (« ご宿泊のお客様 »), date du jour. Pas de paiement ni de code à scanner : le commerçant regarde l'écran.
- Les coupons arrivés à leur date de fin (heure du Japon) ne sont plus envoyés aux clients ; le staff les voit barrés « 期限切れ ».
- Chaque ouverture est comptée une fois par séjour, par coupon et par jour (table `couponviews`, `POST r/{code}/coupon-view`). Le staff voit « 30日間でN人が表示 » sous chaque coupon (`GET hotels/{id}/coupon-stats`) : de quoi montrer au commerçant combien de clients l'hôtel lui envoie. Aucune donnée sur le client n'est enregistrée à part l'identifiant du séjour.
- **Validation par le commerçant (facultative)** : si l'hôtel donne un **code PIN** (4 chiffres) au commerce d'un lieu, l'écran du coupon propose « お店の方へ：暗証番号を入力 ». Le commerçant tape son code sur le téléphone du client : le coupon devient « 使用済み », **une fois par séjour** (table `couponuses`, RowKey `shopId|stayId`). 5 codes faux par jour et par séjour au plus (`couponfails`), puis refus jusqu'au lendemain. Le code PIN n'est jamais envoyé aux clients.
- Les commerces sont dans la table `shops` (PartitionKey `shop`, RowKey `s` + 12 caractères hexadécimaux, champs `hotelId`, `name`, `pin`, `key`). Le lieu garde seulement `shopId`. Un `shopId` d'un autre hôtel n'est jamais repris.
- **Page du commerçant** `/m/{shopId}.{secret}` (sans compte, en japonais par défaut) : son coupon, son code PIN, les clients qui l'ont vu et utilisé (30 jours, total, 14 derniers jours), les dernières utilisations avec la langue et l'heure seulement. Le responsable copie le lien depuis 案内, et peut le changer (« リンクを変更 ») : l'ancien lien ne marche plus.
- **Hotel Ops ne touche jamais l'argent** : le client paie le commerçant comme d'habitude. La plateforme affiche la réduction et enregistre l'utilisation, rien de plus (pas de 収納代行).

### Questions fréquentes (よくある質問)

- Modèle « よくある質問 » (icône bulle) : en plus du titre et du texte, une liste de **questions et réponses** (30 au plus, question 120 caractères, réponse 600), champ `qa` de l'info.
- Chaque question et sa réponse sont traduites dans les langues des clients (dictionnaire de noms propres compris). À la modification, seules les entrées nouvelles ou changées repartent chez Translator, 4 à la fois.
- Le client les lit dans l'écran des infos, une question par ligne, la réponse s'ouvre d'un appui.
- **Proposition pendant que le client écrit dans le chat** : `app/src/faq.js` compare son texte aux questions dans sa langue. Pas d'IA ni d'appel au serveur : morceaux de mots communs (paires de caractères pour le japonais, le chinois, le coréen et le thaï ; mots sans les plus courants et sans le pluriel simple pour les autres). Au plus 2 réponses, et le client peut quand même envoyer son message.
- **Proposition au staff** : quand le dernier message du chat d'une chambre vient du client et ressemble à une question, la réponse est montrée au-dessus de la zone de réponse, dans la langue du staff. « この回答を入れる » la copie dans la zone de réponse ; le staff la relit et l'envoie, et elle est traduite comme tout message.
- La comparaison se fait dans une langue que le message et la question ont tous les deux (original ou traduction).

## Réponses de l'IA dans le chat

- Fournisseur : **Azure OpenAI**, ressource « AI services » `hotelops-ai` (rg-hotel-ops, Korea Central), déploiement `gpt-4.1-mini` en **Global Standard**. Le traitement peut avoir lieu dans toute région Azure (l'abonnement étudiant n'a de quota ni pour la Data Zone APAC ni pour les modèles plus récents). Réglages : `AI_ENDPOINT`, `AI_KEY`, `AI_DEPLOYMENT`. Sans clé, l'IA est indisponible et le chat marche comme avant.
- Réglage de l'hôtel `ai` (director, carte « AI応答 » dans 設定), **désactivé par défaut** :
  - `off` ;
  - `draft` : bouton « AIで下書き » dans le chat de la chambre ; le brouillon arrive dans la langue du staff, qui le relit et l'envoie (`POST r/{code}/ai-draft`) ;
  - `auto` : l'IA répond seule **la nuit** (plage `nightFrom`–`nightTo`, heure du Japon) tout de suite, et **le jour** si personne n'a répondu après `afterMin` minutes (3, 5, 10 ou 15). Les brouillons restent disponibles.
- Pas de minuterie côté serveur (les Functions d'une Static Web App n'ont que des déclencheurs HTTP) : la réponse à un message du client donne `aiAfterSec`, et l'app du client demande `POST r/{code}/ai-reply` après ce délai. Le serveur revérifie tout (mode, pause, dernier message toujours du client, délai écoulé), puis encore une fois après la réponse de l'IA, au cas où le staff aurait répondu entre-temps.
- L'IA ne connaît que ce que l'hôtel a écrit : infos (avec FAQ et lieux), installations réservables, téléphone de la réception. Réponse imposée en JSON (`reply`, `handoff`, `reason`) : quand il faut une action ou une décision du staff, quand la réponse n'est pas dans les infos ou en cas d'urgence (119 / 110), elle le dit au client et passe `handoff` à vrai → bandeau « AIがスタッフの対応を依頼しました » dans le chat de la chambre et notification push à la réception.
- **Reprise humaine** : « 自分で対応する » met l'IA en pause pour ce séjour (`aiPaused = stayId`) ; « AIに戻す » la relance. Une réponse du staff efface le bandeau de reprise.
- Le message de l'IA est enregistré comme un message du staff avec `ai: true` : le client voit « Réponse automatique (IA) », le staff le lit traduit avec l'étiquette « AI自動応答 ». Les codes (Wi-Fi, mots de passe, numéros) restent tels quels dans la traduction.
- Filtre de contenu d'Azure : si un message du fil le déclenche (tentative de détourner l'IA, message déplacé), on réessaie avec le dernier message seul ; s'il bloque encore, pas de réponse automatique, et la réception est prévenue.
- Garde-fou de coût : 30 réponses automatiques par séjour au plus. Le nom des clients n'est jamais envoyé.

## Contrôle après le ménage (点検)

- Réglage de l'hôtel `inspection`, activé par le director dans « 設定 » (désactivé par défaut : rien ne change pour un hôtel qui ne l'utilise pas).
- Une chambre marquée « 清掃済 » passe alors en **点検待ち** (`inspection: 'pending'`) : tuile en pointillés, filtre « 点検待ち » dans l'onglet 客室.
- La réception, le responsable ou le director (droit `front`) la contrôle sur la page de la chambre (`POST r/{code}/inspect`) :
  - **点検OK** → `inspection: 'ok'` (« 点検済 ») ;
  - **やり直し** → la chambre revient à « 未清掃 », avec la raison obligatoire (`redoNote`), affichée en rouge jusqu'au ménage suivant. L'employé qui avait fait le ménage reçoit une notification push.
- Le ménage ne peut pas contrôler (pas de droit `front`) : il voit « 点検を待っています ».
- Chaque contrôle est dans l'historique de la chambre (`inspect_ok`, `inspect_redo` avec la raison). Remettre la chambre à faire, commencer un ménage ou faire le départ du client efface l'état du contrôle.

## Enquête de fin de séjour

- Réglage de l'hôtel `survey`, activé par le director dans « 設定 » (désactivé par défaut ; activé dans la démo).
- Le client répond **pendant son séjour** (`GET/PUT r/{code}/survey`, jeton client), puisque le départ coupe son accès. Une carte « ご滞在のご感想 » est sur l'accueil ; **le jour du départ** (d'après l'import des arrivées), elle passe en haut et en évidence tant qu'il n'a pas répondu.
- 3 questions en étoiles : séjour (obligatoire), propreté, accueil, plus un commentaire libre (500 caractères). Questions écrites à l'avance dans les 11 langues ; seul le commentaire est traduit (japonais, anglais, français), et seulement s'il change.
- **Une réponse par séjour** (clé = `stayId`) : le client peut la corriger jusqu'au départ. Les réponses restent après le départ, sans nom de client.
- Une note « séjour » de 2 ou moins envoie une notification push au responsable et au director (droit `manage`), une fois par séjour ; elle ouvre directement les résultats (`?tab=stats&stats=survey`).
- Résultats dans 統計 → **アンケート** (droit `manage`, `GET hotels/{id}/surveys?days=`) : nombre de réponses, moyennes des 3 notes, répartition des étoiles, langues, et les commentaires traduits (avec l'original). Export CSV (`surveys-export`). Le responsable peut supprimer une réponse (commentaire déplacé ou donnée personnelle).

## Affluence (大浴場, sauna…)

- Les concurrents utilisent des caméras ; ici le staff déclare l'état d'un bouton en passant : **空き / やや混雑 / 混雑 / 休止中**.
- Lieux prédéfinis (`api/src/lib/crowd.js`) : 大浴場, 大浴場（男湯）, 大浴場（女湯）, 露天風呂, サウナ, ランドリー, 朝食会場. Leurs noms sont écrits à la main dans les 11 langues (pas de traduction automatique). Le director choisit ceux de son hôtel dans « 設定 » (`PATCH hotels/{id}` avec `crowdPlaces`).
- Rangé sur l'hôtel (`crowd`, JSON : lieu, état, heure, auteur). Tout le staff (droit `clean`) le change depuis le panneau repliable « 混雑状況 » de l'onglet 客室 (`PUT hotels/{id}/crowd/{lieu}`).
- Le client le voit sur son accueil, avec l'heure de la mise à jour (sans le nom de l'employé). **Au bout de 3 h** sans mise à jour, il voit « pas d'information » plutôt qu'un état périmé.
- Temps réel : signal `crowd` aux groupes du staff et des clients ; sans temps réel, la page client relit l'état toutes les 20 secondes avec l'annonce d'urgence.

## Catalogue « sur la note » (room service, boutique)

- Le director liste les produits (jusqu'à 40) dans 設定 : nom, description, prix en yens TTC, icône ; masquer sans supprimer. Table `products` (pk hotelId). Nom et description traduits à l'enregistrement, avec le dictionnaire de l'hôtel (`translateInfo`).
- Client : carte « Commander en chambre » sur l'accueil (si au moins un produit visible), quantités de 1 à 10, remarque facultative traduite pour le staff. **Pas de paiement en ligne** : la commande est ajoutée à la note de la chambre et réglée au départ.
- `POST r/{code}/orders` crée une demande `kind: 'order'` avec ses lignes (`items` : id, nom, prix, quantité) et son `total`, **figés à la commande** (un changement de prix ne touche pas les commandes passées). Même alerte, même notification push, même « 対応済み » que les autres demandes. Produit masqué ou supprimé : `product_unavailable`.
- La réception (droit `front`) peut annuler une commande (`status: 'cancelled'`) : elle sort de la note.
- `GET r/{code}/bill` : note du séjour en cours (commandes non annulées, total), pour le client du séjour et pour le staff. Page de la chambre : carte « お部屋付けの明細 » à côté du bouton de départ, rappel du montant dans la confirmation de départ.
- Tableau de bord des demandes : carte des ventes (montant, nombre de commandes, produits les plus commandés) ; l'export CSV ajoute le détail et le montant.

## Langues des clients

- 11 langues : japonais, anglais, chinois simplifié (`zh`) et traditionnel (`zh-Hant`), coréen, français, espagnol, allemand, **thaï (`th`), vietnamien (`vi`), indonésien (`id`)** — les trois dernières pour les clients d'Asie du Sud-Est, en forte hausse. Liste dans `api/src/functions/guest.js` (`GUEST_LANGS`) et `app/src/i18n/guest.js`.
- Textes de l'interface, consignes d'urgence, enquête et affluence : écrits à la main dans chaque langue.
- Les textes déjà traduits avant l'ajout d'une langue (infos, lieux, carte) restent dans leur langue d'origine pour cette langue jusqu'à leur prochain enregistrement.
- **Heures protégées** : dans toute traduction, une heure (« 6:30 ») est transmise telle quelle à Translator (`protectTimes`, lib/translate.js). Sans ça, Translator a rendu « 6:30〜10:00 » par « 18:30 ถึง 10:00 » en thaï.

## Dictionnaire de noms propres (traduction)

- Réglage du director (設定) : jusqu'à 40 noms à ne pas traduire mot à mot (nom de l'hôtel, d'un bain, d'un plat, d'un lieu proche), avec une forme en alphabet latin facultative. Stocké dans `hotels.glossary` (JSON `[{ term, latin? }]`).
- `lib/translate.js` balise ces noms pour Translator (dictionnaire dynamique `<mstrans:dictionary>`) dans **toutes** les traductions de l'hôtel : chat, demandes, annonces, enquête, infos, lieux des alentours, installations, carte.
  - japonais, chinois simplifié et traditionnel : le nom d'origine est gardé ;
  - autres langues : la forme latine (ou le nom d'origine s'il n'y en a pas) ;
  - la forme latine écrite par un client redevient le nom d'origine pour le staff.
- Quand les formes diffèrent selon la langue, Translator est appelé deux fois (langues en kanji, autres langues), seulement si le texte contient un nom du dictionnaire.
- `POST hotels/{id}/glossary-test` (director) : essai d'une phrase avec le dictionnaire en cours d'édition (anglais, chinois traditionnel, coréen).
- Vaut pour les textes traduits ensuite : les traductions déjà enregistrées ne sont pas refaites.

## Photos dans le chat et les demandes

- Le client peut joindre une photo à un message du chat ou à une demande (surtout « 不具合 ») ; la réception peut en envoyer une dans le chat. Un message peut être une photo seule.
- La photo est réduite dans le navigateur (1280 px, JPEG) avant l'envoi, comme pour les objets trouvés (`app/src/photos.js`, commun à tous les écrans).
- Rangement : Blob `photos`, sous `{hotelId}/stay/{stayId}/` (`msg-…` pour le chat, `req-…` pour une demande). Les photos ne sont jamais publiques : `r/{code}/messages/{id}/photo` (client du séjour ou réception), `r/{code}/requests/{id}/photo` (client du séjour), `hotels/{id}/requests/{id}/photo` (staff avec le droit `requests`).
- **Au départ (check-out), toutes les photos du séjour sont effacées**, comme le chat (APPI) ; les demandes restent pour les statistiques, sans photo.
- Une demande « 不具合 » transformée en panne : sa photo est **copiée** dans la panne, qui la garde après le départ du client.

## Pannes (修理)

- Onglet « 修理 » pour tout le staff (droit `clean`) : signaler une panne avec photo, description, chambre ou lieu (`POST hotels/{id}/repairs`). Les photos sont privées, comme les objets trouvés (`repairs/{id}/photo`).
- Suivi par la réception, le responsable ou le director (droit `front`, `PATCH`) : **未対応 → 対応中 → 修理済** (ou rouvrir), avec une note facultative à chaque étape (artisan appelé, pièce commandée…), gardée dans l'historique de la panne.
- **Chambre hors service** (`outOfService`) : choisie au signalement ou plus tard. La chambre reste 使用不可 tant qu'au moins une panne non réparée le demande (recalculé à chaque changement). Elle est entourée de rouge dans l'onglet 客室, avec un filtre « 使用不可 », et un avertissement si une arrivée est prévue dedans (changer le client de chambre).
- Une demande « 不具合 » d'un client devient une panne d'un bouton dans l'onglet リクエスト (texte repris dans la langue de l'employé, chambre choisie).
- Page de la chambre : bandeau « 使用不可 » et lien vers la panne, ou bouton « このお部屋の不具合を報告 » (`?tab=repairs&room=`).
- Notifications push : nouvelle panne → réception et responsable (sauf celui qui signale) ; réparée → celui qui l'avait signalée.
- Le responsable peut supprimer une fiche (et sa photo).

## Arrivées prévues (import CSV)

- Pour **coexister avec un PMS** sans l'intégrer : la réception (droit `front`) importe le CSV des arrivées exporté par son PMS ou un tableur (bouton « 到着予定を取り込む » de l'onglet 客室).
- Colonnes reconnues par leur nom (japonais, anglais ou français) : **部屋 / room**, **到着日 / arrival**, **出発日 / departure**, et en option 人数, 言語, 備考. Dates `2026/12/27`, `2026-12-27`, `2026年12月27日` ou `20261227`. Langue en code (`en`, `zh-Hant`…) ou en nom (英語, 繁體中文, English…). Le fichier peut être en **UTF-8 ou Shift_JIS** (export Excel) : l'app essaie l'UTF-8, puis Shift_JIS. Une ひな形 se télécharge depuis le panneau.
- **Aperçu avant l'import** (`dryRun`) : nombre d'arrivées, dates, personnes, premières lignes, et les lignes refusées avec la raison (chambre inconnue, date illisible, départ avant l'arrivée, langue inconnue, doublon).
- Un nouvel import **remplace** les arrivées déjà importées pour les mêmes dates (un nouvel export corrige l'ancien). Les arrivées dont le départ date de plus de 30 jours sont effacées à chaque import.
- **Aucun nom de client** n'est importé : seulement chambre, dates, nombre de personnes, langue et remarque.
- Ce que voit le staff : en haut de l'onglet 客室, « 本日 到着 N · M名 / 出発 K » (cliquer filtre les chambres) ; sur les tuiles, « 着 2名 » (rouge si la chambre n'est pas encore faite) et « 発 » ; sur la page chambre, la carte « 本日の予定 ».
- Au **check-in**, la langue prévue est enregistrée comme langue du client : le chat traduit vers elle dès le début.
- Routes : `POST hotels/{id}/arrivals/import` (`{ csv, dryRun }`), `GET` et `DELETE hotels/{id}/arrivals`. Le plan du jour est ajouté à chaque chambre dans `GET hotels/{id}` et `GET r/{code}` (champ `plan`).

## Tableau de bord des demandes

- Onglet 統計, bouton « リクエスト » (à côté de « 清掃 ») : pour le responsable et le director (droit `manage`). Période 7, 30 ou 90 jours, comme le ménage.
- Chiffres : nombre de demandes, demandes encore ouvertes (toutes périodes), **temps de réponse** moyen et médian, part traitée en 15 minutes ; demandes par jour, par heure (heure du Japon), par type (avec le temps moyen), par langue du client, et les 10 chambres qui demandent le plus.
- Temps de réponse = « traitée » − « envoyée ». L'heure de traitement (`doneAt`) est enregistrée depuis cette version : les demandes traitées avant comptent dans les totaux, pas dans les temps. Au-delà de 24 h, on considère que la demande a été oubliée : hors moyennes.
- **Export CSV** de la période (`GET hotels/{id}/requests-export?days=`), une ligne par demande : date, chambre, type, texte d'origine et en japonais, langue, état, heure de traitement, qui, minutes. En UTF-8 avec BOM, pour qu'Excel lise le japonais.
- Calculé à la demande depuis la table `requests` (`GET hotels/{id}/requests-stats?days=`), sans table en plus.

## Objets trouvés (忘れ物)

- Onglet « 忘れ物 », pour tout le staff (droit `clean` : le ménage trouve la plupart des objets). Une fiche : photo (facultative), description, chambre ou lieu, qui l'a trouvé et quand, nombre de jours en stock (surligné à partir de 7 jours).
- La réception (droit `front`) note ce qu'est devenu l'objet : **返却済** (rendu au client), **警察へ届出** (remis à la police) ou **処分** (jeté), avec une note facultative (ex. « 郵送・着払い »). Une erreur se corrige avec « 保管中に戻す ». Le responsable (droit `manage`) peut supprimer une fiche, photo comprise.
- **Photos** : l'app les réduit avant l'envoi (1280 px au plus, JPEG ≈ 150–250 Ko), puis l'API les range dans **Azure Blob Storage** (conteneur privé `photos`, même compte et même chaîne de connexion que les tables ; Azurite en local). L'API vérifie le vrai type du fichier (JPEG, PNG ou WebP) et refuse plus de 2 Mo.
- Les photos ne sont jamais publiques : l'app les demande à l'API avec le jeton du staff (`GET hotels/{id}/lost/{itemId}/photo`), puis les affiche en `blob:`. Appui sur la miniature → photo en grand.
- Le client ne voit pas les objets trouvés.
- Temps réel : signal `lost` au groupe `hotel.<id>`.

## Annonces d'urgence

- La réception (droit `front`) envoie une annonce à **tous les clients de l'hôtel** : séisme, incendie, évacuation, coupure d'électricité ou d'eau, ou « autre ». Bouton en haut de l'onglet « 客室 », puis confirmation.
- Le **titre et la consigne type** de chaque sorte sont écrits à l'avance dans les 11 langues (`alertT_*`, `alertB_*` dans `app/src/i18n/guest.js`). L'annonce reste donc lisible même si Translator ne répond pas. Seul le message ajouté par le staff (point de rassemblement, durée…) est traduit, une fois, à l'envoi. Pour « autre », ce message est obligatoire (`alert_text_needed`).
- **Une seule annonce à la fois**, rangée sur l'hôtel (champ `alert`, JSON). `PUT hotels/{id}/alert` la crée ou la remplace, `DELETE hotels/{id}/alert` la termine. Le ménage voit l'annonce, mais ne peut ni l'envoyer ni la terminer.
- Le client la voit **en haut de chaque écran, même avant le code séjour** (`GET r/{code}` la renvoie dans `hotel.alert`, sans le nom de l'employé) : en cas d'incendie, un client sans code doit être prévenu aussi. Une nouvelle annonce fait vibrer le téléphone.
- Le staff voit un bandeau rouge sur tous les onglets tant qu'elle est en cours, avec « 終了する ».
- Temps réel : signal `alert` aux groupes `hotel.<id>` et `guests.<id>`. Sans Web PubSub, ou sur l'écran d'avant le code (pas de connexion), la page client relit l'annonce toutes les 20 secondes.
- Limite assumée : seuls les clients qui ont la page ouverte (ou qui la rouvrent) la voient. Ce n'est pas une alarme incendie, ni une notification push.

## Réservation de créneaux

- Le director crée les **installations réservables** (bain privé 貸切風呂, activité…) à partir de modèles déjà remplis : horaires, durée d'un créneau, places par créneau. Le nom et la description sont traduits à l'enregistrement, comme les infos de l'hôtel (20 installations au maximum).
- On réserve seulement pour **aujourd'hui et demain**, à l'heure du Japon (`lib/time.js`) : l'app accompagne le séjour en cours. Un séjour garde **un créneau par installation et par jour**.
- **Pas de double réservation.** Chaque place d'un créneau a sa propre clé (`facilityId_HHMM_place`). Pour réserver, l'API essaie d'écrire la place 0, puis 1… Si deux clients visent la dernière place au même moment, Table Storage n'accepte que la première écriture : l'autre reçoit « complet ». Pas besoin de verrou.
- Toutes les réservations d'un jour sont dans le même tiroir (`hotelId_date`) : le planning se lit en une seule requête.
- Le client voit seulement les places libres, jamais les chambres des autres. Il annule tant que le créneau n'a pas commencé.
- Le staff voit le planning du jour et du lendemain, réserve pour une chambre occupée (client qui appelle la réception) et annule.
- Au **départ** du client, ses réservations sont annulées : les places redeviennent libres. Supprimer une installation annule aussi ses réservations.

## Carte de l'hôtel

- Une carte **simple**, vue de haut : pour chaque étage, un quadrillage (jusqu'à 20 × 20 cases, 12 étages). Chaque case est vide, un couloir, une chambre ou un lieu (réception, bain, restaurant, ascenseur, escalier, toilettes, sortie, **sortie vers…** avec sa destination, boutique, distributeur, autre avec un nom libre).
- Les noms libres (destination d'une sortie, « autre ») sont **traduits une fois à l'enregistrement** dans les langues des clients. Un nom déjà traduit garde sa traduction : l'enregistrement automatique ne rappelle pas Translator à chaque appui. Un nom en kana ou en kanji est traduit comme du japonais (sinon « 別館 » était pris pour du chinois).
- Le director l'ouvre dans l'onglet « マップ ». **« Créer automatiquement »** pose les chambres de chaque étage de part et d'autre d'un couloir, avec l'ascenseur et l'escalier aux bouts, et la réception au premier étage. Ensuite, il choisit un outil et touche les cases. L'outil « chambre » passe tout seul à la chambre suivante. Chaque changement est enregistré une seconde après le dernier appui.
- La carte est rangée dans la ligne de l'hôtel (`plan`, JSON) : une seule lecture donne l'hôtel et sa carte. L'API la **nettoie** avant de l'enregistrer (`cleanPlan`, `functions/map.js`) : case hors du quadrillage, type inconnu, chambre d'un autre hôtel ou posée deux fois sont retirées, et la taille est limitée (Table Storage garde au plus 32 000 caractères par champ).
- Le staff peut afficher l'onglet Chambres **en carte** : chaque chambre à sa place, colorée selon l'état du ménage, avec les messages non lus.
- Le client voit « 館内マップ » après son code séjour : l'étage de sa chambre d'abord, sa chambre en couleur et la légende des lieux dans sa langue. Il voit les numéros des chambres, jamais leur état ni si elles sont occupées.

## Mini-jeu pour patienter

- Sur l'accueil du client, « ペア探しゲーム » ouvre un jeu des paires : 16 cartes, 8 paires d'objets de la chambre (clé, serviette, thé, bain, lit, sonnette, repas, Wi-Fi).
- Tout se passe dans le navigateur (`app/src/game.js`) : aucun appel à l'API, rien n'est envoyé à l'hôtel. Le record (le moins de coups) est gardé dans le navigateur du client (`localStorage`).
- Pendant une partie, les signaux temps réel (message, demande traitée) ne redessinent pas l'écran, pour ne pas effacer la partie. Le départ du client, lui, ferme le séjour comme partout.
- Les cartes ont un nom lisible par un lecteur d'écran (« Carte 3 » face cachée, le nom de l'objet une fois retournée), et l'animation est coupée si le téléphone demande moins de mouvement.

## Temps réel

- **Web PubSub** envoie de petits signaux : `message`, `request`, `room`, `booking`, `alert`, `lost`, `stay_end`. La page recharge alors ce qui a changé par l'API. Aucune donnée ne passe par le WebSocket, donc les droits restent vérifiés par l'API.
- Trois types de groupes :
  - `hotel.<id>` pour le staff de l'hôtel ;
  - `stay.<id>` pour le client d'un séjour ;
  - `guests.<id>` pour tous les clients connectés de l'hôtel (annonces d'urgence).
- Le jeton WebSocket donné au navigateur n'a **aucun droit** d'envoi ni de changement de groupe : il écoute seulement.
- Il expire après 2 h. La page se reconnecte alors toute seule, et aussi au retour sur l'onglet.
- Si Web PubSub n'est pas configuré, les pages se rafraîchissent toutes les 15 à 20 secondes.

## Notifications push (staff)

- **Web Push**, le standard des navigateurs : Android, ordinateur, et iPhone si le site est ajouté à l'écran d'accueil (iOS 16.4+, grâce au manifeste `manifest.webmanifest`). Pas d'APNs : l'app iOS native n'en reçoit pas encore.
- Envoyées quand l'employé n'a pas l'app à l'écran (`public/sw.js` n'affiche rien si une page est visible : l'app a déjà son son et son bandeau) :
  - nouvelle demande → droit `requests` ;
  - message d'un client → droit `front` (le ménage ne voit pas le chat) ;
  - annonce d'urgence → tout le staff, sauf l'employé qui l'a envoyée ;
  - contrôle « やり直し » → seulement l'employé qui avait fait le ménage.
- Le titre est dans la langue choisie par l'employé dans l'app ; le texte du client y est traduit quand la traduction existe. Une notification par chambre et par sorte (`tag`) : le dernier message remplace le précédent au lieu de s'empiler.
- Appui sur la notification → page de la chambre (ou de l'hôtel pour une annonce).
- **Activation** : la cloche de la barre du haut (même bouton que le son dans l'app). Le navigateur ne demande la permission qu'après un appui. L'abonnement est ensuite réenregistré à chaque ouverture d'une page de l'hôtel (`POST hotels/{id}/push`), avec la langue actuelle ; couper la cloche le supprime (`POST hotels/{id}/push/remove`).
- Le droit est **relu dans la base à chaque envoi** : un compte supprimé, désactivé ou qui change de métier ne reçoit plus ce qu'il n'a plus le droit de voir. Un abonnement refusé par le service push (404 / 410) est supprimé.
- Clés VAPID dans `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`. Sans elles, rien n'est envoyé et la cloche ne gère que le son.

## Langues

- Staff et director : 日本語 (par défaut), EN, FR, VI, ID. Le japonais est choisi sauf si le navigateur est dans une de ces autres langues. Le vietnamien et l'indonésien sont traduits depuis l'anglais par Translator puis corrigés à la main pour les textes courts : à faire relire par quelqu'un dont c'est la langue.
- Le director active dans 設定 les langues du staff en plus (« スタッフの言語（追加） ») : les messages, demandes, remarques de commande et commentaires d'enquête des clients sont alors aussi traduits en vietnamien ou en indonésien. Désactivé par défaut, car chaque langue ajoutée augmente le volume de traduction.
- Client : 11 langues (voir « Langues des clients »).

## Phases

1. **Fondations** ✅ : inscription director, connexion, hôtels, chambres (création en série « 101-120 »), comptes staff, QR imprimables, page `/r/:code` qui change selon le rôle.
2. **Vue staff** ✅ (version de base) : à faire / en cours / fait, dernière fois, commentaires par type, historique, arrivée et départ du client.
3. **Client** ✅ : demandes, chat temps réel avec le staff (Web PubSub), traduction automatique dans les deux sens (Translator).
4. **Carte de l'hôtel** ✅ (version simple) : quadrillage vu de haut par étage, création automatique, chambres, couloirs et lieux. Le staff peut afficher ses chambres sur la carte, colorées selon leur état, et le client trouve sa chambre et les lieux de l'hôtel.
5. **Mode chronométré** ✅ : scan au début, scan à la fin, puis « facile / normal / difficile ». L'onglet Stats du director montre les chambres faites par jour, et le temps moyen par employé et par chambre, sur 7, 30 ou 90 jours. Les chronos de plus de 3 h (fin oubliée) ne comptent pas dans les moyennes.

Pour le travail au quotidien :
- alertes sonores, vibration et bandeau quand une demande ou un message arrive. On peut les couper avec la cloche ;
- chambres groupées par étage, chaque étage repliable ;
- modification du numéro ou de l'étage d'une chambre, sans changer son QR ;
- réimpression d'un seul QR ;
- infos de l'hôtel pour les clients, traduites dans leur langue (première amélioration de la liste « 今後の改善予定 ») ;
- réservation de créneaux (bain privé, activité) par le client ou par le staff, sans double réservation ;
- carte simple de l'hôtel (troisième amélioration de la liste) ;
- métiers du staff : réception, ménage, responsable, avec des droits différents (quatrième amélioration) ;
- mini-jeu des paires pour faire patienter le client (cinquième amélioration).
6. **App iPhone** ✅ (staff et director, `ios/`) : SwiftUI, la même API sans aucun changement (le jeton passe déjà dans l'en-tête `x-hotel-token`). Vue d'ensemble des hôtels pour le director, ménage en deux gestes depuis la liste, chambre, chat traduit, demandes, réservations, statistiques, équipe. Le jeton est gardé dans le Keychain. Le temps réel suit `app/src/live.js` (Web PubSub, ou rafraîchissement toutes les 15 secondes). Le client reste sur le web. Détails : [ios/README.md](../ios/README.md).
