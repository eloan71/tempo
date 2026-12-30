// Le programme du jour, d'une étape à l'autre : lancer une étape, et proposer la suivante quand elle est finie.
import { setSettings } from '../lib/store.js';
import { program } from '../lib/plan.js';
import { nav } from './bits.jsx';

export function startStep(x) {
  if (x.k === 'relire') return x.game ? nav('partie', { id: x.game, study: 1 }) : null;
  if (x.k === 'partie') { setSettings({ coach: true }); return nav('jouer'); }
  nav('entrainement', { go: 1, ...x.p, step: x.k, n: x.ok ? 5 : x.goal - x.done });
}
export function NextStep() {
  const x = program().find((s) => !s.ok);
  return x ? <button class="primary" onClick={() => startStep(x)}>{x.done ? 'Continuer' : 'Étape suivante'} : {x.t[0].toLowerCase() + x.t.slice(1)}</button>
    : <button class="primary" onClick={() => nav('coach')}>Programme du jour terminé</button>;
}
