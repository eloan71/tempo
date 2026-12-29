// Répertoire : les réponses que tu as décidé de jouer. Compatible Chessbook par fichier PGN.
import { useState } from 'preact/hooks';
import { useStore, S, repSize, repAt, repGaps, importRep, exportRep, buildRep, removeMove, clearRep, addLine, completeRep, closeFill, cardsOf, dropAuto, autoList, sideOf, running, dueCards, evaluate, lossOf, noteOf, score } from '../lib/store.js';
import { START, keyOf, turnOf, walk, play, line, fmt, pvToSan } from '../lib/chess.js';
import { nameAt } from '../lib/book.js';
import { Board } from './board.jsx';
import { LessonList, nextLesson } from './lecon.jsx';
import { Tabs, Steps, San, Badge, Wdl, EvalBar, useReplay, useKeys, useAsync, nav, plural, save, Icon } from './bits.jsx';

export function Repertoire({ p }) {
  useStore();
  const [color, setColor] = useState(p.color || 'w');
  const [sans, setSans] = useState(p.path || []), [i, setI] = useState((p.path || []).length), [flip, setFlip] = useState(p.color === 'b');
  const [msg, setMsg] = useState(null), [paste, setPaste] = useState(null), [sure, setSure] = useState(false);
  const cur = sans.slice(0, i), steps = walk(cur), st = steps[steps.length - 1];
  const fen = st?.after.fen || START, key = keyOf(fen), mine = turnOf(fen) === color, n = repAt(color, key);
  const ev = useAsync(() => (n ? evaluate(fen, { need: n.moves.map((m) => m.uci) }) : null), [fen, n?.moves.length]);
  const go = (x) => { rp.stop(); setI(Math.max(0, Math.min(sans.length, x))); };
  useKeys({ ArrowLeft: () => go(i - 1), ArrowRight: () => go(i + 1) });
  const [rep, setRep] = useState({ id: 0, path: [] }), rp = useReplay(rep.id, rep.path), show = rp.frame;
  const load = (path) => { setSans(path); setI(path.length); setRep({ id: rep.id + 1, path }); scrollTo({ top: 0, behavior: 'smooth' }); };
  const push = (san) => { setSans([...cur, san]); setI(i + 1); };
  const size = repSize(color), gaps = repGaps(color), building = running('build');
  const due = dueCards((c) => c.kind === 'repertoire' && c.color === color).length;
  const autos = autoList(color);
  const later = cardsOf((c) => c.kind === 'repertoire' && c.color === color && c.due > Date.now()).length, les = size ? nextLesson(color) : null;
  // Le bilan de « Compléter les trous » reste affiché jusqu'à ce que tu le fermes, même en changeant de page.
  const res = S.fill && !S.fill.on && S.fill.color === color ? S.fill : null;
  const fill = () => { setMsg(null); completeRep(color); };
  const take = (t) => { const side = sideOf(t); if (side && side !== color) { setColor(side); setFlip(side === 'b'); setSans([]); setI(0); } const to = side || color, r = importRep(to, t); setMsg(r.n ? `${plural(r.n, 'coup lu', 'coups lus')}, ${plural(repSize(to), 'réponse')} dans ton répertoire ${to === 'w' ? 'blancs' : 'noirs'}.${side && side !== color ? ' (Ce fichier est un répertoire de l\'autre couleur, je l\'ai rangé au bon endroit.)' : ''}${r.bad ? ` ${plural(r.bad, 'coup illisible ignoré', 'coups illisibles ignorés')}.` : ''}${r.skipped ? ` ${plural(r.skipped, 'chapitre laissé de côté : il ne part', 'chapitres laissés de côté : ils ne partent')} pas du début de la partie.` : ''}` : 'Aucun coup trouvé. Vérifie que c\'est bien un export PGN.'); if (r.n) setPaste(null); };
  const name = steps.reduce((a, s) => nameAt(s.after.key) || a, null);
  return <div class="page">
    <header><h1>Répertoire</h1><p>{size ? `${plural(size, 'réponse')} avec les ${color === 'w' ? 'blancs' : 'noirs'}. Joue un coup sur l'échiquier pour l'ajouter.` : "Vide pour l'instant. Récupère celui de Chessbook, ou construis-le à partir de tes parties."}</p></header>
    <div class="bar"><Tabs label="Couleur" value={color} onChange={(c) => { setColor(c); setFlip(c === 'b'); setSans([]); setI(0); setMsg(null); setSure(false); }} items={[['w', 'Blancs'], ['b', 'Noirs']]} />
      {size > 0 && <button disabled={!!building} onClick={() => fill()}>{building ? `Complète… ${plural(building.added || 0, 'ajout')}` : 'Compléter les trous'}</button>}
      <button onClick={() => setPaste(paste === null ? '' : null)} aria-expanded={paste !== null}>Importer depuis Chessbook</button>
      {(!size || !autos.length) && <button disabled={!!building || !S.games.length} onClick={() => buildRep(color)}>Construire depuis mes parties</button>}
      {size > 0 && <button class="ghost" onClick={() => save(`repertoire-${color === 'w' ? 'blancs' : 'noirs'}.pgn`, exportRep(color))}>Exporter en PGN</button>}
      {size > 0 && <button class="ghost" onClick={() => { if (sure) { clearRep(color); setSans([]); setI(0); } setSure(!sure); }}>{sure ? 'Confirmer : tout effacer' : 'Vider'}</button>}</div>
    {paste !== null && <section class="panel"><h2>Importer un répertoire</h2><p>Sur Chessbook : réglages du répertoire, puis « Export to PGN ». Choisis le fichier ici, ou colle son contenu. Les coups bloqués par la version gratuite ne sont pas dans leur export : ensuite, clique sur « Compléter les trous ».</p>
      <textarea rows="4" aria-label="Contenu PGN" placeholder="1. e4 e5 2. Nf3 Nc6 3. Bc4 (3. Bb5) …" value={paste} onInput={(e) => setPaste(e.target.value)} />
      <div class="acts"><button class="primary" disabled={!paste.trim()} onClick={() => take(paste)}>Ajouter aux {color === 'w' ? 'blancs' : 'noirs'}</button><label class="btn">Choisir un fichier<input type="file" onChange={async (e) => { const f = e.target.files[0]; if (f) take(await f.text()); }} /></label></div></section>}
    {msg && <p class="note" role="status">{msg}</p>}
    {building && <p class="note" role="status">Stockfish cherche une réponse à chaque coup adverse plausible. Ça prend quelques minutes : tu peux aller ailleurs dans Tempo pendant ce temps.</p>}
    {res && !building && <div class="note fill" role="status"><p><b>{res.stopped ? 'Arrêté avant la fin.' : 'Terminé.'}</b> {res.added ? `${plural(res.added, 'réponse ajoutée', 'réponses ajoutées')}${res.met ? `, dont ${res.met} à des positions que tu as déjà rencontrées` : ''}. Elles arrivent dans tes révisions petit à petit, 8 par jour. Tes coups d'origine n'ont pas bougé.` : res.stopped ? 'Rien de nouveau pour l\'instant.' : 'Rien à ajouter : tous les coups adverses plausibles ont déjà une réponse.'}</p><button class="link" onClick={closeFill}>Fermer</button></div>}
    {size > 0 && <div class="ways">
      <section class="panel"><h2>Réviser</h2><p>Une position, ton coup, et on passe à la suivante. Comme sur Chessbook.</p><p class="mut">{due ? `${plural(due, 'réponse')} à revoir aujourd'hui` : 'Rien à revoir aujourd\'hui'}{later ? `, ${later} prévue${later > 1 ? 's' : ''} les jours suivants.` : '.'}</p><button class="primary" disabled={!due} onClick={() => nav('entrainement', { go: 1, group: 'repertoire', color })}>Réviser</button></section>
      <section class="panel"><h2>Comprendre</h2><p>Une ouverture entière, expliquée coup par coup, jusqu'à une position gagnante. Tu choisis ce que l'adversaire répond.</p><p class="mut">{les ? `Prochaine : ${les.name?.name || line(les.path.slice(0, 4))}.` : ''}</p><button class="primary" disabled={!les} onClick={() => nav('lecon', { color, id: les.id, path: les.path, name: les.name?.name })}>Commencer</button></section></div>}
    <div class="split">
      <div class="left"><div class={'bw nobar' + (show ? ' joue' : '')} style={{ '--pas': rp.step * .85 + 'ms' }} onPointerDown={rp.stop}><Board key={rep.id} movable={!show} fen={show ? show.fen : fen} flip={flip} onMove={(u) => { const r = play(fen, u); addLine(color, [...cur, r.san]); push(r.san); }} last={show ? show.last : st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} arrows={(show ? [] : n?.moves || []).map((m) => ({ uci: m.uci, kind: 'info' }))} /></div>
        <Steps i={i} max={sans.length} go={go} flip={() => setFlip(!flip)} extra={<button class="ghost" onClick={() => nav('labo', { color, path: cur })}>Tester au labo</button>} />
        <p class="moves">{name && <strong>{name.name}. </strong>}{line(cur) || 'Position de départ'}</p></div>
      <div class="right"><section class="panel"><h2>{mine ? 'Ta réponse' : 'Coups adverses prévus'}</h2>
        {n?.moves.length ? <ul class="edges">{n.moves.map((m) => { const l = ev?.lines ? lossOf(ev, m.uci) : null, nt = ev?.lines && noteOf(fen, m.uci, ev); return <li key={m.uci}><button class="link" onClick={() => push(m.san)}><San>{m.san}</San></button> {nt && <Badge g={nt} />}{mine && l >= 5 && <span class="mut">Stockfish préfère {fmt(pvToSan(fen, ev.lines[0].pv, 1)[0])}</span>}{m.auto && <span class="mut">{mine ? `ajouté : ${m.auto}` : 'ajouté'}</span>}<button class="icon" aria-label={`Retirer ${fmt(m.san)}`} onClick={() => removeMove(color, key, m.uci)}><Icon n="x" /></button></li>; })}</ul>
          : <p class="mut">{mine ? 'Pas encore de réponse ici. Joue ton coup sur l\'échiquier.' : 'Aucun coup adverse prévu. Joues-en un pour préparer ta réponse.'}</p>}</section></div>
    </div>
    {res?.bad?.length > 0 && <Gap title="Tes coups que Stockfish n'aime pas" hint="Je n'y ai pas touché : à toi de décider." rows={res.bad.map((b) => ({ ...b, n: `−${Math.round(b.loss)} %` }))} act={(g) => load(g.path)} b="Regarder" />}
    {size > 0 && <LessonList color={color} />}
    {autos.length > 0 && <section><div class="row"><h2>{plural(autos.length, 'réponse ajoutée', 'réponses ajoutées')} par Tempo</h2><button class="ghost" onClick={() => { dropAuto(color); setMsg('Ajouts retirés. Il ne reste que tes coups.'); closeFill(); }}>Retirer ces ajouts</button></div>
      <table class="tb"><tbody>{autos.slice(0, 12).map((a) => <tr key={a.key}><td class="pos">{line(a.path)}</td><td><San>{a.san}</San></td><td class="mut">{a.auto}</td><td class="n">{a.seen ? `vu ${a.seen} fois` : ''}</td><td class="n"><button onClick={() => load(a.path)}>Voir</button></td></tr>)}</tbody></table></section>}
    {size > 0 && S.games.length > 0 && <div class="two">
      <Gap title="Coups adverses sans réponse" hint="Vus dans tes parties, absents de ton répertoire." rows={gaps.gap} act={(g) => load(turnOf(g.after.fen) === color ? [...g.path, g.san] : g.path)} b="Préparer" />
      <Gap title="Tu es sorti de ton répertoire" hint="Tu avais une réponse prévue, tu as joué autre chose." rows={gaps.dev} act={(g) => load(g.path)} b="Revoir" /></div>}
  </div>;
}
const Gap = ({ title, hint, rows, act, b }) => <section><h2>{title}</h2><p class="mut">{hint}</p>{rows.length ? <table class="tb"><tbody>{rows.slice(0, 10).map((g) => <tr key={g.key + g.uci}><td><San>{g.san}</San></td><td class="pos">{line(g.path)}</td><td class="n">{g.n}</td><td class="n"><button onClick={() => act(g)}>{b}</button></td></tr>)}</tbody></table> : <p>Rien à signaler.</p>}</section>;
