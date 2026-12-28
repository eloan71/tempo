// Explique un coup avec des mots simples. Le verdict vient toujours de Stockfish ;
// ici on cherche seulement la raison concrète : pièce en prise, fourchette, mat...
import { Chess, fromUci, turnOf, fmt, pvToSan, line } from './chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const LE = { p: 'le pion', n: 'le cavalier', b: 'le fou', r: 'la tour', q: 'la dame', k: 'le roi' };
export const UN = { p: 'un pion', n: 'un cavalier', b: 'un fou', r: 'une tour', q: 'la dame', k: 'le roi' };
const other = (c) => (c === 'w' ? 'b' : 'w');

export const withTurn = (fen, t) => { const p = fen.split(' '); if (p[1] !== t) p[3] = '-'; p[1] = t; return p.join(' '); };
function load(fen) { try { return new Chess(fen); } catch { return null; } }

// Bilan matériel d'une suite d'échanges sur une case, si le joueur au trait commence à prendre.
function exchange(c, sq) {
  const caps = c.moves({ verbose: true }).filter((m) => m.to === sq && m.captured && m.captured !== 'k');
  if (!caps.length) return 0;
  caps.sort((a, b) => VAL[a.piece] - VAL[b.piece]);
  c.move(caps[0]);
  const gain = VAL[caps[0].captured] - Math.max(0, exchange(c, sq));
  c.undo();
  return gain;
}

// Pièces du camp `color` que l'adversaire peut gagner tout de suite.
export function hanging(fen, color) {
  const c = load(withTurn(fen, other(color)));
  if (!c) return [];
  const targets = new Map(c.moves({ verbose: true }).filter((m) => m.captured && m.captured !== 'k').map((m) => [m.to, m.captured]));
  const out = [];
  for (const [sq, type] of targets) { const g = exchange(c, sq); if (g > 0) out.push({ sq, type, gain: g }); }
  return out.sort((a, b) => b.gain - a.gain);
}

function mateInOne(fen, color) {
  const c = load(withTurn(fen, color));
  if (!c) return null;
  for (const m of c.moves()) if (m.endsWith('#')) return m;
  return null;
}

export const MAT = (fen, col) => [...fen.split(' ')[0]].reduce((s, ch) => { const v = VAL[ch.toLowerCase()]; return !v || v === 100 ? s : s + ((ch < 'a') === (col === 'w') ? v : -v); }, 0);
function materialAfter(fen, pv, col) {
  const c = load(fen);
  let done = 0;
  for (const u of pv) { try { const m = c.move(fromUci(u)); done++; if (done >= 6 && !m.captured) break; } catch { break; } }
  return MAT(c.fen(), col) - MAT(fen, col);
}

const list = (a) => (a.length < 2 ? a[0] : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1]);

// Pièce adverse clouée : attaquée par la pièce qui vient de jouer, avec le roi juste derrière sur la même ligne.
function pinned(c, m) {
  if (!/[brq]/.test(m.piece)) return null;
  const f = m.to.charCodeAt(0), k = +m.to[1], op = other(m.color);
  const dirs = [...(m.piece !== 'r' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : []), ...(m.piece !== 'b' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [])];
  for (const [x, y] of dirs) {
    let hit = null;
    for (let i = 1; i < 8; i++) {
      const F = f + x * i, R = k + y * i;
      if (F < 97 || F > 104 || R < 1 || R > 8) break;
      const q = c.get(String.fromCharCode(F) + R);
      if (!q) continue;
      if (q.color !== op) break;
      if (hit) { if (q.type === 'k' && hit !== 'p') return hit; break; }
      if (q.type === 'k') break;
      hit = q.type;
    }
  }
  return null;
}

// L'idée d'un coup calme, lue sur l'échiquier : rien n'est affirmé sans l'avoir vérifié dans la position.
function quiet(c, m, pv) {
  const me = m.color, op = other(me), out = [], was = new Chess(m.before), next = pvToSan(m.after, pv.slice(1), 2)[1];
  const all = (b, color, types) => b.board().flat().filter((q) => q && q.color === color && types.includes(q.type));
  // Prépare une poussée centrale que Stockfish joue juste après, soutenue par ce coup.
  if (next && /^[de][45]$/.test(next) && !was.attackers(next, me).includes(m.from) && c.attackers(next, me).includes(m.to)) out.push(`il prépare ${next}, pour prendre le centre`);
  // Touche un pion central adverse, ou en défend un des siens.
  const mid = (color) => all(c, color, ['p']).filter((q) => /[de][45]/.test(q.square) && c.attackers(q.square, me).includes(m.to) && !was.attackers(q.square, me).includes(m.from));
  if (mid(op)[0]) out.push(`il met la pression sur le pion ${mid(op)[0].square}`);
  else if (mid(me)[0]) out.push(`il soutient le pion ${mid(me)[0].square}`);
  // Ouvre la diagonale d'un fou.
  if (m.piece === 'p') {
    const reach = (b, sq) => { let n = 0; for (const f of 'abcdefgh') for (let r = 1; r < 9; r++) if (b.attackers(f + r, me).includes(sq)) n++; return n; };
    const b = all(c, me, ['b']).find((q) => reach(c, q.square) >= reach(was, q.square) + 2);
    if (b) out.push(`il ouvre la diagonale du fou en ${b.square}`);
  }
  if (m.piece === 'r' && !all(c, me, ['p']).some((q) => q.square[0] === m.to[0])) out.push(`il met la tour sur la colonne ${m.to[0]}, sans pion devant elle`);
  if (/^O-O/.test(next || '')) out.push('il prépare le roque');
  // Petit coup de pion au bord : il interdit une case à un fou ou un cavalier adverse qui pouvait y aller.
  if (m.piece === 'p' && /[ah]/.test(m.to[0])) { const sq = { a: 'b', h: 'g' }[m.to[0]] + (+m.to[1] + (me === 'w' ? 1 : -1)); if (was.attackers(sq, op).some((s) => /[bn]/.test(was.get(s)?.type))) out.push(`il empêche une pièce adverse de venir en ${sq}`); }
  return out.slice(0, 2);
}

// Pourquoi ce coup est-il bon ?
function good_(fen, uci, s, pv = [uci]) {
  const c = load(fen);
  let m;
  try { m = c.move(fromUci(uci)); } catch { return { text: '', tag: 'plan' }; }
  const me = m.color, op = other(me), after = c.fen();
  if (c.isCheckmate()) return { text: "C'est mat.", tag: 'mat' };
  if (s?.mate > 0) return { text: `Ce coup force le mat en ${s.mate}.`, tag: 'mat' };
  const why = [];
  let tag = 'plan';
  if (m.captured) {
    if (VAL[m.captured] - Math.max(0, exchange(c, m.to)) > 0) { why.push(`il gagne ${UN[m.captured]} ${m.captured === 'q' ? 'adverse' : 'mal défendu' + (m.captured === 'r' ? 'e' : '')}`); tag = 'capture'; }
    else {
      why.push(`il prend ${LE[m.captured]}`);
      if (exchange(load(after), m.to) > VAL[m.captured] && s?.cp >= 100) why.push("c'est un sacrifice : si l'adversaire reprend, Stockfish garde l'avantage");
    }
  }
  const before = new Set(hanging(fen, op).map((h) => h.sq));
  const now = hanging(after, op).filter((h) => !before.has(h.sq));
  const check = c.inCheck();
  if (check) why.push('il fait échec');
  const big = now.filter((h) => VAL[h.type] >= 3);
  if (big.length > 1 || (check && big.length)) { why.push(`il attaque en même temps ${list([...(check ? ['le roi'] : []), ...big.map((h) => LE[h.type])])} : ${'np'.includes(m.piece) ? "c'est une fourchette" : "c'est une double attaque"}`); tag = 'fourchette'; }
  else if (now.length && (VAL[now[0].type] > 1 || !why.length)) why.push(`il menace ${LE[now[0].type]} en ${now[0].sq}`);
  const pin = pinned(c, m);
  if (pin && !now.some((h) => h.type === pin && big.length > 1)) { why.push(`il cloue ${LE[pin]} : ${/[qr]/.test(pin) ? 'elle' : 'il'} ne peut pas bouger librement, le roi est derrière`); if (tag === 'plan') tag = 'clouage'; }
  if (!check) { const mt = mateInOne(after, me); if (mt) { why.push(`il menace mat par ${fmt(mt)}`); tag = tag === 'plan' ? 'mat' : tag; } }
  const danger = hanging(fen, me).filter((h) => VAL[h.type] >= 3);
  const still = new Set(hanging(after, me).map((h) => h.sq));
  const saved = danger.find((h) => (h.sq === m.from ? !still.has(m.to) : !still.has(h.sq)));
  if (saved && !m.captured) { why.push(`il sauve ${LE[saved.type]} qui était en prise en ${saved.sq}`); if (tag === 'plan') tag = 'defense'; }
  const threat = !load(fen).inCheck() && mateInOne(fen, op);
  if (threat && !mateInOne(after, op)) { why.push(`il pare la menace de mat ${fmt(threat)}`); if (tag === 'plan') tag = 'defense'; }
  if (tag === 'plan' && (!why.length || check)) {
    if (m.isKingsideCastle() || m.isQueensideCastle()) why.push('il met ton roi à l\'abri et active ta tour');
    else if (/[nb]/.test(m.piece) && m.from[1] === (me === 'w' ? '1' : '8')) why.push('il développe une nouvelle pièce');
    else if (m.piece === 'p' && /[de]/.test(m.to[0]) && /[45]/.test(m.to[1])) why.push('il prend de la place au centre');
    const g = materialAfter(fen, pv, me);
    if (g >= 2) { why.push(`la suite gagne du matériel (environ ${g} points)`); tag = 'tactique'; }
  }
  if (!why.length) why.push(...quiet(c, m, pv));
  if (!why.length) return { text: "Pas de tactique immédiate : d'après Stockfish, c'est le coup qui garde la meilleure position.", tag };
  else if (tag === 'plan' && !m.captured && m.piece === 'p' && /[de][45]/.test(m.to)) why.push('il prend de la place au centre');
  const t = [...new Set(why)].slice(0, 3).join(', et ');
  // Avantage déjà net sans gain immédiat : on le dit, pour éviter de chercher une tactique qui n'existe pas.
  const calm = tag === 'plan' && s?.cp >= 200 ? ' Tu as déjà un net avantage : pas besoin de forcer, améliore tes pièces.' : '';
  return { text: t[0].toUpperCase() + t.slice(1) + '.' + calm, tag };
}

// Pourquoi ce coup est-il mauvais ? `reply` : suite de Stockfish après le coup ; `best` : ce qu'il fallait jouer.
function bad_(fen, uci, reply, best) {
  const c = load(fen);
  let m;
  try { m = c.move(fromUci(uci)); } catch { return { text: '', tag: 'positionnel' }; }
  const after = c.fen(), r = reply?.pv?.[0];
  const them = turnOf(after);
  let miss = '';
  if (best?.s?.mate > 0) return { text: `Tu avais un mat en ${best.s.mate} avec ${fmt(pvToSan(fen, best.pv, 1)[0])}.`, tag: 'mat-rate' };
  if (reply?.s?.mate > 0) return { text: `L'adversaire a maintenant un mat en ${reply.s.mate} : ${line(pvToSan(after, reply.pv, 5), after)}.`, tag: 'mat-permis' };
  const good = best && good_(fen, best.uci, best.s, best.pv);
  if (good && ['capture', 'fourchette'].includes(good.tag)) miss = ` Tu pouvais jouer ${fmt(pvToSan(fen, best.pv, 1)[0])} : ${good.text[0].toLowerCase() + good.text.slice(1)}`;
  if (r) {
    const rs = pvToSan(after, [r], 1)[0];
    const a = load(after);
    const rm = a.move(fromUci(r));
    const net = rm.captured ? VAL[rm.captured] - Math.max(0, exchange(a, rm.to)) : 0;
    const paid = m.captured ? VAL[m.captured] : 0;
    if (net > 0 && net > paid && paid && rm.to === m.to) return { text: `Tu prends ${LE[m.captured]}, mais ${fmt(rs)} reprend : tu donnes ${UN[m.piece]} pour ${UN[m.captured]}.${miss}`, tag: 'mauvais-echange' };
    if (net > 0 && net > paid) return { text: `${fmt(rs)} prend ${LE[rm.captured]} en ${rm.to}, qui n'est pas assez défendu${/[rq]/.test(rm.captured) ? 'e' : ''}.${miss}`, tag: VAL[rm.captured] >= 3 ? 'piece-en-prise' : 'pion-perdu' };
    const g = good_(after, r, reply.s, reply.pv);
    if (g.tag === 'fourchette') return { text: `L'adversaire répond ${fmt(rs)}. ${g.text}${miss}`, tag: 'fourchette' };
    if (miss) return { text: miss.trim(), tag: 'occasion-ratee' };
    const lost = materialAfter(after, reply.pv, them);
    if (lost >= 2) return { text: `La suite ${line(pvToSan(after, reply.pv, 5), after)} te coûte environ ${lost} points de matériel.`, tag: 'tactique' };
    return { text: `Rien n'est perdu tout de suite, mais après ${fmt(rs)} ta position devient plus difficile à jouer.`, tag: 'positionnel' };
  }
  return { text: miss.trim(), tag: miss ? 'occasion-ratee' : 'positionnel' };
}

export const TAGS = {
  'piece-en-prise': { you: "Tu laisses des pièces en prise", name: 'Pièces laissées en prise', tip: "Avant de jouer, regarde chaque pièce : est-ce que l'adversaire peut la prendre gratuitement après mon coup ?" },
  'occasion-ratee': { you: "Tu rates des cadeaux", name: 'Cadeaux non pris', tip: "Après chaque coup adverse, cherche d'abord les captures : a-t-il laissé quelque chose sans défense ?" },
  'mat-permis': { you: "Tu ne vois pas venir les mats", name: 'Mats encaissés', tip: "Quand l'adversaire approche sa dame de ton roi, cherche son échec le plus dangereux avant de jouer." },
  'mat-rate': { you: "Tu passes à côté de mats", name: 'Mats ratés', tip: 'Quand le roi adverse est exposé, regarde tous tes échecs, un par un.' },
  fourchette: { you: "Tu tombes dans les fourchettes", name: 'Fourchettes et doubles attaques', tip: 'Surveille les cases où un cavalier ou une dame adverse toucherait deux pièces à la fois.' },
  'mauvais-echange': { you: "Tes échanges te coûtent cher", name: 'Mauvais échanges', tip: "Avant de prendre, compte : combien d'attaquants, combien de défenseurs, et que vaut la pièce que tu risques ?" },
  'pion-perdu': { you: "Tu donnes trop de pions", name: 'Pions donnés', tip: 'Un pion gratuit de temps en temps finit par coûter la finale. Vérifie tes pions non défendus.' },
  tactique: { you: "Tu te perds dans les prises", name: 'Suites tactiques', tip: "Quand il y a des prises possibles, calcule la suite jusqu'à ce que ça se calme." },
  positionnel: { you: "Tes coups calmes manquent de plan", name: 'Choix de position', tip: 'Ce sont des fautes discrètes. À travailler après les pièces données.' },
};

// Une position bizarre ne doit jamais bloquer l'analyse : au pire, on affiche une phrase neutre.
const safe = (fn, tag) => (...a) => { try { return fn(...a); } catch (e) { console.warn('Explication impossible', a[0], a[1], e); return { text: '', tag }; } };
export const whyGood = safe(good_, 'plan');
export const whyBad = safe(bad_, 'positionnel');
