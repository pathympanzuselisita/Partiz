# 🎲 Partiz

Site de mini-jeux multijoueur en temps réel avec chat (Node.js + Socket.IO).

## Lancer
    npm install
    npm start
Puis ouvrir http://localhost:3000 (dans deux onglets pour tester seul).

## Mettre en ligne
- **Render** (comme Sniper Arena) : sur render.com, *New > Blueprint*, choisir ce dépôt. Le fichier `render.yaml` fait le reste.
  L'adresse sera du type `https://partiz.onrender.com`.
- **Fly.io** (serveurs à Paris) : `fly launch --no-deploy --copy-config` puis `fly deploy`.
- Vérification : `/api/health` répond `{"ok":true,...}`.
- Base de données :
  - **En ligne : PostgreSQL chez Neon** (gratuit, données conservées). Créer un projet sur neon.tech (région Europe, Frankfurt),
    copier la *Connection string* et la coller dans la variable `DATABASE_URL` sur Render. Les tables sont créées automatiquement.
  - **En local** (sans `DATABASE_URL`) : SQLite intégré à Node (≥ 22.13), fichier `partiz.db` dans `DATA_DIR` (défaut `./data`).

## Fonctionnalités
- Profils : pseudo + mot de passe, photo de profil, niveaux et XP (victoire +100, nul +40, défaite +20 ; passer du niveau N au N+1 demande 100 × N XP), fiche profil avec statistiques par jeu, classement
- Jeu en invité possible (sans niveaux)
- Partie rapide (matchmaking automatique) ou salon privé avec code / lien d'invitation
- Chat dans le salon + réactions emoji
- Compteur de victoires, revanche, joueurs en ligne
- Logique de jeu côté serveur (anti-triche)

## Jeux
| Jeu | Joueurs | Notes |
|---|---|---|
| Morpion | 2 | |
| Puissance 4 | 2 | |
| Pipopipette | 2 | Fermer un carré = rejouer |
| Dames | 2 | Règles internationales 10×10 : prise obligatoire et majoritaire, dames volantes, rafles |
| Billard | 2 | « 8 » : pleines contre rayées, fautes, bille en main. Physique simulée par le serveur |
| Couleurs Folles | 2 à 6 | Jeu de défausse : +2, +4, inversion, passe, joker |
| Le Menteur | 2 à 6 | Bluff : poser 1 à 4 cartes en annonçant la valeur, n'importe qui peut crier « Menteur ! » |
| Billard 2v2 | 4 | Équipes A/B qui jouent en alternance |
| Loup-Garou | 5 à 12 | Rôles des « Loups de Brumeval » : Loup-Garou, Villageois, Voyante, Sorcière, Chasseur, Cupidon, Petite Fille, plus Garde, Assassin (solo) et Pyromane (solo). L'hôte règle le nombre de loups, les rôles et les durées. Nuits chronométrées rôle par rôle, débat puis vote, chat de la meute la nuit, fantômes entre eux |

Les jeux à plusieurs démarrent quand l'hôte clique sur « Lancer la partie ».

Pour chaque jeu : ⚡ partie rapide, 🤖 contre des bots (XP divisée par 2), 🌍 partie publique (visible dans la liste,
rejoignable à tout moment : en cours de partie on regarde et on prend place à la manche suivante, éventuellement à la
place d'un bot), 🔒 partie privée (code ou lien). L'hôte peut ajouter / retirer des bots et rendre la partie publique ou privée.
Les bots (`bots.js`) ne voient que ce qu'un joueur voit (pas de triche sur les cartes cachées).

🐺 Loup-Garou : `games/loupgarou.js` (règles) ; `LG_SPEED=0.2` accélère les chronos pour tester.
Les captures d'écran sont dans `captures/`.

## Ajouter un jeu
1. Créer `games/monjeu.js` exportant `{ id, name, emoji, players | minPlayers+maxPlayers, init(premier, nbJoueurs), move(state, joueur, coup) }`.
   - `move` renvoie un message d'erreur (texte) si le coup est invalide, ou `{ say }` pour écrire dans le chat, et met à jour `turn`, `winner` ou `draw`.
   - `view(state, joueur)` (optionnel) : ce que voit chaque joueur (pour cacher les cartes des autres).
   - `anyTurn: true` (optionnel) : autorise des actions hors de son tour.
2. L'ajouter dans `games/index.js`.
3. Ajouter une fonction d'affichage `RENDER.monjeu` dans `public/client.js`.

## Profil PGU (Pathy's Gaming Universe)

Les profils se créent sur le launcher **PGU** : un seul profil pour tous les jeux.
Le launcher ouvre Partiz avec un badge signé (`#pgu=…`) ; le serveur le vérifie (`pgu.js`, clé publique
du launcher sur `/api/public-key`) puis connecte le joueur à son profil Partiz, créé au premier passage
avec le pseudo et la photo du profil PGU. Le mode invité reste disponible.

- Variable d'environnement facultative : `PGU_URL` (adresse du launcher, par défaut `https://pathysgaminguniverse.netlify.app`).
- Les anciennes routes `/api/register` et `/api/login` répondent maintenant « 410 » : les anciens profils ne servent plus.
