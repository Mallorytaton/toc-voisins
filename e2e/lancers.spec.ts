// Les réactions que les billes se lancent, et les pronostics : deux téléphones et des robots, sur la fausse base.
import { type Page, expect, test } from '@playwright/test';
import { donner, salle, table } from './table';

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'android', 'une fois suffit'); });
test.setTimeout(120_000);

/** Ouvre la fenêtre des réactions et choisit ce qu'on lance. */
async function lancer(page: Page, quoi: string, sur?: string) {
  await page.locator('.emote-btn').click();
  await page.getByRole('button', { name: quoi, exact: true }).click();
  if (sur) await page.locator('.pop__qui').getByRole('button', { name: sur }).click();
}

test('une tomate se voit sur les deux téléphones, et une réaction d’une ancienne version reste une bulle', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  for (const { page } of [hote, ami]) await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 20_000 });
  await hote.page.waitForTimeout(1800);

  // Fredo vise son amie : la tache est sur le visage de Zoe chez lui, et sur la bille qui surgit chez elle.
  await lancer(hote.page, 'Tomate', 'Zoe');
  await expect(hote.page.locator('.seat-av .jet-tache')).toHaveCount(1, { timeout: 5_000 });
  await expect(ami.page.locator('.boum-peek .jet-tache')).toHaveCount(1, { timeout: 5_000 });
  // Les téléphones pas à jour lisent ce texte dans une bulle.
  expect(f.lire(`v2/rooms/${code}/emotes/0`)).toMatchObject({ k: 'tomate', a: 2, t: '🍅 pour Zoe' });

  // Trop vite : on ne bombarde pas la table.
  await hote.page.waitForTimeout(200);
  // Zoe répond d'une main : deux mains chez chacun.
  await lancer(ami.page, 'Tope là !');
  for (const { page } of [hote, ami]) await expect(page.locator('.jet--main')).toHaveCount(2, { timeout: 5_000 });
  for (const { page } of [hote, ami]) await expect(page.locator('.jet--main')).toHaveCount(0, { timeout: 8_000 });

  // Une ancienne version envoie un simple texte ; un lancer abîmé se lit pareil.
  for (const [t, reste] of [['Bien joué !', {}], ['Coucou', { k: 'fusee', a: 0 }], ['Raté', { k: 'tomate', a: 9 }]] as const) {
    f.ecrire([[`v2/rooms/${code}/emotes/2`, { t, at: Date.now() + 5, ...reste }]]);
    await expect(hote.page.locator('.emote-bubble')).toHaveText(t, { timeout: 5_000 });
  }
  // Rien ne reste accroché à l'écran.
  await expect(hote.page.locator('.jet, .jet-mot, .jet-ombre, .jet-tache')).toHaveCount(0, { timeout: 9_000 });
  expect([...hote.erreurs, ...ami.erreurs]).toEqual([]);
});

test('tout le monde voit tout : les douze réactions, même quand elles ne sont pas pour soi', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!);
  for (const { page } of [hote, ami]) await expect(page.locator('.g-hint b')).toHaveText('Échange', { timeout: 20_000 });
  await hote.page.waitForTimeout(1800);
  // Plus aucune phrase toute faite : douze réactions, et c'est tout.
  await hote.page.locator('.emote-btn').click();
  await expect(hote.page.locator('.pop--emotes .pop__lancers > button')).toHaveCount(12);
  await expect(hote.page.locator('.pop--emotes > button, .pop__emoji')).toHaveCount(0);
  await hote.page.locator('.emote-btn').click();

  // Fredo vise un robot (place 1) : Zoe, qui n'y est pour rien, voit la tache sur le visage du robot.
  const voisin = await ami.page.locator('.seat-av__name').allTextContents();
  expect(voisin.length).toBe(4);
  await hote.page.locator('.emote-btn').click();
  await hote.page.getByRole('button', { name: 'Tarte', exact: true }).click();
  await hote.page.locator('.pop__qui > button').first().click();
  await expect(ami.page.locator('.seat-av .jet-tache')).toHaveCount(1, { timeout: 5_000 });
  await expect(ami.page.locator('.boum-peek')).toHaveCount(0);

  // Chacune des douze, de Zoe vers un robot (la main : vers Fredo), vue par les deux téléphones sans la moindre erreur.
  const mots = { coeur: 'Smack', bouquet: 'Bravo', couronne: 'Champion', main: 'Clap', tomate: 'Splatch', neige: 'Pouf', tarte: 'Splotch', ballon: 'Plouf', poulet: 'Couic', enclume: 'Clonc', orage: 'Zap', reveil: 'Dring' };
  for (const [k, mot] of Object.entries(mots)) {
    f.ecrire([[`v2/rooms/${code}/emotes/2`, { t: k, k, a: k === 'main' ? 0 : 3, at: Date.now() + 5 }]]);
    await expect(hote.page.locator('.jet-mot', { hasText: mot }), k).toBeVisible({ timeout: 6_000 });
    await expect(hote.page.locator('.jet-mot', { hasText: mot }), k).toHaveCount(0, { timeout: 6_000 });
  }
  await expect(hote.page.locator('.emote-bubble')).toHaveCount(0);
  await expect(hote.page.locator('.jet, .jet-mot, .jet-image, .jet-tache, .jet-eclair, .jet-onde')).toHaveCount(0, { timeout: 9_000 });
  expect([...hote.erreurs, ...ami.erreurs]).toEqual([]);
});

test('les pronostics : on vote en secret, la réponse tombe au premier BOUM, le verdict à la fin', async ({ browser, baseURL }) => {
  const { f, code, hote, ami } = await table(browser, baseURL!, { pronos: true });
  for (const { page } of [hote, ami]) await expect(page.getByText('Tes pronostics')).toBeVisible({ timeout: 20_000 });
  // Il faut répondre aux deux questions.
  const ok = hote.page.getByRole('button', { name: 'C’est voté !' });
  await expect(ok).toBeDisabled();
  const premiers = hote.page.getByRole('radiogroup', { name: 'Qui fera le premier BOUM ?' }).getByRole('radio');
  await expect(premiers).toHaveCount(4);
  await premiers.nth(1).click();
  await expect(ok).toBeDisabled();
  await hote.page.getByRole('radio', { name: 'L’équipe Soleil' }).click();
  await ok.click();
  await expect(hote.page.getByText('Tes pronostics')).toHaveCount(0);
  const g = (salle(f, code) as unknown as { startedAt: number }).startedAt;
  await expect.poll(() => f.lire(`v2/rooms/${code}/players/uid-Fredo/prono`)).toEqual({ g, b: 1, w: 0 });

  // Zoe passe, et rien à l'écran ne lui dit ce que Fredo a répondu. Elle peut jouer.
  await ami.page.getByRole('button', { name: 'Passer' }).click();
  await expect(ami.page.locator('.prono__q, .g-prono')).toHaveCount(0);
  expect(f.lire(`v2/rooms/${code}/players/uid-Zoe/prono`)).toBeNull();

  // Place 1 fait le premier BOUM (état posé dans la base, comme si un autre téléphone l'avait joué).
  type Brut = { v: number; phase: string; winner: number; stats: { captures: Record<string, number> } };
  const pousser = (change: (st: Brut) => void) => {
    const st = JSON.parse(JSON.stringify(salle(f, code))) as Brut;
    change(st);
    st.v++;
    expect(f.ecrire([[`v2/rooms/${code}/state`, st as never]])).toBe(true);
  };
  pousser((st) => { st.stats.captures = { 0: 0, 1: 1, 2: 0, 3: 0 }; });
  await expect(hote.page.locator('.g-prono')).toContainText(/Tu l’avais dit !|et toi l’aviez dit !/, { timeout: 8_000 });
  await expect(ami.page.locator('.g-prono')).toContainText(/Fredo.*l’avai(t|ent) dit !/, { timeout: 8_000 });
  await expect.poll(() => f.lire(`v2/rooms/${code}/players/uid-Zoe/boum1`)).toMatchObject({ g, s: 1 });

  // L'équipe de Fredo gagne : il avait tout bon. Le verdict s'ouvre chez les deux, robots compris.
  pousser((st) => { st.phase = 'over'; st.winner = 0; st.stats.captures = { 0: 4, 1: 1, 2: 0, 3: 0 }; });
  await expect(hote.page.locator('.victory__pronos')).toContainText(/tout vu/, { timeout: 15_000 });
  // L'étiquette ne pousse rien hors de l'écran et ne passe sur aucun bouton, même sur un petit téléphone.
  for (const [width, height] of [[375, 667], [320, 568], [393, 852]]) {
    await hote.page.setViewportSize({ width, height });
    await expect.poll(() => hote.page.evaluate(() => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      return Math.max(r('.victory__links').bottom - innerHeight, r('.victory__pronos').bottom - r('.victory__actions').top - 3);
    }), { timeout: 5_000 }).toBeLessThanOrEqual(0);
  }
  await ami.page.locator('.victory__pronos').click({ timeout: 15_000 });
  const verdict = ami.page.locator('.sheet-wrap--verdict');
  await expect(verdict.locator('.verdict__j')).toHaveCount(3);
  // (Sa ligne à lui : un robot a pu parier sur « BOUM : Fredo ».)
  await expect(verdict.locator('.verdict__j', { has: ami.page.locator('b', { hasText: /^Fredo$/ }) }).locator('.verdict__puce--ok')).toHaveCount(2);
  await verdict.getByRole('button', { name: 'Fermer' }).click();
  await expect(verdict).toHaveCount(0);
  expect([...hote.erreurs, ...ami.erreurs]).toEqual([]);
});

test('« Ne plus demander » est retenu, et voter n’empêche pas de jouer', async ({ browser, baseURL }) => {
  const { hote, ami } = await table(browser, baseURL!, { pronos: true });
  await hote.page.getByRole('button', { name: 'Ne plus demander' }).click({ timeout: 20_000 });
  expect(await hote.page.evaluate(() => localStorage.getItem('toc.pronos'))).toBe('non');
  await ami.page.getByRole('button', { name: 'Passer' }).click({ timeout: 20_000 });
  for (const { page } of [hote, ami]) await donner(page);
  await expect(hote.page.locator('.g-hint b')).not.toHaveText('Échange', { timeout: 20_000 });
  expect([...hote.erreurs, ...ami.erreurs]).toEqual([]);
});

test('contre des robots : la question revient à la revanche, jamais deux fois dans la même partie', async ({ page }) => {
  await page.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com)/, (r) => r.abort());
  await page.addInitScript(() => localStorage.setItem('toc.profile', JSON.stringify({ nick: 'Frédo', char: 'tuque', color: 'coral', level: 1, xp: 0, tokens: 0 })));
  await page.goto('./?demo&debug#/salle/nouvelle?n=4&robots');
  const feuille = page.getByText('Tes pronostics');
  await feuille.waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Passer' }).click();
  await page.waitForTimeout(1500);
  await expect(feuille).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __toc: { game(): { rematch(): void } } }).__toc.game().rematch());
  await feuille.waitFor({ timeout: 20_000 });
});
