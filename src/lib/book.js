// Noms d'ouvertures (base libre lichess-org/chess-openings), reconnus par position.
import book from '../../data/book.json';
const FAMILY = {
  'Sicilian Defense': 'Défense sicilienne', 'French Defense': 'Défense française', 'Caro-Kann Defense': 'Défense Caro-Kann',
  'Italian Game': 'Partie italienne', 'Ruy Lopez': 'Partie espagnole', 'Scotch Game': 'Partie écossaise', 'Scotch Gambit': 'Gambit écossais',
  "Queen's Gambit Declined": 'Gambit dame refusé', "Queen's Gambit Accepted": 'Gambit dame accepté', "Queen's Gambit": 'Gambit dame',
  "King's Gambit Accepted": 'Gambit roi accepté', "King's Gambit Declined": 'Gambit roi refusé', "King's Gambit": 'Gambit roi',
  "King's Indian Defense": 'Défense est-indienne', "King's Indian Attack": 'Attaque est-indienne', 'Nimzo-Indian Defense': 'Défense nimzo-indienne',
  "Queen's Indian Defense": 'Défense ouest-indienne', 'Grünfeld Defense': 'Défense Grünfeld', 'English Opening': 'Ouverture anglaise',
  'Scandinavian Defense': 'Défense scandinave', 'Pirc Defense': 'Défense Pirc', 'Modern Defense': 'Défense moderne', 'Alekhine Defense': "Défense Alekhine",
  'Slav Defense': 'Défense slave', 'Semi-Slav Defense': 'Défense semi-slave', 'Dutch Defense': 'Défense hollandaise', 'Benoni Defense': 'Défense Benoni',
  'Vienna Game': 'Partie viennoise', 'Four Knights Game': 'Partie des quatre cavaliers', 'Three Knights Opening': 'Partie des trois cavaliers',
  'Philidor Defense': 'Défense Philidor', "Petrov's Defense": 'Défense Petrov', 'Russian Game': 'Défense russe (Petrov)', "Bishop's Opening": 'Ouverture du fou',
  'London System': 'Système de Londres', "Queen's Pawn Game": 'Partie du pion dame', "King's Pawn Game": 'Partie du pion roi',
  'Indian Defense': 'Défense indienne', 'Bogo-Indian Defense': 'Défense bogo-indienne', 'Catalan Opening': 'Ouverture catalane',
  'Réti Opening': 'Début Réti', 'Zukertort Opening': 'Début Zukertort', "Bird Opening": 'Début Bird', 'Nimzo-Larsen Attack': 'Attaque Nimzo-Larsen',
  'Trompowsky Attack': 'Attaque Trompowsky', 'Ponziani Opening': 'Ouverture Ponziani', 'Center Game': 'Partie du centre', 'Danish Gambit': 'Gambit danois',
  "King's Knight Opening": 'Partie du cavalier roi', 'Englund Gambit': 'Gambit Englund', 'Nimzowitsch Defense': 'Défense Nimzowitsch',
};
export function nameAt(key) {
  const b = book[key];
  if (!b) return null;
  const [fam, ...rest] = b[1].split(': ');
  const f = FAMILY[fam] || fam;
  return { eco: b[0], family: f, name: rest.length ? `${f} : ${rest.join(' : ')}` : f };
}
export function nameOf(steps) { // dernier nom connu le long d'une ligne
  for (let i = steps.length - 1; i >= 0; i--) { const n = nameAt(steps[i].after.key); if (n) return n; }
  return null;
}
