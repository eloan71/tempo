// Petits éléments réutilisés partout.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { bump, S, setSettings } from '../lib/store.js';
import { show, forWhite, win, GRADE_NAME, GRADE_IS } from '../lib/score.js';
import { fmt, turnOf } from '../lib/chess.js';

const I = {
  play: 'M9 21h8M8 18h10l-1-4a5 5 0 0 0 1-4c-.500-3-3-5-6-5l-1-2-1 3c-2 1-3 3-4 5l1 2 3-1c1 2-2 3-2 6z',
  look: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.6-2.2-.5-1.4.4-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10zM7.500 12.500v.01M9.500 8v.01M14.500 8v.01', sound: 'M4 10v4h3l5 4V6L7 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 10v4h3l5 4V6L7 10zM16 10l5 5M21 10l-5 5', fire: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.500 1 2 1.500 2C10.500 8 10 6 12 3z',
  coach: 'M4 19V5m0 14h16M8 15l4-5 3 3 5-7', lab: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9', book: 'M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h8M8 11h6',
  tree: 'M6 4v6a4 4 0 0 0 4 4h8M6 10v6a4 4 0 0 0 4 4h8M15 11l3 3-3 3', train: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', games: 'M4 6h16M4 12h16M4 18h10', gear: 'M4 7h10m4 0h2M4 17h2m4 0h10M16 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', first: 'M18 5l-7 7 7 7M6 5v14', last: 'M6 5l7 7-7 7M18 5v14', flip: 'M7 4v14m0 0l-3-3m3 3l3-3M17 20V6m0 0l-3 3m3-3l3 3', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
};
export const Icon = ({ n }) => <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={I[n]} /></svg>;

// Navigation : l'historique du navigateur (bouton retour) fonctionne.
export const route = { page: 'coach', p: {} };
export function nav(page, p = {}) { Object.assign(route, { page, p, k: Date.now() }); history.pushState({ page, p }, ''); bump(); scrollTo(0, 0); }
addEventListener('popstate', (e) => { Object.assign(route, e.state || { page: 'coach', p: {} }, { k: Date.now() }); bump(); });

// Pastille qui glisse sous l'élément actif (onglets et menu).
export function useSlide(sel, dep) {
  const ref = useRef();
  useLayoutEffect(() => {
    const el = ref.current;
    const put = () => { const a = el.querySelector(sel), p = el.querySelector('.slide'); if (!p) return; p.style.opacity = a ? 1 : 0; if (a) Object.assign(p.style, { width: a.offsetWidth + 'px', height: a.offsetHeight + 'px', transform: `translate(${a.offsetLeft}px, ${a.offsetTop}px)` }); };
    put();
    const o = new ResizeObserver(put); o.observe(el); el.querySelectorAll('button').forEach((b) => o.observe(b));
    return () => o.disconnect();
  }, [dep]);
  return ref;
}
export function Tabs({ value, onChange, items, label }) {
  const ref = useSlide('[aria-pressed=true]', value);
  return <div class="tabs" role="group" aria-label={label} ref={ref}><span class="slide" />{items.map(([v, t]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}
export const Wdl = ({ x }) => { const p = (v) => Math.round((v / x.n) * 100); return <span class="wdl" title={`${x.w} victoires, ${x.d} nulles, ${x.l} défaites`}><i class="w" style={{ width: p(x.w) + '%' }} /><i class="d" style={{ width: p(x.d) + '%' }} /><i class="l" style={{ width: p(x.l) + '%' }} /></span>; };
// Pastille ronde d'un coup : étoile, coche, livre, ou les signes d'échecs ?!, ? et ??.
const SHAPE = { meilleur: 'M12 4.600l2.200 4.700 5.100.600-3.800 3.500 1 5.100L12 16l-4.500 2.500 1-5.100L4.700 9.900l5.100-.6z', bon: 'M6.500 12.600l3.700 3.700 7.300-8', livre: 'M12 8c-1.500-1.300-3.700-1.600-6-1.300v9.600c2.300-.3 4.500 0 6 1.300 1.500-1.300 3.700-1.600 6-1.300V6.700c-2.300-.3-4.500 0-6 1.300zM12 8v9.600' };
const SIGN = { imprecision: '?!', erreur: '?', gaffe: '??' };
export const Badge = ({ g }) => <svg class={'bdg g-' + g} viewBox="0 0 24 24" role="img" aria-label={GRADE_NAME[g]}><title>{GRADE_NAME[g]}</title><circle cx="12" cy="12" r="11.5" />{SHAPE[g] ? <path class={g} d={SHAPE[g]} /> : <text x="12" y="17.300" text-anchor="middle">{SIGN[g]}</text>}</svg>;
// Une phrase plutôt qu'une étiquette : [étoile] Cf3 est le meilleur coup.
export const Verdict = ({ g, san, s, fen }) => <h2 class="vd"><Badge g={g} /><span><San>{san}</San> {GRADE_IS[g]}</span>{s && <Score s={s} fen={fen} />}</h2>;
// Légende des pastilles, repliée par défaut.
const MEANS = { meilleur: 'le premier choix de Stockfish', bon: 'presque aussi fort que le meilleur', livre: "un coup d'ouverture connu et correct", imprecision: 'tu perds un petit avantage', erreur: 'tu perds un avantage net', gaffe: 'le coup qui peut coûter la partie' };
export const Legend = () => <details class="leg"><summary>Que veulent dire les pastilles ?</summary><p>Stockfish note tous les coups, les tiens comme ceux d'en face.</p><ul>{Object.entries(MEANS).map(([g, t]) => <li key={g}><Badge g={g} /><span><b>{GRADE_NAME[g]}</b> : {t}</span></li>)}</ul></details>;
// Un coup avec sa barre d'avantage : la part claire est celle des blancs.
export const MoveRow = ({ san, s, fen, g, extra, onClick }) => <button class="mrow" onClick={onClick}><span class="mg">{g && <Badge g={g} />}</span><San>{san}</San><span class="hbar" title="Part claire : les blancs. Part foncée : les noirs."><i style={{ transform: `scaleX(${s ? win(forWhite(s, turnOf(fen))) / 100 : 0.5})` }} /></span>{s ? <Score s={s} fen={fen} /> : <span class="score mut">…</span>}{extra && <span class="mut ex1">{extra}</span>}</button>;
export const Score = ({ s, fen }) => <span class="score">{show(forWhite(s, turnOf(fen)), 2)}</span>;
export const San = ({ children }) => <b class="san">{fmt(children)}</b>;

// Barre 5 couleurs : même mesure que la barre classique, vue par le joueur du bas, avec un curseur.
const ZONES = ['Tu perds', 'Tu es moins bien', 'Égalité', 'Tu es mieux', 'Tu gagnes'];
export function EvalBar({ s, fen, flip }) {
  const w = s ? win(forWhite(s, turnOf(fen))) : 50;
  if (S.settings.bar5) {
    const me = flip ? 100 - w : w, z = Math.min(4, Math.floor(me / 20));
    return <div class={'evalbar five' + (s ? '' : ' off')} title={s ? ZONES[z] : 'Évaluation cachée'}>{ZONES.map((t, k) => <u key={k} class={'z' + k + (s && k === z ? ' on' : '')} />)}{s && <><i style={{ bottom: Math.max(1, Math.min(99, me)) + '%' }} /><b style={{ bottom: Math.max(5, Math.min(95, me)) + '%' }}>{show(forWhite(s, turnOf(fen))).replace(/^[+−]/, '')}</b></>}</div>;
  }
  return <div class={'evalbar' + (flip ? ' flip' : '') + (s ? '' : ' off')} title={s ? 'Avantage selon Stockfish (positif : les blancs sont mieux)' : 'Évaluation cachée'}><i style={{ transform: `scaleY(${w / 100})` }} />{s && <b class={w >= 50 ? 'lo' : 'hi'}>{show(forWhite(s, turnOf(fen))).replace(/^[+−]/, '')}</b>}</div>;
}

export function useKeys(map) {
  useEffect(() => {
    const f = (e) => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const h = map[e.key]; if (h) { e.preventDefault(); h(); } };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
}
export const BarSwitch = () => <button class="icon" aria-pressed={!!S.settings.bar5} aria-label={S.settings.bar5 ? 'Revenir à la barre classique' : 'Passer à la barre 5 couleurs'} title={S.settings.bar5 ? 'Barre classique' : 'Barre 5 couleurs'} onClick={() => setSettings({ bar5: !S.settings.bar5 })}><span class="bar5"><u /><u /><u /><u /><u /></span></button>;
export const Steps = ({ i, max, go, flip, extra }) => <div class="steps">
  <button class="icon" aria-label="Début" disabled={!i} onClick={() => go(0)}><Icon n="first" /></button>
  <button class="icon" aria-label="Coup précédent" disabled={!i} onClick={() => go(i - 1)}><Icon n="prev" /></button>
  <button class="icon" aria-label="Coup suivant" disabled={i >= max} onClick={() => go(i + 1)}><Icon n="next" /></button>
  <button class="icon" aria-label="Fin" disabled={i >= max} onClick={() => go(max)}><Icon n="last" /></button>
  <button class="icon" aria-label="Retourner l'échiquier" onClick={flip}><Icon n="flip" /></button>{extra}
</div>;

export function save(name, text, type = 'text/plain') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const plural = (n, s, p = s + 's') => `${n} ${n > 1 ? p : s}`;
export const when = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const CLS = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', classical: 'Classique', daily: 'Correspondance', tempo: 'Contre Stockfish' };
export function useAsync(fn, deps) { const [v, set] = useState(null); useEffect(() => { let on = true; set(null); Promise.resolve(fn()).then((x) => on && set(x), (e) => on && set({ error: e.message })); return () => { on = false; }; }, deps); return v; }
