// Ouvertures : tes positions, tes résultats, tes erreurs selon Stockfish.
import { useState } from 'preact/hooks';
import { useStore, S, tree, score, leaks, openingsOf, scanOpenings, running, evaluate, noteOf, addLine, repMine, cardsOf, leakState, strayLeak, strayFrom, firstMoves } from '../lib/store.js';
import { START, keyOf, turnOf, walk, play, line, fmt, pvToSan } from '../lib/chess.js';
import { grade } from '../lib/score.js';
import { VsBot } from './play.jsx';
import { nameAt } from '../lib/book.js';
import { whyBad } from '../lib/explain.js';
import { Board } from './board.jsx';
import { Tabs, Legend, Steps, EvalBar, useBar, Five, BarSwitch, useReplay, Badge, Verdict, Score, San, Wdl, useKeys, useAsync, nav, plural } from './bits.jsx';

export function Openings({ p }) {
  useStore();
  const [color, setColor] = useState(p.color || 'w');
  const [sans, setSans] = useState(p.path || []), [i, setI] = useState((p.path || []).length), [flip, setFlip] = useState(p.color === 'b');
  const [all, setAll] = useState(false);
  const [rep, setRep] = useState({ id: 0, path: p.path || [] }), out = strayFrom(color, rep.path), rp = useReplay(rep.id, rep.path, false, out?.ply), show = rp.frame;
  const load = (path) => { setSans(path); setI(path.length); setRep({ id: rep.id + 1, path }); };
  const cur = sans.slice(0, i), steps = walk(cur), st = steps[steps.length - 1];
  const fen = st?.after.fen || START, key = keyOf(fen), mine = turnOf(fen) === color;
  const T = tree(color), node = T.get(key);
  const moves = node ? [...node.moves.values()].sort((a, b) => b.n - a.n) : [];
  const need = moves.slice(0, 12).map((m) => m.uci);
  const was = useAsync(() => (st ? evaluate(st.before.fen, { need: [st.uci] }) : null), [fen, st?.uci]), note = st && was?.lines && noteOf(st.before.fen, st.uci, was);
  const ev = useAsync(() => evaluate(fen, { need }), [fen, color, S.games.length]);
  const bar = useBar(fen);
  const L = leaks(color), here = L.filter((l) => l.node.key === key);
  const go = (n) => { rp.stop(); setI(Math.max(0, Math.min(sans.length, n))); };
  const push = (san) => { setSans([...cur, san]); setI(i + 1); };
  useKeys({ ArrowLeft: () => go(i - 1), ArrowRight: () => go(i + 1) });
  if (!S.games.length) return <div class="page"><header><h1>Ouvertures</h1><p>Importe tes parties pour voir ce que tu joues vraiment, et où Stockfish n'est pas d'accord.</p><div class="acts"><button class="primary" onClick={() => nav('coach')}>Importer mes parties</button></div></header></div>;
  const best = ev?.lines?.[0], bad = here[0], name = steps.reduce((n, s) => nameAt(s.after.key) || n, null);
  const pickL = (x) => (x.some((l) => l.move.n > 1) ? x.filter((l) => all || l.move.n > 1) : x), shown = pickL(L.filter((l) => !strayLeak(l))), apart = pickL(L.filter(strayLeak));
  const arrows = mine && best ? [{ uci: best.uci, kind: 'good' }, bad && bad.move.uci !== best.uci && { uci: bad.move.uci, kind: 'bad' }] : [];
  const setC = (c) => { setColor(c); setFlip(c === 'b'); setSans([]); setI(0); rp.stop(); };
  const scanning = running('scan');
  return <div class="page">
    <header><h1>Ouvertures</h1></header>
    <div class="bar"><Tabs label="Couleur" value={color} onChange={setC} items={[['w', 'Avec les blancs'], ['b', 'Avec les noirs']]} />
      {!scanning && <button onClick={scanOpenings}>Relancer l'analyse</button>}{scanning && <span class="mut">Stockfish : {scanning.done} positions sur {scanning.total}</span>}</div>
    <div class="split">
      <div class="left"><div class={'bw' + (show ? ' joue' : '')} style={{ '--pas': rp.step * .85 + 'ms' }} onPointerDown={rp.stop}><EvalBar s={bar?.s} fen={fen} flip={flip} /><Board key={rep.id} fen={show ? show.fen : fen} flip={flip} movable={!show} onMove={(u) => push(play(fen, u).san)} arrows={show ? [] : arrows} last={show ? show.last : st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} mark={show && out && rp.k - 1 === out.ply ? { sq: show.last[1], g: 'hors' } : note && !show ? { sq: st.uci.slice(2, 4), g: note } : null} /></div>
        <Steps i={i} max={sans.length} go={go} flip={() => setFlip(!flip)} extra={<><BarSwitch /><button class="ghost" onClick={() => nav('labo', { color, path: cur })}>Jouer d'ici au labo</button></>} />
        <Five s={bar?.s} fen={fen} flip={flip} />
        <p class="moves">{name && <strong>{name.name}. </strong>}{line(cur) || 'Position de départ'}</p></div>
      <div class="right">
        {bad && <section class="panel verdict"><Verdict g={grade(bad.loss)} san={bad.move.san} />
          <p>Joué {plural(bad.move.n, 'fois', 'fois')}, {Math.round(score(bad.move))} % des points. {explain(bad)}</p>
          <p>Stockfish joue <San>{pvToSan(fen, bad.best.pv, 1)[0]}</San> : {line(pvToSan(fen, bad.best.pv, 6), fen)}</p>
          <div class="acts">{cardsOf((c) => c.id === bad.id).length > 0 && <button class="primary" onClick={() => nav('entrainement', { go: 1, id: bad.id })}>M'entraîner dessus</button>}
            {!repMine(color, key).some((m) => m.uci === bad.best.uci) && <button onClick={() => addLine(color, [...cur, pvToSan(fen, bad.best.pv, 1)[0]], { replaceLast: true })}>Mettre {fmt(pvToSan(fen, bad.best.pv, 1)[0])} dans mon répertoire</button>}</div></section>}
        <section class="panel"><h2>{mine ? 'Ce que tu joues ici' : 'Ce qu\'on joue contre toi'}</h2>
          {moves.length ? <table class="tb hov"><thead><tr><th>Coup</th><th class="n">Parties</th><th>Résultats</th><th class="n">Ta réussite</th><th>Note</th></tr></thead><tbody>
            {moves.slice(0, 12).map((m) => { const g = ev?.lines ? noteOf(fen, m.uci, ev) : null; return <tr key={m.uci}><td><button class="link" onClick={() => push(m.san)}><San>{m.san}</San></button></td><td class="n">{m.n}</td><td><Wdl x={m} /></td><td class="n">{Math.round(score(m))} %</td><td>{g ? <Badge g={g} /> : <span class="mut">{ev ? '' : '…'}</span>}</td></tr>; })}</tbody></table>
            : <p class="mut">Aucune de tes parties n'est passée par cette position. Explore-la au labo.</p>}
          <p class="mut">« Ta réussite » : 100 % si tu gagnes toujours, 50 % si tu gagnes une fois sur deux.</p><Legend />
        </section>
        <VsBot fen={fen} path={cur} color={color} />
      </div>
    </div>
    <section><div class="row"><h2>Tes erreurs d'ouverture</h2>{L.some((l) => l.move.n === 1) && L.some((l) => l.move.n > 1) && <label class="chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Inclure celles jouées une seule fois</label>}</div>
      <First color={color} />
      {shown.length ? <Errors list={shown} cur={key} load={load} /> : <p class="mut">{scanning ? 'Stockfish cherche, la liste se remplit au fur et à mesure.' : 'Aucune erreur répétée trouvée dans les positions analysées.'}</p>}
      {apart.length > 0 && <details class="apartl"><summary><b>Hors de ton répertoire</b> <span class="mut">{plural(apart.length, 'erreur')}</span></summary><p class="mut">Là, tu étais parti dans une autre ouverture que celle de ton répertoire. Ces erreurs ne sont plus dans tes exercices du jour. Si tu changes ton répertoire, le tri se refait tout seul.</p><Errors list={apart} cur={key} load={load} /></details>}</section>
    <section><h2>Tes résultats par ouverture</h2><table class="tb"><thead><tr><th>Ouverture</th><th class="n">Parties</th><th>Résultats</th><th class="n">Ta réussite</th></tr></thead><tbody>{openingsOf(color).slice(0, 12).map((o) => <tr key={o.name}><td>{o.name}</td><td class="n">{o.n}</td><td><Wdl x={o} /></td><td class="n">{Math.round(score(o))} %</td></tr>)}</tbody></table></section>
  </div>;
}
// Le premier coup n'est pas dans le répertoire : on le demande, pour pouvoir trier les erreurs.
function First({ color }) {
  const rows = firstMoves(color); if (!rows.length) return null;
  return <div class="panel first"><h3>Que joues-tu avec les {color === 'w' ? 'blancs' : 'noirs'} ?</h3><p>Touche ton coup : il entre dans ton répertoire, et les erreurs des autres ouvertures sont rangées à part.</p>
    {rows.map((r) => <div key={r.path.join(' ')} class="fr"><span>{r.path.length ? <>Contre <San>{'1. ' + fmt(r.path[0])}</San></> : 'Au premier coup'}</span>{r.moves.map((m) => <button key={m.uci} onClick={() => addLine(color, [...r.path, m.san])}><San>{m.san}</San> <span class="mut">{plural(m.n, 'partie')}</span></button>)}</div>)}</div>;
}
const Errors = ({ list, cur, load }) => <table class="tb hov"><thead><tr><th>Ton coup</th><th>Mieux</th><th>Position</th><th class="n">Fois</th><th>Résultats</th><th>Gravité</th><th>Progression</th></tr></thead><tbody>
  {list.slice(0, 40).map((l) => <tr key={l.id} class={l.node.key === cur ? 'cur' : ''}><td><button class="link" onClick={() => { load(l.node.path); scrollTo({ top: 0, behavior: 'smooth' }); }}><San>{l.move.san}</San></button></td><td><San>{pvToSan(l.node.fen, l.best.pv, 1)[0]}</San></td><td class="pos">{line(l.node.path)}</td><td class="n">{l.move.n}</td><td><Wdl x={l.move} /></td><td><Badge g={grade(l.loss)} /></td><td>{(() => { const x = leakState(l); return x.k === 'fixed' ? <span class="up">Corrigé{x.avoided ? `, évité ${plural(x.avoided, 'fois', 'fois')}` : ''}</span> : x.k === 'again' ? <span class="down">Rejoué depuis</span> : <span class="mut">À corriger</span>; })()}</td></tr>)}</tbody></table>;
function explain(b) {
  const l = b.r.lines.find((x) => x.uci === b.move.uci) || b.r.extra[b.move.uci];
  const s = l.s.mate !== undefined ? { mate: -l.s.mate } : { cp: -l.s.cp };
  return whyBad(b.node.fen, b.move.uci, l.pv.length > 1 ? { s, pv: l.pv.slice(1) } : null).text;
}
