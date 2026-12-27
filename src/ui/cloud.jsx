// Réglages > PC et téléphone : activer la synchro, montrer le code au téléphone, ou le scanner.
import { useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { C, REPO, link, unlink, syncNow, key } from '../lib/cloud.js';
import { S, sync, afterImport, useStore } from '../lib/store.js';

const NEW_REPO = `https://github.com/new?name=${REPO}&visibility=private&description=${encodeURIComponent('Ma progression Tempo')}`;
const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?name=Tempo&description=${encodeURIComponent('Synchro de Tempo')}&expires_in=none&contents=write`;
const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'à l\'instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `le ${new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`; };

function Qr({ text }) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return <svg class="qr" viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label="Code à scanner avec Tempo sur ton téléphone" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d={d} fill="#000" /></svg>;
}
// Lit le code dans une photo, à plusieurs tailles : une photo de téléphone est souvent trop grande pour être lue d'un coup.
async function readQr(file) {
  const { default: jsQR } = await import('jsqr'), img = new Image(), url = URL.createObjectURL(file);
  try {
    img.src = url; await img.decode();
    for (const max of [1000, 600, 1600, 400]) {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
      const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (r?.data) return r.data;
    }
  } finally { URL.revokeObjectURL(url); }
  throw new Error('Je ne vois pas le code sur la photo. Rapproche-toi, bien en face, sans reflet.');
}

export function Cloud() {
  useStore();
  const [text, setText] = useState(''), [err, setErr] = useState(null), [wait, setWait] = useState(false), [qr, setQr] = useState(false), [sure, setSure] = useState(false);
  const go = async (get) => {
    setErr(null); setWait(true);
    const empty = !S.games.some((g) => g.src !== 'tempo');
    try { await link(await get()); setText(''); if (empty && S.settings.chesscom && await sync()) afterImport(); } catch (x) { setErr(x.message); }
    setWait(false);
  };
  if (C.on) return <section class="form cloud"><h2>PC et téléphone</h2>
    <p role="status">{C.error ? <span class="down">{C.error}</span> : C.busy ? 'Synchronisation…' : <><strong class="up">Synchronisé</strong> {ago(C.last)}.</>}{C.devices.length ? ` Avec : ${C.devices.map((d) => `${d.name} (${ago(d.at)})`).join(', ')}.` : ' Aucun autre appareil pour l\'instant.'}</p>
    <div class="acts"><button class="primary" aria-expanded={qr} onClick={() => setQr(!qr)}>{qr ? 'Cacher le code' : 'Connecter un autre appareil'}</button><button disabled={C.busy} onClick={syncNow}>Synchroniser maintenant</button>
      <button class="ghost" onClick={() => (sure ? (setSure(false), setQr(false), unlink()) : setSure(true))}>{sure ? 'Confirmer : arrêter ici' : 'Arrêter sur cet appareil'}</button></div>
    {qr && <div class="pair"><Qr text={key()} /><div><p>Sur ton téléphone, ouvre Tempo, va dans <strong>Réglages</strong>, puis touche <strong>Scanner le code</strong>.</p><p class="mut">Ce code donne accès à ta progression : ne le montre pas en vidéo ni en capture.</p></div></div>}</section>;
  const phone = matchMedia('(pointer:coarse)').matches;
  const scan = <label class={'btn' + (phone ? ' primary' : '')}>{wait ? 'Connexion…' : 'Scanner le code'}<input type="file" accept="image/*" capture="environment" disabled={wait} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) go(() => readQr(f)); }} /></label>;
  return <section class="form cloud"><h2>PC et téléphone</h2>
    <p>Retrouve ta progression, ton répertoire et tes réglages sur tous tes appareils. C'est gratuit : tout est rangé dans un dépôt GitHub privé, à toi.</p>
    {err && <p class="note err" role="alert">{err}</p>}
    <p><strong>Déjà activé sur un autre appareil ?</strong> Là-bas : Réglages, « Connecter un autre appareil ». Ici, prends le code en photo.</p><div class="acts">{scan}</div>
    <details open={!phone}><summary>Première activation (à faire une fois, sur le PC)</summary><ol>
      <li><a href={NEW_REPO} target="_blank" rel="noreferrer">Crée le dépôt privé « {REPO} »</a> : tout est prérempli, clique sur « Create repository ».</li>
      <li><a href={NEW_KEY} target="_blank" rel="noreferrer">Crée la clé</a> : sous « Repository access », choisis « Only select repositories » puis « {REPO} ». Clique sur « Generate token », puis copie la clé.</li>
      <li>Colle la clé ici.</li></ol>
      <form onSubmit={(e) => { e.preventDefault(); go(async () => text); }}><label class="field">Clé GitHub<input type="password" autocomplete="off" spellcheck={false} value={text} placeholder="github_pat_…" onInput={(e) => setText(e.target.value)} /></label><div class="acts"><button class="primary" disabled={wait || !text.trim()}>{wait ? 'Connexion…' : 'Activer la synchro'}</button></div></form></details></section>;
}
