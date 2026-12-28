// Assemble tout dans un seul fichier : dist/Tempo.html. Lancer avec : npm run build
import { build } from 'esbuild';
import { readFileSync as rd, writeFileSync as wr, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { Chess } from 'chess.js';

// 1. Noms d'ouvertures indexés par position
const book = {};
for (const f of 'abcde') for (const l of rd(`data/${f}.tsv`, 'utf8').trim().split('\n').slice(1)) {
  const [eco, name, pgn] = l.split('\t');
  const c = new Chess(); c.loadPgn(pgn);
  book[c.fen().split(' ').slice(0, 4).join(' ')] = [eco, name];
}
wr('data/book.json', JSON.stringify(book));
// 2. Images des pièces
const mime = { svg: 'image/svg+xml', webp: 'image/webp' };
wr('src/pieces.js', 'export default ' + JSON.stringify(Object.fromEntries(readdirSync('assets/pieces').map((s) => [s, Object.fromEntries(readdirSync('assets/pieces/' + s).map((f) => [f.slice(0, 2), `data:${mime[f.split('.')[1]]};base64,` + rd(`assets/pieces/${s}/${f}`, 'base64')]))]))));
// 3. Code. Le pseudo chess.com prérempli vient de moi.txt (fichier perso, jamais mis en ligne).
const pseudo = !process.argv.includes('public') && existsSync('moi.txt') ? rd('moi.txt', 'utf8').trim() : '';
const raw = { name: 'raw', setup(b) {
  b.onResolve({ filter: /\?(text|b64)$/ }, (a) => ({ path: new URL(a.path.split('?')[0], 'file://' + a.resolveDir + '/').pathname, namespace: a.path.split('?')[1] }));
  b.onLoad({ filter: /.*/, namespace: 'text' }, (a) => ({ contents: rd(a.path, 'utf8'), loader: 'text' }));
  b.onLoad({ filter: /.*/, namespace: 'b64' }, (a) => ({ contents: rd(a.path, 'base64'), loader: 'text' }));
} };
const out = await build({ entryPoints: ['src/main.jsx'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', plugins: [raw], charset: 'utf8', define: { PSEUDO: JSON.stringify(pseudo) } });
const nm = 'node_modules/@fontsource', V = '-latin-wght-normal';
const fonts = { FIGTREE: `${nm}-variable/figtree/files/figtree${V}`, OUTFIT: `${nm}-variable/outfit/files/outfit${V}`, ALEG4: `${nm}/alegreya-sans/files/alegreya-sans-latin-400-normal`, ALEG7: `${nm}/alegreya-sans/files/alegreya-sans-latin-700-normal`, ALEG8: `${nm}/alegreya-sans/files/alegreya-sans-latin-800-normal`, GABARITO: `${nm}-variable/gabarito/files/gabarito${V}`, BRICOLAGE: `${nm}-variable/bricolage-grotesque/files/bricolage-grotesque${V}` };
const css = rd('src/style.css', 'utf8').replace(/FONT_(\w+)/g, (_, k) => 'data:font/woff2;base64,' + rd(fonts[k] + '.woff2', 'base64')).replace(/MAT_(\w+)/g, (_, k) => 'data:image/jpeg;base64,' + rd(`assets/matieres/${k}.jpg`, 'base64'));
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const icon = 'data:image/svg+xml,' + encodeURIComponent(rd('assets/icone.svg', 'utf8').trim());
mkdirSync('dist', { recursive: true });
wr('dist/Tempo.html', `<!DOCTYPE html>\n<html lang="fr" data-theme="boiserie"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Tempo"><meta name="theme-color" content="#24452f"><title>Tempo, entraînement aux échecs</title><link rel="icon" href="${icon}">${process.argv[2] === 'public' ? '<link rel="apple-touch-icon" sizes="180x180" href="cavalier-180.png"><link rel="manifest" href="tempo.webmanifest">' : ''}<style>${css}</style></head><body><div id="app"></div><script>${js}</script></body></html>`);
console.log('dist/Tempo.html', Math.round(rd('dist/Tempo.html').length / 1024), 'Ko');
