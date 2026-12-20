// Les Rebondissements en cours : le paquet, ce que chaque effet interdit, et le moment où il s'éteint.
// Les coups (moves.ts) lisent ces règles par leur contexte : l'aperçu, le tableau du 7 et les robots les respectent d'office.
import { PAWNS_PER_SEAT, Pawns, clonePawns, inHome, sameRef, teamCount, teamOf } from './board';
import { Rng, shuffle } from './cards';
import type { CarteRebond, Effet, EvtRebond, GameState, PawnRef, Rebond, Variants } from './types';

export type Famille = 'clin' | 'coup' | 'chambard';
export const FAMILLE: Record<CarteRebond, Famille> = {
  cape: 'clin', barrage: 'clin', double: 'clin', mains: 'clin', pickpocket: 'clin', sosie: 'clin',
  evasion: 'coup', boomerang: 'coup', quart: 'chambard', arriere: 'chambard', treve: 'chambard',
};
/** Le paquet : deux Capes, deux Barrages, deux Sosies et une de chacune des autres. */
export const PAQUET: CarteRebond[] = [
  'cape', 'cape', 'barrage', 'barrage', 'sosie', 'sosie', 'double', 'mains', 'pickpocket', 'evasion', 'boomerang', 'quart', 'arriere', 'treve',
];
/** Dernière page : dès qu'une équipe a rentré autant de billes, les cartes rouges et bleues ne se jouent plus. */
export const DERNIERE_PAGE = 6;

export const rebondNeuf = (n: number): Rebond => ({
  pile: [], tenus: Array(n).fill(''), joue: Array(teamCount(n)).fill(false), effets: [], double: -1, demande: '', evts: [],
});
export const cloneRebond = (r: Rebond): Rebond => ({
  ...r, pile: r.pile.slice(), tenus: r.tenus.slice(), joue: r.joue.slice(), evts: r.evts.slice(),
  effets: r.effets.map((e) => ({ ...e, reste: e.reste.slice(), ...(e.ref ? { ref: { ...e.ref } } : {}) })),
});
/** Numéro de la dernière carte jouée. */
export const dernierEvt = (r: Rebond) => r.evts.reduce((a, e) => Math.max(a, e.n), 0);
export const raconter = (r: Rebond, e: Omit<EvtRebond, 'n'>) => { r.evts = [...r.evts, { ...e, n: dernierEvt(r) + 1 }].slice(-3); };
/** Ce que voit une place (-1 : la table) : les autres tiennent une carte, on ne sait pas laquelle. */
export const masquer = (r: Rebond, s: number): Rebond => ({ ...r, pile: [], tenus: r.tenus.map((c, k) => (k === s ? c : c && '?')) });

/** Un paquet neuf mélangé, sans les cartes que quelqu'un tient. */
export function paquetNeuf(r: Rebond, rng: Rng): CarteRebond[] {
  const p = PAQUET.slice();
  for (const t of r.tenus) { const k = p.indexOf(t as CarteRebond); if (k >= 0) p.splice(k, 1); }
  return shuffle(p, rng);
}
/** Cette place pioche une carte Rebondissement. Une seule en main à la fois. */
export function piocher(r: Rebond, s: number, rng: Rng): boolean {
  if (r.tenus[s]) return false;
  if (!r.pile.length) r.pile = paquetNeuf(r, rng);
  r.tenus[s] = r.pile.pop()!;
  return true;
}

export const rentrees = (n: number, pawns: Pawns, t: number) =>
  [t, t + n / 2].reduce((a, s) => a + pawns[s].filter((p) => inHome(n, p.p)).length, 0);
export const dernierePage = (st: GameState) =>
  Array.from({ length: teamCount(st.n) }, (_, t) => rentrees(st.n, st.pawns, t)).some((k) => k >= DERNIERE_PAGE);

// ---------- Ce que les effets changent au tour en cours ----------
const effets = (st: GameState) => (st.rebond ? st.rebond.effets : []);
/** Quart de tour : cette place joue (ou jouera, à son prochain tour) les billes de son voisin de gauche. */
export const quartDe = (st: GameState, s: number) => effets(st).some((e) => e.c === 'quart' && e.reste.includes(s));
/** … et c'est son tour. */
export const enQuart = (st: GameState) => quartDe(st, st.turn);
/** La place dont on joue les billes à ce tour (la sienne, sauf pendant un quart de tour). */
export const placeJouee = (st: GameState) => (enQuart(st) ? (st.turn + 1) % st.n : st.turn);
/** Marche arrière : les cartes de 2 à 10 de la place dont c'est le tour font reculer. */
export const arriereDe = (st: GameState, s: number) => effets(st).some((e) => e.c === 'arriere' && e.reste.includes(s) && teamOf(st.n, e.par) !== teamOf(st.n, s));
export const enArriere = (st: GameState) => arriereDe(st, st.turn);
export const enTreve = (st: GameState) => effets(st).some((e) => e.c === 'treve');

/** Les interdits du tour en cours, pour la place qui joue. */
export interface Interdits {
  /** Cases barrées par un rocher adverse */
  rocs: number[];
  /** Billes sous une cape : ni BOUM, ni Valet */
  capes: PawnRef[];
  /** Personne ne renvoie personne */
  treve: boolean;
  /** Les billes rentrées ne bougent plus, et on ne fait pas refaire un tour à une bille qui n'est pas à soi */
  quart: boolean;
}
/** Ce qu'il faut pour essayer un coup : les billes, les variantes et les interdits du moment. */
export interface Ctx {
  n: number;
  v: Variants;
  pawns: Pawns;
  x?: Interdits;
}
export function interdits(st: GameState): Interdits | undefined {
  const es = effets(st);
  if (!es.length) return undefined;
  const t = teamOf(st.n, st.turn);
  return {
    rocs: es.flatMap((e) => (e.c === 'barrage' && teamOf(st.n, e.par) !== t ? [e.sq!] : [])),
    capes: es.flatMap((e) => (e.c === 'cape' ? [e.ref!] : [])),
    treve: enTreve(st), quart: enQuart(st),
  };
}
/** Le contexte d'un coup dans l'état `st` ; copie : sur une copie des billes, qu'on peut abîmer. */
export const contexte = (st: GameState, copie = false): Ctx => {
  const x = interdits(st);
  return { n: st.n, v: st.variants, pawns: copie ? clonePawns(st.pawns) : st.pawns, ...(x ? { x } : {}) };
};
/** Cette bille peut-elle être renvoyée ? (pas pendant une trêve, pas sous une cape) */
export const prenable = (ctx: Ctx, r: PawnRef) => !ctx.x || (!ctx.x.treve && !ctx.x.capes.some((c) => sameRef(c, r)));

// ---------- La vie des effets ----------
/** Cette place a eu son tour (ou n'a plus de cartes) : chaque effet la raye ; un quart de tour finit avec le tour de celui qui l'a lancé. */
export function rayer(r: Rebond, s: number) {
  for (const e of r.effets) e.reste = e.reste.filter((q) => q !== s);
  r.effets = r.effets.filter((e) => e.reste.length > 0 && !(e.c === 'quart' && s === e.par));
}
/** Au tour de `s` : ce qu'il avait posé « jusqu'à son prochain tour » s'arrête. */
export function reprendre(r: Rebond, s: number) {
  r.effets = r.effets.filter((e) => e.par !== s || e.c === 'quart');
}
/** Un rocher sur lequel une bille de son camp vient de s'arrêter s'efface. */
export function deblayer(r: Rebond, occupee: (sq: number) => boolean) {
  r.effets = r.effets.filter((e) => e.c !== 'barrage' || !occupee(e.sq!));
}
/** Les places qui vont jouer après `s`, dans l'ordre du tour ; avec lui à la fin si `soi`. */
export const tourDeTable = (n: number, s: number, soi = false) => Array.from({ length: soi ? n : n - 1 }, (_, k) => (s + 1 + k) % n);
export const poserEffet = (r: Rebond, e: Effet) => { r.effets.push(e); };
export const BILLES = Array.from({ length: PAWNS_PER_SEAT }, (_, i) => i);
