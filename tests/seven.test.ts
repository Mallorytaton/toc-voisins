import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VARIANTS, GameState, Move, PawnRef, Variants, applyMove, deal, giveCard, homeEntry, leavesHome, legalMoves, legalMovesFor, newGame,
  randomMove, seededRng, teamOf, trackLen,
} from '../src/engine';
import {
  type SevenMove, canAdd, canReach, canWalk, lapChoices, optionsAmong, optionsWith, pawnKey, pickOption, sevenOptions, sevenPawns,
  splitTable, stepsOf,
} from '../src/app/seven';

const L = trackLen(4); // 64
const E = homeEntry(4); // 63

/** Partie à 4 en phase de jeu : la place 0 a un 7 en main, toutes les billes en réserve. */
function mk(v: Partial<Variants> = {}, n = 4): GameState {
  const st = newGame(n, { ...DEFAULT_VARIANTS, ...v });
  st.phase = 'play';
  st.turn = 0;
  st.hands = Array.from({ length: n }, (_, s) => (s === 0 ? ['7S0'] : ['2C0']));
  return st;
}
const put = (st: GameState, s: number, i: number, p: number, fresh = false) => { st.pawns[s][i] = { p, fresh }; };
const ref = (s: number, i: number): PawnRef => ({ s, i });
const sevensOf = (st: GameState, card = '7S0') =>
  legalMovesFor(st, st.turn, card).filter((m): m is SevenMove => m.kind === 'seven');
const optionsOf = (st: GameState) => sevenOptions(st, sevensOf(st));
/** La signature sans ordre d'un coup du moteur (comme Option.key). */
const keyOf = (m: SevenMove) => m.parts.slice().sort((a, b) => a.pawn.s - b.pawn.s || a.pawn.i - b.pawn.i)
  .map((p) => `${pawnKey(p.pawn)}:${p.steps}${p.lap ? 't' : ''}`).join('|');
const ownCaptures = (st: GameState, caps: PawnRef[]) => caps.filter((c) => teamOf(st.n, c.s) === teamOf(st.n, st.turn)).length;

describe('le 7 vu par le joueur : un partage, pas un ordre de jeu', () => {
  it('deux billes libres : huit façons de partager, une par colonne du tableau', () => {
    const st = mk();
    put(st, 0, 0, 10);
    put(st, 0, 1, 30);
    // Le moteur compte deux ordres pour chaque vrai partage : 2 coups seuls + 6 partages × 2 ordres.
    expect(sevensOf(st)).toHaveLength(14);
    const options = optionsOf(st);
    expect(options).toHaveLength(8);
    // La bille la plus avancée est la première (lettre A).
    expect(sevenPawns(st, options)).toEqual([ref(0, 1), ref(0, 0)]);
    const cols = splitTable(options, ref(0, 1), ref(0, 0));
    expect(cols.map((c) => `${c.a}+${c.b}`)).toEqual(['0+7', '1+6', '2+5', '3+4', '4+3', '5+2', '6+1', '7+0']);
    expect(cols.every((c) => c.options.length === 1)).toBe(true);
    // La colonne « 3 + 4 » : la première bille avance de 3, la seconde de 4, et c'est bien ce qui est joué.
    const o = cols[3].options[0];
    expect(o.shares.map((sh) => [sh.pawn.i, sh.steps, sh.from, sh.to, sh.kind])).toEqual([[0, 4, 10, 14, 'track'], [1, 3, 30, 33, 'track']]);
    const after = applyMove(st, o.move);
    expect(after.pawns[0][0].p).toBe(14);
    expect(after.pawns[0][1].p).toBe(33);
  });

  it('une bille bloquée : les colonnes impossibles sont vides', () => {
    const st = mk();
    put(st, 0, 0, 10);
    put(st, 0, 1, 30);
    // Une bille adverse tout juste sortie sur son départ (case 16) : la bille en 10 ne passe pas, elle avance de 5 au plus.
    put(st, 1, 0, 0, true);
    const cols = splitTable(optionsOf(st), ref(0, 0), ref(0, 1));
    expect(cols.filter((c) => c.options.length).map((c) => `${c.a}+${c.b}`)).toEqual(['0+7', '1+6', '2+5', '3+4', '4+3', '5+2']);
    // Pourquoi « 6 + 1 » est impossible : c'est la bille en 10 qui est barrée, pas l'autre.
    expect([canWalk(st, ref(0, 0), 5), canWalk(st, ref(0, 0), 6), canWalk(st, ref(0, 1), 1), canWalk(st, ref(0, 1), 7)]).toEqual([true, false, true, true]);
  });

  it('une bille qui arrive sur la case que l’autre quitte : un seul ordre possible, trouvé tout seul', () => {
    const st = mk();
    put(st, 0, 0, 10);
    put(st, 0, 1, 12);
    // La bille en 10 avance de 2 jusqu'à la case 12, que l'autre doit d'abord quitter.
    const o = optionsOf(st).find((x) => stepsOf(x, ref(0, 0)) === 2 && stepsOf(x, ref(0, 1)) === 5)!;
    expect(o.move.parts[0].pawn).toEqual(ref(0, 1));
    expect(o.captures).toEqual([]);
    const after = applyMove(st, o.move);
    expect([after.pawns[0][0].p, after.pawns[0][1].p]).toEqual([12, 17]);
  });

  it('deux billes qui arrivent sur la même case : le partage dit que l’une renvoie l’autre', () => {
    const st = mk();
    put(st, 0, 0, 10);
    put(st, 0, 1, 13);
    // 5 pas pour l'une, 2 pour l'autre : toutes deux arrivent case 15. Les deux ordres se jouent ; un seul partage est proposé.
    expect(sevensOf(st).filter((m) => keyOf(m) === '0.0:5|0.1:2')).toHaveLength(2);
    const o = optionsOf(st).find((x) => stepsOf(x, ref(0, 0)) === 5 && stepsOf(x, ref(0, 1)) === 2)!;
    expect(o.captures).toHaveLength(1);
    const lost = o.shares.find((sh) => sh.to === -1)!;
    const kept = o.shares.find((sh) => sh.to !== -1)!;
    expect(kept.to).toBe(15);
    expect(kept.hits).toEqual([lost.pawn]);
    const after = applyMove(st, o.move);
    expect(after.pawns[lost.pawn.s][lost.pawn.i].p).toBe(-1);
  });

  it('variante « le 7 prend les billes dépassées » : la bille de devant part d’abord, personne n’est pris', () => {
    const st = mk({ sevenNoPassCapture: false });
    put(st, 0, 0, 10);
    put(st, 0, 1, 12);
    // La bille en 10 avance de 3 (case 13, en passant par 12) et celle en 12 de 4 : il faut que celle de devant parte d'abord.
    const o = optionsOf(st).find((x) => x.key === '0.0:3|0.1:4')!;
    expect(o.move.parts[0].pawn).toEqual(ref(0, 1));
    expect(o.captures).toEqual([]);
    expect(applyMove(st, o.move).pawns[0].slice(0, 2).map((pw) => pw.p)).toEqual([13, 16]);
  });

  it('variante « le 7 prend les billes dépassées » : sa propre bille dépassée est renvoyée, et le partage le dit', () => {
    const st = mk({ sevenNoPassCapture: false });
    put(st, 0, 0, 10);
    put(st, 0, 1, 12);
    // La bille en 12 avance de 2 (case 14), celle en 10 de 5 (case 15) : elle dépasse forcément l'autre.
    const o = optionsOf(st).find((x) => x.key === '0.0:5|0.1:2')!;
    expect(o.captures).toEqual([ref(0, 1)]);
    expect(o.shares.map((sh) => sh.to)).toEqual([15, -1]);
    expect(o.shares[0].hits).toEqual([ref(0, 1)]);
    expect(applyMove(st, o.move).pawns[0].slice(0, 2).map((pw) => pw.p)).toEqual([15, -1]);
  });

  it('devant sa maison : la même colonne propose de rentrer ou de refaire un tour, et rentre d’abord', () => {
    const st = mk();
    put(st, 0, 0, E - 1); // 2 pas pour entrer au 1er trou
    put(st, 0, 1, 20);
    const col = splitTable(optionsOf(st), ref(0, 0), ref(0, 1)).find((c) => c.a === 2)!;
    expect(col.options).toHaveLength(2);
    expect(lapChoices(col.options)).toEqual([ref(0, 0)]);
    const home = pickOption(col.options, new Set())!;
    expect(home.shares[0]).toMatchObject({ kind: 'home', lap: false, to: L + 1 });
    const lap = pickOption(col.options, new Set(['0.0']), ref(0, 0))!;
    expect(lap.shares[0]).toMatchObject({ kind: 'lap', lap: true, to: 0 });
    expect(applyMove(st, lap.move).pawns[0][0].p).toBe(0);
  });

  it('une seule bille qui dépasserait le fond de sa maison : la seule façon de jouer est un tour', () => {
    const st = mk();
    put(st, 0, 0, E);
    const options = optionsOf(st);
    expect(options.map((o) => o.key)).toEqual(['0.0:7t']);
    expect(options[0].shares[0]).toMatchObject({ kind: 'lap', from: E, to: 6 });
    // Et le moteur permet alors de défausser (refaire un tour n'est jamais obligatoire).
    expect(legalMovesFor(st, 0, '7S0').some((m) => m.kind === 'discard')).toBe(true);
  });

  it('la dernière bille rentre, le reste va à une bille du partenaire : sa bille est la première lettre', () => {
    const st = mk();
    put(st, 0, 0, L + 2);
    put(st, 0, 1, L + 3);
    put(st, 0, 2, L + 4);
    put(st, 0, 3, E - 1);
    put(st, 2, 0, 20);
    put(st, 2, 1, 40);
    const options = optionsOf(st);
    const pawns = sevenPawns(st, options);
    expect(pawns[0]).toEqual(ref(0, 3));
    expect(pawns.slice(1)).toEqual([ref(2, 1), ref(2, 0)]);
    // Une bille du partenaire ne joue jamais seule : sa propre bille doit d'abord rentrer.
    expect(optionsAmong(options, [ref(2, 0)])).toEqual([]);
    expect(canAdd(options, [], ref(2, 0), 2)).toBe('ok');
    expect(canAdd(options, [ref(2, 0)], ref(2, 1), 2)).toBe('none');
    expect(canAdd(options, [ref(2, 0), ref(0, 3)], ref(2, 1), 2)).toBe('max');
    const col = splitTable(options, ref(0, 3), ref(2, 0)).find((c) => c.a === 2)!;
    const o = pickOption(col.options, new Set())!;
    expect(o.move.parts[0].pawn).toEqual(ref(0, 3));
    const after = applyMove(st, o.move);
    expect([after.pawns[0][3].p, after.pawns[2][0].p]).toEqual([L + 1, 25]);
  });

  it('variante « le 7 sur plus de deux billes » : trois billes, des pas donnés un à un', () => {
    const st = mk({ sevenAnyPawns: true });
    put(st, 0, 0, 10);
    put(st, 0, 1, 20);
    put(st, 0, 2, 30);
    const options = optionsOf(st);
    const sel = [ref(0, 0), ref(0, 1), ref(0, 2)];
    const steps = new Map([['0.0', 2], ['0.1', 2], ['0.2', 3]]);
    const exact = optionsWith(options, sel, steps);
    expect(exact).toHaveLength(1);
    const after = applyMove(st, exact[0].move);
    expect(after.pawns[0].slice(0, 3).map((pw) => pw.p)).toEqual([12, 22, 33]);
    expect(canReach(options, sel, new Map([['0.0', 2], ['0.1', 2]]))).toBe(true);
    expect(canReach(options, sel, new Map([['0.0', 5], ['0.1', 3]]))).toBe(false);
  });
});

/** Les propriétés qui font qu'on ne peut pas se tromper : tout ce que l'écran propose est jouable et dit vrai, et rien ne manque. */
function checkState(st0: GameState, stats: { states: number; options: number; multi: number }) {
  // Un 7 de plus dans la main de celui qui joue : la question est « que propose l'écran s'il touche un 7 ici ? ».
  const st: GameState = { ...st0, hands: st0.hands.map((h, s) => (s === st0.turn ? [...h, '7S9'] : h)) };
  const sevens = sevensOf(st, '7S9');
  const options = sevenOptions(st, sevens);
  if (!sevens.length) return expect(options).toEqual([]);
  stats.states++;
  stats.options += options.length;
  const max = st.variants.sevenAnyPawns ? Infinity : 2;

  // Chaque partage n'apparaît qu'une fois.
  expect(new Set(options.map((o) => o.key)).size).toBe(options.length);
  const byKey = new Map(options.map((o) => [o.key, o]));

  for (const o of options) {
    // Ce qui est annoncé est ce qui est joué : arrivées et billes renvoyées.
    const after = applyMove(st, o.move);
    for (const sh of o.shares) expect(after.pawns[sh.pawn.s][sh.pawn.i].p, `arrivée de ${o.key}`).toBe(sh.to);
    expect(after.lastCaptures.map(pawnKey).sort()).toEqual(o.captures.map(pawnKey).sort());
    expect(o.shares.flatMap((sh) => sh.hits).map(pawnKey).sort()).toEqual(o.captures.map(pawnKey).sort());
    expect(o.shares.reduce((a, sh) => a + sh.steps, 0)).toBe(7);
    expect(o.shares.length).toBeLessThanOrEqual(max);

    // Le joueur peut y arriver : en choisissant ses billes dans n'importe quel ordre…
    const pawns = o.shares.map((sh) => sh.pawn);
    for (const order of [pawns, pawns.slice().reverse()]) {
      const sel: PawnRef[] = [];
      for (const r of order) {
        expect(canAdd(options, sel, r, max)).toBe('ok');
        sel.push(r);
      }
    }
    // …puis une seule bille (elle fait les 7 pas), deux billes (une colonne du tableau), ou des pas donnés un à un.
    const same = optionsWith(options, pawns, new Map(o.shares.map((sh) => [pawnKey(sh.pawn), sh.steps])));
    expect(same).toContain(o);
    if (pawns.length === 2) {
      for (const [a, b] of [[pawns[0], pawns[1]], [pawns[1], pawns[0]]]) {
        const col = splitTable(options, a, b).find((c) => c.a === stepsOf(o, a))!;
        expect(col.b).toBe(stepsOf(o, b));
        expect(col.options).toContain(o);
      }
    }
    if (pawns.length > 2) {
      stats.multi++;
      const given = new Map<string, number>();
      for (const sh of o.shares)
        for (let k = 1; k <= sh.steps; k++) {
          given.set(pawnKey(sh.pawn), k);
          expect(canReach(options, pawns, given)).toBe(true);
        }
    }
    // Rentrer ou refaire un tour : chaque variante se choisit, en disant quelles billes refont un tour.
    const laps = new Set(o.shares.filter((sh) => sh.lap).map((sh) => pawnKey(sh.pawn)));
    expect(pickOption(same, laps)).toBe(o);
    if (same.length > 1) expect(lapChoices(same).length).toBeGreaterThan(0);
    // Sans rien demander, on rentre d'abord : jamais un tour de plus que nécessaire.
    const dflt = pickOption(same, new Set())!;
    expect(same.every((x) => x.shares.filter((sh) => sh.lap).length >= dflt.shares.filter((sh) => sh.lap).length)).toBe(true);
  }

  // Rien ne manque : chaque coup du moteur a son partage, et l'ordre gardé n'est jamais pire pour le joueur.
  for (const m of sevens) {
    const o = byKey.get(keyOf(m));
    expect(o, `partage absent : ${keyOf(m)}`).toBeTruthy();
    const after = applyMove(st, m);
    expect(ownCaptures(st, o!.captures)).toBeLessThanOrEqual(ownCaptures(st, after.lastCaptures));
    // Les billes adverses prises sont les mêmes quel que soit l'ordre.
    expect(o!.captures.length - ownCaptures(st, o!.captures)).toBe(after.lastCaptures.length - ownCaptures(st, after.lastCaptures));
  }

  // Les lettres : chaque bille jouable en a une, et une seule.
  const pawns = sevenPawns(st, options);
  expect(new Set(pawns.map(pawnKey)).size).toBe(pawns.length);
  expect(new Set(options.flatMap((o) => o.shares.map((sh) => pawnKey(sh.pawn))))).toEqual(new Set(pawns.map(pawnKey)));
}

describe('le 7 : tout ce que l’écran propose est jouable et dit vrai, et rien ne manque', () => {
  const variantSets: Variants[] = [
    DEFAULT_VARIANTS,
    { ...DEFAULT_VARIANTS, sevenAnyPawns: true },
    { ...DEFAULT_VARIANTS, sevenNoPassCapture: false },
    { ...DEFAULT_VARIANTS, sevenNoPassCapture: false, sevenAnyPawns: true, startBlocks: false },
  ];
  for (const n of [4, 6]) {
    it(`parties simulées à ${n} joueurs : chaque situation de jeu est vérifiée`, () => {
      const rng = seededRng(7700 + n);
      const stats = { states: 0, options: 0, multi: 0 };
      for (let g = 0; g < 8; g++) {
        let st = newGame(n, variantSets[g % variantSets.length], Math.floor(rng() * n));
        for (let moves = 0; st.phase !== 'over' && moves < 4000; ) {
          if (st.phase === 'deal') st = deal(st, rng);
          else if (st.phase === 'exchange') {
            for (let s = 0; s < n; s++) st = giveCard(st, s, st.hands[s][Math.floor(rng() * st.hands[s].length)]);
          } else {
            // Une situation sur trois est vérifiée (la partie avance, les billes approchent de leur maison).
            if (moves % 3 === 0) checkState(st, stats);
            const legal: Move[] = legalMoves(st);
            const m = randomMove(st, rng);
            const calm = legal.filter((x) => !leavesHome(st, x));
            st = applyMove(st, leavesHome(st, m) && calm.length && rng() > 0.1 ? calm[Math.floor(rng() * calm.length)] : m);
            moves++;
          }
        }
      }
      expect(stats.states).toBeGreaterThan(500);
      expect(stats.options).toBeGreaterThan(stats.states);
      // La variante « plus de deux billes » a bien été rencontrée.
      expect(stats.multi).toBeGreaterThan(0);
    }, 600_000);
  }
});

