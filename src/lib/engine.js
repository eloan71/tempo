// Stockfish 19 tourne dans des "workers" : des processus séparés du navigateur,
// pour que l'interface reste fluide pendant les calculs.
import sfJs from '../../assets/stockfish-19-lite-single.js?text';
import sfWasm from '../../assets/stockfish-19-lite-single.wasm?b64';

let url;
function workerUrl() {
  // Le moteur est intégré au fichier HTML : quand il demande son .wasm, on lui donne la copie intégrée.
  url ||= URL.createObjectURL(new Blob([
    `const B=Uint8Array.from(atob("${sfWasm}"),c=>c.charCodeAt(0));` +
    `self.fetch=()=>Promise.resolve(new Response(B,{headers:{'Content-Type':'application/wasm'}}));\n`, sfJs,
  ], { type: 'text/javascript' }));
  return url;
}

class Engine {
  constructor() {
    this.w = new Worker(workerUrl());
    this.job = null;
    this.ready = new Promise((ok, ko) => { this.ok = ok; this.ko = ko; });
    this.w.onmessage = (e) => this.read(String(e.data));
    this.w.onerror = (e) => { const x = new Error('Stockfish ne démarre pas : ' + (e.message || 'erreur inconnue')); this.ko(x); this.job?.ko(x); this.job = null; };
    this.w.postMessage('uci');
    this.w.postMessage('setoption name Hash value 32');
    this.w.postMessage('isready');
  }
  read(l) {
    if (l === 'readyok') return this.ok();
    const j = this.job;
    if (!j) return;
    if (l.startsWith('info ') && l.includes(' score ') && !/bound/.test(l)) {
      const d = +/ depth (\d+)/.exec(l)[1];
      const i = +(/ multipv (\d+)/.exec(l)?.[1] || 1);
      const s = / score (cp|mate) (-?\d+)/.exec(l);
      const pv = / pv (.+)$/.exec(l)?.[1].trim().split(' ') || [];
      j.lines[i - 1] = { uci: pv[0], s: { [s[1]]: +s[2] }, pv: pv.slice(0, 12) };
      j.depth = d;
      j.onInfo?.({ depth: d, lines: j.lines.filter(Boolean) });
    } else if (l.startsWith('bestmove')) {
      this.job = null;
      j.ok({ depth: j.depth, lines: j.lines.filter(Boolean), best: l.split(' ')[1] });
    }
  }
  async go({ fen, depth, movetime, multipv = 1, searchmoves, skill = 20, onInfo }) {
    // Avec un temps limite, un moteur muet est arrêté pour de bon : la file en relance un neuf.
    const late = (ms, ko) => movetime && setTimeout(() => { this.w.terminate(); this.job = null; ko(new Error('Stockfish ne répond plus')); }, ms);
    await new Promise((ok, ko) => { const t = late(8000, ko); this.ready.then(ok, ko).finally(() => clearTimeout(t)); });
    return new Promise((yes, no) => {
      const t = late(movetime + 2500, (x) => no(x)), ok = (r) => { clearTimeout(t); yes(r); }, ko = (x) => { clearTimeout(t); no(x); };
      this.job = { ok, ko, onInfo, lines: [], depth: 0 };
      this.w.postMessage(`setoption name Skill Level value ${skill}`);
      this.w.postMessage(`setoption name MultiPV value ${multipv}`);
      this.w.postMessage(`position fen ${fen}`);
      this.w.postMessage('go' + (depth ? ` depth ${depth}` : '') + (movetime ? ` movetime ${movetime}` : '') + (searchmoves ? ` searchmoves ${searchmoves.join(' ')}` : ''));
    });
  }
  stop() { if (this.job) this.w.postMessage('stop'); }
}

// File d'attente partagée par plusieurs moteurs.
class Pool {
  constructor(size, latest) { this.latest = latest; this.size = size; this.free = []; this.made = 0; this.queue = []; }
  run(job) { return new Promise((ok, ko) => { this.queue.push({ job, ok, ko }); this.pump(); }); }
  first(job) { const k = this.queue.findIndex((q) => q.job === job); if (k >= 0) this.queue.push(...this.queue.splice(k, 1)); } // redemandée : elle repasse devant
  pump() {
    while (this.queue.length && (this.free.length || this.made < this.size)) {
      const e = this.free.pop() || (this.made++, new Engine());
      const { job, ok, ko } = this.latest ? this.queue.pop() : this.queue.shift();
      e.go(job).then((r) => { this.free.push(e); ok(r); }, (x) => { this.made--; ko(x); }).finally(() => this.pump());
    }
  }
}

export const cores = navigator.hardwareConcurrency || 4;
export const background = new Pool(Math.max(1, Math.min(6, Math.floor(cores / 2))));
// Un moteur réservé à ce que tu regardes à l'écran, pour ne jamais attendre l'analyse de fond.
export const instant = new Pool(1, true); // la dernière position affichée passe en premier
// Le bot a le sien : il n'attend jamais la fin d'une analyse demandée ailleurs dans l'app.
export const rival = new Pool(1);

// Analyse en direct : chaque nouvelle position interrompt la précédente.
let live, token = 0;
export async function watch(fen, onInfo, { depth = 20, multipv = 3 } = {}) {
  const t = ++token;
  live ||= new Engine();
  live.stop();
  live.chain = (live.chain || Promise.resolve()).catch(() => {}).then(() => (t === token ? live.go({ fen, depth, multipv, onInfo: (i) => t === token && onInfo(i) }) : null));
  return live.chain;
}
export function unwatch() { token++; live?.stop(); }
