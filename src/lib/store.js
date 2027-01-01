// L'état de l'application : parties, analyses, cartes d'entraînement, répertoire, réglages.
import { useEffect, useState } from 'preact/hooks';
import * as db from './db.js';
import { Chess, START, walk, replay, play, keyOf, turnOf, parsePgn, setNotation, fmt } from './chess.js';
import { background, instant } from './engine.js';
import { win, neg, grade, accuracy, LEVELS } from './score.js';
import { nameAt, nameOf } from './book.js';
import { whyBad, withTurn } from './explain.js';
import { chesscom, lichess } from './sources.js';

const DAY = 864e5;
export const S = {
  loaded: false, error: null, games: [], evals: new Map(), cards: new Map(), reviews: new Map(),
  rep: { w: {}, b: {} }, jobs: [],
  fill: null, // « Compléter les trous » : en cours ou dernier bilan
  lessons: {}, // lignes expliquées déjà suivies : { id: { n, at, path } }
  log: {}, // activité par jour, pour le plan du coach
  logs: {}, since: null, // activité des autres appareils, et date du début de la synchro
  repT: { w: {}, b: {} }, setT: {}, // dates de modification, pour la synchro
  settings: {
    chesscom: PSEUDO, lichess: '', max: 500, lastSync: 0, classes: ['blitz', 'rapid', 'classical', 'daily'],
    openingPly: 24, depth: 14, notation: 'fr', theme: 'boiserie', board: 'auto', pieces: 'auto', sound: true,
  },
};
let version = 0;
const subs = new Set();
export function bump() { version++; subs.forEach((f) => f(version)); }
export function useStore() {
  const [, set] = useState(0);
  useEffect(() => { subs.add(set); return () => subs.delete(set); }, []);
  return S;
}

export async function init() {
  try {
    const [g, e, c, r, kv] = await Promise.all(['games', 'evals', 'cards', 'reviews', 'kv'].map(db.all));
    S.games = g.sort((a, b) => b.date - a.date);
    S.evals = new Map(e.map((x) => [x.id, x])); S.cards = new Map(c.map((x) => [x.id, x])); S.reviews = new Map(r.map((x) => [x.id, x]));
    for (const { id, v } of kv) { if (id === 'settings') Object.assign(S.settings, v); else if (id === 'rep') S.rep = v; else if (id === 'log') S.log = v; else if (id === 'play') S.play = v; else if (id === 'logs') S.logs = v; else if (id === 'repT') S.repT = v; else if (id === 'setT') S.setT = v; else if (id === 'fill') S.fill = v; else if (id === 'lessons') S.lessons = v; }
    stampRep(1);
    // Une seule fois : les positions ratées ces dernières heures attendent demain (avant, elles revenaient aussitôt).
    if (!S.settings.retry1) { S.settings.retry1 = true; db.put('kv', { id: 'settings', v: S.settings }); for (const c of S.cards.values()) if (c.miss && !c.box && Date.now() - c.due < DAY / 2) saveCard({ ...c, due: Date.now() + DAY * .75 }); }
    if (!S.settings.look2) Object.assign(S.settings, { theme: 'boiserie', board: 'auto', pieces: 'auto', look2: true }); // thème par défaut
    for (const g of S.games) { const r = S.reviews.get(g.id); if (r && !r.mats && !r.past) missedMates(g, r); } // parties relues avant l'arrivée de cet exercice
    navigator.storage?.persist?.();
  } catch (x) { S.error = "Le navigateur bloque l'enregistrement des données. Ouvre l'app hors navigation privée, dans Chrome ou Edge."; console.error(x); }
  setNotation(S.settings.notation === 'fr');
  S.loaded = true;
  bump();
}
const kv = (id, v) => db.put('kv', { id, v });
// Appelé à chaque changement à partager avec tes autres appareils.
let touch = () => {};
export const onTouch = (f) => { touch = f; };
// Réglages propres à l'appareil : ils ne se synchronisent pas.
const LOCAL = ['lastSync', 'asked', 'retry1', 'look2', 'max', 'depth', 'sound'];
export function setSettings(p) {
  const k = Object.keys(p).filter((x) => !LOCAL.includes(x) && JSON.stringify(p[x]) !== JSON.stringify(S.settings[x]));
  if (k.length) { for (const x of k) S.setT[x] = Date.now(); kv('setT', S.setT); touch(); }
  Object.assign(S.settings, p); setNotation(S.settings.notation === 'fr'); kv('settings', S.settings); bump(); }

const today = () => new Date().toLocaleDateString('sv');
export function logDone(what, n = 1) { const d = (S.log[today()] ||= {}); d[what] = (d[what] || 0) + n; kv('log', S.log); touch(); bump(); }
// Activité d'un jour, tous appareils confondus. Avant le début de la synchro, les journaux peuvent être des copies : on prend le plus rempli.
function dayLog(d) {
  const out = {}, copy = {};
  for (const { log, since } of [{ log: S.log, since: S.since }, ...Object.values(S.logs)]) for (const [k, n] of Object.entries(log[d] || {})) if (since && d > since) out[k] = (out[k] || 0) + n; else copy[k] = Math.max(copy[k] || 0, n);
  for (const k in copy) out[k] = (out[k] || 0) + copy[k];
  return Object.keys(out).length ? out : null;
}
const logDays = () => new Set([S.log, ...Object.values(S.logs).map((x) => x.log)].flatMap(Object.keys));
export const doneToday = (what) => dayLog(today())?.[what] || 0;

// Jours d'entraînement d'affilée (aujourd'hui compte dès le premier exercice).
export function streak() {
  const day = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return d.toLocaleDateString('sv'); };
  let n = 0, k = dayLog(day(0)) ? 0 : 1;
  while (dayLog(day(k))) { n++; k++; }
  // Semaine du lundi au dimanche : `past` = nombre de jours écoulés depuis lundi.
  const past = (new Date().getDay() + 6) % 7;
  return { n, week: Array.from({ length: 7 }, (_, i) => ({ d: day(past - i), on: !!dayLog(day(past - i)), now: i === past, later: i > past })) };
}

// ---------- Tâches de fond ----------
export async function job(key, label, fn) {
  if (S.jobs.some((j) => j.key === key)) return;
  const j = { key, label, done: 0, total: 0, stop: false, tick(d, t) { j.done = d; if (t !== undefined) j.total = t; bump(); } };
  S.jobs.push(j); bump();
  try { return await fn(j); } catch (x) { console.error(x); S.notice = x.message; } finally { S.jobs = S.jobs.filter((x) => x !== j); touch(true); bump(); } // touch : les exercices trouvés partent vers tes autres appareils
}
export const running = (key) => S.jobs.find((j) => j.key === key);

// ---------- Import ----------
export const addGames = async (list) => {
  const have = new Set(S.games.map((g) => g.id));
  const fresh = list.filter((g) => !have.has(g.id) && g.sans.length > 3);
  if (fresh.length) { await db.put('games', fresh); S.games = [...S.games, ...fresh].sort((a, b) => b.date - a.date); bump(); }
  return fresh.length;
};
export function sync({ full = false } = {}) {
  if (!S.settings.chesscom?.trim() && !S.settings.lichess?.trim()) { S.notice = 'Ajoute ton pseudo chess.com dans Réglages pour recevoir tes parties.'; bump(); return 0; }
  return job('sync', 'Import des parties', async (j) => {
    let n = 0;
    const { settings: s } = S;
    const errors = [];
    for (const [src, name, fn] of [['chess.com', s.chesscom, chesscom], ['Lichess', s.lichess, lichess]]) {
      if (!name?.trim()) continue;
      j.label = `Import depuis ${src}`; j.tick(0, 0);
      const mine = S.games.filter((g) => g.src === src && g.me.toLowerCase() === name.trim().toLowerCase());
      const since = full || !mine.length ? 0 : Math.max(...mine.map((g) => g.date));
      try { n += await addGames(await fn(name, { max: s.max || Infinity, since, onProgress: (d) => j.tick(n + d) })); } catch (x) { errors.push(`${src} : ${x.message}`); }
    }
    if (errors.length) S.notice = errors.join(' '); else { S.notice = n ? `${n} nouvelle${n > 1 ? 's' : ''} partie${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''}.` : 'Tout est à jour.'; setSettings({ lastSync: Date.now() }); }
    return n;
  });
}

// Pseudo connu mais aucune partie chess.com ici : premier lancement, ou pseudo reçu d'un autre appareil. On importe sans attendre de clic.
let first = null, tried = 0;
export function firstImport() {
  if (first) return first;
  if (!S.settings.chesscom?.trim() || S.games.some((g) => g.src === 'chess.com') || Date.now() - tried < 3e5) return null; // après un échec : pas plus d'un essai toutes les 5 minutes
  tried = Date.now();
  return (first = sync().then((n) => { first = null; if (n) afterImport(); return true; }));
}

// ---------- Ouvertures ----------
export const activeGames = () => S.games.filter((g) => S.settings.classes.includes(g.cls));

let memo = {};
const once = (k, dep, fn) => { const d = JSON.stringify(dep); if (memo[k]?.d !== d) memo[k] = { d, v: fn() }; return memo[k].v; };
const gdep = () => [S.games.length, S.games[0]?.id, S.settings.classes, S.settings.openingPly];

// Toutes les positions de début de partie, regroupées, avec tes résultats et tes coups.
export function tree(color) {
  return once('tree' + color, gdep(), () => {
    const T = new Map();
    for (const g of activeGames()) {
      if (g.color !== color) continue;
      const steps = walk(g.sans, S.settings.openingPly);
      const seen = new Set();
      steps.forEach((st, i) => {
        let n = T.get(st.before.key);
        if (!n) T.set(st.before.key, n = { key: st.before.key, fen: st.before.fen, ply: i, path: steps.slice(0, i).map((x) => x.san), n: 0, w: 0, d: 0, l: 0, moves: new Map() });
        if (seen.has(n.key)) return;
        seen.add(n.key);
        n.n++; n[g.res]++;
        let m = n.moves.get(st.uci);
        if (!m) n.moves.set(st.uci, m = { uci: st.uci, san: st.san, to: st.after.key, n: 0, w: 0, d: 0, l: 0, games: [] });
        m.n++; m[g.res]++; m.games.push(g.id);
      });
    }
    return T;
  });
}
export const score = (x) => (x.n ? ((x.w + x.d / 2) / x.n) * 100 : 0);

export const openingsOf = (color) => once('ops' + color, gdep(), () => {
  const M = new Map();
  for (const g of activeGames()) {
    if (g.color !== color) continue;
    const f = nameOf(walk(g.sans, S.settings.openingPly))?.family || 'Autre début';
    const o = M.get(f) || { name: f, n: 0, w: 0, d: 0, l: 0 };
    o.n++; o[g.res]++; M.set(f, o);
  }
  return [...M.values()].sort((a, b) => b.n - a.n);
});

// ---------- Évaluations ----------
let evalV = 0;
// Renvoie { d, lines:[{uci,s,pv}], extra:{uci:{uci,s,pv}} } ; s est vu du joueur au trait.
const going = new Map(); // calculs en cours : deux écrans qui veulent la même position partagent le même calcul
export async function evaluate(fen, { need = [], depth = S.settings.depth, pool = instant, onInfo } = {}) {
  const id = keyOf(fen);
  let r = S.evals.get(id);
  let dirty = false;
  if (!r || r.d < depth) {
    const k = `${id} ${depth}`;
    let g = pool === instant && going.get(k);
    if (g) pool.first(g.job);
    else {
      g = { hear: new Set() }; g.job = { fen, depth, multipv: 3, onInfo: (i) => g.hear.forEach((f) => f(i)) };
      g.run = pool.run(g.job).finally(() => going.delete(k));
      if (pool === instant) going.set(k, g);
    }
    if (onInfo) g.hear.add(onInfo);
    const x = await g.run;
    if (!x.lines.length || x.best === '(none)') return { id, d: 99, lines: [], extra: {} };
    r = S.evals.get(id);
    if (!r || r.d < x.depth) { r = { id, d: x.depth, lines: x.lines, extra: {} }; dirty = true; }
  }
  const miss = need.filter((u) => !lineOf(r, u));
  for (const u of miss) {
    const x = await pool.run({ fen, depth, searchmoves: [u] });
    if (x.lines[0]) { r.extra[u] = x.lines[0]; dirty = true; }
  }
  if (dirty) { evalV++; S.evals.set(id, r); await db.put('evals', r); }
  return r;
}
export const lineOf = (r, u) => r?.lines && (r.lines.find((l) => l.uci === u) || r.extra[u]);
// La note d'un coup, la même partout dans l'app : meilleur, puis théorie, puis selon les chances perdues.
export function noteOf(fen, uci, e) {
  const loss = lossOf(e, uci);
  if (loss === null || loss === undefined) return null;
  if (e.lines[0].uci === uci) return 'meilleur';
  return loss < 10 && nameAt(keyOf(play(fen, uci)?.fen || fen)) ? 'livre' : grade(loss);
}
export const lossOf = (r, u) => { const l = lineOf(r, u); return l ? Math.max(0, win(r.lines[0].s) - win(l.s)) : null; };

// Analyse de fond : chaque position d'ouverture où c'était à toi de jouer.
export function scanOpenings() {
  return job('scan', 'Stockfish étudie tes ouvertures', async (j) => {
    const todo = [];
    for (const c of ['w', 'b']) for (const n of tree(c).values()) {
      if (turnOf(n.fen) !== c) continue;
      const r = S.evals.get(n.key);
      if (n.n >= 2 && (!r || [...n.moves.keys()].some((u) => !lineOf(r, u)))) todo.push(n);
    }
    todo.sort((a, b) => b.n - a.n);
    let done = 0, i = 0;
    j.tick(0, todo.length);
    const work = async () => {
      while (i < todo.length && !j.stop) {
        const n = todo[i++];
        await evaluate(n.fen, { need: [...n.moves.keys()], pool: background });
        j.tick(++done);
      }
    };
    await Promise.all(Array.from({ length: background.size }, work));
    makeOpeningCards();
  });
}

export const leaks = (color) => once('leaks' + color, [gdep(), evalV, S.evals.size], () => findLeaks(color));
function findLeaks(color) {
  const out = [];
  for (const n of tree(color).values()) {
    if (turnOf(n.fen) !== color) continue;
    const r = S.evals.get(n.key);
    if (!r?.lines.length) continue;
    for (const m of n.moves.values()) {
      const loss = lossOf(r, m.uci);
      if (loss === null || loss < 5) continue;
      out.push({ id: `err:${color}:${n.key}:${m.uci}`, color, node: n, move: m, loss, cost: loss * m.n, best: r.lines[0], r });
    }
  }
  return out.sort((a, b) => b.cost - a.cost);
}

// ---------- Cartes d'entraînement (répétition espacée) ----------
const STEPS = [0, 1, 3, 7, 16, 35, 80]; // jours avant la prochaine révision
const saveCard = (c) => { S.cards.set(c.id, c); db.put('cards', c); };
const newCard = (c) => ({ due: Date.now(), box: 0, seen: 0, miss: 0, made: Date.now(), ...c });

// Où en est une erreur d'ouverture : à corriger, corrigée, ou rejouée en partie depuis la correction.
const okAt = (c) => (c?.box ? c.ok || c.due - STEPS[c.box] * DAY + DAY / 4 : 0);
export function leakState(l) {
  const c = S.cards.get(l.id), at = okAt(c);
  if (!at) return { k: c?.again ? 'again' : 'todo', card: c };
  const since = new Set(S.games.filter((g) => g.date > at).map((g) => g.id)), n = (m) => m.games.filter((id) => since.has(id)).length;
  if (n(l.move)) return { k: 'again', card: c };
  return { k: 'fixed', card: c, avoided: [...l.node.moves.values()].reduce((s, m) => s + n(m), 0) };
}

export function makeOpeningCards() {
  for (const c of ['w', 'b']) for (const e of leaks(c)) {
    if (!(e.loss >= 10 || (e.move.n >= 2 && e.loss >= 5))) continue;
    const old = S.cards.get(e.id);
    if (old) {
      // Corrigé à l'entraînement, puis rejoué dans une vraie partie : on repart de zéro.
      if (leakState(e).k === 'again') saveCard({ ...old, n: e.move.n, box: 0, ok: 0, shown: 0, due: Date.now(), again: true, at: Date.now() });
      else if (old.n < e.move.n) saveCard({ ...old, n: e.move.n });
      continue;
    }
    saveCard(newCard({ id: e.id, kind: 'ouverture', color: c, fen: e.node.fen, path: e.node.path, played: e.move.uci, n: e.move.n, loss: e.loss }));
  }
  recallRep();
  bump();
}
// Les familles d'exercices, avec les mêmes mots à l'accueil et dans Entraînement.
export const GROUPS = {
  partie: { n: 'Fautes en partie', t: 'Corrige tes fautes en partie', s: 'Milieu et fin de partie : tu retrouves la position où tu t\'es trompé, et tu cherches le bon coup.' },
  ouverture: { n: 'Erreurs d\'ouverture', t: 'Corrige tes erreurs d\'ouverture', s: 'Tes 10 premiers coups : ceux qui te mettent en difficulté, et quoi jouer à la place.' },
  mat: { n: 'Mats ratés', t: 'Trouve les mats que tu as ratés', s: 'Tu pouvais mater et tu as joué autre chose. Cette fois, trouve le mat.' },
  menace: { n: 'Menaces adverses', t: 'Vois venir ses menaces', s: 'Trouve ce que l\'adversaire prépare, puis empêche-le.' },
  repertoire: { n: 'Ton répertoire', t: 'Révise ton répertoire', s: 'Rejoue de mémoire les coups d\'ouverture que tu as choisis.' },
};
// Erreur d'ouverture commise dans une ouverture qui n'est plus dans ton répertoire : rangée à part, dans « ailleurs ».
export const groupOf = (c) => { const k = c.kind === 'partie' && c.path.length < 20 ? 'ouverture' : c.kind; return k === 'ouverture' && strayOf(c)?.other ? 'ailleurs' : k; };

// Compare le début d'une partie à ton répertoire actuel. null : tu y étais encore. Sinon, le coup par lequel tu en es sorti, ce qui
// était prévu, et `other` : tu es parti dans une autre ouverture. Rien n'est enregistré : si le répertoire change, le tri se refait.
let repV = 0, strays = new Map(), fams = {};
const newRep = () => { repV++; strays = new Map(); fams = {}; };
const famsOf = (color) => (fams[color] ||= new Set(Object.entries(S.rep[color]).flatMap(([k, n]) => [k, ...n.moves.map((m) => m.to)]).map((k) => nameAt(k)?.family).filter(Boolean)));
export function strayFrom(color, path, fen = walk(path).at(-1)?.after.fen || START) {
  const id = color + keyOf(fen) + path.length;
  if (strays.has(id)) return strays.get(id);
  const R = S.rep[color], steps = walk(path); let out = null;
  steps.forEach((st, i) => {
    const n = R[st.before.key]; if (!n) return;
    out = null; // position prévue : même en y arrivant autrement, tu es dans ton répertoire
    if (turnOf(st.before.fen) !== color) return;
    const want = n.moves.filter((m) => !m.auto); // un ajout de Tempo que tu n'as pas choisi ne compte pas
    if (want.length && !n.moves.some((m) => m.uci === st.uci)) out = { ply: i, san: st.san, want: want.map((m) => m.san) };
  });
  if (out && R[keyOf(fen)]) out = null;
  if (out) out.other = out.ply < 2 || !famsOf(color).has(nameOf(steps)?.family);
  strays.set(id, out);
  return out;
}
export const strayOf = (c) => strayFrom(c.color, c.path, c.fen);
export const strayLeak = (l) => !!strayFrom(l.color, l.node.path, l.node.fen)?.other;

// Tu es sorti de ton répertoire dans une partie récente : la vraie erreur est là, alors ce coup revient en révision.
function recallRep() {
  for (const color of ['w', 'b']) for (const d of repGaps(color).dev) {
    const id = `rep:${color}:${d.key}`, c = S.cards.get(id);
    if (!c || c.off || !repMine(color, d.key).some((m) => !m.auto)) continue;
    // Seulement les parties jouées après l'ajout de ce coup au répertoire, et depuis ta dernière réussite.
    const since = Math.max(c.made || 0, S.repT[color][d.key] || 0, c.ok || 0, c.out || 0), late = d.dates.filter((t) => t > since);
    if (late.length) saveCard({ ...c, out: Math.max(...late), dev: d.uci, box: 0, ok: 0, shown: 0, due: Math.min(c.due, Date.now()), at: Date.now() });
  }
}

// Tes tout premiers coups, quand le répertoire n'en dit rien : contre chaque début fréquent, ce que tu joues d'habitude.
export function firstMoves(color) {
  const T = tree(color), start = T.get(keyOf(START)); if (!start) return [];
  const rows = color === 'w' ? [{ path: [], node: start }] : [...start.moves.values()].filter((m) => m.n >= Math.max(3, start.n * .1)).sort((a, b) => b.n - a.n).slice(0, 3).map((m) => ({ path: [m.san], node: T.get(m.to) }));
  return rows.filter((r) => r.node && !repMine(color, r.node.key).length).map((r) => ({ path: r.path, moves: [...r.node.moves.values()].sort((a, b) => b.n - a.n).slice(0, 4) }));
}
// Ordre de passage : tirage au sort qui favorise les fautes graves ou répétées. Une position vue dans les
// 12 dernières heures passe à la fin, et on évite deux positions de la même partie dans une session.
let draw = Math.random();
const chance = (id) => { let h = 2166136261 ^ Math.floor(draw * 1e9); for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
export function shuffle(list) {
  const old = (c) => Date.now() - (c.shown || 0) < DAY / 2;
  const w = (c) => 1 + Math.min(2, ((c.n || 1) * (c.loss || 10)) / 40) + (c.miss ? .5 : 0);
  const from = (c) => c.game || c.path.slice(0, 5).join(' ');
  const L = list.map((c) => [c, chance(c.id) ** (1 / w(c)) - (old(c) ? 1 : 0)]).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const pos = new Set(), uniq = [], same = [];
  for (const c of L) { const k = keyOf(c.fen); (pos.has(k) ? same : uniq).push(c); pos.add(k); }
  // Un tour par partie : chaque partie donne une position avant qu'une autre n'en redonne une.
  const turn = {}, ranked = uniq.map((c) => [c, (turn[from(c)] = (turn[from(c)] || 0) + 1) + (old(c) ? 1e3 : 0)]);
  return [...ranked.sort((a, b) => a[1] - b[1]).map(([c]) => c), ...same];
}
export const redraw = () => { draw = Math.random(); };
export function markShown(card) { const c = S.cards.get(card.id); if (c) saveCard({ ...c, shown: Date.now() }); }
export const dueIn = (k) => shuffle(dueCards((c) => groupOf(c) === k, k === 'ailleurs'));

export function answer(card, ok) {
  const c = S.cards.get(card.id) || card;
  const box = ok ? Math.min(c.box + 1, STEPS.length - 1) : 0;
  saveCard({ ...c, at: Date.now(), box, ok: ok ? Date.now() : 0, again: ok ? false : c.again, ...(c.dev && { dev: ok ? '' : c.dev }), seen: c.seen + 1, miss: c.miss + (ok ? 0 : 1), due: Date.now() + (ok ? STEPS[box] : 1) * DAY - DAY / 4 }); // ratée : elle revient le lendemain, pas dans la session suivante
  logDone('cartes'); if (c.tag) logDone(`th-${c.tag}`);
  logDone(groupOf(c));
}
export const dropCard = (id) => { const c = S.cards.get(id); if (c) { saveCard({ ...c, off: true, at: Date.now() }); touch(); bump(); } };
export const cardsOf = (f = () => true) => [...S.cards.values()].filter((c) => !c.off && f(c));
// Les erreurs rangées à part ne sortent que si on les demande (`aside`).
export const dueCards = (f = () => true, aside = false) => cardsOf((c) => c.due <= Date.now() && f(c) && (aside || groupOf(c) !== 'ailleurs')).sort((a, b) => b.miss - a.miss || (b.n || 1) * (b.loss || 1) - (a.n || 1) * (a.loss || 1));

// ---------- Répertoire ----------
// rep[couleur][position] = { fen, path, moves: [{san, uci, to}] }
export const repAt = (color, key) => S.rep[color][key];
export const repMine = (color, key) => { const n = S.rep[color][key]; return n && turnOf(n.fen) === color ? n.moves : []; };
const saveRep = () => { stampRep(Date.now()); kv('rep', S.rep); touch(); };
// Note la date de chaque position ajoutée, modifiée ou retirée depuis le dernier enregistrement.
const snap = { w: {}, b: {} };
function stampRep(t) {
  newRep();
  let hit = false;
  for (const c of ['w', 'b']) {
    const now = Object.fromEntries(Object.entries(S.rep[c]).map(([k, n]) => [k, JSON.stringify(n.moves)]));
    // Au démarrage (t = 1), on ne date que les positions jamais vues.
    for (const k in now) if (t === 1 ? !S.repT[c][k] : now[k] !== snap[c][k]) { S.repT[c][k] = t; hit = true; }
    if (t !== 1) for (const k in snap[c]) if (!(k in now)) { S.repT[c][k] = t; hit = true; }
    snap[c] = now;
  }
  if (hit) kv('repT', S.repT);
}

function link(color, fen, path, san, auto) {
  const r = play(fen, san);
  if (!r) return null;
  const k = keyOf(fen);
  const n = (S.rep[color][k] ||= { fen, path, moves: [] });
  // Ton choix passe toujours devant une réponse ajoutée par Tempo.
  if (!auto && turnOf(fen) === color) n.moves = n.moves.filter((m) => !m.auto || m.uci === r.uci);
  const had = n.moves.find((m) => m.uci === r.uci);
  if (had && !auto) delete had.auto;
  if (!had) {
    n.moves.push({ san: r.san, uci: r.uci, to: keyOf(r.fen), ...(auto && { auto }) });
    if (turnOf(fen) === color) { const id = `rep:${color}:${k}`; if (!S.cards.get(id) || S.cards.get(id).off) { const old = S.cards.get(id); saveCard(newCard({ id, kind: 'repertoire', color, fen, path, ...(old && { at: Date.now() }), ...(auto && { due: Date.now() + 30 * DAY }) })); } }
  }
  return r;
}
export function addLine(color, sans, { replaceLast = false } = {}) {
  let fen = START;
  sans.forEach((s, i) => {
    if (replaceLast && i === sans.length - 1 && turnOf(fen) === color && S.rep[color][keyOf(fen)]) S.rep[color][keyOf(fen)].moves = [];
    fen = link(color, fen, sans.slice(0, i), s)?.fen || fen;
  });
  saveRep(); bump();
}
export function removeMove(color, key, uci) {
  const n = S.rep[color][key];
  if (!n) return;
  n.moves = n.moves.filter((m) => m.uci !== uci);
  prune(color);
}
// Retire tout ce que Tempo a ajouté, et seulement ça.
export function dropAuto(color) { for (const n of Object.values(S.rep[color])) n.moves = n.moves.filter((m) => !m.auto); prune(color); }
export const autoList = (color) => Object.values(S.rep[color]).filter((n) => turnOf(n.fen) === color).flatMap((n) => n.moves.filter((m) => m.auto).map((m) => ({ ...m, key: keyOf(n.fen), path: n.path, seen: tree(color).get(keyOf(n.fen))?.n || 0 }))).sort((a, b) => b.seen - a.seen || a.path.length - b.path.length);
function prune(color) {
  // On enlève aussi les positions qui ne sont plus atteignables depuis le départ.
  const ok = new Set(), q = [keyOf(START)];
  while (q.length) { const k = q.pop(); if (ok.has(k)) continue; ok.add(k); S.rep[color][k]?.moves.forEach((m) => q.push(m.to)); }
  for (const k of Object.keys(S.rep[color])) if (!ok.has(k) || !S.rep[color][k].moves.length) {
    delete S.rep[color][k];
    const c = S.cards.get(`rep:${color}:${k}`); if (c) saveCard({ ...c, off: true, at: Date.now() });
  }
  saveRep(); bump();
}
export function clearRep(color) { for (const k of Object.keys(S.rep[color])) { const c = S.cards.get(`rep:${color}:${k}`); if (c) saveCard({ ...c, off: true, at: Date.now() }); } S.rep[color] = {}; saveRep(); bump(); }

// Un chapitre qui démarre au milieu d'une partie ne peut pas être relié au départ : on le laisse de côté.
const fromStart = (text) => parsePgn(text).filter((g) => !g.headers.FEN || keyOf(g.headers.FEN) === keyOf(START));
// De quel camp est ce répertoire ? Côté joueur il y a une seule réponse par position, côté adversaire plusieurs.
export function sideOf(text) {
  const M = new Map();
  const go = (node, fen) => { for (const c of node.children) { const r = play(fen, c.san); if (!r) continue; const k = keyOf(fen); if (!M.has(k)) M.set(k, new Set()); M.get(k).add(r.uci); go(c, r.fen); } };
  for (const g of fromStart(text)) go(g.root, START);
  const f = { w: 0, b: 0 };
  for (const [k, s] of M) f[turnOf(k)] += s.size - 1;
  return f.w + f.b < 2 || f.w === f.b ? null : f.w > 3 * f.b ? 'b' : f.b > 3 * f.w ? 'w' : null;
}
export function importRep(color, text) {
  let n = 0, bad = 0;
  const list = fromStart(text), skipped = parsePgn(text).length - list.length;
  for (const g of list) {
    const go = (node, fen, path) => {
      for (const c of node.children) {
        const r = link(color, fen, path, c.san);
        if (!r) { bad++; continue; }
        n++; go(c, r.fen, [...path, r.san]);
      }
    };
    go(g.root, START, []);
  }
  saveRep(); bump();
  return { n, bad, skipped };
}
export function exportRep(color) {
  const R = S.rep[color];
  const body = (key, ply, seen, force) => {
    const n = R[key];
    if (!n?.moves.length || seen.has(key)) return '';
    const s2 = new Set(seen).add(key);
    const num = (f) => (ply % 2 === 0 ? `${ply / 2 + 1}. ` : f ? `${(ply + 1) / 2}... ` : '');
    const [a, ...rest] = n.moves;
    const alts = rest.map((m) => ` (${num(true)}${m.san}${wrap(body(m.to, ply + 1, s2, false))})`).join('');
    return num(force) + a.san + alts + wrap(body(a.to, ply + 1, s2, alts.length > 0));
  };
  const wrap = (s) => (s ? ' ' + s : '');
  return `[Event "Répertoire ${color === 'w' ? 'blancs' : 'noirs'}"]\n[Result "*"]\n\n${body(keyOf(START), 0, new Set(), true)} *\n`;
}
export const repSize = (color) => Object.values(S.rep[color]).filter((n) => turnOf(n.fen) === color).length;

// Construit un répertoire à partir de tes parties : ton coup habituel s'il est sain, sinon celui de Stockfish.
export function buildRep(color, minGames = 3) {
  return job('build', 'Construction du répertoire', async (j) => {
    const T = tree(color);
    let done = 0;
    const seen = new Set();
    const go = async (key, fen, path) => {
      if (seen.has(key) || path.length >= 16 || j.stop) return;
      seen.add(key);
      const n = T.get(key);
      if (turnOf(fen) === color) {
        if (path.length && (!n || n.n < minGames)) {
          // position rare : on s'arrête, mais on donne quand même une réponse à l'adversaire
          if (!repMine(color, key).length) { const r = await evaluate(fen, { pool: background }); if (r.lines[0]) link(color, fen, path, r.lines[0].uci); j.tick(++done); }
          return;
        }
        let pick = repMine(color, key)[0]?.uci;
        if (!pick) {
          const usual = n ? [...n.moves.values()].sort((a, b) => b.n - a.n)[0] : null;
          const r = await evaluate(fen, { need: usual ? [usual.uci] : [], pool: background });
          pick = usual && lossOf(r, usual.uci) < 5 ? usual.uci : r.lines[0]?.uci;
        }
        const r = pick && link(color, fen, path, pick);
        j.tick(++done);
        if (r) await go(keyOf(r.fen), r.fen, [...path, r.san]);
      } else {
        const ms = n ? [...n.moves.values()].filter((m) => m.n >= minGames) : [];
        for (const m of ms) { const r = link(color, fen, path, m.uci); if (r) await go(keyOf(r.fen), r.fen, [...path, r.san]); }
      }
    };
    await go(keyOf(START), START, []);
    saveRep();
  });
}

// Bouche les trous d'un répertoire (par exemple un export Chessbook gratuit) sans toucher à tes coups.
// 1. On suit tes lignes. 2. À chaque coup adverse plausible sans réponse, on en choisit une qui reste dans ton ouverture :
// retomber dans une position que tu connais, sinon ton coup habituel, sinon le même coup que contre les autres réponses,
// et Stockfish seulement si aucun de ces coups n'est sain. Stockfish valide toujours (moins de 4 points perdus).
const SAFE = 4;
const PER_DAY = 8;
// Réponses ajoutées jamais travaillées : 8 par jour, les plus fréquentes dans tes parties d'abord.
function spread(color) {
  const T = tree(color), n = (c) => T.get(keyOf(c.fen))?.n || 0;
  const fresh = cardsOf((c) => c.kind === 'repertoire' && c.color === color && !c.seen && repMine(color, keyOf(c.fen)).some((m) => m.auto));
  fresh.sort((a, b) => n(b) - n(a) || a.path.length - b.path.length || (a.id < b.id ? -1 : 1)).forEach((c, i) => saveCard({ ...c, n: n(c) || 1, due: Date.now() + Math.floor(i / PER_DAY) * DAY }));
}
export async function completeRep(color) {
  S.fill = { color, on: true }; kv('fill', S.fill);
  const r = await fillGaps(color);
  // Arrêté ou fini : on garde le bilan à l'écran. Page fermée en route : S.fill reste « on » et le travail reprend à l'ouverture.
  S.fill = r ? { color, ...r } : null; kv('fill', S.fill); bump();
  return r;
}
export const resumeFill = () => S.fill?.on && !running('build') && repSize(S.fill.color) && completeRep(S.fill.color);
export const closeFill = () => { S.fill = null; kv('fill', null); bump(); };
function fillGaps(color) {
  return job('build', 'Je complète ton répertoire', async (j) => {
    const T = tree(color), R = S.rep[color], known = new Set(Object.entries(R).filter(([, n]) => n.moves.some((m) => !m.auto)).map(([k]) => k)), seen = new Set(), bad = [];
    const added = []; // réponses ajoutées, avec la fréquence du coup adverse dans tes parties
    let open = [{ fen: START, path: [], extra: 0 }], done = 0;
    // Tes coups de développement les plus fréquents : ce qui fait la "patte" de ton ouverture.
    const habits = {};
    for (const n of Object.values(R)) if (turnOf(n.fen) === color) for (const m of n.moves) if (!m.auto && !/[x+#]/.test(m.san)) habits[m.san] = (habits[m.san] || 0) + 1;
    const usual = Object.entries(habits).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s]) => s);
    const answerTo = async ({ fen, path, extra, rare }) => { // à toi de jouer
      const key = keyOf(fen), mine = repMine(color, key), g = T.get(key);
      if (mine.length) {
        if (known.has(key)) for (const m of mine) { if (m.auto) continue; const l = lossOf(await evaluate(fen, { need: [m.uci], pool: background }), m.uci); if (l >= 10) bad.push({ key, uci: m.uci, san: m.san, path, loss: l }); }
        return mine.map((m) => ({ uci: m.uci, extra: extra + (m.auto ? 1 : 0) }));
      }
      if (!path.length || extra >= (rare ? 1 : 2)) return [];
      const legal = new Chess(fen).moves({ verbose: true }).map((m) => ({ uci: m.from + m.to + (m.promotion || ''), san: m.san, m }));
      const cand = [];
      const add = (x, why) => { if (x && !cand.some((c) => c.uci === x.uci)) cand.push({ uci: x.uci, why }); };
      for (const x of legal) if (known.has(keyOf(play(fen, x.uci).fen))) add(x, 'position déjà connue');
      if (g) { const u = [...g.moves.values()].sort((a, b) => b.n - a.n)[0]; if (u?.n >= 2) add(legal.find((x) => x.uci === u.uci), 'ton coup habituel'); }
      const before = replay(path.slice(0, -1)).pop()?.after || START, near = {};
      for (const s of R[keyOf(before)]?.moves || []) for (const m of R[s.to]?.moves || []) if (!m.auto && !/x/.test(m.san)) near[m.san] = (near[m.san] || 0) + 1;
      for (const [san] of Object.entries(near).sort((a, b) => b[1] - a[1]).slice(0, 2)) add(legal.find((x) => x.san === san), 'même plan que d\'habitude');
      for (const san of usual) add(legal.find((x) => x.san === san), 'même plan que d\'habitude');
      const r = await evaluate(fen, { need: cand.map((c) => c.uci), pool: background });
      const pick = cand.find((c) => lossOf(r, c.uci) < SAFE) || (r.lines[0] && { uci: r.lines[0].uci, why: 'choix de Stockfish' });
      if (!pick) return [];
      link(color, fen, path, pick.uci, pick.why);
      added.push({ key, n: g?.n || 0 }); j.added = added.length;
      return [{ uci: pick.uci, extra: extra + 1 }];
    };
    const theirs = async ({ fen, path, extra, rare }) => { // coups adverses à prévoir
      const n = R[keyOf(fen)], g = T.get(keyOf(fen)), out = new Map((n?.moves || []).map((m) => [m.uci, m.auto === 'coup rare']));
      // Après un coup rare, une seule réponse suffit ; ailleurs on s'arrête au 7e coup.
      if (path.length >= 13 || (extra && rare) || extra >= 2) return out;
      const r = await evaluate(fen, { pool: background }), deep = extra > 0 || !n?.moves.length;
      const want = [], common = new Set(r.lines.slice(0, 2).map((l) => l.uci));
      if (g) for (const m of [...g.moves.values()].sort((a, b) => b.n - a.n)) if (m.n >= (deep ? 2 : 1)) { want.push(m.uci); common.add(m.uci); }
      for (const l of r.lines.slice(0, extra ? 1 : deep ? 2 : 3)) if (lossOf(r, l.uci) < 8) want.push(l.uci);
      if (!deep && path.length <= 6) for (const m of new Chess(fen).moves({ verbose: true })) if (nameAt(keyOf(m.after))) want.push(m.from + m.to + (m.promotion || ''));
      const max = path.length <= 4 ? 10 : path.length <= 8 ? 6 : 3;
      for (const u of want) if (out.size < Math.max(max, n?.moves.length || 0) && !out.has(u)) out.set(u, !common.has(u));
      return out;
    };
    while (open.length && !j.stop) { // niveau par niveau : les lignes principales d'abord
      const next = [];
      await Promise.all(open.map(async (p) => {
        const key = keyOf(p.fen);
        if (seen.has(key) || j.stop) return;
        seen.add(key);
        if (turnOf(p.fen) === color) {
          for (const m of await answerTo(p)) { const r = play(p.fen, m.uci); if (r) next.push({ fen: r.fen, path: [...p.path, r.san], extra: m.extra, rare: p.rare }); }
          j.tick(++done, 0);
        } else for (const [u, odd] of await theirs(p)) {
          const r = play(p.fen, u), extra = p.extra, rare = p.rare || odd;
          // Le coup adverse n'entre dans le répertoire que si on peut y répondre.
          if (r && extra < 2) { if (!R[key]?.moves.some((m) => m.uci === u)) link(color, p.fen, p.path, u, odd ? 'coup rare' : 'coup adverse'); next.push({ fen: r.fen, path: [...p.path, r.san], extra, rare }); }
          else if (r && R[keyOf(r.fen)]) next.push({ fen: r.fen, path: [...p.path, r.san], extra, rare });
        }
      }));
      open = next;
    }
    // Un coup adverse resté sans réponse (arrêt en cours de route) n'a rien à faire là.
    for (const n of Object.values(R)) if (turnOf(n.fen) !== color) n.moves = n.moves.filter((m) => !m.auto || R[m.to]?.moves.length);
    prune(color);
    spread(color);
    bump();
    return { added: added.length, met: added.filter((a) => a.n).length, bad, stopped: j.stop };
  });
}

// ---------- Lignes expliquées ----------
// Une ligne = une suite du répertoire jusqu'à son dernier coup prévu. Rangées par ouverture, les plus vues dans tes parties d'abord.
export function lessonsOf(color) {
  const R = S.rep[color], T = tree(color), out = [], seen = new Set();
  const go = (key, path, name, hits) => {
    const n = R[key], nm = nameAt(key) || name;
    if (!n?.moves.length || seen.has(key)) { if (path.length > 2 && !seen.has('f' + key)) { seen.add('f' + key); out.push({ id: `${color}:${key}`, color, path, name: nm, n: hits }); } return; }
    seen.add(key);
    const mine = turnOf(n.fen) === color;
    for (const m of n.moves) go(m.to, [...path, m.san], nm, mine ? hits : T.get(key)?.moves.get(m.uci)?.n || 0);
  };
  go(keyOf(START), [], null, 0);
  const G = new Map();
  for (const l of out) { const f = l.name?.family || 'Autres débuts'; if (!G.has(f)) G.set(f, { name: f, list: [], n: 0 }); const g = G.get(f); g.list.push(l); g.n += l.n; }
  for (const g of G.values()) g.list.sort((a, b) => b.n - a.n); // à égalité, l'ordre de ton répertoire : les lignes principales d'abord
  return [...G.values()].sort((a, b) => b.n - a.n || b.list.length - a.list.length);
}
export function lessonDone(id, path) { const o = S.lessons[id]; S.lessons[id] = { n: (o?.n || 0) + 1, at: Date.now(), path }; kv('lessons', S.lessons); logDone('lecon'); }

// Compare tes parties au répertoire : où en es-tu sorti, et quels coups adverses n'ont pas de réponse ?
export function repGaps(color) {
  const dev = new Map(), gap = new Map();
  if (!repSize(color)) return { dev: [], gap: [] };
  for (const g of activeGames()) {
    if (g.color !== color) continue;
    for (const [i, st] of walk(g.sans, S.settings.openingPly).entries()) {
      const n = S.rep[color][st.before.key];
      if (!n) break;
      if (n.moves.some((m) => m.uci === st.uci)) {
        if (turnOf(st.after.fen) === color && !repMine(color, st.after.key).length) add(gap, st, i, g);
        continue;
      }
      add(turnOf(st.before.fen) === color ? dev : gap, st, i, g);
      break;
    }
  }
  function add(M, st, i, g) {
    const k = st.before.key + st.uci;
    const o = M.get(k) || { key: st.before.key, fen: st.before.fen, san: st.san, uci: st.uci, after: st.after, path: g.sans.slice(0, i), n: 0, w: 0, d: 0, l: 0, dates: [] };
    o.dates.push(g.date); o.n++; o[g.res]++; M.set(k, o);
  }
  const s = (M) => [...M.values()].sort((a, b) => b.n - a.n);
  return { dev: s(dev), gap: s(gap) };
}

// ---------- Analyse d'une partie entière ----------
const phaseOf = (fen, ply) => { const big = fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length; return big <= 6 ? 'finale' : ply < 20 ? 'ouverture' : 'milieu'; };
const REVIEW_DEPTH = 12;

export async function review(g, { pool = background, tick, stop, past } = {}) {
  if (S.reviews.has(g.id)) return S.reviews.get(g.id);
  const steps = replay(g.sans);
  const fens = [START, ...steps.map((s) => s.after)];
  const ev = new Array(fens.length);
  let done = 0, i = 0;
  const work = async () => {
    while (i < fens.length && !stop?.()) {
      const k = i++;
      if (k && steps[k - 1].over) { ev[k] = { s: steps[k - 1].san.endsWith('#') ? { mate: 0 } : { cp: 0 }, pv: [] }; }
      else {
        const have = S.evals.get(keyOf(fens[k]));
        const l = have?.d >= REVIEW_DEPTH ? have.lines[0] : (await pool.run({ fen: fens[k], depth: REVIEW_DEPTH })).lines[0];
        ev[k] = l ? { s: l.s, pv: l.pv.slice(0, 8) } : { s: { cp: 0 }, pv: [] };
      }
      tick?.(++done, fens.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(pool.size, 4) }, work));
  if (stop?.()) return null;
  const moves = steps.map((st, k) => {
    const best = ev[k], reply = ev[k + 1];
    const same = best.pv[0] === st.uci;
    const loss = same ? 0 : Math.max(0, win(best.s) - win(neg(reply.s)));
    const m = { san: st.san, uci: st.uci, loss: Math.round(loss * 10) / 10, g: nameAt(keyOf(st.after)) ? (loss < 10 ? 'livre' : grade(loss)) : same ? 'meilleur' : grade(loss), phase: phaseOf(st.before, k) };
    if (loss >= 10 && turnOf(st.before) === g.color) Object.assign(m, (({ text, tag }) => ({ why: text, tag }))(whyBad(st.before, st.uci, reply.pv.length ? { s: reply.s, pv: reply.pv } : null, best.pv.length ? { uci: best.pv[0], ...best } : null)));
    return m;
  });
  const acc = (c) => { const l = moves.filter((_, k) => (k % 2 === 0) === (c === 'w')); return l.length ? Math.round(l.reduce((s, m) => s + accuracy(m.loss), 0) / l.length) : null; };
  const r = { id: g.id, ev, moves, acc: { w: acc('w'), b: acc('b') }, ...(past && { past }) };
  S.reviews.set(g.id, r); await db.put('reviews', r);
  if (!past) makeCards(g, r, steps);
  bump();
  return r;
}

function makeCards(g, r, steps = replay(g.sans)) {
  const { ev, moves } = r;
  // Tes grosses fautes deviennent des exercices, sauf si la partie était déjà pliée.
  moves.forEach((m, k) => {
    const st = steps[k];
    if (turnOf(st.before) !== g.color || m.loss < 15 || win(ev[k].s) < 25) return;
    const key = keyOf(st.before), id = `jeu:${key}:${st.uci}`;
    if (S.cards.has(id) || S.cards.has(`err:${g.color}:${key}:${st.uci}`)) return;
    saveCard(newCard({ id, kind: 'partie', color: g.color, fen: st.before, path: g.sans.slice(0, k), played: st.uci, n: 1, loss: m.loss, tag: m.tag, game: g.id }));
  });
  missedMates(g, r);
}

// Un mat en 3 coups ou moins que tu n'as pas joué, même si tu gagnais déjà largement sans lui.
function missedMates(g, r) {
  let steps;
  r.moves.forEach((m, k) => {
    const mate = r.ev[k].s.mate, then = r.ev[k + 1]?.s;
    if ((k % 2 === 0) !== (g.color === 'w') || !(mate > 0 && mate <= 3) || !then || then.mate <= 0) return;
    const st = (steps ||= replay(g.sans))[k], key = keyOf(st.before), id = `mat:${key}`, twin = S.cards.get(`jeu:${key}:${st.uci}`);
    if (S.cards.has(id)) return;
    const { box = 0, seen = 0, miss = 0, due = Date.now() } = twin || {};
    saveCard(newCard({ id, kind: 'mat', color: g.color, fen: st.before, path: g.sans.slice(0, k), played: st.uci, n: 1, loss: 100 / mate, tag: 'mat-rate', mate, game: g.id, box, seen, miss, due }));
    if (twin) saveCard({ ...twin, off: true }); // même position : un seul exercice suffit
  });
  r.mats = true; db.put('reviews', r);
}
export const pendingReviews = (n) => activeGames().slice(0, n).filter((g) => !S.reviews.has(g.id));
export function reviewMany(n) {
  return job('review', `Stockfish relit tes ${n} dernières parties`, async (j) => {
    const list = pendingReviews(n);
    j.tick(0, list.length);
    let d = 0;
    for (const g of activeGames().slice(0, n)) { const r = S.reviews.get(g.id); if (r?.extra) { delete r.extra; await db.put('reviews', r); } if (r?.past) { delete r.past; await db.put('reviews', r); makeCards(g, r); } }
    for (const g of list) { if (j.stop) break; await review(g, { stop: () => j.stop }); j.tick(++d); }
  });
}

// ---------- Coach ----------
// Classe tes fautes par type et par phase, d'après les parties relues par Stockfish.
const isRecent = (r) => r && !r.extra && !r.past;
export function diagnosis(limit = 60) {
  return once('diag' + limit, [gdep(), S.reviews.size], () => {
    const games = activeGames().filter((g) => isRecent(S.reviews.get(g.id))).slice(0, limit);
    const tags = {}, phases = {};
    let bad = 0, acc = 0;
    for (const g of games) {
      const r = S.reviews.get(g.id);
      acc += r.acc[g.color] || 0;
      r.moves.forEach((m, k) => {
        if ((k % 2 === 0) !== (g.color === 'w')) return;
        const p = (phases[m.phase] ||= { n: 0, loss: 0, bad: 0 });
        p.n++; p.loss += m.loss;
        if (!m.tag || win(r.ev[k].s) < 15) return;
        bad++; p.bad++;
        const t = (tags[m.tag] ||= { tag: m.tag, n: 0, cost: 0, games: new Set(), ex: [] });
        t.n++; t.cost += m.loss; t.games.add(g.id); if (t.ex.length < 3 && !t.ex.some((e) => e.game === g)) t.ex.push({ game: g, ply: k, why: m.why });
      });
    }
    return { count: games.length, acc: games.length ? Math.round(acc / games.length) : null, bad, phases, tags: Object.values(tags).sort((a, b) => b.cost - a.cost) };
  });
}

// Relit aussi tes défaites par mat plus anciennes : c'est là que se cachent les menaces non vues.
// Elles sont marquées "extra" pour ne pas fausser le diagnostic, qui porte sur tes dernières parties.
export function reviewMates(n) {
  return job('review', 'Stockfish relit tes défaites par mat', async (j) => {
    const list = activeGames().filter((g) => g.res === 'l' && g.sans.at(-1)?.endsWith('#')).slice(0, n).filter((g) => !S.reviews.has(g.id));
    j.tick(0, list.length);
    let d = 0;
    for (const g of list) {
      if (j.stop) break;
      const r = await review(g, { stop: () => j.stop });
      if (r) { r.extra = true; await db.put('reviews', r); }
      j.tick(++d);
    }
  });
}

// ---------- Courbe des fautes ----------
const WEEKS = 12;
const PER_WEEK = 10; // parties relues par semaine passée : assez pour une moyenne, sans tout relire
const monday = (t, back = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * back); return d.getTime(); };
const weeksOf = (cls) => Array.from({ length: WEEKS }, (_, i) => { const from = monday(Date.now(), WEEKS - 1 - i), to = monday(from + 8 * DAY); return { from, now: i === WEEKS - 1, L: activeGames().filter((g) => g.cls === cls && g.date >= from && g.date < to) }; });
// Les défaites par mat relues à part (extra) ne comptent pas : elles donneraient une image trop noire.
const counts = (g) => { const r = S.reviews.get(g.id); return r && (!r.extra || r.curve); };
export const mainClass = () => Object.entries(activeGames().filter((g) => g.date >= monday(Date.now(), WEEKS - 1)).reduce((o, g) => ({ ...o, [g.cls]: (o[g.cls] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0]?.[0];

// Relit quelques parties de chaque semaine passée, sans regarder leur résultat. Elles servent à la courbe, pas aux exercices.
export function reviewPast(max = matchMedia('(max-width:760px)').matches ? 30 : 200) {
  const list = weeksOf(mainClass()).reverse().flatMap(({ L }) => L.filter((g) => !counts(g)).slice(0, Math.max(0, PER_WEEK - L.filter(counts).length))).slice(0, max);
  if (!list.length) return;
  return job('past', 'Stockfish relit d\'anciennes parties pour ta courbe', async (j) => {
    j.tick(0, list.length);
    let d = 0;
    for (const g of list) {
      if (j.stop) break;
      const r = S.reviews.get(g.id);
      if (r) { r.curve = true; await db.put('reviews', r); } else await review(g, { stop: () => j.stop, past: true });
      j.tick(++d);
    }
  });
}

// Tes fautes (10 % de chances de gain perdues ou plus) pour 20 de tes coups, tant que la partie n'est pas déjà perdue.
export function faultCurve(cls) {
  return once('curve' + cls, [gdep(), S.reviews.size, monday(Date.now()), S.games.filter(counts).length], () => weeksOf(cls).map(({ from, now, L }) => {
    const o = { from, now, games: 0, n: 0, bad: 0, blun: 0 };
    for (const g of L.filter(counts)) {
      const r = S.reviews.get(g.id); o.games++;
      r.moves.forEach((m, k) => { if ((k % 2 === 0) !== (g.color === 'w') || win(r.ev[k].s) < 15) return; o.n++; if (m.loss >= LEVELS.erreur) o.bad++; if (m.loss >= LEVELS.gaffe) o.blun++; });
    }
    return { ...o, rate: o.n ? (o.bad / o.n) * 20 : 0 };
  }).filter((w) => w.games >= 3 && w.n >= 40));
}
// Compare la moitié récente de la courbe à l'ancienne. « Sûr » seulement si l'écart dépasse nettement le hasard.
export function faultTrend(P) {
  if (P.length < 4) return null;
  const h = Math.min(4, Math.floor(P.length / 2)), sum = (l) => l.reduce((s, w) => ({ n: s.n + w.n, bad: s.bad + w.bad }), { n: 0, bad: 0 });
  const a = sum(P.slice(-h)), b = sum(P.slice(-2 * h, -h)), ra = a.bad / a.n, rb = b.bad / b.n;
  const z = (ra - rb) / (Math.sqrt(ra * (1 - ra) / a.n + rb * (1 - rb) / b.n) || 1);
  return { h, now: ra * 20, before: rb * 20, dir: z <= -2 ? 'mieux' : z >= 2 ? 'pire' : 'stable' };
}

// ---------- « Vois la menace » ----------
// Avant ta faute, on fait comme si c'était à l'adversaire de rejouer : son meilleur coup est sa menace.
// Si c'est bien ce coup-là qui punit ce que tu as joué, tu ne l'avais pas vu : cela devient un exercice.
export function makeThreats() {
  return job('threats', 'Recherche des menaces que tu as laissées passer', async (j) => {
    const list = activeGames().filter((g) => S.reviews.has(g.id) && !S.reviews.get(g.id).th && !S.reviews.get(g.id).past);
    j.tick(0, list.length);
    let d = 0;
    for (const g of list) {
      if (j.stop) break;
      const r = S.reviews.get(g.id), steps = replay(g.sans);
      for (const [k, m] of r.moves.entries()) {
        const st = steps[k], now = r.ev[k], then = r.ev[k + 1];
        if (!st || turnOf(st.before) !== g.color || !then?.pv[0]) continue;
        const mated = then.s.mate > 0 && then.s.mate <= 3 && !(now.s.mate < 0 && now.s.mate >= -4);
        if (!mated && (m.loss < 15 || win(now.s) < 20)) continue;
        if (new Chess(st.before).inCheck()) continue;
        const flip = withTurn(st.before, turnOf(st.before) === 'w' ? 'b' : 'w');
        const L = (await evaluate(flip, { pool: background })).lines, t = L[0];
        if (!t || t.uci !== then.pv[0]) continue;
        const mate = t.s.mate > 0 ? t.s.mate : 0;
        // Une vraie menace est nettement plus forte que les autres coups de l'adversaire ; sinon, c'est toi qui as raté une occasion.
        if (!(mate && mate <= 3) && (win(t.s) - win(neg(now.s)) < 20 || (L[2] && cps(t.s) - cps(L[2].s) < 150))) continue;
        const id = `menace:${keyOf(st.before)}`, twin = S.cards.get(`jeu:${keyOf(st.before)}:${st.uci}`);
        if (S.cards.has(id)) continue;
        saveCard(newCard({ id, kind: 'menace', color: g.color, fen: st.before, path: g.sans.slice(0, k), played: st.uci, n: 1, loss: Math.max(m.loss, mate ? 40 : 0), game: g.id, threat: t.uci, mate, real: steps[k + 1]?.uci === t.uci }));
        if (twin && !twin.seen) saveCard({ ...twin, off: true }); // même position : un seul exercice suffit
      }
      r.th = true; await db.put('reviews', r);
      j.tick(++d);
    }
  });
}
const cps = (s) => (s.mate === undefined ? s.cp : s.mate > 0 ? 1e4 : -1e4);
// Le coup proposé est-il une menace aussi sérieuse que celle de Stockfish ?
export async function isThreat(card, uci) {
  const fen = withTurn(card.fen, card.color === 'w' ? 'b' : 'w');
  const r = await evaluate(fen, { need: [uci] }), l = lineOf(r, uci), b = r.lines[0];
  if (uci === card.threat) return { ok: true, l, fen };
  if (!l) return { ok: false, fen };
  if (card.mate) return { ok: l.s.mate > 0 && l.s.mate <= card.mate, l, fen };
  return { ok: l.s.mate > 0 || (b.s.mate === undefined && l.s.mate === undefined && b.s.cp - l.s.cp <= 60), l, fen };
}

// ---------- Parties contre Stockfish et bilan de la semaine ----------
// La partie en cours contre le bot, gardée d'un rechargement à l'autre.
export function keepPlay(g) { S.play = g && { color: g.color, lvl: g.lvl, base: g.base, sans: g.sans, from: g.from, end: g.end, id: g.id, coach: g.coach, helped: g.helped, log: g.log }; kv('play', S.play || null); }
export async function saveOwnGame(g) { await db.put('games', g); S.games = [g, ...S.games]; touch(); bump(); }
export function week() {
  const DAYS = 7 * DAY, now = Date.now(), out = [];
  for (const k of [0, 1]) {
    const inside = (d) => d <= now - k * DAYS && d > now - (k + 1) * DAYS;
    const L = activeGames().filter((g) => inside(g.date)), R = L.filter((g) => S.reviews.has(g.id));
    const tags = {};
    for (const g of R) S.reviews.get(g.id).moves.forEach((m, i) => { if (m.tag && (i % 2 === 0) === (g.color === 'w')) tags[m.tag] = (tags[m.tag] || 0) + 1; });
    const main = Object.entries(L.reduce((o, g) => ({ ...o, [g.cls]: (o[g.cls] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
    const cls = out[0]?.main || main; // même cadence pour les deux semaines, sinon la comparaison n'a pas de sens
    const rs = L.filter((g) => g.cls === cls && g.myR);
    let ex = 0; for (const d of logDays()) if (inside(new Date(d + 'T12:00').getTime())) { const v = dayLog(d); ex += (v.cartes || 0) + (v.labo || 0); }
    out.push({ n: L.length, w: L.filter((g) => g.res === 'w').length, l: L.filter((g) => g.res === 'l').length, d: L.filter((g) => g.res === 'd').length, main, rating: rs[0]?.myR, acc: R.length ? Math.round(R.reduce((s, g) => s + (S.reviews.get(g.id).acc[g.color] || 0), 0) / R.length) : null, read: R.length, tags, ex });
  }
  return out;
}

export async function afterImport() {
  await scanOpenings(); await reviewMany(20); await reviewMates(15); await makeThreats();
  // Bientôt à court de positions neuves : on relit 20 parties plus anciennes pour ne pas tourner sur les mêmes.
  const done = activeGames().filter((g) => S.reviews.has(g.id) && !S.reviews.get(g.id).past).length;
  if (done && dueCards((c) => groupOf(c) === 'partie' && !c.shown).length < 24) { await reviewMany(done + 20); await makeThreats(); }
  await reviewPast();
}
// ---------- Synchro entre appareils ----------
// Date de la dernière vraie action sur une carte. Les cartes d'avant la synchro n'en ont pas : on la retrouve d'après la prochaine révision.
const cardAt = (c) => c.at || (c.seen ? c.due - ((c.box ? STEPS[c.box] : 1) - .25) * DAY : c.off ? 1 : 0);
const setAt = (k) => S.setT[k] || (JSON.stringify(S.settings[k]) !== DEFAULTS[k] ? 1 : 0);
const DEFAULTS = { ...Object.fromEntries(Object.entries(S.settings).map(([k, v]) => [k, JSON.stringify(v)])), chesscom: '""' }; // le pseudo préréglé de la version perso doit partir aussi
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

// Ce qui part en ligne : ce que tu as fait, et tous les exercices, même jamais ouverts : le PC relit plus de parties
// que le téléphone, donc il en trouve plus. Les parties chess.com et les analyses se retrouvent sur chaque appareil.
export function exportState() {
  const rep = {};
  for (const c of ['w', 'b']) rep[c] = sorted(Object.fromEntries(Object.entries(S.repT[c]).map(([k, t]) => [k, [t, S.rep[c][k] || null]])));
  return {
    settings: sorted(Object.fromEntries(Object.keys(S.settings).filter((k) => !LOCAL.includes(k) && setAt(k)).map((k) => [k, [setAt(k), S.settings[k]]]))),
    log: sorted(S.log), rep, lessons: sorted(S.lessons),
    cards: sorted(Object.fromEntries([...S.cards.values()].map(({ shown, ...c }) => [c.id, c]))),
    games: sorted(Object.fromEntries(S.games.filter((g) => g.src === 'tempo').map((g) => [g.id, g]))),
  };
}
export async function mergeState(d, own) {
  const cards = [], games = [], K = (x) => JSON.stringify(x);
  for (const [id, b] of Object.entries(d.cards || {})) {
    const a = S.cards.get(id), ta = a ? cardAt(a) : -1, tb = cardAt(b);
    if (tb > ta || (tb === ta && K(b) > K({ ...a, shown: undefined }))) { const c = { ...b, ...(a?.shown && { shown: a.shown }), n: Math.max(a?.n || 1, b.n || 1) }; S.cards.set(id, c); cards.push(c); }
  }
  const have = new Set(S.games.map((g) => g.id));
  for (const g of Object.values(d.games || {})) if (!have.has(g.id)) games.push(g);
  let rep = false, set = false;
  for (const c of ['w', 'b']) for (const [k, [t, n]] of Object.entries(d.rep?.[c] || {})) {
    const mine = S.repT[c][k] || 0, cur = S.rep[c][k];
    if (t < mine || (t === mine && K(n?.moves) === K(cur?.moves))) continue;
    let next = n;
    // Même date des deux côtés (répertoires d'avant la synchro) : on réunit les coups. De ton côté, ton choix passe devant celui de Tempo.
    if (t === mine && n && cur) {
      const M = new Map(); for (const m of [...cur.moves, ...n.moves]) if (!M.has(m.uci) || M.get(m.uci).auto) M.set(m.uci, m);
      let moves = [...M.values()].sort((x, y) => (x.uci < y.uci ? -1 : 1));
      if (turnOf(n.fen) === c && moves.some((m) => !m.auto)) moves = moves.filter((m) => !m.auto);
      next = { ...cur, moves };
      if (K(moves) === K(cur.moves)) continue;
    } else if (t === mine && !n) continue;
    if (next) S.rep[c][k] = next; else delete S.rep[c][k];
    S.repT[c][k] = t; rep = true;
  }
  for (const [k, [t, v]] of Object.entries(d.settings || {})) {
    if (LOCAL.includes(k) || t < setAt(k) || K(v) === K(S.settings[k]) || (t === setAt(k) && K(v) < K(S.settings[k]))) continue;
    S.settings[k] = v; S.setT[k] = t; set = true;
  }
  let les = false;
  for (const [id, b] of Object.entries(d.lessons || {})) if (!(S.lessons[id]?.at >= b.at)) { S.lessons[id] = { ...b, n: Math.max(b.n, S.lessons[id]?.n || 0) }; les = true; }
  if (les) kv('lessons', S.lessons);
  if (own) { for (const [day, o] of Object.entries(d.log || {})) for (const [k, n] of Object.entries(o)) { const l = (S.log[day] ||= {}); l[k] = Math.max(l[k] || 0, n); } kv('log', S.log); }
  else { S.logs[d.dev] = { log: d.log || {}, since: d.since }; kv('logs', S.logs); }
  if (cards.length) await db.put('cards', cards);
  if (games.length) { await db.put('games', games); S.games = [...S.games, ...games].sort((a, b) => b.date - a.date); }
  if (rep) { newRep(); for (const c of ['w', 'b']) snap[c] = Object.fromEntries(Object.entries(S.rep[c]).map(([k, n]) => [k, K(n.moves)])); await kv('rep', S.rep); await kv('repT', S.repT); }
  if (set) { setNotation(S.settings.notation === 'fr'); await kv('settings', S.settings); await kv('setT', S.setT); }
  bump();
}

export async function wipe() { for (const s of ['games', 'evals', 'cards', 'reviews', 'kv']) await db.clear(s); location.reload(); }
export { fmt };
