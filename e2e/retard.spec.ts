// Parties en ligne à plusieurs téléphones, sur une fausse base (e2e/faux-firebase.ts) : personne ne doit prendre de tours de retard.
import { type Browser, type BrowserContext, type Page, expect, test } from '@playwright/test';
import { FauxFirebase } from './faux-firebase';

test.setTimeout(150_000);
// Le comportement ne dépend pas du téléphone simulé : un seul suffit.
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'android', 'une fois suffit'); });

interface Etat { v: number; phase: string; turn: number; exchange: string[]; hands: string[][] }
type Fenetre = Window & { __toc: { game(): { state: Etat; mySeat: number } | null } };
const etat = (p: Page) => p.evaluate(() => { const g = (window as unknown as Fenetre).__toc.game(); return g ? { v: g.state.v, phase: g.state.phase, turn: g.state.turn, exchange: g.state.exchange, main: g.state.hands[g.mySeat]?.length ?? 0 } : null; });
const salle = (f: FauxFirebase, code: string) => f.lire(`v2/rooms/${code}/state`) as unknown as Etat;

async function joueur(browser: Browser, f: FauxFirebase, baseURL: string, nick: string, char: string, color: string) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await f.brancher(ctx, 'uid-' + nick);
  const page = await ctx.newPage();
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.addInitScript((p) => { localStorage.setItem('toc.profile', JSON.stringify(p)); localStorage.setItem('toc.install.later', String(Date.now())); localStorage.setItem('toc.boum', 'non'); },
    { nick, char, color, level: 1, xp: 0, tokens: 0, friendCode: `${nick.toUpperCase()}#1234` });
  return { ctx, page, erreurs };
}

/** Deux amis (partenaires) et deux robots, jusqu'à la fin de l'échange des cartes. */
async function table(browser: Browser, baseURL: string) {
  const f = new FauxFirebase();
  const hote = await joueur(browser, f, baseURL, 'Fredo', 'tuque', 'coral'), ami = await joueur(browser, f, baseURL, 'Zoe', 'h1-42322b80580505', 'yellow');
  await hote.page.goto('./?debug#/salle/nouvelle?n=4');
  await hote.page.waitForURL(/#\/salle\/\d{4}$/, { timeout: 20_000 });
  const code = hote.page.url().match(/(\d{4})$/)![1];
  await ami.page.goto(`./?debug#/salle/${code}`);
  await expect(hote.page.getByText('Zoe')).toBeVisible({ timeout: 20_000 });
  await hote.page.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await hote.page.getByRole('button', { name: 'Lancer la partie' }).click();
  for (const { page } of [hote, ami]) await expect(page.locator('.game')).toBeVisible({ timeout: 20_000 });
  return { f, code, hote, ami };
}
async function donner(page: Page) {
  await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 20_000 });
  await page.waitForTimeout(1600);
  await page.locator('.hand .pcard').first().click({ force: true });
  await page.getByRole('button', { name: 'Donner' }).click();
}
/** Joue le tour de ce téléphone, du bout du doigt : la première carte qui donne un coup. */
async function jouer(page: Page) {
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
const reveiller = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
const aJour = (f: FauxFirebase, code: string, page: Page, ms: number) => expect.poll(async () => (await etat(page))!.v - salle(f, code).v, { timeout: ms }).toBe(0);

test('deux amis et deux robots : chacun suit la partie, avatar composé compris', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  // Qui a donné, qui choisit encore : les deux écrans disent la même chose, et la carte du partenaire attend face cachée.
  const don = (p: Page, nom: string) => p.locator('.seat-av', { hasText: nom }).getAttribute('data-don');
  await expect.poll(() => don(ami.page, 'Fredo'), { timeout: 20_000 }).toBe('non');
  await donner(hote.page);
  await expect.poll(() => don(ami.page, 'Fredo'), { timeout: 10_000 }).toBe('oui');
  await expect(ami.page.locator('.g-recue')).toContainText('De Fredo');
  expect(await don(hote.page, 'Zoe')).toBe('non');
  await expect(hote.page.locator('.g-hint')).toContainText('On attend Zoe');
  const avant = (await etat(ami.page))!.main;
  await donner(ami.page);
  // Une carte donnée, une carte reçue.
  await expect.poll(async () => (await etat(ami.page))!.phase, { timeout: 15_000 }).toBe('play');
  await expect(ami.page.locator('.hand .pcard:not(.pcard--route)')).toHaveCount(avant, { timeout: 10_000 });
  await jouer(hote.page);
  await jouer(ami.page);
  await aJour(f, code, hote.page, 15_000);
  await aJour(f, code, ami.page, 15_000);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('app mise en veille : au retour, le joueur rattrape la partie sans fermer l’app', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(f, code, ami.page, 15_000);
  // Le téléphone de Zoé s'endort : la connexion meurt, mais lui la croit encore ouverte.
  f.endormir(ami.ctx);
  await jouer(hote.page);
  await expect.poll(() => salle(f, code).turn, { timeout: 60_000 }).toBe(2);
  const avant = (await etat(ami.page))!.v;
  expect(salle(f, code).v).toBeGreaterThan(avant);
  await reveiller(ami.page);
  await aJour(f, code, ami.page, 12_000);
  // Et elle peut rejouer tout de suite.
  await jouer(ami.page);
  expect(ami.erreurs).toEqual([]);
});

test('connexion morte en pleine partie, sans quitter l’app : elle se refait toute seule', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(f, code, ami.page, 15_000);
  // Du wifi à la 4G : Zoé regarde son écran, rien ne lui dit que plus rien n'arrive.
  f.endormir(ami.ctx);
  await jouer(hote.page);
  await expect.poll(() => salle(f, code).turn, { timeout: 60_000 }).toBe(2);
  await aJour(f, code, ami.page, 30_000);
});

test('téléphone verrouillé un instant après une longue réflexion : aucun robot ne joue à sa place', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await jouer(hote.page);
  await expect(ami.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  // Elle réfléchit depuis une minute…
  f.ecrire([[`v2/rooms/${code}/turnAt`, Date.now() - 60_000]]);
  const v = salle(f, code).v;
  f.endormir(ami.ctx);
  await hote.page.waitForTimeout(5000);
  expect(salle(f, code).v).toBe(v);
  await reveiller(ami.page);
  await expect.poll(() => f.lire(`v2/rooms/${code}/presence/uid-Zoe`), { timeout: 10_000 }).toBe(true);
  await jouer(ami.page);
});

test('téléphone verrouillé pendant l’échange : sa carte n’est pas donnée à sa place', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await expect(ami.page.locator('.g-hint b')).toHaveText('Échange', { timeout: 20_000 });
  await ami.page.waitForTimeout(1600);
  f.endormir(ami.ctx);
  await hote.page.waitForTimeout(5000);
  expect(salle(f, code).phase).toBe('exchange');
  await reveiller(ami.page);
  await expect.poll(() => f.connexions(ami.ctx), { timeout: 10_000 }).toBe(1);
  await donner(ami.page);
  await expect.poll(() => salle(f, code).phase, { timeout: 15_000 }).toBe('play');
});

test('réseau très lent au réveil : la connexion a le temps de se refaire', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(f, code, ami.page, 15_000);
  f.endormir(ami.ctx);
  await jouer(hote.page);
  await expect.poll(() => salle(f, code).turn, { timeout: 60_000 }).toBe(2);
  // Deux secondes par message dans chaque sens, pour ce téléphone seulement : une connexion en demande plusieurs.
  f.lent.set(ami.ctx, 2000);
  await reveiller(ami.page);
  await aJour(f, code, ami.page, 45_000);
  expect(f.ouvertures(ami.ctx)).toBeLessThanOrEqual(3);
});

for (const mode of ['ouvert', 'saisie'] as const) test(`chat ${mode} : les cartes en vol et le BOUM ne passent pas devant`, async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(f, code, ami.page, 15_000);
  await ami.page.evaluate(() => localStorage.setItem('toc.boum', 'oui'));
  // Zoé ouvre le chat ; un robot abat un 6 et renvoie la bille de Fredo.
  await ami.page.waitForTimeout(2500);
  await ami.page.locator(mode === 'saisie' ? '.chat-drawer__write' : '.chat-drawer__last').click();
  await expect(ami.page.locator('.chat-drawer__panel')).toBeVisible();
  await ami.page.evaluate(() => {
    const w = window as unknown as { __vu: { boum: boolean; vols: number; trous: number } }, c = document.querySelector<HTMLElement>('.cartes3d')!;
    w.__vu = { boum: false, vols: 0, trous: 0 };
    const regarder = () => {
      const p = document.querySelector('.chat-drawer__panel')!.getBoundingClientRect();
      if (document.querySelector('.g-boum, .g-moment')) w.__vu.boum = true;
      // Pendant un vol, le calque des cartes est troué : la découpe doit tomber sur le chat (haut et côté gauche, au pixel près).
      const m = /Z\s*M\s*([\d.-]+)[ ,]+([\d.-]+)/.exec(c.style.clipPath);
      if (c.style.clipPath && p.height) w.__vu.vols++;
      if (m && p.height && Math.abs(Number(m[2]) - p.top) < 2 && Number(m[1]) >= p.left && Number(m[1]) < p.left + 40) w.__vu.trous++;
      requestAnimationFrame(regarder);
    };
    regarder();
  });
  const st = structuredClone(salle(f, code)) as unknown as { v: number; turn: number; dealNo: number; handCounts: number[]; pawns: { p: number; fresh: boolean }[][] };
  st.v++;
  st.turn = 1;
  st.handCounts[1] = 1;
  st.pawns = [0, 1, 2, 3].map(() => [0, 1, 2, 3].map(() => ({ p: -1, fresh: false })));
  st.pawns[1][0].p = 4;
  st.pawns[0][0].p = 26;
  f.ecrire([[`v2/hands/${code}/1`, { cards: ['6H0'], received: '', deal: st.dealNo }], [`v2/rooms/${code}/state`, st as never]]);
  // Son coup joué et montré en entier : la main revient à Zoé.
  await expect.poll(() => salle(f, code).turn, { timeout: 20_000 }).toBe(2);
  await ami.page.waitForTimeout(4500);
  expect((salle(f, code) as unknown as { pawns: { p: number }[][] }).pawns[0][0].p).toBe(-1);
  const vu = await ami.page.evaluate(() => (window as unknown as { __vu: { boum: boolean; vols: number; trous: number } }).__vu);
  expect(vu.boum).toBe(false);
  expect(vu.vols).toBeGreaterThan(10);
  expect(vu.trous).toBeGreaterThan(vu.vols * 0.8);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('fin de partie : tout tient à l’écran, le chat est sous la main et le fond va jusqu’aux bords', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(f, code, ami.page, 15_000);
  // Un robot rentre la dernière bille de son équipe.
  const st = structuredClone(salle(f, code)) as unknown as { v: number; turn: number; dealNo: number; handCounts: number[]; pawns: { p: number; fresh: boolean }[][] };
  st.v++;
  st.turn = 1;
  st.handCounts[1] = 1;
  st.pawns = [0, 1, 2, 3].map((s) => [0, 1, 2, 3].map((i) => ({ p: s === 3 ? 65 + i : s === 1 ? (i < 3 ? 66 + i : 62) : -1, fresh: false })));
  f.ecrire([[`v2/hands/${code}/1`, { cards: ['2H0'], received: '', deal: st.dealNo }], [`v2/rooms/${code}/state`, st as never]]);
  for (const { page } of [hote, ami]) await expect(page.locator('.victory')).toBeVisible({ timeout: 30_000 });
  // La planche la plus haute (quatre cases), sur un petit écran.
  await ami.page.evaluate(() => {
    const p = document.querySelector<HTMLElement>('.planche')!, g = p.querySelector('.planche__grid') ?? p.insertBefore(Object.assign(document.createElement('div'), { className: 'planche__grid' }), p.children[1]);
    p.classList.remove('planche--courte');
    g.replaceChildren(...[0, 1, 2].map((i) => Object.assign(document.createElement('div'), { className: 'case' + (i ? '' : ' case--wide') })));
  });
  for (const [width, height] of [[393, 852], [393, 660], [375, 667]]) {
    await ami.page.setViewportSize({ width, height: height - 1 });
    await ami.page.setViewportSize({ width, height });
    await expect.poll(() => ami.page.evaluate(() => Math.max(...[...document.querySelectorAll('.victory__actions, .victory__chat, .victory__links')].map((e) => e.getBoundingClientRect().bottom)) - innerHeight)).toBeLessThanOrEqual(0);
    // (La planche arrive en glissant ; elle est légèrement penchée, d'où les quelques pixels.)
    await expect.poll(() => ami.page.evaluate(() => Math.round(document.querySelector('.planche')!.getBoundingClientRect().bottom - document.querySelector('.victory__actions')!.getBoundingClientRect().top)), { timeout: 4000 }).toBeLessThan(8);
  }
  const fonds = () => ami.page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.querySelector('.victory')!).backgroundColor]);
  expect(new Set(await fonds()).size).toBe(1);
  // Le message de l'un se lit sur la barre de l'autre.
  await hote.page.locator('.victory__chat').click();
  await hote.page.locator('.victory__chatsheet input').fill('On remet ça ?');
  await hote.page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(ami.page.locator('.victory__chat')).toContainText('On remet ça ?', { timeout: 10_000 });
  if (process.env.TOC_PHOTOS) await ami.page.screenshot({ path: `${process.env.TOC_PHOTOS}/pastille.png` });
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});
