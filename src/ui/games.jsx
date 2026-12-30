// Liste des parties et relecture coup par coup.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore, S, activeGames, review, reviewMany, running, sync, afterImport, evaluate, lineOf, lossOf, noteOf } from '../lib/store.js';
import { instant } from '../lib/engine.js';
import { START, play, replay, fmt, line, pvToSan, turnOf, keyOf, walk } from '../lib/chess.js';
import { win, forWhite, neg, GRADE_NAME } from '../lib/score.js';
import { nameOf } from '../lib/book.js';
import { whyBad, whyGood } from '../lib/explain.js';
import { Board } from './board.jsx';
import { VsBot } from './play.jsx';
import { NextStep } from './next.jsx';
import { toStudy, studied } from '../lib/plan.js';
import { Steps, Dock, Legend, EvalBar, useBar, Five, BarSwitch, Badge, Verdict, San, useKeys, nav, plural, when, CLS } from './bits.jsx';
import { PgnPicker } from './coach.jsx';

const RES = { w: 'Gagnée', d: 'Nulle', l: 'Perdue' };
const tone = (v) => (v >= 78 ? 'up' : v < 65 ? 'down' : 'flat');
export function Games() {
  useStore();
  const [max, setMax] = useState(50);
  const G = activeGames();
  return <div class="page"><header><h1>Parties</h1><p>{plural(G.length, 'partie')} dans les cadences choisies{G.length !== S.games.length && `, ${S.games.length} au total`}.</p></header>
    <div class="bar"><button class="primary" disabled={!!running('sync')} onClick={async () => { if (await sync()) afterImport(); }}>Chercher mes nouvelles parties</button><button disabled={!!running('review') || !G.length} onClick={() => reviewMany(50)}>Relire mes 50 dernières</button><PgnPicker /></div>
    {G.length > 0 && <table class="tb hov"><thead><tr><th>Date</th><th>Adversaire</th><th>Résultat</th><th>Ouverture</th><th>Cadence</th><th class="n">Précision</th></tr></thead><tbody>
      {G.slice(0, max).map((g) => <tr key={g.id}><td>{when(g.date)}</td><td><button class="link" onClick={() => nav('partie', { id: g.id })}>{g.opp}</button> {g.opR && <span class="mut">{g.opR}</span>}</td><td><span class={'rs ' + g.res}>{RES[g.res]}</span></td><td>{nameOf(walk(g.sans, 20))?.family || ''}</td><td>{CLS[g.cls]}</td><td class={'n ' + (S.reviews.has(g.id) ? tone(S.reviews.get(g.id).acc[g.color]) : '')}>{S.reviews.has(g.id) ? S.reviews.get(g.id).acc[g.color] + ' %' : ''}</td></tr>)}</tbody></table>}
    {G.length > max && <button onClick={() => setMax(max + 100)}>Afficher plus</button>}
  </div>;
}

export function Game({ p }) {
  useStore();
  const g = S.games.find((x) => x.id === p.id);
  const steps = useMemo(() => (g ? replay(g.sans) : []), [p.id]);
  const [i, setI] = useState(p.ply ?? 0), [flip, setFlip] = useState(g?.color === 'b'), [prog, setProg] = useState(null);
  const [study, setStudy] = useState(p.study ? 'ask' : ''); // 'ask' : proposée, 'on' : en cours, 'end' : terminée
  const r0 = S.reviews.get(p.id);
  // Un coup de théorie qui est aussi le premier choix de Stockfish compte comme « meilleur coup ».
  const r = useMemo(() => r0 && { ...r0, moves: r0.moves.map((m, k) => (m.g === 'livre' && r0.ev[k]?.pv[0] === m.uci ? { ...m, g: 'meilleur' } : m)) }, [r0]);
  useEffect(() => { if (g && !r) { let on = true; review(g, { pool: instant, tick: (d, t) => on && setProg([d, t]), stop: () => !on }); return () => { on = false; }; } }, [p.id]);
  // Essai : des coups joués à la main à partir de la position affichée, sans toucher à la partie.
  const [alt, setAlt] = useState([]), live = useRef(0);
  const go = (n) => { live.current++; setAlt([]); setI(Math.max(0, Math.min(steps.length, n))); };
  const back = () => { if (!alt.length) return go(i - 1); live.current++; setAlt(alt.slice(0, -1)); };
  async function attempt(uci) {
    const from = alt.at(-1)?.after || steps[i - 1]?.after || START;
    if (!alt.length && steps[i]?.uci === uci) return go(i + 1);
    const t = ++live.current, m = play(from, uci);
    if (!m) return;
    const a = { san: m.san, uci, before: from, after: m.fen };
    setAlt([...alt, a]);
    const e = await evaluate(from, { need: [uci] }), l = lineOf(e, uci), top = e.lines[0], loss = lossOf(e, uci) ?? 0;
    if (t !== live.current) return;
    const reply = l?.pv.length > 1 ? { s: neg(l.s), pv: l.pv.slice(1) } : null;
    setAlt([...alt, { ...a, s: l?.s, next: l?.pv[1], top: top && top.uci !== uci ? top.uci : null, g: noteOf(from, uci, e), text: (loss >= 5 ? whyBad(from, uci, reply, top) : whyGood(from, uci, l?.s, l?.pv)).text }]);
  }
  // La liste des coups suit la lecture, sans faire défiler la page.
  useEffect(() => { const c = document.querySelector('.ml .cur'), l = c?.closest('.ml'); if (l) l.scrollTo({ top: c.offsetTop - l.clientHeight / 2, behavior: 'smooth' }); }, [i]);
  useKeys({ ArrowLeft: back, ArrowRight: () => !alt.length && go(i + 1) });
  const now = alt.at(-1)?.after || steps[i - 1]?.after || START, known = alt.length ? alt.at(-1).s : r?.ev[i]?.s, bar = useBar(known ? null : now); // partie pas encore relue : on évalue la position affichée
  if (!g) return <div class="page"><h1>Partie introuvable</h1><button onClick={() => nav('parties')}>Toutes les parties</button></div>;
  const st = steps[i - 1], fen = st?.after || START, m = r?.moves[i - 1], best = r?.ev[i - 1], ev = r?.ev[i];
  const white = g.color === 'w' ? g.me : g.opp, black = g.color === 'w' ? g.opp : g.me;
  const bestSan = m && best?.pv[0] && best.pv[0] !== st.uci ? pvToSan(st.before, best.pv, 1)[0] : null;
  const why = m && m.loss >= 5 ? m.why || whyBad(st.before, st.uci, ev?.pv.length ? ev : null, { uci: best.pv[0], ...best }).text : null;
  const mineMove = st && turnOf(st.before) === g.color;
  // Relecture guidée : on s'arrête juste avant chacune de tes grosses fautes, tu cherches mieux, puis tu regardes.
  const L = r ? toStudy(g) : [], at = L.findIndex((x) => i === x.k || i === x.k + 1), start = () => { setStudy('on'); go(L[0].k); };
  const quiz = study === 'on' && at >= 0 && i === L[at].k; // tu cherches : rien d'autre à l'écran que la position
  const tr = alt.at(-1), shown = tr || st, from = tr?.s ? tr.before : now, s = known || bar?.s;
  return <div class={'page' + (study && !tr ? ' guide' : '')}>
    <header><h1>{white} contre {black}</h1><p><span class={'rs ' + g.res}>{RES[g.res]}</span> {when(g.date)}, {CLS[g.cls]}. {nameOf(walk(g.sans, 24))?.name}{g.url && /^https:/.test(g.url) && <>. <a href={g.url} target="_blank" rel="noreferrer">Voir sur {g.src}</a></>}</p></header>
    <div class="split">
      <div class="left"><div class="bw"><EvalBar s={s} fen={from} now={now} flip={flip} /><Board fen={now} flip={flip} onMove={attempt} last={shown && [shown.uci.slice(0, 2), shown.uci.slice(2, 4)]} arrows={tr ? (tr.top ? [{ uci: tr.top, kind: 'good' }] : []) : bestSan && !quiz ? [{ uci: best.pv[0], kind: 'good' }] : []} mark={tr ? tr.g && { sq: tr.uci.slice(2, 4), g: tr.g } : m && !quiz ? { sq: st.uci.slice(2, 4), g: m.g } : null} /></div>
        <Steps i={i} max={steps.length} go={(n) => (n === i - 1 ? back() : go(n))} flip={() => setFlip(!flip)} extra={<><BarSwitch /><button class="ghost" onClick={() => nav('labo', { color: g.color, path: g.sans.slice(0, m?.loss >= 5 && mineMove ? i - 1 : i) })}>Rejouer d'ici au labo</button></>} />
        <Five s={s} fen={from} now={now} flip={flip} />
        {r && <Graph r={r} i={i} go={go} />}</div>
      <div class="right">
        {!r && <section class="panel"><h2>Stockfish relit la partie</h2><p class="mut">{prog ? `${prog[0]} positions sur ${prog[1]}` : 'Démarrage du moteur…'}</p></section>}
        {r && !tr && study !== 'end' && (study === 'on' && at >= 0 ? <section class={'panel study' + (quiz ? '' : ' vu')}><p class="mut">Faute {at + 1} sur {L.length}, coup {Math.floor(L[at].k / 2) + 1}</p>
          {quiz ? <><h2>Trouve mieux que <San>{steps[i].san}</San></h2><p>Tu avais joué ça. Essaie autre chose sur l'échiquier.</p><div class="acts"><Dock><button class="primary" onClick={() => go(i + 1)}>Voir l'explication</button></Dock></div></>
            : <div class="acts"><Dock>{at + 1 < L.length ? <button class="primary" onClick={() => go(L[at + 1].k)}>Faute suivante</button> : <button class="primary" onClick={() => { studied(g); setStudy('end'); }}>J'ai tout relu</button>}</Dock></div>}</section>
          : (study || !m) && <section class="panel study">{L.length ? <><h2>{study === 'on' ? 'Reprends où tu en étais' : `${plural(L.length, 'faute')} à revoir`}</h2><p>{L.length > 1 ? 'Les plus grosses de la partie, dans l\'ordre.' : 'La plus grosse de la partie.'} Tu cherches d'abord, l'explication vient après.</p><div class="acts">{study ? <Dock><button class="primary" onClick={start}>{study === 'on' ? 'Revenir à la première faute' : 'Revoir mes fautes'}</button></Dock> : <button class="primary" onClick={start}>Revoir mes fautes</button>}</div></>
            : <><h2>Aucune grosse faute</h2><p>Stockfish n'a rien de sérieux à te reprocher dans cette partie.</p>{study && <div class="acts"><Dock><button class="primary" onClick={() => { studied(g); setStudy('end'); }}>C'est noté</button></Dock></div>}</>}</section>)}
        {study === 'end' && <section class="panel study"><h2>Partie relue</h2><p>{L.length ? 'Tes grosses fautes sont aussi dans tes exercices : elles reviendront.' : 'Bien joué.'}</p><div class="acts"><Dock><NextStep /></Dock></div></section>}
        {tr && <section class="panel"><p class="mut">Ton essai, à la place de la partie : <b>{line(alt.map((a) => a.san), alt[0].before)}</b></p>
          {tr.g ? <><Verdict g={tr.g} san={tr.san} s={tr.s} fen={tr.before} /><p>{tr.text}</p></> : <h2><San>{tr.san}</San> <span class="mut">Stockfish réfléchit…</span></h2>}
          <div class="acts"><button class="primary" onClick={() => go(i)}>Revenir à la partie</button>{tr.next && <button onClick={() => attempt(tr.next)}>Faire répondre Stockfish</button>}<button class="ghost" onClick={back}>Annuler ce coup</button></div></section>}
        {r && !tr && !quiz && <section class="panel"><p class="acc"><span>{white} <b>{r.acc.w} %</b></span><span>{black} <b>{r.acc.b} %</b></span></p>
          {m && <><Verdict g={m.g} san={m.san} s={ev?.s} fen={fen} />{why && <p>{mineMove ? why : `Ses chances de gagner passent de ${Math.round(win(best.s))} % à ${Math.max(0, Math.round(win(best.s) - m.loss))} %.`}</p>}{bestSan && <p>{m.loss >= 5 ? 'Mieux' : 'Premier choix de Stockfish'} : <b>{line(pvToSan(st.before, best.pv, 6), st.before)}</b></p>}</>}</section>}
        {r && !m && !tr && <section class="panel"><p>Avance dans la partie, ou joue un autre coup sur l'échiquier pour voir ce qu'en dit Stockfish.</p><Counts r={r} /></section>}
        <ol class="ml">{steps.map((s, k) => k % 2 === 0 && <li key={k}><span class="mut n">{k / 2 + 1}</span>{[k, k + 1].map((q) => steps[q] && <button key={q} class={i === q + 1 ? 'cur' : ''} onClick={() => go(q + 1)}>{fmt(steps[q].san)}{r && <Badge g={r.moves[q].g} />}</button>)}</li>)}</ol>
        {r && m && <section class="panel"><h2>Les coups de la partie</h2><Counts r={r} /><p class="mut">La précision va de 0 à 100 % : 100 % veut dire que tu as joué comme Stockfish.</p><Legend /></section>}
        <VsBot fen={now} path={[...g.sans.slice(0, i), ...alt.map((a) => a.san)]} color={g.color} />
      </div>
    </div></div>;
}
// Combien de coups de chaque sorte, blancs à gauche, noirs à droite.
const Counts = ({ r }) => <ul class="cnt">{['meilleur', 'bon', 'livre', 'imprecision', 'erreur', 'gaffe'].map((g) => { const n = [0, 1].map((p) => r.moves.filter((m, k) => k % 2 === p && m.g === g).length); return n[0] + n[1] > 0 && <li key={g}><b class="n">{n[0]}</b><span><Badge g={g} /> {GRADE_NAME[g]}</span><b class="n">{n[1]}</b></li>; })}</ul>;
function Graph({ r, i, go }) {
  const n = r.ev.length - 1, w = r.ev.map((e, k) => win(k % 2 === 0 ? e.s : forWhite(e.s, 'b')));
  const X = (k) => (k / Math.max(1, n)) * 500;
  return <svg class="graph" viewBox="0 0 500 90" preserveAspectRatio="none" role="img" aria-label="Avantage au fil de la partie" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); go(Math.round(((e.clientX - b.left) / b.width) * n)); }}>
    <path class="wa" d={`M0 90 ${w.map((v, k) => `L${X(k)} ${90 - v * 0.9}`).join(' ')} L500 90Z`} /><line x1="0" x2="500" y1="45" y2="45" class="mid" />
    {r.moves.map((m, k) => m.loss >= 15 && <rect key={k} x={X(k + 1) - 2} y={90 - w[k + 1] * 0.9 - 3} width="4" height="6" class="bl" />)}<line x1={X(i)} x2={X(i)} y1="0" y2="90" class="now" /></svg>;
}
