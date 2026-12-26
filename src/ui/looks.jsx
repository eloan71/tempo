// Rubrique Thèmes des réglages : chaque carte est affichée dans son propre style, un clic l'applique.
import { useStore, S, setSettings } from '../lib/store.js';
import { THEMES, BOARDS, PIECES, themeOf, boardOf, piecesOf } from '../lib/looks.js';
import { reveal, sound } from '../lib/fx.js';
import SETS from '../pieces.js';
import { Board, Mini } from './board.jsx';
import { Icon } from './bits.jsx';
import { useState } from 'preact/hooks';
import { play } from '../lib/chess.js';

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
export function Looks() {
  useStore();
  const s = S.settings, cur = themeOf(s), b = boardOf(s), pc = piecesOf(s);
  const [fen, setFen] = useState(FEN);
  const theme = (e, k) => reveal(e, () => { document.documentElement.dataset.theme = k; setSettings({ theme: k, board: 'auto', pieces: 'auto' }); });
  return <>
    <div class="looks">{Object.entries(THEMES).map(([k, t]) => <button key={k} class="look" data-theme={k} aria-pressed={k === cur} onClick={(e) => theme(e, k)}>
      <Mini fen={FEN} board={t.board} pieces={t.pieces} uci="f8c5" /><span class="lt1"><strong>{t.name}</strong><span class="mut">{t.text}</span><span class="fake">{k === cur ? <><Icon n="check" /> Actif</> : 'Essayer'}</span></span></button>)}</div>
    <section><h2>Ton mélange</h2><p class="mut">Garde le thème et change seulement l'échiquier ou les pièces. L'échiquier de droite est jouable.</p>
      <div class="mix"><div class="picks">
        <h3>Échiquier</h3><div class="opts">{Object.entries(BOARDS).map(([k, n]) => <button key={k} class="opt" aria-pressed={k === b} onClick={() => { setSettings({ board: k }); sound('coup'); }}><span class="sw" data-board={k}><i /><i /><i /><i /></span>{n}</button>)}</div>
        <h3>Pièces</h3><div class="opts">{Object.entries(PIECES).map(([k, n]) => <button key={k} class="opt" aria-pressed={k === pc} onClick={() => { setSettings({ pieces: k }); sound('coup'); }}><span class="pv"><img src={SETS[k].wN} alt="" /><img src={SETS[k].bQ} alt="" /></span>{n}</button>)}</div>
        {(s.board !== 'auto' || s.pieces !== 'auto') && <button onClick={() => setSettings({ board: 'auto', pieces: 'auto' })}>Revenir à l'ensemble d'origine</button>}
      </div><Board fen={fen} onMove={(u) => setFen(play(fen, u).fen)} /></div></section>
  </>;
}
