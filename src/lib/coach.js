// Le coach des parties coachées : après chaque coup adverse, ce qu'un joueur devrait se demander ici.
// Il pose la bonne question avant de donner la réponse. Les faits viennent de Stockfish et de l'échiquier ; aucun moteur n'est lancé ici.
import { Chess, play, turnOf, fmt, pvToSan } from './chess.js';
import { whyGood, whyBad, hanging, withTurn, MAT } from './explain.js';
import { win } from './score.js';
import { five } from './cinq.js';

const NOM = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' }, fem = (t) => 'rq'.includes(t);
const ton = (t) => `${fem(t) ? 'ta' : 'ton'} ${NOM[t]}`, son = (t) => `${fem(t) ? 'sa' : 'son'} ${NOM[t]}`;
const other = (c) => (c === 'w' ? 'b' : 'w'), up = (t) => t[0].toUpperCase() + t.slice(1), low = (t) => t[0].toLowerCase() + t.slice(1);
const ou = (l) => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} ou ${l.at(-1)}`), et = (l) => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} et ${l.at(-1)}`);
const moveOf = (fen, u) => { try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return null; } };
const all = (c, color, types) => c.board().flat().filter((q) => q && q.color === color && types.includes(q.type));
const cp = (s) => (s.mate === undefined ? s.cp : s.mate > 0 ? 1e4 : -1e4);

// Les explications d'explain.js sont écrites pour toi : ici, c'est lui qui joue.
const theirs = (t) => t.replace('la dame adverse', 'ta dame').replace(/une? (pion|cavalier|fou|tour) mal défendue?/g, (_, x) => (x === 'tour' ? 'ta tour' : `ton ${x}`)).replace("ton roi à l'abri et active ta tour", "son roi à l'abri et active sa tour");
// Ce que l'adversaire ferait si c'était encore à lui. Une menace doit gagner quelque chose de concret.
export function dangerOf(fen, color, best, a) {
  if (!a || best?.s.mate > 0) return null;
  const f = withTurn(fen, other(color)), m = moveOf(f, a.uci); if (!m) return null;
  const g = whyGood(f, a.uci, undefined, a.pv), sum = cp(a.s) + cp(best.s), base = { uci: a.uci, san: m.san, text: theirs(g.text) }, h = m.captured && hanging(fen, color).find((x) => x.sq === m.to);
  if (a.s.mate > 0 && a.s.mate <= 3) return { ...base, kind: 'mat', n: a.s.mate, text: a.s.mate === 1 ? 'C\'est mat.' : `Et le mat suit en ${a.s.mate} coups.` };
  if (h && sum >= 110) return { ...base, kind: 'prise', name: up(ton(m.captured)), type: m.captured, sq: m.to, by: m.piece, from: m.from, ways: waysOut(fen, color, m) };
  if (sum >= 150 && g.tag === 'fourchette') return { ...base, kind: 'double' };
  if (sum >= 150 && g.tag === 'tactique' && /[x+]/.test(m.san)) return { ...base, kind: 'suite' };
  return null;
}
// Les façons de sauver la pièce attaquée, essayées une par une sur l'échiquier.
function waysOut(fen, color, hit) {
  const out = {};
  for (const x of new Chess(fen).moves({ verbose: true })) {
    const at = x.from === hit.to ? x.to : hit.to, h = hanging(x.after, color); if (h.some((q) => (q.sq === at || q.gain >= 3) && q.gain > (x.captured ? { p: 1, n: 3, b: 3, r: 5, q: 9 }[x.captured] : 0))) continue;
    const k = x.to === hit.from ? 'prendre' : x.from === hit.to ? 'bouger' : 'defendre';
    (out[k] ||= new Set()).add(x.from + x.to);
  }
  return out;
}

// Ce que tu peux gagner tout de suite.
export function chanceOf(fen, best, prev) {
  if (!best) return null;
  const m = moveOf(fen, best.uci), g = whyGood(fen, best.uci, best.s, best.pv), base = { uci: best.uci, text: g.text };
  if (best.s.mate > 0 && best.s.mate <= 6) return { ...base, kind: 'mat', n: best.s.mate };
  if (m.captured && prev?.uci.slice(2, 4) === m.to && moveOf(prev.before, prev.uci)?.captured) return { ...base, kind: 'reprise', type: m.captured, sq: m.to };
  if (g.tag === 'capture') return { ...base, kind: 'prise', type: m.captured, sq: m.to };
  if (g.tag === 'fourchette') return { ...base, kind: 'double' };
  if (g.tag === 'tactique' && best.s.cp > -300) return { ...base, kind: 'suite' };
  return null;
}

// Quand rien ne presse : le plan, d'après le type de coup que Stockfish préfère et l'état de l'échiquier.
const zone = (c, k) => { const o = [], f = k.charCodeAt(0), r = +k[1]; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) if (f + x > 96 && f + x < 105 && r + y > 0 && r + y < 9) o.push(String.fromCharCode(f + x) + (r + y)); return o; };
const aims = (fen, me) => { const c = new Chess(fen), k = all(c, other(me), ['k'])[0].square; return new Set(zone(c, k).flatMap((q) => c.attackers(q, me)).filter((q) => c.get(q).type !== 'p' && c.get(q).type !== 'k')).size; };
const passed = (c, me) => all(c, me, ['p']).filter((q) => { const f = q.square.charCodeAt(0), r = +q.square[1]; return !all(c, other(me), ['p']).some((e) => Math.abs(e.square.charCodeAt(0) - f) < 2 && (me === 'w' ? +e.square[1] > r : +e.square[1] < r)); });
export const endgame = (fen) => fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length <= 6;
export function planOf(fen, color, best, ply) {
  const c = new Chess(fen), m = moveOf(fen, best.uci), home = color === 'w' ? '1' : '8', end = endgame(fen), lead = MAT(fen, color), alt = Math.floor(ply / 2) % 2, two = (a, b) => (alt ? b : a);
  const raw = all(c, color, ['n']).filter((q) => /[bg]/.test(q.square[0]) && q.square[1] === home).concat(all(c, color, ['b']).filter((q) => /[cf]/.test(q.square[0]) && q.square[1] === home));
  const king = all(c, color, ['k'])[0].square, rights = (color === 'w' ? /[KQ]/ : /[kq]/).test(fen.split(' ')[2]), after = new Chess(m.after), P = (k, t, text) => ({ k, t, text });
  if (/^O-O/.test(m.san)) return P('roque', 'Ton roi est encore au centre', two('Avant d\'attaquer, demande-toi où il sera en sécurité. Les colonnes du centre finissent toujours par s\'ouvrir.', 'Tes pièces sont assez sorties pour t\'occuper de lui. Quel côté est le mieux protégé par tes pions ?'));
  if (m.captured) return lead >= 3 && m.captured !== 'p' ? P('echange', 'Tu as plus de pièces que lui', `Tu as ${lead} points d'avance. Chaque échange à égalité te rapproche de la victoire. Lequel est possible ?`) : P('echange', 'Un échange est possible', 'Compte les attaquants et les défenseurs. Puis demande-toi quelle pièce est la plus utile : la tienne ou la sienne ?');
  if (raw.some((q) => q.square === m.from)) return P('sortir', raw.length > 1 ? `${raw.length} de tes pièces dorment encore` : 'Ta dernière pièce à sortir', two('Laquelle n\'a encore rien fait ? Donne-lui une case d\'où elle regarde le centre.', 'Au début, sortir une nouvelle pièce vaut mieux que rejouer la même. Trouve-lui une case où on ne pourra pas la chasser.'));
  if (m.piece === 'k' && end) return P('roi-actif', 'En finale, le roi devient fort', 'Il y a peu de pièces, il ne risque plus grand-chose. Vers quels pions doit-il marcher ?');
  if (m.piece === 'k') return P('roi-abri', 'Mets ton roi en sécurité', 'Regarde les colonnes et les diagonales ouvertes vers lui. Quelle case le met à l\'abri des échecs ?');
  if (m.piece === 'p' && passed(c, color).some((q) => q.square === m.from)) return P('passe', `Ton pion ${m.from} est passé`, 'Aucun pion adverse ne peut plus l\'arrêter. Peut-il avancer maintenant, ou faut-il d\'abord le soutenir ?');
  if (aims(m.after, color) > aims(fen, color) && aims(m.after, color) >= 2) return P('attaque', 'Regarde son roi', two('Compte tes pièces qui le visent, puis ses défenseurs. Il faut être plus nombreux : qui peut venir aider ?', 'Il faut au moins deux ou trois pièces pour attaquer un roi. Laquelle des tiennes peut rejoindre l\'attaque ?'));
  if (m.piece === 'p' && /[cdef][3-6]/.test(m.to) && ply < 30) return P('centre', 'Le centre se joue maintenant', two('Celui qui tient e4, d4, e5 et d5 a des pièces plus libres. As-tu un coup de pion qui y gagne de la place ?', 'Un pion bien soutenu au centre gêne toutes ses pièces. Lequel peux-tu avancer ou défendre ?'));
  if (m.piece === 'p' && after.moves && all(c, other(color), ['n', 'b', 'r', 'q']).some((q) => after.attackers(q.square, color).includes(m.to))) return P('chasser', 'Une de ses pièces peut être chassée', 'Un pion qui attaque une pièce fait gagner du temps : il doit bouger, toi tu avances. Où est-ce possible ?');
  if (m.piece === 'p') return P('pion', 'Un coup de pion utile', 'Un pion ne recule jamais. Veux-tu gagner de la place, gêner une de ses pièces, ou donner une sortie à ton roi ?');
  if (m.piece === 'r' && !all(c, color, ['p']).some((q) => q.square[0] === m.to[0])) return P('colonne', 'Une colonne est ouverte', 'Une tour derrière ses propres pions ne sert à rien. Sur quelle colonne pourrait-elle entrer chez lui ?');
  if (rights && king[0] === 'e' && !end && raw.length) return P('roque-prep', 'Prépare ton roque', 'Ton roi est encore au centre. Qu\'est-ce qui t\'empêche de roquer, et comment le régler ?');
  if (lead >= 3) return P('avance', 'Tu es devant, joue simple', `Tu as ${lead} points d'avance. Pas besoin de forcer : protège tout, puis cherche des échanges.`);
  return P('piece', two('Rien ne presse', 'Position calme'), two('C\'est le moment d\'améliorer. Quelle est ta pièce la moins utile, et où serait-elle mieux ?', 'Demande-toi ce que lui aimerait faire. Puis donne une meilleure case à une de tes pièces.'));
}

// La stratégie : ce qui joue pour toi et contre toi, et quoi en faire. Les notes sont celles de la barre 5 couleurs.
const FORT = { roi: ['ton roi est plus en sécurité que le sien', 'ouvre des lignes vers lui'], pions: ['tes pions sont meilleurs', 'vise la finale : les échanges te vont bien'], espace: ['tu as plus de place', 'garde tes pièces, ne le laisse pas en échanger'], activite: ['tes pièces sont plus actives', 'joue vite des coups qui menacent, avant qu\'il se réorganise'] };
const FAIBLE = { roi: ['ton roi est plus exposé que le sien', 'n\'ouvre pas de ligne devant lui, et échanger les dames t\'aiderait'], pions: ['tes pions sont plus fragiles', 'garde des pièces pour les compenser'], espace: ['tu manques de place', 'échange une pièce ou deux pour respirer'], activite: ['tes pièces sont moins actives', 'améliore la plus mauvaise avant d\'attaquer'] };
export function strategyOf(fen, color) {
  const n = five(fen), k = color === 'w' ? 1 : -1, L = Object.keys(FORT).map((q) => [q, n[q] * k]).sort((a, b) => b[1] - a[1]), a = L[0], z = L.at(-1), lead = MAT(fen, color);
  const out = [];
  if (Math.abs(lead) >= 2) out.push(lead > 0 ? `Tu as ${lead} points de matériel d'avance : simplifie.` : `Tu as ${-lead} points de retard : garde des pièces et complique le jeu.`);
  if (a[1] >= .4) out.push(`Pour toi : ${FORT[a[0]][0]}. ${up(FORT[a[0]][1])}.`);
  if (z[1] <= -.4) out.push(`À surveiller : ${FAIBLE[z[0]][0]}. ${up(FAIBLE[z[0]][1])}.`);
  if (lead <= -2 && out.length > 1) return out.map((t) => t.replace('échange une pièce ou deux pour respirer', 'cherche un coup de pion qui en gagne').replace('Échange une pièce ou deux pour respirer', 'Cherche un coup de pion qui en gagne').replace(', et échanger les dames t\'aiderait', '').replace(' : les échanges te vont bien', '')).slice(0, 2);
  return out.slice(0, 2);
}

const WAY = { bouger: (t) => `${fem(t) ? 'la' : 'le'} déplacer`, defendre: (t) => `${fem(t) ? 'la' : 'le'} protéger`, prendre: () => 'prendre l\'attaquant' };
const dangerText = (d) => {
  if (d.kind === 'mat') return ['Attention, il prépare un mat', 'Trouve par où il passe. Puis ferme ce chemin, ou donne une sortie à ton roi.'];
  if (d.kind === 'prise') { const w = Object.keys(d.ways).filter((k) => WAY[k]).sort((a, b) => 'dbp'.indexOf(a[0]) - 'dbp'.indexOf(b[0])); return [`${up(ton(d.type))} en ${d.sq} est attaqué${fem(d.type) ? 'e' : ''}`, w.length ? `Tu peux ${ou(w.map((k) => WAY[k](d.type)))}${w.length > 1 ? '. Quelle réponse t\'apporte aussi autre chose, comme une menace ?' : '.'}` : 'Tu ne peux pas vraiment sauver cette pièce. Que peux-tu prendre en échange, ou attaquer de plus gros ?']; }
  if (d.kind === 'double') return ['Il prépare une double attaque', 'Son prochain coup toucherait deux choses à la fois. Trouve la case, puis contrôle-la ou bouge une des cibles.'];
  return ['Il prépare quelque chose', 'Si c\'était encore à lui, il aurait une suite qui gagne du matériel. Cherche ses échecs, puis ses prises.'];
};
const dangerShort = (d) => (d.kind === 'mat' ? 'il menace mat.' : d.kind === 'prise' ? `${ton(d.type)} en ${d.sq} est en prise.` : d.kind === 'double' ? 'il prépare une double attaque.' : 'il prépare une suite qui gagne du matériel.');
const chanceText = (x) => ({
  mat: [x.n === 1 ? 'Tu peux mater maintenant' : `Tu as un mat en ${x.n}`, 'Regarde tous tes échecs, un par un. Pour chacun : où son roi peut-il aller ?'],
  reprise: ['Il vient de prendre', 'Tu peux reprendre. Avec quelle pièce ? Souvent celle qui vaut le moins, ou celle qui sera mieux placée là.'],
  prise: ['Il y a quelque chose à prendre', 'Passe ses pièces en revue. Pour chacune, compte tes attaquants et ses défenseurs.'],
  double: ['Un coup peut attaquer deux choses', 'Cherche d\'abord tes échecs, puis les cases d\'où une pièce toucherait deux cibles.'],
  suite: ['Il y a une suite à calculer', 'Commence par les coups qui le forcent : échecs, prises, menaces. Va jusqu\'à ce que ça se calme avant de décider.'],
}[x.kind]);

// E : les meilleurs coups pour toi. F : les siens si c'était à lui. rep : le coup de ton répertoire, s'il y en a un.
export function think({ fen, color, prev, E, F, rep, ply }) {
  const c = new Chess(fen), legal = c.moves({ verbose: true }), check = c.inCheck(), top = E.lines[0], repLine = rep && (E.lines.find((l) => l.uci === rep) || E.extra?.[rep]);
  const own = rep && !(repLine && win(top.s) - win(repLine.s) >= 10) ? rep : null, best = own ? repLine || { uci: own, s: top.s, pv: [own] } : top;
  const danger = check ? null : dangerOf(fen, color, top, F?.lines[0]), chance = legal.length > 1 ? chanceOf(fen, top, prev) : null, plan = planOf(fen, color, best, ply), m = moveOf(fen, best.uci);
  const near = E.lines.filter((l) => win(top.s) - win(l.s) < 3), many = near.length > 2 && new Set(near.map((l) => l.uci.slice(0, 2))).size > 1;
  const who = { text: /^O-O/.test(m.san) ? 'Le coup se joue avec ton roi, et une tour l\'accompagne.' : many ? `Plusieurs coups se valent. L'un d'eux se joue avec ${ton(m.piece)} en ${m.from}.` : `Le bon coup se joue avec ${ton(m.piece)} en ${m.from}.`, from: m.from };
  const out = { fen, best: best.uci, danger, chance, plan, strategy: ply >= 10 ? strategyOf(fen, color).filter((t) => chance?.kind !== 'reprise' || !/^Tu as/.test(t)) : [], many, hints: [who] };
  const put = (theme, [title, text], hints = []) => Object.assign(out, { theme, title, text, hints: [...hints, who] });
  if (legal.length === 1) return Object.assign(put('force', ['Un seul coup possible', 'Pas de question à te poser ici : trouve le coup, et réfléchis déjà à la suite.']), { hints: [] });
  if (chance?.kind === 'mat') return put('chance', chanceText(chance));
  if (check) {
    const k = all(c, color, ['k'])[0].square, from = c.attackers(k, other(color)), w = [];
    if (legal.some((x) => from.includes(x.to) && x.piece !== 'k')) w.push('prendre la pièce qui fait échec');
    if (legal.some((x) => x.piece !== 'k' && !x.captured)) w.push('mettre une pièce devant');
    if (legal.some((x) => x.piece === 'k')) w.push(legal.some((x) => x.piece === 'k' && from.includes(x.to)) ? 'jouer ton roi (il peut même prendre)' : 'bouger ton roi');
    return put('echec', ['Tu es en échec', `Ici tu peux ${ou(w)}. ${w.length > 1 ? 'Laquelle de ces réponses laisse ton roi le plus tranquille ensuite ?' : 'Quelle case évite un nouvel échec ?'}`]);
  }
  const also = danger && chance ? ` Attention aussi : ${dangerShort(danger)}` : '';
  if (own) return put('repertoire', ['Tu connais cette position', `Elle est dans ton répertoire. Quel coup avais-tu prévu, et à quoi sert-il ?${danger ? ` Attention : ${dangerShort(danger)}` : ''}`]);
  if (chance) { const [t, x] = chanceText(chance); return put('chance', [t, x + also], chance.kind === 'prise' ? [{ text: `Regarde ${son(chance.type)} en ${chance.sq}.`, sq: chance.sq }] : chance.kind === 'double' ? [{ text: chance.text.replace(/^Il /, 'Le coup à trouver ') }] : []); }
  if (danger) {
    const b = best.uci.slice(0, 4), k = danger.kind === 'prise' && Object.keys(danger.ways).find((q) => danger.ways[q].has(b));
    const how = danger.kind !== 'prise' ? '' : k ? ` Ici, le mieux est de ${WAY[k](danger.type)}.` : b.startsWith(danger.sq) ? '' : ` Stockfish ${fem(danger.type) ? 'la' : 'le'} laisse là et joue ailleurs : il a trouvé plus important.`;
    return put('danger', dangerText(danger), [{ text: `Sa menace : ${fmt(danger.san)}. ${danger.text}${how}`, uci: danger.uci }]);
  }
  return put('plan', [plan.t, plan.text]);
}

// Ton coup, avant que l'adversaire réponde. `stop` : le coach te propose de le reprendre, sans dire ce qu'il fallait jouer.
export function judge({ fen, uci, E, line, view }) {
  const top = E.lines[0], loss = Math.max(0, win(top.s) - win(line.s)), r = play(fen, uci), reply = line.pv.length > 1 ? { s: line.s.mate !== undefined ? { mate: -line.s.mate } : { cp: -line.s.cp }, pv: line.pv.slice(1) } : null;
  const out = { san: r.san, uci, loss, reply: reply?.pv[0] };
  if (loss < 10) return { ...out, ok: true };
  const bad = whyBad(fen, uci, reply), found = view?.chance && ['positionnel', 'tactique'].includes(bad.tag);
  const text = top.s.mate > 0 ? 'Tu avais un mat forcé, et ce coup le laisse passer.' : found ? 'Ce coup laisse passer une occasion : il y avait quelque chose à gagner. Regarde encore tes échecs et tes prises.' : bad.text;
  const ask = view?.danger?.uci === out.reply ? 'C\'est justement ce qu\'il menaçait.' : top.s.mate > 0 || found || !/ prend /.test(bad.text) ? '' : 'Avant de lâcher ta pièce, demande-toi toujours ce qu\'il va répondre.';
  return { ...out, stop: true, text, ask, tag: bad.tag };
}

// Le bilan de la partie : ce que le coach a signalé, et ce que tu en as fait du premier coup.
const SKILL = { danger: ['Menaces parées', 'Après chaque coup adverse, demande-toi : « Et si c\'était encore à lui ? »'], chance: ['Occasions saisies', 'Avant chaque coup, passe en revue tes échecs, puis tes prises.'], plan: ['Bons coups calmes', 'Quand rien ne presse, cherche ta pièce la moins utile et améliore-la.'], echec: ['Échecs bien parés', 'Face à un échec : prendre, bloquer, fuir. Compare toujours les trois.'], repertoire: ['Coups de ton répertoire', 'Révise ton répertoire : c\'est là que tu gagnes du temps.'] };
export function report(log) {
  const rows = Object.entries(SKILL).map(([k, [t, tip]]) => { const L = log.filter((x) => x.theme === k); return { k, t, tip, n: L.length, ok: L.filter((x) => x.ok).length }; }).filter((r) => r.n);
  const weak = rows.filter((r) => r.ok < r.n).sort((a, b) => a.ok / a.n - b.ok / b.n || b.n - a.n)[0];
  return { rows, weak, hints: log.reduce((s, x) => s + (x.hints || 0), 0) };
}
