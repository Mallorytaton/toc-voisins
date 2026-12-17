// Planche de contrôle des avatars : les héros et des avatars au hasard, à plusieurs tailles et humeurs (sans ouvrir l'app).
// Usage : node scripts/avatars-planche.mjs <image.png> [heros|hasard|pieces|humeurs]   (serveur `npx vite --port 5180` lancé avant)
import { chromium } from '@playwright/test';

const [out = 'avatars.png', quoi = 'heros'] = process.argv.slice(2);
const base = process.env.TOC_URL ?? 'http://localhost:5180/toc-voisins/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1.3 });
page.on('pageerror', (e) => console.log('erreur', String(e)));
await page.route('**/vide.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><script type="module" src="/toc-voisins/@vite/client"></script></head><body></body></html>' }));
await page.goto(base + 'vide.html');
await page.evaluate(async ({ b, quoi }) => {
  await import(b + 'src/ui/kit/tokens.css'); await import(b + 'src/ui/kit/kit.css');
  const { perso } = await import(b + 'src/ui/kit/perso.ts'), R = await import(b + 'src/ui/kit/recette.ts');
  const C = ['coral', 'yellow', 'blue', 'teal', 'violet', 'rose'], H = ['content', 'joie', 'malin', 'concentre', 'furieux', 'panique', 'ko'];
  document.body.style.cssText = 'margin:0;padding:24px;background:#6f86ff;display:flex;flex-wrap:wrap;gap:34px 30px;align-items:flex-end;font:700 12px sans-serif';
  const put = (char, c, t, h, nom) => { const d = document.createElement('div'); d.style.cssText = 'text-align:center;padding-top:30px'; d.append(perso(char, c, t, h, { ombre: t > 100 })); if (nom) { const n = document.createElement('div'); n.textContent = nom; n.style.marginTop = '14px'; d.append(n); } document.body.append(d); };
  let g = 11; const rnd = () => ((g = (g * 16807) % 2147483647) / 2147483647);
  if (quoi === 'heros') {
    Object.keys(R.HEROS).forEach((k, i) => put(k, ['coral', 'yellow', 'blue', 'teal', 'violet', 'rose'][i], 180, 'content', k));
    Object.keys(R.HEROS).forEach((k, i) => ['joie', 'furieux', 'ko'].forEach((h) => put(k, C[i], 50, h)));
    Object.keys(R.HEROS).forEach((k, i) => ['content', 'malin'].forEach((h) => put(k, C[i], 26, h)));
  } else if (quoi === 'hasard') for (let i = 0; i < 28; i++) put(R.ecrire(R.auHasard(rnd)), C[i % 6], 130, i % 4 === 3 ? 'joie' : 'content');
  else if (quoi === 'humeurs') for (const k of ['tuque', 'lunettes', 'chignon']) H.forEach((h) => put(k, C[['tuque', 'lunettes', '', '', 'chignon'].indexOf(k)], 150, h, h));
  else for (const t of ['cheveux', 'chapeau', 'oreilles', 'lunettes', 'tenue', 'yeux', 'bouche', 'details'])
    R.CATALOGUE[t].forEach((x, i) => { const r = { ...R.lire('h1-00000000000000'), tCheveux: 4, tTenue: 1, tLunettes: 6, details: 0 }; r[t] = i; put(R.ecrire(r), C[(i * 2 + 2) % 6], 92, 'content', t + ' ' + x.id); });
  await new Promise((r) => setTimeout(r, 6000));
}, { b: base, quoi });
await page.screenshot({ path: out, fullPage: true });
await browser.close();
