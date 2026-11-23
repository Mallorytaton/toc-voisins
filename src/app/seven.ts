// Le 7 vu par le joueur : qui avance de combien, et ce que ça donne. Module pur, sans écran (tests/seven.test.ts).
//
// Le moteur liste des coups ordonnés (telle bille d'abord, puis telle autre). Le joueur, lui, ne pense pas à l'ordre :
// il donne des pas à des billes. Ce module regroupe donc les coups du moteur par « partage » (les mêmes pas aux mêmes
// billes), garde pour chacun l'ordre de jeu qui lui est le plus favorable, et décrit son résultat en le jouant pour de
// vrai avec le moteur : ce que l'écran annonce est toujours ce qui sera joué.
import { type GameState, type Move, type PawnRef, applySevenPrefix, clonePawns, inHome, sameRef, teamOf, walkForward } from '../engine';

export type SevenMove = Extract<Move, { kind: 'seven' }>;

/** Les lettres des billes pendant un 7 (une lettre ne se confond pas avec un nombre de pas). */
export const LETTERS = 'ABCDEFGH';

export const pawnKey = (r: PawnRef) => `${r.s}.${r.i}`;

/** Ce que fait une bille dans un partage du 7. */
export interface Share {
  pawn: PawnRef;
  steps: number;
  /** Elle dépasse l'entrée de sa maison et refait un tour */
  lap: boolean;
  /** Sa progression avant le coup */
  from: number;
  /** Sa progression à la fin du coup ; -1 si l'autre bille du partage l'a renvoyée en réserve */
  to: number;
  /** home : elle finit dans sa maison ; lap : elle refait un tour ; track : elle avance sur le parcours */
  kind: 'home' | 'lap' | 'track';
  /** Les billes qu'elle renvoie en réserve */
  hits: PawnRef[];
}

/** Une façon de jouer le 7 : des pas donnés à une ou plusieurs billes. L'ordre de jeu est déjà choisi. */
export interface Option {
  /** Signature du partage, sans ordre : « 0.1:3|0.2:4t » (t : refait un tour) */
  key: string;
  /** Le coup du moteur qui joue ce partage */
  move: SevenMove;
  /** Une part par bille qui bouge, rangées par bille (et non dans l'ordre du coup) */
  shares: Share[];
  /** Toutes les billes renvoyées en réserve par le coup */
  captures: PawnRef[];
}

const byPawn = (a: Share, b: Share) => a.pawn.s - b.pawn.s || a.pawn.i - b.pawn.i;

/** Joue le coup part par part, comme le moteur, et note ce que fait chaque bille. null si le coup ne se joue pas. */
function describe(st: GameState, move: SevenMove): Option | null {
  const ctx = { n: st.n, v: st.variants, pawns: clonePawns(st.pawns) };
  const shares: Share[] = [];
  const captures: PawnRef[] = [];
  for (const part of move.parts) {
    const from = ctx.pawns[part.pawn.s]?.[part.pawn.i]?.p;
    if (from === undefined) return null;
    const hits = applySevenPrefix(ctx, st.turn, [part]);
    if (!hits) return null;
    captures.push(...hits);
    shares.push({ pawn: part.pawn, steps: part.steps, lap: !!part.lap, from, to: from, kind: 'track', hits });
  }
  // L'arrivée se lit à la fin du coup : une bille du partage peut avoir été renvoyée par la suivante.
  for (const sh of shares) {
    sh.to = ctx.pawns[sh.pawn.s][sh.pawn.i].p;
    sh.kind = inHome(st.n, sh.to) ? 'home' : sh.lap ? 'lap' : 'track';
  }
  shares.sort(byPawn);
  return { key: shares.map((sh) => `${pawnKey(sh.pawn)}:${sh.steps}${sh.lap ? 't' : ''}`).join('|'), move, shares, captures };
}

/**
 * Ce que vaut un ordre de jeu pour celui qui joue : seules les billes de son camp renvoyées par mégarde changent
 * d'un ordre à l'autre (les billes adverses prises sont les mêmes dans tous les ordres possibles).
 */
const orderScore = (st: GameState, o: Option) => {
  const team = teamOf(st.n, st.turn);
  const own = o.captures.filter((c) => teamOf(st.n, c.s) === team).length;
  return o.captures.length - own - 10 * own;
};

/**
 * Les façons de jouer un 7, une par partage : les coups du moteur qui donnent les mêmes pas aux mêmes billes sont
 * regroupés, et on garde l'ordre de jeu qui renvoie le moins de billes de son propre camp.
 */
export function sevenOptions(st: GameState, sevens: SevenMove[]): Option[] {
  const best = new Map<string, { o: Option; score: number }>();
  for (const move of sevens) {
    const o = describe(st, move);
    if (!o) continue;
    const score = orderScore(st, o);
    const cur = best.get(o.key);
    if (!cur || score > cur.score) best.set(o.key, { o, score });
  }
  return [...best.values()].map((x) => x.o);
}

/**
 * Les billes qui peuvent jouer dans ce 7, dans l'ordre de leurs lettres : celles du joueur d'abord, la plus avancée
 * en premier (A est la bille la plus proche de sa maison).
 */
export function sevenPawns(st: GameState, options: Option[]): PawnRef[] {
  const out: Share[] = [];
  for (const o of options) for (const sh of o.shares) if (!out.some((x) => sameRef(x.pawn, sh.pawn))) out.push(sh);
  const mine = (sh: Share) => (sh.pawn.s === st.turn ? 0 : 1);
  return out.sort((a, b) => mine(a) - mine(b) || a.pawn.s - b.pawn.s || b.from - a.from || a.pawn.i - b.pawn.i).map((sh) => sh.pawn);
}

/** Les pas d'une bille dans un partage (0 si elle n'y bouge pas). */
export const stepsOf = (o: Option, r: PawnRef) => o.shares.find((sh) => sameRef(sh.pawn, r))?.steps ?? 0;

/** Les partages joués par ces billes-là seulement (chacune peut aussi ne pas bouger). */
export const optionsAmong = (options: Option[], sel: PawnRef[]) =>
  options.filter((o) => o.shares.every((sh) => sel.some((r) => sameRef(r, sh.pawn))));

/** Une colonne du tableau de partage : `a` pas pour la première bille, `b` pour la seconde (a + b = 7). */
export interface Column {
  a: number;
  b: number;
  /** Les partages qui donnent ces pas (plusieurs si une bille peut rentrer ou refaire un tour) ; vide : impossible ici */
  options: Option[];
}

/**
 * Le tableau de partage entre deux billes : huit colonnes, lues de gauche à droite comme une règle graduée. La première
 * bille y fait de 0 à 7 pas, la seconde le reste : de « les 7 pas pour la seconde » à « les 7 pas pour la première ».
 */
export function splitTable(options: Option[], a: PawnRef, b: PawnRef): Column[] {
  const among = optionsAmong(options, [a, b]);
  return Array.from({ length: 8 }, (_, k) => ({ a: k, b: 7 - k, options: among.filter((o) => stepsOf(o, a) === k && stepsOf(o, b) === 7 - k) }));
}

/** Les partages qui donnent exactement ces pas à ces billes (une bille absente de `steps` ne bouge pas). */
export const optionsWith = (options: Option[], sel: PawnRef[], steps: ReadonlyMap<string, number>) =>
  optionsAmong(options, sel).filter((o) => sel.every((r) => stepsOf(o, r) === (steps.get(pawnKey(r)) ?? 0)));

/** Peut-on encore arriver à 7 en donnant au moins ces pas-là à ces billes ? (variante : trois billes ou plus) */
export const canReach = (options: Option[], sel: PawnRef[], steps: ReadonlyMap<string, number>) =>
  optionsAmong(options, sel).some((o) => sel.every((r) => stepsOf(o, r) >= (steps.get(pawnKey(r)) ?? 0)));

/**
 * Parmi des partages qui donnent les mêmes pas aux mêmes billes, celui qui suit la demande du joueur : `laps` sont les
 * billes à qui il fait refaire un tour (toutes les autres rentrent si elles le peuvent). `must` : la bille dont il vient
 * de changer la façon de jouer, à respecter d'abord.
 */
export function pickOption(options: Option[], laps: ReadonlySet<string>, must?: PawnRef): Option | null {
  const wants = (sh: Share) => laps.has(pawnKey(sh.pawn));
  const firm = must ? options.filter((o) => o.shares.every((sh) => !sameRef(sh.pawn, must) || sh.lap === wants(sh))) : [];
  let best: Option | null = null, bestScore = Infinity;
  for (const o of firm.length ? firm : options) {
    // D'abord l'écart avec la demande, puis le moins de tours possible.
    const score = o.shares.filter((sh) => sh.lap !== wants(sh)).length * 10 + o.shares.filter((sh) => sh.lap).length;
    if (score < bestScore) { best = o; bestScore = score; }
  }
  return best;
}

/** Dans un groupe de partages aux mêmes pas, les billes qui ont le choix entre rentrer et refaire un tour. */
export function lapChoices(options: Option[]): PawnRef[] {
  const out: PawnRef[] = [];
  for (const o of options)
    for (const sh of o.shares) {
      if (out.some((r) => sameRef(r, sh.pawn))) continue;
      if (options.some((x) => x.shares.some((y) => sameRef(y.pawn, sh.pawn) && y.lap !== sh.lap))) out.push(sh.pawn);
    }
  return out;
}

/**
 * Cette bille peut-elle, à elle seule et là où elle est, avancer de n pas (en rentrant ou en refaisant un tour) ?
 * Sert à dire pourquoi une colonne du tableau est impossible : quelle bille ne peut pas faire ses pas.
 */
export function canWalk(st: GameState, r: PawnRef, n: number): boolean {
  if (n <= 0) return n === 0;
  const ctx = { n: st.n, v: st.variants, pawns: st.pawns };
  return !!walkForward(ctx, r, n) || !!walkForward(ctx, r, n, true);
}

/**
 * Peut-on ajouter cette bille au partage en cours ? « max » : le partage est déjà complet (deux billes, sauf variante) ;
 * « none » : aucune façon de jouer ne fait avancer ces billes-là ensemble.
 */
export function canAdd(options: Option[], sel: PawnRef[], r: PawnRef, max: number): 'ok' | 'max' | 'none' {
  if (sel.length >= max) return 'max';
  return options.some((o) => [...sel, r].every((q) => stepsOf(o, q) > 0)) ? 'ok' : 'none';
}
