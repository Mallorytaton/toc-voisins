// Finir dans l'app une partie commencée sur un vrai plateau : la saisie sur un téléphone, puis chacun retrouve sa main sur le sien.
import { type Page, expect, test } from '@playwright/test';
import { FauxFirebase } from './faux-firebase';
import { aJour, etat, jouer, joueur } from './table';

test.setTimeout(150_000);
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'android', 'une fois suffit'); });

/** Touche un point du plan (repère 360 × 360 du jeu). */
async function toucher(p: Page, x: number, y: number) {
  const r = (await p.locator('.rp-plateau').boundingBox())!, k = r.width / 366;
  await p.mouse.move(r.x + (x + 3) * k, r.y + (y + 3) * k);
  await p.mouse.down();
  await p.mouse.up();
}
/** TOC_PHOTOS=<dossier> : garde une image des étapes, pour les regarder. */
const photo = async (p: Page, nom: string) => { if (process.env.TOC_PHOTOS) { await p.waitForTimeout(600); await p.screenshot({ path: `${process.env.TOC_PHOTOS}/${nom}.png` }); } };
const groupe = (p: Page, nom: RegExp) => p.getByRole('radiogroup', { name: nom });
const choisir = async (p: Page, cartes: string[]) => { for (const c of cartes) await p.locator('.rp-touche').filter({ has: p.locator('b', { hasText: new RegExp(`^${c}$`) }) }).click(); };
const rangs = async (p: Page) => (await etat(p))!;
const main = (p: Page, place: number) => p.evaluate((s) => (window as unknown as { __toc: { game(): { state: { hands: string[][] } } } }).__toc.game().state.hands[s].map((c) => c.slice(0, -2)), place);

async function poserLesBilles(p: Page) {
  await p.goto('./?debug#/reprise');
  await p.getByRole('button', { name: 'Poser les billes' }).click();
  // Rouge, en bas : une bille sur le parcours, une au fond de sa maison. Puis une jaune, directement dans la sienne.
  await toucher(p, 244.4, 244.4);
  await toucher(p, 180, 273.15);
  await toucher(p, 180, 86.85);
  await expect(p.locator('.rp-palette .rp-c')).toHaveText(['× 2', '× 4', '× 3', '× 4']);
  // Une bille mal placée : on la touche, elle revient.
  await toucher(p, 217.26, 51.2);
  await expect(p.locator('.rp-palette .rp-c')).toHaveText(['× 2', '× 4', '× 2', '× 4']);
  await toucher(p, 217.26, 51.2);
  await expect(p.locator('.rp-palette .rp-c')).toHaveText(['× 2', '× 4', '× 3', '× 4']);
  await p.getByRole('button', { name: 'C’est la même chose !' }).click();
}

test('au milieu d’une donne : chacun choisit ses cartes, puis les retrouve sur son téléphone et joue', async ({ browser, baseURL }) => {
  const f = new FauxFirebase();
  const hote = await joueur(browser, f, baseURL!, 'Fredo', 'tuque', 'coral'), ami = await joueur(browser, f, baseURL!, 'Zoe', 'h1-42322b80580505', 'teal'), p = hote.page;
  await poserLesBilles(p);
  await groupe(p, /cartes en main/).getByRole('radio', { name: /^Oui/ }).click();
  await groupe(p, /distribué/).getByRole('radio', { name: 'Vert' }).click();
  await groupe(p, /de jouer/).getByRole('radio', { name: 'Rouge' }).click();
  await p.getByRole('button', { name: 'Passer aux cartes' }).click();
  await p.getByRole('button', { name: 'Choisir mes cartes' }).click();
  await choisir(p, ['5', 'R', '9']);
  await p.getByRole('button', { name: 'C’est bon, 3 cartes' }).click();
  // Le téléphone passe : rien de la main de Rouge ne reste à l'écran.
  await expect(p.locator('.rp-rideau')).toContainText('Bleu');
  expect(await p.locator('.rp-main, .reprise .pcard').count()).toBe(0);
  for (const cartes of [['A', '2'], ['10', 'D', '3'], ['R', '7', '6']]) {
    await p.getByRole('button', { name: 'C’est moi !' }).click();
    await expect(p.locator('.rp-main .pcard')).toHaveCount(0);
    await choisir(p, cartes);
    await p.getByRole('button', { name: /^C’est bon/ }).click();
  }
  await expect(p.locator('.rp-ligne').first()).toContainText('1 sur le parcours, 1 à la maison');
  await p.getByRole('button', { name: 'Ouvrir la table' }).click();
  await p.waitForURL(/#\/salle\/\d{4}$/, { timeout: 20_000 });
  const code = p.url().match(/(\d{4})$/)![1];
  // La table n'est annoncée à personne, et la main des autres n'est pas dans ce que tout le monde lit.
  expect(JSON.stringify(f.lire(`v2/rooms/${code}/meta`))).not.toMatch(/"(R|K)[SHDC]0"/);
  // L'ami entre : on ne l'assoit pas d'office, il touche sa couleur.
  await ami.page.goto(`./?debug#/salle/${code}`);
  await expect(ami.page.locator('.aff-recit')).toContainText('Touche ta couleur', { timeout: 20_000 });
  await photo(ami.page, 'salle-ami');
  await ami.page.getByRole('button', { name: 'Je suis vert' }).getByText('Vert').click({ timeout: 10_000 });
  await expect.poll(() => f.lire(`v2/rooms/${code}/seats/3`)).toBe('uid-Zoe');
  await expect(p.locator('.aff-slot', { hasText: 'Zoe' })).toHaveCount(1);
  await photo(p, 'salle-hote');
  await p.getByRole('button', { name: 'Montrer le code !' }).click();
  await expect(p.locator('.rp-code')).toHaveText(`TOC-${code}`);
  await photo(p, 'code');
  await p.getByRole('button', { name: 'Fermer' }).click();
  await p.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await p.getByRole('button', { name: 'Lancer la partie' }).click();
  for (const { page } of [hote, ami]) await expect(page.locator('.game')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await rangs(p))?.phase, { timeout: 15_000 }).toBe('play');
  expect((await rangs(p)).turn).toBe(0);
  expect(await main(p, 0)).toEqual(['5', 'K', '9']);
  await expect.poll(() => main(ami.page, 3), { timeout: 10_000 }).toEqual(['K', '7', '6']);
  const pions = await ami.page.evaluate(() => (window as unknown as { __toc: { game(): { state: { pawns: { p: number }[][] } } } }).__toc.game().state.pawns.map((b) => b.map((x) => x.p).filter((x) => x >= 0)));
  expect(pions[0]).toHaveLength(2);
  expect([pions[1].length, pions[2].length, pions[3].length]).toEqual([0, 1, 0]);
  await p.waitForTimeout(1500);
  await photo(p, 'partie-rouge');
  await photo(ami.page, 'partie-vert');
  // La partie se joue pour de bon : Rouge, deux robots, puis Vert.
  await jouer(p);
  await jouer(ami.page);
  await aJour(f, code, p, 15_000);
  expect(hote.erreurs.concat(ami.erreurs)).toEqual([]);
});

test('entre deux donnes : l’app distribue la suite, et la partie commence par l’échange', async ({ browser, baseURL }) => {
  const f = new FauxFirebase(), hote = await joueur(browser, f, baseURL!, 'Fredo', 'tuque', 'coral'), p = hote.page;
  await poserLesBilles(p);
  await groupe(p, /cartes en main/).getByRole('radio', { name: /^Non/ }).click();
  await groupe(p, /distribuer/).getByRole('radio', { name: 'Rouge' }).click();
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByRole('button', { name: 'Ouvrir la table' }).click();
  await p.waitForURL(/#\/salle\/\d{4}$/, { timeout: 20_000 });
  await p.getByRole('button', { name: 'Compléter avec des robots' }).click();
  await p.getByRole('button', { name: 'Lancer la partie' }).click();
  await expect(p.locator('.g-hint b')).toHaveText('Échange', { timeout: 30_000 });
  const st = await rangs(p);
  expect([st.turn, st.main]).toEqual([1, 5]);
  expect(hote.erreurs).toEqual([]);
});

test('poser les billes : le plateau et le bouton tiennent en entier, du petit téléphone à la tablette couchée', async ({ browser, baseURL }) => {
  const f = new FauxFirebase(), { page: p } = await joueur(browser, f, baseURL!, 'Fredo', 'tuque', 'coral');
  await p.goto('./?debug#/reprise');
  await p.getByRole('button', { name: 'Poser les billes' }).click();
  for (const [width, height] of [[320, 568], [375, 667], [884, 1104], [1180, 820]]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(300);
    for (const sel of ['.rp-plateau', '.reprise > .btn']) {
      const r = (await p.locator(sel).boundingBox())!;
      expect([width, sel, r.x >= 0, r.x + r.width <= width, r.y + r.height <= height, r.height > 34]).toEqual([width, sel, true, true, true, true]);
    }
  }
});
