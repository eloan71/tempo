// L'échiquier : clic ou glisser-déposer, flèches, promotion.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Chess } from '../lib/chess.js';
import SETS from '../pieces.js';
import { S } from '../lib/store.js';
import { boardOf, piecesOf } from '../lib/looks.js';
import { sound } from '../lib/fx.js';
import { Badge } from './bits.jsx';

const F = 'abcdefgh';
const NAMES = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' };
function read(fen) {
  const out = {};
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { out[F[f] + (8 - r)] = (ch < 'a' ? 'w' : 'b') + ch.toUpperCase(); f++; } }
  });
  return out;
}
let uid = 0;
// Garde l'identité des pièces d'une position à l'autre, pour animer leur déplacement.
function track(prev, fen) {
  const now = read(fen), out = [], rest = [];
  const old = [...prev];
  for (const [sq, t] of Object.entries(now)) { const i = old.findIndex((p) => p.sq === sq && p.t === t); if (i >= 0) out.push({ ...old.splice(i, 1)[0], mv: false }); else rest.push([sq, t]); }
  for (const [sq, t] of rest) {
    let i = old.findIndex((p) => p.t === t);
    out.push(i >= 0 ? { ...old.splice(i, 1)[0], sq, mv: true } : { id: ++uid, sq, t });
  }
  out.sort((a, b) => a.id - b.id);
  out.gone = rest.length === 1 || rest.length === 2 ? old.slice(0, 1) : []; // la pièce capturée, le temps de disparaître
  return out;
}

// Pièces prises par un camp, et son avance en points quand il en a une (pion 1, cavalier et fou 3, tour 5, dame 9).
const START_N = { q: 1, r: 2, b: 2, n: 2, p: 8 }, WORTH = { q: 9, r: 5, b: 3, n: 3, p: 1 };
export function material(fen, side) {
  const n = {}; for (const c of fen.split(' ')[0].replace(/[^a-zA-Z]/g, '')) n[c] = (n[c] || 0) + 1;
  const has = (s, t) => n[s === 'w' ? t.toUpperCase() : t] || 0, foe = side === 'w' ? 'b' : 'w', K = Object.keys(START_N);
  const sum = (s) => K.reduce((a, t) => a + has(s, t) * WORTH[t], 0), extra = K.reduce((a, t) => a + (t === 'p' ? 0 : Math.max(0, has(foe, t) - START_N[t])), 0); // pions devenus dames : ils n'ont pas été pris
  const took = ['p', 'n', 'b', 'r', 'q'].map((t) => [t, Math.max(0, START_N[t] - has(foe, t) - (t === 'p' ? extra : 0))]).filter(([, k]) => k);
  return { took, lead: sum(side) - sum(foe) };
}
function Material({ fen, side, top, P }) {
  const { took, lead } = material(fen, side), foe = side === 'w' ? 'b' : 'w', who = side === 'w' ? 'Blancs' : 'Noirs';
  return <div class={'mat ' + (top ? 'top' : 'bot')} role="img" aria-label={`${who} : ${took.length ? 'ont pris ' + took.map(([t, k]) => `${k} ${NAMES[t]}${k > 1 ? 's' : ''}`).join(', ') : 'rien pris'}${lead > 0 ? `, avance de ${lead}` : ''}`}>
    {took.map(([t, k]) => <span key={t}>{Array.from({ length: k }, (_, i) => <img key={i} class={foe} src={P[foe + t.toUpperCase()]} alt="" />)}</span>)}{lead > 0 && <b>+{lead}</b>}</div>;
}

// Flèche : droite, ou en L pour un coup de cavalier (d'abord les deux cases, puis le côté).
function arrowPath(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, ax = Math.abs(dx), ay = Math.abs(dy), pt = (x, y) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  if (ax + ay === 30 && ax && ay) {
    const u = ax > ay ? [Math.sign(dx), 0] : [0, Math.sign(dy)], v = ax > ay ? [0, Math.sign(dy)] : [Math.sign(dx), 0];
    const at = (a, b) => pt(x1 + u[0] * a + v[0] * b, y1 + u[1] * a + v[1] * b);
    return `M${[at(2.5, -.85), at(20.85, -.85), at(20.85, 6), at(22.4, 6), at(20, 10), at(17.6, 6), at(19.15, 6), at(19.15, .85), at(2.5, .85)].join('L')}Z`;
  }
  const L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, at = (t, o) => pt(x1 + ux * t - uy * o, y1 + uy * t + ux * o);
  return `M${[at(2.5, .85), at(L - 4, .85), at(L - 4, 2.4), at(L, 0), at(L - 4, -2.4), at(L - 4, -.85), at(2.5, -.85)].join('L')}Z`;
}

export function Board({ fen, flip = false, onMove, arrows = [], last, mark, movable = true, quiet = false }) {
  const ref = useRef(), pieces = useRef([]), seen = useRef('');
  const [sel, setSel] = useState(null), [drag, setDrag] = useState(null), [promo, setPromo] = useState(null);
  const [notes, setNotes] = useState([]), [ink, setInk] = useState(null); // tes flèches et cases marquées au clic droit
  const P = SETS[piecesOf(S.settings)];
  const before = useRef(null);
  // Un son à chaque coup : différent pour une prise ou un échec.
  useEffect(() => {
    if (before.current && before.current !== fen && !quiet) sound(check ? 'echec' : pieces.current.gone.length ? 'prise' : 'coup');
    before.current = fen;
  }, [fen]);
  useEffect(() => { if (mark?.kind === 'no' && !matchMedia('(prefers-reduced-motion: reduce)').matches) ref.current.animate([0, -2.5, 2, -1, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 220, easing: 'ease-out' }); }, [mark?.sq, mark?.kind]);
  if (seen.current !== fen) { pieces.current = track(pieces.current, fen); seen.current = fen; }
  // Si l'adversaire joue pendant que tu tiens une pièce, tu la gardes en main.
  useEffect(() => { setSel(null); setPromo(null); setNotes([]); setInk(null); if (held.current && !pieces.current.some((p) => p.id === held.current.id)) { held.current = null; setDrag(null); } }, [fen]);
  const held = useRef(null);
  const legal = useMemo(() => { if (!onMove || !movable) return []; try { return new Chess(fen).moves({ verbose: true }); } catch { return []; } }, [fen, movable, !!onMove]);
  const check = useMemo(() => { try { const c = new Chess(fen); if (!c.inCheck()) return null; const t = c.turn(); return pieces.current.find((p) => p.t === t + 'K')?.sq; } catch { return null; } }, [fen]);
  const xy = (sq) => { const f = F.indexOf(sq[0]), r = +sq[1] - 1; return flip ? [7 - f, r] : [f, 7 - r]; };
  // Coordonnées du pointeur dans la zone des cases, sans compter le cadre en bois autour.
  const spot = (e) => { const el = ref.current, b = el.getBoundingClientRect(), w = el.clientWidth / 8; return [(e.clientX - b.left - el.clientLeft) / w, (e.clientY - b.top - el.clientTop) / w]; };
  const at = (e) => { const [x, y] = spot(e).map(Math.floor); return x < 0 || y < 0 || x > 7 || y > 7 ? null : F[flip ? 7 - x : x] + (flip ? y + 1 : 8 - y); };
  const dests = sel ? legal.filter((m) => m.from === sel) : [];
  const attempt = (from, to) => {
    const ms = legal.filter((m) => m.from === from && m.to === to);
    if (!ms.length) return false;
    if (ms[0].promotion) setPromo({ from, to }); else { setSel(null); onMove(from + to); }
    return true;
  };
  const down = (e) => {
    if (promo) return;
    const sq = at(e);
    if (e.button === 2) { if (sq && !held.current) { ref.current.setPointerCapture(e.pointerId); setInk({ from: sq, to: sq }); } return; }
    if (e.button) return;
    if (notes.length) setNotes([]);
    if (sel && sq !== sel && attempt(sel, sq)) return;
    // Toute pièce peut être prise en main ; si le coup n'est pas permis, elle revient à sa place.
    const p = onMove && pieces.current.find((x) => x.sq === sq), can = legal.some((m) => m.from === sq);
    if (p) { ref.current.setPointerCapture(e.pointerId); held.current = { id: p.id, sq }; setDrag({ sq, was: sel === sq }); follow(e); }
    setSel(can ? sq : null);
  };
  // Pendant le glisser, on déplace la pièce directement : l'échiquier n'est pas redessiné à chaque pixel.
  const piece = (sq) => ref.current.querySelector(`.pc[data-sq=${sq}]`);
  const place = (x, y) => `translate(${x * 100}%, ${y * 100}%)`;
  // Le centre de la pièce est toujours exactement sous le pointeur.
  const follow = (e) => { const el = piece(held.current.sq), [x, y] = spot(e); if (el) { el.style.transitionDuration = '0s'; el.style.transform = place(x - .5, y - .5); } };
  const move = (e) => { if (held.current) follow(e); else if (ink) { const to = at(e); if (to && to !== ink.to) setInk({ ...ink, to }); } };
  const release = () => { const h = held.current, el = h && piece(h.sq); held.current = null; if (el) { el.style.transform = place(...xy(h.sq)); el.style.transitionDuration = '.12s'; setTimeout(() => { el.style.transitionDuration = ''; }, 200); } };
  const up = (e) => {
    if (ink) { // même geste deux fois = effacer
      const same = (n) => n.from === ink.from && n.to === ink.to;
      setNotes(notes.some(same) ? notes.filter((n) => !same(n)) : [...notes, ink]); setInk(null); return;
    }
    if (!drag) return;
    const sq = at(e);
    release();
    if (sq && sq !== drag.sq) attempt(drag.sq, sq); else if (drag.was || !legal.some((m) => m.from === drag.sq)) setSel(null);
    setDrag(null);
  };
  const marks = notes; // comme sur chess.com : rien ne s'affiche avant que le bouton soit relâché
  const sqs = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const sq = F[flip ? 7 - x : x] + (flip ? y + 1 : 8 - y);
    const d = dests.find((m) => m.to === sq);
    sqs.push(<div key={sq} style={{ '--ox': -((x * 97 + y * 53) % 360) + 'px', '--oy': -((x * 41 + y * 131) % 360) + 'px' }} class={['sq', (x + y) % 2 ? 'dk' : 'lt', last?.includes(sq) && 'last' + (mark?.g ? ' t-' + mark.g : ''), sel === sq && 'sel', check === sq && 'check', marks.some((n) => n.from === sq && n.to === sq) && 'um', d && (d.captured ? 'cap' : 'dot')].filter(Boolean).join(' ')}>
      {x === 0 && <i class="rk">{sq[1]}</i>}{y === 7 && <i class="fl">{sq[0]}</i>}
    </div>);
  }
  return (<>
    {!quiet && <Material fen={fen} side={flip ? 'w' : 'b'} top P={P} />}
    <div class="board" data-board={boardOf(S.settings)} ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { release(); setDrag(null); setInk(null); }} onContextMenu={(e) => e.preventDefault()} role="img"
      aria-label={'Échiquier. ' + pieces.current.map((p) => `${NAMES[p.t[1].toLowerCase()]} ${p.t[0] === 'w' ? 'blanc' : 'noir'} ${p.sq}`).join(', ')} data-fen={fen} data-can={onMove ? '1' : '0'} data-hold={drag ? '1' : '0'}>
      {sqs}
      {pieces.current.gone?.map((p) => { const [x, y] = xy(p.sq); return <div key={'g' + p.id} class="pc gone" style={{ '--at': `translate(${x * 100}%, ${y * 100}%)`, backgroundImage: `url(${P[p.t]})` }} />; })}
      {pieces.current.map((p) => {
        const [x, y] = xy(p.sq);
        const on = drag?.sq === p.sq;
        return <div key={p.id} data-sq={p.sq} class={'pc ' + p.t[0] + (on ? ' on' : p.mv ? ' mv' : '')} style={{ transform: `translate(${x * 100}%, ${y * 100}%)`, '--img': `url(${P[p.t]})` }}><i /></div>;
      })}
      <svg class="arrows" viewBox="0 0 80 80" aria-hidden="true">
        {[...arrows.filter((a) => a?.uci), ...marks.filter((n) => n.from !== n.to).map((n) => ({ uci: n.from + n.to, kind: 'user' }))].map((a) => {
          const [x1, y1] = xy(a.uci.slice(0, 2)).map((v) => v * 10 + 5), [x2, y2] = xy(a.uci.slice(2, 4)).map((v) => v * 10 + 5);
          return <g key={a.uci + a.kind + fen} class={'ar ' + a.kind}><path style={{ transformOrigin: `${x1}px ${y1}px` }} d={arrowPath(x1, y1, x2, y2)} /></g>;
        })}
      </svg>
      {mark?.g && (() => { const [x, y] = xy(mark.sq); return <div key={fen + mark.g} class={'gb' + (x === 7 ? ' in' : '') + (y === 0 ? ' dn' : '')} style={{ transform: `translate(${x * 100}%, ${y * 100}%)` }}><Badge g={mark.g} /></div>; })()}
      {mark?.kind && <div key={mark.sq + mark.kind} class={'mk ' + mark.kind} style={{ transform: `translate(${xy(mark.sq).map((v) => v * 100 + '%').join(',')})` }}><b /></div>}
      {promo && <div class="promo" onPointerDown={(e) => e.stopPropagation()}>{['q', 'r', 'b', 'n'].map((t) => <button key={t} aria-label={'Promouvoir en ' + NAMES[t]} onClick={() => { const m = promo.from + promo.to + t; setPromo(null); onMove(m); }}><img src={P[fen.split(' ')[1] + t.toUpperCase()]} alt="" /></button>)}</div>}
    </div>
    {!quiet && <Material fen={fen} side={flip ? 'b' : 'w'} P={P} />}
  </>);
}

// Petit échiquier fixe, pour les vignettes.
export function Mini({ fen, flip = false, uci, board, pieces }) {
  const P = SETS[pieces || piecesOf(S.settings)], pos = read(fen);
  const xy = (sq) => { const f = F.indexOf(sq[0]), r = +sq[1] - 1; return flip ? [7 - f, r] : [f, 7 - r]; };
  return <span class="mini" data-board={board || boardOf(S.settings)} aria-hidden="true">
    {uci && [uci.slice(0, 2), uci.slice(2, 4)].map((q) => { const [x, y] = xy(q); return <u key={q} style={{ left: x * 12.5 + '%', top: y * 12.5 + '%' }} />; })}
    {Object.entries(pos).map(([q, t]) => { const [x, y] = xy(q); return <img key={q} class={t[0]} src={P[t]} alt="" style={{ left: x * 12.5 + '%', top: y * 12.5 + '%' }} />; })}
  </span>;
}
