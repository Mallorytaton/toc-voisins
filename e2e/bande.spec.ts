// Ta bande joue : une table qui s'ouvre se voit tout de suite chez les autres, on la rejoint au lieu d'en ouvrir une deuxième, et le
// mode se change à chaque partie (dans un album, et à la revanche). Plusieurs téléphones, sur la fausse base.
import { type Browser, type Page, expect, test } from '@playwright/test';
import { FauxFirebase } from './faux-firebase';
import { donner, joueur, salle, table } from './table';

test.setTimeout(150_000);
test.describe.configure({ mode: 'parallel' });
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'android', 'une fois suffit'); });

const BANDE: [string, string, string][] = [['Fredo', 'tuque', 'coral'], ['Mimi', 'lunettes', 'yellow'], ['Coco', 'casquette', 'teal'], ['Boss', 'couronne', 'blue']];
const u = (n: string) => 'uid-' + n;
type Ecrits = Parameters<FauxFirebase['ecrire']>[0];
/** Quatre amis ; `n` téléphones allumés, sur la une. `album` : ils ont un album complet (T-4821). */
async function bande(browser: Browser, baseURL: string, n: number, album = false) {
  const f = new FauxFirebase(), w: Ecrits = [];
  for (const [nick, char, color] of BANDE) {
    w.push([`v2/users/${u(nick)}`, { nick, char, color, xp: 900, tokens: 0, points: 0, city: '', code: `${nick.toUpperCase()}#1234` }]);
    for (const [ami] of BANDE) if (ami !== nick) w.push([`v2/friends/${u(nick)}/${u(ami)}`, true]);
    if (album) w.push([`v2/myLeagues/${u(nick)}/4821`, true]);
  }
  if (album) w.push(['v2/leagues/4821', { name: 'Les voisins', n: 4, host: u('Fredo'), createdAt: 1, seats: Object.fromEntries(BANDE.map(([k], i) => [i, u(k)])),
    members: Object.fromEntries(BANDE.map(([name, char, color]) => [u(name), { name, char, color }])), variants: { rebondissements: false } }]);
  f.ecrire(w);
  const t = [];
  for (const b of BANDE.slice(0, n)) {
    const j = await joueur(browser, f, baseURL, ...b);
    await j.page.goto('./?debug#/accueil');
    await expect(j.page.locator('.une-hero')).toBeVisible();
    t.push(j);
  }
  return { f, t };
}
const salleDe = async (p: Page) => { await p.waitForURL(/#\/salle\/\d{4}$/, { timeout: 20_000 }); return p.url().slice(-4); };
const ouvrir = async (p: Page) => { await p.getByRole('button', { name: /Nouvelle partie/ }).click(); await p.getByRole('button', { name: 'Ouvrir la table' }).click(); return salleDe(p); };
const rooms = (f: FauxFirebase) => Object.keys((f.lire('v2/rooms') ?? {}) as object);

test('une table s’ouvre : la une des autres change, et un toucher suffit pour s’y asseoir', async ({ browser, baseURL }) => {
  const { f, t: [fredo, mimi, coco] } = await bande(browser, baseURL!, 3);
  await coco.page.evaluate(() => { location.hash = '/boutique'; });
  await expect(fredo.page.locator('.une-hero')).not.toHaveClass(/une-hero--live/);
  const code = await ouvrir(mimi.page);
  await expect(fredo.page.locator('.une-hero--live .une-hero__title')).toHaveText('La table de Mimi', { timeout: 10_000 });
  await expect(fredo.page.locator('.une-hero__chip')).toHaveText('Il reste 3 places');
  // Ailleurs dans l'app : un bandeau, et la pastille sur La une.
  await expect(coco.page.locator('.invite-banner')).toContainText('Mimi ouvre une table');
  await expect(coco.page.locator('[data-tab="home"] .tabbar__dot')).toHaveText('1');
  await fredo.page.getByRole('button', { name: 'Rejoindre !' }).click();
  expect(await salleDe(fredo.page)).toBe(code);
  await coco.page.locator('.invite-banner').getByRole('button', { name: 'Rejoindre' }).click();
  expect(await salleDe(coco.page)).toBe(code);
  await expect(mimi.page.locator('.aff-recit')).toContainText('3 / 4');
  expect(rooms(f)).toEqual([code]);
  // Mimi s'en va, la table reste ouverte grâce aux deux autres ; tout le monde parti, plus rien ne l'annonce.
  for (const p of [mimi, fredo, coco]) await p.page.evaluate(() => { location.hash = '/accueil'; });
  for (const p of [mimi, fredo, coco]) await expect(p.page.locator('.une-hero--live')).toHaveCount(0, { timeout: 10_000 });
  expect([mimi, fredo, coco].flatMap((p) => p.erreurs)).toEqual([]);
});

test('« Nouvelle partie » propose la table déjà ouverte, par tous les chemins', async ({ browser, baseURL }) => {
  const { f, t: [fredo, mimi] } = await bande(browser, baseURL!, 2);
  const code = await ouvrir(mimi.page);
  await expect(fredo.page.locator('.une-hero--live')).toBeVisible({ timeout: 10_000 });
  // Depuis la une : sa table passe devant, et en ouvrir une autre reste possible.
  await fredo.page.getByRole('button', { name: /Nouvelle partie/ }).click();
  const feuille = fredo.page.getByRole('dialog', { name: 'Nouvelle partie' });
  await expect(feuille).toContainText('Mimi t’attend déjà !');
  await expect(feuille.getByRole('button', { name: 'Ouvrir une autre table' })).toBeVisible();
  await feuille.getByRole('button', { name: 'Annuler' }).click();
  // En invitant quelqu'un d'autre depuis une fiche, ou en défiant un joueur : la question est posée avant de créer quoi que ce soit.
  await fredo.page.evaluate(() => { location.hash = '/salle/nouvelle?n=4&invite=uid-Coco'; });
  await expect(fredo.page.getByRole('heading', { name: 'Mimi t’attend déjà !' })).toBeVisible();
  expect(rooms(f)).toEqual([code]);
  await fredo.page.getByRole('button', { name: /Rejoindre La table de Mimi/ }).click();
  expect(await salleDe(fredo.page)).toBe(code);
  // L'ami qu'on voulait inviter l'est, à cette table.
  await expect.poll(() => (f.lire(`v2/invites/${u('Coco')}/${u('Fredo')}`) as { code?: string } | null)?.code).toBe(code);
  expect(fredo.erreurs.concat(mimi.erreurs)).toEqual([]);
});

test('deux tables ouvertes au même instant : un seul des deux est invité à rejoindre l’autre', async ({ browser, baseURL }) => {
  const { t: [fredo, mimi] } = await bande(browser, baseURL!, 2);
  for (const p of [fredo, mimi]) await p.page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await Promise.all([fredo, mimi].map((p) => p.page.getByRole('button', { name: 'Ouvrir la table' }).click()));
  const codes = await Promise.all([salleDe(fredo.page), salleDe(mimi.page)]);
  expect(codes[0]).not.toBe(codes[1]);
  const autre = (p: Page) => p.locator('.aff-autre');
  await expect.poll(async () => (await Promise.all([fredo, mimi].map((p) => autre(p.page).isVisible()))).filter(Boolean).length, { timeout: 10_000 }).toBe(1);
  const k = (await autre(fredo.page).isVisible()) ? 0 : 1, qui = [fredo, mimi][k];
  await autre(qui.page).click();
  await qui.page.waitForURL(new RegExp(`salle/${codes[1 - k]}$`));
  for (const p of [fredo, mimi]) { await expect(p.page.locator('.aff-recit')).toContainText('2 / 4', { timeout: 10_000 }); await expect(autre(p.page)).toBeHidden(); }
});

test('une table sur invitation ne s’affiche pas chez les autres', async ({ browser, baseURL }) => {
  const { t: [fredo, mimi] } = await bande(browser, baseURL!, 2);
  await ouvrir(mimi.page);
  await expect(fredo.page.locator('.une-hero--live')).toBeVisible({ timeout: 10_000 });
  await mimi.page.getByRole('button', { name: 'Réglages' }).click();
  await mimi.page.getByRole('switch', { name: /Visible par tes amis/ }).click();
  await expect(fredo.page.locator('.une-hero--live')).toHaveCount(0, { timeout: 10_000 });
  await mimi.page.getByRole('switch', { name: /Visible par tes amis/ }).click();
  await expect(fredo.page.locator('.une-hero--live')).toBeVisible({ timeout: 10_000 });
});

test('une bande : le deuxième qui lance l’épisode s’assoit à la table du premier, et le mode se change à chaque épisode', async ({ browser, baseURL }) => {
  const { f, t: [fredo, mimi] } = await bande(browser, baseURL!, 2, true);
  for (const p of [fredo, mimi]) { await p.page.evaluate(() => { location.hash = '/tournoi/4821'; }); await expect(p.page.getByRole('button', { name: 'Jouer l’épisode 1' })).toBeEnabled(); }
  // Le mode se choisit dès la page de l'album.
  await fredo.page.locator('.ticket').click();
  await fredo.page.getByRole('radio', { name: 'Rebondissements' }).click();
  await fredo.page.getByRole('button', { name: 'C’est bon !' }).click();
  await expect(fredo.page.locator('.ticket')).toContainText('Rebondissements');
  await fredo.page.getByRole('button', { name: 'Jouer l’épisode 1' }).click();
  const code = await salleDe(fredo.page), regles = () => (f.lire(`v2/rooms/${code}/meta/variants`) as { rebondissements: boolean }).rebondissements;
  expect(regles()).toBe(true);
  // Mimi lance « le sien » sans avoir rien vu : elle arrive à la même table.
  await mimi.page.evaluate(() => { location.hash = '/salle/nouvelle?n=4&ligue=4821'; });
  expect(await salleDe(mimi.page)).toBe(code);
  expect(rooms(f)).toEqual([code]);
  // À table aussi, celui qui a lancé peut changer d'avis ; l'autre le voit.
  await expect(mimi.page.locator('.ticket')).toContainText('Voir');
  await fredo.page.locator('.ticket').click();
  await fredo.page.getByRole('radio', { name: 'Classique' }).click();
  await fredo.page.getByRole('button', { name: 'C’est bon !' }).click();
  await expect(mimi.page.locator('.ticket')).toContainText('Classique');
  expect(regles()).toBe(false);
  expect(fredo.erreurs.concat(mimi.erreurs)).toEqual([]);
});

test('une bande : épisode lancé au même instant par deux membres, il ne reste qu’une table', async ({ browser, baseURL }) => {
  const { f, t: [fredo, mimi] } = await bande(browser, baseURL!, 2, true);
  await Promise.all([fredo, mimi].map((p) => p.page.evaluate(() => { location.hash = '/salle/nouvelle?n=4&ligue=4821'; })));
  await Promise.all([salleDe(fredo.page), salleDe(mimi.page)]);
  await expect.poll(() => rooms(f).length, { timeout: 10_000 }).toBe(1);
  for (const p of [fredo, mimi]) await p.page.waitForURL(new RegExp(`salle/${rooms(f)[0]}$`));
  for (const p of [fredo, mimi]) await expect(p.page.locator('.aff-recit')).toContainText('2 / 4', { timeout: 10_000 });
  expect(fredo.erreurs.concat(mimi.erreurs)).toEqual([]);
});

test('qui est prévenu : tous tes amis pour une table ouverte, les seuls membres pour une bande, personne contre des robots', async ({ browser, baseURL }) => {
  // Boss est ami de Fredo sans être de l'album : Fredo, Mimi, Coco et Zoe y jouent, et Zoe n'est pas une amie de Fredo.
  const { f, t: [fredo] } = await bande(browser, baseURL!, 1);
  const membres: [string, string, string][] = [BANDE[0], BANDE[1], BANDE[2], ['Zoe', 'chignon', 'violet']];
  f.ecrire([['v2/leagues/4821', { name: 'Les voisins', n: 4, host: u('Fredo'), createdAt: 1, seats: Object.fromEntries(membres.map(([k], i) => [i, u(k)])),
    members: Object.fromEntries(membres.map(([name, char, color]) => [u(name), { name, char, color }])), variants: { rebondissements: false } }], [`v2/myLeagues/${u('Fredo')}/4821`, true]]);
  const envois: { to: string[]; kind: string; code: string }[] = [];
  fredo.page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/notify')) envois.push(r.postDataJSON() as (typeof envois)[0]); });
  const feuille = fredo.page.getByRole('dialog', { name: 'Nouvelle partie' });
  const ouvrirFeuille = async (qui: string) => { await fredo.page.getByRole('button', { name: /Nouvelle partie/ }).click(); await feuille.getByRole('radio', { name: qui }).click(); };
  const accueil = async () => { await fredo.page.evaluate(() => { location.hash = '/accueil'; }); await expect(fredo.page.locator('.une-hero')).toBeVisible(); };

  // Des robots : la partie part, personne n'en sait rien.
  await ouvrirFeuille('Des robots');
  await expect(feuille).toContainText('Personne n’est prévenu');
  await feuille.getByRole('button', { name: 'Jouer !' }).click();
  await expect(fredo.page.locator('.game')).toBeVisible({ timeout: 20_000 });
  expect(envois).toEqual([]);
  const annonce = () => (f.lire(`v2/status/${u('Fredo')}`) as { state: string; table?: string } | null);
  expect([annonce()?.state, annonce()?.table]).toEqual(['game', undefined]);
  await accueil();

  // Un album : ses membres, amis ou pas, et eux seuls.
  await ouvrirFeuille('Les voisins');
  await expect(feuille).toContainText('Seuls ses joueurs sont prévenus : Mimi, Coco et Zoe.');
  await feuille.getByRole('button', { name: 'Jouer l’épisode 1' }).click();
  const album = await salleDe(fredo.page);
  await expect.poll(() => envois.length).toBe(1);
  expect([envois[0].kind, envois[0].code, envois[0].to.sort()]).toEqual(['leagueGame', album, [u('Coco'), u('Mimi'), u('Zoe')]]);
  await accueil();

  // Tous tes amis : chacun est prévenu, une fois, et personne d'autre.
  await ouvrirFeuille('Mes amis');
  await expect(feuille).toContainText('Tous tes amis sont prévenus');
  await feuille.getByRole('button', { name: 'Ouvrir la table' }).click();
  const code = await salleDe(fredo.page);
  await expect.poll(() => envois.length).toBe(2);
  expect([envois[1].kind, envois[1].code, envois[1].to.sort()]).toEqual(['invite', code, [u('Boss'), u('Coco'), u('Mimi')]]);
  // Il ouvre une table et revient en arrière avant qu'elle s'affiche : personne n'est prévenu, et il n'est plus annoncé nulle part.
  await accueil();
  await fredo.page.evaluate(() => { localStorage.removeItem('toc.appel'); location.hash = '/salle/nouvelle?n=4&autre=1'; setTimeout(() => { location.hash = '/accueil'; }, 5); });
  await fredo.page.waitForTimeout(1500);
  expect(envois.length).toBe(2);
  expect((f.lire(`v2/status/${u('Fredo')}`) as { table?: string }).table).toBeUndefined();
  await fredo.page.evaluate(() => localStorage.setItem('toc.appel', String(Date.now())));
  // Il se ravise et en rouvre une aussitôt : on ne dérange pas tout le monde une deuxième fois.
  await accueil();
  await fredo.page.evaluate(() => { location.hash = '/salle/nouvelle?n=4&autre=1'; });
  await salleDe(fredo.page);
  await fredo.page.waitForTimeout(800);
  expect(envois.length).toBe(2);
  expect(fredo.erreurs).toEqual([]);
});

test('un ami ne voit pas la partie d’une bande dont il ne fait pas partie', async ({ browser, baseURL }) => {
  const { f, t: [fredo, mimi] } = await bande(browser, baseURL!, 2);
  f.ecrire([['v2/leagues/4821', { name: 'Sans Mimi', n: 4, host: u('Fredo'), createdAt: 1, seats: { 0: u('Fredo'), 1: u('Coco'), 2: u('Boss'), 3: u('Zoe') },
    members: { [u('Fredo')]: { name: 'Fredo', char: 'tuque', color: 'coral' }, [u('Coco')]: { name: 'Coco', char: 'casquette', color: 'teal' }, [u('Boss')]: { name: 'Boss', char: 'couronne', color: 'blue' }, [u('Zoe')]: { name: 'Zoe', char: 'chignon', color: 'violet' } }, variants: {} }], [`v2/myLeagues/${u('Fredo')}/4821`, true]]);
  await fredo.page.evaluate(() => { location.hash = '/salle/nouvelle?n=4&ligue=4821'; });
  const code = await salleDe(fredo.page);
  // La présence de Fredo annonce sa table ; le téléphone de Mimi la lit, voit que sa place n'y est pas, et n'en dit rien.
  await expect.poll(() => (f.lire(`v2/status/${u('Fredo')}`) as { table?: string } | null)?.table).toBe(code);
  await mimi.page.waitForTimeout(1200);
  await expect(mimi.page.locator('.une-hero--live, .invite-banner')).toHaveCount(0);
  await mimi.page.getByRole('button', { name: /Nouvelle partie/ }).click();
  await expect(mimi.page.getByRole('dialog', { name: 'Nouvelle partie' }).locator('.tablee')).toHaveCount(0);
});

test('revanche : l’hôte allume les Rebondissements, et la partie suivante se joue avec, sur les deux téléphones', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  await donner(hote.page);
  await donner(ami.page);
  await expect(hote.page.locator('.g-hint b')).toContainText('À toi', { timeout: 60_000 });
  expect((salle(f, code) as unknown as { rebond?: unknown }).rebond ?? '').toBe('');
  // La partie se termine.
  const st = structuredClone(salle(f, code)) as unknown as { v: number; phase: string; winner: number };
  Object.assign(st, { v: st.v + 1, phase: 'over', winner: 0 });
  expect(f.ecrire([[`v2/rooms/${code}/state`, st as never]])).toBe(true);
  for (const p of [hote, ami]) await expect(p.page.locator('.victory__mode')).toContainText('Classique', { timeout: 20_000 });
  await expect(ami.page.locator('.victory__mode')).toContainText('Voir');
  await hote.page.locator('.victory__mode').click();
  await hote.page.getByRole('radio', { name: 'Rebondissements' }).click();
  await hote.page.getByRole('button', { name: 'C’est bon !' }).click();
  for (const p of [hote, ami]) await expect(p.page.locator('.victory__mode')).toContainText('Rebondissements');
  // L'ami dit oui tout de suite ; l'hôte revoit d'abord les règles, déjà réglées sur son dernier choix.
  await ami.page.getByRole('button', { name: /^Revanche/ }).click();
  await hote.page.getByRole('button', { name: /^Revanche/ }).click();
  const feuille = hote.page.getByRole('dialog', { name: 'On joue comment ?' });
  await expect(feuille).toContainText('La revanche');
  await expect(feuille.getByRole('radio', { name: 'Rebondissements' })).toHaveAttribute('aria-checked', 'true');
  await feuille.getByRole('button', { name: 'C’est parti !' }).click();
  // Nouvelle donne, avec le paquet des Rebondissements sur le plateau, et tout le monde peut jouer.
  for (const p of [hote, ami]) { await expect(p.page.locator('.victory')).toHaveCount(0, { timeout: 20_000 }); await expect(p.page.locator('.pile__rebond')).toBeVisible({ timeout: 20_000 }); }
  await Promise.all([donner(hote.page), donner(ami.page)]);
  await expect.poll(() => salle(f, code).phase, { timeout: 30_000 }).toBe('play');
  expect((f.lire(`v2/decks/${code}/rebond/pile`) as object | null) && Object.keys(f.lire(`v2/decks/${code}/rebond/pile`) as object).length).toBe(14);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});
