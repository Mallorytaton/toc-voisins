// Une table en ligne pour les tests : deux téléphones et des robots, sur la fausse base (e2e/faux-firebase.ts).
import { type Browser, type Page, expect } from '@playwright/test';
import { FauxFirebase } from './faux-firebase';

export interface Etat { v: number; phase: string; turn: number; exchange: string[]; hands: string[][] }
type Fenetre = Window & { __toc: { game(): { state: Etat; mySeat: number } | null } };
export const etat = (p: Page) => p.evaluate(() => { const g = (window as unknown as Fenetre).__toc.game(); return g ? { v: g.state.v, phase: g.state.phase, turn: g.state.turn, exchange: g.state.exchange, main: g.state.hands[g.mySeat]?.length ?? 0 } : null; });
export const salle = (f: FauxFirebase, code: string) => f.lire(`v2/rooms/${code}/state`) as unknown as Etat;

export async function joueur(browser: Browser, f: FauxFirebase, baseURL: string, nick: string, char: string, color: string) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await f.brancher(ctx, 'uid-' + nick);
  const page = await ctx.newPage();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.addInitScript((p) => { localStorage.setItem('toc.profile', JSON.stringify(p)); localStorage.setItem('toc.install.later', String(Date.now())); localStorage.setItem('toc.boum', 'non'); localStorage.setItem('toc.pronos', 'non'); localStorage.setItem('toc.rebonds', 'cape,barrage,double,mains,pickpocket,sosie,evasion,boomerang,quart,arriere,treve'); },
    { nick, char, color, level: 1, xp: 0, tokens: 0, friendCode: `${nick.toUpperCase()}#1234` });
  return { ctx, page, erreurs };
}

/**
 * Deux amis et deux robots, jusqu'à l'échange des cartes. Partenaires d'habitude ; `adverses` : l'ami s'assoit à la place 1, en face
 * de l'autre équipe. `rebonds` : l'hôte allume la variante Rebondissements. `pronos` : les questions du début de partie sont posées.
 */
export async function table(browser: Browser, baseURL: string, o: { adverses?: boolean; rebonds?: boolean; pronos?: boolean } = {}) {
  const f = new FauxFirebase();
  const hote = await joueur(browser, f, baseURL, 'Fredo', 'tuque', 'coral'), ami = await joueur(browser, f, baseURL, 'Zoe', 'h1-42322b80580505', 'yellow');
  if (o.pronos) for (const { page } of [hote, ami]) await page.addInitScript(() => localStorage.removeItem('toc.pronos'));
  await hote.page.goto('./?debug#/salle/nouvelle?n=4');
  await hote.page.waitForURL(/#\/salle\/\d{4}$/, { timeout: 20_000 });
  const code = hote.page.url().match(/(\d{4})$/)![1];
  await ami.page.goto(`./?debug#/salle/${code}`);
  await expect(hote.page.getByText('Zoe')).toBeVisible({ timeout: 20_000 });
  if (o.adverses) f.ecrire([[`v2/rooms/${code}/seats/2`, null], [`v2/rooms/${code}/seats/1`, 'uid-Zoe']]);
  if (o.rebonds) {
    await hote.page.locator('.ticket').click();
    await hote.page.getByRole('radio', { name: 'Rebondissements' }).click();
    await hote.page.getByRole('button', { name: 'C’est bon !' }).click();
  }
  await hote.page.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await hote.page.getByRole('button', { name: 'Lancer la partie' }).click();
  for (const { page } of [hote, ami]) await expect(page.locator('.game')).toBeVisible({ timeout: 20_000 });
  return { f, code, hote, ami };
}
export async function donner(page: Page) {
  await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 20_000 });
  await page.waitForTimeout(1600);
  await page.locator('.hand .pcard').first().click({ force: true });
  await page.getByRole('button', { name: 'Donner' }).click();
}
/** Joue le tour de ce téléphone, du bout du doigt : la première carte qui donne un coup. */
export async function jouer(page: Page) {
  await expect(page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  const v = (await etat(page))!.v, go = page.locator('.g-play:not([hidden])');
  for (let k = 0; k < 6 && !(await go.count()); k++) {
    const c = page.locator('.hand .pcard').nth(k);
    if (!(await c.count())) break;
    await c.click({ force: true });
    for (let i = 0; i < 2 && !(await go.count()); i++) {
      await page.waitForTimeout(250);
      // (Le choix peut se refermer juste avant le toucher : on repasse au tour suivant.)
      if (await page.locator('.pawn--pick').count()) await page.locator('.pawn--pick').first().click({ force: true, timeout: 1000 }).catch(() => undefined);
      const choix = page.locator('.chips button, .choice button').first();
      if (!(await go.count()) && (await choix.count())) await choix.click({ force: true, timeout: 1000 }).catch(() => undefined);
    }
  }
  await go.click({ timeout: 5000 });
  await expect.poll(async () => (await etat(page))!.v, { timeout: 10_000 }).toBeGreaterThan(v);
}
/** L'app repasse au premier plan (l'iPhone la réveille). */
export const reveiller = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
export const aJour = (f: FauxFirebase, code: string, page: Page, ms: number) => expect.poll(async () => (await etat(page))!.v - salle(f, code).v, { timeout: ms }).toBe(0);
