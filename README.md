# TOC

Le jeu de TOC en équipes, sur ton téléphone : crée ta salle, invite tes amis et jouez ensemble. Aucun compte à créer pour jouer.

## Jouer

1. **Choisis ton perso** : un des 6 personnages, ta couleur et ton surnom (gardés sur le téléphone).
2. **Nouvelle partie** : avec qui (tous tes amis, une de tes bandes, ou des robots), à 4 ou 6, dans quel mode. Une table ouverte à tes amis s'affiche aussitôt sur leur une (« En direct »), et ceux qui n'ont pas l'app sous les yeux reçoivent une notification. Une partie lancée dans une bande ne prévient que ses membres, une partie contre des robots personne. Pour les autres, il y a le code `TOC-4821` et le lien.
   Si quelqu'un attend déjà à une table, l'app la propose avant d'en ouvrir une autre, par tous les chemins.
3. **Places libres** : « Appeler des amis », ou « Compléter avec des robots ». Quand la salle est pleine, il lance la partie (compte à rebours 3-2-1-TOC !).
4. **À ton tour** : touche une carte, puis la bille qui s'illumine si plusieurs sont possibles (le Valet demande aussi la bille à échanger, pour le 7, un tableau montre toutes les façons de partager les 7 pas entre deux billes et on touche celle qu'on veut, le Joker demande sa valeur), puis « Jouer ». Pas de chrono : tu prends le temps qu'il te faut.

### Finir une vraie partie

Une partie commencée sur un plateau en bois se termine dans l’app (« Nouvelle partie », puis « Finir une vraie partie »). Sur un seul téléphone : on pose les billes, on dit où en est la donne, puis le téléphone passe de main en main et chacun choisit ses cartes. La table s’ouvre, chacun entre avec le code, touche sa couleur et retrouve sa main.

- Le calcul est dans `src/app/reprise.ts` (testé), les écrans dans `src/ui/screens/reprise.ts`. L’état préparé attend dans `meta.reprise` (sans les mains, rangées tout de suite à leur place) ; `startGame` le reprend au lieu de distribuer.
- On ne connaît pas les cartes déjà jouées : la donne suivante repart d’un paquet neuf. Sans les Rebondissements.

### Les réactions et les pronostics

- **Réagir** : le bouton des réactions propose douze choses à lancer au joueur de son choix. Quatre gentillesses (cœur, bouquet, couronne, « Tope là ! » pour son partenaire) et huit farces (tomate, boule de neige, tarte, ballon d'eau, poulet, enclume, orage, réveil). Toute la table les voit passer d'un perso à l'autre ; celles qu'on reçoit arrivent sur sa bille, qui passe la tête au bas du plateau. Trois d'entre elles se proposent aussi sur la page BOUM. Contre des robots, ils répondent et réagissent entre eux. Il n'y a plus de phrases toutes faites : pour parler, il y a le chat.
- **Pronostics** : avant la première carte, deux questions secrètes (qui fera le premier BOUM, qui va gagner). La première réponse tombe au premier BOUM, le verdict est sur l'écran de fin. Rien à miser. Se coupe dans la pause ou avec « Ne plus demander ».

Si un joueur ferme l'app ou perd le réseau, son tour est joué à sa place au bout de 30 s, et il retrouve sa place en rouvrant le lien. Depuis un autre téléphone, on peut « Prendre sa place ». Sans réseau, la salle reste sur le téléphone et on joue contre les robots.

### Bandes (mêmes équipes, victoires cumulées)

Pour jouer souvent avec les mêmes personnes (entre voisins, par exemple) :

1. **Bandes → Créer** : un nom (« Les voisins du 12 ») et 4 ou 6 joueurs.
2. **Inviter** : chacun ouvre le lien (ou tape `T-4821` dans le champ code de l'accueil) et prend sa place. Les places forment les duos ; une fois tout le monde assis, les équipes ne changent plus.
3. **Jouer l'épisode** : une salle s'ouvre, chacun y retrouve sa place, les autres membres sont prévenus. Le deuxième qui touche le bouton s'assoit à la table du premier.
4. À chaque fin de partie, la victoire s'ajoute à l'équipe gagnante. La page de la bande montre le score et les dernières parties.

Si l'app a été fermée pendant une partie en ligne, l'accueil propose « Reprendre ».

### Installer sur l'écran d'accueil

- **iPhone** (Safari) : bouton Partager, puis « Sur l'écran d'accueil ».
- **Android** (Chrome) : menu ⋮, puis « Installer l'application ».

### Le mode de jeu

Classique ou Rebondissements, plus des **règles maison** (Roi à 13, jokers…, ou tirées au sort). Le mode se choisit à la création, se lit sur le ticket de la salle (« Changer », pour l'hôte), se change à chaque épisode d'une bande, et « Revanche ! » le repropose avant de repartir. Le dernier choix est gardé pour la fois suivante.

## Règles

- 4 joueurs (2 équipes) ou 6 joueurs (3 équipes de 2), partenaires face à face, 4 billes chacun dans sa réserve.
- **16 trous par joueur**, comme sur le vrai plateau. On sort sur son trou de départ, on fait le tour, puis on entre dans ses 4 trous de maison depuis le trou juste avant son départ.
- Donnes de 5, 4 puis 4 cartes (paquet neuf tous les trois tours ; deux paquets à 6 joueurs). Au début de chaque donne, chacun passe une carte face cachée à son partenaire.
- On doit jouer une carte à son tour. Sans coup possible, on défausse sa main et on passe jusqu'à la donne suivante.
- **As** : sortir ou avancer de 1. **Roi** : sortir seulement. **4** : reculer de 4 ; une bille en maison peut aussi en ressortir à reculons par son trou d'entrée, sans sauter de bille de sa maison (jamais obligatoire : si c'est le seul coup, on peut défausser). **7** : avancer un pion de 7, ou partager les 7 pas entre deux pions ; il ne prend pas les pions qu'il dépasse. **Valet** : échanger un de ses pions avec un autre pion du circuit (de son équipe ou adverse). **Toutes les autres cartes** avancent de leur valeur (Dame 12, 10, 9, 8, 6, 5, 3, 2). Pas de joker.
- S'arrêter sur une bille la renvoie dans sa réserve (même celle d'un partenaire). Une bille tout juste sortie bloque son trou de départ.
- Entrée en maison au compte exact, sans sauter de bille, jamais en reculant.
- Quand un joueur a rentré ses 4 billes, il joue celles de son partenaire. L'équipe gagne quand toutes ses billes sont rentrées.

### Règles maison (à la création, dans la salle, ou avant une revanche)

| Variante | Par défaut | Effet |
|---|---|---|
| `kingThirteen` | non | Le Roi avance aussi de 13. |
| `jackEleven` | non | Le Valet avance de 11 au lieu d'échanger. |
| `sevenAnyPawns` | non | Le 7 se partage entre autant de pions qu'on veut. |
| `sevenNoPassCapture` | oui | Le 7 ne prend que les billes sur lesquelles on s'arrête (désactivé : il prend aussi celles qu'il dépasse). |
| `jokers` | 0 | 2 jokers par paquet, qui remplacent n'importe quelle carte. |
| `fiveOthers` | non | Le 5 fait avancer de 5 la bille d'un autre joueur. |
| `discardOne` | non | Sans coup possible, on défausse une seule carte au choix. |
| `rescueExit` | non | Sortie de secours : après deux donnes de suite passées sans bille sur le parcours (celles en maison ne comptent pas) ni carte pour sortir, on peut, à la donne suivante et toujours sans As, Roi ni Joker, défausser deux cartes au choix pour sortir une bille. |
| `startBlocks` | oui | La bille tout juste sortie ne peut être ni dépassée ni prise. |
| `rebondissements` | non | Les cartes Rebondissement (ci-dessous). |

### Les cartes Rebondissement

Un paquet de 14 cartes à part (2 Capes, 2 Barrages, 2 Sosies, 1 de chacune des autres), avec son interrupteur en tête des règles.

- **On en pioche une** quand un adversaire renvoie une de ses billes, ou quand on passe sa donne sans bille sur le parcours. Une seule en main. Jamais pour un BOUM qu'on fait (mesuré : ça aide ceux qui mènent déjà).
- **On la joue** à son tour, avant sa carte ; une seule par équipe et par donne. Dernière page : dès qu'une équipe a 6 billes rentrées, les rouges et les bleues ne se jouent plus.
- Un effet ne fait jamais perdre toute sa main : si c'est lui qui empêche de jouer, on ne défausse qu'une carte.

| Carte | Quand | Effet |
|---|---|---|
| Cape de héros | en plus | Une de ses billes : ni BOUM (de personne), ni Valet, jusqu'à son prochain tour. |
| Barrage | en plus | Un rocher dans le trou libre juste derrière une de ses billes : les adversaires ne le franchissent pas et ne s'y posent pas. Il s'efface si une bille de son camp s'y arrête. |
| Double page | en plus | Deux cartes d'affilée. Si la 2e ne peut pas se jouer, le tour passe, sans défausse. |
| Mains croisées | avant | Échange toute sa main avec un adversaire qui a autant de cartes. |
| Pickpocket | avant | Une carte au hasard d'un adversaire contre une des siennes. |
| Sosie | avec | Une de ses cartes prend la valeur de la dernière posée au milieu. |
| Évasion | à la place | Défausse une carte, une bille sort de la réserve. |
| Boomerang | hors de son tour | Part tout seul : la bille adverse qui renvoie une des siennes repart aussi (sauf sous une cape, ou si elle est de son propre camp pendant un quart de tour). |
| Quart de tour | à la place | Le plateau tourne : chacun, lanceur compris, joue un tour avec les billes de son voisin de gauche. Les billes rentrées ne bougent pas, pas de tour en plus, et on ne fait pas gagner le voisin. |
| Marche arrière | à la place | Pendant un tour, les cartes de 2 à 10 des adversaires font reculer une bille du parcours (le 7 n'est plus partagé). |
| Trêve | en plus | Pendant un tour, on ne s'arrête plus sur une bille. |

## Technique

- Vite + TypeScript, sans framework. Interface d'après la maquette `design_handoff_toc_mobile/` (polices Baloo 2 et Nunito, style « argile »).
- `src/engine/` : moteur de règles pur (aucune dépendance), testé avec Vitest. `legalMovesFor(state, place, carte)` donne les coups d'une carte ; `applyMove` valide et applique.
- `src/ui/kit/` : couleurs, composants (boutons, avatars, billes, cartes). `src/ui/screens/` : les écrans. `src/ui/board/geom.ts` : la géométrie du plateau de la maquette (`geom(N)`).
- `src/app/game-source.ts` : source de partie commune ; `LocalGame` (robots, sans réseau) et `OnlineGame` (`src/net/session.ts`).
- Firebase Realtime Database + connexion anonyme (et Google pour garder sa progression), offre gratuite, sans Cloud Functions. Les deux fournisseurs, Anonyme et Google, doivent rester activés dans la console Firebase. Les données sont sous `v2/` (l'ancienne version du jeu garde les siennes à la racine). Chaque coup est validé par le moteur puis écrit en une seule mise à jour ; les règles refusent toute écriture dont la version n'est pas `version + 1`. Les mains sont sous `v2/hands/<salle>/<place>`, lisibles par le joueur assis, ou par la table si la place est un robot ou un joueur déconnecté (le téléphone « meneur », celui de l'hôte, joue pour eux). Les Rebondissements tenus sont rangés avec la pioche (`v2/decks/<salle>` : `{ pioche, rebond }`), l'état public dit seulement qui en tient un. Pour Mains croisées et Pickpocket, le téléphone du joueur visé répond tout seul (`rebond.demande`) ; au bout de 10 s sans réponse, l'échange se fait s'il est parti, et s'annule s'il est là mais muet (app trop ancienne). La main d'un joueur présent n'est jamais ouverte par un autre.
- Les réactions (`src/app/lancers.ts`, `src/ui/board/lancers.ts`) passent par `emotes/<place>` : `t` reste un texte lisible (« 🍅 pour Coco »), que les anciennes versions affichent en bulle ; `k` et `a` disent quoi et sur qui. Leurs images viennent de `blender/lancers.py` puis `blender/planches_lancers.py`.
- Les pronostics (`src/app/pronos.ts`, `src/ui/pronos.ts`) sont rangés dans la fiche de chaque joueur de la salle (`players/<uid>/prono`, et `boum1` : le premier BOUM que son téléphone a vu ; le plus ancien fait foi), jamais dans l'état de la partie, qu'une ancienne version réécrirait sans eux. Le vote d'un robot se calcule (le même partout). Le secret est celui de l'écran : une salle se lit par tout joueur connecté.
- Les tables ouvertes (`src/net/tables.ts`) : chaque joueur assis dans une salle qui attend l'annonce dans sa présence (`v2/status/<uid>/table`), les parties d'une bande le sont aussi dans sa fiche (`members/<uid>/room`). Chaque téléphone suit la fiche et les places de ces salles, jamais la partie, et ne garde que celles où il peut s'asseoir (`tableFrom`). `openOnlineRoom` (`src/main.ts`) est le seul endroit qui crée une salle : c'est là que se fait la garde contre les doublons. Les modes et règles maison sont dans `src/app/modes.ts`. Rien de tout cela ne change les règles de la base ni le service de notifications.
- Vocabulaire : à l'écran, « Amis » (onglet des amis) et « Bandes » (groupes fixes, victoires cumulées). Dans le code et la base, une bande s'appelle encore `league`, son onglet `albums` et son adresse `/tournoi/<code>` : les liens déjà partagés (`?t=4821`) et les données restent valables.
- PWA (vite-plugin-pwa), hébergée sur GitHub Pages.

## Avatars et rendus Blender

Chaque joueur compose son avatar dans l'atelier (`src/ui/screens/atelier.ts`, « Mon avatar » sur la une) : yeux, bouche, coiffure, chapeau, oreilles, lunettes, tenue, couleurs. Sa recette tient en quelques caractères dans le champ `char` du profil (`src/ui/kit/recette.ts`) : elle suit le perso partout, sans changement dans la base. Les listes de pièces ne s'allongent que par la fin.

Les images viennent de scripts Blender (dossier `blender/`, Blender 5.3 ou plus récent ; Python avec Pillow et NumPy). `T` est un dossier de travail quelconque :

```bash
node blender/exporter-geometrie.mjs                      # les trous du plateau, depuis src/ui/board/geom.ts (serveur lancé avant)
python blender/peinture.py T                             # les couleurs du plateau
blender -b --factory-startup --python blender/plateau.py -- T 4   # puis 6
python blender/assembler.py T                            # → public/rendus/plateau*.webp
blender -b --factory-startup --python blender/billes.py -- T      # de même : effets.py, lettres.py
python blender/planches.py T                             # → public/rendus et src/ui/rendus-data.ts
blender -b --factory-startup --python blender/avatar.py -- T      # ou une seule pièce : -- T chapeau_tuque
python blender/planches_avatar.py T                      # → public/rendus/avatar et src/ui/kit/pieces-data.ts
```

Sans une image, le dessin d'origine s'affiche à sa place. Après un changement d'images, augmenter le numéro du cache `rendus-1` dans `vite.config.ts`. `node scripts/film.mjs <dossier> boum film` tourne une séquence dans le vrai jeu.

Les Rebondissements ont leurs propres volumes (rocher, drapeau, boomerang, cape, loupe) et leurs dessins de cartes :

```bash
blender -b --factory-startup --python blender/rebond.py -- T
python blender/planches_rebond.py T      # → public/rendus/rebond-*-film.webp, rebond-loupe.webp et src/ui/rebond-data.ts
node scripts/rebond-dessins.mjs          # → public/rendus/rebond-*.webp (serveur lancé avant)
```

Leurs règles : `src/engine/effets.ts` (ce que chaque effet interdit, et quand il s'éteint) et `src/engine/rebond.ts` (les 11 cartes). Leurs mises en scène : `src/ui/board/rebonds.ts`. `node scripts/film.mjs <dossier> rb-quart film` en tourne une (`TOC_PAR=1` : jouée par un robot) ; `node scripts/rebond-equilibre.mjs 6000 4` mesure l'équilibre entre robots.

## Développer et mettre à jour

```bash
npm install
npm run dev          # serveur local
npm test             # moteur, simulation de parties, géométrie du plateau
npm run build        # build de production
npm run test:e2e     # tests Playwright (iPhone, Android, petit écran)
npm run icons        # régénère les icônes à partir de public/favicon.svg
```

Ajouter `?demo` à l'adresse montre des données de démonstration (amis, classement, chat) ; `#/vitrine` montre tous les composants.

Scripts de vérification (serveur `npx vite --port 5180` lancé avant) :

- `node scripts/capture.mjs <dossier> /accueil=nom …` : captures d'écran au format téléphone (`TOC_DEMO=1` pour les données de démo).
- `node scripts/partie-check.mjs <dossier> 4|6` : joue un début de partie contre les robots.
- `node scripts/online-check.mjs <dossier>` : vraie partie en ligne entre deux navigateurs (`TOC_ABSENT=1` : un joueur part en cours de partie).
- `node scripts/social-check.mjs`, `scripts/tournoi-check.mjs`, `scripts/reprise-check.mjs` : amis et chat, tournoi à quatre, partie interrompue puis reprise.

Tout push sur `main` relance les tests puis redéploie le site sur GitHub Pages (`.github/workflows/deploy.yml`).

- **Configuration Firebase** : `src/net/firebase-config.ts`. Ces valeurs sont publiques par nature ; la sécurité repose sur `database.rules.json`.
- **Règles de sécurité** : après une modification de `database.rules.json`, les republier avec `npx firebase-tools deploy --only database`.
- Les salles de plus de 7 jours sont supprimées automatiquement lors de la création de nouvelles salles.
