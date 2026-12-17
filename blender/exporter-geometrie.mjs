// Exporte la géométrie du plateau (src/ui/board/geom.ts) pour Blender : les trous tombent au même endroit que dans le jeu.
// Usage : npx vite --port 5180 (lancé avant), puis node blender/exporter-geometrie.mjs
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const base = process.env.TOC_URL ?? 'http://localhost:5180/toc-voisins/';
const browser = await chromium.launch();
const page = await browser.newPage();
// Une page vide du même serveur : l'app elle-même n'est pas chargée, rien ne part vers la base.
await page.route('**/vide.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>vide</title>' }));
await page.goto(base + 'vide.html');
const data = await page.evaluate(async (b) => {
  const { geom, SEATED } = await import(b + 'src/ui/board/geom.ts');
  const { COL } = await import(b + 'src/ui/kit/data.ts');
  const one = (N) => { const g = geom(N); return { N, sj: g.sj, track: g.track, lanes: g.lanes, res: g.res, arms: g.arms }; };
  return { seated: SEATED, col: COL, g4: one(4), g6: one(6) };
}, base);
writeFileSync('blender/geometrie.json', JSON.stringify(data));
console.log('géométrie exportée', data.g4.track.length, data.g6.track.length, data.seated);
await browser.close();
