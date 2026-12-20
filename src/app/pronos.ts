// Les pronostics : avant la première carte, chacun répond en secret à deux questions (qui fera le premier BOUM, qui va
// gagner). La première réponse tombe au premier BOUM, la seconde à la fin. Rien à miser, rien à gagner.
// En ligne, chaque vote est rangé dans la fiche du joueur dans la salle (que chacun peut déjà écrire) : rien dans l'état de
// la partie, qu'un téléphone pas à jour effacerait en jouant. Le secret est celui de l'écran : la base, elle, n'en sait rien.
import type { GameState } from '../engine';

/** b : la place qui fera le premier BOUM ; w : l'équipe gagnante. */
export interface Prono { b: number; w: number }
export interface Vote extends Prono { seat: number; bot: boolean }

/** Les pronostics de la partie en cours, tenus par la source de la partie (ils survivent à un écran refait). */
export interface Pronostics {
  /** Ce qui distingue cette partie de la revanche. */
  readonly cle: string;
  votes(): Vote[];
  voter(p: Prono): void;
  /** Qui a fait le premier BOUM : sa place, null si personne pour l'instant (ou si aucun téléphone ne l'a vu). */
  premier(): number | null;
  /** La question a déjà été posée pour cette partie. */
  pose: string;
}

const KEY = 'toc.pronos';
/** Réglage de la pause : poser les questions au début de chaque partie. */
export const pronosOn = () => { try { return localStorage.getItem(KEY) !== 'non'; } catch { return true; } };
export const setPronosOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'oui' : 'non'); } catch { /* sans stockage : pour cette visite */ } };

/** Un vote lu dans la base ; null s'il ne tient pas debout. */
export function lireProno(p: { b?: unknown; w?: unknown } | null | undefined, n: number): Prono | null {
  const b = p?.b as number, w = p?.w as number;
  return Number.isInteger(b) && b >= 0 && b < n && Number.isInteger(w) && w >= 0 && w < n / 2 ? { b, w } : null;
}

/** Le vote d'un robot : le même sur tous les téléphones, sans rien écrire. Il croit un peu trop en son équipe. */
export function pronoRobot(cle: string, seat: number, n: number): Prono {
  let h = 2166136261;
  for (const c of `${cle}/${seat}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const de = (k: number) => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = (h ^ (h >>> 13)) >>> 0; return h % k; };
  const equipes = n / 2, sienne = seat % equipes;
  return { b: de(n), w: de(10) < 6 ? sienne : de(equipes) };
}

/**
 * Le premier BOUM vient-il d'avoir lieu entre ces deux états ? Rend celui qui l'a fait, sinon null.
 * Renvoyer une bille de son propre camp ne compte pas. Si ce téléphone a sauté des coups et que plusieurs joueurs ont
 * frappé entre-temps, il ne sait pas qui était le premier : il se tait.
 */
export function premierBoum(prev: GameState, next: GameState): number | null {
  if (prev.stats.captures.some((c) => c > 0)) return null;
  const ceux = next.stats.captures.flatMap((c, s) => (c > 0 ? [s] : []));
  return ceux.length === 1 ? ceux[0] : null;
}

/** Qui avait vu juste. boum : null si la question n'a pas de réponse (aucun BOUM, ou personne ne l'a vu). */
export interface Verdict extends Vote { boum: boolean | null; gagne: boolean; points: number }
export function verdicts(votes: Vote[], premier: number | null, gagnants: number): Verdict[] {
  return votes.map((v) => {
    const boum = premier === null ? null : v.b === premier, gagne = v.w === gagnants;
    return { ...v, boum, gagne, points: Number(boum === true) + Number(gagne) };
  }).sort((a, b) => b.points - a.points || Number(a.bot) - Number(b.bot) || a.seat - b.seat);
}

/** « Zoé », « Zoé et toi », « Zoé, Mimi et toi » : toi toujours en dernier. */
export function liste(noms: string[], toi: boolean): string {
  const l = toi ? [...noms, 'toi'] : noms;
  return l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`;
}
