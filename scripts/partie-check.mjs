// Joue le début d'une partie locale contre des robots et capture chaque étape.
// Usage : node scripts/partie-check.mjs <dossier> [4|6]   (serveur `npx vite --port 5180` lancé avant)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [out = 'captures', mode = '4'] = process.argv.slice(2);
const base = (process.env.TOC_URL ?? 'http://localhost:5180/toc-voisins/') + '?debug';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
// TOC_VW / TOC_VH : taille d'écran (par défaut celle de la maquette).
const vw = Number(process.env.TOC_VW ?? 393), vh = Number(process.env.TOC_VH ?? 852);
const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.addInitScript(() => localStorage.setItem('toc.profile', JSON.stringify(
  { nick: 'Frédo', char: 'tuque', color: 'coral', level: 14, xp: 13680, tokens: 2450, friendCode: 'FREDO#2741' })));
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const shot = async (name) => { await page.screenshot({ path: join(out, `${mode}j-${name}.png`) }); console.log('capturé', name); };
const hint = () => page.locator('.g-hint b').innerText();

// Rien ne part vers la vraie base : requêtes et connexion directe (WebSocket) sont coupées avant le chargement.
await page.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com)/, (r) => r.abort());
await page.routeWebSocket(/(firebasedatabase\.app|firebaseio\.com)/, (ws) => ws.close());
// Partie locale contre les robots : on coupe le réseau une fois l'app chargée.
await page.goto(`${base}#/accueil`);
await page.context().setOffline(true);
await page.evaluate((m) => { location.hash = '/salle/nouvelle?n=' + m; }, mode);
await page.getByRole('button', { name: 'Compléter avec des robots' }).click();
await page.getByRole('button', { name: 'Lancer la partie' }).click();
await page.waitForSelector('.game', { timeout: 10000 });
await page.waitForTimeout(1900);
await shot('01-distribution');

// Main de la maquette (As, 4, 7, Valet, Dame) + un Roi qu'on donne au partenaire.
await page.evaluate(() => { window.__toc.game().state.hands[0] = ['AS0', '4H0', '7D0', 'JC0', 'QH0', 'KD0']; });
await page.locator('.hand .pcard').first().click();
await page.locator('.hand .pcard').last().click();
await page.waitForTimeout(400);
await shot('02-echange');
await page.getByRole('button', { name: 'Donner' }).click();

const myTurn = async () => {
  for (let k = 0; k < 60 && !(await hint()).startsWith('À toi'); k++) await page.waitForTimeout(500);
  await page.waitForTimeout(1600);
};
/** Touche la carte de rang `r`, choisit une bille (et pour le 7, un partage dans son tableau) si besoin, capture l'aperçu puis joue. */
const play = async (r, tag) => {
  await page.locator('.hand .pcard', { has: page.locator('.pcard__rank', { hasText: new RegExp(`^${r}$`) }) }).first().click();
  await page.waitForTimeout(350);
  if (!(await page.locator('.g-play:not([hidden])').count()) && (await page.locator('.pawn--pick').count())) {
    await page.locator('.pawn--pick').first().click();
    await page.waitForTimeout(600);
  }
  const cols = page.locator('.sv-col:not([aria-disabled="true"])');
  if (!(await page.locator('.g-play:not([hidden])').count()) && (await cols.count())) {
    await cols.last().click();
    await page.waitForTimeout(600);
  }
  await page.waitForTimeout(500);
  await shot(`${tag}-apercu`);
  await page.locator('.g-play:not([hidden])').click();
  await page.waitForTimeout(950);
  await shot(`${tag}-animation`);
};

await myTurn();
await shot('03-mon-tour');
await play('A', '04-as');
await myTurn();
await play('7', '05-sept');
await page.waitForTimeout(4000);
await shot('06-apres-robots');
console.log('Indice :', await hint());
if (errors.length) console.log('Erreurs console :\n' + errors.join('\n'));
else console.log('Aucune erreur console.');
await browser.close();
