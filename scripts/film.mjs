// Tourne de petites séquences dans le vrai jeu (partie locale contre les robots) : captures ou film.
// Usage : node scripts/film.mjs <dossier> <séquence> [film]   (serveur `npx vite --port 5180` lancé avant)
// Séquences : atelier, kiosque, plateau, donne, sortie, saut, sept, echange, boum, maison, victoire, et les cartes Rebondissement :
// rb-cape, rb-barrage, rb-double, rb-mains, rb-pickpocket, rb-sosie, rb-evasion, rb-boomerang, rb-quart, rb-arriere, rb-treve, rb-pioche ;
// TOC_PAR=1 (2, 3…) : jouées par un robot. « film » : une image tous les 60e de seconde (l'horloge de la page est tenue par la caméra).
import { chromium, webkit } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [out = 'film', quoi = 'boum', mode = ''] = process.argv.slice(2);
const FILM = mode === 'film';
const N = process.env.TOC_N ?? '4';
const vw = Number(process.env.TOC_VW ?? 393), vh = Number(process.env.TOC_VH ?? 852);
const browser = await (process.env.TOC_WEBKIT ? webkit : chromium).launch();
const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: process.env.TOC_CALME ? 'reduce' : 'no-preference' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|ERR_INTERNET|Failed to load|WebSocket/.test(m.text()) && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
// Rien ne part vers la vraie base : requêtes et connexion directe (WebSocket) sont coupées avant le chargement.
await page.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com)/, (r) => r.abort());
await page.routeWebSocket(/(firebasedatabase\.app|firebaseio\.com)/, (ws) => ws.close());
// Le réseau est coupé pendant la partie : les rendus de Blender viennent du disque (dans l'app installée, du précache).
if (!process.env.TOC_SANS_RENDUS) await page.route('**/rendus/**', (r) => r.fulfill({ path: join('public', 'rendus', new URL(r.request().url()).pathname.split('/rendus/')[1]), contentType: 'image/webp' }));
await page.route('**/plateaux/**', (r) => r.fulfill({ path: join('public', 'plateaux', new URL(r.request().url()).pathname.split('/plateaux/')[1]), contentType: 'image/jpeg' }));
await page.addInitScript(({ look, vue, rebond, pronos }) => {
  localStorage.setItem('toc.profile', JSON.stringify({ nick: 'Frédo', char: 'tuque', color: 'coral', level: 14, xp: 13680, tokens: 2450, friendCode: 'FREDO#2741', look, owned: ['peint', 'galaxie', 'lave', 'or'] }));
  if (vue) localStorage.setItem('toc.vue', vue);
  // Les cartes Rebondissement déjà vues (la première fois, on les laisse lire plus longtemps), et pas de page BOUM devant elles.
  if (rebond) { localStorage.setItem('toc.rebonds', 'cape,barrage,double,mains,pickpocket,sosie,evasion,boomerang,quart,arriere,treve'); localStorage.setItem('toc.boum', 'non'); }
  // Les questions du début de partie ne se filment que dans leur scène.
  localStorage.setItem('toc.pronos', pronos ? 'oui' : 'non');
}, { pronos: quoi === 'lancers', rebond: quoi.startsWith('rb-'), look: process.env.TOC_LOOK ? JSON.parse(process.env.TOC_LOOK) : {}, vue: process.env.TOC_VUE ?? '' });
const base = process.env.TOC_URL ?? 'http://localhost:5180/toc-voisins/';
// L'atelier et le kiosque se filment hors partie, avec les données de démonstration (elles ne synchronisent rien).
const HORS_PARTIE = ['atelier', 'kiosque'].includes(quoi);
await page.goto(`${base}?${HORS_PARTIE ? 'demo' : 'debug'}${process.env.TOC_PLI ? '&pli=' + process.env.TOC_PLI : ''}#/accueil`);
await page.evaluate(() => document.fonts.ready);
if (!HORS_PARTIE) {
  await ctx.setOffline(!process.env.TOC_EN_LIGNE);
  await page.evaluate((n) => { location.hash = '/salle/nouvelle?n=' + n; }, N);
  if (quoi.startsWith('rb-')) {
    await page.locator('.ticket').click();
    await page.getByRole('radio', { name: 'Rebondissements' }).click();
    if (!FILM) { mkdirSync(out, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: join(out, `${quoi}-regles.png`) }); }
    await page.getByRole('button', { name: 'C’est bon !' }).click();
  }
  await page.getByRole('button', { name: 'Compléter avec des robots' }).click();
}

// ---------- La caméra : on tient l'horloge de la page et on photographie chaque 60e de seconde, en pleine définition ----------
const IPS = Number(process.env.TOC_IPS ?? 60), IMAGE = 1000 / IPS;
let enFilm = false, nb = 0, dejaVu = 0;
const dossier = join(out, quoi);
const tourner = async () => {
  if (!FILM) return;
  rmSync(dossier, { recursive: true, force: true });
  mkdirSync(dossier, { recursive: true });
  await page.evaluate(() => {
    // Le temps n'avance plus que par __avancer : minuteries, images et animations suivent toutes la même horloge.
    const reel = performance.now(), jour = Date.now();
    let t = reel, n = 1e6, minuteries = [], images = [];
    performance.now = () => t;
    Date.now = () => Math.round(jour + t - reel);
    window.setTimeout = (f, ms = 0, ...a) => { minuteries.push({ id: ++n, a: t + Math.max(0, ms), f: () => f(...a) }); return n; };
    window.setInterval = (f, ms = 0, ...a) => { const id = ++n, pas = () => { f(...a); if (!finis.has(id)) minuteries.push({ id, a: t + ms, f: pas }); }; minuteries.push({ id, a: t + ms, f: pas }); return id; };
    const finis = new Set(), stop = window.clearTimeout.bind(window);
    window.clearTimeout = window.clearInterval = (id) => { finis.add(id); minuteries = minuteries.filter((m) => m.id !== id); stop(id); };
    window.requestAnimationFrame = (f) => { images.push({ id: ++n, f }); return n; };
    window.cancelAnimationFrame = (id) => { images = images.filter((i) => i.id !== id); };
    const debuts = new Map(), passees = new WeakSet();
    const caler = () => {
      for (const a of document.getAnimations()) {
        // Finie, elle garde sa dernière image : on n'y touche plus.
        if (passees.has(a)) continue;
        if (!debuts.has(a)) { debuts.set(a, t - (debuts.premier ? 0 : Number(a.currentTime) || 0)); try { a.pause(); } catch { /* déjà finie */ } }
        const c = t - debuts.get(a), fin = a.effect?.getComputedTiming().endTime ?? Infinity;
        try { if (c >= fin) { a.finish(); a.onfinish?.(new Event('finish')); passees.add(a); debuts.delete(a); } else a.currentTime = c; } catch { /* retirée entre-temps */ }
      }
      debuts.premier = true;
      // La bille ne passe la tête qu'un instant (sa fin se perd parfois, l'image étant plus lente que l'horloge).
      for (const e of document.querySelectorAll('.boum-peek')) { e.__ne ??= t; if (t - e.__ne > (window.__tete ?? 1700)) e.remove(); }
    };
    caler();
    window.__avancer = async (ms) => {
      const but = t + ms;
      for (;;) {
        minuteries.sort((x, y) => x.a - y.a);
        if (!minuteries.length || minuteries[0].a > but) break;
        const m = minuteries.shift();
        t = Math.max(t, m.a);
        try { m.f(); } catch (e) { console.error(String(e)); }
        for (let i = 0; i < 6; i++) await null;
      }
      t = but;
      const l = images;
      images = [];
      for (const i of l) { try { i.f(t); } catch (e) { console.error(String(e)); } }
      for (let i = 0; i < 12; i++) await null;
      caler();
    };
  });
  enFilm = true;
};
const couper = async () => { if (FILM) console.log(quoi, nb, 'images pour', (nb / IPS).toFixed(1), 's'); };
const wait = async (ms) => {
  if (!enFilm) return page.waitForTimeout(ms);
  for (dejaVu += ms; dejaVu >= IMAGE; dejaVu -= IMAGE) {
    await page.evaluate((d) => window.__avancer(d), IMAGE);
    await page.screenshot({ path: join(dossier, `${String(nb++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  }
};
let n = 0;
const photo = async (nom) => { if (!FILM) { mkdirSync(out, { recursive: true }); await page.screenshot({ path: join(out, `${quoi}-${String(n++).padStart(2, '0')}${nom ? '-' + nom : ''}.png`) }); } };
const rafale = async (k, ms) => { for (let i = 0; i < k; i++) { await wait(ms); await photo(''); } };

const lancer = async () => {
  await page.getByRole('button', { name: 'Lancer la partie' }).click();
  await page.waitForSelector('.game', { timeout: 15000 });
};
const aMoi = () => page.waitForFunction(() => document.querySelector('.g-hint b')?.textContent.startsWith('À toi'), null, { timeout: 240000 });
const jusquaMonTour = async () => {
  await lancer();
  await page.waitForFunction(() => document.querySelector('.g-hint b')?.textContent === 'Échange', null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => !document.querySelector('.pcard--route'), null, { timeout: 20000 });
  // (Les robots donnent au même moment et la main se redessine : on touche la carte là où elle est, sans attendre.)
  await page.evaluate(() => document.querySelector('.hand .pcard').click());
  await page.getByRole('button', { name: 'Donner' }).click();
  await aMoi();
  await page.waitForTimeout(1900);
};
/** Pose une situation : à toi de jouer, cette main et ces billes ({ 'place.bille': progression }). */
const pose = (hand, pawns) => page.evaluate(({ hand, pawns }) => window.__toc.game().pose((st) => {
  st.phase = 'play'; st.turn = 0;
  st.pawns = st.pawns.map((r) => r.map(() => ({ p: -1, fresh: false })));
  for (const [k, p] of Object.entries(pawns)) { const [s, i] = k.split('.').map(Number); st.pawns[s][i] = { p, fresh: false }; }
  st.hands = st.hands.map((h, s) => (s === 0 ? hand.slice() : h.length > 2 ? h : ['2C0', '3C0', '5S0'])); st.passed = st.passed.map(() => false);
}), { hand, pawns });
const carte = (k = 0) => page.locator('.hand .pcard').nth(k).click({ force: true });
const jouer = async () => {
  const rentrer = page.getByRole('button', { name: 'Rentrer à la maison' });
  if (await rentrer.count()) { await rentrer.click(); await wait(350); }
  await page.locator('.g-play:not([hidden])').click({ force: enFilm });
};

/** Une carte Rebondissement : la situation, ce qu'on touche, puis ce qui se passe. `par` : la place qui la joue (0 : toi). */
const PAR = Number(process.env.TOC_PAR ?? 0);
const rebond = (c, o) => async () => {
  await jusquaMonTour();
  await page.evaluate(({ c, o, par }) => {
    const g = window.__toc.game();
    // Les robots attendent : la séquence tient en une carte.
    g.__s = g.settled.bind(g); g.settled = () => {};
    g.pose((st) => {
      st.phase = 'play'; st.turn = o.turn ?? par;
      st.pawns = st.pawns.map((r) => r.map(() => ({ p: -1, fresh: false })));
      for (const [k, p] of Object.entries(o.pawns)) { const [s, i] = k.split('.').map(Number); st.pawns[s][i] = { p, fresh: false }; }
      const autres = [['9S0', '3C0', '6D0', 'KD0'], ['2C0', '8D0', '5C0', 'QD0'], ['10C0', '3D0', '9D0', '4C0'], ['5D0', '2D0', '8S0', 'JD0'], ['6S0', '3H0', '9C0', 'QC0']];
      st.hands = st.hands.map((_, s) => (s === par ? o.hand.slice() : s === 0 ? ['7S1', '4H1', '9H1', 'QH1'] : autres[s - 1].slice()));
      st.passed = st.passed.map(() => false);
      st.lastCard = o.milieu ?? '5S0';
      Object.assign(st.rebond, { tenus: st.rebond.tenus.map(() => ''), joue: st.rebond.joue.map(() => false), effets: o.effets ?? [], double: -1 });
      if (c) st.rebond.tenus[o.tient ?? par] = c;
    });
  }, { c, o, par: PAR });
  await page.waitForTimeout(1500);
  await photo('avant');
  await tourner(); await wait(500);
  if (PAR === 0 && o.turn === undefined && c && !o.direct) {
    await page.locator('.g-rebond').click({ force: true }); await wait(650); await photo('choisie');
    for (const t of o.touche ?? []) {
      if (t.startsWith('carte')) await carte(Number(t.slice(5)));
      else if (t.startsWith('qui')) await page.locator('.rb-cible').nth(Number(t.slice(3))).click({ force: true });
      else await page.locator('.pawn--pick').nth(Number(t)).click({ force: true });
      await wait(700); await photo('vise');
    }
    await jouer();
  } else if (o.direct) { await carte(o.direct[0]); await wait(600); await jouer(); } else {
    // Un robot la joue : le coup est celui du moteur, choisi ici.
// (`TOC_CIBLE` : la place qu'il vise avec Mains croisées ou Pickpocket ; 0 : toi.)
    await page.evaluate((cible) => window.__toc.game().robot(cible), process.env.TOC_CIBLE ? Number(process.env.TOC_CIBLE) : undefined);
  }
  await rafale(o.n ?? 16, 200); if (FILM) await wait(o.fin ?? 700);
  if (o.suite) { await photo('suite'); }
};

const SCENES = {
  'rb-cape': rebond('cape', { hand: ['7S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 8, '2.0': 18, '3.0': 30 }, touche: ['0'] }),
  'rb-barrage': rebond('barrage', { hand: ['7S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 6, '2.0': 18, '3.0': 30 }, touche: ['0'] }),
  'rb-treve': rebond('treve', { hand: ['7S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 6, '2.0': 18, '3.0': 30 }, n: 20 }),
  'rb-double': rebond('double', { hand: ['7S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 6, '2.0': 18 } }),
  'rb-mains': rebond('mains', { hand: ['2S0', '3S0', '2H0', '6H0'], pawns: { '0.0': 27, '1.0': 6, '2.0': 18, '3.0': 30 }, touche: ['qui0'], n: 20 }),
  'rb-pickpocket': rebond('pickpocket', { hand: ['2S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '1.0': 6, '2.0': 18, '3.0': 30 }, touche: ['qui1', 'carte0'], n: 30 }),
  'rb-sosie': rebond('sosie', { hand: ['2S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '1.0': 6, '2.0': 18 }, milieu: 'AS0', touche: ['carte0'] }),
  'rb-evasion': rebond('evasion', { hand: ['2S0', '4H0', '9H0', 'QH0'], pawns: { '1.0': 6, '2.0': 18, '3.0': 30 }, touche: ['carte0'], n: 22 }),
  'rb-quart': rebond('quart', { hand: ['2S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 6, '1.1': 40, '2.0': 18, '3.0': 30, '2.1': 66 }, touche: ['carte0'], n: 24 }),
  'rb-arriere': rebond('arriere', { hand: ['2S0', '4H0', '9H0', 'QH0'], pawns: { '0.0': 27, '0.1': 5, '1.0': 6, '2.0': 18, '3.0': 30 }, touche: ['carte0'], n: 22 }),
  // Ton 6 renvoie la bille bleue : Le Boss tenait un Boomerang.
  'rb-boomerang': rebond('boomerang', { hand: ['6H0', '4H0', 'JC0', 'QH0'], pawns: { '0.0': 4, '1.0': 58, '2.1': 20, '3.2': 30 }, tient: 1, direct: [0], n: 44 }),
  // Un adversaire te renvoie une bille : ta carte se découvre.
  'rb-pioche': rebond('', { hand: ['9S0', '3C0', '6D0', 'KD0'], turn: 1, pawns: { '0.0': 27, '1.0': 5, '2.0': 18 }, n: 44 }),
  /** Le plateau pendant un effet, au tour du joueur. */
  /** Un extrait de partie : chacun tient une carte, les robots jouent la leur dès qu'ils peuvent, et toi comme avec le doigt. */
  async 'rb-partie'() {
    await jusquaMonTour();
    await page.evaluate(() => {
      const g = window.__toc.game();
      g.__s = g.settled.bind(g);
      g.settled = () => { const st = g.state; if (st.phase === 'play' && st.turn) setTimeout(() => g.robot(), 350); else g.__s(); };
      g.pose((st) => {
        st.phase = 'play'; st.turn = 0; st.lastCard = '5S0';
        st.pawns = st.pawns.map((r) => r.map(() => ({ p: -1, fresh: false })));
        for (const [k, p] of Object.entries({ '0.0': 34, '0.1': 12, '1.0': 9, '1.1': 40, '2.0': 26, '2.1': 66, '3.0': 20, '3.1': 47 })) { const [s, i] = k.split('.').map(Number); st.pawns[s][i] = { p, fresh: false }; }
        st.hands = [['8S0', '3H0', 'QH0'], ['6S0', 'AC0', '9D0'], ['5C0', '2D0', '10C0'], ['4D0', '8D0', 'JS0']];
        Object.assign(st.rebond, { tenus: ['barrage', 'quart', 'double', 'sosie'], joue: [false, false], effets: [], double: -1 });
      });
    });
    await page.waitForTimeout(1500);
    await tourner(); await wait(600);
    const lire = () => page.evaluate(() => ({ phase: window.__toc.game().state.phase, t: document.querySelector('.g-hint b')?.textContent ?? '', carte: !!document.querySelector('.g-rebond--prete'), donner: !!document.querySelector('.g-play:not([hidden])') }));
    const clic = (q) => page.evaluate((x) => document.querySelector(x)?.click(), q);
    const fin = Number(process.env.TOC_DUREE ?? 75) * IPS;
    let premiere = true;
    while (nb < fin) {
      const e = await lire();
      if (e.phase === 'over') break;
      if (e.t === 'Échange') { await wait(900); await clic('.hand .pcard:last-child'); await wait(600); await clic('.g-play:not([hidden])'); await wait(900); continue; }
      if (!/^(À toi|Et de deux|Double page$)/.test(e.t)) { await wait(200); continue; }
      await wait(450);
      if (premiere && e.carte) {
        premiere = false;
        await clic('.g-rebond'); await wait(800);
        await page.locator('.pawn--pick').first().click({ force: true }); await wait(700);
      } else { await page.evaluate(() => [...document.querySelectorAll('.g-tip')].find((x) => !x.hidden && x.textContent === 'Une astuce ?')?.click()); await wait(900); }
      await clic('.g-play:not([hidden])'); await wait(500);
    }
    await wait(800);
  },
  async 'rb-chambards'() {
    for (const [nom, effets] of [['quart', [{ c: 'quart', par: 3, reste: [0, 1, 2, 3] }]], ['arriere', [{ c: 'arriere', par: 1, reste: [0, 2, 3] }]], ['treve', [{ c: 'treve', par: 1, reste: [0, 2, 3] }, { c: 'cape', par: 0, reste: [1, 2, 3], ref: { s: 0, i: 0 } }, { c: 'barrage', par: 3, reste: [0, 1, 2], ref: { s: 3, i: 0 }, sq: 13 }]]]) {
      if (!await page.locator('.game').count()) await jusquaMonTour();
      await pose(['8S0', '4H0', '7H0', 'QH0', '10D0'], { '0.0': 27, '0.1': 5, '1.0': 6, '1.1': 40, '2.0': 18, '3.0': 30, '2.1': 66 });
      await page.evaluate((e) => window.__toc.game().pose((st) => { st.rebond.effets = e; st.rebond.tenus = ['sosie', 'cape', '', 'quart']; st.lastCard = 'KS0'; }), effets);
      await page.waitForTimeout(1500); await photo(nom);
    }
  },
  /** L'échange entier : je choisis, je donne, chacun donne, la carte reçue se dévoile. */
  async don() {
    await lancer();
    await page.waitForFunction(() => document.querySelector('.g-hint b')?.textContent === 'Échange', null, { timeout: 20000 });
    await page.evaluate(() => { const g = window.__toc.game(); g.__s = g.settled.bind(g); g.settled = () => {}; });
    await page.waitForTimeout(1800);
    await tourner(); await wait(400); await carte(1); await wait(900); await photo('choix');
    await page.getByRole('button', { name: 'Donner' }).click();
    await page.evaluate(() => { const g = window.__toc.game(); g.settled = g.__s; setTimeout(() => g.settled(), 900); });
    await rafale(16, 200); if (FILM) await wait(1200);
  },
  async passe() {
    await jusquaMonTour(); await pose(['9C0', '4H0', '8C0', 'QH0'], { '2.0': 20 }); await page.waitForTimeout(1200);
    await tourner(); await wait(400); await carte(0).catch(() => {}); await wait(500); await photo('choix');
    await page.locator('.g-play:not([hidden])').click({ timeout: 3000 }).catch(() => {}); await rafale(10, 180); if (FILM) await wait(900);
  },
  async atelier() {
    await page.waitForTimeout(2500);
    await tourner(); await wait(900);
    await page.getByRole('button', { name: 'Composer mon avatar' }).click(); await wait(1900);
    const onglet = async (nom) => { await page.getByRole('tab', { name: nom }).click(); await wait(620); };
    const prendre = async (nom) => { await page.getByRole('button', { name: nom, exact: true }).click({ force: true }); await wait(760); await photo(nom); };
    await prendre('Pétillants'); await prendre('Violet');
    await onglet('Chapeau'); await prendre('Sans'); await onglet('Cheveux'); await prendre('Couettes'); await prendre('Rose');
    await onglet('Oreilles'); await prendre('Lapin'); await onglet('Couleur'); await prendre('Turquoise');
    await onglet('Tenue'); await prendre('Nœud papillon'); await prendre('Jaune'); await onglet('Bouche'); await prendre('Minou');
    await page.locator('.at__scene').click(); await wait(800); await page.locator('.at__scene').click(); await wait(1000);
    await page.getByRole('button', { name: 'C’est moi, ça !' }).click(); await wait(3000);
  },
  async kiosque() { await page.evaluate(() => { location.hash = '/boutique'; }); await page.waitForTimeout(2500); await tourner(); await wait(2600); await photo(''); },
  async plateau() { await lancer(); await page.waitForTimeout(2600); if (process.env.TOC_CSS) await page.addStyleTag({ content: process.env.TOC_CSS }); await page.waitForTimeout(300); await photo(''); },
  async donne() { await lancer(); await tourner(); await rafale(12, 250); },
  async sortie() {
    await jusquaMonTour(); await pose(['AS0', '4H0', '9C0', 'QH0'], { '1.0': 12, '2.0': 30, '3.0': 22 }); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(0); await wait(600); await photo('choix'); await jouer(); await rafale(9, 170); if (FILM) await wait(900);
  },
  async saut() {
    await jusquaMonTour(); await pose(['9C0', '4H0', 'JC0', 'QH0'], { '0.0': 3, '1.0': 12, '2.0': 30, '3.0': 22 }); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(0); await wait(600); await photo('choix'); await jouer(); await rafale(12, 170); if (FILM) await wait(900);
  },
  async echange() {
    await jusquaMonTour(); await pose(['JC0', '4H0', '9C0', 'QH0'], { '0.0': 6, '1.0': 40 }); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(0); await wait(500);
    const p = page.locator('.pawn--pick').first(); if (await p.count()) { await p.click({ force: true }); await wait(400); }
    await photo('choix'); await jouer(); await rafale(9, 170); if (FILM) await wait(900);
  },
  async boum() {
    await jusquaMonTour(); await pose(['6H0', '4H0', 'JC0', 'QH0'], N === '6' ? { '0.0': 4, '1.0': 90, '2.1': 20, '3.2': 30 } : { '0.0': 4, '1.0': 58, '2.1': 20, '3.2': 30 }); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(0); await wait(600); await photo('choix'); await jouer(); await rafale(26, 190); if (FILM) await wait(1300);
  },
  /** Les pronostics, une tomate et sa réponse, un cœur, une main à taper, puis le premier BOUM et son annonce. */
  async lancers() {
    await lancer();
    await page.waitForSelector('.prono__q', { timeout: 20000 });
    await page.waitForTimeout(900);
    // Coco répond toujours : on force le sort.
    await page.evaluate(() => { window.__tete = 3700; Math.random = () => 0.1; });
    await tourner();
    const clic = (sel) => page.evaluate((x) => document.querySelector(x).click(), sel);
    const nomme = (nom) => page.evaluate((x) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === x && b.offsetParent).click(), nom);
    const attendre = async (texte) => { for (let i = 0; i < 80 && !(await page.evaluate((x) => document.querySelector('.g-hint b')?.textContent.startsWith(x), texte)); i++) await wait(200); };
    await wait(1100); await nomme('Toi'); await wait(600); await nomme('L’équipe Soleil'); await wait(700); await nomme('C’est voté !'); await wait(1500);
    await clic('.hand .pcard'); await wait(600); await clic('.g-play:not([hidden])'); await attendre('À toi'); await wait(1300);
    for (const [quoi, qui, ms] of [['Tomate', 'Coco', 6100], ['Cœur', 'Mimi', 2600], ['Tope là !', '', 2100]]) {
      await clic('.emote-btn'); await wait(700); await nomme(quoi);
      if (qui) { await wait(700); await nomme(qui); }
      await wait(ms);
    }
    await pose(['6H0', '4H0', 'JC0', 'QH0'], { '0.0': 4, '1.0': 58, '2.1': 20, '3.2': 30 }); await wait(900);
    await clic('.hand .pcard'); await wait(700); await clic('.g-play:not([hidden])');
    for (let i = 0; i < 70 && !(await page.evaluate(() => !!document.querySelector('.g-prono'))); i++) await wait(200);
    await wait(3300);
  },
  /** Les douze réactions : celles que tu lances, puis celles que les autres se lancent entre eux ou t'envoient. */
  async reactions() {
    await jusquaMonTour();
    await page.evaluate(() => { window.__tete = 5600; Math.random = () => 0.9; });
    await tourner(); await wait(400);
    const clic = (sel) => page.evaluate((x) => document.querySelector(x).click(), sel);
    const nomme = (nom) => page.evaluate((x) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === x && b.offsetParent).click(), nom);
    const jet = async (de, k, vers, ms) => { console.log(k, nb); await page.evaluate((a) => { void window.__tocJet(...a); }, [de, k, vers]); await wait(ms); };
    for (const [quoi, qui, ms] of [['Enclume', 'Coco', 3300], ['Poulet', 'Le Boss', 2600], ['Couronne', 'Mimi', 2700]]) {
      await clic('.emote-btn'); await wait(quoi === 'Enclume' ? 1000 : 500); await nomme(quoi); await wait(450); console.log(quoi, nb); await nomme(qui); await wait(ms);
    }
    for (const a of [[2, 'orage', 1, 3600], [3, 'ballon', 2, 2500], [1, 'tarte', 3, 2700], [2, 'coeur', 1, 2300], [1, 'main', 3, 2000], [3, 'tomate', 1, 2500], [1, 'reveil', 0, 3300], [3, 'neige', 0, 3000], [2, 'bouquet', 0, 3600]]) await jet(...a);
  },
  async maison() {
    await jusquaMonTour(); await pose(['5H0', '4H0', 'JC0', 'QH0'], { '0.0': 63 - (N === '6' ? -32 : 0), '1.0': 12, '2.1': 20, '3.2': 30 }); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(1); await wait(200); await carte(0); await wait(600); await photo('choix'); await jouer(); await rafale(14, 190); if (FILM) await wait(700);
  },
  async victoire() {
    await jusquaMonTour();
    const L = N === '6' ? 96 : 64, p = {};
    for (let i = 0; i < 4; i++) { p[`${Number(N) / 2}.${i}`] = L + 1 + i; p[`0.${i}`] = i < 3 ? L + 2 + i : L - 2; }
    await pose(['2H0', '3C0'], p); await page.waitForTimeout(1200);
    await tourner(); await wait(300); await carte(0); await wait(600); await photo('choix'); await jouer(); await rafale(20, 260); if (FILM) await wait(2600);
  },
};
try { await SCENES[quoi](); } finally { await couper().catch((e) => console.log(String(e))); }
console.log(errors.length ? 'Erreurs : ' + errors.join('\n') : 'aucune erreur');
await browser.close();
