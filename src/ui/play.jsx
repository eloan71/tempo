// Jouer contre Stockfish, bridé pour faire autant d'erreurs que tes vrais adversaires.
import { useEffect, useState } from 'preact/hooks';
import { bump, keepPlay, useStore, S, tree, saveOwnGame, evaluate, setSettings, lineOf, lossOf } from '../lib/store.js';
import { START, play, turnOf, line, replay, pvToSan, Chess } from '../lib/chess.js';
import { botPlay, LEVELS } from '../lib/bot.js';
import { withTurn, whyGood } from '../lib/explain.js';
import { grade } from '../lib/score.js';
import { sound, confetti } from '../lib/fx.js';
import { Board } from './board.jsx';
import { Tabs, Dock, nav, San, Verdict } from './bits.jsx';

// « Solide (1400) » : le chiffre suit l'échelle des bots de chess.com, estimée.
const lvName = (id) => { const l = LEVELS.find((x) => x.id === id) || LEVELS.find((x) => x.id === '1000'); return l.id === 'max' ? l.name : `${l.name} (${l.id})`; };
export const levelOf = () => (LEVELS.some((l) => l.id === S.settings.bot) ? S.settings.bot : '1000');
export const LevelPick = ({ onPick }) => <label class="field in">Niveau <select value={levelOf()} onChange={(e) => { setSettings({ bot: e.target.value }); onPick?.(e.target.value); }}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{lvName(l.id)}</option>)}</select></label>;
// Continuer pour de vrai, contre un bot, à partir de la position affichée.
export function VsBot({ fen, path, color }) {
  const c = new Chess(fen);
  if (c.isGameOver()) return null;
  return <section class="panel vsb"><h2>Continuer contre un bot</h2><p class="mut">La partie reprend d'ici, tu as les {color === 'w' ? 'blancs' : 'noirs'}.</p><div class="acts"><LevelPick /><button class="primary" onClick={() => playFrom(path, color)}>Jouer d'ici</button></div></section>;
}
function playFrom(path, color) {
  if (G && !G.end && G.sans.length > G.base.length) parked = G; // une partie déjà commencée n'est pas perdue
  G = { color, lvl: levelOf(), base: [...path], sans: [...path], end: null, busy: false, from: true };
  nav('jouer');
}
const LINES = [['Position de départ', ''], ['Italienne', 'e4 e5 Nf3 Nc6 Bc4'], ['Système de Londres', 'd4 d5 Bf4'], ['Contre 1.e4 e5 2.Cf3', 'e4 e5 Nf3'], ['Contre Londres', 'd4 d5 Bf4']];
// Trois victoires (ou défaites) de suite au même niveau : on propose le niveau d'à côté.
function shift(lvl) {
  const L = S.games.filter((g) => g.src === 'tempo' && g.lvl === lvl && !g.from).slice(0, 3), i = LEVELS.findIndex((l) => l.id === lvl);
  if (L.length < 3 || L.some((g) => g.res !== L[0].res)) return null;
  const to = LEVELS[i + (L[0].res === 'w' ? 1 : L[0].res === 'l' ? -1 : 99)];
  return to && { up: L[0].res === 'w', to };
}
// La partie en cours reste en mémoire si tu changes de page.
let G = null, parked = null;

export function Play() {
  useStore();
  const [color, setColor] = useState('w'), [lvl, setLvl] = useState(levelOf()), [from, setFrom] = useState('');
  const [threat, setThreat] = useState(null);
  const redraw = () => { keepPlay(G); bump(); };
  useEffect(() => { if (!G && S.play && !S.play.end) G = { ...S.play }; if (G && !G.end) bot(); redraw(); }, []); // après un rechargement, la partie en cours est reprise

  const start = (path = from) => { G = { color, lvl: levelOf(), base: path.split(' ').filter(Boolean), sans: path.split(' ').filter(Boolean), end: null, busy: false }; setThreat(null); redraw(); bot(); };
  const fenOf = (g) => replay(g.sans).pop()?.after || START;
  function finish(g) {
    const c = new Chess(); g.sans.forEach((s) => c.move(s));
    if (!c.isGameOver()) return false;
    end(g, c.isCheckmate() ? (c.turn() === g.color ? 'l' : 'w') : 'd', c.isCheckmate() ? 'mat' : 'nulle');
    return true;
  }
  function end(g, res, why) {
    g.end = { res, why };
    if (res === 'w') { sound('bravo'); confetti(); }
    if (g.sans.length > 3) { g.id = `tempo:${Date.now()}`; saveOwnGame({ id: g.id, src: 'tempo', lvl: g.lvl, from: !!g.from, date: Date.now(), color: g.color, me: S.settings.chesscom || 'Toi', opp: `Stockfish ${lvName(g.lvl).replace(/[()]/g, '').toLowerCase()}`, res, cls: 'tempo', sans: g.sans }); }
    redraw();
  }
  async function bot() {
    const g = G;
    if (!g || g.end || finish(g)) return;
    const fen = fenOf(g);
    if (turnOf(fen) === g.color) { g.busy = false; return; }
    const turn = g.turn = {}; // un seul calcul compte : le dernier demandé
    g.busy = true; redraw();
    const t0 = Date.now(), u = await botPlay(fen, g.lvl);
    await new Promise((ok) => setTimeout(ok, Math.max(0, 650 - (Date.now() - t0))));
    if (g !== G || g.end || g.turn !== turn) return;
    g.busy = false; g.sans = [...g.sans, play(fen, u).san];
    finish(g); redraw();
  }
  const move = (u) => { const r = play(fenOf(G), u); if (!r || G.busy || G.end) return; setThreat(null); G.sans = [...G.sans, r.san]; redraw(); bot(); };
  const undo = () => { const n = G.sans.length - (turnOf(fenOf(G)) === G.color ? 2 : 1); if (n >= G.base.length) { G.sans = G.sans.slice(0, n); G.end = null; setThreat(null); redraw(); } };
  // Explique le dernier coup de l'adversaire : sa qualité, son idée, ce qu'il menace.
  async function ask() {
    const fen = fenOf(G), sv = replay(G.sans).pop();
    setThreat({ wait: true });
    const e = await evaluate(sv.before, { need: [sv.uci] }), l = lineOf(e, sv.uci), loss = lossOf(e, sv.uci) ?? 0, top = e.lines[0];
    if (!G || fenOf(G) !== fen) return;
    const g = top?.uci === sv.uci ? 'meilleur' : grade(loss), mineBest = (await evaluate(fen)).lines[0];
    const out = { g, san: sv.san, uci0: sv.uci, s: l?.s, fen: sv.before };
    // Les explications sont écrites pour toi : ici, on parle de lui.
    if (loss < 5) { out.idea = whyGood(sv.before, sv.uci, l?.s, l?.pv).text.replace(/ Tu as déjà un net avantage.*$/, '').replace('ton roi', 'son roi').replace('ta tour', 'sa tour'); out.plan = l?.pv.length > 2 ? line(pvToSan(sv.before, l.pv, 5), sv.before) : null; }
    else if (mineBest) { out.pun = { uci: mineBest.uci, san: play(fen, mineBest.uci).san, text: whyGood(fen, mineBest.uci, mineBest.s, mineBest.pv).text }; out.better = pvToSan(sv.before, top.pv, 1)[0]; }
    if (new Chess(fen).inCheck()) return setThreat({ ...out, menace: 'Tu es en échec : commence par le parer.' });
    const f = withTurn(fen, G.color === 'w' ? 'b' : 'w'), r = await evaluate(f), a = r.lines[0], now = (await evaluate(fen)).lines[0];
    if (!G || fenOf(G) !== fen) return;
    const big = a && (a.s.mate > 0 || (now?.s.cp !== undefined && a.s.cp + now.s.cp >= 150));
    setThreat({ ...out, ...(big ? { uci: a.uci, hit: play(f, a.uci).san } : { menace: 'Pas de grosse menace pour le moment.' }) });
  }

  if (!G) {
    const mine = [...tree(color).values()].filter((n) => n.ply >= 3 && n.ply <= 8 && n.n >= 5).sort((a, b) => b.n - a.n).slice(0, 6);
    return <div class="page"><header><h1>Jouer</h1><p>Contre Stockfish, réglé à la force que tu veux. Sans pendule.</p></header>
      <div class="split"><div class="left"><div class="bw nobar"><Board fen={replay(from.split(' ').filter(Boolean)).pop()?.after || START} flip={color === 'b'} movable={false} quiet /></div></div>
        <div class="right"><section class="panel form"><h2>Nouvelle partie</h2>
          <Tabs label="Ton camp" value={color} onChange={(c) => { setColor(c); setFrom(''); }} items={[['w', 'Blancs'], ['b', 'Noirs']]} />
          <LevelPick onPick={setLvl} /><p class="mut">Le chiffre est un Elo estimé, à l'échelle des bots de chess.com. D'après toi, leur 1000 joue à peu près comme tes adversaires, classés autour de 600.</p>
          <label class="field">Partir de<select value={from} onChange={(e) => setFrom(e.target.value)}>
            {LINES.filter(([t]) => (color === 'w' ? !/^Contre/.test(t) : !/^(Ital|Syst)/.test(t))).map(([t, l]) => <option key={t} value={l}>{t}</option>)}
            {mine.length > 0 && <optgroup label="Tes positions fréquentes">{mine.map((n) => <option key={n.key} value={n.path.join(' ')}>{line(n.path)}</option>)}</optgroup>}</select></label>
          <Dock><button class="primary" onClick={() => start()}>Commencer la partie</button></Dock></section></div></div></div>;
  }
  const g = G, steps = replay(g.sans), st = steps[steps.length - 1], fen = st?.after || START, my = turnOf(fen) === g.color;
  const T = { w: 'Gagné', l: 'Perdu', d: 'Partie nulle' };
  return <div class="page"><div class="row"><h1 class={g.end ? 'out ' + g.end.res : ''}>{g.end ? T[g.end.res] : g.busy ? 'Il réfléchit…' : 'À toi de jouer'}</h1>{!g.end && <button class="ghost" onClick={() => (g.sans.length > g.base.length ? end(g, 'l', 'abandon') : (G = parked, parked = null, redraw(), bot()))}>{g.sans.length > g.base.length ? 'Abandonner' : 'Annuler'}</button>}</div>
    <div class="split"><div class="left"><div class="bw nobar"><Board fen={fen} flip={g.color === 'b'} onMove={move} movable={my && !g.end && !g.busy} last={st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} arrows={[threat?.uci && { uci: threat.uci, kind: 'bad' }, threat?.show && { uci: threat.pun.uci, kind: 'good' }].filter(Boolean)} mark={threat?.g ? { sq: threat.uci0.slice(2, 4), g: threat.g } : null} /></div></div>
      <div class="right" aria-live="polite"><section class="panel">
        {g.end ? <><h2>{{ mat: 'Échec et mat', nulle: 'Personne ne gagne', abandon: 'Tu as abandonné' }[g.end.why]}</h2><p>{g.id ? 'Tes grosses fautes deviendront des exercices.' : 'Partie trop courte pour être relue.'}</p>
          <div class="acts">{g.id && <button class="primary" onClick={() => nav('partie', { id: g.id })}>Relire la partie</button>}{g.from && <button onClick={() => { G = { ...g, sans: [...g.base], end: null, busy: false, id: null }; setThreat(null); redraw(); bot(); }}>Recommencer depuis la même position</button>}<button onClick={() => { G = parked; parked = null; redraw(); if (G) bot(); }}>{parked ? 'Reprendre ta partie d\'avant' : 'Nouvelle partie'}</button></div>
          {(() => { const m = !g.from && shift(g.lvl); return m && <p>{m.up ? 'Trois victoires de suite à ce niveau.' : 'Trois défaites de suite à ce niveau.'} <button class="link" onClick={() => { setLvl(m.to.id); setSettings({ bot: m.to.id }); G = null; redraw(); }}>Passer à « {lvName(m.to.id)} »</button></p>; })()}</>
          : <><h2>{lvName(g.lvl)}</h2>
            {threat?.wait && <p class="mut">Stockfish regarde…</p>}
            {threat?.g && <div class="ana"><Verdict g={threat.g} san={threat.san} s={threat.s} fen={threat.fen} />
              {threat.idea && <p><strong>Son idée.</strong> {threat.idea}</p>}
              {threat.plan && <p><strong>La suite prévue.</strong> {threat.plan}</p>}
              <p><strong>Ce qu'il menace.</strong> {threat.hit ? <><San>{threat.hit}</San>, c'est la flèche rouge.</> : threat.menace}</p>
              {threat.pun && (threat.show ? <p><strong>Pour en profiter.</strong> <San>{threat.pun.san}</San>. {threat.pun.text} Il aurait dû jouer <San>{threat.better}</San>.</p> : <p>Il y a peut-être quelque chose à en tirer. Cherche d'abord, puis <button class="link" onClick={() => setThreat({ ...threat, show: true })}>montre-moi la réponse</button>.</p>)}</div>}
            <div class="acts"><button disabled={!my || g.busy || threat?.wait || threat?.g || g.sans.length <= g.base.length} onClick={ask}>Analyser son coup</button><button disabled={g.busy || g.sans.length < g.base.length + 2} onClick={undo}>Reprendre mon coup</button></div></>}
        <p class="moves">{line(g.sans)}</p></section></div></div></div>;
}
