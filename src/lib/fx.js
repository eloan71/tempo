// Sons (fabriqués à la volée, aucun fichier) et confettis.
import { S } from './store.js';
let ctx;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tone(f, at, len, vol, type = 'sine', to = f) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
function knock(at, vol, freq) { // bruit filtré : une pièce posée sur du bois
  const n = ctx.sampleRate * 0.05, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 6;
  const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = b; q.type = 'bandpass'; q.frequency.value = freq; q.Q.value = 1.2; g.gain.value = vol;
  s.connect(q).connect(g).connect(ctx.destination); s.start(ctx.currentTime + at);
}
const SOUNDS = {
  coup: () => { knock(0, 0.7, 900); tone(190, 0, 0.07, 0.12, 'sine', 120); },
  prise: () => { knock(0, 0.9, 1500); knock(0.045, 0.7, 700); tone(150, 0.04, 0.09, 0.16, 'sine', 90); },
  echec: () => { knock(0, 0.7, 1100); tone(620, 0.03, 0.16, 0.06, 'triangle'); },
  juste: () => { tone(523, 0, 0.14, 0.07, 'triangle'); tone(784, 0.09, 0.24, 0.07, 'triangle'); },
  faux: () => tone(210, 0, 0.22, 0.09, 'triangle', 140),
  bravo: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.32, 0.06, 'triangle')),
};
export function sound(name) {
  if (S.settings.sound === false) return;
  try { ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); SOUNDS[name](); } catch { /* pas de son disponible */ }
}

export function confetti() {
  if (still()) return;
  const box = document.createElement('div'); box.className = 'confetti'; document.body.append(box);
  const css = getComputedStyle(document.documentElement), cols = ['--acc', '--pop', '--w', '--ink'].map((v) => css.getPropertyValue(v));
  for (let i = 0; i < 46; i++) {
    const e = document.createElement('i'); e.style.background = cols[i % 4]; if (i % 3 === 0) e.style.borderRadius = '50%'; box.append(e);
    const a = (Math.random() - 0.5) * 2.4, v = 180 + Math.random() * 340, x = Math.sin(a) * v, y = -Math.cos(a) * v;
    e.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${x}px,${y}px) rotate(${x}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.4,0,.8,.6)' }, { transform: `translate(${x * 1.5}px,${y + 620}px) rotate(${x * 3}deg)`, opacity: 0 }], { duration: 1500 + Math.random() * 700, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' });
  }
  setTimeout(() => box.remove(), 2400);
}

// Change de thème avec un cercle qui s'ouvre depuis le clic.
export function reveal(e, change) {
  if (!document.startViewTransition || still()) return change();
  const x = e?.clientX || innerWidth / 2, y = e?.clientY || innerHeight / 2, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.classList.add('switching');
  const t = document.startViewTransition(async () => { change(); await new Promise((ok) => setTimeout(ok, 30)); });
  t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 480, easing: 'cubic-bezier(.77,0,.175,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  t.finished.finally(() => document.documentElement.classList.remove('switching'));
}
