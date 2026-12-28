import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { init, useStore, S, setSettings, wipe, sync, afterImport, firstImport, resumeFill, bump } from './lib/store.js';
import { dump, restore } from './lib/db.js';
import { background, cores } from './lib/engine.js';
import { route, nav, useSlide, Tabs, Icon, MenuIcon, CLS, save, plural } from './ui/bits.jsx';
import { Coach, PgnPicker } from './ui/coach.jsx';
import { Lab } from './ui/lab.jsx';
import { Play } from './ui/play.jsx';
import { Openings } from './ui/openings.jsx';
import { Train } from './ui/train.jsx';
import { Repertoire } from './ui/repertoire.jsx';
import { Lesson } from './ui/lecon.jsx';
import { Games, Game } from './ui/games.jsx';
import { Looks } from './ui/looks.jsx';
import { themeOf } from './lib/looks.js';
import { sound } from './lib/fx.js';

const PAGES = { coach: ['Coach', 'coach', Coach], labo: ['Labo', 'lab', Lab], jouer: ['Jouer', 'play', Play], ouvertures: ['Ouvertures', 'pawn', Openings], entrainement: ['Entraînement', 'train', Train], repertoire: ['Répertoire', 'book', Repertoire], parties: ['Parties', 'games', Games], reglages: ['Réglages', 'gear', Settings], partie: [null, null, Game], lecon: [null, null, Lesson] };

import { Cloud } from './ui/cloud.jsx';
import * as cloud from './lib/cloud.js';

function Settings({ p }) {
  const [tab, setTab] = useState(p?.tab || 'general');
  useStore();
  const s = S.settings;
  const [sure, setSure] = useState(false), [cc, setCc] = useState(s.chesscom), [li, setLi] = useState(s.lichess);
  const head = <header><h1>Réglages</h1><Tabs label="Rubrique" value={tab} onChange={setTab} items={[['general', 'Général'], ['themes', 'Thèmes']]} /></header>;
  if (tab === 'themes') return <div class="page">{head}<Looks /></div>;
  return <div class="page narrow">{head}
    <Cloud />
    <section class="form"><h2>Comptes</h2>
      <label class="field">Pseudo chess.com<input value={cc} spellcheck={false} onInput={(e) => setCc(e.target.value)} onChange={() => setSettings({ chesscom: cc.trim() })} /></label>
      <label class="field">Pseudo Lichess<input value={li} spellcheck={false} onInput={(e) => setLi(e.target.value)} onChange={() => setSettings({ lichess: li.trim() })} /></label>
      <label class="field">Nombre de parties à récupérer<select value={s.max} onChange={(e) => setSettings({ max: +e.target.value })}>{[[200, '200 dernières'], [500, '500 dernières'], [2000, '2 000 dernières'], [0, 'Toutes']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      <div class="acts"><button class="primary" onClick={async () => { await sync({ full: true }); afterImport(); }}>Tout réimporter</button><PgnPicker /></div></section>
    <section class="form"><h2>Analyse</h2>
      <fieldset><legend>Cadences prises en compte</legend>{Object.entries(CLS).map(([k, t]) => <label key={k} class="chk"><input type="checkbox" checked={s.classes.includes(k)} onChange={(e) => setSettings({ classes: e.target.checked ? [...s.classes, k] : s.classes.filter((c) => c !== k) })} /> {t}</label>)}</fieldset>
      <label class="field">Profondeur de Stockfish<select value={s.depth} onChange={(e) => setSettings({ depth: +e.target.value })}>{[[12, 'Rapide (12)'], [14, 'Normale (14)'], [18, 'Poussée (18), nettement plus lente']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      <p class="mut">L'analyse de fond utilise {plural(background.size, 'cœur')} sur {cores}.</p></section>
    <section class="form"><h2>Affichage</h2>
      <label class="field">Notation des coups<select value={s.notation} onChange={(e) => setSettings({ notation: e.target.value })}><option value="fr">Française (Cf3, Fc4)</option><option value="en">Anglaise (Nf3, Bc4)</option></select></label></section>
    <section class="form"><h2>Tes données</h2><p>Tout est enregistré dans ce navigateur, sur cet appareil. Fais une sauvegarde avant de changer de navigateur ou de vider ses données.</p>
      <div class="acts"><button onClick={async () => save(`tempo-sauvegarde-${new Date().toLocaleDateString('sv')}.json`, JSON.stringify(await dump()), 'application/json')}>Télécharger une sauvegarde</button>
        <label class="btn">Restaurer une sauvegarde<input type="file" accept=".json" onChange={async (e) => { try { await restore(JSON.parse(await e.target.files[0].text())); location.reload(); } catch (x) { S.notice = x instanceof SyntaxError ? 'Ce fichier est illisible.' : x.message; bump(); } }} /></label>
        <button class="danger" onClick={() => (sure ? wipe() : setSure(true))}>{sure ? 'Confirmer : tout supprimer' : 'Tout supprimer'}</button></div></section>
    <p class="mut">Moteur : Stockfish 19 (version légère), licence GPL v3. Règles : chess.js. Ouvertures : lichess-org/chess-openings. Pièces : Colin M.L. Burnett (Standard), Maurizio Monge (Celtique, Royaume), Alexis Luengas (Gravées), RhosGFX (Jouet), neverRare (Rigolotes, CC BY 4.0).</p>
  </div>;
}

function App() {
  useStore();
  useEffect(() => { document.documentElement.dataset.theme = themeOf(S.settings); }, [S.settings.theme]);
  const key = ({ partie: 'parties', lecon: 'repertoire' })[route.page] || route.page, navRef = useSlide('[aria-current]', key + S.settings.theme);
  useEffect(() => { if (!S.notice) return; const t = setTimeout(() => { S.notice = null; bump(); }, 7000); return () => clearTimeout(t); }, [S.notice]);
    const Page = PAGES[route.page][2];
  return <><nav aria-label="Principal" ref={navRef}><span class="slide" /><div class="logo">Tempo</div>{Object.entries(PAGES).filter(([, v]) => v[0]).map(([k, [t, ic]]) => <button key={k} aria-current={key === k ? 'page' : undefined} aria-label={t} onClick={() => nav(k)}><MenuIcon n={ic} /><span>{t}</span></button>)}
    <button class="snd" aria-pressed={S.settings.sound !== false} aria-label="Sons" title={S.settings.sound !== false ? 'Couper les sons' : 'Activer les sons'} onClick={() => { setSettings({ sound: S.settings.sound === false }); sound('juste'); }}><Icon n={S.settings.sound !== false ? 'sound' : 'mute'} /><span>{S.settings.sound !== false ? 'Sons activés' : 'Sons coupés'}</span></button></nav>
    <div class="jobs" role="status">{S.jobs.map((j) => <div key={j.key}><p>{j.label}{j.added !== undefined ? ` : ${plural(j.added, 'réponse ajoutée', 'réponses ajoutées')}` : j.total ? ` (${j.done}/${j.total})` : j.done ? ` (${j.done})` : ''}</p>{j.total > 0 && <span class="track"><i style={{ width: (j.done / j.total) * 100 + '%' }} /></span>}{['scan', 'review', 'build', 'threats'].includes(j.key) && <button class="link" disabled={j.stop} onClick={() => { j.stop = true; bump(); }}>{j.stop ? 'Arrêt…' : 'Arrêter'}</button>}</div>)}</div>
    <main>{S.error && <p class="note err">{S.error}</p>}<Page key={route.k || 0} p={route.p} /></main>
    {S.notice && <div class="toast" role="status">{S.notice}</div>}</>;
}

// Sur téléphone, Tempo se comporte comme une app : pas de zoom à deux doigts, ni au double-clic à côté d'un bouton.
addEventListener('gesturestart', (e) => e.preventDefault());
let tap = 0;
document.addEventListener('touchend', (e) => { const fast = e.timeStamp - tap < 350; tap = e.timeStamp; if (fast && e.cancelable && !e.target.closest('button,a,input,select,textarea,label,summary')) e.preventDefault(); }, { passive: false });

init().then(async () => {
  document.documentElement.dataset.theme = themeOf(S.settings);
  render(<App />, document.getElementById('app'));
  await cloud.start(); // la progression des autres appareils d'abord
  if (await firstImport()) return;
  // Au lancement : récupère les nouvelles parties si la dernière visite date de plus de 10 minutes.
  if (!S.games.length) return;
  if (S.settings.chesscom?.trim() || S.settings.lichess?.trim()) { if (Date.now() - S.settings.lastSync > 6e5) await sync(); }
  resumeFill(); // « Compléter les trous » coupé en route : on reprend
  afterImport(); // reprend aussi une analyse interrompue
});
