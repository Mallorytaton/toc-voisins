import {
  PAWNS_PER_SEAT, HOME_SIZE, clonePawns, controlledSeat, homeEntry, homeIndex, inBase, inHome,
  isBlocker, occupant, onTrack, progressAt, sameRef, squareOf, startSq, stepForward, teamOf, trackLen,
} from './board';
import { RANKS, rankOf } from './cards';
import { type Ctx, contexte, enArriere, enQuart, placeJouee, prenable, rentrees } from './effets';
import type { Card, GameState, Move, PawnRef, Rank, SevenPart } from './types';

interface Walk {
  p: number;
  /** Cases absolues traversées (hors case d'arrivée). */
  passed: number[];
  /** Case absolue d'arrivée si le pion finit sur le parcours. */
  land: number;
}

/**
 * Avance un pion de k pas en respectant blocages et maison. null si impossible.
 * lap : arrivé devant sa maison, le pion ne rentre pas et refait un tour (il repasse par son départ).
 */
export function walkForward(ctx: Ctx, ref: PawnRef, k: number, lap = false): Walk | null {
  const { n, pawns, v } = ctx;
  const L = trackLen(n);
  const pw = pawns[ref.s][ref.i];
  if (inBase(pw.p) || k <= 0) return null;
  let p = pw.p;
  const passed: number[] = [];
  for (let step = 1; step <= k; step++) {
    const np = lap && p === homeEntry(n) ? 0 : stepForward(n, p);
    if (np < L) {
      const sq = squareOf(n, ref.s, np);
      const occ = occupant(n, pawns, sq, ref);
      if (occ && isBlocker(v, pawns[occ.s][occ.i])) return null;
      // Un rocher adverse (Barrage) : on ne le franchit pas, on ne s'y pose pas.
      if (ctx.x?.rocs.includes(sq)) return null;
      if (step < k) passed.push(sq);
    } else {
      const h = homeIndex(n, np);
      if (h >= HOME_SIZE) return null;
      // On ne peut ni sauter ni rejoindre un pion déjà en maison.
      const taken = pawns[ref.s].some((o, j) => j !== ref.i && inHome(n, o.p) && homeIndex(n, o.p) === h);
      if (taken) return null;
    }
    p = np;
  }
  return { p, passed, land: p < L ? squareOf(n, ref.s, p) : -1 };
}

/**
 * Recule un pion de k pas. Sur le parcours, il n'entre jamais en maison ; un pion déjà en maison
 * peut en ressortir à reculons par le trou d'entrée, sans sauter de bille de sa maison.
 */
export function walkBackward(ctx: Ctx, ref: PawnRef, k: number): Walk | null {
  const { n, pawns, v } = ctx;
  const L = trackLen(n);
  const pw = pawns[ref.s][ref.i];
  if (!onTrack(n, pw.p) && !inHome(n, pw.p)) return null;
  let p = pw.p;
  const passed: number[] = [];
  for (let step = 1; step <= k; step++) {
    // En maison, on redescend vers le 1er trou, puis le trou d'entrée ; sur le parcours, on recule d'un trou.
    const np = inHome(n, p) ? (p === L + 1 ? homeEntry(n) : p - 1) : p === 0 ? L - 1 : p - 1;
    if (inHome(n, np)) {
      const h = homeIndex(n, np);
      if (pawns[ref.s].some((o, j) => j !== ref.i && inHome(n, o.p) && homeIndex(n, o.p) === h)) return null;
    } else {
      const sq = squareOf(n, ref.s, np);
      const occ = occupant(n, pawns, sq, ref);
      if (occ && isBlocker(v, pawns[occ.s][occ.i])) return null;
      if (ctx.x?.rocs.includes(sq)) return null;
      if (step < k) passed.push(sq);
    }
    p = np;
  }
  return { p, passed, land: onTrack(n, p) ? squareOf(n, ref.s, p) : -1 };
}

function sendToBase(ctx: Ctx, ref: PawnRef, caps: PawnRef[]) {
  ctx.pawns[ref.s][ref.i] = { p: -1, fresh: false };
  caps.push(ref);
}

/** Pose la bille et renvoie celle qui s'y trouvait ; faux si elle ne peut pas être prise (trêve, cape). */
function landOn(ctx: Ctx, ref: PawnRef, w: Walk, caps: PawnRef[]): boolean {
  const occ = w.land >= 0 ? occupant(ctx.n, ctx.pawns, w.land, ref) : null;
  if (occ && !prenable(ctx, occ)) return false;
  ctx.pawns[ref.s][ref.i] = { p: w.p, fresh: false };
  if (occ) sendToBase(ctx, occ, caps);
  return true;
}

/** Sort un pion de la base de `owner`. Retourne les pions pris, ou null. */
export function doExit(ctx: Ctx, owner: number, i: number): PawnRef[] | null {
  const pw = ctx.pawns[owner][i];
  if (!inBase(pw.p)) return null;
  const sq = startSq(owner);
  const occ = occupant(ctx.n, ctx.pawns, sq);
  if (occ && (isBlocker(ctx.v, ctx.pawns[occ.s][occ.i]) || !prenable(ctx, occ))) return null;
  if (ctx.x?.rocs.includes(sq)) return null;
  const caps: PawnRef[] = [];
  if (occ) sendToBase(ctx, occ, caps);
  ctx.pawns[owner][i] = { p: 0, fresh: true };
  return caps;
}

/** Le pion passe-t-il devant l'entrée de sa maison en avançant de k ? (il peut alors rentrer ou refaire un tour) */
export const crossesEntry = (n: number, p: number, k: number) => onTrack(n, p) && p + k >= trackLen(n);

/** Coup où une bille refait un tour au lieu de rentrer dans sa maison. */
export const isLap = (m: Move) => (m.kind === 'step' && !!m.lap) || (m.kind === 'seven' && m.parts.some((p) => p.lap));

/** Coup du 4 qui fait ressortir une bille de sa maison. */
export const leavesHome = (st: GameState, m: Move) => m.kind === 'step' && m.steps < 0 && inHome(st.n, st.pawns[m.pawn.s][m.pawn.i].p);

/** Coup jamais obligatoire : refaire un tour, ou ressortir de sa maison. S'il n'y a rien d'autre, on peut défausser. */
export const isOptional = (st: GameState, m: Move) => isLap(m) || leavesHome(st, m);

/** Déplacement simple (steps < 0 : recul ; lap : refait un tour au lieu de rentrer). */
export function doStep(ctx: Ctx, ref: PawnRef, steps: number, lap = false): PawnRef[] | null {
  const w = steps > 0 ? walkForward(ctx, ref, steps, lap) : walkBackward(ctx, ref, -steps);
  if (!w) return null;
  const caps: PawnRef[] = [];
  return landOn(ctx, ref, w, caps) ? caps : null;
}

/** Bille qu'on peut viser avec le Valet : sur le parcours, et pas protégée sur son départ. */
function swappable(ctx: Ctx, r: PawnRef) {
  const pw = ctx.pawns[r.s][r.i];
  return onTrack(ctx.n, pw.p) && !isBlocker(ctx.v, pw) && !ctx.x?.capes.some((c) => sameRef(c, r));
}

/** Sa propre bille, celle qui échange : il suffit qu'elle soit sur le parcours, même tout juste sortie. */
const canSwapOwn = (ctx: Ctx, r: PawnRef) => onTrack(ctx.n, ctx.pawns[r.s][r.i].p);

export function doSwap(ctx: Ctx, a: PawnRef, b: PawnRef): boolean {
  if (sameRef(a, b) || !canSwapOwn(ctx, a) || !swappable(ctx, b)) return false;
  const { n, pawns } = ctx;
  const sqA = squareOf(n, a.s, pawns[a.s][a.i].p);
  const sqB = squareOf(n, b.s, pawns[b.s][b.i].p);
  pawns[a.s][a.i] = { p: progressAt(n, a.s, sqB), fresh: false };
  pawns[b.s][b.i] = { p: progressAt(n, b.s, sqA), fresh: false };
  return true;
}

/** Une étape du 7 : prend les pions atteints et (sauf variante) dépassés. */
function sevenPart(ctx: Ctx, ref: PawnRef, k: number, lap = false): PawnRef[] | null {
  const w = walkForward(ctx, ref, k, lap);
  if (!w) return null;
  const caps: PawnRef[] = [];
  if (!ctx.v.sevenNoPassCapture) {
    for (const sq of w.passed) {
      const occ = occupant(ctx.n, ctx.pawns, sq, ref);
      if (occ && !prenable(ctx, occ)) return null;
      if (occ) sendToBase(ctx, occ, caps);
    }
  }
  return landOn(ctx, ref, w, caps) ? caps : null;
}

/** Applique une partie du 7 (aperçu pendant la répartition). Ne vérifie pas le total. */
export function applySevenPrefix(ctx: Ctx, seat: number, parts: SevenPart[]): PawnRef[] | null {
  const used = new Set<string>();
  const caps: PawnRef[] = [];
  for (const part of parts) {
    const cs = controlledSeat(ctx.n, ctx.pawns, seat);
    const key = part.pawn.s + ':' + part.pawn.i;
    if (part.pawn.s !== cs || used.has(key) || part.steps < 1) return null;
    // Quart de tour : les billes rentrées du voisin ne bougent pas, et on ne leur fait pas refaire un tour.
    if (ctx.x?.quart && (part.lap || inHome(ctx.n, ctx.pawns[cs][part.pawn.i].p))) return null;
    used.add(key);
    const c = sevenPart(ctx, part.pawn, part.steps, !!part.lap);
    if (!c) return null;
    caps.push(...c);
  }
  return caps;
}

/** Joue un 7 complet pour `seat`. Les pions jouables sont réévalués à chaque étape. */
export function doSeven(ctx: Ctx, seat: number, parts: SevenPart[]): PawnRef[] | null {
  const total = parts.reduce((a, p) => a + p.steps, 0);
  return total === 7 ? applySevenPrefix(ctx, seat, parts) : null;
}

const SEVEN_CAP = 4000;

/** Toutes les façons ordonnées de répartir le 7 (chaque pion au plus une fois). */
export function sevenSplits(ctx0: Ctx, seat: number, cap = SEVEN_CAP, laps = true): SevenPart[][] {
  const out: SevenPart[][] = [];
  const rec = (ctx: Ctx, remaining: number, used: string[], parts: SevenPart[]) => {
    if (out.length >= cap) return;
    if (remaining === 0) {
      out.push(parts);
      return;
    }
    const cs = controlledSeat(ctx.n, ctx.pawns, seat);
    for (let i = 0; i < PAWNS_PER_SEAT; i++) {
      const key = cs + ':' + i;
      if (used.includes(key) || inBase(ctx.pawns[cs][i].p) || (ctx.x?.quart && inHome(ctx.n, ctx.pawns[cs][i].p))) continue;
      // Règle de base : le 7 se partage entre deux pions au plus.
      if (!ctx.v.sevenAnyPawns && used.length >= 2) continue;
      const ref = { s: cs, i };
      for (let k = 1; k <= remaining; k++) {
        // Devant sa maison, la bille peut rentrer ou refaire un tour.
        const ways = laps && crossesEntry(ctx.n, ctx.pawns[cs][i].p, k) ? [false, true] : [false];
        let any = false;
        for (const lap of ways) {
          const c2: Ctx = { ...ctx, pawns: clonePawns(ctx.pawns) };
          if (!sevenPart(c2, ref, k, lap)) continue;
          any = true;
          rec(c2, remaining - k, [...used, key], [...parts, lap ? { pawn: ref, steps: k, lap: true } : { pawn: ref, steps: k }]);
          if (out.length >= cap) return;
        }
        // Si k pas sont impossibles (des deux façons), k+1 le sont aussi (même chemin, plus long). Sauf pendant une trêve ou
        // sous une cape : on ne s'arrête pas sur cette bille, mais on peut la dépasser.
        if (!any && !ctx.x) break;
      }
    }
  };
  rec(ctx0, 7, [], []);
  return out;
}

type MoveTpl =
  | { kind: 'exit'; pawn: PawnRef }
  | { kind: 'step'; pawn: PawnRef; steps: number; lap?: boolean }
  | { kind: 'swap'; pawn: PawnRef; target: PawnRef }
  | { kind: 'seven'; parts: SevenPart[] };

const FORWARD: Partial<Record<Rank, number>> = {
  A: 1, '2': 2, '3': 3, '5': 5, '6': 6, '8': 8, '9': 9, '10': 10, Q: 12, K: 13,
};

/**
 * Coups possibles pour une valeur de carte donnée (sans tenir compte de la carte physique).
 * laps : compter aussi les coups jamais obligatoires (dépasser sa maison pour refaire un tour,
 * ressortir de sa maison avec le 4).
 */
export function movesForRank(st: GameState, seat: number, rank: Rank, cap?: number, laps = true): MoveTpl[] {
  const { n, variants: v } = st;
  const ctx = contexte(st);
  // Quart de tour : on joue les billes du voisin de gauche, sans toucher aux rentrées ni leur faire refaire un tour.
  const quart = seat === st.turn && enQuart(st), acteur = quart ? placeJouee(st) : seat;
  if (quart) laps = false;
  const cs = controlledSeat(n, st.pawns, acteur);
  const out: MoveTpl[] = [];
  const fige = (r: PawnRef) => quart && inHome(n, st.pawns[r.s][r.i].p);
  const tryCtx = (): Ctx => ({ ...ctx, pawns: clonePawns(st.pawns) });
  /** Le coup se joue-t-il vraiment ? (une trêve ou une cape interdit de s'arrêter sur une bille) */
  const joue = (ref: PawnRef, k: number, lap = false) => (ctx.x ? !!doStep(tryCtx(), ref, k, lap) : !!(k > 0 ? walkForward(ctx, ref, k, lap) : walkBackward(ctx, ref, -k)));
  const forwardMoves = (ref: PawnRef, k: number) => {
    if (fige(ref)) return;
    if (joue(ref, k)) out.push({ kind: 'step', pawn: ref, steps: k });
    // Devant sa maison, la bille peut aussi la dépasser et refaire un tour (au choix du joueur).
    if (laps && crossesEntry(n, st.pawns[ref.s][ref.i].p, k) && joue(ref, k, true)) out.push({ kind: 'step', pawn: ref, steps: k, lap: true });
  };
  /** Marche arrière : la carte fait reculer une bille du parcours (celles en maison ne bougent pas). */
  const reculer = (ref: PawnRef, k: number) => {
    if (onTrack(n, st.pawns[ref.s][ref.i].p) && joue(ref, -k)) out.push({ kind: 'step', pawn: ref, steps: -k });
  };
  const arriere = seat === st.turn && enArriere(st) && RECULE[rank];
  if (arriere) {
    // Le 5 des autres (variante) et le 7 reculent aussi, d'une seule bille ; le 4 recule déjà.
    const places = rank === '5' && v.fiveOthers ? Array.from({ length: n }, (_, s) => s).filter((s) => s !== acteur) : [cs];
    for (const s of places) for (let i = 0; i < PAWNS_PER_SEAT; i++) reculer({ s, i }, arriere);
    return quart ? out.filter((m) => !finit(st, ctx, acteur, m)) : out;
  }

  if (rank === 'A' || rank === 'K') {
    const i = st.pawns[cs].findIndex((pw) => inBase(pw.p));
    if (i >= 0 && doExit(tryCtx(), cs, i)) out.push({ kind: 'exit', pawn: { s: cs, i } });
  }

  let forward = FORWARD[rank];
  if (rank === 'J' && v.jackEleven) forward = 11;
  // Règle de base : le Roi sert seulement à sortir.
  if (rank === 'K' && !v.kingThirteen) forward = undefined;
  if (rank === '5' && v.fiveOthers) {
    for (let s = 0; s < n; s++) {
      if (s === acteur) continue;
      for (let i = 0; i < PAWNS_PER_SEAT; i++) forwardMoves({ s, i }, 5);
    }
    return quart ? out.filter((m) => !finit(st, ctx, acteur, m)) : out;
  }
  if (forward) {
    for (let i = 0; i < PAWNS_PER_SEAT; i++) forwardMoves({ s: cs, i }, forward);
  }
  if (rank === '4') {
    for (let i = 0; i < PAWNS_PER_SEAT; i++) {
      // Une bille en maison peut aussi en ressortir à reculons.
      if (!laps && inHome(n, st.pawns[cs][i].p)) continue;
      if (joue({ s: cs, i }, -4)) out.push({ kind: 'step', pawn: { s: cs, i }, steps: -4 });
    }
  }
  if (rank === 'J' && !v.jackEleven) {
    for (let i = 0; i < PAWNS_PER_SEAT; i++) {
      const a = { s: cs, i };
      if (!canSwapOwn(ctx, a)) continue;
      for (let s = 0; s < n; s++) {
        for (let j = 0; j < PAWNS_PER_SEAT; j++) {
          const b = { s, i: j };
          if (!sameRef(a, b) && swappable(ctx, b)) out.push({ kind: 'swap', pawn: a, target: b });
        }
      }
    }
  }
  if (rank === '7') {
    for (const parts of sevenSplits(ctx, acteur, quart ? undefined : cap, laps)) out.push({ kind: 'seven', parts });
  }
  return quart ? out.filter((m) => !finit(st, ctx, acteur, m)) : out;
}

/** Ce que reculent les cartes pendant une Marche arrière. */
export const RECULE: Partial<Record<Rank, number>> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10 };

/** Quart de tour : on ne fait pas gagner les autres à leur place (le coup qui rentrerait leur dernière bille n'existe pas). */
function finit(st: GameState, ctx: Ctx, acteur: number, m: MoveTpl): boolean {
  const { n } = st, t = teamOf(n, acteur);
  if (rentrees(n, st.pawns, t) < 2 * HOME_SIZE - 2) return false;
  const c: Ctx = { ...ctx, pawns: clonePawns(st.pawns) };
  if (m.kind === 'step') doStep(c, m.pawn, m.steps, !!m.lap);
  else if (m.kind === 'seven') doSeven(c, acteur, m.parts);
  return rentrees(n, c.pawns, t) === 2 * HOME_SIZE;
}

/** Liste des coups légaux du joueur dont c'est le tour. */
export function legalMoves(st: GameState): Move[] {
  if (st.phase !== 'play' || (st.rebond && st.rebond.demande)) return [];
  const seat = st.turn;
  const hand = st.hands[seat];
  const cache = new Map<Rank, MoveTpl[]>();
  const get = (r: Rank) => {
    let m = cache.get(r);
    if (!m) cache.set(r, (m = movesForRank(st, seat, r)));
    return m;
  };
  const out: Move[] = [];
  for (const card of hand) {
    const r = rankOf(card);
    if (r === '?') continue;
    const ranks = r === 'X' ? RANKS : [r];
    for (const as of ranks) for (const t of get(as)) out.push({ ...t, card, as } as Move);
  }
  // Rien d'autre à jouer que refaire un tour ou ressortir de sa maison : on peut aussi défausser (ces coups restent un choix).
  if (hand.length > 0 && !out.some((m) => !isOptional(st, m))) out.push(...discardMoves(st, hand));
  // Sortie de secours : un choix de plus, deux cartes défaussées (dans l'ordre : la seconde finit sur la défausse).
  const rescue = rescuePawn(st);
  if (rescue) {
    for (const card of hand) {
      for (const pair of hand) if (pair !== card) out.push({ kind: 'exit', card, as: rankOf(card) as Rank, pawn: rescue, pair });
    }
  }
  return out;
}

/** Donnes passées de suite sans bille sortie avant d'avoir droit à la sortie de secours. */
export const RESCUE_AFTER = 2;

/** La place a-t-elle une bille sur le parcours ? (celles déjà rentrées en maison ne comptent pas) */
export const hasPawnOut = (st: GameState, seat: number) => st.pawns[seat].some((pw) => onTrack(st.n, pw.p));

/** Sortie de secours d'un coup : les deux cartes défaussées pour sortir une bille. */
export const isRescue = (m: Move): m is Extract<Move, { kind: 'exit' }> & { pair: Card } => m.kind === 'exit' && !!m.pair;

/**
 * Sortie de secours (variante rescueExit) : le joueur dont c'est le tour a passé deux donnes de suite sans bille
 * sur le parcours, n'en a toujours pas, et n'a aucune carte pour sortir (As, Roi, Joker). Il peut alors défausser
 * deux cartes pour sortir une bille. Retourne la bille qui sortirait, ou null si la règle ne s'applique pas.
 */
export function rescuePawn(st: GameState): PawnRef | null {
  if (!st.variants.rescueExit || st.phase !== 'play' || enQuart(st)) return null;
  const seat = st.turn;
  const hand = st.hands[seat];
  if ((st.stuck?.[seat] ?? 0) < RESCUE_AFTER || hand.length < 2) return null;
  if (hand.some((c) => ['A', 'K', 'X', '?'].includes(rankOf(c)))) return null;
  const cs = controlledSeat(st.n, st.pawns, seat);
  if (hasPawnOut(st, cs)) return null;
  const i = st.pawns[cs].findIndex((pw) => inBase(pw.p));
  if (i < 0 || !doExit(contexte(st, true), cs, i)) return null;
  return { s: cs, i };
}

/** Un Rebondissement en cours empêche de jouer (quart de tour, trêve, rocher…) : on n'y perd jamais toute sa main. */
export const gene = (st: GameState) => !!st.rebond && st.rebond.effets.length > 0 && (enQuart(st) || hasPlayableCard({ ...st, rebond: { ...st.rebond, effets: [] } }));
/** Sans coup possible, ne jette-t-on qu'une carte ? (variante discardOne, ou gêné par un Rebondissement) */
export const defausseUne = (st: GameState) => st.variants.discardOne || gene(st);

/** Défausse faute de coup : toute la main, ou une carte au choix (variante discardOne, ou gêné par un Rebondissement). */
function discardMoves(st: GameState, hand: Card[]): Move[] {
  if (!defausseUne(st)) return [{ kind: 'discard', card: '' }];
  return [...new Set(hand)].map((card) => ({ kind: 'discard', card }) as Move);
}

/**
 * Coups légaux de `seat` avec une carte précise de sa main (ce que l'interface surligne
 * quand on touche une carte). Vide si ce n'est pas son tour ou si la carte ne joue pas.
 */
export function legalMovesFor(st: GameState, seat: number, card: Card): Move[] {
  if (st.phase !== 'play' || st.turn !== seat || !st.hands[seat].includes(card)) return [];
  // Sortie de secours : `card` est la première des deux cartes défaussées.
  return legalMoves(st).filter((m) => m.kind === 'discard' ? m.card === card || m.card === '' : m.card === card);
}

/** Version rapide : le joueur a-t-il au moins un coup jouable (refaire un tour ou ressortir de sa maison ne comptent pas : il peut défausser) ? */
export function hasPlayableCard(st: GameState): boolean {
  const seat = st.turn;
  const seen = new Set<string>();
  for (const card of st.hands[seat]) {
    const r = rankOf(card);
    if (r === '?') continue;
    for (const as of r === 'X' ? RANKS : [r]) {
      if (seen.has(as)) continue;
      seen.add(as);
      if (movesForRank(st, seat, as, 1, false).length > 0) return true;
    }
  }
  return false;
}

export function moveKey(m: Move): string {
  switch (m.kind) {
    case 'discard':
      return `discard|${m.card}`;
    case 'exit':
      return `exit|${m.card}|${m.as}|${m.pawn.s}.${m.pawn.i}${m.pair ? '|+' + m.pair : ''}`;
    case 'step':
      return `step|${m.card}|${m.as}|${m.pawn.s}.${m.pawn.i}|${m.steps}${m.lap ? '|tour' : ''}`;
    case 'swap':
      return `swap|${m.card}|${m.as}|${m.pawn.s}.${m.pawn.i}|${m.target.s}.${m.target.i}`;
    case 'seven':
      return `seven|${m.card}|${m.as}|` + m.parts.map((p) => `${p.pawn.s}.${p.pawn.i}x${p.steps}${p.lap ? 't' : ''}`).join(',');
  }
}
