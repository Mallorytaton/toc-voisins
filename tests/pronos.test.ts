import { describe, expect, it } from 'vitest';
import { DEFAULT_VARIANTS, newGame, type GameState } from '../src/engine';
import { LANCERS, TOUS_LANCERS, apresBoum, ciblesDe, lireJet, riposte, texteJet } from '../src/app/lancers';
import { lireProno, liste, premierBoum, pronoRobot, verdicts, type Vote } from '../src/app/pronos';

const avec = (captures: number[]): GameState => {
  const st = newGame(captures.length as 4 | 6, DEFAULT_VARIANTS, 0);
  st.stats.captures = captures;
  return st;
};

describe('le premier BOUM', () => {
  it('est celui du premier joueur qui renvoie une bille adverse', () => {
    expect(premierBoum(avec([0, 0, 0, 0]), avec([0, 0, 1, 0]))).toBe(2);
    expect(premierBoum(avec([0, 0, 0, 0]), avec([0, 3, 0, 0]))).toBe(1);
  });
  it('n’arrive qu’une fois, et pas tant que personne n’a frappé', () => {
    expect(premierBoum(avec([0, 1, 0, 0]), avec([0, 1, 1, 0]))).toBeNull();
    expect(premierBoum(avec([0, 0, 0, 0]), avec([0, 0, 0, 0]))).toBeNull();
  });
  it('reste inconnu pour un téléphone qui a sauté les coups de plusieurs joueurs', () => {
    expect(premierBoum(avec([0, 0, 0, 0]), avec([1, 0, 1, 0]))).toBeNull();
  });
});

describe('les votes', () => {
  it('un vote abîmé dans la base est ignoré', () => {
    expect(lireProno({ b: 3, w: 1 }, 4)).toEqual({ b: 3, w: 1 });
    for (const p of [null, {}, { b: 4, w: 0 }, { b: 0, w: 2 }, { b: -1, w: 0 }, { b: '1', w: 0 }, { b: 1.5, w: 0 }]) expect(lireProno(p, 4)).toBeNull();
  });
  it('un robot vote toujours pareil pour une même partie, et jamais n’importe quoi', () => {
    for (const n of [4, 6]) for (let s = 0; s < n; s++) for (const cle of ['1766250000000', '1766250000001', 'x']) {
      const p = pronoRobot(cle, s, n);
      expect(pronoRobot(cle, s, n)).toEqual(p);
      expect(lireProno(p, n)).toEqual(p);
    }
    const tous = Array.from({ length: 80 }, (_, k) => pronoRobot('partie' + k, 1, 4));
    expect(new Set(tous.map((p) => p.b)).size).toBe(4);
    expect(new Set(tous.map((p) => p.w)).size).toBe(2);
  });
  it('le verdict classe ceux qui avaient vu juste, les joueurs avant les robots', () => {
    const v = (seat: number, b: number, w: number, bot = false): Vote => ({ seat, b, w, bot });
    const r = verdicts([v(0, 1, 1), v(1, 2, 0, true), v(2, 2, 0), v(3, 2, 1)], 2, 0);
    expect(r.map((x) => [x.seat, x.points])).toEqual([[2, 2], [1, 2], [3, 1], [0, 0]]);
  });
  it('sans BOUM, la première question ne compte pour personne', () => {
    expect(verdicts([{ seat: 0, bot: false, b: 1, w: 0 }], null, 0)[0]).toMatchObject({ boum: null, gagne: true, points: 1 });
  });
  it('la liste des noms se lit en français, toi en dernier', () => {
    expect(liste(['Zoé'], false)).toBe('Zoé');
    expect(liste(['Zoé', 'Mimi'], true)).toBe('Zoé, Mimi et toi');
    expect(liste([], true)).toBe('toi');
  });
});

describe('les lancers', () => {
  it('la main ne se tape qu’avec son partenaire, le reste se lance à tous les autres', () => {
    expect(ciblesDe('main', 4, 1)).toEqual([3]);
    expect(ciblesDe('main', 6, 1)).toEqual([4]);
    expect(ciblesDe('tomate', 4, 1)).toEqual([0, 2, 3]);
  });
  it('une réaction ordinaire, ou un lancer qui ne tient pas debout, reste une bulle', () => {
    expect(lireJet({ k: 'tomate', a: 2 }, 0, 4)).toEqual({ k: 'tomate', a: 2 });
    for (const e of [{}, { k: 'tomate' }, { k: 'fusee', a: 2 }, { k: 'toString', a: 2 }, { k: 'tomate', a: 0 }, { k: 'tomate', a: 4 }, { k: 'main', a: 1 }, { k: 'coeur', a: '2' }]) expect(lireJet(e, 0, 4)).toBeNull();
  });
  it('un robot rend une farce pour une farce, une gentillesse pour une gentillesse, jamais la main (il n’est pas forcément partenaire)', () => {
    for (let i = 0; i < 20; i++) {
      expect(LANCERS[riposte('tomate', () => i / 20)].gentil).toBeFalsy();
      const r = riposte('coeur', () => i / 20);
      expect(LANCERS[r].gentil).toBe(true);
      expect(r).not.toBe('main');
    }
  });
  it('la page BOUM propose trois réactions possibles, selon qui a frappé qui', () => {
    for (const n of [4, 6]) for (let by = 0; by < n; by++) for (let v = 0; v < n; v++) if (by !== v) {
      const idees = apresBoum(n, 0, by, [v]);
      expect(idees).toHaveLength(3);
      // Toutes se lancent pour de bon : jamais sur soi, la main au partenaire seulement.
      for (const j of idees) expect(lireJet(j, 0, n), `${n} ${by} ${v} ${j.k}`).toEqual(j);
    }
    expect(apresBoum(4, 0, 0, [1])[0]).toEqual({ k: 'main', a: 2 });
    expect(apresBoum(4, 0, 3, [0]).every((j) => j.a === 3 && !LANCERS[j.k].gentil)).toBe(true);
    // Ton partenaire t'a renvoyé par mégarde : c'est lui qui prend.
    expect(apresBoum(4, 0, 2, [0]).every((j) => j.a === 2)).toBe(true);
  });
  it('le texte tient dans ce que la base accepte (40 caractères)', () => {
    for (const k of TOUS_LANCERS) expect(texteJet(k, 'A'.repeat(20)).length).toBeLessThanOrEqual(40);
    expect(texteJet('main', 'Zoé')).toBe('✋ pour Zoé');
  });
});
