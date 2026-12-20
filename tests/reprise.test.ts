import { describe, expect, it } from 'vitest';
import { DEFAULT_VARIANTS, type Rank, applyMove, cryptoRng, deal, legalMoves, rankOf } from '../src/engine';
import { type Reprise, enReserve, enTrop, etatDeReprise, poser, pourquoiPas, progressionDe, quiEstLa, repriseVide, resume, trouDe } from '../src/app/reprise';

const V = DEFAULT_VARIANTS;
const avec = (billes: Record<string, number>, o: Partial<Reprise> = {}, n: 4 | 6 = 4): Reprise => {
  const r = { ...repriseVide(n), ...o };
  r.billes = r.billes.map((b, s) => b.map((p, i) => billes[`${s}.${i}`] ?? p));
  return r;
};

describe('poser les billes d’un vrai plateau', () => {
  it('un trou et une progression se répondent, pour chaque place, à 4 comme à 6', () => {
    for (const n of [4, 6]) for (let s = 0; s < n; s++) for (let p = 0; p < 16 * n + 5; p++) {
      if (p === 16 * n) continue; // (pas un trou : la maison commence juste après)
      expect(progressionDe(n, s, trouDe(n, s, p)!)).toBe(p);
    }
    expect(trouDe(4, 2, -1)).toBeNull();
  });
  it('une bille se pose, se reprend, et chasse celle d’un autre vers sa réserve', () => {
    const trou = { t: 'piste', sq: 20 } as const;
    let r = poser(repriseVide(4), 0, trou)!;
    expect(quiEstLa(r, trou)).toEqual({ s: 0, i: 0 });
    expect(enReserve(r, 0)).toBe(3);
    r = poser(r, 1, trou)!;
    expect(quiEstLa(r, trou)!.s).toBe(1);
    expect(enReserve(r, 0)).toBe(4);
    r = poser(r, 1, trou)!;
    expect(quiEstLa(r, trou)).toBeNull();
    expect(enReserve(r, 1)).toBe(4);
  });
  it('pas de cinquième bille, pas de bille dans la maison d’un autre', () => {
    let r = repriseVide(4);
    for (const sq of [1, 2, 3, 4]) r = poser(r, 0, { t: 'piste', sq })!;
    expect(poser(r, 0, { t: 'piste', sq: 5 })).toBeNull();
    expect(poser(repriseVide(4), 0, { t: 'maison', s: 1, i: 0 })).toBeNull();
    expect(poser(repriseVide(4), 1, { t: 'maison', s: 1, i: 3 })!.billes[1]).toContain(68);
  });
  it('un plateau vide ou une partie déjà gagnée ne se reprennent pas', () => {
    expect(pourquoiPas(repriseVide(4))).toMatch(/au moins une bille/);
    const fini = Object.fromEntries([0, 2].flatMap((s) => [0, 1, 2, 3].map((i) => [`${s}.${i}`, 65 + i])));
    expect(pourquoiPas(avec(fini))).toMatch(/finie/);
    expect(pourquoiPas(avec({ '0.0': 12 }))).toBeNull();
  });
  it('le résumé se relit d’un coup d’œil', () => {
    expect(resume(avec({ '0.0': 12, '0.1': 30, '0.2': 66 }), 0)).toBe('2 sur le parcours, 1 à la maison');
    expect(resume(repriseVide(4), 1)).toBe('tout en réserve');
  });
});

describe('reprendre la partie', () => {
  it('entre deux donnes, l’app distribue la suivante normalement', () => {
    const st = deal(etatDeReprise(avec({ '0.0': 12 }, { donneur: 1 }), V, null), cryptoRng);
    expect([st.phase, st.turn, st.hands.map((h) => h.length)]).toEqual(['exchange', 2, [5, 5, 5, 5]]);
    expect(st.pawns[0][0].p).toBe(12);
  });
  it('au milieu d’une donne, chacun retrouve ses cartes et le tour reprend où il était', () => {
    const mains: Rank[][] = [['7', 'A'], ['K', 'K', '10'], [], ['J', '4']];
    const st = etatDeReprise(avec({ '0.0': 12, '1.0': 0, '3.0': 20 }, { donneur: 0, tour: 1 }), V, mains);
    expect([st.phase, st.turn]).toEqual(['play', 1]);
    expect(st.hands.map((h) => h.map(rankOf))).toEqual(mains);
    expect(new Set(st.hands.flat()).size).toBe(7);
    // La bille posée sur son départ y bloque le passage, comme si elle venait de sortir.
    expect(st.pawns[1][0]).toEqual({ p: 0, fresh: true });
    expect(st.passed).toEqual([false, false, true, false]);
    expect(legalMoves(st).length).toBeGreaterThan(0);
  });
  it('si celui dont c’est le tour n’a plus de cartes, la main passe au suivant qui en a', () => {
    expect(etatDeReprise(avec({ '0.0': 12 }, { tour: 2 }), V, [['7'], [], [], ['5']]).turn).toBe(3);
  });
  it('personne n’a plus de cartes : on repart sur une nouvelle donne', () => {
    expect(etatDeReprise(avec({ '0.0': 12 }, { tour: 2 }), V, [[], [], [], []]).phase).toBe('deal');
  });
  it('trop de cartes d’une même valeur se voit avant de lancer', () => {
    expect(enTrop(4, V, [['K', 'K'], ['K', 'K'], ['K'], []])).toEqual(['K']);
    expect(enTrop(6, V, [['K', 'K'], ['K', 'K'], ['K'], [], [], []])).toEqual([]);
    expect(() => etatDeReprise(avec({ '0.0': 12 }, { tour: 0 }), V, [['K', 'K'], ['K', 'K'], ['K'], []])).toThrow();
  });
  it('une partie reprise se joue jusqu’à la donne suivante, qui repart d’un paquet neuf de 5 cartes', () => {
    for (const n of [4, 6] as const) for (let essai = 0; essai < 12; essai++) {
      let st = etatDeReprise(avec({ '0.0': 12, '1.0': 9, '2.0': 30, '3.1': 44 }, { donneur: 1, tour: 2 }, n), V, Array.from({ length: n }, (_, s) => (['A', 'K', '7', '4', 'Q'] as Rank[]).slice(s % 3)));
      for (let k = 0; k < 60 && st.phase === 'play'; k++) { const m = legalMoves(st); st = applyMove(st, m[Math.floor(cryptoRng() * m.length)]); }
      if (st.phase === 'over') continue;
      expect(st.phase).toBe('deal');
      expect(st.dealer).toBe(2);
      st = deal(st, cryptoRng);
      expect(st.hands.every((h) => h.length === 5)).toBe(true);
      // Aucune carte en double dans le paquet neuf.
      expect(new Set([...st.hands.flat(), ...st.deck]).size).toBe(st.hands.flat().length + st.deck.length);
    }
  });
});
