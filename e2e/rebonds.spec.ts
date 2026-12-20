// Les cartes Rebondissement en ligne, à deux téléphones adverses, sur la fausse base : ce qui doit rester secret le reste, et une
// carte qui touche la main de l'autre se règle sans rien lui demander.
import { type Page, expect, test } from '@playwright/test';
import type { FauxFirebase } from './faux-firebase';
import { aJour, donner, jouer, joueur, reveiller, salle, table } from './table';

test.setTimeout(150_000);
test.describe.configure({ mode: 'parallel' });
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'android', 'une fois suffit'); });

interface EtatR {
  v: number; turn: number; dealNo: number; phase: string; handCounts: number[]; pawns: Record<number, { p: number; fresh: boolean }[]>;
  lastCard?: string; rebond: { tenus: string[]; joue: boolean[]; effets?: unknown; demande?: unknown; evts?: Record<string, { c: string; par: number }>; double: number };
}
const lire = (f: FauxFirebase, code: string) => salle(f, code) as unknown as EtatR;
const main = (f: FauxFirebase, code: string, s: number) => {
  const h = f.lire(`v2/hands/${code}/${s}`) as { cards?: Record<string, string>; received?: string } | null;
  return [...Object.values(h?.cards ?? {}), ...(h?.received ? [h.received] : [])];
};
/** Pose une situation : c'est à la place 0, avec ces mains, ces billes et ces Rebondissements. */
function poser(f: FauxFirebase, code: string, o: { mains: Record<number, string[]>; billes?: Record<string, number>; tient?: Record<number, string> }) {
  const st = structuredClone(lire(f, code)) as EtatR, chemins: [string, unknown][] = [];
  const tenus = [0, 1, 2, 3].map((s) => o.tient?.[s] ?? '');
  st.v++;
  st.phase = 'play';
  st.turn = 0;
  st.lastCard = '5S1';
  st.pawns = [0, 1, 2, 3].map((s) => [0, 1, 2, 3].map((i) => ({ p: o.billes?.[`${s}.${i}`] ?? -1, fresh: false })));
  st.handCounts = [0, 1, 2, 3].map((s) => (o.mains[s] ?? ['2C1', '3C1']).length);
  st.rebond = { tenus: tenus.map((c) => (c ? '?' : '')), joue: [false, false], double: -1 };
  for (let s = 0; s < 4; s++) chemins.push([`v2/hands/${code}/${s}`, { cards: o.mains[s] ?? ['2C1', '3C1'], received: '', deal: st.dealNo }]);
  chemins.push([`v2/decks/${code}/rebond`, { pile: ['treve', 'cape', 'double'], tenus }], [`v2/rooms/${code}/state`, st]);
  expect(f.ecrire(chemins as never)).toBe(true);
  // Les refus d'avant (une place pas encore confirmée) ne comptent pas.
  f.lecturesRefusees.length = 0;
}
/** Fredo (place 0) et Zoé (place 1) sont adversaires, la variante est allumée, c'est à Fredo. */
async function partie(browser: Parameters<typeof table>[0], baseURL: string) {
  const t = await table(browser, baseURL, { adverses: true, rebonds: true });
  await donner(t.hote.page);
  await donner(t.ami.page);
  await expect(t.hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  await aJour(t.f, t.code, t.ami.page, 15_000);
  return t;
}
const tenue = (p: Page) => p.evaluate(() => { const g = (window as unknown as { __toc: { game(): { state: { rebond: { tenus: string[] } } } } }).__toc.game(); return g.state.rebond.tenus; });
/** Touche sa carte, une fois qu'elle a fini de se découvrir. */
const jouerCarte = async (p: Page) => { await p.locator('.g-rebond--prete').click({ timeout: 15_000 }); await expect(p.locator('.g-rebond')).toHaveAttribute('aria-pressed', 'true'); };
const go = (p: Page) => p.locator('.g-play:not([hidden])').click({ timeout: 8000 });

test('chacun voit qui tient une carte, jamais laquelle, et rien ne le trahit dans ce que la table reçoit', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'cape', 1: 'boomerang' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['cape', '?', '', '']);
  await expect.poll(() => tenue(ami.page), { timeout: 10_000 }).toEqual(['?', 'boomerang', '', '']);
  expect(JSON.stringify(f.lire(`v2/rooms/${code}`))).not.toMatch(/"boomerang"|"cape"/);
  await expect(hote.page.locator('.seat-av', { hasText: 'Zoe' }).locator('.seat-av__rb')).toBeVisible({ timeout: 15_000 });
  // Sa carte ne couvre ni le plateau ni le bouton.
  await expect(hote.page.locator('.g-rebond')).toBeVisible();
  await jouerCarte(hote.page);
  await go(hote.page);
  await expect(hote.page.locator('.pawn--cape')).toHaveCount(1, { timeout: 12_000 });
  await expect(ami.page.locator('.pawn--cape')).toHaveCount(1, { timeout: 12_000 });
  // C'est encore à lui : il joue sa carte, puis le tour passe.
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 15_000 });
  await jouer(hote.page);
  await expect.poll(() => lire(f, code).turn).toBe(1);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('Pickpocket sur un joueur présent : son téléphone répond tout seul, et personne d’autre n’ouvre sa main', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0', 'QD0'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'pickpocket' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['pickpocket', '', '', '']);
  await jouerCarte(hote.page);
  await hote.page.locator('.rb-cible', { hasText: 'Zoe' }).click();
  await hote.page.locator('.hand .pcard', { hasText: '9' }).click({ force: true });
  await go(hote.page);
  // La loupe passe sur la main de Zoé, sur son téléphone à elle ; chez Fredo, sur un éventail de dos (le verre en montre une copie).
  await Promise.all([expect(ami.page.locator('.rb-guetteur')).toHaveCount(1, { timeout: 12_000 }), expect(hote.page.locator('.game > .rb-eventail')).toHaveCount(1, { timeout: 12_000 })]);
  await expect.poll(() => main(f, code, 1).includes('9S0'), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => lire(f, code).rebond.demande ?? '').toBe('');
  expect([...main(f, code, 0), ...main(f, code, 1)].sort()).toEqual(['6H0', '8H0', '9S0', 'KD0', 'QD0']);
  expect([main(f, code, 0).length, main(f, code, 1).length]).toEqual([2, 3]);
  expect(Object.values(lire(f, code).handCounts)).toEqual([2, 3, 2, 2]);
  // La carte volée arrive dans la main de Fredo, celle qu'il a laissée dans celle de Zoé.
  await expect(ami.page.locator('.hand [data-carte="9S0"]:not(.pcard--route)')).toHaveCount(1, { timeout: 15_000 });
  await expect(hote.page.locator('.hand .pcard:not(.pcard--route)')).toHaveCount(2, { timeout: 15_000 });
  for (const p of [hote.page, ami.page]) await expect(p.locator('.rb-loupe, .rb-eventail, .rb-voile, .rb-guetteur, .rb-fouillee')).toHaveCount(0, { timeout: 10_000 });
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 15_000 });
  expect(f.lecturesRefusees.filter((x) => x.includes('hands'))).toEqual([]);
  // La partie continue avec la carte volée.
  await jouer(hote.page);
  await expect.poll(() => lire(f, code).turn).toBe(1);
  await expect.poll(() => main(f, code, 0).length).toBe(1);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('Mains croisées sur un joueur présent : les deux mains changent de place', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['2H0', '3S0', '6S0'], 1: ['8H0', 'KD0', 'AD0'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'mains' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['mains', '', '', '']);
  await jouerCarte(hote.page);
  await go(hote.page);
  await expect.poll(() => [main(f, code, 0).sort(), main(f, code, 1).sort()], { timeout: 10_000 }).toEqual([['8H0', 'AD0', 'KD0'], ['2H0', '3S0', '6S0']]);
  await expect(hote.page.locator('.hand [data-carte="AD0"]:not(.pcard--route)')).toHaveCount(1, { timeout: 15_000 });
  await expect(ami.page.locator('.hand [data-carte="6S0"]:not(.pcard--route)')).toHaveCount(1, { timeout: 15_000 });
  await jouer(hote.page);
  await expect.poll(() => lire(f, code).turn).toBe(1);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

for (const cas of ['parti', 'muet'] as const) test(`Pickpocket sur un téléphone ${cas} : la partie ne s’arrête pas`, async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'pickpocket' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['pickpocket', '', '', '']);
  // Le téléphone de Zoé s'endort, mais la table le croit encore là : la question part, personne n'y répond.
  f.endormir(ami.ctx);
  f.ecrire([[`v2/rooms/${code}/presence/uid-Zoe`, true]]);
  await jouerCarte(hote.page);
  await hote.page.locator('.rb-cible', { hasText: 'Zoe' }).click();
  await hote.page.locator('.hand .pcard', { hasText: '9' }).click({ force: true });
  await go(hote.page);
  await expect.poll(() => lire(f, code).rebond.demande ?? '', { timeout: 10_000 }).not.toBe('');
  // Parti : le serveur finit par s'en apercevoir, on ouvre sa main à sa place. Muet (il dort, ou son app est trop ancienne pour
  // répondre) : sa main reste fermée, et chacun garde ses cartes.
  if (cas === 'parti') f.ecrire([[`v2/rooms/${code}/presence/uid-Zoe`, false]]);
  await expect.poll(() => lire(f, code).rebond.demande ?? '', { timeout: 25_000 }).toBe('');
  expect([...main(f, code, 0), ...main(f, code, 1)].sort()).toEqual(['6H0', '8H0', '9S0', 'KD0']);
  // La loupe, qui attendait, est repartie.
  await expect(hote.page.locator('.rb-loupe, .rb-eventail')).toHaveCount(0, { timeout: 15_000 });
  if (cas === 'muet') {
    expect(main(f, code, 0).sort()).toEqual(['6H0', '9S0']);
    expect(f.lecturesRefusees.filter((x) => x.includes('hands'))).toEqual([]);
  }
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 15_000 });
  await expect(hote.page.locator('.hand .pcard:not(.pcard--route)')).toHaveCount(2, { timeout: 10_000 });
  // Zoé revient : elle retrouve sa main, carte laissée comprise.
  await reveiller(ami.page);
  await aJour(f, code, ami.page, 15_000);
  await expect(ami.page.locator('.hand [data-carte="9S0"]')).toHaveCount(cas === 'parti' ? 1 : 0, { timeout: 15_000 });
  await jouer(hote.page);
  await expect.poll(() => lire(f, code).turn).toBe(1);
  expect(hote.erreurs).toEqual([]);
});

test('Boomerang : la bille qui frappe repart aussi, et la victime découvre une nouvelle carte', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  // Fredo, à 10 sur le parcours, tombe avec un 6 sur la bille de Zoé (case 26 : à 10 de son départ).
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0'] }, billes: { '0.0': 20, '1.0': 10, '1.1': 30 }, tient: { 1: 'boomerang' } });
  await expect.poll(() => tenue(ami.page), { timeout: 10_000 }).toEqual(['', 'boomerang', '', '']);
  await expect(hote.page.locator('.seat-av', { hasText: 'Zoe' }).locator('.seat-av__rb')).toBeVisible({ timeout: 15_000 });
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 15_000 });
  await hote.page.locator('.hand .pcard', { hasText: '6' }).click({ force: true });
  await go(hote.page);
  await expect.poll(() => lire(f, code).turn, { timeout: 10_000 }).toBe(1);
  const st = lire(f, code);
  expect([st.pawns[0][0].p, st.pawns[1][0].p]).toEqual([-1, -1]);
  expect(Object.values(st.rebond.evts ?? {}).map((e) => `${e.c} ${e.par}`)).toEqual(['boomerang 1']);
  // Zoé repioche : elle sait quoi, Fredo sait seulement qu'elle tient une carte.
  await expect.poll(() => tenue(ami.page), { timeout: 20_000 }).toEqual(['', 'double', '', '']);
  expect(await tenue(hote.page)).toEqual(['', '?', '', '']);
  await expect(ami.page.locator('.g-hint b')).toContainText('À toi', { timeout: 30_000 });
  await expect(ami.page.locator('.g-rebond:not(.g-rebond--vide)')).toHaveAttribute('data-c', 'double', { timeout: 10_000 });
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('téléphone verrouillé pendant un Pickpocket : au retour, la loupe est rangée et la partie continue', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'pickpocket' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['pickpocket', '', '', '']);
  // Zoé ne répond pas : la loupe de Fredo attend, jusqu'à l'annulation.
  f.endormir(ami.ctx);
  f.ecrire([[`v2/rooms/${code}/presence/uid-Zoe`, true]]);
  await jouerCarte(hote.page);
  await hote.page.locator('.rb-cible', { hasText: 'Zoe' }).click();
  await hote.page.locator('.hand .pcard', { hasText: '9' }).click({ force: true });
  await go(hote.page);
  await expect(hote.page.locator('.game > .rb-loupe')).toHaveCount(1, { timeout: 15_000 });
  // L'écran de Fredo s'éteint pendant ce temps, et l'échange se règle sans lui.
  await hote.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
  await expect.poll(() => lire(f, code).rebond.demande ?? '', { timeout: 25_000 }).toBe('');
  await hote.page.waitForTimeout(600);
  await hote.page.evaluate(() => { delete (document as unknown as { hidden?: boolean }).hidden; });
  await reveiller(hote.page);
  await expect(hote.page.locator('.rb-loupe, .rb-eventail, .rb-voile, .rb-fouillee')).toHaveCount(0, { timeout: 8000 });
  await jouer(hote.page);
  expect(hote.erreurs).toEqual([]);
});

test('chat ouvert : l’annonce d’une carte et la loupe du voleur ne passent jamais devant', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  poser(f, code, { mains: { 0: ['6H0', '9S0'], 1: ['8H0', 'KD0'], 3: ['2C1', '3C1'] }, billes: { '0.0': 4, '1.0': 30 }, tient: { 0: 'pickpocket' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['pickpocket', '', '', '']);
  // Zoé écrit à la table pendant que Fredo fouille les poches de Coco.
  await ami.page.waitForTimeout(1500);
  await ami.page.locator('.chat-drawer__write').click();
  await expect(ami.page.locator('.chat-drawer__panel')).toBeVisible();
  await ami.page.evaluate(() => {
    const w = window as unknown as { __vu: number };
    w.__vu = 0;
    const regarder = () => { if (document.querySelector('.rb-annonce, .rb-loupe')) w.__vu++; requestAnimationFrame(regarder); };
    regarder();
  });
  await jouerCarte(hote.page);
  await hote.page.locator('.rb-cible', { hasText: 'Coco' }).click();
  await hote.page.locator('.hand .pcard', { hasText: '9' }).click({ force: true });
  await go(hote.page);
  await expect(hote.page.locator('.rb-annonce')).toBeVisible();
  await expect(ami.page.locator('.g-toast')).toContainText('Fredo joue Pickpocket', { timeout: 10_000 });
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 15_000 });
  expect(await ami.page.evaluate(() => (window as unknown as { __vu: number }).__vu)).toBe(0);
  await expect(ami.page.locator('.chat-drawer__panel')).toBeVisible();
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('Quart de tour : le plateau tourne sur les deux écrans, chacun joue les billes du voisin, puis tout revient', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await partie(browser, baseURL!);
  const h = (a: string) => [a, '2' + a[a.length - 2] + '1', '3' + a[a.length - 2] + '1'];
  poser(f, code, { mains: { 0: h('9S0'), 1: h('8H0'), 2: h('6D0'), 3: h('5C0') }, billes: { '0.0': 10, '1.0': 14, '2.0': 20, '3.0': 30 }, tient: { 0: 'quart' } });
  await expect.poll(() => tenue(hote.page), { timeout: 10_000 }).toEqual(['quart', '', '', '']);
  // Une tablette au milieu de la table montre la même chose, sans main ni secret.
  const tablette = await joueur(browser, f, baseURL!, 'Tablette', 'tuque', 'coral');
  await tablette.page.setViewportSize({ width: 1024, height: 768 });
  await tablette.page.goto(`./?debug&table=${code}`);
  await expect(tablette.page.locator('.game')).toBeVisible({ timeout: 20_000 });
  await jouerCarte(hote.page);
  await hote.page.locator('.hand .pcard', { hasText: '9' }).click({ force: true });
  await go(hote.page);
  for (const { page } of [hote, ami, tablette]) await expect(page.locator('.game--quart')).toBeVisible({ timeout: 15_000 });
  if (process.env.TOC_PHOTOS) await tablette.page.screenshot({ path: `${process.env.TOC_PHOTOS}/tablette-quart.png` });
  // Zoé (place 1) joue la bille de la place 2.
  await jouer(ami.page);
  await expect.poll(() => lire(f, code).turn, { timeout: 10_000 }).not.toBe(1);
  let st = lire(f, code);
  expect(st.pawns[1][0].p).toBe(14);
  expect(st.pawns[2][0].p).not.toBe(20);
  // Les deux robots, puis Fredo, qui joue la bille de Zoé.
  await expect(hote.page.locator('.g-hint')).toContainText('Joue les billes bleues', { timeout: 60_000 });
  const avant = lire(f, code).pawns[0][0].p;
  await jouer(hote.page);
  await expect.poll(() => lire(f, code).turn, { timeout: 10_000 }).toBe(1);
  st = lire(f, code);
  expect(st.pawns[0][0].p).toBe(avant);
  expect(st.rebond.effets ?? null).toBeNull();
  for (const { page } of [hote, ami, tablette]) await expect(page.locator('.game--quart')).toHaveCount(0, { timeout: 15_000 });
  expect(hote.erreurs.concat(ami.erreurs, tablette.erreurs)).toEqual([]);
});
