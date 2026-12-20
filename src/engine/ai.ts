import { homeEntry, inBase, inHome, onTrack, partner, progressAt, squareOf, teamOf, trackLen } from './board';
import { Rng, rankOf } from './cards';
import { masquer } from './effets';
import { applyMove } from './game';
import { isRescue, legalMoves } from './moves';
import { type RebondAction, jouerRebond, rebondActions } from './rebond';
import type { Card, GameState, Move } from './types';

/** Valeurs de cartes, de celle dont on se sépare le plus volontiers à celle qu'on garde. */
const WORTH = ['2', '3', '6', '8', '9', '10', '5', 'Q', '4', 'J', 'A', 'K', '7', 'X'];

/** Score d'une position du point de vue de l'équipe de `seat` (plus c'est haut, mieux c'est). */
function evaluate(st: GameState, seat: number): number {
  const n = st.n;
  const L = trackLen(n);
  const myTeam = teamOf(n, seat);
  let score = 0;
  for (let s = 0; s < n; s++) {
    const sign = teamOf(n, s) === myTeam ? 1 : -0.7;
    for (const pw of st.pawns[s]) {
      let v = 0;
      if (inBase(pw.p)) v = 0;
      else if (inHome(n, pw.p)) v = L + 40 + pw.p;
      else v = 15 + (pw.p > homeEntry(n) ? 0 : pw.p); // au-delà de son entrée, le pion doit refaire un tour
      score += sign * v;
    }
  }
  if (st.winner >= 0) score += st.winner === myTeam ? 1e6 : -1e6;
  return score;
}

/** Robot simple : choisit le coup qui maximise l'évaluation, avec un peu d'aléa. */
export function botMove(st0: GameState, rng: Rng, noise = 4): Move {
  // Le robot joue avec ce qu'il a le droit de savoir : il ne voit pas quel Rebondissement tiennent les autres.
  const st = st0.rebond ? { ...st0, rebond: masquer(st0.rebond, st0.turn) } : st0;
  const moves = legalMoves(st);
  if (moves.length === 1) return moves[0];
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const after = applyMove(st, m);
    // On garde les Jokers et les 7 si un coup équivalent existe avec une autre carte.
    const keep = m.kind !== 'discard' && rankOf(m.card) === 'X' ? 6 : 0;
    // Sortie de secours : on jette ses deux cartes les moins utiles.
    const cost = isRescue(m) ? (WORTH.indexOf(rankOf(m.card)) + WORTH.indexOf(rankOf(m.pair))) * 0.4 : 0;
    const sc = evaluate(after, st.turn) - keep - cost + rng() * noise;
    if (sc > bestScore) {
      bestScore = sc;
      best = m;
    }
  }
  return best;
}

// ---------- Les robots et les Rebondissements ----------
/** Avance de l'équipe `t` sur les autres (ou retard), en trous. */
const avance = (st: GameState, t: number) => {
  let x = 0;
  st.pawns.forEach((r, s) => r.forEach((pw) => {
    const v = inBase(pw.p) ? 0 : inHome(st.n, pw.p) ? trackLen(st.n) + 6 : pw.p + 4;
    x += teamOf(st.n, s) === t ? v : -v / (st.n / 2 - 1);
  }));
  return x;
};
/** Ce que risque une bille : le nombre d'adversaires à portée de carte derrière elle, fois le chemin qu'elle perdrait. */
const danger = (st: GameState, s: number, i: number) => {
  const { n } = st, p = st.pawns[s][i].p;
  if (!onTrack(n, p) || p < 12) return 0;
  const sq = squareOf(n, s, p);
  let d = 0;
  for (let k = 0; k < n; k++) if (teamOf(n, k) !== teamOf(n, s)) for (const q of st.pawns[k]) {
    const e = onTrack(n, q.p) ? progressAt(n, k, sq) - q.p : 0;
    if (e > 0 && e <= 12) d++;
  }
  return d * p;
};
const NOTE: Record<string, number> = { A: 5, K: 5, X: 6, '7': 5, J: 4, '4': 3, Q: 3, '10': 2, '9': 2, '8': 2 };

/** La carte Rebondissement que joue un robot à ce tour, ou null s'il la garde. */
export function botRebond(st0: GameState, rng: Rng): RebondAction | null {
  if (!st0.rebond) return null;
  const st: GameState = { ...st0, rebond: masquer(st0.rebond, st0.turn) };
  const acts = rebondActions(st);
  if (!acts.length) return null;
  const s = st.turn, t = teamOf(st.n, s), hand = st.hands[s], c = acts[0].c;
  const pire = hand.slice().sort((a, b) => WORTH.indexOf(rankOf(a)) - WORTH.indexOf(rankOf(b)))[0];
  const au = (f: (a: RebondAction) => boolean) => acts.find(f) ?? null;
  const vaut = (x: GameState) => evaluate(x, s);
  /** Ce que vaudrait le meilleur coup dans cet état. */
  const mieux = (x: GameState): number => Math.max(...legalMoves(x).slice(0, 160).map((m) => vaut(applyMove(x, m))));
  switch (c) {
    case 'cape': case 'barrage': {
      const best = acts.map((a) => ({ a, d: danger(st, a.ref!.s, a.ref!.i) })).sort((x, y) => y.d - x.d)[0];
      return best.d > 40 ? best.a : null;
    }
    case 'treve': {
      const d = [s, partner(st.n, s)].reduce((a, q) => a + Math.max(...st.pawns[q].map((_, i) => danger(st, q, i))), 0);
      return d > 70 ? acts[0] : null;
    }
    case 'double': {
      const seul = mieux(st), deux = jouerRebond(st, acts[0], rng);
      // La première carte la meilleure, puis la meilleure des suivantes.
      let best = -Infinity;
      for (const m of legalMoves(deux).slice(0, 40)) { const x = applyMove(deux, m); if (x.phase === 'play' && x.turn === s && m.kind !== 'discard') best = Math.max(best, mieux(x)); }
      return best - seul > 14 ? acts[0] : null;
    }
    case 'mains': {
      const note = hand.reduce((a, k) => a + (NOTE[rankOf(k)] ?? 1), 0) / hand.length;
      return hand.length > 1 && note < 2.1 ? acts[Math.floor(rng() * acts.length)] : null;
    }
    case 'pickpocket': {
      const l = acts.filter((a) => a.card === pire);
      return hand.length > 1 && l.length ? l[Math.floor(rng() * l.length)] : null;
    }
    case 'sosie': {
      const a = au((x) => x.card === pire);
      return a && mieux(jouerRebond(st, a, rng)) - mieux(st) > 8 ? a : null;
    }
    case 'evasion': {
      const a = au((x) => x.card === pire);
      return a && vaut(jouerRebond(st, a, rng)) - mieux(st) > 2 ? a : null;
    }
    // Les grands chambards servent à celui qui est derrière.
    case 'quart': case 'arriere': return avance(st, t) < 0 ? au((x) => x.card === pire) : null;
    default: return null;
  }
}

/** Coup uniformément aléatoire parmi les coups légaux (simulation). */
export function randomMove(st: GameState, rng: Rng): Move {
  const moves = legalMoves(st);
  return moves[Math.floor(rng() * moves.length)];
}

/** Carte que le robot donne à son partenaire : une sortie si le partenaire a des pions à la base. */
export function botGift(st: GameState, seat: number): Card {
  const hand = st.hands[seat];
  const p = partner(st.n, seat);
  const needsExit = st.pawns[p].some((pw) => inBase(pw.p));
  if (needsExit) {
    const exit = hand.find((c) => ['A', 'K'].includes(rankOf(c)));
    if (exit) return exit;
  }
  return hand.slice().sort((a, b) => WORTH.indexOf(rankOf(a)) - WORTH.indexOf(rankOf(b)))[0];
}
