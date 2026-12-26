// Thèmes, échiquiers et jeux de pièces proposés dans l'app.
export const THEMES = {
  nocturne: { name: 'Nocturne', text: 'Bleu nuit et lumière de lampe. Reposant pour les sessions du soir.', board: 'lagon', pieces: 'celtic' },
  boiserie: { name: 'Boiserie', text: 'Feutre vert et noyer, comme à la table du club.', board: 'noyer', pieces: 'cburnett' },
  arcade: { name: 'Arcade', text: 'Couleurs vives et gros boutons qui rebondissent.', board: 'menthe', pieces: 'rhosgfx' },
  gravure: { name: 'Gravure', text: 'Noir, blanc et rouge, comme un diagramme de livre imprimé.', board: 'hachures', pieces: 'chessnut' },
  classique: { name: 'Classique', text: 'Clair, neutre et discret.', board: 'ardoise', pieces: 'cburnett' },
};
export const BOARDS = { lagon: 'Lagon', noyer: 'Noyer', menthe: 'Menthe', hachures: 'Hachures', ardoise: 'Ardoise', tournoi: 'Vert tournoi' };
export const PIECES = { celtic: 'Celtique', fantasy: 'Royaume', rhosgfx: 'Jouet', chessnut: 'Gravées', cburnett: 'Standard', 'kiwen-suwi': 'Rigolotes' };
export const themeOf = (s) => (THEMES[s.theme] ? s.theme : 'boiserie');
export const boardOf = (s) => (BOARDS[s.board] ? s.board : THEMES[themeOf(s)].board);
export const piecesOf = (s) => (PIECES[s.pieces] ? s.pieces : THEMES[themeOf(s)].pieces);
