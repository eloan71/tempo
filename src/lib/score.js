// Conversion des évaluations du moteur en "chances de gain", la mesure utilisée partout dans l'app.
// Perdre 100 centipions à égalité est grave ; les perdre avec une dame d'avance ne change rien.
export function win(s) {
  if (!s) return 50;
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1); // formule publiée par Lichess
}
export const neg = (s) => (s.mate !== undefined ? { mate: s.mate === 0 ? 1 : -s.mate } : { cp: -s.cp });
export const forWhite = (s, turn) => (turn === 'w' ? s : neg(s));

export function show(s, d = 1) {
  if (!s) return '';
  if (s.mate !== undefined) return (s.mate < 0 ? '−' : '') + 'M' + Math.abs(s.mate);
  const v = s.cp / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d).replace('.', ',');
}

export const LEVELS = { gaffe: 15, erreur: 10, imprecision: 5 };
export function grade(loss) {
  if (loss >= LEVELS.gaffe) return 'gaffe';
  if (loss >= LEVELS.erreur) return 'erreur';
  if (loss >= LEVELS.imprecision) return 'imprecision';
  return 'bon';
}
export const GRADE_NAME = { gaffe: 'Gaffe', erreur: 'Erreur', imprecision: 'Imprécision', bon: 'Bon coup', meilleur: 'Meilleur coup', livre: 'Théorie', hors: 'Hors de ton répertoire' };
// Pour écrire une phrase : « Cf3 est le meilleur coup ».
export const GRADE_IS = { gaffe: 'est une gaffe', erreur: 'est une erreur', imprecision: 'est une imprécision', bon: 'est un bon coup', meilleur: 'est le meilleur coup', livre: 'est un coup de théorie' };
export const accuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
