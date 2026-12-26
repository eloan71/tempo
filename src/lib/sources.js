// Import des parties : chess.com, Lichess et fichiers PGN.
import { parsePgn, mainline } from './chess.js';

const DRAW = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

async function get(url, opt) {
  for (let i = 0; ; i++) {
    let r;
    try { r = await fetch(url, opt); } catch { r = null; }
    if (r?.ok) return r;
    if (r?.status === 404) throw new Error('Ce pseudo est introuvable. Vérifie l\'orthographe.');
    if (i === 3) throw new Error(r ? `Le site a répondu par une erreur (${r.status}). Réessaie dans quelques minutes.` : 'Impossible de joindre le site. Vérifie ta connexion, puis réessaie.');
    await new Promise((ok) => setTimeout(ok, r?.status === 429 ? 5000 * (i + 1) : 1200)); // on patiente si le site nous freine
  }
}

const classOf = (tc) => {
  const [b, inc] = String(tc).split('+').map(Number);
  if (String(tc).includes('/')) return 'daily';
  const t = b + 40 * (inc || 0);
  return !t ? 'rapid' : t < 180 ? 'bullet' : t < 480 ? 'blitz' : t < 1800 ? 'rapid' : 'classical';
};

export async function chesscom(user, { max, since = 0, onProgress }) {
  const u = encodeURIComponent(user.trim().toLowerCase());
  const { archives } = await (await get(`https://api.chess.com/pub/player/${u}/games/archives`)).json();
  const out = [];
  // Un mois à la fois, du plus récent au plus ancien : c'est ce que demande chess.com.
  for (const url of [...archives].reverse()) {
    const [y, m] = url.split('/').slice(-2).map(Number);
    if (Date.UTC(y, m, 1) < since || out.length >= max) break;
    const { games } = await (await get(url)).json();
    for (const g of [...games].reverse()) {
      if (g.rules !== 'chess' || !g.pgn || g.end_time * 1000 <= since) continue;
      const p = parsePgn(g.pgn)[0];
      if (!p || p.headers.SetUp === '1') continue;
      const c = g.white.username.toLowerCase() === user.trim().toLowerCase() ? 'w' : 'b';
      const me = c === 'w' ? g.white : g.black, op = c === 'w' ? g.black : g.white;
      out.push({
        id: 'cc:' + (g.uuid || g.url), src: 'chess.com', url: g.url, date: g.end_time * 1000, color: c,
        me: me.username, opp: op.username, myR: me.rating, opR: op.rating,
        res: me.result === 'win' ? 'w' : DRAW.has(me.result) ? 'd' : 'l',
        tc: g.time_control, cls: g.time_class || classOf(g.time_control), sans: mainline(p.root),
      });
      if (out.length >= max) break;
    }
    onProgress?.(out.length);
  }
  return out;
}

export async function lichess(user, { max, since = 0, onProgress }) {
  const q = new URLSearchParams({ moves: 'true', ...(Number.isFinite(max) && { max }), ...(since && { since: since + 1 }) });
  const r = await get(`https://lichess.org/api/games/user/${encodeURIComponent(user.trim())}?${q}`, { headers: { Accept: 'application/x-ndjson' } });
  const out = [];
  for (const l of (await r.text()).split('\n')) {
    if (!l.trim()) continue;
    const g = JSON.parse(l);
    if (g.variant !== 'standard' || !g.moves || g.initialFen) continue;
    const c = g.players.white.user?.name.toLowerCase() === user.trim().toLowerCase() ? 'w' : 'b';
    const side = c === 'w' ? 'white' : 'black', other = c === 'w' ? 'black' : 'white';
    out.push({
      id: 'li:' + g.id, src: 'Lichess', url: `https://lichess.org/${g.id}`, date: g.lastMoveAt || g.createdAt, color: c,
      me: g.players[side].user.name, opp: g.players[other].user?.name || (g.players[other].aiLevel ? `Stockfish niveau ${g.players[other].aiLevel}` : 'Anonyme'),
      myR: g.players[side].rating, opR: g.players[other].rating, res: !g.winner ? 'd' : g.winner === side ? 'w' : 'l',
      tc: g.clock ? `${g.clock.initial}+${g.clock.increment}` : '-', cls: g.speed === 'ultraBullet' ? 'bullet' : g.speed === 'correspondence' ? 'daily' : g.speed,
      sans: g.moves.split(' '),
    });
  }
  onProgress?.(out.length);
  return out;
}

const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i); return (h >>> 0).toString(36); };

export function fromPgn(text, name) {
  const n = name.trim().toLowerCase();
  const out = [];
  for (const { headers: h, root } of parsePgn(text)) {
    const c = h.White?.toLowerCase() === n ? 'w' : h.Black?.toLowerCase() === n ? 'b' : null;
    if (!c || h.FEN) continue;
    const sans = mainline(root);
    const win = h.Result === '1-0' ? 'w' : h.Result === '0-1' ? 'b' : null;
    const d = Date.parse((h.UTCDate || h.Date || '').replace(/\./g, '-') + (h.UTCTime ? `T${h.UTCTime}Z` : ''));
    out.push({
      id: 'pgn:' + hash([h.White, h.Black, h.UTCDate || h.Date, h.UTCTime, h.Round, sans.join(' ')].join('|')), src: 'PGN', url: /^https:/.test(h.Link || h.Site) ? h.Link || h.Site : null,
      date: d || 0, color: c, me: c === 'w' ? h.White : h.Black, opp: (c === 'w' ? h.Black : h.White) || '?',
      myR: +(c === 'w' ? h.WhiteElo : h.BlackElo) || null, opR: +(c === 'w' ? h.BlackElo : h.WhiteElo) || null,
      res: !win ? 'd' : win === c ? 'w' : 'l', tc: h.TimeControl || '-', cls: classOf(h.TimeControl || '-'), sans,
    });
  }
  return out;
}
