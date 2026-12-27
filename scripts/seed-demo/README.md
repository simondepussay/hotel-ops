# Compte de démonstration

Un script crée un compte director avec **3 hôtels fictifs**, pour montrer l'app à quelqu'un : chaque écran a du contenu.

| Hôtel | Type | Chambres | Ce qu'il montre |
|---|---|---|---|
| ホテル みなと桜 浅草 | hôtel de ville, 7 étages | 60 (201 à 710) | mode chronométré, 6 employés, stats sur 45 jours, location de kimono, salle de sport |
| 湯けむりの宿 月見庵 | ryokan, 3 étages | 22 | bains privés réservables, cérémonie du thé, carte avec « sortie vers l'annexe » |
| ゲストハウス こもれび 京都東山 | maison d'hôtes, 2 étages sans ascenseur | 11 | petite équipe (réception + ménage), vélos de location |

Dans chaque hôtel : des chambres à faire, en cours de ménage ou faites ; des séjours en cours avec leur code ; des demandes ouvertes ou traitées ; des chats dans plusieurs langues, dont un message non lu ; des commentaires dans l'historique ; 8 à 10 infos pour les clients ; une carte par étage ; des réservations pour aujourd'hui et demain.

**Tout est fictif** : noms d'hôtels, adresses (numéros 9-99), téléphones, réseaux et mots de passe Wi-Fi, employés et clients. Chaque hôtel le dit dans sa première info (« ※ デモ用の架空の… »).

## Lancer

```bash
npm run dev         # dans un premier terminal : Azurite + API + site
npm run seed:demo   # dans un second terminal
```

Le script peut être relancé autant de fois qu'on veut, sans créer de doublons. Il efface d'abord tout ce qui appartient au compte `demo` (y compris un hôtel créé à la main pendant une démo), puis recrée la démo. Les dates suivent l'heure actuelle (séjours en cours, ménages du jour, réservations d'aujourd'hui et de demain) : **relancer le script juste avant une démo**.

Les traductions des infos, des installations et des noms de la carte sont dans `translations.json`. Le script n'appelle Translator que pour un texte nouveau ou modifié (avec la clé de `api/local.settings.json`), puis l'ajoute au fichier. `--no-translate` n'appelle jamais Translator. Les demandes et les chats des clients sont déjà écrits dans les 7 langues (`phrases.mjs`).

Par défaut, le script n'écrit que dans **Azurite** (base locale). Il refuse une base Azure, sauf avec `--remote`. Dans ce cas, choisir d'autres mots de passe que ceux ci-dessous, qui sont publics :

```bash
DEMO_PASSWORD=… DEMO_STAFF_PASSWORD=… TABLES_CONNECTION=… npm run seed:demo -- --remote
```

## Identifiants (démo locale)

Ce sont des mots de passe de test, pour la base locale seulement.

**Director** (voit les 3 hôtels) : identifiant `demo`, mot de passe `demo-hotel-2026`.

**Staff** : mot de passe `demo-staff-2026` pour tous.

| Identifiant | Hôtel | Métier |
|---|---|---|
| `demo-asakusa-front` | みなと桜 浅草 | フロント |
| `demo-asakusa-front2` | みなと桜 浅草 | フロント |
| `demo-asakusa-hk1`, `demo-asakusa-hk2`, `demo-asakusa-hk3` | みなと桜 浅草 | 清掃 |
| `demo-asakusa-manager` | みなと桜 浅草 | マネージャー |
| `demo-tsukimian-front` | 月見庵 | フロント |
| `demo-tsukimian-hk1`, `demo-tsukimian-hk2` | 月見庵 | 清掃 |
| `demo-tsukimian-okami` | 月見庵 | マネージャー |
| `demo-komorebi-front` | こもれび | フロント |
| `demo-komorebi-hk` | こもれび | 清掃 |

Montrer un compte 清掃 à côté d'un compte フロント fait bien voir les droits : le ménage ne voit ni le code séjour ni le chat.

## Vue client

Une chambre par hôtel est préparée pour la vue client : séjour en cours, demandes, chat et une réservation demain. Ouvrir le lien sur `127.0.0.1` (une autre origine que `localhost`, pour ne pas mélanger avec la connexion staff), ou scanner le QR de la chambre depuis l'onglet QR.

| Hôtel | Chambre | Lien | Code séjour | Langue du client |
|---|---|---|---|---|
| みなと桜 浅草 | 305 | http://127.0.0.1:5180/r/HB5B6F2Y | `3050` | English |
| 月見庵 | 202 | http://127.0.0.1:5180/r/484ZQKWD | `2020` | 中文 |
| こもれび | 201 | http://127.0.0.1:5180/r/S3W9FHSQ | `2010` | Français |

Les codes des chambres ne changent pas d'une exécution à l'autre : un QR imprimé reste bon.

## Fichiers

- `index.mjs` : le script. Il écrit directement dans Table Storage, avec le code de l'API pour les mots de passe, les heures du Japon, le contrôle de la carte et les traductions.
- `hotels.mjs` : les 3 hôtels (chambres, carte, employés, infos, installations).
- `phrases.mjs` : demandes, chats et commentaires, écrits à la main dans les 7 langues des clients.
- `translations.json` : traductions déjà faites par Translator.

## Pages commerçant (coupons)

Le script affiche à la fin le lien de chaque page commerçant de la démo, avec son code PIN :
仲見世通り (PIN 1234), 月見の足湯 (PIN 2580), 二年坂・三年坂 (PIN 3456).
