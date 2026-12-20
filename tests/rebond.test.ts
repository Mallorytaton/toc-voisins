import { describe, expect, it } from 'vitest';
import {
  type CarteRebond, DEFAULT_VARIANTS, type GameState, type Move, PAQUET, type RebondAction, applyMove, botMove, botRebond, cloneState, deal, demander,
  dernierEvt, enArriere, enQuart, gene, giveCard, hasPlayableCard, inHome, jouerRebond, legalMoves, masquer, newGame, onTrack, placeJouee, rankOf,
  rebondActions, refusRebond, repondre, seededRng, squareOf, trackLen,
} from '../src/engine';
import { sevenOptions } from '../src/app/seven';

const L = trackLen(4);
/** Une situation : c'est à la place 0 (sauf `turn`), billes « place.bille » → progression, mains, carte tenue par place. */
function situation(o: { hands: string[][]; pawns?: Record<string, number>; tient?: Record<number, CarteRebond>; n?: 4 | 6; turn?: number; v?: Partial<GameState['variants']> }): GameState {
  const n = o.n ?? 4, st = newGame(n, { ...DEFAULT_VARIANTS, rebondissements: true, ...o.v }, n - 1);
  st.phase = 'play';
  st.turn = o.turn ?? 0;
  st.hands = Array.from({ length: n }, (_, s) => o.hands[s]?.slice() ?? []);
  for (const [k, p] of Object.entries(o.pawns ?? {})) { const [s, i] = k.split('.').map(Number); st.pawns[s][i] = { p, fresh: false }; }
  const rb = st.rebond || null;
  for (const [s, c] of Object.entries(o.tient ?? {})) rb!.tenus[Number(s)] = c;
  rb!.pile = PAQUET.filter((c) => c === 'treve' || c === 'cape');
  return st;
}
const rb = (st: GameState) => { if (!st.rebond) throw new Error('variante éteinte'); return st.rebond; };
const step = (st: GameState, card: string, s = st.turn, i = 0) => legalMoves(st).find((m): m is Extract<Move, { kind: 'step' }> => m.kind === 'step' && m.card === card && m.pawn.s === s && m.pawn.i === i);
const joue = (st: GameState, a: Partial<RebondAction> = {}) => {
  const x = rebondActions(st).find((b) => Object.entries(a).every(([k, v]) => JSON.stringify(b[k as keyof RebondAction]) === JSON.stringify(v)));
  if (!x) throw new Error('carte injouable : ' + refusRebond(st));
  return jouerRebond(st, x, seededRng(5));
};
/** Le premier coup venu, pour faire passer le tour. */
const passe = (st: GameState) => applyMove(st, legalMoves(st)[0]);
/** Progression de la place `s` qui tombe sur la case où se trouve la place `t` à la progression `p`. */
const sur = (n: number, s: number, t: number, p: number) => { const T = trackLen(n); return (squareOf(n, t, p) - 16 * s + T) % T; };

describe('la variante éteinte', () => {
  it('ne laisse aucune trace', () => {
    const st = newGame(4);
    expect(st.rebond).toBe('');
    expect(rebondActions(st)).toEqual([]);
    expect(refusRebond(st)).toBe('rien');
  });
  it('une partie commencée avant la variante garde son état', () => {
    const vieille = newGame(4) as Partial<GameState>;
    delete vieille.rebond;
    expect(cloneState(vieille as GameState).rebond).toBe('');
  });
});

describe('piocher un Rebondissement', () => {
  const boum = (tient: Record<number, CarteRebond> = {}) => situation({ hands: [['6S0', '2S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': 14, '1.0': 4 }, tient });
  it('la victime en pioche une, jamais celui qui frappe', () => {
    const st = applyMove(boum(), step(boum(), '6S0')!);
    expect(st.lastCaptures).toEqual([{ s: 1, i: 0 }]);
    expect(rb(st).tenus.map(Boolean)).toEqual([false, true, false, false]);
  });
  it('une seule en main à la fois', () => {
    const st = applyMove(boum({ 1: 'cape' }), step(boum({ 1: 'cape' }), '6S0')!);
    expect(rb(st).tenus[1]).toBe('cape');
    expect(rb(st).pile).toHaveLength(3);
  });
  it('rien quand on renvoie son propre camp', () => {
    const st0 = situation({ hands: [['6S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': 30, '2.0': 4 } });
    const st = applyMove(st0, step(st0, '6S0')!);
    expect(st.lastCaptures).toEqual([{ s: 2, i: 0 }]);
    expect(rb(st).tenus.every((c) => !c)).toBe(true);
  });
  it('celui qui passe sa donne sans bille sur le parcours en pioche une', () => {
    const st = applyMove(situation({ hands: [['6S0', '8S0'], ['2H0'], ['2D0'], ['2C0']] }), { kind: 'discard', card: '' });
    expect(rb(st).tenus[0]).toBeTruthy();
  });
  it('avec « défausser une seule carte », une fois par donne seulement', () => {
    let st = situation({ hands: [['6S0', '8S0', '9S0'], ['2H0', '3H0'], ['2D0', '3D0'], ['2C0', '3C0']], v: { discardOne: true } });
    st = applyMove(st, { kind: 'discard', card: '6S0' });
    expect(rb(st).tenus[0]).toBeTruthy();
    rb(st).tenus[0] = '';
    for (const c of ['2H0', '2D0', '2C0', '8S0']) st = applyMove(st, { kind: 'discard', card: c });
    expect(rb(st).tenus[0]).toBe('');
  });
  it('le paquet compte 14 cartes et se remélange sans celles qu’on tient', () => {
    expect(PAQUET).toHaveLength(14);
    const st = boum({ 0: 'quart' });
    rb(st).pile = [];
    const apres = applyMove(st, step(st, '6S0')!);
    expect(rb(apres).pile).toHaveLength(12);
    expect([...rb(apres).pile, rb(apres).tenus[1]]).not.toContain('quart');
  });
});

describe('quand une carte se joue', () => {
  const base = (c: CarteRebond) => situation({ hands: [['6S0', '2S0'], ['2H0', '3H0'], ['2D0', '3D0'], ['2C0', '3C0']], pawns: { '0.0': 14 }, tient: { 0: c } });
  it('une seule par équipe et par donne', () => {
    const st = joue(base('cape'));
    rb(st).tenus[0] = 'treve';
    expect(refusRebond(st)).toBe('equipe');
    // L'autre équipe garde la sienne ; à la donne suivante, tout le monde recommence.
    rb(st).tenus[1] = 'treve';
    st.turn = 1;
    expect(refusRebond(st)).toBe('');
    const neuve = deal({ ...st, phase: 'deal' }, seededRng(1));
    expect(rb(neuve).joue).toEqual([false, false]);
  });
  it('dernière page : à 6 billes rentrées, les rouges et les bleues ne se jouent plus', () => {
    for (const [c, ok] of [['quart', false], ['treve', false], ['evasion', false], ['cape', true]] as const) {
      const st = base(c);
      [1, 2, 3, 4].forEach((k) => { st.pawns[1][k - 1] = { p: L + k, fresh: false }; });
      [3, 4].forEach((k) => { st.pawns[3][k - 1] = { p: L + k, fresh: false }; });
      expect(refusRebond(st)).toBe(ok ? '' : 'page');
    }
  });
  it('pas hors de son tour, et le Boomerang jamais à la main', () => {
    const st = base('cape');
    st.turn = 1;
    expect(refusRebond(st, 0)).toBe('tour');
    expect(refusRebond(base('boomerang'))).toBe('seule');
  });
  it('une carte refusée lève une erreur', () => {
    expect(() => jouerRebond(base('cape'), { c: 'cape', ref: { s: 1, i: 0 } })).toThrow();
    expect(() => jouerRebond(base('cape'), { c: 'treve' })).toThrow();
  });
});

describe('les effets d’un tour de table', () => {
  const quatre = [['6S0', '2S0', '3S0'], ['6H0', '2H0', '3H0'], ['6D0', '2D0', '3D0'], ['6C0', '2C0', '3C0']];
  it('Cape : ni BOUM ni Valet, jusqu’au prochain tour', () => {
    const cible = 30, st0 = situation({ hands: [quatre[0], ['6H0', 'JH0'], quatre[2], quatre[3]], pawns: { '0.0': cible, '0.1': 2, '1.0': sur(4, 1, 0, cible) - 6 }, tient: { 0: 'cape' } });
    let st = joue(st0, { ref: { s: 0, i: 0 } });
    expect(st.turn).toBe(0);
    st = applyMove(st, step(st, '6S0', 0, 1)!);
    expect(step(st, '6H0')).toBeUndefined();
    expect(legalMoves(st).some((m) => m.kind === 'swap' && m.target.s === 0 && m.target.i === 0)).toBe(false);
    expect(legalMoves(st).some((m) => m.kind === 'swap' && m.target.s === 0 && m.target.i === 1)).toBe(true);
    expect(() => applyMove(st, { kind: 'step', card: '6H0', as: '6', pawn: { s: 1, i: 0 }, steps: 6 })).toThrow();
    for (let k = 0; k < 3; k++) st = passe(st);
    expect(st.turn).toBe(0);
    expect(rb(st).effets).toEqual([]);
  });
  it('Barrage : un adversaire ne franchit pas le rocher, son camp si', () => {
    const st0 = situation({ hands: quatre, pawns: { '0.0': 30, '0.1': 2, '1.0': sur(4, 1, 0, 30) - 4, '2.0': sur(4, 2, 0, 30) - 5 }, tient: { 0: 'barrage' } });
    const pose = joue(st0, { ref: { s: 0, i: 0 } });
    expect(rb(pose).effets[0].sq).toBe(29);
    const un = applyMove(pose, step(pose, '2S0', 0, 1)!);
    expect(step(un, '6H0')).toBeUndefined();
    expect(step(un, '3H0')).toBeUndefined();
    expect(step(un, '2H0')).toBeTruthy();
    const deux = applyMove(un, step(un, '2H0')!);
    expect(step(deux, '6D0')).toBeTruthy();
  });
  it('Barrage : jamais sur une bille, et il s’efface si son camp s’y pose', () => {
    const st0 = situation({ hands: quatre, pawns: { '0.0': 30, '0.1': 29, '2.0': sur(4, 2, 0, 28) - 6 }, tient: { 0: 'barrage' } });
    expect(rebondActions(st0).map((a) => a.ref!.i)).toEqual([1]);
    let st = joue(st0);
    expect(rb(st).effets).toHaveLength(1);
    st.turn = 2;
    st = applyMove(st, step(st, '6D0')!);
    expect(rb(st).effets).toEqual([]);
  });
  it('Trêve : personne ne s’arrête sur une bille, et la gêne ne coûte qu’une carte', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['6H0', '8H0'], ['2D0'], ['2C0']], pawns: { '0.0': 20, '1.0': sur(4, 1, 0, 26) - 6, '1.1': sur(4, 1, 0, 26) }, tient: { 0: 'treve' } });
    const st = joue(st0);
    expect(step(st, '6S0')).toBeUndefined();
    expect(step(st, '2S0')).toBeTruthy();
    // Seul coup possible interdit par la trêve : on jette une carte, pas toute sa main.
    const serre = joue(situation({ hands: [['6S0', '6D0'], ['6H0'], ['2D0'], ['2C0']], pawns: { '0.0': 20, '1.1': sur(4, 1, 0, 26) }, tient: { 0: 'treve' } }));
    expect(hasPlayableCard(serre)).toBe(false);
    expect(gene(serre)).toBe(true);
    expect(() => applyMove(serre, { kind: 'discard', card: '' })).toThrow();
    const apres = applyMove(serre, { kind: 'discard', card: '6S0' });
    expect(apres.hands[0]).toEqual(['6D0']);
    expect(apres.passed[0]).toBe(false);
    expect(apres.stuckNow[0]).toBe(false);
  });
  it('Trêve : le 7 saute par-dessus une bille sans s’y arrêter', () => {
    const st = joue(situation({ hands: [['7S0', '2S0'], ['6H0'], ['2D0'], ['2C0']], pawns: { '0.0': 20, '0.1': 40, '1.1': sur(4, 1, 0, 23) }, tient: { 0: 'treve' } }));
    const parts = sevenOptions(st, legalMoves(st).filter((m): m is Extract<Move, { kind: 'seven' }> => m.kind === 'seven')).map((o) => o.shares.find((sh) => sh.pawn.i === 0)?.steps ?? 0).sort();
    expect(parts).toEqual([0, 1, 2, 4, 5, 6, 7]);
  });
  it('Marche arrière : les cartes de 2 à 10 des adversaires reculent, pas celles du partenaire ni les figures', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['6H0', '7H0', 'QH0', '4H0'], ['6D0'], ['6C0']], pawns: { '0.0': 5, '1.0': 30, '1.1': L + 2, '2.0': 10, '3.0': 10 }, tient: { 0: 'arriere' } });
    let st = joue(st0, { card: '2S0' });
    expect(st.turn).toBe(1);
    expect(st.hands[0]).toEqual(['6S0']);
    expect(enArriere(st)).toBe(true);
    expect(step(st, '6H0')!.steps).toBe(-6);
    expect(step(st, '7H0')!.steps).toBe(-7);
    expect(legalMoves(st).some((m) => m.kind === 'seven')).toBe(false);
    expect(step(st, '4H0')!.steps).toBe(-4);
    expect(step(st, 'QH0')!.steps).toBe(12);
    // Les billes rentrées ne ressortent pas.
    expect(legalMoves(st).some((m) => m.kind === 'step' && m.steps < 0 && m.pawn.i === 1)).toBe(false);
    st = applyMove(st, step(st, '6H0')!);
    expect(st.pawns[1][0].p).toBe(24);
    expect(step(st, '6D0')!.steps).toBe(6);
    st = applyMove(st, step(st, '6D0')!);
    st = applyMove(st, step(st, '6C0')!);
    expect(st.pawns[3][0].p).toBe(4);
    expect(st.turn).toBe(0);
    expect(rb(st).effets).toEqual([]);
  });
  it('Quart de tour : chacun joue les billes de son voisin de gauche, le lanceur compris, puis tout revient', () => {
    const st0 = situation({ hands: quatre, pawns: { '0.0': 5, '1.0': 10, '1.1': L + 1, '2.0': 20, '3.0': 30 }, tient: { 0: 'quart' } });
    let st = joue(st0, { card: '3S0' });
    expect(rb(st).effets[0].reste).toEqual([1, 2, 3, 0]);
    for (const s of [1, 2, 3, 0]) {
      expect(st.turn).toBe(s);
      expect(enQuart(st)).toBe(true);
      expect(placeJouee(st)).toBe((s + 1) % 4);
      const m = legalMoves(st);
      expect(m.every((x) => x.kind === 'step' && x.pawn.s === (s + 1) % 4)).toBe(true);
      // Les billes rentrées ne bougent pas.
      expect(m.some((x) => x.kind === 'step' && inHome(4, st.pawns[x.pawn.s][x.pawn.i].p))).toBe(false);
      st = passe(st);
    }
    expect(st.turn).toBe(1);
    expect(rb(st).effets).toEqual([]);
    expect(placeJouee(st)).toBe(1);
  });
  it('Quart de tour : sans coup possible, une seule carte ; et on ne fait pas gagner le voisin', () => {
    const st = joue(situation({ hands: [['6S0', '2S0'], ['6H0', '2H0'], ['6D0'], ['6C0']], tient: { 0: 'quart' } }), { card: '2S0' });
    expect(legalMoves(st)).toEqual([{ kind: 'discard', card: '6H0' }, { kind: 'discard', card: '2H0' }]);
    expect(applyMove(st, { kind: 'discard', card: '6H0' }).rebond && rb(applyMove(st, { kind: 'discard', card: '6H0' })).tenus[1]).toBe('');
    const bout = situation({ hands: [['6S0', '2S0'], ['2H0'], ['6D0'], ['6C0']], pawns: {}, tient: { 0: 'treve' } });
    // Il manque une seule bille au camp 1 et 3, à deux pas du fond : 0 joue pour 1.
    [1, 2, 3, 4].forEach((k) => { bout.pawns[3][k - 1] = { p: L + k, fresh: false }; });
    [2, 3, 4].forEach((k) => { bout.pawns[1][k - 1] = { p: L + k, fresh: false }; });
    bout.pawns[1][0] = { p: L - 2, fresh: false };
    rb(bout).effets = [{ c: 'quart', par: 3, reste: [0] }];
    expect(step(bout, '2S0', 1, 0)).toBeUndefined();
    expect(hasPlayableCard(bout)).toBe(false);
  });
  it('un joueur qui n’a plus de cartes ne prolonge pas l’effet jusqu’à la donne suivante', () => {
    let st = joue(situation({ hands: [['6S0', '2S0'], ['2H0', '3H0'], [], ['2C0', '3C0']], pawns: { '0.0': 14, '1.0': 20, '3.0': 20 }, tient: { 0: 'cape' } }));
    for (let k = 0; k < 2; k++) st = passe(st);
    expect(st.turn).toBe(3);
    expect(rb(st).effets[0].reste).toEqual([3]);
    st = passe(st);
    expect(rb(st).effets).toEqual([]);
  });
  it('à cheval sur deux donnes, chacun a son tour sous l’effet, pas deux', () => {
    let st = joue(situation({ hands: [[], [], ['2D0'], ['2C0']], pawns: { '2.0': 14, '3.0': 20, '0.0': 30, '1.0': 40 }, tient: { 2: 'cape' }, turn: 2 }));
    st = passe(passe(st));
    expect(st.phase).toBe('deal');
    expect(rb(st).effets[0].reste).toEqual([0, 1]);
    st = deal(st, seededRng(3));
    for (let s = 0; s < 4; s++) st = giveCard(st, s, st.hands[s][0]);
    expect(st.turn).toBe(0);
    expect(rb(st).effets).toHaveLength(1);
    for (let k = 0; k < 2; k++) st = passe(st);
    expect(rb(st).effets).toEqual([]);
  });
  it('à 6 joueurs, le quart de tour passe par les six places', () => {
    let st = joue(situation({ n: 6, hands: Array.from({ length: 6 }, () => ['2S0', '3S0', '5S0']), pawns: Object.fromEntries([0, 1, 2, 3, 4, 5].map((s) => [`${s}.0`, 10 + s])), tient: { 4: 'quart' }, turn: 4 }), { card: '2S0' });
    for (const s of [5, 0, 1, 2, 3, 4]) { expect([st.turn, placeJouee(st)]).toEqual([s, (s + 1) % 6]); st = passe(st); }
    expect(enQuart(st)).toBe(false);
  });
});

describe('les cartes qui changent la main', () => {
  it('Double page : deux cartes d’affilée, puis le tour passe', () => {
    let st = joue(situation({ hands: [['6S0', '2S0', '3S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': 14 }, tient: { 0: 'double' } }));
    st = applyMove(st, step(st, '6S0')!);
    expect(st.turn).toBe(0);
    st = applyMove(st, step(st, '2S0')!);
    expect(st.turn).toBe(1);
    expect(st.hands[0]).toEqual(['3S0']);
  });
  it('Double page : une 2e carte injouable ne fait pas perdre la main', () => {
    let st = joue(situation({ hands: [['2S0', '8S0', '9S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': L - 2, '0.1': L + 3, '0.2': L + 4, '0.3': L + 2 }, tient: { 0: 'double' } }));
    st = applyMove(st, step(st, '2S0')!);
    expect(st.hands[0]).toEqual(['8S0', '9S0']);
    expect(st.turn).toBe(1);
  });
  it('Mains croisées : avec un adversaire qui a autant de cartes', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['AH0', 'KH0'], ['2D0', '3D0'], ['2C0']], pawns: { '0.0': 14 }, tient: { 0: 'mains' } });
    expect(rebondActions(st0).map((a) => a.a)).toEqual([1]);
    const st = joue(st0);
    expect(st.hands.slice(0, 2)).toEqual([['AH0', 'KH0'], ['6S0', '2S0']]);
    expect(st.turn).toBe(0);
  });
  it('Pickpocket : une carte au hasard contre une des siennes, et personne ne sait laquelle', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['AH0', 'KH0'], ['2D0'], ['2C0']], tient: { 0: 'pickpocket' } });
    const st = joue(st0, { a: 1, card: '2S0' });
    expect(st.hands[0]).toHaveLength(2);
    expect(st.hands[1]).toContain('2S0');
    expect([...st.hands[0], ...st.hands[1]].sort()).toEqual(['2S0', '6S0', 'AH0', 'KH0']);
    expect(JSON.stringify(rb(st).evts)).not.toContain('2S0');
  });
  it('Sosie : la carte prend la valeur de celle du milieu', () => {
    const st0 = situation({ hands: [['6S0', '2H0'], ['2D0'], ['3D0'], ['2C0']], pawns: { '0.0': 14 }, tient: { 0: 'sosie' } });
    expect(refusRebond(st0)).toBe('cible');
    st0.lastCard = 'KD0';
    const st = joue(st0, { card: '2H0' });
    expect(st.hands[0]).toEqual(['6S0', 'KH9']);
    expect(rankOf(st.hands[0][1])).toBe('K');
    expect(legalMoves(st).some((m) => m.kind === 'exit' && m.card === 'KH9')).toBe(true);
  });
  it('en ligne : le téléphone visé ouvre sa main et répond', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['?', '?'], ['?', '?'], ['?', '?']], tient: { 0: 'pickpocket' } });
    expect(() => jouerRebond(st0, { c: 'pickpocket', a: 1, card: '2S0' })).toThrow('Main inconnue');
    const { st, colis } = demander(st0, { c: 'pickpocket', a: 1, card: '2S0' });
    expect(colis).toEqual(['2S0']);
    expect(st.hands[0]).toEqual(['6S0', '?']);
    expect(rb(st).demande).toEqual({ c: 'pickpocket', par: 0, a: 1 });
    expect(legalMoves(st)).toEqual([]);
    expect(() => applyMove(st, { kind: 'discard', card: '' })).toThrow();
    const r = repondre(['AH0', 'KH0'], 'pickpocket', colis, () => 0);
    expect(r).toEqual({ main: ['2S0', 'KH0'], rendues: ['AH0'] });
    expect(repondre(['AH0', 'KH0'], 'mains', ['6S0', '2S0'])).toEqual({ main: ['6S0', '2S0'], rendues: ['AH0', 'KH0'] });
  });
});

describe('les coups de théâtre', () => {
  it('Évasion : une carte défaussée, une bille sort, le tour passe', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['2H0'], ['2D0'], ['2C0']], tient: { 0: 'evasion' } });
    const st = joue(st0, { card: '2S0' });
    expect(st.pawns[0][0]).toEqual({ p: 0, fresh: true });
    expect(st.lastCard).toBe('2S0');
    expect(st.turn).toBe(1);
    expect(st.lastMove && st.lastMove.move.kind).toBe('exit');
    // Elle ne compte pas comme une carte jouée.
    expect(st.stats.cards[0]).toEqual({});
  });
  const face = (tient: Record<number, CarteRebond>, plus: Record<string, number> = {}) =>
    situation({ hands: [['6S0', '2S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': 14, '1.0': 4, ...plus }, tient });
  it('Boomerang : la bille qui t’a renvoyé repart aussi, et tu repioches', () => {
    const st0 = face({ 1: 'boomerang' }), st = applyMove(st0, step(st0, '6S0')!);
    expect(st.pawns[0][0].p).toBe(-1);
    expect(st.pawns[1][0].p).toBe(-1);
    expect(st.lastCaptures).toEqual([{ s: 1, i: 0 }]);
    expect(rb(st).evts[0]).toMatchObject({ c: 'boomerang', par: 1, a: 0, ref: { s: 0, i: 0 } });
    expect(rb(st).joue).toEqual([false, true]);
    expect(rb(st).tenus[1]).not.toBe('boomerang');
    // Celui qui l'a reçu n'en pioche pas : c'est un retour à l'envoyeur.
    expect(rb(st).tenus[0]).toBe('');
  });
  it('Boomerang : seulement si son équipe n’a pas déjà joué une carte, et pas en dernière page', () => {
    const st0 = face({ 1: 'boomerang' });
    rb(st0).joue[1] = true;
    expect(applyMove(st0, step(st0, '6S0')!).pawns[0][0].p).toBe(20);
    const tard = face({ 1: 'boomerang' });
    [1, 2, 3, 4].forEach((k) => { tard.pawns[2][k - 1] = { p: L + k, fresh: false }; });
    [3, 4].forEach((k) => { tard.pawns[0][k - 1] = { p: L + k, fresh: false }; });
    expect(applyMove(tard, step(tard, '6S0')!).pawns[0][0].p).toBe(20);
  });
  it('Boomerang : au 7 partagé, c’est la bille qui a touché qui repart', () => {
    const st0 = situation({ hands: [['7S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '0.0': 17, '0.1': 40, '1.0': 4 }, tient: { 1: 'boomerang' } });
    const st = applyMove(st0, { kind: 'seven', card: '7S0', as: '7', parts: [{ pawn: { s: 0, i: 0 }, steps: 3 }, { pawn: { s: 0, i: 1 }, steps: 4 }] });
    expect(st.pawns[0].slice(0, 2).map((p) => p.p)).toEqual([-1, 44]);
  });
  it('Boomerang pendant un quart de tour : il ne renvoie pas une bille de son propre camp', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '1.0': 10, '3.0': sur(4, 3, 1, 16) }, tient: { 3: 'boomerang' } });
    rb(st0).effets = [{ c: 'quart', par: 3, reste: [0] }];
    const st = applyMove(st0, step(st0, '6S0', 1, 0)!);
    expect(st.lastCaptures).toEqual([{ s: 3, i: 0 }]);
    expect(st.pawns[1][0].p).toBe(16);
    expect(rb(st).tenus[3]).toBe('boomerang');
  });
  it('Évasion sur une bille qui tenait un Boomerang : les deux scènes se suivent', () => {
    const st0 = situation({ hands: [['6S0', '2S0'], ['2H0'], ['2D0'], ['2C0']], pawns: { '1.0': sur(4, 1, 0, 0) }, tient: { 0: 'evasion', 1: 'boomerang' } });
    const st = joue(st0, { card: '2S0' });
    expect(rb(st).evts.map((e) => e.c)).toEqual(['evasion', 'boomerang']);
    expect(dernierEvt(rb(st))).toBe(2);
    expect(st.pawns[0][0].p).toBe(-1);
  });
});

describe('ce que voient les autres', () => {
  it('on sait qui tient une carte, pas laquelle', () => {
    const st = situation({ hands: [[], [], [], []], tient: { 0: 'cape', 2: 'quart' } });
    expect(masquer(rb(st), 0).tenus).toEqual(['cape', '', '?', '']);
    expect(masquer(rb(st), -1)).toMatchObject({ tenus: ['?', '', '?', ''], pile: [] });
  });
});

describe('parties complètes avec Rebondissements', () => {
  for (const n of [4, 6] as const) it(`robots et hasard, ${n} joueurs : aucune partie bloquée`, () => {
    const vues = new Set<string>();
    for (let g = 0; g < (n === 4 ? 24 : 12); g++) {
      const rng = seededRng(900 + g * 31 + n);
      const v = { ...DEFAULT_VARIANTS, rebondissements: true, ...(g % 4 === 1 ? { jokers: 2 as const, sevenAnyPawns: true, sevenNoPassCapture: false } : g % 4 === 2 ? { fiveOthers: true, discardOne: true, rescueExit: true } : g % 4 === 3 ? { startBlocks: false, kingThirteen: true, jackEleven: true } : {}) };
      let st = newGame(n, v, g % n), k = 0;
      while (st.phase !== 'over') {
        if (++k > 6000) throw new Error('partie bloquée');
        if (st.phase === 'deal') { st = deal(st, rng); continue; }
        if (st.phase === 'exchange') { for (let s = 0; s < n; s++) st = giveCard(st, s, st.hands[s][Math.floor(rng() * st.hands[s].length)]); continue; }
        const acts = rebondActions(st), a = g % 2 ? botRebond(st, rng) : acts.length && rng() < 0.5 ? acts[Math.floor(rng() * acts.length)] : null;
        const avant = st;
        if (a) { vues.add(a.c); st = jouerRebond(st, a, rng); } else {
          const legal = legalMoves(st);
          expect(legal.length).toBeGreaterThan(0);
          const m = botMove(st, rng);
          expect(legal).toContainEqual(m);
          st = applyMove(st, m);
        }
        if (dernierEvt(rb(st)) > dernierEvt(rb(avant)) && rb(st).evts.some((e) => e.c === 'boomerang')) vues.add('boomerang');
        expect(st.v).toBe(avant.v + 1);
        // Autant de cartes qu'avant moins celle jouée, jamais deux billes sur une case, rien d'indéfini dans l'état.
        const prises = st.pawns.flatMap((r, s) => r.filter((p) => onTrack(n, p.p)).map((p) => squareOf(n, s, p.p)));
        expect(new Set(prises).size).toBe(prises.length);
        expect(JSON.parse(JSON.stringify(st))).toEqual(st);
      }
      expect(st.winner).toBeGreaterThanOrEqual(0);
    }
    expect([...vues].sort()).toEqual([...new Set(PAQUET)].sort());
  }, 300_000);
});
