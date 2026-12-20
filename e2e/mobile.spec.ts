import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { HAPTICS } from '../src/ui/haptics';

const PROFILE = { nick: 'Frédo', char: 'tuque', color: 'coral', level: 1, xp: 0, tokens: 0, friendCode: 'FREDO#2741' };

/** Ces tests n'écrivent rien dans la vraie base : Firebase est bloqué (le jeu reste jouable sans réseau). */
test.beforeEach(async ({ page }) => {
  // La proposition d'installation ne doit pas couvrir l'écran pendant les tests.
  await page.addInitScript(() => { localStorage.setItem('toc.install.later', String(Date.now())); localStorage.setItem('toc.pronos', 'non'); });
  await page.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com)/, (r) => r.abort());
  // La base parle aussi par une connexion directe (WebSocket), que la règle ci-dessus ne voit pas : on la ferme aussitôt.
  // Sans cela, elle pouvait s'ouvrir vers la vraie base avant la coupure du réseau, ou échouer bruyamment juste après.
  await page.routeWebSocket(/(firebasedatabase\.app|firebaseio\.com)/, (ws) => ws.close());
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  // Firebase, bloqué, ouvre parfois un cadre vide : les scripts de préparation du test y tournent aussi, sans accès au stockage.
  page.on('pageerror', (e) => !String(e).includes("Failed to read the 'localStorage' property from 'Window': Access is denied") && errors.push(String(e)));
  // Les requêtes Firebase bloquées exprès par le test ne comptent pas.
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  return errors;
}

/** Coupe le réseau, une fois l'app installée pour jouer sans lui (avant, la coupure tomberait en plein téléchargement). */
async function couperReseau(page: Page, context: BrowserContext) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
}

/** Aucun défilement horizontal : tout tient dans la largeur du téléphone. */
async function expectNoSideScroll(page: Page) {
  const over = await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** La partie en cours, telle que l'expose ?debug (src/main.ts). */
interface DebugGame {
  state: { hands: string[][]; pawns: { p: number; fresh: boolean }[][]; turn: number; phase: string; variants: Record<string, unknown>; passed: boolean[]; log: { text: string }[] };
  pose(change: (st: DebugGame['state']) => void): void;
}
/** La main du joueur (place 0) et la progression de chaque bille, lues dans la partie en cours. */
const gameNow = (page: Page) => page.evaluate(() => {
  const st = (window as unknown as { __toc: { game(): DebugGame } }).__toc.game().state;
  return { hand: st.hands[0], pawns: st.pawns.map((row) => row.map((pw) => pw.p)), log: st.log.map((e) => e.text) };
});

/** La donne est finie : plus aucune carte en vol, et la main ne se redessine plus (un robot qui donne la redessine). */
const mainPosee = (page: Page) => page.waitForFunction(() => {
  const w = window as unknown as { __main?: string; __calme?: number }, cartes = [...document.querySelectorAll('.hand .pcard')];
  const ici = cartes.map((c) => `${(c as HTMLElement).dataset.carte}${c.classList.contains('pcard--route')}`).join(), pret = cartes.length > 0 && !document.querySelector('.hand .pcard--route');
  if (!pret || ici !== w.__main) { w.__main = ici; w.__calme = performance.now(); return false; }
  return performance.now() - (w.__calme ?? 0) > 500;
}, null, { timeout: 15_000 });

/** Ouvre une partie à 4 contre les robots, jusqu'au premier tour du joueur (avec ?debug, pour y poser une situation). */
async function openLocalGame(page: Page, context: BrowserContext) {
  await page.addInitScript((p) => localStorage.setItem('toc.profile', JSON.stringify(p)), PROFILE);
  await page.goto('./?debug#/accueil');
  await expect(page.getByText('Salut Frédo !')).toBeVisible();
  await couperReseau(page, context);
  await page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await page.getByRole('button', { name: /^4 joueurs/ }).click();
  await page.getByRole('button', { name: 'Jouer !' }).click();
  await expect(page.locator('.game')).toBeVisible({ timeout: 10_000 });
  const hint = page.locator('.g-hint b');
  await expect(hint).toHaveText('Échange', { timeout: 10_000 });
  await mainPosee(page);
  // (Les robots donnent au même moment, et la main se redessine : on touche la carte là où elle est, sans attendre.)
  await page.evaluate(() => document.querySelector<HTMLElement>('.hand .pcard')!.click());
  await page.getByRole('button', { name: 'Donner' }).click();
  await expect(hint).toHaveText('À toi, Frédo !', { timeout: 20_000 });
}

/**
 * Pose une situation : c'est au joueur (place 0) de jouer, avec cette main et ces billes sur le plateau
 * ({ 'place.bille': progression } ; les autres billes retournent en réserve).
 */
async function pose(page: Page, hand: string[], pawns: Record<string, number>, variants: Record<string, unknown> = {}) {
  await page.evaluate(({ hand, pawns, variants }) => {
    (window as unknown as { __toc: { game(): DebugGame } }).__toc.game().pose((st) => {
      st.phase = 'play';
      st.turn = 0;
      Object.assign(st.variants, variants);
      st.pawns = st.pawns.map((row) => row.map(() => ({ p: -1, fresh: false })));
      for (const [k, p] of Object.entries(pawns)) {
        const [s, i] = k.split('.').map(Number);
        st.pawns[s][i] = { p, fresh: false };
      }
      st.hands = st.hands.map((h, s) => (s === 0 ? hand.slice() : h.length ? h : ['2C0']));
      st.passed = st.passed.map(() => false);
    });
  }, { hand, pawns, variants });
  await expect(page.locator('.g-hint b')).toHaveText('À toi, Frédo !', { timeout: 20_000 });
}

test('le logo et les icônes sont bien là, et c’est ta bille qui te parle à la une', async ({ page, request }) => {
  for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.svg']) expect((await request.get('./' + f)).ok(), f).toBe(true);
  await page.goto('./#/splash');
  const logo = page.getByRole('img', { name: 'TOC' });
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.addInitScript(() => localStorage.setItem('toc.profile', JSON.stringify({ nick: 'Frédo', char: 'lunettes', color: 'yellow', level: 1, xp: 0, tokens: 0 })));
  await page.goto('./?demo#/accueil');
  await expect(page.locator('.une-dit .perso')).toHaveAttribute('data-qui', /^lunettes\|yellow\|/);
});

test('premier lancement : splash, présentation, perso, accueil', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.getByText('Le jeu qui brise des amitiés… et qui en crée.')).toBeVisible();
  await page.getByRole('button', { name: 'C’est parti !' }).click();
  await expect(page.getByText('Tu ne joues jamais seul')).toBeVisible();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('button', { name: 'Choisir mon perso' }).click();
  await page.getByRole('button', { name: /Mimi/ }).click();
  await page.getByLabel('Ton surnom').fill('Ginette');
  await page.getByRole('button', { name: 'C’est moi, ça !' }).click();
  await expect(page.getByText('Salut Ginette !')).toBeVisible();
  // « Nouvelle partie » propose 4 ou 6 joueurs.
  await page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await expect(page.getByRole('button', { name: /^4 joueurs/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Rebondissements' })).toBeVisible();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expectNoSideScroll(page);
  // Les quatre onglets : la une, ta bande (amis, classement, chat), les albums et le kiosque.
  await page.getByRole('button', { name: 'Amis', exact: true }).click();
  await expect(page.getByText('Ton code ami', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Classement', exact: true }).click();
  await expect(page.locator('.rank-scope')).toBeVisible();
  await page.getByRole('button', { name: 'Bandes', exact: true }).click();
  await expect(page.locator('.t-screen')).toHaveText('Tes bandes');
  await page.getByRole('button', { name: 'Kiosque', exact: true }).click();
  await expect(page.locator('.t-screen')).toHaveText('Le kiosque');
  await expectNoSideScroll(page);
  expect(errors).toEqual([]);
});

test('partie hors ligne contre les robots', async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.addInitScript((p) => localStorage.setItem('toc.profile', JSON.stringify(p)), PROFILE);
  await page.goto('./#/accueil');
  await expect(page.getByText('Salut Frédo !')).toBeVisible();
  await couperReseau(page, context);
  await page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await page.getByRole('button', { name: /^4 joueurs/ }).click();
  await page.getByRole('button', { name: 'Jouer !' }).click();
  await expect(page.locator('.game')).toBeVisible({ timeout: 10_000 });
  const hint = page.locator('.g-hint b');

  // Échange : une carte pour le partenaire.
  await expect(hint).toHaveText('Échange', { timeout: 10_000 });
  await expect(page.locator('.hand .pcard')).toHaveCount(5);
  await page.locator('.hand .pcard').first().click();
  await page.getByRole('button', { name: 'Donner' }).click();

  // Notre tour : on joue la première carte qui a un coup (ou on défausse).
  await expect(hint).toHaveText('À toi, Frédo !', { timeout: 20_000 });
  const cards = page.locator('.hand .pcard');
  const play = page.locator('.g-play:not([hidden])');
  // force : dans l'éventail, une carte voisine peut chevaucher un instant celle qu'on touche.
  for (let i = 0; i < (await cards.count()) && !(await play.count()); i++) {
    await cards.nth(i).click({ force: true });
    if (!(await play.count()) && (await page.locator('.pawn--pick').count())) await page.locator('.pawn--pick').first().click({ force: true });
    if (!(await play.count())) await cards.nth(i).click({ force: true });
  }
  await play.click({ timeout: 10_000 });
  // Les robots enchaînent, puis la partie continue.
  await expect(page.locator('.g-top__turn')).not.toHaveText('À toi de jouer, Frédo', { timeout: 10_000 });
  await expectNoSideScroll(page);
  expect(errors).toEqual([]);
});

test('le 7 qui ne peut que refaire un tour : on choisit entre le tour et la défausse', async ({ page, context }) => {
  const errors = watchErrors(page);
  await openLocalGame(page, context);
  // Une seule bille dehors, sur le trou d'entrée de sa maison : avec 7 pas elle dépasserait le fond.
  await pose(page, ['7S0'], { '0.0': 63 });
  await page.locator('.hand .pcard').first().click({ force: true });
  // La question est posée sous la consigne, jamais sur le plateau.
  const choice = page.locator('.sv-ask button');
  await expect(choice).toHaveText(['Refaire un tour', 'Défausser ma main']);
  // Rien n'est joué d'office : pas de bouton tant que le joueur n'a pas choisi.
  await expect(page.locator('.g-play:not([hidden])')).toHaveCount(0);
  await choice.filter({ hasText: 'Défausser ma main' }).click();
  await page.getByRole('button', { name: 'Défausser', exact: true }).click();
  await expect.poll(async () => (await gameNow(page)).hand.length).toBe(0);
  // La bille n'a pas bougé : elle n'a pas refait de tour.
  expect((await gameNow(page)).pawns[0][0]).toBe(63);

  // Même situation, l'autre choix : la bille dépasse sa maison et repart pour un tour (7 pas : le départ, puis 6 trous).
  await pose(page, ['7S0'], { '0.0': 63 });
  await page.locator('.hand .pcard').first().click({ force: true });
  await choice.filter({ hasText: 'Refaire un tour' }).click();
  await page.getByRole('button', { name: 'Jouer !' }).click();
  await expect.poll(async () => (await gameNow(page)).pawns[0][0]).toBe(6);
  expect(errors).toEqual([]);
});

test('retour haptique : la donne, une carte, « Donner » et « à toi » font vibrer le téléphone', async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.addInitScript((p) => {
    localStorage.setItem('toc.profile', JSON.stringify(p));
    // La vibration du téléphone est remplacée par un carnet : chaque motif demandé y est noté.
    const log: unknown[] = [];
    Object.assign(window, { __vib: log });
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (v: unknown) => { log.push(v); return true; } });
  }, PROFILE);
  const vibrations = () => page.evaluate(() => (window as unknown as { __vib: unknown[] }).__vib);
  await page.goto('./#/accueil');
  await couperReseau(page, context);
  await page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await page.getByRole('button', { name: /^4 joueurs/ }).click();
  await page.getByRole('button', { name: 'Jouer !' }).click();
  await expect(page.locator('.game')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 10_000 });
  await page.locator('.hand .pcard').first().click();
  await page.getByRole('button', { name: 'Donner' }).click();
  // Dans l'ordre : la donne claque, ma carte, « Donner », la carte du partenaire, puis « à toi ».
  await expect.poll(vibrations, { timeout: 20_000 }).toEqual([HAPTICS.donne, HAPTICS.carte, HAPTICS.jouer, HAPTICS.carte, HAPTICS.tour]);

  // Vibrations coupées dans la pause : choisir une carte ne fait plus rien vibrer.
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('switch', { name: 'Vibrations' }).click();
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.locator('.hand .pcard').first().click({ force: true });
  await expect(page.locator('.hand .pcard[aria-pressed="true"]')).toHaveCount(1);
  expect(await vibrations()).toHaveLength(5);
  expect(errors).toEqual([]);
});

test('retour haptique sur iPhone : chaque geste bascule un vrai interrupteur, et la partie se joue', async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.addInitScript((p) => {
    localStorage.setItem('toc.profile', JSON.stringify(p));
    // Le réglage « Vibrations » allumé (sur iPhone, il est coupé d'office).
    localStorage.setItem('toc.vibrations', '1');
    // Comme sur iPhone : pas de vibration pour les pages web, mais l'interrupteur natif existe.
    Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: undefined });
    Object.defineProperty(Navigator.prototype, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1' });
    if (!('switch' in HTMLInputElement.prototype)) Object.defineProperty(HTMLInputElement.prototype, 'switch', { configurable: true, get() { return (this as HTMLInputElement).hasAttribute('switch'); } });
    // Le carnet : chaque bascule d'un interrupteur caché, et si elle vient d'un vrai toucher.
    const log: boolean[] = [];
    Object.assign(window, { __tics: log });
    document.addEventListener('click', (e) => { if (e.target instanceof HTMLInputElement && e.target.hasAttribute('switch')) log.push(e.isTrusted); }, true);
  }, PROFILE);
  const tics = () => page.evaluate(() => (window as unknown as { __tics: boolean[] }).__tics);
  await page.goto('./#/accueil');
  await couperReseau(page, context);
  await page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await page.getByRole('button', { name: /^4 joueurs/ }).click();
  await page.getByRole('button', { name: 'Jouer !' }).click();
  await expect(page.locator('.game')).toBeVisible({ timeout: 10_000 });
  const hint = page.locator('.g-hint b');
  await expect(hint).toHaveText('Échange', { timeout: 10_000 });

  // Une carte : un seul vrai toucher sur son interrupteur, et elle est choisie (pas choisie puis reposée).
  await page.locator('.hand .pcard').first().click();
  await expect(page.locator('.hand .pcard[aria-pressed="true"]')).toHaveCount(1);
  expect(await tics()).toEqual([true]);
  await page.getByRole('button', { name: 'Donner' }).click();
  await expect(hint).toHaveText('À toi, Frédo !', { timeout: 20_000 });
  expect(await tics()).toEqual([true, true]);

  // Un coup complet du bout du doigt : carte, bille s'il faut, « Jouer ! ». Le toucher passe d'abord par l'interrupteur
  // et n'arrive au bouton qu'un instant après : on attend son effet avant le geste suivant, comme le ferait un doigt.
  const cards = page.locator('.hand .pcard');
  const chosen = page.locator('.hand .pcard[aria-pressed="true"]');
  const play = page.locator('.g-play:not([hidden])');
  for (let i = 0; i < (await cards.count()) && !(await play.count()); i++) {
    await cards.nth(i).click({ force: true });
    await expect(chosen).toHaveCount(1);
    if (!(await play.count()) && (await page.locator('.pawn--pick').count())) {
      await page.locator('.pawn--pick').first().click({ force: true });
      await page.waitForTimeout(150);
    }
    if (!(await play.count())) {
      await cards.nth(i).click({ force: true });
      await expect(chosen).toHaveCount(0);
    }
  }
  await play.click({ timeout: 10_000 });
  await expect(page.locator('.g-top__turn')).not.toHaveText('À toi de jouer, Frédo', { timeout: 10_000 });
  const all = await tics();
  expect(all.length).toBeGreaterThanOrEqual(4);
  expect(all.every(Boolean)).toBe(true);
  expect(errors).toEqual([]);
});

test('écran de jeu à 6 joueurs : 96 trous et 24 billes', async ({ page, context }) => {
  await page.addInitScript((p) => localStorage.setItem('toc.profile', JSON.stringify(p)), PROFILE);
  await page.goto('./#/accueil');
  await couperReseau(page, context);
  // « Nouvelle partie », puis un toucher sur « 6 joueurs » crée la salle.
  // (Hors ligne, la feuille « Nouvelle partie » lance tout de suite contre des robots : ici, on passe par la salle.)
  await page.evaluate(() => { location.hash = '/salle/nouvelle?n=6'; });
  // L'affiche : trois équipes de deux places.
  await expect(page.locator('.aff-team')).toHaveCount(3);
  await expect(page.locator('.aff-slot')).toHaveCount(6);
  await page.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await page.getByRole('button', { name: 'Lancer la partie' }).click();
  await expect(page.locator('.game')).toBeVisible({ timeout: 10_000 });
  // 96 trous de circuit + 6 × (4 maison + 4 réserve)
  await expect(page.locator('.board .hole')).toHaveCount(96 + 6 * 8);
  await expect(page.locator('.board .pawn')).toHaveCount(24);
  await expect(page.locator('.seat-av')).toHaveCount(6);
});

test('le fond de la page et la barre d’état prennent la couleur de chaque écran', async ({ page }) => {
  await page.addInitScript((p) => localStorage.setItem('toc.profile', JSON.stringify(p)), PROFILE);
  await page.goto('./');
  const vus = new Set<string>();
  for (const r of ['/accueil', '/amis', '/classement', '/albums', '/boutique', '/atelier', '/solo?n=4']) {
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForTimeout(900);
    const c = await page.evaluate(() => {
      const e = document.querySelector('.game, .fit')!, hex = document.createElement('i');
      hex.style.color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content;
      document.body.append(hex);
      const barre = getComputedStyle(hex).color;
      hex.remove();
      return { ecran: getComputedStyle(e).backgroundColor, page: getComputedStyle(document.body).backgroundColor, racine: getComputedStyle(document.documentElement).backgroundColor, barre };
    });
    expect(c, r).toEqual({ ecran: c.ecran, page: c.ecran, racine: c.ecran, barre: c.ecran });
    vus.add(c.ecran);
  }
  expect(vus.size).toBeGreaterThan(3);
});

test('Rebondissements : la variante se choisit, et la carte est à portée de pouce sans rien couvrir', async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.addInitScript((p) => localStorage.setItem('toc.profile', JSON.stringify(p)), PROFILE);
  await page.goto('./?debug#/accueil');
  await couperReseau(page, context);
  // (Hors ligne, la feuille « Nouvelle partie » lance tout de suite contre des robots : ici, on passe par la salle.)
  await page.evaluate(() => { location.hash = '/salle/nouvelle?n=4'; });
  // Le mode se lit sur l'affiche ; un toucher le change, et montre ses 11 cartes à faire défiler.
  await expect(page.locator('.ticket')).toContainText('Classique');
  await page.locator('.ticket').click();
  await page.getByRole('radio', { name: 'Rebondissements' }).click();
  await page.getByRole('button', { name: 'Voir les 11 cartes' }).click();
  await expect(page.locator('.rb-defile .rb-carte')).toHaveCount(11);
  await expectNoSideScroll(page);
  await page.locator('.sheet--rebonds').getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('button', { name: 'C’est bon !' }).click();
  await expect(page.locator('.ticket')).toContainText('Rebondissements');
  await page.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await page.getByRole('button', { name: 'Lancer la partie' }).click();
  const hint = page.locator('.g-hint b');
  await expect(hint).toHaveText('Échange', { timeout: 20_000 });
  await mainPosee(page);
  // (Les robots donnent au même moment, et la main se redessine : on touche la carte là où elle est, sans attendre.)
  await page.evaluate(() => document.querySelector<HTMLElement>('.hand .pcard')!.click());
  await page.getByRole('button', { name: 'Donner' }).click();
  await expect(hint).toHaveText('À toi, Frédo !', { timeout: 20_000 });
  await pose(page, ['7S0', '4H0', '9H0', 'QH0', '3D0'], { '0.0': 27, '0.1': 5, '1.0': 8, '2.0': 18 });
  await page.evaluate(() => (window as unknown as { __toc: { game(): { pose(f: (st: { rebond: { tenus: string[] } }) => void): void } } }).__toc.game().pose((st) => { st.rebond.tenus = ['cape', '', '', '']; }));
  const carte = page.locator('.g-rebond');
  await expect(carte).toBeVisible();
  /** Deux éléments se touchent-ils ? (en pixels de recouvrement) */
  const couvre = (a: string, b: string) => page.evaluate(([x, y]) => {
    const [p, q] = [x, y].map((s) => document.querySelector(s)!.getBoundingClientRect());
    return Math.max(0, Math.min(p.right, q.right) - Math.max(p.left, q.left)) * Math.max(0, Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top));
  }, [a, b]);
  expect(await couvre('.g-rebond', '.board__slab')).toBe(0);
  // Les cartes extrêmes de la main restent choisissables : la carte Rebondissement se pousse.
  await page.locator('.hand .pcard').last().click({ force: true });
  await page.waitForTimeout(400);
  expect(await couvre('.g-rebond', '.hand .pcard[aria-pressed=\'true\']')).toBe(0);
  await page.locator('.hand .pcard').last().click({ force: true });
  // Elle se choisit, vise une bille, et « Jouer ! » reste sous le pouce.
  await carte.click();
  await expect(hint).toHaveText('Cape de héros');
  await page.locator('.pawn--pick').first().click({ force: true });
  await page.waitForTimeout(400);
  await page.locator('.g-play:not([hidden])').click({ timeout: 5000 });
  await expect(page.locator('.rb-annonce')).toBeVisible();
  await expect(page.locator('.pawn--cape')).toHaveCount(1, { timeout: 10_000 });
  // La partie continue : c'est toujours à lui, la carte a quitté sa place, et l'effet en cours se lit en grand.
  await expect(hint).toHaveText('À toi, Frédo !', { timeout: 10_000 });
  await expect(carte).toBeHidden();
  await page.locator('.g-effets > button').click();
  await expect(page.locator('.sheet .rb-carte')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expectNoSideScroll(page);
  expect(errors).toEqual([]);
});

test('revanche contre des robots : on change de mode, et la partie repart pour de bon', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'android', 'une fois suffit');
  const errors = watchErrors(page);
  await openLocalGame(page, context);
  for (const [mode, autre] of [['Rebondissements', 'Classique'], ['Classique', 'Rebondissements']]) {
    // La dernière bille du joueur rentre : son équipe a gagné.
    await pose(page, ['AS0'], { '0.0': 66, '0.1': 67, '0.2': 68, '0.3': 63, '2.0': 65, '2.1': 66, '2.2': 67, '2.3': 68 });
    await page.locator('.hand .pcard').first().click({ force: true });
    const rentrer = page.getByRole('button', { name: 'Rentrer à la maison' }), jouer = page.locator('.g-play:not([hidden])');
    await expect(rentrer.or(jouer).first()).toBeVisible();
    if (await rentrer.count()) await rentrer.click();
    await jouer.click();
    await expect(page.locator('.victory__mode')).toContainText(autre, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Revanche !' }).click();
    await page.getByRole('radio', { name: mode }).click();
    await page.getByRole('button', { name: 'C’est parti !' }).click();
    // Une vraie partie : les cartes arrivent, le décor suit le mode, et le tour du joueur revient.
    await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 15_000 });
    await expect(page.locator('.pile__rebond')).toHaveCount(mode === 'Rebondissements' ? 1 : 0);
    expect(await page.evaluate(() => document.documentElement.classList.contains('in-game'))).toBe(true);
    await mainPosee(page);
    await page.evaluate(() => document.querySelector<HTMLElement>('.hand .pcard')!.click());
    await page.getByRole('button', { name: 'Donner' }).click();
    await expect(page.locator('.g-hint b')).toHaveText('À toi, Frédo !', { timeout: 40_000 });
  }
  expect(errors).toEqual([]);
});
