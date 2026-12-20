// Le logo (« TOC », une bille à la place du O) et les icônes de l'app : npx tsx scripts/icones.ts
// Les pièces viennent de blender/logo.py puis blender/planches_logo.py (blender/logo/*.png).
// Écrit dans public/ : icon-192.png, icon-512.png, icon-maskable-512.png (tout tient dans le cercle visible des icônes
// Android découpées), apple-touch-icon.png (180, sans transparence), favicon.svg (la bille seule : à 16 px, le mot ne se
// lirait plus) et rendus/logo.webp (le logo sans fond, pour la couverture et l'écran de table).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BLEU = '#3b5bff', INK = '#16131f';
/** Une pièce du logo : sa largeur et sa hauteur d'origine, lues dans le PNG. */
const piece = (nom: string) => {
  const b = readFileSync(`blender/logo/${nom}.png`);
  return { src: 'data:image/png;base64,' + b.toString('base64'), w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};
const T = piece('T'), C = piece('C'), BILLE = piece('bille');
/** Une pièce centrée en (x, y), agrandie `k` fois, tournée de `r` degrés. */
const pose = (p: ReturnType<typeof piece>, x: number, y: number, k: number, r = 0) =>
  `<image href="${p.src}" x="${-p.w * k / 2}" y="${-p.h * k / 2}" width="${p.w * k}" height="${p.h * k}" transform="translate(${x} ${y}) rotate(${r})"/>`;
/** Le mot, dans un repère de 1024 : le T passe devant la bille, son pied reste dégagé (on ne doit jamais lire « IOC »). */
const MOT = pose(C, 788, 566, 0.8, 2) + pose(BILLE, 516, 556, 0.335) + pose(T, 236, 452, 0.84, -2);
const rayons = Array.from({ length: 14 }, (_, k) => {
  const a = (k / 14) * Math.PI * 2 + 0.1, b = a + Math.PI / 14;
  const p = (t: number) => `${(512 + 900 * Math.cos(t)).toFixed(1)} ${(520 + 900 * Math.sin(t)).toFixed(1)}`;
  return `<path d="M512 520L${p(a)}L${p(b)}Z" fill="#fff" opacity=".13"/>`;
}).join('');
/** L'icône : le mot agrandi `k` fois autour du centre, sur le bleu et ses rayons. */
const icone = (k: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${BLEU}"/>${rayons}<g transform="translate(512 512) scale(${k}) translate(-512 -512)">${MOT}</g></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const tirer = async (svg: string, w: number, h = w, transparent = false) => {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${w}" height="${h}" style="display:block" `)}</body></html>`);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('image')].map((i) => { const m = new Image(); m.src = i.getAttribute('href')!; return m.decode(); })));
  return page.screenshot({ omitBackground: transparent });
};
for (const [nom, k, px] of [['icon-512', 1, 512], ['icon-192', 1, 192], ['icon-maskable-512', 0.78, 512], ['apple-touch-icon', 1, 180]] as const) {
  writeFileSync(`public/${nom}.png`, await tirer(icone(k), px));
  console.log('écrit public/' + nom + '.png');
}
if (process.argv[2]) writeFileSync(process.argv[2], await tirer(icone(1), 1024));

// Le logo sans fond, en WebP.
const [X, Y, W, H] = [20, 126, 1004, 744];
const png = await tirer(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${X} ${Y} ${W} ${H}">${MOT}</svg>`, W, H, true);
const webp = await page.evaluate(async ({ b64, w, h }) => {
  const im = new Image();
  im.src = 'data:image/png;base64,' + b64;
  await im.decode();
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, 0, 0, w, h);
  return c.toDataURL('image/webp', 0.88).split(',')[1];
}, { b64: png.toString('base64'), w: 820, h: Math.round((820 * H) / W) });
writeFileSync('public/rendus/logo.webp', Buffer.from(webp, 'base64'));
console.log('écrit public/rendus/logo.webp');
await browser.close();

// Favicon : la bille seule, dessinée au trait, sur une tuile bleue (lisible à 16 px dans un onglet).
writeFileSync('public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="${BLEU}"/>
<defs><clipPath id="b"><circle cx="32" cy="32" r="23"/></clipPath></defs>
<g clip-path="url(#b)"><rect width="64" height="64" fill="#ff3b1f"/><path d="M8 48Q32 66 58 42V64H8Z" fill="#b81800"/><path d="M11 24Q16 50 56 30L57 39Q24 60 9 38Z" fill="#ffc81a"/></g>
<ellipse cx="25" cy="19.500" rx="6" ry="4" transform="rotate(-32 25 19.500)" fill="#fff"/><circle cx="32" cy="32" r="23" fill="none" stroke="${INK}" stroke-width="5"/></svg>
`);
console.log('écrit public/favicon.svg');
