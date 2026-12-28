// Une ligne d'ouverture expliquée coup par coup, jusqu'à une position claire. Tu choisis ce que répond l'adversaire.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore, S, lessonsOf, lessonDone, evaluate, lossOf } from '../lib/store.js';
import { START, walk, replay, turnOf, keyOf, play, line, fmt } from '../lib/chess.js';
import { nameAt } from '../lib/book.js';
import { explainMine, explainTheirs, replies, ledger, status, points, pieces, repMine } from '../lib/lecon.js';
import { sound, confetti } from '../lib/fx.js';
import { Board } from './board.jsx';
import { VsBot } from './play.jsx';
import { Tabs, Steps, San, Badge, EvalBar, useBar, Dock, Five, BarSwitch, useKeys, useAsync, nav, plural } from './bits.jsx';

const NOTE = { roi: 'Sécurité des rois à ton avantage', pions: 'Meilleurs pions', espace: 'Plus d\'espace', activite: 'Pièces plus actives' };
const KIND = { prevu: 'dans ton répertoire', defense: 'sa meilleure défense', erreur: 'erreur tentante', naturel: 'coup naturel' };
const END = { mat: 'Échec et mat', gagnee: 'Position gagnante', mieux: 'Tu sors de l\'ouverture avec un net avantage', egal: 'Tu sors bien de l\'ouverture', moins: 'Position un peu difficile', nulle: 'Partie nulle', perdu: 'Tu t\'es fait mater' };

// La prochaine ligne à suivre : jamais vue, dans l'ouverture que tu rencontres le plus.
export const nextLesson = (color, not) => { const all = lessonsOf(color).flatMap((g) => g.list).filter((l) => l.id !== not); return all.find((l) => !S.lessons[l.id]) || all.sort((a, b) => S.lessons[a.id].at - S.lessons[b.id].at)[0]; };

export function Lesson({ p }) {
  useStore();
  const { color, id, path: target, name } = p, known = !!S.lessons[id];
  const [sans, setSans] = useState([]), [i, setI] = useState(0), [flip, setFlip] = useState(color === 'b');
  const [mode, setMode] = useState(known ? 'cherche' : 'montre'), [how, setHow] = useState('humain');
  const [shown, setShown] = useState(false), [miss, setMiss] = useState(null), [end, setEnd] = useState(null);
  const cur = sans.slice(0, i), steps = replay(cur), st = steps.at(-1), prev = steps.at(-2), fen = st?.after || START, mine = turnOf(fen) === color, live = i === sans.length;
  // La ligne prévue tant qu'on la suit ; ensuite, le répertoire, puis Stockfish.
  const on = cur.every((s, k) => target[k] === s), planned = on ? target[i] : null, wide = !planned && !S.rep[color][keyOf(fen)]?.moves.length;
  const out = useRef(null); // demi-coup où l'on quitte le répertoire
  { let k = 0, f = START; for (; k < cur.length; k++) { if (!S.rep[color][keyOf(f)]?.moves.some((m) => m.san === cur[k])) break; f = steps[k].after; } out.current = k; }
  const extra = wide || out.current < i ? i - out.current : -1;
  const stat = useAsync(() => status(fen, color, extra), [fen, extra]);
  const next = useAsync(async () => { if (!mine || !stat || stat.end) return null; const rep = repMine(color, keyOf(fen)), u = planned ? play(fen, planned).uci : rep[0]?.uci || (await evaluate(fen)).lines[0]?.uci; return u && explainMine(fen, u, st); }, [fen, planned, stat]);
  const foe = useAsync(async () => { if (mine || !stat || stat.end) return null; const r = await replies(fen, color, how), u = planned && play(fen, planned).uci; return u ? { pick: u, list: [r.list.find((x) => x.uci === u) || { uci: u, san: planned, kind: 'prevu', loss: 0 }, ...r.list.filter((x) => x.uci !== u)] } : r; }, [fen, planned, how, stat]);
  const last = useAsync(() => (!st ? null : turnOf(st.before) === color ? explainMine(st.before, st.uci, prev) : explainTheirs(st.before, st.uci, prev)), [st?.before, st?.uci]);
  const bar = useBar(stat?.s || last?.s ? null : fen), ps = stat?.s || last?.s || bar?.s, pf = stat?.s || !last?.s ? fen : st?.before || START;
  const [sacs, setSacs] = useState({});
  useEffect(() => { let ok = true; Promise.all(steps.map((s, k) => (turnOf(s.before) === color ? explainMine(s.before, s.uci, steps[k - 1]).then((x) => [k, x.sac]) : null))).then((l) => ok && setSacs(Object.fromEntries(l.filter(Boolean)))).catch(() => {}); return () => { ok = false; }; }, [cur.join(' ')]);
  const debts = ledger(steps, color, sacs), open = debts.find((d) => !d.paid), justPaid = debts.find((d) => d.paid && (d.paid.at === steps.length - 1 || d.paid.at === steps.length - 2));

  const go = (n) => { setI(Math.max(0, Math.min(sans.length, n))); setMiss(null); setShown(false); setEnd(null); };
  const push = (san) => { setSans([...cur, san]); setI(i + 1); setMiss(null); setShown(false); };
  // Fin de ligne : on l'enregistre une seule fois.
  useEffect(() => { if (!stat?.end || !live || !cur.length) return; setEnd(stat.end); lessonDone(id, cur); if (['mat', 'gagnee'].includes(stat.end)) { sound('bravo'); confetti(); } else sound('juste'); }, [stat?.end, fen]);
  const reveal = mode === 'montre' || shown;
  async function onMove(uci) {
    if (!mine) { const r = play(fen, uci); return r && push(r.san); } // tu peux aussi jouer pour lui
    const r = play(fen, uci), rep = repMine(color, keyOf(fen));
    if (uci === next?.uci || rep.some((m) => m.uci === uci)) { sound('juste'); return push(r.san); }
    setMiss({ san: r.san, wait: true });
    const x = await explainMine(fen, uci);
    if (!x.bad && (extra >= 0 || !rep.length)) return push(r.san); // hors répertoire, tout bon coup convient
    sound('faux'); setMiss({ ...x, ok: !x.bad });
  }
  const step = () => (i < sans.length ? go(i + 1) : mine ? next && play(fen, next.uci) && push(next.san) : foe && push(foe.list[0].san));
  useKeys({ ArrowLeft: () => go(i - 1), ArrowRight: step });
  const title = steps.reduce((a, s) => nameAt(keyOf(s.after)) || a, null)?.name || name || 'Début de partie', done = end && live, more = nextLesson(color, id);
  // Dernier choix adverse où une autre réponse n'a pas été essayée.
  const forks = steps.map((s, k) => k).filter((k) => turnOf(steps[k].before) !== color), fork = forks.filter((k) => k >= 3).at(-1);
  const arrows = miss?.reply ? [{ uci: miss.reply, kind: 'bad' }] : mine && reveal && next && !done ? [{ uci: next.uci, kind: 'good' }] : [];
  const Plan = ({ l }) => l?.length > 0 && <div class="planl"><h3>La suite de ton plan</h3><ol>{l.map((x, k) => <li key={k}><San>{x.san}</San>{x.why && <span> {x.why}</span>}</li>)}</ol></div>;
  const Sac = ({ x }) => x && <div class="sac"><p><strong>{x.net >= 2 ? 'Sacrifice' : 'Pion offert'}.</strong> Tu laisses {x.what} en {x.sq}. S'il prend, {x.text} :</p><p class="moves">{line(x.moves, x.start)}</p></div>;
  const Mine = ({ x }) => <><p>{x.text}</p><Sac x={x.sac} />{x.change?.length > 0 && <p class="tags">{x.change.map(([k, v]) => <span key={k} class={'c-' + k}>{NOTE[k]} <b>+{v.toFixed(1).replace('.', ',')}</b></span>)}</p>}<Plan l={x.plan} /></>;

  return <div class="page lecon">
    <header class="row"><div><h1>{title}</h1><p>{color === 'w' ? 'Tu as les blancs.' : 'Tu as les noirs.'} {extra >= 0 ? 'Ton répertoire s\'arrête là : Stockfish continue avec toi jusqu\'à une position claire.' : `Coup ${Math.min(Math.floor(i / 2) + 1, Math.ceil(target.length / 2))} sur ${Math.ceil(target.length / 2)} de ton répertoire, puis la suite.`}</p></div><button class="ghost" onClick={() => nav('repertoire', { color })}>Quitter</button></header>
    <div class="bar"><Tabs label="Façon d'apprendre" value={mode} onChange={(m) => { setMode(m); setShown(false); }} items={[['montre', 'Montre-moi'], ['cherche', 'Je cherche']]} />
      <label class="field in">Après le répertoire, l'adversaire <select value={how} onChange={(e) => setHow(e.target.value)}><option value="humain">se trompe parfois</option><option value="mieux">se défend au mieux</option></select></label></div>
    <div class="split">
      <div class="left"><div class="bw"><EvalBar s={ps} fen={pf} now={fen} flip={flip} /><Board fen={fen} flip={flip} onMove={onMove} movable={!done && !miss?.wait} last={st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} arrows={arrows} mark={last?.g && last.fen === fen ? { sq: st.uci.slice(2, 4), g: last.g } : null} /></div>
        <Steps i={i} max={sans.length} go={go} flip={() => setFlip(!flip)} extra={<BarSwitch />} />
        <Five s={ps} fen={pf} now={fen} flip={flip} />
        <p class="moves path">{sans.map((s, k) => <button key={k} class={k === i - 1 ? 'on' : ''} onClick={() => go(k + 1)}>{k % 2 ? '' : `${k / 2 + 1}. `}{fmt(s)}</button>)}</p></div>
      <div class="right" aria-live="polite">
        {done && <Done {...{ end, stat, fen, color, debts, steps, more, known }} again={() => { setSans([]); go(0); setMode('cherche'); }} other={fork !== undefined && ((k = fork) => { setEnd(null); setI(k); })} />}
        {open && !done && <p class="note debt"><b>Sacrifice en cours.</b> Tu as donné {open.what} avec <San>{open.san}</San> : tu as encore {points(Math.max(1, open.base - matOf(fen, color)))} de moins qu'avant. Regarde comment ça se rembourse.</p>}
        {justPaid && <p class="note paid"><b>Voilà à quoi servait <San>{justPaid.san}</San>.</b> {justPaid.paid.mate ? 'Il menait au mat.' : <>Avec <San>{justPaid.paid.san}</San>, tu as récupéré ce que tu avais donné.</>}</p>}
        {miss && <section class="panel"><h2><San>{miss.san}</San> {miss.g && <Badge g={miss.g} />}</h2><p>{miss.wait ? 'Stockfish vérifie…' : miss.ok ? 'Ce coup est jouable, mais ce n\'est pas celui de ton répertoire. Cherche encore.' : miss.text}</p>{!miss.wait && <div class="acts"><Dock><button class="primary" onClick={() => setMiss(null)}>Réessayer</button><button onClick={() => { setMiss(null); setShown(true); }}>Montrer le coup</button></Dock></div>}</section>}
        {!done && !miss && !mine && <section class="panel"><h2>{foe ? <>Il répond <San>{foe.list[0].san}</San></> : 'Que peut-il répondre ?'}</h2>
          {foe ? <><Dock><button class="primary wide" onClick={() => push(foe.list[0].san)}>Continuer</button></Dock>
            {foe.list.length > 1 && <><h3>Et s'il joue autre chose ?</h3><div class="alts">{foe.list.slice(1, 7).map((x) => <button key={x.uci} onClick={() => push(x.san)}><San>{x.san}</San><span class={'mut k-' + x.kind}>{x.kind === 'prevu' && x.loss >= 10 ? 'erreur prévue dans ton répertoire' : KIND[x.kind]}{x.n > 0 && `, vu ${x.n} fois`}</span></button>)}</div></>}</> : <p class="mut">Stockfish cherche ses réponses…</p>}</section>}
        {!done && !miss && mine && <section class="panel">
          {st && last && <p class="his"><b>Il a joué <San>{st.san}</San>{last.g && <Badge g={last.g} />}</b> {last.loss >= 10 ? <>C'est une faute.{reveal && last.punish?.san === next?.san ? ' Ton prochain coup en profite.' : reveal && last.punish ? <> Tu peux en profiter avec <San>{last.punish.san}</San> : {last.punish.text[0]?.toLowerCase() + last.punish.text.slice(1)}</> : ' Il y a quelque chose à gagner.'}</> : last.text}</p>}
          <h2>{reveal && next ? <>Joue <San>{next.san}</San></> : 'Quel est ton coup ?'}</h2>
          {!next ? <p class="mut">Stockfish réfléchit…</p> : reveal ? <><Mine x={next} />{next.bad && <p class="mut">C'est le coup de ton répertoire, mais Stockfish préfère autre chose ici.</p>}<Dock><button class="primary wide" onClick={step}>Jouer ce coup</button></Dock></> : <div class="acts"><button onClick={() => setShown(true)}>Montrer le coup</button></div>}</section>}
        {!done && st && last && !mine && <section class="panel"><h2>Ton coup : <San>{st.san}</San> {last.g && <Badge g={last.g} />}</h2><Mine x={last} /></section>}
        {done && <VsBot fen={fen} path={cur} color={color} />}
      </div></div></div>;
}
const matOf = (fen, c) => { const V = { p: 1, n: 3, b: 3, r: 5, q: 9 }; return [...fen.split(' ')[0]].reduce((s, ch) => s + (V[ch.toLowerCase()] || 0) * ((ch < 'a') === (c === 'w') ? 1 : -1), 0); };

function Done({ end, stat, fen, color, debts, steps, more, again, other }) {
  const x = pieces(fen, color), best = useAsync(async () => { if (!stat?.s) return null; const e = await evaluate(fen); return explainMine(fen, e.lines[0].uci); }, [fen]);
  const gifts = useAsync(async () => { const l = []; for (const [k, s] of steps.entries()) if (turnOf(s.before) !== color) { const e = await evaluate(s.before, { need: [s.uci] }), d = lossOf(e, s.uci); if (d >= 10) l.push({ k, san: s.san, next: steps[k + 1]?.san, d }); } return l.sort((a, b) => b.d - a.d).slice(0, 2).sort((a, b) => a.k - b.k); }, [fen]);
  const num = (k) => Math.floor(k / 2) + 1;
  return <section class="panel done"><h2>{END[end]}</h2>
    {end !== 'mat' && end !== 'nulle' && <p>{x.plus ? `Tu as ${x.plus} de plus${x.minus ? `, contre ${x.minus}` : ''}.` : x.minus ? `Il a ${x.minus} de plus.` : 'Autant de pièces des deux côtés.'} {end === 'gagnee' ? 'Et il n\'a rien à reprendre tout de suite.' : end === 'egal' ? 'L\'adversaire s\'est bien défendu : contre des bons coups, une ouverture ne gagne pas toute seule.' : ''}</p>}
    {(gifts?.length > 0 || debts.length > 0) && <><h3>Ce qui a fait la différence</h3><ul class="why">
      {gifts?.map((g) => <li key={g.k}>Coup {num(g.k)} : son <San>{g.san}</San> était une faute{g.next && <>, punie par <San>{g.next}</San></>}.</li>)}
      {debts.map((d) => <li key={'d' + d.at}>Ton sacrifice <San>{d.san}</San> au coup {num(d.at)} (−{points(d.cost)}) : {d.paid ? d.paid.mate ? 'il a mené au mat.' : <>remboursé au coup {num(d.paid.at)}{d.paid.san && <> avec <San>{d.paid.san}</San></>}.</> : 'pas remboursé en matériel, ce qui compte est la position que tu as obtenue.'}</li>)}</ul></>}
    {best?.san && <><h3>Et maintenant ?</h3><p><San>{best.san}</San> : {best.text[0].toLowerCase() + best.text.slice(1)}{best.plan?.[0] && <> Puis {best.plan.map((q) => fmt(q.san)).join(', ')}.</>}</p></>}
    <div class="acts">{more && <Dock><button class="primary" onClick={() => nav('lecon', more2(more))}>Ligne suivante</button></Dock>}{other && <button onClick={() => other(gifts?.at(-1)?.k)}>Et s'il avait joué autre chose ?</button>}<button class="ghost" onClick={again}>La refaire sans aide</button></div></section>;
}
const more2 = (l) => ({ color: l.color, id: l.id, path: l.path, name: l.name?.name });

// La liste des lignes, par ouverture, sur la page Répertoire.
export function LessonList({ color }) {
  const G = lessonsOf(color), all = G.flatMap((g) => g.list), n = all.filter((l) => S.lessons[l.id]).length;
  return <section class="lessons"><div class="row"><h2>Tes ouvertures, coup par coup</h2><span class="mut">{n} sur {plural(all.length, 'ligne suivie', 'lignes suivies')}</span></div>
    {G.slice(0, 14).map((g) => { const d = g.list.filter((l) => S.lessons[l.id]).length; return <details key={g.name}><summary><b>{g.name}</b><span class="mut">{d ? `${d} sur ${g.list.length}` : plural(g.list.length, 'ligne')}{g.n > 0 && `, vu ${g.n} fois`}</span></summary>
      <ul>{g.list.slice(0, 40).map((l) => <li key={l.id}><button onClick={() => nav('lecon', more2(l))}><span><b>{l.name && l.name.name !== g.name ? l.name.name.replace(g.name + ' : ', '') : 'Ligne principale'}</b><span class="mut">{line(l.path)}</span></span>{S.lessons[l.id] ? <span class="ok">Suivie</span> : <span class="mut">Commencer</span>}</button></li>)}</ul></details>; })}</section>;
}
