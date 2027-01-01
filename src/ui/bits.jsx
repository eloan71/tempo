// Petits éléments réutilisés partout.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bump, S, setSettings, evaluate } from '../lib/store.js';
import { show, forWhite, win, GRADE_NAME, GRADE_IS } from '../lib/score.js';
import { fmt, turnOf, Chess, replay, START } from '../lib/chess.js';
import { five } from '../lib/cinq.js';
import MENU from '../icones.js';

const I = {
  play: 'M9 21h8M8 18h10l-1-4a5 5 0 0 0 1-4c-.500-3-3-5-6-5l-1-2-1 3c-2 1-3 3-4 5l1 2 3-1c1 2-2 3-2 6z',
  look: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.6-2.2-.5-1.4.4-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10zM7.500 12.500v.01M9.500 8v.01M14.500 8v.01', sound: 'M4 10v4h3l5 4V6L7 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 10v4h3l5 4V6L7 10zM16 10l5 5M21 10l-5 5', fire: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.500 1 2 1.500 2C10.500 8 10 6 12 3z',
  coach: 'M4 19V5m0 14h16M8 15l4-5 3 3 5-7', lab: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9', book: 'M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h8M8 11h6',
  tree: 'M6 4v6a4 4 0 0 0 4 4h8M6 10v6a4 4 0 0 0 4 4h8M15 11l3 3-3 3', train: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', games: 'M4 6h16M4 12h16M4 18h10', gear: 'M4 7h10m4 0h2M4 17h2m4 0h10M16 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', first: 'M18 5l-7 7 7 7M6 5v14', last: 'M6 5l7 7-7 7M18 5v14', flip: 'M7 4v14m0 0l-3-3m3 3l3-3M17 20V6m0 0l-3 3m3-3l3 3', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
};
export const MenuIcon = ({ n }) => <svg class="ic mi" viewBox="0 0 256 256" aria-hidden="true"><path d={MENU[n]} /></svg>;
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
// Pastille ronde d'un coup : étoile, coche, livre, livre barré (le coup qui sort du répertoire), ou les signes d'échecs ?!, ? et ??.
const SHAPE = { meilleur: 'M12 4.600l2.200 4.700 5.100.600-3.800 3.500 1 5.100L12 16l-4.500 2.500 1-5.100L4.700 9.900l5.100-.6z', bon: 'M6.500 12.600l3.700 3.700 7.300-8', livre: 'M12 8c-1.500-1.300-3.700-1.600-6-1.300v9.600c2.300-.3 4.500 0 6 1.300 1.500-1.300 3.700-1.600 6-1.300V6.700c-2.300-.3-4.500 0-6 1.300zM12 8v9.600' };
SHAPE.hors = SHAPE.livre.split('zM')[0] + 'z';
const SIGN = { imprecision: '?!', erreur: '?', gaffe: '??' };
export const Badge = ({ g }) => <svg class={'bdg g-' + g} viewBox="0 0 24 24" role="img" aria-label={GRADE_NAME[g]}><title>{GRADE_NAME[g]}</title><circle cx="12" cy="12" r="11.5" />{SHAPE[g] ? <><path class={g} d={SHAPE[g]} />{g === 'hors' && <><path class="dos" d="M12 8.600v8.600" /><path class="vide" d="M5.200 18.800L18.800 5.200" /><path class="barre" d="M5.200 18.800L18.800 5.200" /></>}</> : <text x="12" y="17.300" text-anchor="middle">{SIGN[g]}</text>}</svg>;
// Une phrase plutôt qu'une étiquette : [étoile] Cf3 est le meilleur coup.
export const Verdict = ({ g, san, s, fen }) => <h2 class="vd"><Badge g={g} /><span><San>{san}</San> {GRADE_IS[g]}</span>{s && <Score s={s} fen={fen} />}</h2>;
// Légende des pastilles, repliée par défaut.
const MEANS = { meilleur: 'le premier choix de Stockfish', bon: 'presque aussi fort que le meilleur', livre: "un coup d'ouverture connu et correct", imprecision: 'tu perds un petit avantage', erreur: 'tu perds un avantage net', gaffe: 'le coup qui peut coûter la partie' };
export const Legend = () => <details class="leg"><summary>Que veulent dire les pastilles ?</summary><p>Stockfish note tous les coups, les tiens comme ceux d'en face.</p><ul>{Object.entries(MEANS).map(([g, t]) => <li key={g}><Badge g={g} /><span><b>{GRADE_NAME[g]}</b> : {t}</span></li>)}</ul></details>;
// Un coup avec sa barre d'avantage : la part claire est celle des blancs.
export const MoveRow = ({ san, s, fen, g, extra, onClick }) => <button class="mrow" onClick={onClick}><span class="mg">{g && <Badge g={g} />}</span><San>{san}</San><span class="hbar" title="Part claire : les blancs. Part foncée : les noirs."><i style={{ transform: `scaleX(${s ? win(forWhite(s, turnOf(fen))) / 100 : 0.5})` }} /></span>{s ? <Score s={s} fen={fen} /> : <span class="score mut">…</span>}{extra && <span class="mut ex1">{extra}</span>}</button>;
export const Score = ({ s, fen }) => <span class="score">{show(forWhite(s, turnOf(fen)), 2)}</span>;
export const San = ({ children }) => <b class="san">{fmt(children)}</b>;

// Barre 5 couleurs, d'après l'idée de Julien Song : la part du joueur du bas est découpée selon ce qui fait sa position.
const FIVE = [
  ['materiel', 'Matériel', 'La valeur de tes pièces et de tes pions, comparée à celle de l\'adversaire.'],
  ['roi', 'Roi', 'La sécurité des rois : pions devant lui, pièces qui l\'attaquent, échecs possibles.'],
  ['pions', 'Pions', 'La structure : pions passés, reliés, isolés ou doublés.'],
  ['espace', 'Espace', 'Les cases sûres que tu contrôles derrière tes pions, au centre.'],
  ['activite', 'Activité', 'Des pièces bien placées, qui ont beaucoup de cases et qui créent des menaces.'],
];
const notes5 = (fen, flip) => { const r = five(fen); return FIVE.map(([k]) => (flip ? -r[k] : r[k])); };
const num5 = (x) => (Math.abs(x) < 0.05 ? 'égal' : (x > 0 ? '+' : '−') + Math.abs(x).toFixed(1).replace('.', ','));
const list5 = (l) => l.map(({ k, x }) => `${{ materiel: 'le matériel', roi: 'la sécurité du roi', pions: 'les pions', espace: 'l\'espace', activite: 'l\'activité des pièces' }[k]} (${num5(x)})`).join(' et ');
// Une phrase qui relie les cinq notes à l'avis de Stockfish, y compris quand les deux ne sont pas d'accord.
function why5(N, me, who) {
  const L = N.map((x, i) => ({ k: FIVE[i][0], x })), up = L.filter((n) => n.x >= 0.25).sort((a, b) => b.x - a.x).slice(0, 2), down = L.filter((n) => n.x <= -0.25).sort((a, b) => a.x - b.x).slice(0, 2), sum = N.reduce((a, b) => a + b, 0);
  if (me >= 60) return !up.length || sum <= 0 ? `Stockfish préfère les ${who}, mais pas à cause de ces notes : il a vu une suite de coups forte.` : `Les ${who} sont mieux grâce à ${list5(up)}.${down.length ? ` Ça compte plus que ${list5(down)}.` : ''}`.replace('à le ', 'au ').replace('à les ', 'aux ');
  if (me <= 40) return !down.length || sum >= 0 ? `Les notes des ${who} semblent bonnes, mais Stockfish a vu une suite de coups forte pour l'adversaire.` : `Ce qui coûte aux ${who} : ${list5(down)}.${up.length ? ` Et ça pèse plus que ${list5(up)}.` : ''}`;
  return up.length && down.length ? `Équilibre : pour les ${who}, ${list5(up)} compense ${list5(down)}.`.replace(/( et .*) compense /, '$1 compensent ') : 'Position équilibrée.';
}
// L'avis de Stockfish sur la position affichée, dès ses premiers calculs, puis de plus en plus précis. `full` : l'analyse terminée.
export function useBar(fen) {
  const [x, set] = useState(null);
  useEffect(() => {
    if (!fen) return;
    let on = true; const c = new Chess(fen);
    if (c.isGameOver()) set({ fen, s: c.isCheckmate() ? { mate: 0 } : { cp: 0 } });
    else evaluate(fen, { onInfo: ({ depth, lines }) => on && depth >= 6 && lines[0] && set({ fen, s: lines[0].s }) }).then((r) => on && set({ fen, s: r.lines[0]?.s, full: r }), () => {});
    return () => { on = false; };
  }, [fen]);
  return x?.fen === fen ? x : null;
}
export function Five({ s, fen, now = fen, flip }) {
  const [tip, setTip] = useState(null);
  if (!S.settings.bar5) return null;
  const N = notes5(now, flip), w = s ? win(forWhite(s, turnOf(fen))) : 50, who = flip ? 'noirs' : 'blancs';
  return <section class="cinq" aria-label={`D'où vient l'avantage, pour les ${who}`}><div>{FIVE.map(([k, t, d], i) => <button key={k} class={'c-' + k} title={d} aria-pressed={tip === i} onClick={() => setTip(tip === i ? null : i)}><span>{t}</span><b>{num5(N[i])}</b></button>)}</div>
    <p>{tip !== null ? <><strong>{FIVE[tip][1]}.</strong> {FIVE[tip][2]}</> : s ? why5(N, flip ? 100 - w : w, who) : 'Stockfish calcule…'}</p></section>;
}
export function EvalBar({ s: got, fen: at, now = at, flip }) {
  // Pendant le calcul, la barre garde sa dernière valeur au lieu de s'éteindre.
  const old = useRef({}); if (got) old.current = { s: got, fen: at };
  const { s, fen } = old.current, num = !got ? '' : got.mate !== undefined && new Chess(now).isCheckmate() ? '#' : show(forWhite(s, turnOf(fen))).replace(/^[+−]/, '');
  const w = s ? win(forWhite(s, turnOf(fen))) : 50;
  if (S.settings.bar5) {
    const me = flip ? 100 - w : w, N = notes5(now, flip);
    return <div class={'evalbar five' + (flip ? ' flip' : '') + (s ? '' : ' off')} title="Couleurs : ce qui fait la position du joueur du bas"><div class="mine" style={{ height: Math.max(4, Math.min(100, me)) + '%' }}>{FIVE.map(([k], i) => <u key={k} class={'c-' + k} style={{ flexGrow: Math.max(0.3, 0.6 + N[i]) }} />)}</div><b class={(w >= 50 ? 'lo' : 'hi') + (num ? '' : ' none')}>{num}</b></div>;
  }
  return <div class={'evalbar' + (flip ? ' flip' : '') + (s ? '' : ' off')} title="Avantage selon Stockfish (positif : les blancs sont mieux)"><i style={{ transform: `scaleY(${w / 100})` }} /><b class={w >= 50 ? 'lo' : 'hi'}>{num}</b></div>;
}

export function useKeys(map) {
  useEffect(() => {
    const f = (e) => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const h = map[e.key]; if (h) { e.preventDefault(); h(); } };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
}
// L'arrivée d'une position : tous les coups se rejouent à la suite depuis le début, puis c'est à toi. Milieu de partie : les 12 derniers.
// `frame` : la position à montrer en attendant, null quand c'est fini. `stop` : passer tout de suite à la fin.
// `slow` : numéro du coup sur lequel on s'attarde (celui qui sort du répertoire).
const LINGER = 800;
export function useReplay(id, path, skip, slow) {
  const n = path.length, from = n > 24 ? n - 12 : 0, step = Math.round(Math.max(230, Math.min(430, 4500 / (n - from || 1))));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, steps = useMemo(() => replay(path), [id]), timers = useRef([]);
  const [x, set] = useState({ id: skip ? id : null, k: n }), k = x.id === id ? x.k : calm ? n : from;
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => { if (k < n) for (let m = from + 1; m <= n; m++) timers.current.push(setTimeout(() => set({ id, k: m }), 400 + (m - from - 1) * step + (m === n ? 120 : 0) + (m > slow + 1 && slow >= from ? LINGER : 0))); return clear; }, [id]);
  const st = steps[k - 1];
  return { k, step, frame: k < n ? { fen: st?.after || START, last: st && [st.uci.slice(0, 2), st.uci.slice(2, 4)] } : null, stop: () => { if (k < n) { clear(); set({ id, k: n }); } } };
}
export const BarSwitch = () => <button class="icon" aria-pressed={!!S.settings.bar5} aria-label={S.settings.bar5 ? 'Revenir à la barre classique' : 'Passer à la barre 5 couleurs'} title={S.settings.bar5 ? 'Barre classique' : 'Barre 5 couleurs'} onClick={() => setSettings({ bar5: !S.settings.bar5 })}><span class="bar5"><u /><u /><u /><u /><u /></span></button>;
// Le bouton pour continuer. Sur téléphone, il reste en bas de l'écran : on enchaîne sans faire défiler la page.
export const Dock = ({ children }) => <div class="dock">{children}</div>;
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
