import { allHome, clonePawns, controlledSeat, inHome, initialPawns, occupant, onTrack, partner, sameRef, teamCount, teamOf } from './board';
import { RANKS, RANK_NAMES, Rng, buildDeck, rankOf, seededRng, shuffle } from './cards';
import { cloneRebond, contexte, deblayer, dernierePage, enArriere, enQuart, paquetNeuf, piocher, placeJouee, raconter, rayer, rebondNeuf, reprendre } from './effets';
import { RECULE, applySevenPrefix, defausseUne, doExit, doSeven, doStep, doSwap, gene, hasPawnOut, hasPlayableCard, isRescue, rescuePawn } from './moves';
import { DEFAULT_VARIANTS, Effet, GameState, Move, PawnRef, Rank, Variants } from './types';

/** Tailles des donnes successives (cycle). Un nouveau paquet est mélangé à chaque cycle. */
export const DEAL_CYCLE = [5, 4, 4];
const LOG_MAX = 30;

export function decksFor(n: number) {
  return n === 6 ? 2 : 1;
}

export function newGame(n: number, variants: Variants = DEFAULT_VARIANTS, dealer = 0): GameState {
  if (n !== 4 && n !== 6) throw new Error('Le Toc se joue à 4 ou 6 joueurs');
  return {
    n,
    variants: { ...variants },
    pawns: initialPawns(n),
    hands: Array.from({ length: n }, () => []),
    deck: [],
    dealNo: 0,
    dealer,
    turn: (dealer + 1) % n,
    phase: 'deal',
    exchange: Array(n).fill(''),
    passed: Array(n).fill(false),
    stuck: Array(n).fill(0),
    stuckNow: Array(n).fill(false),
    winner: -1,
    log: [],
    lastCard: '',
    lastCaptures: [],
    lastMove: '',
    stats: { captures: Array(n).fill(0), exits: Array(n).fill(0), cards: Array.from({ length: n }, () => ({})) },
    rebond: variants.rebondissements ? rebondNeuf(n) : '',
    startedAt: 0,
    v: 0,
  };
}

export function cloneState(st: GameState): GameState {
  return {
    ...st,
    variants: { ...st.variants },
    pawns: clonePawns(st.pawns),
    hands: st.hands.map((h) => h.slice()),
    deck: st.deck.slice(),
    exchange: st.exchange.slice(),
    passed: st.passed.slice(),
    // Les parties commencées avant la sortie de secours n'ont pas ces compteurs.
    stuck: st.stuck ? st.stuck.slice() : Array(st.n).fill(0),
    stuckNow: st.stuckNow ? st.stuckNow.slice() : Array(st.n).fill(false),
    log: st.log.slice(),
    lastCaptures: st.lastCaptures.slice(),
    stats: { captures: st.stats.captures.slice(), exits: st.stats.exits.slice(), cards: st.stats.cards.map((c) => ({ ...c })) },
    // De même pour les Rebondissements.
    rebond: st.rebond ? cloneRebond(st.rebond) : st.variants.rebondissements ? rebondNeuf(st.n) : '',
  };
}

/** Distribue la donne suivante. */
export function deal(st0: GameState, rng: Rng): GameState {
  if (st0.phase !== 'deal') throw new Error('Pas de distribution en cours');
  const st = cloneState(st0);
  const size = DEAL_CYCLE[st.dealNo % DEAL_CYCLE.length];
  if (st.dealNo % DEAL_CYCLE.length === 0 || st.deck.length < size * st.n) {
    st.deck = shuffle(buildDeck(decksFor(st.n), st.variants.jokers), rng);
  }
  st.hands = Array.from({ length: st.n }, () => []);
  for (let r = 0; r < size; r++) {
    for (let k = 1; k <= st.n; k++) st.hands[(st.dealer + k) % st.n].push(st.deck.pop()!);
  }
  st.phase = 'exchange';
  st.exchange = Array(st.n).fill('');
  st.passed = Array(st.n).fill(false);
  // Sortie de secours : une donne passée sans bille sur le parcours s'ajoute aux précédentes, sinon le compte repart.
  st.stuck = st.stuck.map((k, s) => (st.stuckNow[s] ? k + 1 : 0));
  st.stuckNow = Array(st.n).fill(false);
  st.turn = (st.dealer + 1) % st.n;
  st.lastCard = '';
  st.lastCaptures = [];
  st.lastMove = '';
  if (st.rebond) {
    // Nouvelle donne : chaque équipe peut de nouveau jouer une carte. Les effets en cours, eux, vont au bout de leur tour.
    st.rebond.joue = Array(teamCount(st.n)).fill(false);
    st.rebond.double = -1;
    st.rebond.demande = '';
    if (!st.rebond.pile.length) st.rebond.pile = paquetNeuf(st.rebond, rng);
  }
  st.log = pushLog(st.log, { seat: st.dealer, text: `@${st.dealer} distribue ${size} cartes`, card: '' });
  st.v++;
  return st;
}

/** Un joueur donne une carte face cachée à son partenaire. */
export function giveCard(st0: GameState, seat: number, card: string): GameState {
  if (st0.phase !== 'exchange') throw new Error("Pas d'échange en cours");
  if (st0.exchange[seat]) throw new Error('Carte déjà donnée');
  const idx = st0.hands[seat].indexOf(card);
  if (idx < 0) throw new Error("Carte absente de la main");
  const st = cloneState(st0);
  st.hands[seat].splice(idx, 1);
  st.exchange[seat] = card;
  if (st.exchange.every((c) => c)) {
    for (let s = 0; s < st.n; s++) st.hands[s].push(st.exchange[partner(st.n, s)]);
    st.exchange = Array(st.n).fill('');
    st.phase = 'play';
    st.turn = (st.dealer + 1) % st.n;
    if (st.rebond) reprendre(st.rebond, st.turn);
  }
  st.v++;
  return st;
}

export function pushLog(log: GameState['log'], e: GameState['log'][number]) {
  const out = [...log, e];
  return out.length > LOG_MAX ? out.slice(out.length - LOG_MAX) : out;
}

/** Les pas d'une carte à ce tour : pendant une Marche arrière, celles de 2 à 10 font reculer. */
const pasAttendus = (st: GameState, as: Rank) => (enArriere(st) && RECULE[as] ? -RECULE[as]! : expectedSteps(st.variants, as));

export function expectedSteps(v: Variants, as: Rank): number {
  const fwd: Partial<Record<Rank, number>> = {
    A: 1, '2': 2, '3': 3, '4': -4, '5': 5, '6': 6, '8': 8, '9': 9, '10': 10, Q: 12, K: 13,
  };
  if (as === 'J') return v.jackEleven ? 11 : 0;
  if (as === 'K') return v.kingThirteen ? 13 : 0;
  return fwd[as] ?? 0;
}

function cardLabel(card: string, as: Rank) {
  const r = rankOf(card);
  return r === 'X' ? `Joker comme ${RANK_NAMES[as]}` : RANK_NAMES[as];
}

export function capText(caps: PawnRef[], actor: number) {
  if (!caps.length) return '';
  const seats = [...new Set(caps.map((c) => c.s))];
  return ' et renvoie à la base ' + seats.map((s) => (s === actor ? 'un de ses pions' : `@${s}`)).join(', ');
}

/** Applique un coup après l'avoir validé. Lève une erreur si le coup est illégal. */
export function applyMove(st0: GameState, move: Move): GameState {
  if (st0.phase !== 'play') throw new Error("Ce n'est pas le moment de jouer");
  if (st0.rebond && st0.rebond.demande) throw new Error('Un échange de cartes est en cours');
  const seat = st0.turn;
  // Quart de tour : on joue les billes du voisin de gauche, avec ses propres cartes.
  const quart = enQuart(st0), acteur = placeJouee(st0);
  const st = cloneState(st0);
  const hand = st.hands[seat];
  let text: string;
  let caps: PawnRef[] = [];
  /** Il passe sa donne sans bille sur le parcours : il pioche un Rebondissement. */
  let coince = false;

  if (move.kind === 'discard') {
    if (hand.length === 0) throw new Error('Main vide');
    if (hasPlayableCard(st0)) throw new Error('Un coup est possible, défausse interdite');
    const empeche = gene(st0);
    if (defausseUne(st0)) {
      const idx = hand.indexOf(move.card);
      if (idx < 0) throw new Error('Carte absente de la main');
      hand.splice(idx, 1);
      st.lastCard = move.card;
      text = `@${seat} ne peut pas jouer et défausse une carte`;
    } else {
      if (move.card) throw new Error('Toute la main doit être défaussée');
      st.hands[seat] = [];
      st.passed[seat] = true;
      st.lastCard = '';
      text = `@${seat} ne peut pas jouer et défausse sa main`;
    }
    // Défausse sans bille sur le parcours : la donne compte pour la sortie de secours.
    if (!empeche && !hasPawnOut(st0, controlledSeat(st.n, st.pawns, seat))) {
      coince = !st0.stuckNow?.[seat];
      st.stuckNow[seat] = true;
    }
  } else if (isRescue(move)) {
    // Sortie de secours : deux cartes défaussées, une bille sort.
    const pawn = rescuePawn(st0);
    if (!pawn || move.pawn.s !== pawn.s) throw new Error('Sortie de secours impossible');
    if (move.pair === move.card || !hand.includes(move.card) || !hand.includes(move.pair)) throw new Error('Carte absente de la main');
    const res = doExit(contexte(st), pawn.s, move.pawn.i);
    if (!res) throw new Error('Coup impossible');
    caps = res;
    st.hands[seat] = hand.filter((c) => c !== move.card && c !== move.pair);
    st.lastCard = move.pair;
    text = `@${seat} défausse deux cartes pour sortir ${move.pawn.s === seat ? 'un pion' : `un pion de @${move.pawn.s}`}` + capText(caps, seat);
  } else {
    const idx = hand.indexOf(move.card);
    if (idx < 0) throw new Error('Carte absente de la main');
    const r = rankOf(move.card);
    if (!(r === move.as || (r === 'X' && RANKS.includes(move.as)))) throw new Error('Valeur de carte invalide');
    const ctx = contexte(st);
    const cs = controlledSeat(st.n, st.pawns, acteur);
    const label = cardLabel(move.card, move.as);
    const own = (ref: PawnRef) => (ref.s === seat ? 'un pion' : `un pion de @${ref.s}`);
    let res: PawnRef[] | null = null;
    switch (move.kind) {
      case 'exit':
        if ((move.as !== 'A' && move.as !== 'K') || move.pawn.s !== cs) throw new Error('Sortie invalide');
        res = doExit(ctx, cs, move.pawn.i);
        text = `@${seat} sort ${own(move.pawn)} (${label})`;
        break;
      case 'step': {
        const exp = pasAttendus(st, move.as);
        const other = move.as === '5' && st.variants.fiveOthers;
        if (exp === 0 || move.steps !== exp) throw new Error('Déplacement invalide');
        if (other ? move.pawn.s === acteur : move.pawn.s !== cs) throw new Error('Pion non jouable');
        // Les billes rentrées du voisin ne bougent pas ; une Marche arrière ne fait pas ressortir une bille de sa maison.
        if (inHome(st.n, st.pawns[move.pawn.s][move.pawn.i].p) && (quart || (enArriere(st) && move.steps < 0))) throw new Error('Une bille rentrée ne bouge pas');
        if (quart && move.lap) throw new Error('On ne fait pas refaire un tour à la bille du voisin');
        const out = move.steps < 0 && inHome(st0.n, st0.pawns[move.pawn.s][move.pawn.i].p);
        res = doStep(ctx, move.pawn, move.steps, !!move.lap);
        const suffix = /^\d+$/.test(label) ? '' : ` (${label})`;
        text =
          move.steps < 0
            ? `@${seat} recule ${own(move.pawn)} de ${-move.steps}${suffix}${out ? ' et le fait ressortir de sa maison' : ''}`
            : `@${seat} avance ${own(move.pawn)} de ${move.steps}${suffix}${move.lap ? ' et refait un tour' : ''}`;
        break;
      }
      case 'swap':
        if (move.as !== 'J' || st.variants.jackEleven || move.pawn.s !== cs) throw new Error('Échange invalide');
        res = doSwap(ctx, move.pawn, move.target) ? [] : null;
        text = `@${seat} échange ${own(move.pawn)} avec ${move.target.s === seat ? 'un autre de ses pions' : `un pion de @${move.target.s}`} (${label})`;
        break;
      case 'seven':
        if (move.as !== '7' || enArriere(st)) throw new Error('7 invalide');
        if (!st.variants.sevenAnyPawns && new Set(move.parts.map((p) => `${p.pawn.s}.${p.pawn.i}`)).size > 2)
          throw new Error('Le 7 se partage entre deux pions au plus');
        res = doSeven(ctx, acteur, move.parts);
        text = `@${seat} répartit le 7 (${move.parts.map((p) => p.steps).join(' + ')})${move.as !== rankOf(move.card) ? ' avec un Joker' : ''}${move.parts.some((p) => p.lap) ? ', un pion refait un tour' : ''}`;
        break;
    }
    if (!res) throw new Error('Coup impossible');
    caps = res;
    text += capText(caps, seat);
    hand.splice(idx, 1);
    st.lastCard = move.card;
  }

  st.lastCaptures = caps;
  st.lastMove = { seat, move };
  if (move.kind === 'exit') {
    // (Pendant un quart de tour, c'est la bille du voisin : sa sortie ne compte que pour son compte de donnes sans bille.)
    if (!quart) st.stats.exits[seat]++;
    // Une bille sort : le compte des donnes sans bille repart de zéro.
    st.stuck[acteur] = 0;
    st.stuckNow[acteur] = false;
  }
  // Les cartes d'une sortie de secours sont défaussées, pas jouées.
  if (move.kind !== 'discard' && !isRescue(move)) {
    const rk = rankOf(move.card);
    st.stats.cards[seat][rk] = (st.stats.cards[seat][rk] ?? 0) + 1;
  }
  st.stats.captures[seat] += caps.filter((c) => teamOf(st.n, c.s) !== teamOf(st.n, seat)).length;
  st.log = pushLog(st.log, { seat, text, card: isRescue(move) ? '' : move.card });
  apresCoup(st, seat, caps, (v) => frappeur(st0, move, v));
  if (coince && st.rebond) piocher(st.rebond, seat, hasard(st));

  // Victoire ?
  for (let t = 0; t < teamCount(st.n); t++) {
    if (allHome(st.n, st.pawns, t) && allHome(st.n, st.pawns, partner(st.n, t))) {
      st.winner = t;
      // On ne fait pas gagner les autres à leur place.
      if (quart) throw new Error('La dernière bille du voisin ne rentre pas pendant un quart de tour');
      st.phase = 'over';
      st.log = pushLog(st.log, { seat, text: `L'équipe @${t} et @${partner(st.n, t)} gagne !`, card: '' });
      st.v++;
      return st;
    }
  }
  // Double page : la 2e carte se joue dans la foulée, si elle peut se jouer.
  if (st.rebond && st.rebond.double === seat) {
    st.rebond.double = -1;
    if (move.kind !== 'discard' && st.hands[seat].length && hasPlayableCard(st)) {
      st.v++;
      return st;
    }
  }
  advanceTurn(st);
  st.v++;
  return st;
}

/** Un hasard tiré de la partie elle-même, pour les rares fois où le paquet se vide en plein tour. */
const hasard = (st: GameState): Rng => seededRng((st.startedAt % 1e9) + st.v * 7919);

/** La bille qui a renvoyé `v` pendant ce coup (au 7, celle du pas qui l'a touchée). */
function frappeur(st0: GameState, move: Move, v: PawnRef): PawnRef | null {
  if (move.kind === 'step' || move.kind === 'exit') return move.pawn;
  if (move.kind !== 'seven') return null;
  const ctx = contexte(st0, true);
  for (const part of move.parts) if (applySevenPrefix(ctx, placeJouee(st0), [part])?.some((c) => sameRef(c, v))) return part.pawn;
  return null;
}

/**
 * Après un coup (ou une Évasion) : le Boomerang d'une victime renvoie la bille qui l'a touchée, puis chaque joueur dont un
 * adversaire vient de renvoyer une bille pioche un Rebondissement. Le rocher sur lequel une bille s'est posée s'efface.
 */
export function apresCoup(st: GameState, seat: number, caps: PawnRef[], par: (v: PawnRef) => PawnRef | null) {
  const rb = st.rebond;
  if (!rb) return;
  const { n } = st, adverses = caps.filter((c) => teamOf(n, c.s) !== teamOf(n, seat));
  for (const v of adverses) {
    if (rb.tenus[v.s] !== 'boomerang' || rb.joue[teamOf(n, v.s)] || dernierePage(st)) continue;
    const f = par(v), pw = f && st.pawns[f.s][f.i];
    // Elle repart si elle est encore sur le parcours, si ce n'est pas une bille de son propre camp, et sans cape.
    if (!f || !pw || !onTrack(n, pw.p) || teamOf(n, f.s) === teamOf(n, v.s) || rb.effets.some((e) => e.c === 'cape' && sameRef(e.ref!, f))) continue;
    st.pawns[f.s][f.i] = { p: -1, fresh: false };
    rb.tenus[v.s] = '';
    rb.joue[teamOf(n, v.s)] = true;
    raconter(rb, { c: 'boomerang', par: v.s, a: f.s, ref: { ...f } });
    st.log = pushLog(st.log, { seat: v.s, text: `@${v.s} joue Boomerang : la bille de @${f.s} repart aussi`, card: '', r: 'boomerang' });
  }
  for (const v of adverses) piocher(rb, v.s, hasard(st));
  deblayer(rb, (sq) => !!occupant(n, st.pawns, sq));
}

/** Le tour passe. neuf : l'effet que la place qui finit vient de lancer. */
export function advanceTurn(st: GameState, neuf?: Effet) {
  const rb = st.rebond;
  if (rb) {
    rb.double = -1;
    rayer(rb, st.turn);
    if (neuf) rb.effets.push(neuf);
  }
  for (let k = 1; k <= st.n; k++) {
    const s = (st.turn + k) % st.n;
    if (st.hands[s].length > 0) {
      // Ceux qui n'ont plus de cartes ont passé leur tour : les effets n'attendent pas la donne suivante pour eux.
      if (rb) {
        for (let j = 1; j < k; j++) rayer(rb, (st.turn + j) % st.n);
        reprendre(rb, s);
      }
      st.turn = s;
      return;
    }
  }
  // Plus personne n'a de cartes : donne suivante. Le même joueur distribue toute la manche (5, 4 puis 4 cartes),
  // donc son voisin commence à chaque donne ; au nouveau paquet, c'est le joueur suivant qui distribue.
  st.dealNo++;
  if (st.dealNo % DEAL_CYCLE.length === 0) st.dealer = (st.dealer + 1) % st.n;
  st.phase = 'deal';
  st.turn = (st.dealer + 1) % st.n;
}

/** Nouvelle partie avec les mêmes réglages (revanche). */
export function rematch(st: GameState): GameState {
  const g = newGame(st.n, st.variants, (st.dealer + 1) % st.n);
  g.v = st.v + 1;
  return g;
}

