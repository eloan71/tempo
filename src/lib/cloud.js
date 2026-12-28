// Synchronisation entre tes appareils, par un dépôt GitHub privé à toi.
// Chaque appareil écrit seulement son propre fichier et lit celui des autres : deux appareils ne s'écrasent jamais.
// Pour chaque élément (carte, position du répertoire, réglage), la modification la plus récente gagne.
import * as db from './db.js';
import { S, bump, exportState, mergeState, onTouch, firstImport } from './store.js';

export const REPO = 'tempo-donnees';
const API = 'https://api.github.com';
export const C = { on: false, busy: false, error: null, last: 0, devices: [] };
let cfg = null; // { token, login, dev, name, since }
let sent = null; // dernier contenu envoyé
const seen = {}; // fichier → version déjà lue

const fail = (msg, code) => Object.assign(new Error(msg), { code });
async function api(path, { method = 'GET', body, raw, token = cfg?.token } = {}) {
  let r;
  try {
    r = await fetch(API + path, { method, cache: 'no-store', signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  } catch { throw fail('Pas de connexion à GitHub. Tempo réessaiera tout seul.', 'net'); }
  if (r.ok) return raw ? r.text() : r.json();
  if (r.status === 401) throw fail('GitHub refuse la clé : elle est fausse, supprimée ou expirée. Crées-en une nouvelle.', 401);
  if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw fail('GitHub demande une pause. Tempo réessaiera plus tard.', 'net');
  if (r.status === 403) throw fail(`La clé n'a pas le droit d'écrire dans « ${REPO} ». Recrée-la avec « Contents : Read and write ».`, 403);
  throw fail(`GitHub a répondu une erreur (${r.status}).`, r.status);
}
const b64 = (s) => { const u = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < u.length; i += 32768) o += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(o); };
const dir = () => `/repos/${cfg.login}/${REPO}/contents/`;
const mine = () => `appareil-${cfg.dev}.json`;

async function list() {
  try { return (await api(dir())).filter((f) => /^appareil-[a-z0-9]+\.json$/.test(f.name)); } catch (x) { if (x.code === 404) return []; throw x; } // dépôt encore vide
}
async function round() {
  const files = await list();
  for (const f of files) {
    if (f.name === mine() ? sent !== null : seen[f.name] === f.sha) continue;
    let d;
    try { d = JSON.parse(await api(dir() + f.name, { raw: true })); } catch (x) { if (x instanceof SyntaxError) continue; throw x; }
    if (d?.app !== 'tempo-synchro') continue;
    if (d.v > 1) throw fail('Un de tes appareils a une version plus récente de Tempo. Recharge celui-ci.', 'old');
    // Mon propre fichier : s'il contient déjà tout, inutile de le renvoyer.
    if (f.name === mine()) sent = JSON.stringify({ settings: d.settings, log: d.log, rep: d.rep, lessons: d.lessons, cards: d.cards, games: d.games });
    await mergeState(d, f.name === mine());
    seen[f.name] = f.sha;
    if (f.name !== mine()) C.devices = [...C.devices.filter((x) => x.dev !== d.dev), { dev: d.dev, name: d.name, at: d.at }];
  }
  const state = exportState(), text = JSON.stringify(state);
  if (text === sent) return;
  // Une ligne par élément : GitHub ne garde alors que les différences d'une version à l'autre.
  const body = JSON.stringify({ app: 'tempo-synchro', v: 1, dev: cfg.dev, name: cfg.name, since: cfg.since, at: Date.now(), ...state }, null, 1).replace(/\n {3,}/g, '');
  await api(dir() + mine(), { method: 'PUT', body: { message: 'Synchro Tempo', content: b64(body), sha: files.find((f) => f.name === mine())?.sha } });
  sent = text;
}

let timer, again = false;
export async function syncNow() {
  if (!cfg) return;
  if (C.busy) { again = true; return; }
  clearTimeout(timer); timer = null; C.busy = true; bump();
  try {
    for (let k = 0; ; k++) {
      // Deux appareils qui écrivent au même instant : GitHub en refuse un, qui relit puis recommence.
      try { await round(); break; } catch (x) { if (![409, 422].includes(x.code) || k >= 4) throw x; await new Promise((r) => setTimeout(r, 300 * 2 ** k * (1 + Math.random()))); }
    }
    C.error = null; C.last = Date.now();
    firstImport(); // le pseudo vient peut-être d'arriver
  } catch (x) { C.error = x.message; if (x.code === 'net') later(6e4); else if (!x.code) console.error(x); }
  C.busy = false; bump();
  if (again) { again = false; later(2000); }
}
const later = (ms) => { clearTimeout(timer); timer = setTimeout(syncNow, ms); };

const NAME = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Téléphone' : 'PC');
export async function link(token) {
  token = token.trim();
  if (!/^(github_pat_|ghp_)\w{20,}$/.test(token)) throw fail('Ce n\'est pas une clé GitHub : elle commence par « github_pat_ ».');
  const { login } = await api('/user', { token });
  let r;
  try { r = await api(`/repos/${login}/${REPO}`, { token }); } catch (x) { throw x.code === 404 ? fail(`Le dépôt « ${REPO} » n'existe pas, ou la clé n'y a pas accès. Vérifie l'étape 1, et le choix du dépôt à l'étape 2.`) : x; }
  if (!r.private) throw fail(`Le dépôt « ${REPO} » est public : tout le monde verrait tes données. Passe-le en privé, puis recommence.`);
  cfg = { id: 'sync', token, login, dev: Math.random().toString(36).slice(2, 10), name: NAME(), since: new Date().toLocaleDateString('sv') };
  S.since = cfg.since; sent = null; for (const k in seen) delete seen[k];
  C.devices = []; C.on = true;
  await syncNow();
  if (C.error) { const m = C.error; cfg = null; S.since = null; C.on = false; C.error = null; bump(); throw fail(m); }
  await db.put('kv', cfg);
}
export async function unlink() { cfg = null; clearTimeout(timer); C.on = false; C.error = null; C.devices = []; await db.del('kv', 'sync'); bump(); }
export const key = () => cfg?.token;

export async function start() {
  cfg = (await db.all('kv')).find((x) => x.id === 'sync') || null;
  // Une tâche de fond qui finit (true) ne repousse pas un envoi déjà prévu : sinon une série de tâches le retarderait sans cesse.
  onTouch((job) => cfg && !(job && timer) && later(8000));
  addEventListener('online', syncNow);
  // On lit au retour dans l'app, et on envoie dès qu'on la quitte.
  document.addEventListener('visibilitychange', () => { if (document.hidden || Date.now() - C.last > 3e4) syncNow(); });
  if (!cfg) return;
  C.on = true; S.since = cfg.since;
  await syncNow();
}
