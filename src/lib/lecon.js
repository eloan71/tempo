// Lignes expliquées : l'idée de chaque coup, la suite du plan, à quoi sert un sacrifice, et quand la position est gagnée.
// Tout vient des calculs de Stockfish et de ce qu'on peut vérifier sur l'échiquier.
import { evaluate, lineOf, lossOf, noteOf, repAt, repMine, tree } from './store.js';
import { Chess, play, turnOf, keyOf, pvToSan, line, fmt } from './chess.js';
import { whyGood, whyBad, hanging, MAT, LE } from './explain.js';
import { win, neg } from './score.js';
import { five } from './cinq.js';
import { human } from './bot.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const KEYS = { roi: 'la sécurité du roi', pions: 'les pions', espace: "l'espace", activite: "l'activité de tes pièces" };
const low = (t) => t[0].toLowerCase() + t.slice(1);
export const points = (n) => `${n} point${n > 1 ? 's' : ''}`;
const mine5 = (fen, me) => { const r = five(fen), k = me === 'w' ? 1 : -1; return Object.fromEntries(Object.entries(r).map(([n, v]) => [n, v * k])); };
const run = (fen, pv) => { const out = [fen]; for (const u of pv) { const r = play(out.at(-1), u); if (!r) break; out.push(r.fen); } return out; };

// La pièce ou le pion que ce coup laisse prendre, et ce que l'adversaire y gagnerait sur le moment.
function offered(before, after, me) {
  const h = hanging(after, me).find((x) => x.gain > 0);
  if (!h) return null;
  const net = h.gain - (MAT(after, me) - MAT(before, me));
  if (net < 1) return null;
  const take = new Chess(after).moves({ verbose: true }).filter((m) => m.to === h.sq && m.captured).sort((a, b) => (VAL[a.piece] || 100) - (VAL[b.piece] || 100))[0];
  return take && { ...h, net, take: take.from + take.to + (take.promotion || '') };
}
// S'il prend : on suit la réponse de Stockfish et on regarde ce que tu obtiens en échange.
async function payoff(before, after, me, o) {
  const e = await evaluate(after, { need: [o.take] }), l = lineOf(e, o.take);
  if (!l) return null;
  const s = neg(l.s), F = run(after, l.pv), S = pvToSan(after, l.pv, 12), base = MAT(before, me);
  if (s.mate > 0) return { s, text: `le mat est forcé en ${s.mate}`, moves: S.slice(0, 6) };
  // Équilibre retrouvé pour de bon : on regarde après chaque coup adverse, quand il a eu le temps de reprendre.
  let back = 0;
  for (let k = 1; k < F.length; k += 2) if (F.slice(k).every((f, i) => i % 2 || MAT(f, me) >= base)) { back = k; break; }
  const end = Math.min(MAT(F.at(-1), me), MAT(F.at(-2) || F.at(-1), me)) - base;
  if (back && end >= 0) return { s, back: true, moves: S.slice(0, Math.max(3, Math.min(back + 1, 8))), text: end > 0 ? `tu reprends plus que ce que tu as donné (${points(end)} de mieux)` : 'tu récupères ce que tu as donné' };
  const a = mine5(before, me), b = mine5(F.at(-1), me), up = Object.keys(KEYS).map((k) => [k, b[k] - a[k]]).filter(([, v]) => v >= .4).sort((x, y) => y[1] - x[1]).slice(0, 2);
  return { s, moves: S.slice(0, 6), text: up.length ? `tu gagnes sur ${up.map(([k]) => KEYS[k]).join(' et ')}, et Stockfish préfère quand même ${win(s) >= 50 ? 'ta position' : 'ce choix'}` : `Stockfish juge que tu as assez en échange` };
}

// Une reprise n'est pas un gain : « il reprend le fou », pas « il gagne un fou ». `t` : la case où l'adversaire vient de prendre.
const taken = (fen, uci) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).captured ? uci.slice(2, 4) : null; } catch { return null; } };
function again(text, fen, uci, t) {
  const p = t === uci.slice(2, 4) && new Chess(fen).get(t);
  return p ? text.replace(/^Il (gagne|prend) [^,.]*/, `Il reprend ${LE[p.type]}`) : text;
}
// Les prochaines étapes de ton plan, tirées de la meilleure suite de Stockfish.
function plan(fen, pv, n = 3) {
  const F = run(fen, pv), out = [];
  for (let k = 2; k < pv.length && k < F.length - 1 && out.length < n; k += 2) {
    const san = play(F[k], pv[k])?.san; if (!san) break;
    const t = again(whyGood(F[k], pv[k], undefined, [pv[k]]).text, F[k], pv[k], taken(F[k - 1], pv[k - 1]));
    if (/^(Pas de tactique|$)/.test(t)) continue;
    out.push({ san, why: low(t).replace(/^il /, '').replace(/, et il .*$/, '').replace(/\.$/, '') });
  }
  return out;
}

// Le sacrifice et l'avantage ont leur propre explication ici : on les retire de la phrase.
const clean = (t) => t.replace(/, et c'est un sacrifice : si l'adversaire reprend, Stockfish garde l'avantage/, '').replace(' Tu as déjà un net avantage : pas besoin de forcer, améliore tes pièces.', '');
const memo = new Map();
const once = (k, f) => { if (!memo.has(k)) { if (memo.size > 600) memo.clear(); memo.set(k, f().catch((e) => { memo.delete(k); throw e; })); } return memo.get(k); };

// Un de tes coups, expliqué.
export const explainMine = (fen, uci, prev) => once(`m${fen}|${uci}|${prev?.uci}`, async () => {
  const me = turnOf(fen), r = play(fen, uci), e = await evaluate(fen, { need: [uci] }), l = lineOf(e, uci), loss = lossOf(e, uci) ?? 0, s = l?.s;
  const reply = l?.pv.length > 1 ? { s: neg(s), pv: l.pv.slice(1) } : null, over = new Chess(r.fen).isGameOver();
  const base = { uci, san: r.san, fen: r.fen, s, loss, g: noteOf(fen, uci, e), best: e.lines[0] };
  if (loss >= 5) return { ...base, bad: true, text: whyBad(fen, uci, reply, e.lines[0]).text, reply: reply?.pv[0] };
  let text = again(clean(whyGood(fen, uci, s, l?.pv).text), fen, uci, prev && taken(prev.before, prev.uci));
  const next = l && !(s.mate > 0 && s.mate < 3) ? plan(fen, l.pv) : [];
  if (/^Pas de tactique/.test(text)) text = next[0] ? `Un coup de préparation, pour jouer ${fmt(next[0].san)} ensuite.` : "Un coup utile : il améliore ta position sans rien donner.";
  const a = mine5(fen, me), b = mine5(r.fen, me), change = Object.keys(KEYS).map((k) => [k, b[k] - a[k]]).filter(([, v]) => v >= .25).sort((x, y) => y[1] - x[1]).slice(0, 2);
  const o = over ? null : offered(fen, r.fen, me), p = o && await payoff(fen, r.fen, me, o);
  // Un pion ou une pièce « offerts » : seulement si Stockfish est d'accord pour les laisser.
  const sac = p && { ...o, what: LE[o.type], ...p, start: r.fen };
  return { ...base, text, plan: next, change, sac };
});

// Un coup adverse, expliqué : son idée, ou ce qu'il laisse.
export const explainTheirs = (fen, uci, prev) => once(`t${fen}|${uci}|${prev?.uci}`, async () => {
  const r = play(fen, uci), e = await evaluate(fen, { need: [uci] }), l = lineOf(e, uci), loss = lossOf(e, uci) ?? 0;
  const a = loss >= 10 && !new Chess(r.fen).isGameOver() ? await evaluate(r.fen) : null;
  const text = again(whyGood(fen, uci, undefined, l?.pv).text, fen, uci, prev && taken(prev.before, prev.uci)).replace("ton roi à l'abri et active ta tour", "son roi à l'abri et active sa tour");
  return { uci, san: r.san, fen: r.fen, loss, g: noteOf(fen, uci, e), text: /^Pas de tactique/.test(text) ? 'Un coup calme, sans menace immédiate.' : text, punish: a?.lines[0] && { san: pvToSan(r.fen, a.lines[0].pv, 1)[0], text: clean(whyGood(r.fen, a.lines[0].uci, a.lines[0].s, a.lines[0].pv).text) } };
});

// Un tirage stable pour une position : la même ligne donne toujours les mêmes choix.
const dice = (k) => { let h = 7; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0; return ((h ^ (h >>> 13)) % 1000) / 1000; };

// Les réponses adverses à essayer : celles de ton répertoire, la meilleure défense, et les erreurs tentantes.
export const replies = (fen, color, how) => once(`r${how}${color}${fen}${repAt(color, keyOf(fen))?.moves.length || 0}`, async () => {
  const [H, e] = await Promise.all([human(fen), evaluate(fen)]), T = tree(color).get(keyOf(fen)), out = new Map(), find = (u) => H.find((x) => x.uci === u);
  const add = (u, kind) => { const san = play(fen, u)?.san; if (san && !out.has(u)) out.set(u, { uci: u, san, kind, loss: find(u)?.loss ?? 0, n: T?.moves.get(u)?.n || 0 }); };
  const mine = [...(repAt(color, keyOf(fen))?.moves || [])].sort((a, b) => (T?.moves.get(b.uci)?.n || 0) - (T?.moves.get(a.uci)?.n || 0) || (find(a.uci)?.loss ?? 9) - (find(b.uci)?.loss ?? 9));
  for (const m of mine.slice(0, 5)) add(m.uci, 'prevu');
  if (e.lines[0]) add(e.lines[0].uci, 'defense');
  const bait = H.filter((x) => x.loss >= 8 && x.loss <= 50 && !x.m.promotion && !(x.s.mate < 0 && x.s.mate >= -1)).sort((a, b) => b.nat * Math.exp(-Math.abs(b.loss - 18) / 14) - a.nat * Math.exp(-Math.abs(a.loss - 18) / 14)).slice(0, 2);
  for (const b of bait) add(b.uci, 'erreur');
  const L = [...out.values()];
  // Son coup par défaut : le répertoire d'abord. Ensuite, un joueur de ton niveau finit par se tromper ; en mode « au mieux », jamais.
  const seen = T && [...T.moves.values()].sort((a, b) => b.n - a.n)[0];
  let pick = mine[0]?.uci;
  if (!pick && how === 'humain') pick = seen?.n > 1 ? seen.uci : bait[0] && dice(keyOf(fen)) < .5 ? bait[0].uci : H.find((x) => x.loss < 6)?.uci;
  pick ||= e.lines[0]?.uci;
  if (pick) add(pick, 'naturel');
  return { pick, list: [...out.values()].sort((a, b) => (b.uci === pick) - (a.uci === pick)) };
});

// Sacrifices de la ligne : ce que tu as donné, quand, et quand c'est remboursé.
export function ledger(steps, color, sacs) {
  const out = []; let open = null;
  steps.forEach((s, k) => {
    const me = turnOf(s.before) === color;
    if (open && s.after && (MAT(s.after, color) >= open.base) && !me) { open.paid = { at: k, san: steps[k - 1]?.san }; open = null; }
    if (open && /#$/.test(s.san) && me) { open.paid = { at: k, san: s.san, mate: true }; open = null; }
    if (!me && !open) { const o = sacs[k - 1]; if (o && o.net >= 1 && s.uci.slice(2, 4) === o.sq && s.uci === o.take) { const base = MAT(steps[k - 1].before, color); if (MAT(s.after, color) < base) out.push(open = { at: k - 1, san: steps[k - 1].san, what: o.what, sq: o.sq, base, cost: base - MAT(s.after, color) }); } }
  });
  return out;
}

// Où en est-on ? « gagnee » : l'avantage est concret et l'adversaire n'a rien à reprendre.
export const LONG = 24; // demi-coups au plus après la fin du répertoire
export async function status(fen, color, extra) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { end: turnOf(fen) === color ? 'perdu' : 'mat' };
  if (c.isGameOver()) return { end: 'nulle' };
  if (turnOf(fen) !== color) return {};
  const e = await evaluate(fen), s = e.lines[0]?.s; if (!s) return {};
  // Calme : rien à perdre tout de suite, et plus de pièce gratuite à ramasser.
  const m = MAT(fen, color), calm = !hanging(fen, color).some((h) => h.gain >= 2) && !hanging(fen, color === 'w' ? 'b' : 'w').some((h) => h.gain >= 3) && !c.inCheck();
  if (extra < 0) return { s, m };
  if (s.mate > 0 && s.mate <= 6) return { s, m }; // le mat est proche : on va jusqu'au bout
  if (calm && ((s.cp >= 300 && m >= 3) || (s.cp >= 600 && m >= 2))) return { s, m, end: 'gagnee' };
  if (extra >= LONG) return { s, m, end: s.cp >= 150 ? 'mieux' : s.cp > -80 ? 'egal' : 'moins' };
  return { s, m };
}
export const pieces = (fen, color) => {
  const n = {}; for (const ch of fen.split(' ')[0].replace(/[^a-zA-Z]/g, '')) { const p = ch.toLowerCase(); if (p !== 'k') n[p] = (n[p] || 0) + ((ch < 'a') === (color === 'w') ? 1 : -1); }
  const W = { q: ['une dame', 'dames'], r: ['une tour', 'tours'], b: ['un fou', 'fous'], n: ['un cavalier', 'cavaliers'], p: ['un pion', 'pions'] };
  const say = (k) => Object.keys(W).filter((p) => n[p] * k > 0).map((p) => (Math.abs(n[p]) > 1 ? `${Math.abs(n[p])} ${W[p][1]}` : W[p][0])), join = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} et ${a.at(-1)}` : a[0]);
  return { plus: join(say(1)), minus: join(say(-1)) };
};
export { repMine, line };
