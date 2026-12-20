// Les réactions de la partie : ce que les billes se lancent. Quatre gentillesses (dont la main à taper, pour son partenaire)
// et huit farces. Il n'y a plus de phrases toutes faites ; pour parler, il y a le chat.
// En ligne, un lancer passe par rooms/<code>/emotes/<place> : `t` reste un texte lisible, que les téléphones pas encore à jour
// affichent en bulle ; `k` (quoi) et `a` (sur qui) disent le reste aux autres. Toute la table le voit, d'un perso à l'autre.
import { partner } from '../engine';

export type Lancer = 'coeur' | 'bouquet' | 'couronne' | 'main' | 'tomate' | 'neige' | 'tarte' | 'ballon' | 'poulet' | 'enclume' | 'orage' | 'reveil';
/** Un lancer reçu : quoi, et sur quelle place. */
export interface Jet { k: Lancer; a: number }

/** Dans l'ordre de la fenêtre des réactions. titre : la question « sur qui ? » ; gentil : ce n'est pas une farce. */
export const LANCERS: Record<Lancer, { nom: string; emoji: string; titre: string; gentil?: boolean }> = {
  coeur: { nom: 'Cœur', emoji: '❤️', titre: 'Un cœur pour…', gentil: true },
  bouquet: { nom: 'Bouquet', emoji: '💐', titre: 'Un bouquet pour…', gentil: true },
  couronne: { nom: 'Couronne', emoji: '👑', titre: 'La couronne pour…', gentil: true },
  main: { nom: 'Tope là !', emoji: '✋', titre: 'Tope là !', gentil: true },
  tomate: { nom: 'Tomate', emoji: '🍅', titre: 'Une tomate pour…' },
  neige: { nom: 'Neige', emoji: '❄️', titre: 'Une boule de neige pour…' },
  tarte: { nom: 'Tarte', emoji: '🥧', titre: 'Une tarte à la crème pour…' },
  ballon: { nom: 'Eau', emoji: '💦', titre: 'Un ballon d’eau pour…' },
  poulet: { nom: 'Poulet', emoji: '🐔', titre: 'Un poulet pour…' },
  enclume: { nom: 'Enclume', emoji: '🔨', titre: 'Une enclume pour…' },
  orage: { nom: 'Orage', emoji: '⛈️', titre: 'Un orage pour…' },
  reveil: { nom: 'Réveil', emoji: '⏰', titre: 'Un réveil pour…' },
};
export const TOUS_LANCERS = Object.keys(LANCERS) as Lancer[];

/** Le texte d'un lancer : la bulle des anciennes versions, et le fil de la table. */
export const texteJet = (k: Lancer, nom: string) => `${LANCERS[k].emoji} pour ${nom}`.slice(0, 40);

/** Sur qui peut-on le lancer ? La main ne se tape qu'avec son partenaire. */
export const ciblesDe = (k: Lancer, n: number, moi: number): number[] =>
  (k === 'main' ? [partner(n, moi)] : Array.from({ length: n }, (_, s) => s).filter((s) => s !== moi));

/** Lit un lancer reçu de la base ; null si ce n'en est pas un (une réaction d'une ancienne version), ou s'il ne tient pas debout. */
export function lireJet(e: { k?: unknown; a?: unknown }, de: number, n: number): Jet | null {
  const k = e.k as Lancer, a = e.a as number;
  return typeof k === 'string' && TOUS_LANCERS.includes(k) && Number.isInteger(a) && ciblesDe(k, n, de).includes(a) ? { k, a } : null;
}

const hasard = <T>(l: readonly T[], rnd: () => number): T => l[Math.floor(rnd() * l.length)];
const FARCES = TOUS_LANCERS.filter((k) => !LANCERS[k].gentil), DOUCEURS: Lancer[] = ['coeur', 'bouquet', 'couronne'];
/** Ce que répond un robot qu'on vient de viser : une farce pour une farce, une gentillesse pour une gentillesse. */
export const riposte = (k: Lancer, rnd: () => number = Math.random): Lancer => hasard(LANCERS[k].gentil ? DOUCEURS : FARCES, rnd);

/**
 * Les réactions proposées sur la page BOUM. moi : ta place ; by : celui qui a frappé ; hit : ceux qui sont touchés.
 * Ton camp a frappé : on tope et on chambre la victime. Sinon (ou si c'est toi qu'il a touché) : on se venge.
 */
export function apresBoum(n: number, moi: number, by: number, hit: number[]): Jet[] {
  const ami = partner(n, moi), v = hit.find((s) => s !== moi) ?? hit[0];
  if ((by !== moi && by !== ami) || hit.includes(moi)) return [{ k: 'tomate', a: by }, { k: 'enclume', a: by }, { k: 'orage', a: by }];
  return [{ k: 'main', a: ami }, by === moi ? { k: 'neige', a: v } : { k: 'couronne', a: by }, { k: 'poulet', a: v }];
}
