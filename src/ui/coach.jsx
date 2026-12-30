// Page d'accueil : ce qui te coûte le plus de parties, et quoi travailler aujourd'hui.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, S, sync, afterImport, setSettings, diagnosis, dueCards, leaks, openingsOf, activeGames, doneToday, reviewMany, pendingReviews, running, score, addGames, streak, week, GROUPS, dueIn, shuffle, groupOf, cardsOf, leakState, strayLeak, faultCurve, faultTrend, mainClass } from '../lib/store.js';
import { fromPgn } from '../lib/sources.js';
import { fmt, pvToSan, play, replay, START, walk, line } from '../lib/chess.js';
import { Board, Mini } from './board.jsx';
import { TAGS } from '../lib/explain.js';
import { focus, keepFocus, program, FAST } from '../lib/plan.js';
import { startStep } from './next.jsx';
import { nameAt } from '../lib/book.js';
import { nav, San, Wdl, plural, CLS, when, Icon, Tabs } from './bits.jsx';

export function PgnPicker({ children = 'Importer un fichier PGN' }) {
  return <label class="btn">{children}<input type="file" onChange={async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const name = S.settings.chesscom || S.settings.lichess;
    const list = fromPgn(await f.text(), name);
    if (!list.length) S.notice = `Aucune partie de ${name || '(pseudo manquant)'} trouvée dans ce fichier.`;
    else { const n = await addGames(list); S.notice = `${plural(n, 'partie ajoutée', 'parties ajoutées')}.`; afterImport(); }
    setSettings({}); e.target.value = '';
  }} /></label>;
}

// Mat de Légal : une vraie miniature qui se rejoue en boucle sur l'écran d'accueil.
const SHOW = 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'.split(' ');
function Loop() {
  const steps = useMemo(() => replay(SHOW), []), [i, setI] = useState(0);
  useEffect(() => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setI(SHOW.length); return; } const t = setTimeout(() => setI(i >= SHOW.length ? 0 : i + 1), i >= SHOW.length ? 3500 : i ? 950 : 1200); return () => clearTimeout(t); }, [i]);
  const st = steps[i - 1];
  return <figure><Board fen={st?.after || START} quiet movable={false} last={st && [st.uci.slice(0, 2), st.uci.slice(2, 4)]} /><figcaption class="mut">Le mat de Légal : les blancs donnent leur dame et gagnent.</figcaption></figure>;
}

function Welcome() {
  const [cc, setCc] = useState(S.settings.chesscom), [li, setLi] = useState(S.settings.lichess);
  const j = running('sync');
  return <div class="page hero"><div class="lead">
    <header><h1>On commence par tes parties</h1><p>L'app récupère tes parties publiques, puis Stockfish les étudie sur ton ordinateur. Aucun mot de passe, aucun compte à créer.</p></header>
    <form class="panel form" onSubmit={async (e) => { e.preventDefault(); setSettings({ chesscom: cc.trim(), lichess: li.trim() }); if (await sync()) afterImport(); }}>
      <label class="field">Pseudo chess.com<input value={cc} onInput={(e) => setCc(e.target.value)} autocomplete="off" spellcheck={false} /></label>
      <label class="field">Pseudo Lichess, si tu en as un<input value={li} onInput={(e) => setLi(e.target.value)} autocomplete="off" spellcheck={false} /></label>
      <div class="acts"><button class="primary" disabled={!!j || !(cc.trim() || li.trim())}>{j ? `${j.done} parties reçues…` : 'Importer mes parties'}</button><PgnPicker /></div>
    </form>
    <p>Tempo est déjà sur ton PC ? <button class="link" onClick={() => nav('reglages')}>Récupère ta progression</button></p>
    <p class="mut">Pas envie d'attendre ? Le <button class="link" onClick={() => nav('labo')}>labo</button> marche déjà sans aucune partie.</p></div><Loop />
  </div>;
}

const PH = { ouverture: 'Ouverture', milieu: 'Milieu de partie', finale: 'Finale' };

export function Coach() {
  useStore();
  const seen = S.games.length ? diagnosis().count : 0;
  useEffect(() => { if (seen) keepFocus(); }, [seen]);
  if (!S.games.length) return <Welcome />;
  const d = diagnosis(), due = dueCards();
  const lk = ['w', 'b'].flatMap(leaks).sort((a, b) => b.cost - a.cost);
  // Une erreur corrigée quitte la liste : la suivante prend sa place. Elle ne revient que si tu la rejoues en partie.
  const open = lk.filter((l) => { const x = leakState(l); return x.k !== 'fixed' && !(x.card?.due > Date.now()) && !x.card?.off && !strayLeak(l); });
  const leak = open.find((l) => l.move.n >= 2) || open[0], lst = leak && leakState(leak);
  const fav = openingsOf('w')[0];
  const f = focus(), steps = program(), now = steps.find((x) => !x.ok), first = steps.find((x) => x.k === 'theme');
  const themed = first ? dueCards((c) => (first.p.tag ? c.tag === first.p.tag : groupOf(c) === first.p.group && c.kind !== 'menace')) : [];
  const bonus = [
    { k: 'labo', goal: 5, t: 'Punir 5 coups bizarres', s: fav ? `Au labo, dans ta ${fav.name.toLowerCase()}`.replace('ta système', 'ton système').replace('ta gambit', 'ton gambit').replace('ta début', 'ton début') : 'Au labo', go: () => nav('labo', { color: 'w', odd: 1 }), b: 'Ouvrir le labo' },
    leak ? { k: 'fuite', t: `Arrêter de jouer ${fmt(leak.move.san)}`, s: `${lst.k === 'again' ? 'Tu l\'as rejoué depuis ta correction. ' : ''}Joue plutôt ${fmt(pvToSan(leak.node.fen, leak.best.pv, 1)[0])} (coup ${Math.floor(leak.node.ply / 2) + 1}${nameAt(leak.node.key) ? `, ${nameAt(leak.node.key).family}` : ''})`, go: () => (lst.card ? nav('entrainement', { go: 1, id: leak.id }) : nav('ouvertures', { color: leak.color, path: leak.node.path })), b: 'Regarder' } : null,
  ].filter(Boolean);
  const tags = [...d.tags].sort((a, b) => (a.tag === 'positionnel') - (b.tag === 'positionnel')); // déjà triées par coût
  const pend = pendingReviews(20).length, busy = running('review') || running('scan');
  const worst = Object.entries(d.phases).map(([k, v]) => ({ k, avg: v.bad / v.n, ...v })).sort((a, b) => b.avg - a.avg);
  const maxP = Math.max(...worst.map((x) => x.avg), 0.01);
  const puz = shuffle(themed)[0] || shuffle(due.filter((c) => c.kind !== 'menace'))[0], sk = streak(), before = puz && replay(puz.path).pop();
  return <div class="page home">
    <div class="hero"><div class="lead"><header><h1>{steps.every((x) => x.ok) ? 'C\'est fait pour aujourd\'hui' : 'À travailler maintenant'}</h1>
      {f ? <><p><strong>Ton point faible du moment : {TAGS[f.tag].name.toLowerCase()}.</strong> {plural(f.n, 'fois', 'fois')} sur {f.count > 1 ? `tes ${f.count} dernières parties` : 'ta dernière partie'}. {TAGS[f.tag].tip}</p>
        {f.before + f.now > 2 && <p class={'trend ' + (f.now < f.before ? 'up' : f.now > f.before ? 'down' : 'mut')}>{f.now < f.before ? 'Ça s\'améliore' : f.now > f.before ? 'Ça ne baisse pas encore' : 'Ça ne bouge pas encore'} : {f.now} sur tes 10 dernières parties, {f.before} sur les 10 d'avant.</p>}</>
        : <p>{busy ? 'Stockfish relit tes parties. Ton point faible s\'affichera ici.' : 'Fais relire tes parties à Stockfish : il trouvera ton point faible.'}</p>}</header>
      <section class="today"><ol class="plan jour">{steps.map((x) => <li key={x.k} class={x === now ? 'now' : x.ok ? 'done' : ''}><button disabled={x.ok && !x.left} onClick={() => startStep(x)}><span class="tick" style={{ '--p': Math.min(100, (x.done / x.goal) * 100) + '%' }}>{x.ok ? <Icon n="check" /> : x.goal > 1 ? `${x.done}/${x.goal}` : <Icon n={x.k === 'relire' ? 'games' : 'play'} />}</span><span><strong>{x.t}</strong>{x === now && <span class="mut">{x.s}</span>}</span>{x === now ? <span class="go1">{x.done ? 'Continuer' : 'Commencer'}</span> : <Icon n="next" />}</button></li>)}</ol></section>
      <div class="streak"><Icon n="fire" /><b>{sk.n ? `${plural(sk.n, 'jour')} d'affilée` : 'Lance ta série aujourd\'hui'}</b><span class="days">{sk.week.map((x) => <i key={x.d} class={(x.on ? 'on' : '') + (x.now ? ' now' : '') + (x.later ? ' later' : '')} title={new Date(x.d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long' })}>{new Date(x.d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'narrow' })}</i>)}</span></div>
      <details class="pourquoi"><summary>Pourquoi ce programme ?</summary><p>On progresse en faisant moins de grosses fautes. Alors tu corriges les tiennes, tu relis tes défaites, puis tu appliques dans une vraie partie. Une seule faute à la fois, la même pendant une semaine.</p>{FAST() && <p>Tu joues surtout vite. Garde aussi des parties de 10 minutes ou plus : c'est là que tu as le temps de réfléchir.</p>}<p>Les vidéos aident à comprendre une idée. Mais c'est en la jouant que tu la retiens.</p></details>
      <div class="acts">{pend > 0 && !busy && <button onClick={() => reviewMany(20)}>Relire {plural(pend, 'partie')}</button>}
        {!pend && !busy && pendingReviews(100).length > 0 && <button onClick={() => reviewMany(d.count + 20)}>Relire 20 parties de plus</button>}</div></div>
      {puz && <figure><Board fen={puz.fen} flip={puz.color === 'b'} onMove={(u) => nav('entrainement', { go: 1, id: puz.id, first: u })} last={before && [before.uci.slice(0, 2), before.uci.slice(2, 4)]} />
        <figcaption>{puz.color === 'w' ? 'Les blancs jouent.' : 'Les noirs jouent.'} {puz.played ? <>Tu avais joué <San>{play(puz.fen, puz.played)?.san}</San> : trouve mieux, directement ici.</> : 'Quel est le coup de ton répertoire ?'}</figcaption></figure>}</div>
    <section class="fix"><header><h2>Choisir toi-même</h2><p>{d.count ? `Stockfish a relu ${d.count > 1 ? `tes ${d.count} dernières parties` : 'ta dernière partie'}. Voici ce que tu peux rattraper.` : 'Stockfish relit tes parties, les exercices arrivent au fur et à mesure.'}</p></header>
      <div class="fixes">{['partie', 'ouverture', 'mat'].map((k) => { const l = dueIn(k), c = l[0], n = doneToday(k), all = cardsOf((x) => groupOf(x) === k), good = all.filter((x) => x.box > 0).length; return <button key={k} class="tile" disabled={!c} onClick={() => nav('entrainement', { go: 1, group: k })}>
        <Mini fen={c?.fen || START} flip={c?.color === 'b'} /><span><strong>{GROUPS[k].t}</strong><span class="mut">{GROUPS[k].s}</span><b class={c ? 'todo' : 'mut'}>{c ? `${plural(l.length, 'position')} à corriger` : busy ? 'Stockfish cherche…' : n ? 'Tout est corrigé pour aujourd\'hui' : 'Rien à corriger pour l\'instant'}</b>{all.length > 0 && <span class="prog"><span class="track"><i style={{ width: (good / all.length) * 100 + '%' }} /></span><span class="mut">{good} sur {all.length} corrigée{good > 1 ? 's' : ''}</span></span>}</span></button>; })}</div>
      <ul class="plan bonus">{bonus.map((x) => { const n = doneToday(x.k), ok = x.goal && n >= x.goal; return <li key={x.k} class={ok ? 'done' : ''}><button onClick={x.go}><span class={'tick' + (x.goal ? '' : ' red')} style={{ '--p': x.goal ? Math.min(100, (n / x.goal) * 100) + '%' : '0%' }}>{ok ? <Icon n="check" /> : x.goal ? `${n}/${x.goal}` : <Icon n="x" />}</span><span><strong>{x.t}</strong><span class="mut" style={{ display: 'block' }}>{x.s}</span></span><Icon n="next" /></button></li>; })}</ul></section>
    <Form />
    <Week />
    <Faults />
    {d.tags.length > 0 && <section><h2>Ce qui te coûte le plus</h2><p class="mut">Les fautes qui pèsent le plus sur tes {d.count} dernières parties relues. Les plus concrètes d'abord, puis les choix de position, plus discrets.</p>
      <ul class="faults">{tags.slice(0, 6).map((t, k) => <li key={t.tag}><details open={k === 0}><summary class="fh"><strong>{TAGS[t.tag].name}</strong><span class="n">{plural(t.n, 'fois', 'fois')}</span><span class="track"><i style={{ width: (t.cost / d.tags[0].cost) * 100 + '%' }} /></span></summary><p class="mut">{TAGS[t.tag].tip}</p>
        <ul class="ex">{t.ex.slice(0, 3).map((x) => { const st = replay(x.game.sans.slice(0, x.ply + 1)).pop(); return <li key={x.game.id + x.ply}><button class="tile row1" onClick={() => nav('partie', { id: x.game.id, ply: x.ply + 1 })}><Mini fen={st.after} flip={x.game.color === 'b'} uci={st.uci} /><span><strong>Contre {x.game.opp}, coup {Math.floor(x.ply / 2) + 1}</strong><span class="mut">{x.why}</span></span></button></li>; })}</ul></details></li>)}</ul></section>}
    <div class="two">
      {worst.length > 0 && <section><h2>À quel moment tu te trompes</h2><p class="mut">Plus la barre est longue, plus tu fais de fautes.</p><ul class="phase">{['ouverture', 'milieu', 'finale'].map((k) => { const x = worst.find((w) => w.k === k); return x && <li key={k}><span>{PH[k]}</span><span class="track"><i class={k === worst[0].k ? 'hot' : ''} style={{ width: (x.avg / maxP) * 100 + '%' }} /></span><b class="n">{x.bad ? `1 faute tous les ${Math.max(1, Math.round(x.n / x.bad))} coups` : 'aucune faute'}</b></li>; })}</ul></section>}
      <section><h2>Classement</h2><Rating /></section>
    </div>
  </div>;
}

// Bilan des 7 derniers jours, comparé aux 7 précédents.
function Week() {
  const [a, b] = week();
  if (!a.n && !b.n) return null;
  const top = Object.entries(a.tags).sort((x, y) => (x[0] === 'positionnel') - (y[0] === 'positionnel') || y[1] - x[1])[0];
  const diff = a.rating && b.rating ? a.rating - b.rating : null, cls = a.main || b.main;
  const tone = (v, lo, hi) => (v >= hi ? 'up' : v < lo ? 'down' : 'flat');
  const rate = a.n ? Math.round(((a.w + a.d / 2) / a.n) * 100) : null;
  return <section><h2>Tes 7 derniers jours</h2>
    {a.n ? <div class="wk"><div><b>{a.n}</b><span class="mut">{a.n > 1 ? 'parties' : 'partie'}{b.n ? `, ${b.n} avant` : ''}</span></div>
      <div><b class={diff > 0 ? 'up' : diff < 0 ? 'down' : ''}>{a.rating ?? ''}{diff ? ` (${diff > 0 ? '+' : '−'}${Math.abs(diff)})` : ''}</b><span class="mut">{cls && CLS[cls].toLowerCase()}</span></div>
      {a.acc !== null && <div><b class={tone(a.acc, 65, 78)}>{a.acc} %</b><span class="mut">précision</span></div>}
      <div><b class={a.ex ? 'up' : 'down'}>{a.ex}</b><span class="mut">{a.ex > 1 ? 'exercices' : 'exercice'}</span></div>
      <div class="bar3"><span class={tone(rate, 45, 55)}><strong>{a.w} gagnées</strong><span class="mut">, {a.d} nulle{a.d > 1 ? 's' : ''}, {a.l} perdues</span></span><Wdl x={a} /></div></div> : <p>Aucune partie ces 7 derniers jours.</p>}
    {top && <p>Ta faute la plus fréquente cette semaine : <span class="down"><strong>{TAGS[top[0]].name.toLowerCase()}</strong></span>, {top[1]} fois.</p>}</section>;
}
const fr1 = (x) => x.toFixed(1).replace('.', ',');
const dm = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
// Courbe des fautes : une moyenne par semaine. Plus elle descend, mieux tu joues.
function Faults() {
  const [pickd, setCls] = useState(null), [h, setH] = useState(null);
  const main = mainClass(), all = Object.keys(CLS).filter((c) => c !== 'tempo' && (c === main || faultCurve(c).length > 1)), cls = all.includes(pickd) ? pickd : main;
  if (!main) return null;
  const P = faultCurve(cls), t = faultTrend(P), past = running('past') || running('review');
  const head = <><h2>Tes fautes, semaine après semaine</h2><p class="mut">Nombre de fautes pour 20 de tes coups. Plus la courbe descend, mieux tu joues.</p></>;
  if (P.length < 2) return <section>{head}<p>{past ? 'Stockfish relit tes anciennes parties, la courbe arrive.' : 'Il faut au moins deux semaines avec 3 parties relues chacune.'}</p></section>;
  const hi = Math.max(2, Math.ceil(Math.max(...P.map((w) => w.rate)))), t0 = P[0].from, t1 = P[P.length - 1].from;
  const X = (w) => 34 + ((w.from - t0) / (t1 - t0)) * 590, Y = (v) => 168 - (v / hi) * 150;
  const cur = Math.min(h ?? P.length - 1, P.length - 1), w = P[cur];
  const near = (e) => { const b = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 640; setH(P.reduce((m, p, i) => (Math.abs(X(p) - x) < Math.abs(X(P[m]) - x) ? i : m), 0)); };
  const key = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); setH(Math.max(0, Math.min(P.length - 1, cur + d))); } };
  return <section class="curve">{head}
    {all.length > 1 && <Tabs label="Cadence" value={cls} onChange={(c) => { setCls(c); setH(null); }} items={all.map((c) => [c, CLS[c]])} />}
    {t && <p><strong class={{ mieux: 'up', pire: 'down', stable: '' }[t.dir]}>{{ mieux: 'Tu fais moins de fautes.', pire: 'Tu fais plus de fautes.', stable: 'Pas de changement net pour l\'instant.' }[t.dir]}</strong> {fr1(t.now)} en moyenne sur les {t.h} dernières semaines, {fr1(t.before)} sur les {t.h} d'avant.</p>}
    <p class="read"><b>{fr1(w.rate)}</b> <span class="mut">{w.now ? 'cette semaine' : `semaine du ${dm(w.from)}`} : {plural(w.bad, 'faute')} dont {plural(w.blun, 'gaffe')}, en {plural(w.games, 'partie')}</span></p>
    <svg class="chart" viewBox="0 0 640 196" tabindex="0" role="img" aria-label={`Fautes pour 20 coups : ${fr1(P[0].rate)} la semaine du ${dm(P[0].from)}, ${fr1(P[P.length - 1].rate)} la dernière`} onPointerMove={near} onPointerDown={near} onPointerLeave={(e) => e.pointerType === 'mouse' && setH(null)} onKeyDown={key}>
      {[0, hi / 2, hi].map((v) => <g key={v}><line x1="34" x2="624" y1={Y(v)} y2={Y(v)} class="grid" /><text x="26" y={Y(v) + 4} text-anchor="end">{Number.isInteger(v) ? v : fr1(v)}</text></g>)}
      <line x1={X(w)} x2={X(w)} y1="18" y2="168" class="cross" />
      <polyline points={P.map((p) => `${X(p)},${Y(p.rate)}`).join(' ')} />
      {P.map((p, i) => <circle key={p.from} cx={X(p)} cy={Y(p.rate)} r={i === cur ? 6 : 4} />)}
      <text x="34" y="190">{dm(P[0].from)}</text><text x="624" y="190" text-anchor="end">{P[P.length - 1].now ? 'cette semaine' : dm(t1)}</text>
    </svg>
    <details><summary>Voir les chiffres</summary><table class="tb"><thead><tr><th>Semaine du</th><th class="n">Pour 20 coups</th><th class="n">Fautes</th><th class="n">Gaffes</th><th class="n">Parties</th></tr></thead><tbody>{P.slice().reverse().map((p) => <tr key={p.from}><td>{dm(p.from)}</td><td class="n">{fr1(p.rate)}</td><td class="n">{p.bad}</td><td class="n">{p.blun}</td><td class="n">{p.games}</td></tr>)}</tbody></table></details>
  </section>;
}

// Tes 20 dernières parties, une case par partie : vert gagné, gris nulle, rouge perdu.
function Form() {
  const L = activeGames().slice(0, 20).reverse();
  if (L.length < 3) return null;
  return <section><h2>Tes {L.length} dernières parties</h2><div class="form20">{L.map((g) => <button key={g.id} class={g.res} title={`${{ w: 'Gagnée', d: 'Nulle', l: 'Perdue' }[g.res]} contre ${g.opp}, ${when(g.date)}`} aria-label={`${{ w: 'Gagnée', d: 'Nulle', l: 'Perdue' }[g.res]} contre ${g.opp}`} onClick={() => nav('partie', { id: g.id })}>{{ w: 'G', d: 'N', l: 'P' }[g.res]}</button>)}</div></section>;
}

function Rating() {
  const groups = Object.keys(CLS).map((c) => [c, S.games.filter((g) => g.cls === c && g.myR)]).filter(([, l]) => l.length > 1).sort((a, b) => b[1].length - a[1].length);
  const [pickd, setCls] = useState(null), [h, setH] = useState(null);
  const cls = pickd || groups[0]?.[0];
  const L = (groups.find(([c]) => c === cls)?.[1] || []).slice().reverse();
  if (L.length < 2) return <p class="mut">Il faut au moins deux parties classées pour tracer une courbe.</p>;
  const rs = L.map((g) => g.myR), lo = Math.floor(Math.min(...rs) / 50) * 50, hi = Math.max(lo + 50, Math.ceil(Math.max(...rs) / 50) * 50);
  const X = (i) => 40 + (i / (L.length - 1)) * 450, Y = (r) => 150 - ((r - lo) / (hi - lo)) * 135;
  const cur = h ?? L.length - 1, g = L[cur];
  return <><Tabs label="Cadence" value={cls} onChange={(c) => { setCls(c); setH(null); }} items={groups.map(([c]) => [c, CLS[c]])} />
    <p><b>{g.myR}</b> <span class="mut">le {when(g.date)}</span></p>
    <svg class="chart" viewBox="0 0 500 160" role="img" aria-label={`Classement ${CLS[cls]} : de ${rs[0]} à ${rs[rs.length - 1]}`} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setH(Math.max(0, Math.min(L.length - 1, Math.round((((e.clientX - b.left) / b.width) * 500 - 40) / 450 * (L.length - 1))))); }} onPointerLeave={() => setH(null)}>
      {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1="40" x2="490" y1={Y(v)} y2={Y(v)} class="grid" /><text x="34" y={Y(v) + 4} text-anchor="end">{Math.round(v)}</text></g>)}
      <polyline points={rs.map((r, i) => `${X(i)},${Y(r)}`).join(' ')} /><circle cx={X(cur)} cy={Y(g.myR)} r="4" />
    </svg></>;
}
