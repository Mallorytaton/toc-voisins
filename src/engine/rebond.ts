// Les cartes Rebondissement : quand elles se jouent, et ce qu'elles font. (Ce qu'elles laissent sur la table : effets.ts)
//
//   En plus de sa carte : cape, barrage, double, treve.   Avant sa carte : mains, pickpocket, sosie.
//   À la place de sa carte (on en défausse une) : evasion, quart, arriere.
//   Hors de son tour, toute seule : boomerang (game.ts, apresCoup).
//
// On en pioche une quand un adversaire renvoie une de ses billes, ou quand on passe sa donne sans bille sur le parcours ;
// jamais pour un BOUM qu'on fait (mesuré : ça aide ceux qui mènent déjà). Une seule en main, une seule par équipe et par donne.
import { controlledSeat, inBase, occupant, onTrack, sameRef, squareOf, teamOf, trackLen } from './board';
import { Rng, cryptoRng, rankOf } from './cards';
import { BILLES, FAMILLE, contexte, dernierePage, poserEffet, raconter, tourDeTable } from './effets';
import { advanceTurn, apresCoup, capText, cloneState, pushLog } from './game';
import { doExit } from './moves';
import type { Card, CarteRebond, GameState, PawnRef, Rank } from './types';

/** Une façon de jouer sa carte Rebondissement. */
export interface RebondAction {
  c: CarteRebond;
  /** cape, barrage : la bille choisie ; evasion : celle qui sort */
  ref?: PawnRef;
  /** mains, pickpocket : l'adversaire choisi */
  a?: number;
  /** pickpocket : la carte donnée ; sosie : la carte qui change ; evasion, quart, arriere : la carte défaussée */
  card?: Card;
}
export const NOM_REBOND: Record<CarteRebond, string> = {
  cape: 'Cape de héros', barrage: 'Barrage', double: 'Double page', mains: 'Mains croisées', pickpocket: 'Pickpocket', sosie: 'Sosie',
  evasion: 'Évasion', boomerang: 'Boomerang', quart: 'Quart de tour', arriere: 'Marche arrière', treve: 'Trêve',
};
export const memeAction = (a: RebondAction, b: RebondAction) =>
  a.c === b.c && a.a === b.a && a.card === b.card && (a.ref && b.ref ? sameRef(a.ref, b.ref) : !a.ref && !b.ref);

/** La carte que tient la place dont c'est le tour ('' si aucune, '?' si on ne sait pas laquelle). */
export const rebondTenu = (st: GameState, s = st.turn) => (st.rebond ? st.rebond.tenus[s] : '');

/**
 * Pourquoi la carte de la place `s` ne se joue pas maintenant ('' : elle se joue).
 * rien : pas de carte ; seule : le Boomerang part tout seul ; tour : ce n'est pas son tour ; equipe : son équipe en a déjà joué
 * une pendant cette donne ; page : c'est la dernière page ; cible : rien à viser.
 */
export type Refus = '' | 'rien' | 'seule' | 'tour' | 'equipe' | 'page' | 'cible';
export function refusRebond(st: GameState, s = st.turn): Refus {
  const rb = st.rebond, c = rebondTenu(st, s);
  if (!rb || !c || c === '?') return 'rien';
  if (rb.joue[teamOf(st.n, s)]) return 'equipe';
  if (FAMILLE[c] !== 'clin' && dernierePage(st)) return 'page';
  if (c === 'boomerang') return 'seule';
  if (st.phase !== 'play' || st.turn !== s || rb.demande) return 'tour';
  return actionsDe(st, c).length ? '' : 'cible';
}
/** Toutes les façons de jouer la carte tenue par la place dont c'est le tour. */
export const rebondActions = (st: GameState): RebondAction[] => (refusRebond(st) ? [] : actionsDe(st, rebondTenu(st) as CarteRebond));

/** La case juste derrière une bille du parcours. */
export const derriere = (n: number, seat: number, p: number) => (squareOf(n, seat, p) + trackLen(n) - 1) % trackLen(n);
const valeur = (c: Card) => (c ? rankOf(c) : '?');

function actionsDe(st: GameState, c: CarteRebond): RebondAction[] {
  const { n } = st, s = st.turn, hand = st.hands[s], mien = controlledSeat(n, st.pawns, s);
  const dehors = BILLES.filter((i) => onTrack(n, st.pawns[mien][i].p)).map((i) => ({ s: mien, i }));
  const adverses = Array.from({ length: n }, (_, k) => k).filter((k) => teamOf(n, k) !== teamOf(n, s) && st.hands[k].length > 0);
  if (!hand.length) return [];
  switch (c) {
    case 'cape': return dehors.map((ref) => ({ c, ref }));
    case 'barrage': return dehors.filter((r) => {
      const sq = derriere(n, r.s, st.pawns[r.s][r.i].p);
      return !occupant(n, st.pawns, sq) && !(st.rebond && st.rebond.effets.some((e) => e.sq === sq));
    }).map((ref) => ({ c, ref }));
    case 'treve': return [{ c }];
    case 'double': return hand.length > 1 ? [{ c }] : [];
    case 'mains': return adverses.filter((a) => st.hands[a].length === hand.length).map((a) => ({ c, a }));
    case 'pickpocket': return adverses.flatMap((a) => hand.map((card) => ({ c, a, card })));
    case 'sosie': {
      const r = valeur(st.lastCard);
      return r === '?' ? [] : hand.filter((k) => rankOf(k) !== r).map((card) => ({ c, card }));
    }
    case 'evasion': {
      const i = st.pawns[mien].findIndex((p) => inBase(p.p));
      return i < 0 || !doExit(contexte(st, true), mien, i) ? [] : hand.map((card) => ({ c, card, ref: { s: mien, i } }));
    }
    case 'quart': case 'arriere': return hand.map((card) => ({ c, card }));
    case 'boomerang': return [];
  }
}

/** La carte choisie, à la valeur de celle du milieu (le Sosie garde la couleur de la carte, et porte le chiffre 9). */
export const sosieDe = (card: Card, r: Rank | '?'): Card => (r === 'X' ? 'XJ9' : `${r}${'SHDC'.includes(card[card.length - 2]) ? card[card.length - 2] : 'S'}9`);

/** La carte quitte la main, son équipe ne peut plus en jouer pendant cette donne, et toute la table le sait. */
function annoncer(st: GameState, a: RebondAction, texte: string, plus: { sq?: number; card?: Card } = {}) {
  const rb = st.rebond;
  if (!rb) throw new Error('Pas de Rebondissements dans cette partie');
  rb.tenus[st.turn] = '';
  rb.joue[teamOf(st.n, st.turn)] = true;
  // La carte volée ou donnée reste secrète ; celle qu'on défausse ou qu'on transforme se voit.
  const montree = a.card && a.c !== 'pickpocket' ? { card: a.card } : {};
  raconter(rb, { c: a.c, par: st.turn, ...(a.a === undefined ? {} : { a: a.a }), ...(a.ref ? { ref: { ...a.ref } } : {}), ...montree, ...plus });
  st.log = pushLog(st.log, { seat: st.turn, text: `@${st.turn} joue ${NOM_REBOND[a.c]}${texte}`, card: '', r: a.c });
  return rb;
}
function verifier(st: GameState, a: RebondAction) {
  if (!rebondActions(st).some((b) => memeAction(a, b))) throw new Error('Rebondissement impossible');
}

/**
 * Joue la carte Rebondissement de la place dont c'est le tour. Pour `mains` et `pickpocket`, la main de l'adversaire doit être
 * connue (robots, partie sur l'appareil) ; sinon, voir `demander`.
 */
export function jouerRebond(st0: GameState, a: RebondAction, rng: Rng = cryptoRng): GameState {
  verifier(st0, a);
  const st = cloneState(st0), s = st.turn, hand = st.hands[s];
  const suite = tourDeTable(st.n, s), chez = (r: PawnRef) => (r.s === s ? 'un de ses pions' : `un pion de @${r.s}`);
  const jeter = () => { hand.splice(hand.indexOf(a.card!), 1); st.lastCard = a.card!; st.lastCaptures = []; };
  switch (a.c) {
    case 'cape': {
      const ref = { ...a.ref! };
      poserEffet(annoncer(st, a, ` sur ${chez(ref)}`), { c: 'cape', par: s, reste: suite, ref });
      break;
    }
    case 'barrage': {
      const ref = { ...a.ref! }, sq = derriere(st.n, ref.s, st.pawns[ref.s][ref.i].p);
      poserEffet(annoncer(st, a, ` derrière ${chez(ref)}`, { sq }), { c: 'barrage', par: s, reste: suite, ref, sq });
      break;
    }
    case 'treve': poserEffet(annoncer(st, a, ' : personne ne renvoie personne'), { c: 'treve', par: s, reste: suite }); break;
    case 'double': annoncer(st, a, ' : deux cartes d’affilée').double = s; break;
    case 'mains': {
      annoncer(st, a, ` avec @${a.a}`);
      [st.hands[s], st.hands[a.a!]] = [st.hands[a.a!], st.hands[s]];
      if (st.hands[s].includes('?')) throw new Error('Main inconnue');
      break;
    }
    case 'pickpocket': {
      annoncer(st, a, ` chez @${a.a}`);
      const lui = st.hands[a.a!], k = Math.floor(rng() * lui.length), prise = lui[k];
      if (prise === '?') throw new Error('Main inconnue');
      lui[k] = a.card!;
      hand[hand.indexOf(a.card!)] = prise;
      break;
    }
    case 'sosie': {
      const neuve = sosieDe(a.card!, valeur(st.lastCard));
      annoncer(st, a, '', { card: neuve });
      hand[hand.indexOf(a.card!)] = neuve;
      break;
    }
    case 'evasion': {
      jeter();
      const ref = { ...a.ref! }, caps = doExit(contexte(st), ref.s, ref.i);
      if (!caps) throw new Error('Coup impossible');
      annoncer(st, a, ` et sort ${ref.s === s ? 'un pion' : `un pion de @${ref.s}`} de sa réserve${capText(caps, s)}`);
      st.lastCaptures = caps;
      st.lastMove = { seat: s, move: { kind: 'exit', card: a.card!, as: rankOf(a.card!) as Rank, pawn: ref } };
      st.stats.exits[s]++;
      st.stats.captures[s] += caps.filter((k) => teamOf(st.n, k.s) !== teamOf(st.n, s)).length;
      st.stuck[s] = 0;
      st.stuckNow[s] = false;
      apresCoup(st, s, caps, () => ref);
      advanceTurn(st);
      break;
    }
    case 'quart': case 'arriere': {
      jeter();
      annoncer(st, a, a.c === 'quart' ? ' : chacun joue les billes de son voisin de gauche' : ' : les cartes de 2 à 10 des adversaires les font reculer');
      st.lastMove = { seat: s, move: { kind: 'discard', card: a.card! } };
      advanceTurn(st, { c: a.c, par: s, reste: tourDeTable(st.n, s, a.c === 'quart') });
      break;
    }
    case 'boomerang': throw new Error('Le Boomerang part tout seul');
  }
  st.v++;
  return st;
}

// ---------- En ligne : échanger des cartes avec un joueur présent ----------
// Sa main n'est lisible que par son téléphone : celui qui joue annonce la carte et dépose les siennes (le colis), le téléphone
// visé ouvre sa main et répond. Rien n'est demandé à son joueur.

/** Annonce `mains` ou `pickpocket`. Rend l'état public et le colis à déposer chez l'adversaire. */
export function demander(st0: GameState, a: RebondAction): { st: GameState; colis: Card[] } {
  verifier(st0, a);
  if (a.c !== 'mains' && a.c !== 'pickpocket') throw new Error('Cette carte se joue sans rien demander');
  const st = cloneState(st0), s = st.turn, colis = a.c === 'mains' ? st.hands[s].slice() : [a.card!];
  annoncer(st, a, `${a.c === 'mains' ? ' avec' : ' chez'} @${a.a}`).demande = { c: a.c, par: s, a: a.a! };
  // Le compte de ses cartes ne change pas pour la table : celles qui sont en route sont déjà les siennes.
  st.hands[s] = [...st.hands[s].filter((c) => !colis.includes(c)), ...colis.map(() => '?')];
  st.v++;
  return { st, colis };
}
/** Le téléphone visé répond : sa nouvelle main, et les cartes qui partent chez celui qui a joué. */
export function repondre(main: Card[], c: 'mains' | 'pickpocket', colis: Card[], rng: Rng = cryptoRng): { main: Card[]; rendues: Card[] } {
  if (c === 'mains') return { main: colis.slice(), rendues: main.slice() };
  const k = Math.floor(rng() * main.length);
  return { main: main.map((x, i) => (i === k ? colis[0] : x)), rendues: [main[k]] };
}
