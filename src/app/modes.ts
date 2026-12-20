// Le mode d'une partie : classique ou Rebondissements, plus les règles maison (les variantes du moteur). Le dernier choix est
// gardé sur le téléphone : la prochaine table s'ouvre comme la précédente.
import { DEFAULT_VARIANTS, type Variants } from '../engine';

export interface HouseRule {
  id: string;
  label: string;
  /** Sur le ticket du mode, à côté des autres : deux ou trois mots */
  short: string;
  desc: string;
  get: (v: Variants) => boolean;
  set: (v: Variants, on: boolean) => Variants;
}

/** Les règles maison, rangées par ce qu'elles changent. Toutes éteintes, on joue aux règles classiques. */
export const HOUSE_RULES: { title: string; rules: HouseRule[] }[] = [
  { title: 'Les cartes', rules: [
    { id: 'roi', label: 'Le Roi avance aussi de 13', short: 'Roi à 13', desc: 'En plus de sortir une bille.', get: (v) => v.kingThirteen, set: (v, on) => ({ ...v, kingThirteen: on }) },
    { id: 'valet', label: 'Le Valet avance de 11', short: 'Valet à 11', desc: 'Au lieu d’échanger deux billes.', get: (v) => v.jackEleven, set: (v, on) => ({ ...v, jackEleven: on }) },
    { id: 'cinq', label: 'Le 5 fait avancer un autre joueur', short: '5 pour un autre', desc: 'On avance de 5 la bille de quelqu’un d’autre.', get: (v) => v.fiveOthers, set: (v, on) => ({ ...v, fiveOthers: on }) },
    { id: 'jokers', label: 'Jokers dans le paquet', short: 'Jokers', desc: 'Deux jokers par paquet, qui remplacent n’importe quelle carte.', get: (v) => v.jokers > 0, set: (v, on) => ({ ...v, jokers: on ? 2 : 0 }) },
  ] },
  { title: 'Le 7', rules: [
    { id: 'sept', label: 'Le 7 sur plus de deux billes', short: '7 partagé', desc: 'Les 7 pas se partagent entre autant de billes qu’on veut.', get: (v) => v.sevenAnyPawns, set: (v, on) => ({ ...v, sevenAnyPawns: on }) },
    { id: 'rafle', label: 'Le 7 prend les billes dépassées', short: '7 qui rafle', desc: 'Chaque bille sautée retourne dans sa réserve.', get: (v) => !v.sevenNoPassCapture, set: (v, on) => ({ ...v, sevenNoPassCapture: !on }) },
  ] },
  { title: 'Sortir et se débloquer', rules: [
    { id: 'defausse', label: 'Défausser une seule carte', short: 'Une défausse', desc: 'Sans coup possible, on jette une carte au lieu de toute sa main.', get: (v) => v.discardOne, set: (v, on) => ({ ...v, discardOne: on }) },
    { id: 'secours', label: 'Sortie de secours', short: 'Sortie de secours', desc: 'Après deux donnes passées sans bille sur le parcours ni carte pour sortir, on peut défausser deux cartes pour sortir une bille.', get: (v) => v.rescueExit, set: (v, on) => ({ ...v, rescueExit: on }) },
    { id: 'depart', label: 'Départ libre', short: 'Départ libre', desc: 'Une bille qui vient de sortir ne bloque plus le passage : on peut la dépasser ou la prendre.', get: (v) => !v.startBlocks, set: (v, on) => ({ ...v, startBlocks: !on }) },
  ] },
];
export const ALL_RULES = HOUSE_RULES.flatMap((g) => g.rules);

/** Règles complètes (les vieilles parties n'ont pas toutes les clés). */
export const withDefaults = (v?: Partial<Variants>): Variants => ({ ...DEFAULT_VARIANTS, ...v });

/** Les règles maison qui s'écartent de la règle classique. */
export const houseRules = (v: Variants) => ALL_RULES.filter((r) => r.get(v));
export const modeName = (v: Variants) => (v.rebondissements ? 'Rebondissements' : 'Classique');
/** « Jokers, Roi à 13 » ; « Jokers, Roi à 13 et 2 autres » quand il y en a trop pour une ligne. */
export function houseSummary(v: Variants, max = 2): string {
  const on = houseRules(v), rest = on.length - max;
  if (!on.length) return 'Sans règle maison';
  const shown = on.slice(0, rest === 1 ? max + 1 : max).map((r) => r.short).join(', ');
  return rest > 1 ? `${shown} et ${rest} autres` : shown;
}

/** Une ou deux règles maison tirées au sort, à la place de celles en cours ; jamais deux fois le même tirage de suite. */
export function drawRules(v: Variants, random: () => number = Math.random): Variants {
  const now = houseRules(v).map((r) => r.id).sort().join();
  const bare = { ...DEFAULT_VARIANTS, rebondissements: v.rebondissements };
  for (;;) {
    const pool = [...ALL_RULES], pick = Array.from({ length: random() < 0.5 ? 1 : 2 }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
    if (pick.map((r) => r.id).sort().join() === now) continue;
    return pick.reduce((acc, r) => r.set(acc, true), bare);
  }
}

const KEY = 'toc.regles';
/** Les règles de la dernière table ouverte sur ce téléphone. */
export function savedRules(): Variants {
  try { return withDefaults(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Variants>); } catch { return { ...DEFAULT_VARIANTS }; }
}
export function saveRules(v: Variants) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sans stockage : pour cette fois seulement */ }
}
