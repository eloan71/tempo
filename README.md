# Tempo, entraînement aux échecs

**Utiliser** : double-clique sur `Tempo.html` (Chrome ou Edge). Rien à installer.
Garde le fichier au même endroit. Tes données restent dans le navigateur, sauf si tu actives la synchro : Réglages > Télécharger une sauvegarde.

**Modifier** (Node.js requis) : `npm install`, puis `npm run build`. Le résultat est `dist/Tempo.html`.

- `src/lib/engine.js` : Stockfish, lancé en arrière-plan
- `src/lib/sources.js` : import chess.com, Lichess, PGN
- `src/lib/store.js` : ouvertures, erreurs, répertoire, révisions, coach
- `src/lib/explain.js` : phrases qui expliquent un coup
- `src/lib/cinq.js` : barre 5 couleurs, formules du Stockfish Evaluation Guide (GPL v3, github.com/hxim/Stockfish-Evaluation-Guide), regroupées d'après l'idée de Julien Song
- `src/lib/cloud.js` : synchro entre appareils par un dépôt GitHub privé `tempo-donnees` (la clé reste sur l'appareil)
- `src/ui/` : une page de l'app par fichier


Licences : Stockfish.js (GPL v3, source : github.com/nmrugg/stockfish.js), pièces de Colin M.L. Burnett (GPL v2+), icônes du menu Phosphor (MIT). Ce dépôt est donc publié sous GPL v3 (voir `assets/STOCKFISH-LICENCE.txt`).

Version en ligne : https://eloan71.github.io/tempo/ (branche `gh-pages`).
