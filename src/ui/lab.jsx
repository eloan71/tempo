// Le labo : tu joues les deux camps, y compris les coups adverses les plus bêtes.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore, S, tree, evaluate, lossOf, lineOf, openingsOf, activeGames, addLine, repMine, logDone, noteOf } from '../lib/store.js';
import { START, play, turnOf, keyOf, line, pvToSan, fmt, Chess, walk } from '../lib/chess.js';
import { instant } from '../lib/engine.js';
import { win, grade } from '../lib/score.js';
import { nameAt } from '../lib/book.js';
import { whyGood, whyBad } from '../lib/explain.js';
import { botPlay } from '../lib/bot.js';
import { VsBot, LevelPick, levelOf } from './play.jsx';
import { Board } from './board.jsx';
import { Tabs, Legend, Steps, EvalBar, useBar, Five, BarSwitch, Verdict, MoveRow, Score, San, Icon, Dock, useKeys, useAsync, nav } from './bits.jsx';

const LINES = {
  w: [['Italienne', 'e4 e5 Nf3 Nc6 Bc4'], ['Italienne, 3...Cf6', 'e4 e5 Nf3 Nc6 Bc4 Nf6'], ['Italienne, 3...Fc5', 'e4 e5 Nf3 Nc6 Bc4 Bc5'], ['Après 1.e4 e5 2.Cf3', 'e4 e5 Nf3'], ['Après 1.e4', 'e4'], ['Système de Londres', 'd4 d5 Bf4']],
  b: [['Contre 1.e4', 'e4'], ['Contre 1.d4', 'd4'], ["Contre l'Italienne", 'e4 e5 Nf3 Nc6 Bc4']],
};

// Un coup au hasard, comme un joueur qui n'a pas appris l'ouverture : ni théorique, ni le meilleur, ni un suicide.
export async function oddMove(fen) {
  const { lines } = await instant.run({ fen, depth: 9, multipv: 60 });
  if (!lines.length) return null;
  const top = win(lines[0].s), all = lines.map((l) => ({ uci: l.uci, loss: top - win(l.s) }));
  const odd = all.slice(1).filter((x) => x.loss <= 30 && !nameAt(keyOf(play(fen, x.uci).fen)));
  const pool = odd.length ? odd : all;
  return pool[Math.floor(Math.random() * pool.length)].uci;
}

export function Lab({ p }) {
  useStore();
  const [color, setColor] = useState(p.color || 'w');
  const [sans, setSans] = useState(p.path || LINES[p.color || 'w'][0][1].split(' '));
  const [i, setI] = useState((p.path || LINES[p.color || 'w'][0][1].split(' ')).length);
  const [flip, setFlip] = useState((p.color || 'w') === 'b');
  const [who, setWho] = useState(p.who || 'moi');
  const [said, setSaid] = useState(null); // verdict sur le dernier coup joué
  const [open, setOpen] = useState(false); // réponse révélée ?
  const [busy, setBusy] = useState(false);
  const live = useRef(0);
  const steps = walk(sans.slice(0, i));
  const st = steps[steps.length - 1];
  const fen = st?.after.fen || START, key = keyOf(fen);
  const mine = turnOf(fen) === color;
  const over = new Chess(fen).isGameOver();
  const bar = useBar(fen), ev = over ? null : bar?.full; // la barre reste allumée partout, même en revenant en arrière
  const best = ev?.lines?.[0];
  const node = tree(color).get(key);
  const seen = node ? [...node.moves.values()].sort((a, b) => b.n - a.n) : [];
  // À l'adversaire de jouer : on note aussi les coups déjà rencontrés, pour voir lesquels sont mauvais.
  const evs = useAsync(() => (over || mine || !seen.length || !ev?.lines ? null : evaluate(fen, { need: seen.slice(0, 8).map((m) => m.uci) })), [fen, mine, ev]);
  const gradeOf = (u) => (evs?.lines?.[0] ? noteOf(fen, u, evs) : null);
  const opening = steps.reduce((n, s) => nameAt(s.after.key) || n, null);
  const saved = repMine(color, key);

  const go = (n) => { live.current++; setI(Math.max(0, Math.min(sans.length, n))); setSaid(null); setOpen(false); setBusy(false); };
  const load = (path, c = color) => { live.current++; setSans(path); setI(path.length); setSaid(null); setOpen(false); setBusy(false); if (c !== color) { setColor(c); setFlip(c === 'b'); } };
  useKeys({ ArrowLeft: () => go(i - 1), ArrowRight: () => go(i + 1) });

  async function push(base, uci, byMe) {
    const t = ++live.current;
    const from = walk(base), f = from[from.length - 1]?.after.fen || START;
    const r = play(f, uci);
    if (!r) return;
    const path = [...base, r.san];
    setSans(path); setI(path.length); setOpen(false); setSaid({ wait: true, byMe, san: r.san });
    if (byMe) logDone('labo');
    const e = await evaluate(f, { need: [uci] });
    if (t !== live.current) return;
    const l = lineOf(e, uci), b = e.lines[0], loss = lossOf(e, uci) ?? 0;
    const isBest = b?.uci === uci;
    const reply = l?.pv.length > 1 ? { s: { ...(l.s.mate !== undefined ? { mate: -l.s.mate } : { cp: -l.s.cp }) }, pv: l.pv.slice(1) } : null;
    const why = loss >= 5 ? whyBad(f, uci, reply, b) : whyGood(f, uci, l?.s, l?.pv);
    // Pour un coup adverse, on signale la faute sans donner la solution.
    if (!byMe) why.text = loss >= 10 ? "Ce coup est une faute : il y a quelque chose à gagner. Cherche quoi." : loss >= 5 ? 'Coup douteux, pas forcément punissable tout de suite. Cherche le coup le plus utile.' : 'Rien à punir tout de suite : continue ton plan.';
    setSaid({ byMe, san: r.san, uci, s: l?.s, g: noteOf(f, uci, e) || 'bon', text: why.text, best: isBest ? null : b, fen: f, base, reply, after: r.fen });
    if (byMe && loss < 10) foe(path, r.fen, t);
  }
  async function foe(path, f, t = ++live.current, mode = who) {
    if (mode === 'moi' || new Chess(f).isGameOver()) return;
    setBusy(true);
    let u;
    try {
      if (mode === 'parties') { const n = tree(color).get(keyOf(f)); if (n) { let r = Math.random() * n.n; u = [...n.moves.values()].find((m) => (r -= m.n) <= 0)?.uci; } }
      if (mode === 'bizarre') u = await oddMove(f);
      if (mode === 'bot') u = await botPlay(f, levelOf());
      if (!u) u = (await evaluate(f)).lines[0]?.uci;
      await new Promise((ok) => setTimeout(ok, mode === 'moi' ? 0 : 900));
    } finally { if (t === live.current) setBusy(false); }
    if (u && t === live.current) push(path, u, false);
  }
  // Positions que tu atteins le plus souvent, juste avant un coup adverse.
  const usual = [...tree(color).values()].filter((n) => n.ply >= 3 && n.ply <= 8 && n.n >= 3 && turnOf(n.fen) !== color).sort((a, b) => b.n - a.n).slice(0, 8);
  const cur = sans.slice(0, i);
  // Un exercice : une de tes positions, un seul coup inattendu en face, puis tu gardes la main.
  function surprise() {
    const l = [...usual.map((n) => n.path), ...LINES[color].map(([, x]) => x.split(' '))].filter((q) => turnOf(walk(q).pop().after.fen) !== color);
    const q = l[Math.floor(Math.random() * l.length)];
    load(q); setWho('moi'); foe(q, walk(q).pop().after.fen, undefined, 'bizarre');
  }
  const asked = useRef(false);
  useEffect(() => { if (p.odd && !asked.current) { asked.current = true; surprise(); } }, []);
  const arrows = [];
  if (open && best) arrows.push({ uci: best.uci, kind: 'good' });
  if (said?.byMe && said.best && said.after === fen) arrows.push({ uci: said.best.uci, kind: 'good' }); // le coup qu'il fallait jouer
  if (said?.byMe && ['erreur', 'gaffe'].includes(said.g) && said.reply?.pv[0]) arrows.push({ uci: said.reply.pv[0], kind: 'bad' });

  return <div class="page lab">
    <header><h1>Labo</h1><p>Joue pour les deux camps, même n'importe quoi en face. Stockfish vérifie ta réponse.</p></header>
    <div class="bar">
      <Tabs label="Ton camp" value={color} onChange={(c) => load(LINES[c][0][1].split(' '), c)} items={[['w', 'Je joue les blancs'], ['b', 'Je joue les noirs']]} />
      <label class="field in">Partir de <select value="" onChange={(e) => { if (e.target.value !== '') load(e.target.value.split(' ').filter(Boolean)); e.target.value = ''; }}>
        <option value="" disabled selected>choisir une position</option>
        {usual.length > 0 && <optgroup label="Tes positions fréquentes">{usual.map((n) => <option key={n.key} value={n.path.join(' ')}>{line(n.path)} ({n.n} fois)</option>)}</optgroup>}
        {LINES[color].map(([n, l]) => <option key={l} value={l}>{n}</option>)}<option value=" ">Position de départ</option>
      </select></label>
      <label class="field in">L'adversaire <select value={who} onChange={(e) => { setWho(e.target.value); if (!mine && !over) foe(cur, fen, undefined, e.target.value); }}>
        <option value="moi">moi, je choisis à chaque fois</option><option value="bot">un bot, il joue tout seul</option><option value="parties">mes vrais adversaires</option><option value="stockfish">le meilleur coup à chaque fois</option>
      </select></label>
      {who === 'bot' && <LevelPick />}
    </div>
    <div class="split">
      <div class="left">
        <div class="bw"><EvalBar s={bar?.s} fen={fen} flip={flip} /><Board fen={fen} flip={flip} onMove={(u) => !busy && push(cur, u, mine)} arrows={arrows} mark={said?.g && said.after === fen ? { sq: said.uci.slice(2, 4), g: said.g } : null} last={st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} /></div>
        <Steps i={i} max={sans.length} go={go} flip={() => setFlip(!flip)} extra={<><BarSwitch /><button class="ghost" onClick={() => nav('ouvertures', { color, path: cur })}>Voir dans mes parties</button></>} />
        <Five s={bar?.s} fen={fen} flip={flip} />
        <p class="moves">{opening && <strong>{opening.name}. </strong>}{line(cur) || 'Position de départ'}</p>
      </div>
      <div class="right" aria-live="polite">
        {said && <section class="panel verdict">
          {said.wait ? <h2><San>{said.san}</San> <span class="mut">Stockfish réfléchit…</span></h2> : <Verdict g={said.g} san={said.san} s={said.s} fen={said.fen} />}
          {said.text && <p>{said.text}</p>}
          {said.byMe && said.best && !['bon', 'livre', 'meilleur'].includes(said.g) && <p>Il fallait jouer <San>{pvToSan(said.fen, said.best.pv, 1)[0]}</San>. {whyGood(said.fen, said.best.uci, said.best.s, said.best.pv).text}</p>}
          {said.byMe && !said.wait && <div class="acts">
            {['imprecision', 'erreur', 'gaffe'].includes(said.g) ? <Dock><button class="primary" onClick={() => load(said.base)}>Reprendre mon coup</button></Dock> : p.odd && <Dock><button class="primary" onClick={surprise}>Exercice suivant</button></Dock>}
            {!['erreur', 'gaffe'].includes(said.g) && (S.rep[color][keyOf(said.fen)]?.moves.some((m) => m.uci === said.uci) ? <span class="ok"><Icon n="check" /> Dans ton répertoire</span> : <button onClick={() => addLine(color, [...said.base, said.san], { replaceLast: true })}>Garder cette réponse dans mon répertoire</button>)}
          </div>}
        </section>}
        {over ? <section class="panel"><h2>Partie terminée</h2><p>{new Chess(fen).isCheckmate() ? 'Échec et mat.' : 'Partie nulle.'}</p><button onClick={() => go(i - 1)}>Revenir au coup précédent</button></section>
          : mine ? <section class="panel">
            <h2>À toi : quelle est la bonne réponse ?</h2>
            {!open ? <><p class="mut">Joue ton coup sur l'échiquier.</p>
              {saved.length > 0 && <p>Ton répertoire a déjà une réponse ici.</p>}
              <button disabled={!best} onClick={() => setOpen(true)}>{best ? 'Montrer la réponse' : 'Stockfish calcule…'}</button></>
              : <><p><San>{pvToSan(fen, best.pv, 1)[0]}</San> <Score s={best.s} fen={fen} /></p><p>{whyGood(fen, best.uci, best.s, best.pv).text}</p>
                {saved[0] && saved[0].uci !== best.uci && <p>Ton répertoire joue {saved.map((m) => fmt(m.san)).join(' ou ')}.</p>}
                <h3>Les trois meilleurs coups</h3>
                <ul class="lines">{ev.lines.map((l, k) => <li key={l.uci}><MoveRow san={pvToSan(fen, l.pv, 1)[0]} s={l.s} fen={fen} g={noteOf(fen, l.uci, ev)} extra={line(pvToSan(fen, l.pv, 6), fen)} onClick={() => push(cur, l.uci, true)} /></li>)}</ul></>}
          </section>
            : <section class="panel">
              <h2>{busy ? "L'adversaire joue…" : "Que joue l'adversaire ?"}</h2>
              <div class="acts"><button class={p.odd ? "" : "primary"} disabled={busy} onClick={() => foe(cur, fen, undefined, "bizarre")}>Coup bizarre au hasard</button><button disabled={busy} onClick={() => foe(cur, fen, undefined, 'bot')}>Coup d'un bot</button><button disabled={busy || !best} onClick={() => push(cur, best.uci, false)}>Meilleur coup</button></div>
              {seen.length > 0 && <><h3>Joués contre toi</h3><ul class="lines">{seen.slice(0, 8).map((m) => <li key={m.uci}><MoveRow san={m.san} s={lineOf(evs, m.uci)?.s} fen={fen} g={gradeOf(m.uci)} extra={`${m.n} fois`} onClick={() => push(cur, m.uci, false)} /></li>)}</ul></>}
              {ev?.lines && <><h3>Meilleurs coups selon Stockfish</h3><ul class="lines">{ev.lines.map((l, k) => <li key={l.uci}><MoveRow san={pvToSan(fen, l.pv, 1)[0]} s={l.s} fen={fen} g={noteOf(fen, l.uci, ev)} onClick={() => push(cur, l.uci, false)} /></li>)}</ul></>}
            </section>}
        {!over && <VsBot fen={fen} path={cur} color={color} />}
        <Legend />
      </div>
    </div>
  </div>;
}
