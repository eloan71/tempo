// Petite couche au-dessus d'IndexedDB : la base de données intégrée au navigateur.
// Tout reste sur ton appareil, sauf si tu actives la synchro (cloud.js).
const STORES = ['games', 'evals', 'cards', 'reviews', 'kv'];
let dbp;

function open() {
  dbp ||= new Promise((ok, ko) => {
    const r = indexedDB.open('tempo-echecs', 1);
    r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((ok, ko) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => ok(out?.result);
    t.onerror = t.onabort = () => ko(t.error);
  });
}

export const all = (s) => tx(s, 'readonly', (o) => o.getAll());
export const put = (s, v) => tx(s, 'readwrite', (o) => { for (const x of [].concat(v)) o.put(x); });
export const del = (s, id) => tx(s, 'readwrite', (o) => { for (const x of [].concat(id)) o.delete(x); });
export const clear = (s) => tx(s, 'readwrite', (o) => { o.clear(); });

export async function dump() {
  const out = { app: 'tempo-echecs', version: 1, date: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  out.kv = out.kv.filter((x) => x.id !== 'sync'); // la clé GitHub ne sort jamais dans une sauvegarde
  return out;
}

export async function restore(data) {
  if (data?.app !== 'tempo-echecs') throw new Error("Ce fichier n'est pas une sauvegarde Tempo.");
  for (const s of STORES) if (data[s] !== undefined && !Array.isArray(data[s])) throw new Error('Sauvegarde abîmée : rien n\'a été modifié.');
  // Une seule transaction pour tout : si un élément est abîmé, le navigateur annule et tes données actuelles restent.
  const db = await open(), sync = (await all('kv')).filter((x) => x.id === 'sync').map((x) => ({ ...x, since: new Date().toLocaleDateString('sv') }));
  if (data.kv) data = { ...data, kv: [...data.kv.filter((x) => x.id !== 'sync'), ...sync] };
  await new Promise((ok, ko) => {
    const t = db.transaction(STORES, 'readwrite');
    t.oncomplete = ok;
    t.onerror = t.onabort = () => ko(new Error('Sauvegarde abîmée : rien n\'a été modifié.'));
    try { for (const s of STORES) { const o = t.objectStore(s); o.clear(); for (const x of data[s] || []) o.put(x); } } catch { t.abort(); }
  });
}
