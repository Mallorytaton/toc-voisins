// Finir dans l'app une partie commencée sur un vrai plateau : on pose les billes, on dit où en est la donne, puis chacun
// choisit ses cartes à son tour sur le même téléphone. Ici, le calcul (testé) : de ce qu'on a saisi à un état de partie.
import {
  type Card, type GameState, HOME_SIZE, PAWNS_PER_SEAT, RANKS, type Rank, type Variants, buildDeck, decksFor, homeIndex, inBase, inHome, newGame,
  onTrack, progressAt, squareOf, trackLen,
} from '../engine';

/** Un trou du plateau : le parcours (trou absolu), ou la maison d'une place (0 : l'entrée, 3 : le fond). */
export type Trou = { t: 'piste'; sq: number } | { t: 'maison'; s: number; i: number };

export interface Reprise {
  n: 4 | 6;
  /** Progression des billes de chaque place (-1 : en réserve), quatre par place */
  billes: number[][];
  /** Celui qui distribue cette manche */
  donneur: number;
  /** Au milieu d'une donne : celui dont c'est le tour. null : une donne vient de finir, l'app distribue la suivante. */
  tour: number | null;
}

export const repriseVide = (n: 4 | 6): Reprise => ({ n, billes: Array.from({ length: n }, () => Array(PAWNS_PER_SEAT).fill(-1)), donneur: n - 1, tour: null });

/** La progression d'une bille de `s` posée dans ce trou ; null si elle n'a rien à y faire (la maison d'un autre). */
export const progressionDe = (n: number, s: number, trou: Trou): number | null =>
  (trou.t === 'piste' ? progressAt(n, s, trou.sq) : trou.s === s ? trackLen(n) + 1 + trou.i : null);
export const trouDe = (n: number, s: number, p: number): Trou | null =>
  (inBase(p) ? null : inHome(n, p) ? { t: 'maison', s, i: homeIndex(n, p) } : { t: 'piste', sq: squareOf(n, s, p) });
const memeTrou = (a: Trou, b: Trou) => (a.t === 'piste' ? b.t === 'piste' && a.sq === b.sq : b.t === 'maison' && a.s === b.s && a.i === b.i);

/** La bille posée dans ce trou, s'il y en a une. */
export function quiEstLa(r: Reprise, trou: Trou): { s: number; i: number } | null {
  for (let s = 0; s < r.n; s++) for (let i = 0; i < PAWNS_PER_SEAT; i++) {
    const la = trouDe(r.n, s, r.billes[s][i]);
    if (la && memeTrou(la, trou)) return { s, i };
  }
  return null;
}
export const enReserve = (r: Reprise, s: number) => r.billes[s].filter(inBase).length;

/**
 * Pose une bille de `s` dans ce trou (prise dans sa réserve). Une bille d'une autre couleur qui s'y trouvait retourne dans la
 * sienne ; une bille de la même couleur est reprise en main. Rend la nouvelle saisie, ou null si c'est impossible.
 */
export function poser(r: Reprise, s: number, trou: Trou): Reprise | null {
  const p = progressionDe(r.n, s, trou), la = quiEstLa(r, trou);
  const billes = r.billes.map((b) => b.slice());
  if (la) billes[la.s][la.i] = -1;
  if (la?.s === s) return { ...r, billes };
  const libre = billes[s].findIndex(inBase);
  if (p === null || libre < 0) return null;
  billes[s][libre] = p;
  return { ...r, billes };
}

/** Pourquoi cette position ne peut pas se jouer ; null si tout va bien. */
export function pourquoiPas(r: Reprise): string | null {
  for (let t = 0; t < r.n / 2; t++) {
    const rentrees = [t, t + r.n / 2].reduce((a, s) => a + r.billes[s].filter((p) => inHome(r.n, p)).length, 0);
    if (rentrees === 2 * HOME_SIZE) return 'Une équipe a déjà rentré ses 8 billes : la partie est finie.';
  }
  return r.billes.flat().every(inBase) ? 'Pose au moins une bille sur le plateau.' : null;
}

/** Les valeurs qu'on peut choisir, et combien de cartes de chaque il y a en tout. */
export const valeurs = (v: Variants): Rank[] => [...RANKS, ...(v.jokers ? ['X' as Rank] : [])];
export const combien = (n: number, v: Variants, r: Rank) => (r === 'X' ? v.jokers : 4) * decksFor(n);
/** La plus grande main possible au milieu d'une donne (la première de la manche, l'échange fait). */
export const MAIN_MAX = 5;

/** Les valeurs choisies plus de fois qu'il n'y a de cartes, toutes mains réunies : quelqu'un s'est trompé. */
export const enTrop = (n: number, v: Variants, mains: Rank[][]): Rank[] =>
  valeurs(v).filter((r) => mains.flat().filter((x) => x === r).length > combien(n, v, r));

/** De vraies cartes pour ces valeurs. La couleur ne change rien au jeu : on prend celles qui restent dans le paquet. */
function cartesDe(n: number, v: Variants, mains: Rank[][]): Card[][] {
  const paquet = buildDeck(decksFor(n), v.jokers);
  return mains.map((m) => m.map((r) => {
    const k = paquet.findIndex((c) => (r === 'X' ? c[0] === 'X' : c.slice(0, -2) === r));
    if (k < 0) throw new Error('Trop de cartes de cette valeur : ' + r);
    return paquet.splice(k, 1)[0];
  }));
}

/**
 * L'état de la partie à reprendre. `mains` : les valeurs de chaque place, seulement au milieu d'une donne. Sans les cartes
 * déjà jouées, on ne sait pas ce qui reste dans le paquet : la donne suivante repart donc d'un paquet neuf.
 */
export function etatDeReprise(r: Reprise, variantes: Variants, mains: Rank[][] | null): GameState {
  const v: Variants = { ...variantes, rebondissements: false }, st = newGame(r.n, v, r.donneur);
  // Une bille sur son trou de départ vient d'en sortir (elle y bloque le passage) : sinon, elle aurait fait un tour entier.
  st.pawns = r.billes.map((b) => b.map((p) => ({ p, fresh: p === 0 })));
  if (r.tour === null || !mains || mains.every((m) => !m.length)) return st;
  st.hands = cartesDe(r.n, v, mains);
  st.dealNo = 2;
  st.phase = 'play';
  st.passed = st.hands.map((m) => !m.length);
  // Le tour revient à quelqu'un qui a encore des cartes.
  st.turn = [...Array(r.n).keys()].map((k) => (r.tour! + k) % r.n).find((s) => st.hands[s].length)!;
  return st;
}

/** « 3 billes sur le parcours, 1 à la maison » : le résumé d'une place, à relire avant de lancer. */
export function resume(r: Reprise, s: number): string {
  const b = r.billes[s], piste = b.filter((p) => onTrack(r.n, p)).length, maison = b.filter((p) => inHome(r.n, p)).length;
  const l = [piste ? `${piste} sur le parcours` : '', maison ? `${maison} à la maison` : ''].filter(Boolean);
  return l.length ? l.join(', ') : 'tout en réserve';
}
