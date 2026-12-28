// Un adversaire à force réglable qui se trompe comme un humain.
// Presque toujours il joue un coup solide. De temps en temps il "ne voit pas" quelque chose :
// il joue alors un coup d'apparence normale, que Stockfish réfute par une fourchette, une prise en deux temps ou une attaque.
// Il ne pose jamais une pièce en prise gratuitement, sauf au niveau débutant.
import { rival } from './engine.js';
import { win } from './score.js';
import { Chess, keyOf } from './chess.js';
import { hanging } from './explain.js';
import { nameAt } from './book.js';

// miss : fréquence des fautes ; slack : petite imprécision tolérée le reste du temps ; naive : peut donner une pièce en un coup ;
// depth et wide : profondeur de calcul et nombre de coups comparés (9 et 24 par défaut).
// L'id est l'Elo annoncé, à l'échelle des bots de chess.com : le 1000 est calé sur le ressenti du joueur,
// les autres sur des matchs entre niveaux voisins (test/paliers.mjs). C'est une estimation.
export const LEVELS = [
  { id: '400', name: 'Débutant', miss: 0.52, slack: 12, naive: 0.32 },
  { id: '600', name: 'Très facile', miss: 0.4, slack: 10, naive: 0.16 },
  { id: '800', name: 'Facile', miss: 0.3, slack: 8, naive: 0.05 },
  { id: '1000', name: 'Comme tes adversaires', miss: 0.22, slack: 6, naive: 0 },
  { id: '1200', name: 'Un cran au-dessus', miss: 0.14, slack: 5.2, naive: 0 },
  { id: '1400', name: 'Solide', miss: 0.05, slack: 3.2, naive: 0 },
  { id: '1600', name: 'Costaud', miss: 0.015, slack: 1.8, naive: 0 },
  { id: '1800', name: 'Joueur de club', miss: 0, slack: 1.2, naive: 0, depth: 10, wide: 12 },
  { id: '2000', name: 'Fort', miss: 0, slack: 0.8, naive: 0, depth: 12, wide: 5 },
  { id: '2300', name: 'Très fort', miss: 0, slack: 0.4, naive: 0, depth: 14, wide: 3 },
  { id: 'max', name: 'Stockfish à fond' },
];
const LIMIT = 3000;
const pickBy = (list, w) => { let r = Math.random() * list.reduce((s, x) => s + w(x), 0); return list.find((x) => (r -= w(x)) <= 0) || list[0]; };

// Un coup naturel : développer, prendre, faire échec, roquer. Pas de promenade du roi ni de tour qui se tortille.
const natural = (ply, check) => (x) => { const m = x.m; return (m.captured ? 2 : 1) * (/\+/.test(m.san) ? 1.4 : 1) * (/O-O/.test(m.san) ? 3 : 1) * (/[nb]/.test(m.piece) && /[18]/.test(m.from[1]) ? 1.8 : 1) * (m.piece === 'k' && !/O/.test(m.san) && !check && ply < 60 ? 0.15 : 1) * (m.piece === 'p' && /[ah]/.test(m.from[0]) ? 0.5 : 1) * (m.piece === 'r' && ply < 30 ? 0.6 : 1); };
// Tous les coups adverses, du plus humain au moins humain, avec ce qu'ils coûtent. Toujours le même ordre : une ligne expliquée se rejoue à l'identique.
export async function human(fen, pool = rival) {
  const c = new Chess(fen), ply = (c.moveNumber() - 1) * 2 + (c.turn() === 'b' ? 1 : 0), nat = natural(ply, c.inCheck());
  const M = new Map(c.moves({ verbose: true }).map((m) => [m.from + m.to + (m.promotion || ''), m]));
  const { lines } = await pool.run({ fen, movetime: LIMIT, depth: 10, multipv: Math.min(30, M.size) });
  return lines.filter((l) => M.has(l.uci)).map((l) => { const x = { uci: l.uci, s: l.s, loss: win(lines[0].s) - win(l.s), m: M.get(l.uci) }; return { ...x, san: x.m.san, nat: nat(x) }; }).sort((a, b) => b.nat - a.nat || a.loss - b.loss);
}

// Trois secondes au plus par coup. Si le moteur plante, on recommence avec un neuf ; au pire, il joue un coup simple.
export async function botPlay(fen, id) {
  for (let k = 0; k < 2; k++) try { const u = await botMove(fen, id); if (u) return u; } catch (e) { console.warn('Bot relancé :', e.message); }
  const m = new Chess(fen).moves({ verbose: true }).sort((a, b) => 'pnbrq'.indexOf(b.captured) - 'pnbrq'.indexOf(a.captured))[0];
  return m.from + m.to + (m.promotion || '');
}
export async function botMove(fen, id, pool = rival) {
  const lv = LEVELS.find((l) => l.id === id) || LEVELS.find((l) => l.id === '1000');
  if (lv.miss === undefined) return (await pool.run({ fen, depth: 17, movetime: LIMIT })).lines[0].uci;
  const c = new Chess(fen), me = c.turn(), ply = (c.moveNumber() - 1) * 2 + (me === 'b' ? 1 : 0), check = c.inCheck();
  const legal = new Map(c.moves({ verbose: true }).map((m) => [m.from + m.to + (m.promotion || ''), m]));
  const { lines } = await pool.run({ fen, movetime: LIMIT, depth: lv.depth || 9, multipv: Math.min(lv.wide || 24, legal.size) });
  const top = win(lines[0].s);
  const list = lines.filter((l) => legal.has(l.uci)).map((l) => ({ uci: l.uci, s: l.s, loss: top - win(l.s), m: legal.get(l.uci) }));
  if (list.length === 1) return list[0].uci;
  const nat = natural(ply, check);
  // Au début, il suit la théorie : des ouvertures normales, variées.
  if (ply < 10) { const b = list.filter((x) => x.loss < 5 && nameAt(keyOf(x.m.after))); const usual = ply < 2 ? b.filter((x) => /^([edc][45]|Nf[36]|e6|c6|d6|g6)$/.test(x.m.san)) : b, l = usual.length ? usual : b; if (l.length) return pickBy(l, (x) => nat(x) * (ply < 2 && /^[ed][45]$/.test(x.m.san) ? 4 : 1) * Math.exp(-x.loss / 2)).uci; }
  if (Math.random() < lv.miss) {
    const naive = Math.random() < lv.naive, before = new Set(hanging(fen, me).map((h) => h.sq));
    // La faute doit être invisible au premier regard : aucune pièce nouvellement en prise.
    const shy = (x) => naive || !hanging(x.m.after, me).some((h) => /[nbrq]/.test(h.type) && (h.sq === x.m.to || !before.has(h.sq)));
    const bad = list.filter((x) => x.loss >= 9 && x.loss <= 45 && !x.m.promotion && shy(x));
    if (bad.length) return pickBy(bad, (x) => nat(x) * Math.exp(-Math.abs(x.loss - 18) / 12)).uci;
  }
  // Un mat en un ou une grosse prise évidente ne se rate pas ici : ils sortent de la liste des coups solides.
  const best = list[0];
  if (best.s.mate > 0 && best.s.mate <= 2) return best.uci;
  const ok = list.filter((x) => x.loss <= lv.slack && !(x.s.mate < 0 && best.s.mate === undefined) && (best.s.cp === undefined || x.s.cp === undefined || best.s.cp - x.s.cp < 90));
  return pickBy(ok, (x) => nat(x) * Math.exp(-x.loss / (lv.slack / 2.5))).uci;
}
