// Règles du jeu (chess.js), lecture de PGN et formatage des coups.
import { Chess } from 'chess.js';
export { Chess };

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// Clé d'une position : on ignore les compteurs, pour que deux ordres de coups
// différents menant à la même position soient reconnus comme identiques.
export const keyOf = (fen) => fen.split(' ').slice(0, 4).join(' ');
export const turnOf = (fen) => fen.split(' ')[1];
export const fromUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function play(fen, move) {
  const c = new Chess(fen);
  try {
    const m = c.move(typeof move === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) ? fromUci(move) : move);
    return { san: m.san, uci: m.from + m.to + (m.promotion || ''), fen: c.fen() };
  } catch { return null; }
}

// Arbre de positions partagé entre les parties : un début commun n'est calculé qu'une fois.
const root = { fen: START, key: keyOf(START), next: new Map() };
export function walk(sans, max = Infinity) {
  const out = [];
  let n = root;
  for (let i = 0; i < sans.length && i < max; i++) {
    let nx = n.next.get(sans[i]);
    if (nx === undefined) {
      const r = play(n.fen, sans[i]);
      nx = r && { ...r, key: keyOf(r.fen), next: new Map() };
      n.next.set(sans[i], nx);
    }
    if (!nx) break;
    out.push({ san: nx.san, uci: nx.uci, before: n, after: nx });
    n = nx;
  }
  return out;
}

// Rejoue une partie entière, sans garder les positions en mémoire.
export function replay(sans, startFen = START) {
  const c = new Chess(startFen);
  const out = [];
  let fen = c.fen();
  for (const s of sans) {
    let m;
    try { m = c.move(s); } catch { break; }
    const after = c.fen();
    out.push({ san: m.san, uci: m.from + m.to + (m.promotion || ''), before: fen, after, over: c.isGameOver() });
    fen = after;
  }
  return out;
}

export function pvToSan(fen, pv, max = 8) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    try { out.push(c.move(fromUci(u)).san); } catch { break; }
  }
  return out;
}

const FR = { N: 'C', B: 'F', R: 'T', Q: 'D', K: 'R' };
let french = true;
export const setNotation = (fr) => { french = fr; };
export const fmt = (san) => (french && san ? san.replace(/[NBRQK]/g, (c) => FR[c]) : san);

// "1. e4 e5 2. Cf3" à partir d'une liste de coups
export function line(sans, fen = START) {
  let [, t, , , , n] = fen.split(' ');
  n = +n || 1;
  return sans.map((s, i) => {
    const p = t === 'w' ? `${n}. ` : i === 0 ? `${n}... ` : '';
    if (t === 'b') n++;
    t = t === 'w' ? 'b' : 'w';
    return p + fmt(s);
  }).join(' ');
}

// Lecteur PGN qui garde les variantes : indispensable pour un répertoire Chessbook.
// Renvoie [{ headers, root }], chaque noeud étant { san, children }.
const SAN = /^(?:O-O(?:-O)?|[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[NBRQ])?|[a-h][1-8]-?[a-h][1-8][nbrq]?)[+#]*$/;
const PIECES = '♔♕♖♗♘♙♚♛♜♝♞♟', EN = { C: 'N', F: 'B', T: 'R', D: 'Q', R: 'K' };
export function parsePgn(text) {
  text = text.replace(/^%.*$/gm, '').replace(/[♔-♟]/g, (c) => 'KQRBN'[PIECES.indexOf(c) % 6] || '');
  // Notation française (Cf3, Fc4…) : aucune pièce anglaise ne commence par C, F, T ou D.
  const french = /(?:^|[\s.(])[CFTD][a-h1-8]?x?[a-h][1-8]/.test(text.replace(/\{[^}]*\}|\[[^\]]*\]|;[^\n]*/g, ' '));
  const games = [];
  let cur = null, node, stack, started;
  const begin = () => { const r = { san: null, children: [] }; cur = { headers: {}, root: r }; node = r; r.parent = null; stack = []; started = false; games.push(cur); };
  const re = /\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]|\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|1-0|0-1|1\/2-1\/2|\*|\d+\.+|[^\s(){}[\];*]+/g;
  let m;
  while ((m = re.exec(text))) {
    const t = m[0];
    if (m[1]) {
      if (!cur || started) begin();
      cur.headers[m[1]] = m[2].replace(/\\(.)/g, '$1');
      continue;
    }
    if (t[0] === '{' || t[0] === ';' || t[0] === '$') continue;
    if (!cur) begin();
    started = true;
    if (t === '(') { stack.push(node); node = node.parent || node; }
    else if (t === ')') node = stack.pop() || node;
    else if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) { if (!stack.length) cur.headers.Result ||= t; }
    else if (/^\d+\.+$/.test(t)) continue;
    else {
      let san = t.replace(/^\d+\.+/, '').replace(/[!?]+$/, '').replace(/0-0-0/, 'O-O-O').replace(/0-0/, 'O-O').replace(/^([a-h][1-8])-([a-h][1-8])/, '$1$2');
      if (french) san = san.replace(/^[CFTDR](?=[a-h1-8x])|(?<==?)[CFTD](?=[+#]*$)/, (c) => EN[c]);
      // Un coup nul (« je passe ») coupe la ligne : sans ça, la suite serait rangée à la mauvaise place.
      if (!SAN.test(san) && !/^(?:--|Z0|null)$/.test(san)) continue;
      const n = { san, children: [], parent: node };
      node.children.push(n);
      node = n;
    }
  }
  return games.filter((g) => g.root.children.length);
}

export function mainline(root) {
  const out = [];
  for (let n = root.children[0]; n; n = n.children[0]) out.push(n.san);
  return out;
}
