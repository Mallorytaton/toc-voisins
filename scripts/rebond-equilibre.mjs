// Banc d'équilibre des Rebondissements : des milliers de parties entre robots, sur le vrai moteur, avec et sans la variante.
// Usage : node scripts/rebond-equilibre.mjs [parties] [4|6]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdtempSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!isMainThread) {
  const { moteur, n, de, a, variante } = workerData, M = await import(moteur), out = [];
  const L = M.trackLen(n), T = n / 2, camp = (s) => s % T;
  const avance = (st, t) => st.pawns.reduce((x, r, s) => x + r.reduce((y, p) => y + (camp(s) === t ? 1 : -1 / (T - 1)) * (p.p < 0 ? 0 : p.p > L ? L + 6 : p.p + 4), 0), 0);
  for (let g = de; g < a; g++) {
    const rng = M.seededRng(g * 101 + 7);
    let st = M.newGame(n, { ...M.DEFAULT_VARIANTS, rebondissements: variante }, g % n), tours = 0, demi = -1, boums = 0;
    const usage = {}, jouees = Array(T).fill(0);
    while (st.phase !== 'over' && tours < 6000) {
      if (st.phase === 'deal') { st = M.deal(st, rng); continue; }
      if (st.phase === 'exchange') { for (let s = 0; s < n; s++) st = M.giveCard(st, s, M.botGift(st, s)); continue; }
      const avant = st.rebond ? M.dernierEvt(st.rebond) : 0, act = M.botRebond(st, rng);
      if (act) st = M.jouerRebond(st, act, rng);
      else { tours++; st = M.applyMove(st, M.botMove(st, rng)); boums += st.lastCaptures.length; }
      if (st.rebond) for (const e of st.rebond.evts) if (e.n > avant) { usage[e.c] = (usage[e.c] ?? 0) + 1; jouees[camp(e.par)]++; }
      const r = Array.from({ length: T }, (_, t) => M.rentrees(n, st.pawns, t));
      if (demi < 0 && r.reduce((x, y) => x + y, 0) >= (n === 4 ? 5 : 7)) demi = r.map((_, t) => avance(st, t)).reduce((b, v, t, l) => (v > l[b] ? t : b), 0);
    }
    out.push({ gagne: st.winner, tours, donnes: st.dealNo, demi, boums, usage, jouees });
  }
  parentPort.postMessage(out);
} else {
  const nb = Number(process.argv[2] ?? 3000), n = Number(process.argv[3] ?? 4);
  const { build } = await import('vite');
  const dir = mkdtempSync(join(tmpdir(), 'toc-'));
  await build({ configFile: false, logLevel: 'error', build: { outDir: dir, emptyOutDir: false, minify: false, lib: { entry: 'src/engine/index.ts', formats: ['es'], fileName: () => 'moteur.mjs' } } });
  const moteur = pathToFileURL(join(dir, 'moteur.mjs')).href, pas = Math.ceil(nb / 12), lots = [];
  for (const variante of [false, true]) for (let de = 0; de < nb; de += pas) lots.push({ moteur, n, variante, de, a: Math.min(nb, de + pas) });
  const res = [[], []];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() - 2)) }, async () => {
    for (let l; (l = lots.shift());) res[Number(l.variante)].push(...await new Promise((ok, ko) => { const w = new Worker(new URL(import.meta.url), { workerData: l }); w.once('message', ok); w.once('error', ko); }));
  }));
  const moy = (l, f) => l.reduce((a, x) => a + f(x), 0) / l.length;
  console.table(Object.fromEntries(['classique', 'Rebondissements'].map((nom, k) => {
    const r = res[k], m = r.filter((x) => x.demi >= 0), plus = r.filter((x) => new Set(x.jouees).size > 1);
    return [nom, {
      parties: r.length, 'sans fin': r.filter((x) => x.gagne < 0).length, tours: moy(r, (x) => x.tours).toFixed(0), donnes: moy(r, (x) => x.donnes).toFixed(1), BOUM: moy(r, (x) => x.boums).toFixed(1),
      'meneur à mi-partie gagne %': (100 * moy(m, (x) => +(x.demi === x.gagne))).toFixed(1), 'cartes jouées': moy(r, (x) => x.jouees.reduce((a, b) => a + b, 0)).toFixed(1),
      'plus de cartes gagne %': plus.length ? (100 * moy(plus, (x) => +(x.jouees.indexOf(Math.max(...x.jouees)) === x.gagne))).toFixed(1) : '',
    }];
  })));
  const u = {};
  for (const x of res[1]) for (const [c, k] of Object.entries(x.usage)) u[c] = (u[c] ?? 0) + k / res[1].length;
  console.log('par partie :', Object.entries(u).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c} ${k.toFixed(2)}`).join(', '));
}
