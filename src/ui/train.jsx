// Entraînement : tes propres erreurs reviennent jusqu'à ce que tu les maîtrises.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore, S, dueCards, cardsOf, answer, dropCard, evaluate, lineOf, lossOf, repMine, isThreat, GROUPS, groupOf, strayOf, firstMoves, repSize, dueIn, shuffle, redraw, markShown } from '../lib/store.js';
import { keyOf, play, line, walk, replay, fmt, pvToSan, START } from '../lib/chess.js';
import { whyGood, whyBad, TAGS, withTurn } from '../lib/explain.js';
import { grade } from '../lib/score.js';
import { Board, Mini } from './board.jsx';
import { sound, confetti } from '../lib/fx.js';
import { NextStep } from './next.jsx';
import { San, Badge, Steps, Dock, useReplay, useKeys, nav, plural, Icon } from './bits.jsx';

const onlyMate = (s) => (s?.mate > 0 ? s : undefined); // vu de l'adversaire, on ne commente pas l'avantage
const match = (f) => (c) => (!f.group || groupOf(c) === f.group) && (!f.tag || c.tag === f.tag) && (!f.color || c.color === f.color) && (!f.id || c.id === f.id);

export function Train({ p }) {
  useStore();
  const [run, setRun] = useState(() => (p.go ? pick(p) : null));
  function pick(f) { const l = f.id ? cardsOf(match(f)) : shuffle(dueCards(match(f), f.group === 'ailleurs')); return l.length ? { list: l.slice(0, f.n || 12), i: 0, good: 0 } : null; }
  if (run) return <Session run={run} setRun={setRun} first={p.first} step={p.step} more={() => pick({ group: p.id ? 'partie' : p.group, color: p.color }) || pick({})} />;
  const due = shuffle(dueCards());
  const next = cardsOf((c) => c.due > Date.now() && groupOf(c) !== 'ailleurs').sort((a, b) => a.due - b.due)[0];
  const lead = due[0] || next;
  // Rangées à part : elles ne comptent pas dans les exercices du jour, mais restent accessibles.
  const aside = cardsOf((c) => groupOf(c) === 'ailleurs'), asideDue = dueIn('ailleurs').length;
  const blank = ['b', 'w'].find((c) => !repSize(c) && cardsOf((x) => x.color === c && groupOf(x) === 'ouverture').length && firstMoves(c).length);
  const Apart = () => <>{aside.length > 0 && <p class="apart"><span><b>{plural(aside.length, 'erreur')}</b> à part : tu étais dans une ouverture hors de ton répertoire.</span>{asideDue > 0 && <button class="link" onClick={() => setRun(pick({ group: 'ailleurs' }))}>Les travailler quand même</button>}</p>}
    {blank && <p class="apart"><span>Je ne sais pas encore ce que tu joues avec les {blank === 'w' ? 'blancs' : 'noirs'}.</span><button class="link" onClick={() => nav('ouvertures', { color: blank })}>Le dire pour trier tes erreurs</button></p>}</>;
  return <div class="page train">
    <header><h1>Entraînement</h1><p>Que des positions à toi. Réussie du premier coup, elle est corrigée et revient de plus en plus tard. Après 4 réussites, elle est bien ancrée. Ratée, elle revient le lendemain.</p></header>
    {cardsOf().length === 0 ? <section class="panel"><h2>Pas encore d'exercices</h2><p>Importe tes parties : Stockfish repère tes erreurs et les transforme en exercices ici.</p><button class="primary" onClick={() => nav('coach')}>Importer mes parties</button></section> : <>
      {/* Téléphone : tout tient sur un écran, une ligne à toucher par type d'exercice */}
      <div class="tr-m"><section class="panel go">{lead && <Mini fen={lead.fen} flip={lead.color === 'b'} />}<div><h2>{due.length ? <><b>{due.length}</b> à travailler</> : 'Tout est à jour'}</h2><p class="mut">{due.length ? `Par séries de ${Math.min(12, due.length)}` : next && `Prochaine le ${new Date(next.due).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}`}</p></div>{due.length > 0 && <button class="primary" onClick={() => setRun(pick({}))}>Commencer</button>}</section>
        <ul class="kinds">{Object.entries(GROUPS).map(([k, g]) => { const a = cardsOf((c) => groupOf(c) === k), d = dueIn(k).length, ok = a.filter((c) => c.box > 0).length, top = a.filter((c) => c.box >= 4).length, pc = (x) => (a.length ? (x / a.length) * 100 : 0) + '%'; return <li key={k}><button disabled={!d} onClick={() => setRun(pick({ group: k }))}><span><strong>{g.n}</strong>{a.length > 0 && <span class="duo"><i style={{ width: pc(ok) }} /><i class="top" style={{ width: pc(top) }} /></span>}<span class="mut">{a.length ? `${ok} corrigée${ok > 1 ? 's' : ''} sur ${a.length}${top ? `, ${top} ancrée${top > 1 ? 's' : ''}` : ''}` : 'Rien pour l\'instant'}</span></span>{d ? <span class="todo"><b>{d}</b> à faire</span> : <span class="ok">{a.length ? <Icon n="check" /> : ''}</span>}{d > 0 && <Icon n="next" />}</button></li>; })}</ul>
        <Apart />
        <details class="leg"><summary>Comment ça marche ?</summary><p>Que des positions à toi. Réussie du premier coup, elle est corrigée et revient de plus en plus tard. Après 4 réussites, elle est ancrée. Ratée, elle revient le lendemain.</p></details></div>
      <div class="row big"><div><h2>{due.length ? plural(due.length, 'position') + ' à travailler' : 'Tout est à jour'}</h2><p class="mut">{due.length ? 'Une session dure 12 positions au maximum.' : next && `Prochaine révision : ${new Date(next.due).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}.`}</p></div>{due.length > 0 && <button class="primary" onClick={() => setRun(pick({}))}>Commencer</button>}</div>
      {due.length > 0 && <div class="strip">{due.slice(0, 5).map((c) => <button key={c.id} class="tile" onClick={() => setRun(pick({ id: c.id }))}><Mini fen={c.fen} flip={c.color === 'b'} uci={c.played} /><span>{c.kind === 'menace' ? 'Que veut faire l\'adversaire ?' : c.kind === 'mat' ? <>Mat en {c.mate} raté</> : c.played ? <>Tu as joué <San>{play(c.fen, c.played)?.san}</San></> : 'Ton répertoire'}</span></button>)}</div>}
      <table class="tb groups"><thead><tr><th>Exercice</th><th class="n">À faire</th><th class="n">Corrigées</th><th class="n">Bien ancrées</th><th /></tr></thead><tbody>
        {Object.entries(GROUPS).map(([k, g]) => { const a = cardsOf((c) => groupOf(c) === k), d = dueIn(k); return <tr key={k}><td><strong>{g.t}</strong><span class="mut sub">{g.s}</span></td><td class="n" data-l="À faire">{d.length}</td><td class="n" data-l="Corrigées">{a.length ? `${a.filter((c) => c.box > 0).length} sur ${a.length}` : 0}</td><td class="n" data-l="Bien ancrées">{a.length ? `${a.filter((c) => c.box >= 4).length} sur ${a.length}` : 0}</td><td class="n"><button disabled={!d.length} onClick={() => setRun(pick({ group: k }))}>Travailler</button></td></tr>; })}
      </tbody></table><div class="tr-d"><Apart /></div></>}
  </div>;
}

// Où en est cette position : 4 réussites du premier coup, de plus en plus espacées.
function Progress({ id }) {
  const c = S.cards.get(id); if (!c) return null;
  const n = Math.max(1, Math.ceil((c.due - Date.now()) / 864e5)), when = n === 1 ? 'demain' : `dans ${n} jours`;
  return <div class="pips"><span>{[1, 2, 3, 4].map((k) => <i key={k} class={c.box >= k ? 'on' : ''} />)}</span><span class="mut">{c.box >= 4 ? `Bien ancrée. Rappel ${when}.` : c.box ? `Réussie ${plural(c.box, 'fois', 'fois')} sur 4. Elle revient ${when}.` : `Pas réussie du premier coup : elle revient ${when}.`}</span></div>;
}

const Bar = ({ run }) => <div class="segs" role="img" aria-label={`Exercice ${Math.min(run.i + 1, run.list.length)} sur ${run.list.length}`}>{run.list.map((c, k) => <i key={c.id} class={k < run.i ? (run.marks?.[k] ? 'ok' : 'ko') : k === run.i ? 'now' : ''} />)}</div>;

function Session({ run, setRun, first, step, more }) {
  const card = run.list[run.i];
  const [r, setR] = useState(null); // résultat du dernier essai
  const [missed, setMissed] = useState(false);
  const [saw, setSaw] = useState(false); // « Vois la menace » : la menace a été trouvée, place à la parade
  const [seen, setAt] = useState(null), [flip, setFlip] = useState(false);
  // `at` : étape affichée, null = la dernière. Étapes : les coups d'avant, la position à travailler (max), puis le coup essayé s'il y en a un (end).
  const max = card?.path.length || 0, end = max + (r?.after ? 1 : 0), at = seen === null || seen >= end ? null : seen;
  const i = at ?? end, look = (n) => { rp.stop(); setAt(n >= end ? null : Math.max(0, n)); }, retry = () => { setR(null); setAt(null); };
  useKeys({ ArrowLeft: () => end && look(i - 1), ArrowRight: () => look(i + 1) });
  useEffect(() => { setAt(null); setFlip(false); if (card) markShown(card); }, [card?.id]);
  const out = card ? strayOf(card) : null; // le coup par lequel tu es sorti de ton répertoire, marqué d'un livre barré
  const rp = useReplay(card?.id, card?.path || [], !!first && run.i === 0, out?.ply), hold = at === null && !r && rp.frame, now = hold ? rp.k : i;
  const list = useRef(null); // sur téléphone, la liste défile : le coup affiché reste visible
  useEffect(() => { const e = list.current, b = e?.querySelector('.on'); if (b) e.scrollLeft = b.offsetLeft - e.offsetLeft - e.clientWidth / 2; }, [card?.id, at, now]);
  // « Voir la réponse » apparaît là où était « Position suivante » : un double appui ne doit pas la révéler (elle compterait comme ratée).
  const [ask, setAsk] = useState(false); // la réponse demandée est en calcul
  const born = useRef(0), tooFast = () => !r && Date.now() - born.current < 350;
  useEffect(() => { born.current = Date.now(); }, [card?.id, saw]);
  useEffect(() => redraw, []); // la prochaine session commencera ailleurs
  // Coup déjà joué sur l'échiquier de l'accueil.
  useEffect(() => { if (first && card) onMove(first); }, []);
  useEffect(() => { if (!card) { sound('bravo'); if (run.good) confetti(); } }, [!card]);
  if (!card) return <div class="page end"><header><h1>{run.good === run.list.length ? 'Sans faute !' : 'Session terminée'}</h1><p>{run.good} sur {run.list.length} réussies du premier coup.{run.top > 1 && ` Meilleure série : ${run.top}.`}</p></header><Bar run={run} /><div class="acts">{step && <NextStep />}{dueCards().length > 0 && <button class={step ? '' : 'primary'} onClick={() => setRun(more())}>Continuer avec d'autres positions</button>}<button onClick={() => setRun(null)}>Retour à l'entraînement</button><button onClick={() => nav('coach')}>Voir le coach</button></div></div>;
  const stray = groupOf(card) === 'ailleurs' || groupOf(card) === 'ouverture' ? out : null, gone = stray && { n: Math.floor(stray.ply / 2) + 1, want: stray.want.map(fmt).join(' ou '), san: fmt(stray.san) };
  const key = keyOf(card.fen), rep = repMine(card.color, key);
  const steps = replay(card.path), lastStep = steps[(at ?? max) - 1];
  const hunt = card.kind === 'menace' && !saw, turned = withTurn(card.fen, card.color === 'w' ? 'b' : 'w');
  const lastShown = hold ? rp.k - 1 : at !== null && at <= max ? at - 1 : -1; // coup d'avant affiché sur l'échiquier
  const past = at === null ? null : at === max ? (hunt ? turned : card.fen) : lastStep?.after || START;
  const fen = hold ? hold.fen : past || r?.after || (hunt ? turned : card.fen);
  const next = () => { const row = missed ? 0 : (run.row || 0) + 1; setR(null); setMissed(false); setSaw(false); setRun({ ...run, row, top: Math.max(run.top || 0, row), marks: [...(run.marks || []), !missed], i: run.i + 1, good: run.good + (missed ? 0 : 1) }); };

  const parried = (t, s) => t + (card.kind === 'menace' && s && !/pare la menace/.test(t) && !(s.mate < 0) && !(s.cp < -300) ? ` Et sa menace ${fmt(play(turned, card.threat)?.san)} ne fait plus mal.` : '');
  const mateText = (uci, l) => `${whyGood(card.fen, uci, l?.s, l?.pv).text}${l?.pv.length > 1 ? ` La suite : ${line(pvToSan(card.fen, l.pv, 6), card.fen)}.` : ''}`;
  async function onThreat(uci) {
    const t = play(turned, uci);
    setR({ san: t.san, uci, after: t.fen, wait: true });
    const { ok, l } = await isThreat(card, uci);
    sound(ok ? 'juste' : 'faux');
    if (!ok && !missed) { answer(card, false); setMissed(true); }
    setR({ san: t.san, uci, after: t.fen, hunt: true, st: ok ? 'ok' : 'non', text: ok ? whyGood(turned, uci, onlyMate(l?.s), l?.pv).text : 'Ce coup ne te ferait pas grand mal. Regarde ses échecs, puis ses prises, puis ce qui vise ton roi.' });
  }
  async function revealThreat() {
    if (tooFast()) return;
    setAt(null);
    if (!missed) { answer(card, false); setMissed(true); }
    setAsk(true); const { l } = await isThreat(card, card.threat).finally(() => setAsk(false)), t = play(turned, card.threat);
    setR({ san: t.san, uci: card.threat, after: t.fen, hunt: true, st: 'vu', text: whyGood(turned, card.threat, onlyMate(l?.s), l?.pv).text });
  }
  async function onMove(uci) {
    const t = play(card.fen, uci);
    setR({ san: t.san, uci, after: t.fen, wait: true });
    const e = await evaluate(card.fen, { need: [uci] });
    const l = lineOf(e, uci), best = e.lines[0], loss = lossOf(e, uci) ?? 0;
    const inRep = rep.some((m) => m.uci === uci);
    const base = { san: t.san, uci, after: t.fen, best };
    if (card.kind === 'mat') {
      const n = play(card.fen, uci).san.endsWith('#') ? 1 : l?.s.mate;
      if (n > card.mate) return setR({ ...base, st: 'autre', text: `${fmt(t.san)} finit par mater aussi, mais en ${n} coups. Il y a plus rapide : cherche encore.` });
      if (!(n > 0)) { if (!missed) { answer(card, false); setMissed(true); } sound('faux'); return setR({ ...base, st: 'non', text: `Après ${fmt(t.san)}, il n'y a plus de mat forcé. Essaie tous tes échecs, un par un.` }); }
      sound('juste'); if (!missed) answer(card, true);
      return setR({ ...base, st: 'ok', g: 'meilleur', text: mateText(uci, l) });
    }
    if (card.kind === 'repertoire' && rep.length && !inRep && loss < 5) return setR({ ...base, st: 'autre', text: `${fmt(t.san)} est jouable, mais ce n'est pas le coup de ton répertoire. Cherche encore.` });
    if ((card.kind === 'repertoire' && inRep) || (loss < 5 && !(card.kind === 'menace' && l?.s.mate < 0 && best.s.mate === undefined))) {
      sound('juste');
      if (!missed) answer(card, true);
      return setR({ ...base, st: 'ok', g: best.uci === uci ? 'meilleur' : 'bon', text: parried(whyGood(card.fen, uci, l?.s, l?.pv).text, l?.s) });
    }
    if (!missed) { answer(card, false); setMissed(true); }
    sound('faux');
    const s = l?.s || { cp: 0 };
    const reply = l?.pv.length > 1 ? { s: s.mate !== undefined ? { mate: -s.mate } : { cp: -s.cp }, pv: l.pv.slice(1) } : null;
    setR({ ...base, st: 'non', g: grade(loss), reply, text: whyBad(card.fen, uci, reply).text });
  }
  async function reveal() {
    if (tooFast()) return;
    setAt(null);
    if (!missed) { answer(card, false); setMissed(true); }
    setAsk(true); const e = await evaluate(card.fen).finally(() => setAsk(false));
    const u = card.kind === 'repertoire' && rep[0] ? rep[0].uci : e.lines[0].uci;
    const l = lineOf(e, u) || (await evaluate(card.fen, { need: [u] }), lineOf(S.evals.get(key), u));
    const t = play(card.fen, u);
    setR({ san: t.san, uci: u, after: t.fen, st: 'vu', text: card.kind === 'mat' ? mateText(u, l) : parried(whyGood(card.fen, u, l?.s, l?.pv).text, l?.s), pv: l?.pv });
  }
  const played = card.played && play(card.fen, card.played)?.san;
  return <div class="page solo">
    <div class="row"><h1>{card.kind === 'repertoire' ? 'Quel est ton coup ici ?' : hunt ? "Si c'était à l'adversaire de jouer, que ferait-il ?" : card.kind === 'menace' ? 'Empêche-le' : card.kind === 'mat' ? `Trouve le mat en ${card.mate}` : 'Trouve mieux que dans ta partie'}</h1>{run.row > 1 && <span class="combo" key={run.row}>{run.row} d'affilée</span>}<button class="ghost" onClick={() => setRun(null)}>Arrêter</button></div>
    <Bar run={run} />
    <div class="split">
      <div class="left"><div class={'bw nobar' + (hold ? ' joue' : '')} style={{ '--pas': rp.step * .85 + 'ms' }} onPointerDown={rp.stop}><Board key={card.id} fen={fen} flip={(card.color === 'b') !== flip} onMove={hunt ? onThreat : onMove} movable={!r && !past && !hold} last={hold ? hold.last : r && !past ? [r.uci.slice(0, 2), r.uci.slice(2, 4)] : lastStep && [lastStep.uci.slice(0, 2), lastStep.uci.slice(2, 4)]} arrows={past ? [] : r?.st === 'non' && r.reply ? [{ uci: r.reply.pv[0], kind: 'bad' }] : saw && !r ? [{ uci: card.threat, kind: 'bad' }] : []} mark={out && lastShown === out.ply ? { sq: steps[out.ply].uci.slice(2, 4), g: 'hors' } : !past && r?.st && r.st !== 'autre' ? { sq: r.uci.slice(2, 4), kind: r.st === 'non' ? 'no' : 'yes' } : null} /></div>
        <Steps i={i} max={end} go={look} flip={() => setFlip(!flip)} extra={past && <button class="primary" onClick={() => setAt(null)}>Revenir à l'exercice</button>} />
        <p class="moves path" ref={list}>{card.path.map((s, k) => <button key={k} class={k === now - 1 ? 'on' : ''} onClick={() => look(k + 1)}>{k % 2 ? '' : `${k / 2 + 1}. `}{fmt(s)}{k === out?.ply && <Badge g="hors" />}</button>)}{r?.after && <button class={i === end ? 'on' : ''} onClick={() => look(end)}>{r.hunt || max % 2 ? '' : `${max / 2 + 1}. `}{fmt(r.san)}</button>}</p></div>
      <div class="right" aria-live="polite"><section class="panel">
        {!r && hunt && <><h2>Joue le coup que tu redoutes</h2><p>Déplace une pièce {card.color === 'w' ? 'noire' : 'blanche'} : quelle est la menace ?{card.mate ? ' Ton roi est concerné.' : ''}</p><button disabled={ask} onClick={revealThreat}>{ask ? 'Stockfish vérifie…' : 'Voir la menace'}</button></>}
        {r?.hunt && <><h2><San>{r.san}</San> {r.st === 'ok' && <span class="ok">Bien vu</span>}{r.st === 'vu' && <span class="mut">sa menace</span>}</h2><p>{r.text}{r.uci === card.threat && card.real ? " Dans ta partie, c'est ce qu'il a joué." : ''}</p>
          <div class="acts"><Dock>{r.st === 'non' ? <><button class="primary" onClick={retry}>Réessayer</button><button disabled={ask} onClick={revealThreat}>{ask ? 'Stockfish vérifie…' : 'Voir la menace'}</button></> : <button class="primary" onClick={() => { setSaw(true); retry(); }}>Trouver la parade</button>}</Dock></div></>}
        {!r && !hunt && <><h2>{card.color === 'w' ? 'Les blancs jouent' : 'Les noirs jouent'}</h2>
          {card.kind === 'ouverture' && <p>Tu es arrivé ici et tu as joué <San>{played}</San> {plural(card.n, 'fois', 'fois')}. Stockfish préfère autre chose.{card.again ? ' Tu l\'avais corrigé, puis tu l\'as rejoué en partie.' : ''}</p>}
          {stray && <p class="mut"><Badge g="hors" /> {stray.other ? `Au coup ${gone.n}, ton répertoire prévoit ${gone.want}. Tu avais joué ${gone.san} : c'est une autre ouverture.` : `Tu étais sorti de ton répertoire au coup ${gone.n} : ${gone.san} au lieu de ${gone.want}.`}</p>}
          {card.dev && play(card.fen, card.dev) && <p>Dans une partie récente, tu es sorti de ton répertoire ici avec <San>{play(card.fen, card.dev).san}</San>.</p>}
          {card.kind === 'menace' && <p>La flèche rouge montre sa menace. Dans ta partie, tu avais joué <San>{played}</San>.</p>}
          {card.kind === 'mat' && <p>Tu as un mat en {card.mate}{card.mate > 1 ? ' coups. Joue le premier coup' : ''}. Dans ta partie, tu avais joué <San>{played}</San>.</p>}
          {card.kind === 'partie' && <p>Dans ta partie, tu avais joué <San>{played}</San>.{card.tag && TAGS[card.tag] ? ` Thème : ${TAGS[card.tag].name.toLowerCase()}.` : ''}</p>}
          <button disabled={ask} onClick={reveal}>{ask ? 'Stockfish vérifie…' : 'Voir la réponse'}</button></>}
        {r?.wait && <><h2><San>{r.san}</San></h2><p class="mut">Stockfish vérifie…</p></>}
        {r?.st && !r.hunt && <><h2><San>{r.san}</San> {r.g && <Badge g={r.g} />}{r.st === 'vu' && <span class="mut">la réponse</span>}</h2><p>{r.text}</p>{(r.st === 'ok' || r.st === 'vu') && <Progress id={card.id} />}
          <div class="acts"><Dock>{r.st === 'ok' || r.st === 'vu' ? <button class="primary" onClick={next}>Position suivante</button> : <button class="primary" onClick={retry}>Réessayer</button>}
            {r.st === 'non' && <button disabled={ask} onClick={reveal}>{ask ? 'Stockfish vérifie…' : 'Voir la réponse'}</button>}</Dock>
            <button class="ghost" onClick={() => nav('labo', { color: card.color, path: card.path })}>Explorer au labo</button></div></>}
      </section><button class="ghost small" onClick={() => { dropCard(card.id); setR(null); setMissed(false); setSaw(false); setRun({ ...run, list: run.list.filter((c) => c !== card) }); }}>Ne plus me proposer cette position</button></div>
    </div>
  </div>;
}
