// Quoi travailler maintenant : ton point faible du moment, et le programme du jour qui en découle.
// Tout est déduit de tes parties relues par Stockfish ; seul le choix du point faible est retenu, une semaine.
import { S, diagnosis, dueCards, doneToday, activeGames, groupOf, setSettings, logDone, mainClass } from './store.js';
import { TAGS } from './explain.js';
import { win } from './score.js';

const DAY = 864e5, WEEK = 7 * DAY, midnight = () => new Date().setHours(0, 0, 0, 0);
// Les thèmes qui ont leur propre famille d'exercices.
const FAMILY = { 'mat-rate': 'mat', 'mat-permis': 'menace' };
const themed = (tag) => (FAMILY[tag] ? (c) => groupOf(c) === FAMILY[tag] : (c) => c.tag === tag);
const themeDone = (tag) => doneToday(FAMILY[tag] || `th-${tag}`);

// Le point faible : ce qui te coûte le plus. Les fautes de position passent après, tant qu'il reste des fautes concrètes.
// Le même pendant une semaine, sauf s'il a disparu : on progresse mieux en travaillant une chose à la fois.
export function focus() {
  const d = diagnosis(), f = S.settings.focus, L = d.tags.filter((t) => TAGS[t.tag]);
  const real = L.filter((t) => t.tag !== 'positionnel' && t.n >= 2), kept = f && Date.now() - f.at < WEEK && L.find((t) => t.tag === f.tag);
  const t = kept || real[0] || L[0]; if (!t) return null;
  // Compare tes 10 dernières parties relues aux 10 d'avant.
  const G = activeGames().filter((g) => { const r = S.reviews.get(g.id); return r && !r.extra && !r.past; }), n = (l) => l.reduce((s, g) => s + faults(g, 0).filter((x) => x.tag === t.tag).length, 0);
  return { ...t, count: d.count, kept: !!kept, ...(G.length >= 20 && { now: n(G.slice(0, 10)), before: n(G.slice(10, 20)) }) };
}
// À appeler une fois l'accueil affiché : le point faible est choisi pour la semaine, quand assez de parties sont relues.
export function keepFocus() { const f = focus(); if (f && !f.kept && f.count >= 10) setSettings({ focus: { tag: f.tag, at: Date.now() } }); }

// Tes fautes dans une partie : la position juste avant, et ce que ton coup a coûté.
export function faults(g, min = 10) {
  const r = S.reviews.get(g.id); if (!r) return [];
  return r.moves.map((m, k) => ({ k, loss: m.loss, tag: m.tag })).filter(({ k, loss, tag }) => (k % 2 === 0) === (g.color === 'w') && tag && loss >= min && win(r.ev[k].s) >= 15);
}
// Les 5 plus grosses, dans l'ordre de la partie.
export const toStudy = (g) => faults(g).sort((a, b) => b.loss - a.loss).slice(0, 5).sort((a, b) => a.k - b.k);
export function studied(g) {
  if ((S.settings.relus || []).includes(g.id)) return;
  setSettings({ relus: [g.id, ...(S.settings.relus || [])].slice(0, 40) }); logDone('relire');
}

export function program() {
  const f = focus(), out = [], add = (x) => { if (x.left > 0 || x.done > 0) out.push({ ...x, goal: Math.min(x.goal, x.done + x.left), ok: x.done >= Math.min(x.goal, x.done + x.left) }); };
  const due = (fn) => dueCards(fn).length, of = (k) => due((c) => groupOf(c) === k);
  const t = f && TAGS[f.tag], left = f ? due(themed(f.tag)) : 0;
  if (f && (left || themeDone(f.tag))) add({ k: 'theme', goal: 5, done: themeDone(f.tag), left, t: `Corrige ton point faible : ${t.name.toLowerCase()}`, s: 'Des positions de tes parties, sur cette faute-là.', p: FAMILY[f.tag] ? { group: FAMILY[f.tag] } : { tag: f.tag } });
  else add({ k: 'theme', goal: 5, done: doneToday('partie'), left: of('partie'), t: 'Corrige tes fautes en partie', s: 'Tu retrouves la position où tu t\'es trompé, et tu cherches le bon coup.', p: { group: 'partie' } });
  if (FAMILY[f?.tag] !== 'menace') add({ k: 'menace', goal: 5, done: doneToday('menace'), left: of('menace'), t: 'Vois venir ses menaces', s: 'Trouve ce que l\'adversaire prépare, puis empêche-le.', p: { group: 'menace' } });
  add({ k: 'repertoire', goal: 10, done: doneToday('repertoire'), left: of('repertoire'), t: 'Révise ton répertoire', s: 'Rejoue de mémoire tes coups d\'ouverture.', p: { group: 'repertoire' } });
  // Ta dernière défaite pas encore relue, si elle est fraîche.
  const g = activeGames().find((x) => x.res === 'l' && x.sans.length > 10 && Date.now() - x.date < WEEK && !(S.settings.relus || []).includes(x.id)), read = doneToday('relire');
  if (read || g) out.push({ k: 'relire', goal: 1, done: read, left: g ? 1 : 0, ok: read > 0, t: 'Relis ta dernière défaite', s: g ? `Contre ${g.opp} : retrouve tes fautes et cherche mieux.` : 'C\'est fait.', game: g?.id });
  const slow = activeGames().some((x) => x.date >= midnight() && /rapid|classical/.test(x.cls)), played = doneToday('coachee');
  out.push({ k: 'partie', goal: 1, done: played || +slow, left: 1, ok: played > 0 || slow, t: 'Joue une partie en prenant ton temps', s: t && f.tag !== 'positionnel' ? `Contre un bot, avec le coach. Pense à ton point faible : ${t.name.toLowerCase()}.` : 'Contre un bot, avec le coach.' });
  return out;
}
export const FAST = () => /bullet|blitz/.test(mainClass() || '');
