// Jouer contre Stockfish, bridé pour faire autant d'erreurs que tes vrais adversaires.
import { useEffect, useRef, useState } from 'preact/hooks';
import { bump, keepPlay, useStore, S, tree, saveOwnGame, evaluate, setSettings, lineOf, lossOf, noteOf, repMine, logDone } from '../lib/store.js';
import { START, play, turnOf, line, replay, pvToSan, keyOf, fmt, Chess } from '../lib/chess.js';
import { botPlay, LEVELS } from '../lib/bot.js';
import { withTurn, whyGood } from '../lib/explain.js';
import { think, judge, report } from '../lib/coach.js';
import { explainMine, explainTheirs } from '../lib/lecon.js';
import { rival } from '../lib/engine.js';
import { grade } from '../lib/score.js';
import { sound, confetti } from '../lib/fx.js';
import { Board } from './board.jsx';
import { NextStep } from './next.jsx';
import { Tabs, Dock, nav, San, Verdict, Badge } from './bits.jsx';

// « Solide (1400) » : le chiffre suit l'échelle des bots de chess.com, estimée.
const lvName = (id) => { const l = LEVELS.find((x) => x.id === id) || LEVELS.find((x) => x.id === '1000'); return l.id === 'max' ? l.name : `${l.name} (${l.id})`; };
export const levelOf = () => (LEVELS.some((l) => l.id === S.settings.bot) ? S.settings.bot : '1000');
export const LevelPick = ({ onPick }) => <label class="field in">Niveau <select value={levelOf()} onChange={(e) => { setSettings({ bot: e.target.value }); onPick?.(e.target.value); }}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{lvName(l.id)}</option>)}</select></label>;
// Continuer pour de vrai, contre un bot, à partir de la position affichée.
export function VsBot({ fen, path, color }) {
  const c = new Chess(fen);
  if (c.isGameOver()) return null;
  return <section class="panel vsb"><h2>Continuer contre un bot</h2><p class="mut">La partie reprend d'ici, tu as les {color === 'w' ? 'blancs' : 'noirs'}.</p><div class="acts"><LevelPick /><label class="chk"><input type="checkbox" checked={!!S.settings.coach} onChange={(e) => setSettings({ coach: e.target.checked })} /> Avec le coach</label><button class="primary" onClick={() => playFrom(path, color)}>Jouer d'ici</button></div></section>;
}
// Une partie coachée ne compte pas pour proposer un autre niveau.
const coached = () => ({ coach: !!S.settings.coach, helped: !!S.settings.coach, log: [], hold: null, note: null });
function playFrom(path, color) {
  if (G && !G.end && G.sans.length > G.base.length) parked = G; // une partie déjà commencée n'est pas perdue
  G = { color, lvl: levelOf(), base: [...path], sans: [...path], end: null, busy: false, from: true, ...coached() };
  nav('jouer');
}
const LINES = [['Position de départ', ''], ['Italienne', 'e4 e5 Nf3 Nc6 Bc4'], ['Système de Londres', 'd4 d5 Bf4'], ['Contre 1.e4 e5 2.Cf3', 'e4 e5 Nf3'], ['Contre Londres', 'd4 d5 Bf4']];
// Trois victoires (ou défaites) de suite au même niveau : on propose le niveau d'à côté.
function shift(lvl) {
  const L = S.games.filter((g) => g.src === 'tempo' && g.lvl === lvl && !g.from && !g.coach).slice(0, 3), i = LEVELS.findIndex((l) => l.id === lvl);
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
  useEffect(() => { if (!G && S.play && !S.play.end) G = { ...S.play }; if (G && !G.end && !G.hold) bot(); redraw(); }, []); // après un rechargement, la partie en cours est reprise

  const start = (path = from) => { G = { color, lvl: levelOf(), base: path.split(' ').filter(Boolean), sans: path.split(' ').filter(Boolean), end: null, busy: false, ...coached() }; setThreat(null); redraw(); bot(); };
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
    if (g.sans.length > 3) { g.id = `tempo:${Date.now()}`; saveOwnGame({ id: g.id, src: 'tempo', lvl: g.lvl, from: !!g.from, coach: !!g.helped, date: Date.now(), color: g.color, me: S.settings.chesscom || 'Toi', opp: `Stockfish ${lvName(g.lvl).replace(/[()]/g, '').toLowerCase()}`, res, cls: 'tempo', sans: g.sans }); if (g.helped && g.sans.length >= 20) logDone('coachee'); }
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
  const move = (u) => { const r = play(fenOf(G), u); if (!r || G.busy || G.end) return; setThreat(null); const g = G, before = fenOf(g); g.sans = [...g.sans, r.san]; g.note = null; if (g.coach && !new Chess(r.fen).isGameOver()) check(g, before, u); else { redraw(); bot(); } };
  // Partie coachée : ton coup est relu avant que l'adversaire réponde. Grosse faute : le coach t'arrête et te laisse choisir.
  async function check(g, fen, u) {
    const v = view?.fen === fen ? view : null, turn = g.turn = {}, n = g.sans.length; g.busy = true; redraw();
    const E = await evaluate(fen, { need: [u] }).catch(() => null), l = E && lineOf(E, u);
    if (g !== G || g.end || g.turn !== turn) return;
    g.busy = false; if (!l) return bot();
    const j = judge({ fen, uci: u, E, line: l, view: v }), rep = v?.theme === 'repertoire', ok = rep ? repMine(g.color, keyOf(fen)).some((m) => m.uci === u) : j.loss < (/danger|echec/.test(v?.theme) ? 10 : 5);
    if (v && v.theme !== 'force' && !g.log.some((x) => x.ply === n)) g.log = [...g.log, { ply: n, theme: v.theme, ok, hints: v.used || 0 }]; // seul le premier essai compte
    g.note = { san: j.san, g: noteOf(fen, u, E), text: rep && !ok ? 'Ce n\'est pas le coup de ton répertoire, mais il est jouable.' : j.loss >= 5 ? 'Il y avait un peu mieux.' : ok && { danger: 'Tu as répondu à sa menace.', chance: 'Tu as saisi l\'occasion.', repertoire: 'C\'est bien ton répertoire.' }[v?.theme] };
    if (j.stop) { g.hold = j; return redraw(); }
    bot();
  }
  const keep = () => { G.hold = null; G.note = { ...G.note, text: 'Tu as choisi de le garder.' }; bot(); };
  const back = () => { G.sans = G.sans.slice(0, -1); G.hold = G.note = null; redraw(); };
  const undo = () => { const n = G.sans.length - (turnOf(fenOf(G)) === G.color ? 2 : 1); if (n >= G.base.length) { G.sans = G.sans.slice(0, n); G.end = null; G.hold = G.note = null; setThreat(null); redraw(); } };
  // Le coach réfléchit dès que c'est à toi. Le moteur du bot, qui attend, calcule ce que l'adversaire menace.
  const [view, setView] = useState(null), now = G && fenOf(G), asked = useRef();
  const active = !!(G && G.coach && !G.end && !G.busy && !G.hold && turnOf(now) === G.color && !new Chess(now).isGameOver());
  asked.current = active ? now : null;
  useEffect(() => {
    if (!active) return;
    const g = G, fen = now, prev = replay(g.sans).pop(), rep = repMine(g.color, keyOf(fen)).map((m) => m.uci), on = () => asked.current === fen;
    setView({ fen, wait: true });
    (async () => {
      const E = evaluate(fen, { need: rep }), F = new Chess(fen).inCheck() ? null : evaluate(withTurn(fen, g.color === 'w' ? 'b' : 'w'), { pool: rival }).catch(() => null);
      const v = think({ fen, color: g.color, prev, E: await E, F: await F, rep: rep[0], ply: g.sans.length });
      if (!on()) return;
      setView({ ...v, used: 0 });
      if (!prev) return;
      const h = await explainTheirs(prev.before, prev.uci, replay(g.sans).at(-2));
      if (on()) setView((x) => (x?.fen === fen ? { ...x, his: h } : x));
    })().catch(() => on() && setView({ fen, title: 'Le coach n\'a pas pu calculer', text: 'Joue ton coup, il reprendra au suivant.', hints: [], strategy: [] }));
  }, [now, active]);
  async function reveal() {
    const fen = view.fen; setView((x) => ({ ...x, used: x.used + 1, full: { wait: true } }));
    const r = await explainMine(fen, view.best, replay(G.sans).pop()).catch(() => null);
    setView((x) => (x?.fen === fen ? { ...x, full: { san: play(fen, x.best).san, text: r?.text, plan: r?.plan } } : x));
  }
  const V = active && view?.fen === now ? view : null;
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
          <Tabs label="Type de partie" value={S.settings.coach ? 'oui' : 'non'} onChange={(v) => setSettings({ coach: v === 'oui' })} items={[['non', 'Partie normale'], ['oui', 'Avec un coach']]} />
          {S.settings.coach && <p class="mut">Après chaque coup adverse, le coach te dit à quoi penser, sans donner le coup. Il t'arrête avant une grosse faute.</p>}
          <LevelPick onPick={setLvl} /><p class="mut">Le chiffre est un Elo estimé, à l'échelle des bots de chess.com. D'après toi, leur 1000 joue à peu près comme tes adversaires, classés autour de 600.</p>
          <label class="field">Partir de<select value={from} onChange={(e) => setFrom(e.target.value)}>
            {LINES.filter(([t]) => (color === 'w' ? !/^Contre/.test(t) : !/^(Ital|Syst)/.test(t))).map(([t, l]) => <option key={t} value={l}>{t}</option>)}
            {mine.length > 0 && <optgroup label="Tes positions fréquentes">{mine.map((n) => <option key={n.key} value={n.path.join(' ')}>{line(n.path)}</option>)}</optgroup>}</select></label>
          <Dock><button class="primary" onClick={() => start()}>Commencer la partie</button></Dock></section></div></div></div>;
  }
  const g = G, steps = replay(g.sans), st = steps[steps.length - 1], fen = st?.after || START, my = turnOf(fen) === g.color;
  const T = { w: 'Gagné', l: 'Perdu', d: 'Partie nulle' };
  return <div class={"page partie" + (g.coach && !g.end ? " coachee" : "")}><div class="row"><h1 class={g.end ? 'out ' + g.end.res : ''}>{g.end ? T[g.end.res] : g.hold ? 'Attends…' : g.busy ? (my ? 'Un instant…' : 'Il réfléchit…') : 'À toi de jouer'}</h1>{!g.end && <button class="ghost" onClick={() => (g.sans.length > g.base.length ? end(g, 'l', 'abandon') : (G = parked, parked = null, redraw(), bot()))}>{g.sans.length > g.base.length ? 'Abandonner' : 'Annuler'}</button>}</div>
    <div class="split"><div class="left"><div class="bw nobar"><Board fen={fen} flip={g.color === 'b'} onMove={move} movable={my && !g.end && !g.busy && !g.hold} last={st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} arrows={[g.hold?.reply && { uci: g.hold.reply, kind: 'bad' }, V && !V.full && V.hints?.slice(0, V.used).filter((h) => h.uci).map((h) => ({ uci: h.uci, kind: 'bad' }))[0], V?.full?.san && { uci: V.best, kind: 'good' }, threat?.uci && { uci: threat.uci, kind: 'bad' }, threat?.show && { uci: threat.pun.uci, kind: 'good' }].filter(Boolean)} mark={threat?.g ? { sq: threat.uci0.slice(2, 4), g: threat.g } : g.hold ? { sq: g.hold.uci.slice(2, 4), g: g.note.g } : null} /></div></div>
      <div class="right" aria-live="polite"><section class={'panel' + (g.coach && !g.end ? ' coachp' : '')}>
        {g.coach && !g.end ? <CoachPanel g={g} v={V} my={my} hint={() => setView((x) => ({ ...x, used: x.used + 1 }))} reveal={reveal} keep={keep} back={back} />
          : g.end ? <><h2>{{ mat: 'Échec et mat', nulle: 'Personne ne gagne', abandon: 'Tu as abandonné' }[g.end.why]}</h2><p>{g.id ? 'Tes grosses fautes deviendront des exercices.' : 'Partie trop courte pour être relue.'}</p>
          <div class="acts">{g.id && <button class="primary" onClick={() => nav('partie', { id: g.id })}>Relire la partie</button>}{g.from && <button onClick={() => { G = { ...g, sans: [...g.base], end: null, busy: false, id: null }; setThreat(null); redraw(); bot(); }}>Recommencer depuis la même position</button>}<button onClick={() => { G = parked; parked = null; redraw(); if (G) bot(); }}>{parked ? 'Reprendre ta partie d\'avant' : 'Nouvelle partie'}</button></div>
          {g.helped && g.log?.length > 0 && <Report log={g.log} />}{g.helped && g.sans.length >= 20 && <div class="acts"><NextStep /></div>}
          {(() => { const m = !g.from && !g.helped && shift(g.lvl); return m && <p>{m.up ? 'Trois victoires de suite à ce niveau.' : 'Trois défaites de suite à ce niveau.'} <button class="link" onClick={() => { setLvl(m.to.id); setSettings({ bot: m.to.id }); G = null; redraw(); }}>Passer à « {lvName(m.to.id)} »</button></p>; })()}</>
          : <><h2>{lvName(g.lvl)}</h2>
            {threat?.wait && <p class="mut">Stockfish regarde…</p>}
            {threat?.g && <div class="ana"><Verdict g={threat.g} san={threat.san} s={threat.s} fen={threat.fen} />
              {threat.idea && <p><strong>Son idée.</strong> {threat.idea}</p>}
              {threat.plan && <p><strong>La suite prévue.</strong> {threat.plan}</p>}
              <p><strong>Ce qu'il menace.</strong> {threat.hit ? <><San>{threat.hit}</San>, c'est la flèche rouge.</> : threat.menace}</p>
              {threat.pun && (threat.show ? <p><strong>Pour en profiter.</strong> <San>{threat.pun.san}</San>. {threat.pun.text} Il aurait dû jouer <San>{threat.better}</San>.</p> : <p>Il y a peut-être quelque chose à en tirer. Cherche d'abord, puis <button class="link" onClick={() => setThreat({ ...threat, show: true })}>montre-moi la réponse</button>.</p>)}</div>}
            <div class="acts"><button disabled={!my || g.busy || threat?.wait || threat?.g || g.sans.length <= g.base.length} onClick={ask}>Analyser son coup</button><button disabled={g.busy || g.sans.length < g.base.length + 2} onClick={undo}>Reprendre mon coup</button></div></>}
        {!g.end && <p class="lvl"><span class="mut">{lvName(g.lvl)}</span>{g.coach && !g.hold && <button class="link" disabled={g.busy || g.sans.length < g.base.length + 2} onClick={undo}>Reprendre mon coup</button>}<button class="link" onClick={() => { g.coach = !g.coach; if (g.coach) { g.helped = true; g.log ||= []; } else if (g.hold) { g.hold = null; bot(); } setThreat(null); redraw(); }}>{g.coach ? 'Continuer sans coach' : 'Appeler le coach'}</button></p>}
        <p class="moves">{line(g.sans)}</p></section></div></div></div>;
}

// Ce que dit le coach, sous l'échiquier : la question à se poser d'abord, le reste à la demande.
function CoachPanel({ g, v, my, hint, reveal, keep, back }) {
  if (g.hold) return <><h2 class="cq"><Badge g={g.note.g} /><span>{fmt(g.hold.san)} pose un problème</span></h2><p>{g.hold.text}{g.hold.ask && ` ${g.hold.ask}`}</p>
    <div class="acts"><Dock><button class="primary" onClick={back}>Reprendre mon coup</button><button onClick={keep}>Garder ce coup</button></Dock></div></>;
  const n = v?.used || 0, H = v?.hints || [], left = v && !v.full && n < H.length;
  return <>
    {g.note && <p class="cnote"><Badge g={g.note.g} /><span><San>{g.note.san}</San>{g.note.text ? `. ${g.note.text}` : ''}</span></p>}
    {!v || v.wait ? <p class="mut cwait">{my ? 'Le coach regarde la position…' : 'Le coach attend le coup adverse…'}</p> : <>
      <h2 class={'cq t-' + v.theme}>{v.title}</h2><p class={n || v.full ? 'dit' : ''}>{v.text}</p>
      {n > 0 && H.length > 0 && <ol class={'hints' + (v.full ? ' dit' : '')}>{H.slice(0, n).map((h, i) => <li key={i}>{h.text}</li>)}</ol>}
      {v.full && (v.full.wait ? <p class="mut">Un instant…</p> : <p class="full"><San>{v.full.san}</San>{v.full.text ? ` : ${v.full.text[0].toLowerCase()}${v.full.text.slice(1)}` : ''}{v.full.plan?.[0] && <> Ensuite, l'idée est de jouer <San>{v.full.plan[0].san}</San>.</>}</p>)}
      {v.plan && <details class="tour" open={!!S.settings.tour} onToggle={(e) => e.currentTarget.open !== !!S.settings.tour && setSettings({ tour: e.currentTarget.open })}><summary>Toute la position</summary><dl>
        {v.his && <><dt>Son coup</dt><dd><San>{v.his.san}</San>{v.his.loss >= 10 ? ' est une erreur : cherche ce qu\'il a laissé.' : ` : ${v.his.text[0].toLowerCase()}${v.his.text.slice(1)}`}</dd></>}
        <dt>Danger</dt><dd>{v.theme === 'echec' ? 'Ton roi est en échec.' : v.danger ? SAYS[v.danger.kind](v.danger) : 'Rien d\'urgent.'}</dd>
        <dt>Occasion</dt><dd>{v.chance ? 'Oui, il y a quelque chose à gagner ou à reprendre.' : 'Rien à gagner tout de suite.'}</dd>
        <dt>Plan</dt><dd>{v.plan.t}.</dd>
        {v.strategy.length > 0 && <><dt>Stratégie</dt><dd>{v.strategy.join(' ')}</dd></>}</dl></details>}</>}
    <div class="acts"><Dock><button class="primary" disabled={!left} onClick={hint}>{n && left ? 'Un autre indice' : 'Un indice'}</button><button disabled={!v?.best || !!v.full} onClick={reveal}>Montre le coup</button></Dock></div>
  </>;
}
const SAYS = { mat: () => 'Il menace mat.', prise: (d) => `${d.name} en ${d.sq} est en prise.`, double: () => 'Il prépare une double attaque.', suite: () => 'Il prépare une suite qui gagne du matériel.' };
// Le bilan d'une partie coachée.
function Report({ log }) {
  const r = report(log);
  return <div class="bilan"><h3>Le bilan du coach</h3><ul>{r.rows.map((x) => <li key={x.k}><span>{x.t}</span><b>{x.ok} sur {x.n}</b></li>)}</ul><p>{r.weak ? <><strong>À retenir.</strong> {r.weak.tip}</> : 'Tu as bien réagi à chaque fois.'}{r.hints > 0 && ` Tu as demandé ${r.hints} ${r.hints > 1 ? 'aides' : 'aide'}.`}</p></div>;
}
