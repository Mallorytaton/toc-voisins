// Salle et partie en ligne (Firebase Realtime Database, offre gratuite, sans Cloud Functions).
//
// Données (sous v2/) :
//   rooms/<code>   meta, players/<uid>, seats/<place> (= uid ou "bot"), presence/<uid>, state (public), turnAt, emotes/<place>
//   hands/<code>/<place>   { cards, received, deal } : lisible par le joueur assis, ou par la table si la place
//                          est un robot ou un joueur déconnecté (pour qu'un téléphone joue à sa place)
//   decks/<code>   pioche, et avec la variante Rebondissements : { pioche, rebond: { pile, tenus } } ; index/<code>   date de création (nettoyage après 7 jours)
//
// Chaque coup est validé par le moteur avant d'être écrit, en une seule mise à jour, et les règles
// refusent toute écriture d'état dont la version n'est pas « version + 1 ».
// Un « meneur » (l'hôte, ou le premier joueur connecté) distribue et joue pour les robots et les absents.
import {
  endAt, get, limitToFirst, onDisconnect, onValue, orderByValue, push, query, runTransaction, serverTimestamp, set, update,
  ref,
} from 'firebase/database';
import type { GameSource, RematchVote, SeatPlayer, TableMsg } from '../app/game-source';
import { type Jet, type Lancer, lireJet, texteJet } from '../app/lancers';
import { type Pronostics, type Vote, lireProno, premierBoum, pronoRobot } from '../app/pronos';
import type { Look } from '../app/shop';
import { draftProfile, saveProfile } from '../app/profile';
import { type Room, type RoomPlayer, type RoomSnapshot, inviteLink } from '../app/room';
import {
  type Card, type CarteRebond, DEFAULT_VARIANTS, type GameState, type Move, type Rebond, type RebondAction, type Variants, applyMove, botGift, botMove,
  botRebond, cryptoRng, deal, demander, giveCard, jouerRebond, masquer, newGame, partner, rebondNeuf, rematch, repondre, teamOf,
} from '../engine';
import { toast } from '../ui/dom';
import { DEMO_GUESTS } from '../ui/demo';
import { type CharId, type ColorName, SEAT_COLORS } from '../ui/kit/data';
import { WEEK, arr, database, ensureAuth, list, node, serverNow, surveillerLien } from './firebase';
import { getLeagueOnce, recordLeagueGame } from './league';
import { awardGame, recordPlayerStats, setTable } from './social';
import { notifyPlayers } from './push';

type Status = 'waiting' | 'countdown' | 'playing';

interface Meta {
  host: string;
  createdAt: number;
  n: 4 | 6;
  status: Status;
  variants: Variants;
  /** Partie d'un tournoi : son code, son nom, et la place réservée à chaque membre. */
  league?: string;
  title?: string;
  reserved?: Record<string, string>;
  /** Partie à ton rythme : on attend les absents, gardée 30 jours après le dernier coup. */
  slow?: boolean;
  /** Sur invitation seulement : la table n'est pas annoncée à la bande */
  prive?: boolean;
  /** Partie commencée sur un vrai plateau : l'état public où la reprendre (JSON). Chacun choisit sa place, c'est-à-dire sa couleur. */
  reprise?: string;
}

export interface RoomOptions {
  league: string;
  title: string;
  /** uid par place (places fixes du tournoi) */
  reserved: string[];
}

interface PlayerInfo {
  name: string;
  char: CharId;
  color: ColorName;
  joinedAt: number;
  /** Ce que le joueur prépare (carte, billes possibles, bille choisie), lu par l'écran de table */
  aim?: Aim;
  /** Ses messages du chat de table (rangés dans sa fiche : c'est là que chacun peut écrire) */
  msgs?: Record<string, { t: string; at: number }>;
  /** D'accord pour une revanche : numéro (v) de la partie terminée */
  rematch?: number;
  /** Boutique : ce que le joueur porte (vu par toute la table) */
  look?: Look;
  /** Son pronostic pour la partie commencée à g (heure de départ) : premier BOUM (place), équipe gagnante */
  prono?: { g: number; b: number; w: number };
  /** Le premier BOUM que son téléphone a vu : la partie (g), celui qui l'a fait (s), le coup (v) */
  boum1?: { g: number; s: number; v: number };
}

interface HandNode {
  cards: Card[];
  received: Card;
  deal: number;
  /** Cartes déposées par celui qui joue Mains croisées ou Pickpocket, le temps que ce téléphone réponde */
  troc?: Card[];
  /** Les cartes qu'on vient de déposer chez l'autre : on les reprend s'il ne répond pas */
  colis?: Card[];
}

export type PublicState = Omit<GameState, 'hands' | 'deck'> & { handCounts: number[] };

interface RoomNode {
  meta: Meta;
  players: Record<string, PlayerInfo>;
  seats: string[];
  presence: Record<string, boolean>;
  state: PublicState | null;
  turnAt: number;
  /** t : la réaction ; k et a : il lance quelque chose à quelqu'un (src/app/lancers.ts) */
  emotes: Record<string, { t: string; at: number; k?: string; a?: number }>;
}

/** Visée d'un joueur : carte choisie, billes possibles (« s.i,s.i »), bille choisie, coup prêt (JSON, pour l'aperçu). */
export interface Aim { at?: number; card?: string; n?: string; pick?: string; m?: string; sp?: string }

const BOT = 'bot';
const COUNTDOWN_MS = 3400;
const TURN_MS = 30_000;
/** Une partie à ton rythme est gardée 30 jours après son dernier coup (une salle en direct : 7 jours). */
const SLOW_KEEP_MS = 30 * 86_400_000;

/** Salle périmée : 7 jours après sa création, ou 30 jours sans coup pour une partie à ton rythme. */
function expired(meta: Meta, turnAt = 0) {
  return meta.slow ? Math.max(meta.createdAt, turnAt) < Date.now() - SLOW_KEEP_MS : meta.createdAt < Date.now() - WEEK;
}
const turnAtOf = async (code: string) => Number((await get(node('rooms', code, 'turnAt'))).val()) || 0;
const BOT_THINK_MS = 850;
/** Mains croisées, Pickpocket : sans réponse du téléphone visé (il dort, ou son app est trop ancienne), l'échange s'annule. */
const REPONSE_MS = 10_000;
/** Ordre d'arrivée : le partenaire de l'hôte d'abord, puis les adversaires. */
const JOIN_ORDER: Record<4 | 6, number[]> = { 4: [0, 2, 1, 3], 6: [0, 3, 1, 4, 2, 5] };

/** Robot assis à une place : le personnage de la maquette de cette couleur. */
export function botProfile(n: 4 | 6, seat: number) {
  const c = SEAT_COLORS[n][seat];
  return DEMO_GUESTS.find((g) => g.color === c) ?? DEMO_GUESTS[seat % DEMO_GUESTS.length];
}

// ---------- État public <-> état complet ----------

function normMove(m: Move): Move {
  return m.kind === 'seven' ? { ...m, parts: list(m.parts) } : m;
}

/** Les Rebondissements tels que la table les voit. Un vieux téléphone a pu les perdre en route : la variante repart alors d'un paquet neuf. */
function normRebond(x: unknown, n: number, on: boolean): Rebond | '' {
  if (!on) return '';
  const r = x && typeof x === 'object' ? (x as Record<string, unknown>) : {}, vide = rebondNeuf(n);
  return {
    pile: [], tenus: arr<CarteRebond | '?' | ''>(r.tenus, n, () => ''), joue: arr(r.joue, vide.joue.length, () => false),
    effets: list<Rebond['effets'][number]>(r.effets).map((e) => ({ ...e, reste: list<number>(e.reste) })),
    double: (r.double as number) ?? -1, demande: (r.demande as Rebond['demande']) ?? '', evts: list<Rebond['evts'][number]>(r.evts),
  };
}

/** Le secret des Rebondissements, rangé avec la pioche (au même niveau de protection) : le paquet et la carte que tient chacun. */
export interface SecretRebond { pile: CarteRebond[]; tenus: (CarteRebond | '')[] }
export function lirePaquet(v: unknown, n: number): { pioche: Card[]; secret: SecretRebond | null } {
  const o = v as { pioche?: unknown; rebond?: { pile?: unknown; tenus?: unknown } } | null;
  if (!o || typeof o !== 'object' || !('pioche' in o || 'rebond' in o)) return { pioche: list<Card>(v), secret: null };
  return { pioche: list<Card>(o.pioche), secret: { pile: list<CarteRebond>(o.rebond?.pile), tenus: arr<CarteRebond | ''>(o.rebond?.tenus, n, () => '') } };
}
const secretDe = (st: GameState) => (st.rebond ? { pile: st.rebond.pile, tenus: st.rebond.tenus.map((c) => (c === '?' ? '' : c)) } : null);

export function normalizePublic(raw: Record<string, unknown>): PublicState {
  const n = raw.n as number;
  const lm = raw.lastMove as GameState['lastMove'] | undefined;
  return {
    n,
    variants: { ...DEFAULT_VARIANTS, ...(raw.variants as Variants) },
    pawns: arr(raw.pawns, n, () => [] as never).map((row) =>
      arr(row, 4, () => ({ p: -1, fresh: false })).map((p) => ({ p: p.p ?? -1, fresh: !!p.fresh }))),
    handCounts: arr(raw.handCounts, n, () => 0),
    dealNo: (raw.dealNo as number) ?? 0,
    dealer: (raw.dealer as number) ?? 0,
    turn: (raw.turn as number) ?? 0,
    phase: (raw.phase as GameState['phase']) ?? 'deal',
    exchange: arr(raw.exchange, n, () => ''),
    passed: arr(raw.passed, n, () => false),
    stuck: arr(raw.stuck, n, () => 0),
    stuckNow: arr(raw.stuckNow, n, () => false),
    winner: (raw.winner as number) ?? -1,
    log: list(raw.log),
    lastCard: (raw.lastCard as string) ?? '',
    lastCaptures: list(raw.lastCaptures),
    lastMove: lm && typeof lm === 'object' ? { seat: lm.seat, move: normMove(lm.move) } : '',
    stats: {
      captures: arr((raw.stats as Record<string, unknown> | undefined)?.captures, n, () => 0),
      exits: arr((raw.stats as Record<string, unknown> | undefined)?.exits, n, () => 0),
      // Firebase efface les objets vides : chaque place retrouve son compteur de cartes.
      cards: arr<Record<string, number> | null>((raw.stats as Record<string, unknown> | undefined)?.cards, n, () => ({})).map((c) => ({ ...(c ?? {}) })),
    },
    rebond: normRebond(raw.rebond, n, !!(raw.variants as Variants | undefined)?.rebondissements),
    startedAt: (raw.startedAt as number) ?? 0,
    v: (raw.v as number) ?? 0,
  };
}

export function toPublic(st: GameState): PublicState {
  const { hands, deck: _deck, ...rest } = st;
  // La table sait qui tient un Rebondissement, jamais lequel.
  return { ...rest, rebond: rest.rebond ? masquer(rest.rebond, -1) : '', handCounts: hands.map((h) => h.length) };
}

/** secret : le paquet et les cartes tenues, quand on joue ou qu'on distribue ; tenue : la sienne seulement, pour l'afficher. */
export function toFull(pub: PublicState, seat: number, cards: Card[], deck: Card[] = [], secret: SecretRebond | null = null, tenue: CarteRebond | '' = ''): GameState {
  const { handCounts, ...rest } = pub;
  const rebond = rest.rebond && { ...rest.rebond, pile: secret?.pile.slice() ?? [], tenus: rest.rebond.tenus.map((c, s) => (!c ? '' : secret ? secret.tenus[s] : (s === seat && tenue) || '?')) };
  return { ...rest, rebond, hands: handCounts.map((c, s) => (s === seat ? cards.slice() : Array(c).fill('?'))), deck };
}

/** Cartes jouables d'une main pour l'état courant (la carte reçue s'ajoute après l'échange). */
function cardsOf(h: HandNode | null, st: PublicState): Card[] {
  if (!h || h.deal !== st.dealNo) return [];
  return st.phase !== 'exchange' && h.received ? [...h.cards, h.received] : h.cards.slice();
}

const normHand = (v: Record<string, unknown> | null): HandNode | null =>
  v ? { cards: list<Card>(v.cards), received: (v.received as Card) ?? '', deal: (v.deal as number) ?? -1, troc: list<Card>(v.troc), colis: list<Card>(v.colis) } : null;

// ---------- Création, arrivée, nettoyage ----------

async function purge(code: string) {
  await update(ref(database()), {
    [`v2/rooms/${code}`]: null,
    [`v2/hands/${code}`]: null,
    [`v2/decks/${code}`]: null,
    [`v2/index/${code}`]: null,
  });
}

/** L'hôte supprime une salle et sa partie (cartes, paquet, index) ; elle quitte aussi sa liste « À ton rythme ». */
export async function deleteRoom(code: string) {
  const uid = await ensureAuth();
  await update(ref(database()), {
    [`v2/rooms/${code}`]: null,
    [`v2/hands/${code}`]: null,
    [`v2/decks/${code}`]: null,
    [`v2/index/${code}`]: null,
    [`v2/myGames/${uid}/${code}`]: null,
  });
}

/** Supprime quelques salles de plus de 7 jours (nettoyage au fil de l'eau). */
async function purgeExpired() {
  const snap = await get(query(node('index'), orderByValue(), endAt(Date.now() - WEEK), limitToFirst(10)));
  await Promise.all(Object.keys(snap.val() ?? {}).map((c) => purge(c).catch(() => undefined)));
}

function me(): PlayerInfo {
  const p = draftProfile();
  return { name: (p.nick || 'Toi').slice(0, 20), char: p.char, color: p.color, joinedAt: Date.now(), look: p.look ?? {} };
}

export class RoomSession implements Room {
  room: RoomNode | null = null;
  error = '';
  private hand: HandNode | null = null;
  private subs = new Set<() => void>();
  private offs: (() => void)[] = [];
  private handOff: (() => void) | null = null;
  private handSeat = -1;
  /** Sa carte Rebondissement (variante) : le seul morceau du secret que ce téléphone écoute. */
  private tenue: CarteRebond | '' = '';
  private tenueOff: (() => void) | null = null;
  private tenueCle = '';
  /** Version de l'état auquel ce téléphone a déjà répondu (Mains croisées, Pickpocket) */
  private repondu = -1;
  private guet = 0;
  private guetV = -1;
  private online_: OnlineGame | null = null;
  private startTimer = 0;
  private driveTimer = 0;
  private driving = false;
  private dealtV = -1;

  private constructor(readonly code: string, readonly uid: string) {}
  /** Écran de table : suit la salle sans place, sans présence, sans rien écrire. */
  private watcher = false;

  /** Écran de table (tablette au milieu de la table) : suit la salle sans y prendre de place ni apparaître comme joueur. */
  static async watch(code: string): Promise<RoomSession> {
    const uid = await ensureAuth();
    const meta = (await get(node('rooms', code, 'meta'))).val() as Meta | null;
    if (!meta || expired(meta, await turnAtOf(code))) throw new Error(`Aucune salle TOC-${code}. Vérifie le code.`);
    const s = new RoomSession(code, uid);
    s.watcher = true;
    await s.start();
    return s;
  }

  /**
   * La partie d'album déjà lancée par un membre, et qui attend encore ses joueurs : on s'y assoit au lieu d'en ouvrir une autre.
   * `codes` : les salles annoncées dans l'album, dans l'ordre des annonces ; `firstOnly` : la première, même si l'on est seul à la voir.
   */
  static async waitingFor(league: string, codes: string[], firstOnly = false): Promise<string | null> {
    const me = await ensureAuth();
    const found = await Promise.all([...new Set(codes)].map(async (c) => {
      const [m, p] = await Promise.all([get(node('rooms', c, 'meta')), get(node('rooms', c, 'presence'))]);
      const meta = m.val() as Meta | null, here = Object.values((p.val() ?? {}) as Record<string, boolean>).includes(true);
      // (Personne à table : celle qu'on a ouverte soi-même, ou qui vient de l'être, par quelqu'un parti envoyer un message.)
      return meta?.league === league && meta.status === 'waiting' && !expired(meta) && (here || meta.host === me || serverNow() - meta.createdAt < 10 * 60_000) ? { c, here } : null;
    }));
    // Celle où il y a du monde d'abord, sinon la première annoncée.
    return found.filter((x) => !!x).sort((a, b) => (firstOnly ? 0 : Number(b.here) - Number(a.here)))[0]?.c ?? null;
  }

  /** Crée une salle (l'appelant devient l'hôte, assis à la place 0). */
  static async create(n: 4 | 6, variants: Variants = DEFAULT_VARIANTS, opts?: RoomOptions, prive = false): Promise<RoomSession> {
    const uid = await ensureAuth();
    await purgeExpired().catch((e) => console.warn('nettoyage', e));
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = String(1000 + Math.floor(cryptoRng() * 9000));
      const metaRef = node('rooms', code, 'meta');
      const existing = (await get(metaRef)).val() as Meta | null;
      if (existing) {
        if (!expired(existing, await turnAtOf(code))) continue;
        await purge(code);
      }
      const meta: Meta = { host: uid, createdAt: Date.now(), n, status: 'waiting', variants };
      // Sur invitation (ou contre des robots) : jamais annoncée aux amis, même un instant.
      if (prive) meta.prive = true;
      if (opts) Object.assign(meta, { league: opts.league, title: opts.title, reserved: Object.fromEntries(opts.reserved.map((u, k) => [k, u])) });
      const res = await runTransaction(metaRef, (cur) => (cur ? undefined : meta));
      if (!res.committed) continue;
      await set(node('index', code), meta.createdAt);
      await set(node('rooms', code, 'players', uid), me());
      // Tournoi : l'hôte s'assoit à sa place du tournoi.
      await set(node('rooms', code, 'seats', Math.max(0, opts?.reserved.indexOf(uid) ?? 0)), uid);
      const s = new RoomSession(code, uid);
      await s.start();
      return s;
    }
    throw new Error('Impossible de trouver un code libre, réessaie.');
  }

  /**
   * Ouvre une salle pour finir une partie commencée sur un vrai plateau (src/app/reprise.ts). `place` : la couleur de celui qui
   * l'ouvre. Elle n'est pas annoncée : les joueurs sont autour de la table. Rend son code ; on y entre ensuite comme ailleurs.
   */
  static async ouvrirReprise(etat: GameState, variants: Variants, place: number): Promise<string> {
    const uid = await ensureAuth(), n = etat.n as 4 | 6;
    await purgeExpired().catch((e) => console.warn('nettoyage', e));
    for (let essai = 0; essai < 20; essai++) {
      const code = String(1000 + Math.floor(cryptoRng() * 9000)), metaRef = node('rooms', code, 'meta');
      const existing = (await get(metaRef)).val() as Meta | null;
      if (existing) {
        if (!expired(existing, await turnAtOf(code))) continue;
        await purge(code);
      }
      const meta: Meta = { host: uid, createdAt: Date.now(), n, status: 'waiting', variants, prive: true, reprise: JSON.stringify(toPublic(etat)) };
      if (!(await runTransaction(metaRef, (cur) => (cur ? undefined : meta))).committed) continue;
      await set(node('index', code), meta.createdAt);
      await set(node('rooms', code, 'players', uid), me());
      await set(node('rooms', code, 'seats', place), uid);
      // Les mains attendent chacune à leur place : seul celui qui s'y assoit lit la sienne.
      if (etat.phase === 'play') await update(ref(database()), new RoomSession(code, uid).handsUpdate(etat, [...Array(n).keys()]));
      return code;
    }
    throw new Error('Impossible de trouver un code libre, réessaie.');
  }

  /** S'assoit à une place libre tant que la partie n'a pas commencé, en quittant la sienne (reprise d'une vraie partie : sa couleur). */
  async choisirPlace(seat: number) {
    const r = this.room, avant = this.mySeat;
    if (!r || r.meta.status !== 'waiting' || r.seats[seat]) return;
    const res = await runTransaction(node('rooms', this.code, 'seats', seat), (cur) => (cur ? undefined : this.uid));
    if (res.committed && avant >= 0) await set(node('rooms', this.code, 'seats', avant), null);
  }

  /** Rejoint une salle existante ; prend une place libre si la partie n'a pas commencé. */
  static async join(code: string): Promise<RoomSession> {
    const uid = await ensureAuth();
    const meta = (await get(node('rooms', code, 'meta'))).val() as Meta | null;
    if (!meta || expired(meta, await turnAtOf(code))) throw new Error(`Aucune salle TOC-${code}. Vérifie le code.`);
    // Mise à jour (pas remplacement) : revenir dans la salle garde ses messages du chat de table.
    await update(node('rooms', code, 'players', uid), me());
    const seats = arr<string>((await get(node('rooms', code, 'seats'))).val(), meta.n, () => '');
    // Une vraie partie qu'on finit ici : chacun touche sa couleur, on ne l'assoit pas d'office.
    if (!seats.includes(uid) && meta.status === 'waiting' && !meta.reprise) {
      // Tournoi : chacun retrouve sa place (donc son duo) ; sinon, l'ordre d'arrivée habituel.
      const mine = Object.entries(meta.reserved ?? {}).find(([, u]) => u === uid);
      // Équipes fixes du tournoi : chaque membre a sa place ; un non-membre entre sans place (il ne prend celle de personne).
      const order = meta.reserved ? (mine ? [Number(mine[0])] : []) : JOIN_ORDER[meta.n];
      for (const k of order) {
        if (seats[k]) continue;
        const res = await runTransaction(node('rooms', code, 'seats', k), (cur) => (cur ? undefined : uid));
        if (res.committed) break;
      }
    }
    const s = new RoomSession(code, uid);
    await s.start();
    return s;
  }

  private async start() {
    // L'écran de table se signale par sa seule présence (sans place ni fiche de joueur) : les téléphones passent en manette.
    if (this.watcher) {
      const pres = node('rooms', this.code, 'presence', this.uid);
      this.offs.push(onValue(ref(database(), '.info/connected'), (s) => {
        if (s.val() === true) {
          onDisconnect(pres).remove();
          set(pres, true).catch(() => undefined);
        }
      }));
    } else {
      const presRef = node('rooms', this.code, 'presence', this.uid);
      this.offs.push(onValue(ref(database(), '.info/connected'), (s) => {
        if (s.val() === true) {
          onDisconnect(presRef).set(false);
          set(presRef, true);
        }
      }));
    }
    // Au retour dans l'app, et de temps en temps : le serveur est-il toujours là ? (« présent » lui est redit au passage)
    const lien = surveillerLien(() => set(node('rooms', this.code, 'presence', this.uid), true),
      () => toast('Connexion retrouvée : te revoilà dans la partie.', 2200));
    this.offs.push(lien.fin);
    await new Promise<void>((resolve) => {
      this.offs.push(onValue(node('rooms', this.code), (snap) => {
        lien.vu();
        const raw = snap.val();
        if (!raw?.meta) {
          const had = !!this.room;
          this.room = null;
          this.error = 'Cette salle n’existe plus.';
          // Supprimée pendant qu'on y était : l'app nous ramène à l'accueil (sans redessiner la salle vide).
          if (had && this.onGone) {
            this.onGone();
            resolve();
            return;
          }
        } else {
          const n = raw.meta.n as 4 | 6;
          this.room = {
            meta: { ...raw.meta, variants: { ...DEFAULT_VARIANTS, ...raw.meta.variants } },
            players: raw.players ?? {},
            seats: arr(raw.seats, n, () => ''),
            presence: raw.presence ?? {},
            state: raw.state ? normalizePublic(raw.state) : null,
            turnAt: raw.turnAt ?? 0,
            emotes: raw.emotes ?? {},
          };
        }
        this.watchHand();
        this.watchTenue();
        this.afterChange();
        resolve();
      }, (err) => {
        this.error = 'Accès refusé à la salle (' + err.message + ')';
        this.emit();
        resolve();
      }));
    });
  }

  /** Partie en cours où ce joueur est assis (pour « Reprendre » depuis l'accueil) ; null sinon. */
  static async resumable(code: string): Promise<{ host: boolean } | null> {
    const uid = await ensureAuth();
    const meta = (await get(node('rooms', code, 'meta'))).val() as Meta | null;
    // Une partie à ton rythme a sa propre liste sur l'accueil.
    if (!meta || meta.slow || meta.status !== 'playing' || expired(meta, await turnAtOf(code))) return null;
    const seats = arr<string>((await get(node('rooms', code, 'seats'))).val(), meta.n, () => '');
    const st = (await get(node('rooms', code, 'state', 'phase'))).val();
    return seats.includes(uid) && st !== 'over' ? { host: meta.host === uid } : null;
  }

  /** Appelé quand la salle disparaît pendant qu'on y est (supprimée par l'hôte, ou par soi). */
  onGone: (() => void) | null = null;
  private deleting = false;
  get deletedByMe() {
    return this.deleting;
  }

  /** L'hôte supprime la salle (et la partie) pour tout le monde. */
  async remove() {
    if (!this.isHost) throw new Error('Seul l’hôte peut supprimer la partie.');
    this.deleting = true;
    try {
      await deleteRoom(this.code);
    } catch (e) {
      this.deleting = false;
      throw e;
    }
  }

  /** Quitte la salle : libère la place si la partie n'a pas commencé. */
  quit() {
    const r = this.room;
    const seat = this.mySeat;
    // On arrête d'écouter d'abord : sinon l'écran se redessinerait une fois sans notre place.
    this.offs.forEach((f) => f());
    this.offs = [];
    this.handOff?.();
    this.handOff = null;
    this.tenueOff?.();
    this.tenueOff = null;
    this.subs.clear();
    clearTimeout(this.startTimer);
    clearTimeout(this.driveTimer);
    clearTimeout(this.guet);
    if (!this.watcher) setTable('');
    // Une partie à ton rythme garde ta place : tu reviens quand tu veux.
    if (r && r.meta.status === 'waiting' && seat >= 0 && !r.meta.slow) set(node('rooms', this.code, 'seats', seat), null).catch(() => undefined);
    if (this.watcher) {
      const pres = node('rooms', this.code, 'presence', this.uid);
      onDisconnect(pres).cancel().catch(() => undefined);
      if (r) set(pres, null).catch(() => undefined);
      return;
    }
    // La présence « absent » posée d'avance pour une coupure est annulée : une salle supprimée ne doit pas renaître.
    const pres = node('rooms', this.code, 'presence', this.uid);
    onDisconnect(pres).cancel().catch(() => undefined);
    if (r) set(pres, false).catch(() => undefined);
  }

  // ---------- Room (écran de la salle) ----------

  get mySeat() {
    return this.room ? this.room.seats.indexOf(this.uid) : -1;
  }
  get isHost() {
    return this.room?.meta.host === this.uid;
  }
  isOnline(uid: string) {
    return this.room?.presence[uid] === true;
  }

  snapshot(): RoomSnapshot {
    const r = this.room!;
    return {
      code: this.code,
      n: r.meta.n,
      seats: r.seats.map((uid, k): RoomPlayer | null => {
        if (!uid) return null;
        if (uid === BOT) return { ...botProfile(r.meta.n, k), host: false, bot: true, online: true };
        const p = r.players[uid];
        return { name: p?.name ?? '…', char: p?.char ?? 'tuque', color: p?.color ?? 'coral', host: uid === r.meta.host, online: this.isOnline(uid), look: p?.look };
      }),
      mySeat: this.mySeat,
      status: r.meta.status,
      title: r.meta.title,
      variants: r.meta.variants,
      slow: !!r.meta.slow,
      prive: !!r.meta.prive,
      reprise: !!r.meta.reprise,
      createdAt: r.meta.createdAt,
      league: r.meta.league,
      reserved: r.meta.reserved ? Array.from({ length: r.meta.n }, (_, k) => r.meta.reserved?.[k] ?? '') : undefined,
    };
  }

  subscribe(cb: () => void) {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }

  link() {
    return inviteLink(this.code);
  }

  setVariants(v: Variants) {
    const r = this.room;
    // Avant de lancer, ou entre deux parties (la revanche les prendra). Dans un album aussi : chaque épisode a ses règles.
    if (!r || !this.isHost || (r.meta.status !== 'waiting' && r.state?.phase !== 'over')) return;
    update(node('rooms', this.code, 'meta'), { variants: v }).catch((e) => toast('Règles non enregistrées : ' + e.message));
  }

  setSlow(on: boolean) {
    const r = this.room;
    if (!r || !this.isHost || r.meta.status !== 'waiting') return;
    update(ref(database()), {
      [`v2/rooms/${this.code}/meta/slow`]: on || null,
      [`v2/rooms/${this.code}/turnAt`]: serverTimestamp(),
      ...(on ? { [`v2/index/${this.code}`]: Date.now() + SLOW_KEEP_MS - WEEK } : {}),
    }).catch((e) => toast('Rythme non enregistré : ' + e.message));
  }

  /** L'hôte annonce sa table à la bande (d'office), ou la garde sur invitation. */
  setPrive(on: boolean) {
    const r = this.room;
    if (!r || !this.isHost || r.meta.status !== 'waiting') return;
    update(node('rooms', this.code, 'meta'), { prive: on || null }).catch((e) => toast('Réglage non enregistré : ' + e.message));
  }

  launch() {
    const r = this.room;
    if (!r || !this.isHost || r.meta.status !== 'waiting' || r.seats.some((x) => !x)) return;
    update(node('rooms', this.code, 'meta'), { status: 'countdown' }).catch((e) => toast('Lancement impossible : ' + e.message));
  }

  fillBots() {
    const r = this.room;
    // Tournoi : les places sont celles des membres (équipes fixes), pas de robots à leur place.
    if (!r || !this.isHost || r.meta.status !== 'waiting' || r.meta.league) return;
    const updates: Record<string, string> = {};
    r.seats.forEach((uid, k) => { if (!uid) updates[k] = BOT; });
    update(node('rooms', this.code, 'seats'), updates).catch((e) => toast('Impossible d’ajouter les robots : ' + e.message));
  }

  notifyLeague(to: string[]) {
    notifyPlayers(to, 'leagueGame', { code: this.code });
  }

  /** Reprend la place d'un joueur déconnecté (nouveau téléphone, autre navigateur…). */
  async takeSeat(seat: number) {
    const r = this.room!;
    const old = r.seats[seat];
    if (!old || old === BOT || this.isOnline(old)) return;
    await set(node('rooms', this.code, 'seats', seat), this.uid);
    const info = r.players[old];
    if (info) await update(node('rooms', this.code, 'players', this.uid), { ...me(), name: info.name, char: info.char, color: info.color });
  }

  /** L'écran de la salle se ferme : la session continue (elle sert la partie). */
  leave() {}

  /** Résout quand la partie a démarré (état écrit par l'hôte). */
  whenPlaying(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (this.room?.meta.status === 'playing' && this.room.state && this.mySeat >= 0) {
          off();
          resolve();
        }
      };
      const off = this.subscribe(check);
      check();
    });
  }

  /** Retient le partenaire humain de la partie, pour le chat d'équipe. */
  rememberPartner() {
    const r = this.room;
    if (!r || this.mySeat < 0) return;
    const uid = r.seats[partner(r.meta.n, this.mySeat)];
    const p = r.players[uid];
    if (uid && uid !== BOT && p) saveProfile({ ...draftProfile(), partner: { uid, name: p.name, char: p.char, color: p.color } });
  }

  /** La partie en ligne (une seule par session). */
  game(): OnlineGame {
    if (!this.online_) this.online_ = new OnlineGame(this);
    return this.online_;
  }

  // ---------- Écoute ----------

  private emit() {
    this.subs.forEach((cb) => cb());
    this.online_?.refresh();
  }

  private listed = false;
  /** Depuis quand chaque joueur assis est absent (heure du serveur), vu d'ici. */
  private absents = new Map<string, number>();

  private afterChange() {
    const r = this.room;
    for (const u of r?.seats ?? []) {
      if (!u || u === BOT || this.isOnline(u)) this.absents.delete(u);
      else if (!this.absents.has(u)) this.absents.set(u, serverNow());
    }
    // Partie à ton rythme : elle s'ajoute à ta liste de l'accueil (et la quitte si l'hôte repasse en direct).
    const slow = !!r?.meta.slow && this.mySeat >= 0;
    if (slow !== this.listed) {
      this.listed = slow;
      set(node('myGames', this.uid, this.code), slow || null).catch(() => undefined);
    }
    // Tant que la table attend du monde, la bande la voit (tables.ts).
    if (!this.watcher) setTable(r && r.meta.status === 'waiting' && this.mySeat >= 0 && !r.meta.prive && r.seats.some((u) => !u) ? this.code : '');
    // L'hôte écrit la partie à la fin du compte à rebours.
    if (r && this.isHost && r.meta.status === 'countdown' && !this.startTimer)
      this.startTimer = window.setTimeout(() => this.startGame().catch((e) => toast('Démarrage impossible : ' + e.message)), COUNTDOWN_MS);
    this.emit();
    this.repondreSiVise();
    this.guetter();
  }

  private watchHand() {
    const seat = this.mySeat;
    if (seat === this.handSeat) return;
    this.handOff?.();
    this.handOff = null;
    this.handSeat = seat;
    this.hand = null;
    if (seat < 0) return;
    this.handOff = onValue(node('hands', this.code, seat), (snap) => {
      this.hand = normHand(snap.val());
      this.emit();
      this.repondreSiVise();
    }, () => {
      // Lecture refusée : la place n'est pas encore confirmée par le serveur. On réessaie.
      this.handOff = null;
      this.handSeat = -1;
      setTimeout(() => this.watchHand(), 800);
    });
  }

  /** Variante Rebondissements : sa propre carte, rangée avec la pioche. */
  private watchTenue() {
    const seat = this.mySeat, cle = seat >= 0 && this.room?.meta.variants.rebondissements ? String(seat) : '';
    if (cle === this.tenueCle) return;
    this.tenueOff?.();
    this.tenueOff = null;
    this.tenueCle = cle;
    this.tenue = '';
    if (!cle) return;
    this.tenueOff = onValue(node('decks', this.code, 'rebond', 'tenus', seat), (snap) => {
      this.tenue = (snap.val() as CarteRebond) ?? '';
      this.emit();
    }, () => {
      this.tenueOff = null;
      this.tenueCle = '';
      setTimeout(() => this.watchTenue(), 800);
    });
  }
  myTenue() {
    return this.tenue;
  }

  myCards(): Card[] {
    const st = this.room?.state;
    return st ? cardsOf(this.hand, st) : [];
  }
  /** La main affichée correspond-elle à la donne en cours ? */
  handReady() {
    const st = this.room?.state;
    return !!st && (st.phase === 'deal' || st.phase === 'over' || this.mySeat < 0 || this.hand?.deal === st.dealNo);
  }

  // ---------- Écritures ----------

  private async write(next: GameState, extra: Record<string, unknown> = {}) {
    const r = this.room;
    const before = r?.state;
    await update(ref(database()), {
      [`v2/rooms/${this.code}/state`]: toPublic(next),
      [`v2/rooms/${this.code}/turnAt`]: serverTimestamp(),
      // À ton rythme : chaque coup repousse le nettoyage de la salle.
      ...(r?.meta.slow ? { [`v2/index/${this.code}`]: Date.now() + SLOW_KEEP_MS - WEEK } : {}),
      ...extra,
    });
    if (!r) return;
    // Le tour passe à un autre joueur humain, ou une donne commence (chacun donne une carte) :
    // ceux qui n'ont pas l'app sous les yeux sont prévenus par le service.
    const human = (k: number) => { const u = r.seats[k]; return u && u !== BOT && u !== this.uid ? u : ''; };
    const to = next.phase === 'play' && (before?.phase !== 'play' || before.turn !== next.turn) ? [human(next.turn)]
      : next.phase === 'exchange' && before?.phase !== 'exchange' ? r.seats.map((_, k) => human(k)) : [];
    if (to.some(Boolean)) notifyPlayers(to.filter(Boolean), 'turn', { code: this.code });
  }

  private handsUpdate(next: GameState, seats: number[]) {
    const out: Record<string, unknown> = {};
    for (const s of seats) out[`v2/hands/${this.code}/${s}`] = { cards: next.hands[s].filter((c) => c !== '?'), received: '', deal: next.dealNo };
    return out;
  }

  private async startGame() {
    const r = this.room;
    if (!r || r.meta.status !== 'countdown') return;
    // Une vraie partie qu'on finit ici : les billes, le tour et les mains sont déjà posés.
    const reprise = r.meta.reprise ? toFull(normalizePublic(JSON.parse(r.meta.reprise)), -1, []) : null;
    const fresh = reprise ? { ...reprise, variants: { ...r.meta.variants, rebondissements: false } } : newGame(r.meta.n, r.meta.variants, r.meta.n - 1);
    fresh.v = (r.state?.v ?? -1) + 1;
    fresh.startedAt = Date.now();
    const enCours = fresh.phase === 'play', dealt = enCours ? fresh : deal(fresh, cryptoRng);
    this.repondu = -1;
    await update(ref(database()), {
      [`v2/rooms/${this.code}/meta/status`]: 'playing',
      [`v2/rooms/${this.code}/state`]: toPublic(dealt),
      [`v2/rooms/${this.code}/turnAt`]: serverTimestamp(),
      ...(enCours ? {} : { [`v2/decks/${this.code}`]: this.paquetDe(dealt), ...this.handsUpdate(dealt, [...Array(r.meta.n).keys()]) }),
    });
  }

  /** Ce qu'on range dans decks/<code> : la pioche, et le secret des Rebondissements quand la variante est jouée. */
  private paquetDe(next: GameState) {
    const secret = secretDe(next);
    return secret ? { pioche: next.deck, rebond: secret } : next.deck;
  }
  /** Les mains de ces places, et le secret des Rebondissements s'il y en a un. */
  private apres(next: GameState, seats: number[]) {
    const secret = secretDe(next);
    return { ...this.handsUpdate(next, seats), ...(secret ? { [`v2/decks/${this.code}/rebond`]: secret } : {}) };
  }
  /** L'état complet pour faire jouer `seat` : avec la variante, on lit le paquet et les cartes tenues (un BOUM en fait piocher une, un Boomerang peut partir). */
  private async complet(st: PublicState, seat: number, cards: Card[]) {
    const secret = st.rebond ? lirePaquet((await get(node('decks', this.code))).val(), st.n).secret : null;
    return toFull(st, seat, cards, [], secret);
  }

  async play(m: Move) {
    const st = this.room!.state!;
    const seat = this.mySeat;
    const next = applyMove(st.rebond ? await this.complet(st, seat, this.myCards()) : toFull(st, seat, this.myCards()), m);
    await this.write(next, this.apres(next, [seat]));
  }

  // ---------- Rebondissements ----------

  /** La main de cette place se lit-elle d'ici ? (un robot, ou un joueur absent d'une partie en direct) */
  private lisible(seat: number) {
    const u = this.room!.seats[seat];
    return u === BOT || (!this.room!.meta.slow && !this.isOnline(u));
  }
  /** Peut-on échanger des cartes avec elle ? Présent, son téléphone répond ; absent d'une partie à ton rythme, personne ne peut ouvrir sa main. */
  joignable(seat: number) {
    return this.lisible(seat) || this.isOnline(this.room!.seats[seat]);
  }
  async rebondir(a: RebondAction) {
    const st = this.room!.state!, seat = this.mySeat;
    await this.rebondirPour(await this.complet(st, seat, this.myCards()), seat, a);
  }
  private async rebondirPour(full: GameState, seat: number, a: RebondAction) {
    if ((a.c !== 'mains' && a.c !== 'pickpocket') || a.a === undefined) {
      const next = jouerRebond(full, a, cryptoRng);
      return this.write(next, this.apres(next, [seat]));
    }
    if (this.lisible(a.a)) {
      const st = this.room!.state!, h = normHand((await get(node('hands', this.code, a.a))).val());
      full.hands[a.a] = cardsOf(h, st);
      const next = jouerRebond(full, a, cryptoRng);
      return this.write(next, this.apres(next, [seat, a.a]));
    }
    // Un joueur présent : sa main n'est lisible que par son téléphone. On y dépose nos cartes, il répond tout seul.
    const { st: next, colis } = demander(full, a);
    const mien = { cards: next.hands[seat].filter((c) => c !== '?'), received: '', deal: next.dealNo, colis };
    await this.write(next, { ...this.apres(next, []), [`v2/hands/${this.code}/${seat}`]: mien, [`v2/hands/${this.code}/${a.a}/troc`]: colis });
  }
  /**
   * Une question reste sans réponse : celui qui a joué la carte (ou le meneur, pour un robot ou un absent) débloque la partie.
   * Le joueur visé n'est plus là : on ouvre sa main. Il est là mais son téléphone ne répond pas : chacun garde ses cartes.
   */
  private guetter() {
    const st = this.room?.state, d = st?.rebond ? st.rebond.demande : '';
    if (!st || !d) { clearTimeout(this.guet); this.guetV = -1; return; }
    if (this.guetV === st.v) return;
    clearTimeout(this.guet);
    this.guetV = st.v;
    const v = st.v, agir = async () => {
      const now = this.room?.state;
      if (!now || now.v !== v || this.watcher) return;
      if (d.par === this.mySeat || (this.isDriver() && this.automated(d.par))) {
        const main = async (s: number) => (s === this.mySeat ? this.hand : normHand((await get(node('hands', this.code, s))).val()));
        try {
          const lui = this.lisible(d.a) ? await main(d.a) : null;
          if (lui) return await this.repondrePour(lui);
          const moi = await main(d.par);
          if (moi && now.rebond) {
            await this.write(toFull({ ...now, rebond: { ...now.rebond, demande: '' }, v: v + 1 }, -1, []), {
              [`v2/hands/${this.code}/${d.par}`]: { cards: [...cardsOf(moi, now), ...(moi.colis ?? [])], received: '', deal: now.dealNo },
              [`v2/hands/${this.code}/${d.a}/troc`]: null,
            });
            if (d.par === this.mySeat) toast('Son téléphone n’a pas répondu : chacun garde ses cartes.', 3200);
            return;
          }
        } catch (e) { console.warn('échange de cartes', e); }
      }
      this.guet = window.setTimeout(() => void agir(), REPONSE_MS / 2);
    };
    this.guet = window.setTimeout(() => void agir(), REPONSE_MS);
  }
  /** Ce téléphone est visé par Mains croisées ou Pickpocket : il ouvre sa main et répond, sans rien demander à son joueur. */
  private repondreSiVise() {
    const st = this.room?.state, d = st?.rebond ? st.rebond.demande : '';
    if (!st || !d || d.a !== this.mySeat || this.repondu === st.v || !this.hand?.troc?.length) return;
    this.repondu = st.v;
    this.repondrePour(this.hand).catch((e) => {
      console.warn('échange de cartes', e);
      // Refusée (réseau) : on retente si la question est toujours posée.
      setTimeout(() => { if (this.repondu === st.v) this.repondu = -1; this.repondreSiVise(); }, 900);
    });
  }
  private async repondrePour(h: HandNode) {
    const st = this.room!.state!, d = st.rebond ? st.rebond.demande : '';
    if (!d || !st.rebond) return;
    const r = repondre(cardsOf(h, st), d.c, h.troc ?? [], cryptoRng);
    const next = toFull({ ...st, rebond: { ...st.rebond, demande: '' }, v: st.v + 1 }, -1, []);
    await this.write(next, {
      [`v2/hands/${this.code}/${d.a}`]: { cards: r.main, received: '', deal: st.dealNo },
      // La carte prise arrive par la même boîte que celle du partenaire ; une main entière remplace la sienne.
      ...(d.c === 'mains' ? { [`v2/hands/${this.code}/${d.par}/cards`]: r.rendues } : { [`v2/hands/${this.code}/${d.par}/received`]: r.rendues[0] }),
    });
  }

  async give(card: Card) {
    await this.giveFor(this.mySeat, card, this.hand);
  }

  private async giveFor(seat: number, card: Card, h: HandNode | null) {
    const st = this.room!.state!;
    const cards = h?.deal === st.dealNo ? h.cards : [];
    const next = giveCard(toFull(st, seat, cards), seat, card);
    next.exchange = next.exchange.map((c) => (c ? '?' : ''));
    await this.write(next, {
      [`v2/hands/${this.code}/${seat}/cards`]: cards.filter((c) => c !== card),
      [`v2/hands/${this.code}/${partner(st.n, seat)}/received`]: card,
    });
  }

  async rematch() {
    const st = this.room?.state;
    if (!st || st.phase !== 'over') return;
    // Les règles de la salle : l'hôte a pu en changer depuis la fin de la partie.
    const next = rematch({ ...toFull(st, -1, []), variants: this.room!.meta.variants });
    next.startedAt = Date.now();
    await this.write(next);
  }

  /** Chat de table : le message est rangé dans sa fiche de joueur de la salle. */
  async say(t: string) {
    await push(node('rooms', this.code, 'players', this.uid, 'msgs'), { t: t.slice(0, 140), at: serverTimestamp() });
  }

  async emote(t: string, jet: Jet) {
    if (this.mySeat < 0) return;
    await set(node('rooms', this.code, 'emotes', this.mySeat), { t, at: serverTimestamp(), ...jet });
  }

  // ---------- Meneur : distribution, robots, joueurs absents ----------

  /** L'hôte s'il est connecté et assis, sinon le premier joueur connecté. */
  private isDriver() {
    const r = this.room;
    if (!r) return false;
    const humans = r.seats.filter((u) => u && u !== BOT && this.isOnline(u));
    const driver = humans.includes(r.meta.host) ? r.meta.host : humans[0];
    return driver === this.uid;
  }

  /** La place est jouée par le meneur : un robot, ou un joueur déconnecté (sauf à ton rythme : on l'attend). */
  private automated(seat: number) {
    const uid = this.room!.seats[seat];
    return uid === BOT || (!this.room!.meta.slow && !this.isOnline(uid));
  }

  /**
   * Combien de temps attendre encore un joueur absent avant de jouer pour lui. Les 30 s partent de son départ, pas du début
   * de son tour : un téléphone verrouillé un instant, après une longue réflexion, ne doit pas se faire voler son coup.
   */
  private patience(seat: number) {
    const r = this.room!;
    return Math.max(0, Math.max(r.turnAt, this.absents.get(r.seats[seat]) ?? 0) + TURN_MS - serverNow());
  }

  /** Appelé quand l'écran a fini d'animer : le meneur fait avancer la partie si besoin. */
  drive() {
    clearTimeout(this.driveTimer);
    const r = this.room;
    const st = r?.state;
    if (!r || !st || r.meta.status !== 'playing' || this.driving || !this.isDriver()) return;
    const run = (f: () => Promise<void>) => {
      this.driving = true;
      f().catch((e) => console.warn('meneur', e)).finally(() => {
        this.driving = false;
        // L'écran a pu finir d'animer pendant l'écriture (et être ignoré) : on relance si besoin.
        if (this.online_?.isIdle) this.drive();
      });
    };
    if (st.phase === 'deal') {
      if (this.dealtV === st.v) return;
      this.dealtV = st.v;
      return run(async () => {
        const { pioche, secret } = lirePaquet((await get(node('decks', this.code))).val(), st.n);
        // Une nouvelle partie (revanche) repart d'un paquet de Rebondissements neuf.
        const full = toFull(st, -1, [], pioche, st.rebond && st.dealNo ? secret : null);
        full.hands = full.hands.map(() => []);
        const next = deal(full, cryptoRng);
        await this.write(next, { [`v2/decks/${this.code}`]: this.paquetDe(next), ...this.handsUpdate(next, [...Array(st.n).keys()]) });
      });
    }
    if (st.phase === 'exchange') {
      // Les robots donnent tout de suite ; un joueur absent a le temps de revenir choisir sa carte.
      const robots = st.exchange.findIndex((c, k) => !c && r.seats[k] === BOT);
      const seat = robots >= 0 ? robots : st.exchange.findIndex((c, k) => !c && this.automated(k));
      if (seat < 0) return;
      const reste = r.seats[seat] === BOT ? 0 : this.patience(seat);
      if (reste) {
        this.driveTimer = window.setTimeout(() => this.drive(), reste);
        return;
      }
      return run(async () => {
        const h = normHand((await get(node('hands', this.code, seat))).val());
        const full = toFull(st, seat, h?.deal === st.dealNo ? h.cards : []);
        if (!full.hands[seat].length) return;
        await this.giveFor(seat, botGift(full, seat), h);
      });
    }
    // Mains croisées, Pickpocket : on attend la réponse du téléphone visé (voir guetter).
    if (st.rebond && st.rebond.demande) return;
    if (st.phase !== 'play' || !this.automated(st.turn)) return;
    // Un robot réfléchit un peu ; un joueur absent (app fermée, réseau perdu) garde 30 s pour revenir. Un joueur présent n'a pas de chrono.
    const wait = r.seats[st.turn] === BOT ? BOT_THINK_MS : this.patience(st.turn);
    const v = st.v;
    this.driveTimer = window.setTimeout(() => {
      const now = this.room?.state;
      if (!now || now.v !== v || !this.isDriver()) return;
      run(async () => {
        const seat = now.turn;
        const h = normHand((await get(node('hands', this.code, seat))).val());
        const full = now.rebond ? await this.complet(now, seat, cardsOf(h, now)) : toFull(now, seat, cardsOf(h, now));
        // Un robot joue aussi ses Rebondissements ; un joueur absent garde le sien pour son retour.
        const a = now.rebond && this.room!.seats[seat] === BOT ? botRebond(full, cryptoRng) : null;
        if (a && (a.a === undefined || this.joignable(a.a))) return this.rebondirPour(full, seat, a);
        const next = applyMove(full, botMove(full, cryptoRng));
        await this.write(next, this.apres(next, [seat]));
      });
    }, wait);
  }
}

/** Partie en ligne vue par l'écran du plateau. */
export class OnlineGame implements GameSource {
  readonly local = false;
  get slow() {
    return !!this.s.room?.meta.slow;
  }
  get canDelete() {
    return this.s.isHost;
  }
  deleteGame() {
    return this.s.remove();
  }
  state: GameState;
  private subs = new Set<(prev: GameState, reset: boolean) => void>();
  private emoteSubs = new Set<(seat: number, t: string, jet: Jet | null) => void>();
  private seenEmote: Record<string, number> = {};
  private chatSubs = new Set<(lines: TableMsg[], fresh: TableMsg[]) => void>();
  private seenChat = 0;
  private chatKey = '';
  /** L'écran a fini d'animer le dernier état reçu. */
  private idle = false;
  get isIdle() {
    return this.idle;
  }

  /** Partie d'album : son nom et le numéro de l'épisode, pour la planche de fin. */
  album?: { title: string; episode?: number };

  constructor(private s: RoomSession) {
    this.state = this.view();
    const meta = s.room?.meta;
    if (meta?.league && meta.title) {
      const album: { title: string; episode?: number } = { title: meta.title };
      this.album = album;
      // L'épisode en cours : une fois la partie finie, elle est déjà comptée dans l'album.
      const over = this.state.phase === 'over';
      getLeagueOnce(meta.league).then((l) => { if (l) album.episode = l.games.length + (over ? 0 : 1); }).catch(() => undefined);
    }
    for (const [k, e] of Object.entries(s.room?.emotes ?? {})) this.seenEmote[k] = e.at;
    const lines = this.chatLines;
    this.chatKey = lines.map((m) => m.id).join();
    this.seenChat = Math.max(0, ...lines.map((m) => m.at));
  }

  /** Tous les messages du chat de table, du plus ancien au plus récent. */
  get chatLines(): TableMsg[] {
    const r = this.s.room;
    if (!r) return [];
    const out: TableMsg[] = [];
    for (const [uid, p] of Object.entries(r.players)) {
      for (const [id, m] of Object.entries(p?.msgs ?? {})) {
        if (typeof m?.t === 'string') out.push({ id, seat: r.seats.indexOf(uid), name: p.name, t: m.t, at: Number(m.at) || 0, mine: uid === this.s.uid });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  get code() {
    return this.s.code;
  }
  get mySeat() {
    return this.s.mySeat;
  }
  get players(): SeatPlayer[] {
    const snap = this.s.snapshot();
    return snap.seats.map((p, k) => ({
      name: p?.name ?? '…', char: p?.char ?? 'tuque', color: p?.color ?? 'coral',
      bot: !!p?.bot, online: k === snap.mySeat || !!p?.online, look: p?.look,
    }));
  }

  private view(): GameState {
    return toFull(this.s.room!.state!, this.s.mySeat, this.s.myCards(), [], null, this.s.myTenue());
  }

  /** Nouvel état ou nouvelle main reçue : on prévient l'écran (une fois la main de la donne arrivée). */
  refresh() {
    const r = this.s.room;
    this.tryRematch();
    if (r) for (const [k, e] of Object.entries(r.emotes)) {
      if (e.at > (this.seenEmote[k] ?? 0)) {
        this.seenEmote[k] = e.at;
        if (Number(k) !== this.s.mySeat) this.emoteSubs.forEach((cb) => cb(Number(k), e.t, lireJet(e, Number(k), this.state.n)));
      }
    }
    const lines = this.chatLines, key = lines.map((m) => m.id).join();
    if (key !== this.chatKey) {
      this.chatKey = key;
      const fresh = lines.filter((m) => !m.mine && m.at > this.seenChat);
      this.seenChat = Math.max(this.seenChat, ...lines.map((m) => m.at));
      this.chatSubs.forEach((cb) => cb(lines, fresh));
    }
    if (!r?.state || !this.s.handReady()) return;
    const next = this.view();
    const prev = this.state;
    const pareil = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (next.v === prev.v && next.turn === prev.turn && pareil(next.hands[this.mySeat], prev.hands[this.mySeat]) && pareil(next.exchange, prev.exchange) && pareil(next.rebond, prev.rebond)) {
      // Rien de neuf à animer (ex. un joueur s'est déconnecté) : le meneur peut devoir agir.
      if (this.idle) this.s.drive();
      return;
    }
    this.idle = false;
    this.state = next;
    this.noterBoum(prev, next);
    // Un coup refusé par le serveur (quelqu'un a joué avant) ramène en arrière : on se recale, sans rejouer d'animation.
    const reset = (prev.phase === 'over' && next.phase !== 'over') || next.v < prev.v;
    // Fin de partie : XP, jetons et points de classement (une fois par partie).
    if (next.phase === 'over' && prev.phase !== 'over' && this.mySeat >= 0) {
      void awardGame(`${this.code}:${next.v}`, teamOf(next.n, this.mySeat) === next.winner);
      const mate = this.s.room?.seats[partner(next.n, this.mySeat)] ?? '';
      void recordPlayerStats(`${this.code}:${next.v}`, {
        won: teamOf(next.n, this.mySeat) === next.winner,
        captures: next.stats.captures[this.mySeat] ?? 0, exits: next.stats.exits[this.mySeat] ?? 0,
        cards: next.stats.cards[this.mySeat] ?? {}, partner: mate && mate !== BOT ? mate : '',
      }).catch((e) => console.warn('fiche', e));
    }
    // Partie d'un tournoi : la victoire de l'équipe s'ajoute au score du tournoi (une seule fois).
    const league = this.s.room?.meta.league;
    if (league && next.phase === 'over' && prev.phase !== 'over')
      void recordLeagueGame(league, `${this.code}-${next.v}`, next.winner, {
        variants: next.variants, duration: next.startedAt ? Date.now() - next.startedAt : 0, captures: next.stats.captures, exits: next.stats.exits,
      }).catch((e) => console.warn('tournoi', e));
    this.subs.forEach((cb) => cb(prev, reset));
  }

  subscribe(cb: (prev: GameState, reset: boolean) => void) {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  }
  onEmote(cb: (seat: number, t: string, jet: Jet | null) => void) {
    this.emoteSubs.add(cb);
    return () => this.emoteSubs.delete(cb);
  }
  onChat(cb: (lines: TableMsg[], fresh: TableMsg[]) => void) {
    this.chatSubs.add(cb);
    cb(this.chatLines, []);
    return () => this.chatSubs.delete(cb);
  }

  play(m: Move) {
    this.s.play(m).catch(() => toast('Le coup n’a pas passé (quelqu’un a joué en même temps ?). Réessaie.', 2600));
  }
  rebondir(a: RebondAction) {
    this.s.rebondir(a).catch(() => toast('Ta carte n’a pas pu être jouée. Réessaie.', 2600));
  }
  joignable(seat: number) {
    return this.s.joignable(seat);
  }
  give(card: string) {
    // Pendant l'échange, tout le monde donne en même temps : si un autre don passe avant le nôtre,
    // Firebase refuse le nôtre (version déjà prise). On redonne la même carte sur l'état à jour.
    const attempt = (left: number): Promise<void> => this.s.give(card).catch(async (e) => {
      const st = this.s.room?.state;
      const stillToGive = st?.phase === 'exchange' && !st.exchange[this.mySeat];
      if (left <= 0 || !stillToGive) throw e;
      await new Promise((r) => setTimeout(r, 250 + Math.random() * 350));
      return attempt(left - 1);
    });
    attempt(4).catch(() => toast('La carte n’a pas pu être donnée. Réessaie.', 2600));
  }
  jeter(k: Lancer, a: number) {
    this.s.emote(texteJet(k, this.players[a].name), { k, a }).catch(() => undefined);
  }

  // ---------- Pronostics ----------
  // Tout est dans les fiches des joueurs de la salle : chaque téléphone y range son vote, et le premier BOUM qu'il a vu.
  private get fiches() {
    const r = this.s.room;
    return (r?.seats ?? []).map((u, seat) => ({ seat, u, p: u && u !== BOT ? r!.players[u] : undefined }));
  }
  readonly pronos: Pronostics = (() => {
    const jeu = this, g = () => jeu.state.startedAt;
    return {
      pose: '',
      get cle() { return String(g()); },
      votes: () => jeu.fiches.flatMap<Vote>(({ seat, u, p }) => {
        if (u === BOT) return [{ seat, bot: true, ...pronoRobot(String(g()), seat, jeu.state.n) }];
        const v = p?.prono?.g === g() ? lireProno(p.prono, jeu.state.n) : null;
        return v ? [{ seat, bot: false, ...v }] : [];
      }),
      voter: (p) => {
        if (jeu.mySeat < 0) return;
        set(node('rooms', jeu.s.code, 'players', jeu.s.uid, 'prono'), { g: g(), b: p.b, w: p.w }).catch(() => toast('Ton pronostic n’est pas passé.', 2400));
      },
      // Plusieurs téléphones l'ont noté : le coup le plus ancien fait foi (celui d'un téléphone qui en a sauté vient après).
      premier: () => {
        const vus = jeu.fiches.flatMap(({ p }) => (p?.boum1 && p.boum1.g === g() && Number.isInteger(p.boum1.s) && p.boum1.s >= 0 && p.boum1.s < jeu.state.n ? [p.boum1] : []));
        return vus.length ? vus.reduce((a, b) => (b.v < a.v ? b : a)).s : null;
      },
    };
  })();
  private noterBoum(prev: GameState, next: GameState) {
    if (this.mySeat < 0 || next.startedAt !== prev.startedAt) return;
    const s = premierBoum(prev, next);
    if (s !== null) set(node('rooms', this.code, 'players', this.s.uid, 'boum1'), { g: next.startedAt, s, v: next.v }).catch(() => undefined);
  }
  chat(t: string) {
    this.s.say(t).catch(() => toast('Message non envoyé. Réessaie.', 2400));
  }
  settled() {
    this.idle = true;
    this.s.drive();
  }
  /** Une tablette sert de plateau dans cette salle (écran de table) : le téléphone peut passer en manette. */
  get tableOn() {
    const r = this.s.room;
    // Un appareil présent dans la salle sans place ni fiche de joueur : c'est un écran de table.
    return !!r && Object.entries(r.presence).some(([u, on]) => on === true && !r.seats.includes(u) && !r.players[u]);
  }
  /** Ce que chaque place prépare, affiché par l'écran de table. */
  get aims(): Record<string, Aim> {
    const r = this.s.room, out: Record<string, Aim> = {};
    r?.seats.forEach((u, k) => { const a = r.players[u]?.aim; if (a) out[k] = a; });
    return out;
  }
  setAim(a: Aim | null) {
    if (this.s.mySeat < 0) return;
    // Rangée dans sa fiche de joueur de la salle (que chacun peut déjà écrire) : pas de règle de base en plus.
    set(node('rooms', this.code, 'players', this.s.uid, 'aim'), a ? { ...a, at: serverTimestamp() } : null).catch(() => undefined);
  }
  onRoom(cb: () => void) {
    return this.s.subscribe(cb);
  }
  restartDeal() {}
  rematch() {
    this.s.rematch().catch(() => undefined);
  }
  /** Les règles de la revanche : l'hôte les choisit, les autres les voient. */
  nextRules() {
    const snap = this.s.snapshot();
    return { variants: snap.variants, mine: this.s.isHost, host: snap.seats.find((p) => p?.host)?.name ?? 'L’hôte' };
  }
  setNextRules(v: Variants) {
    this.s.setVariants(v);
  }
  /** Revanche : chaque joueur (hors robots) dit oui, dans sa fiche de la salle. */
  rematchVotes(): RematchVote[] {
    const r = this.s.room, v = r?.state?.v;
    if (!r || v === undefined) return [];
    return r.seats.flatMap((u, seat) => (u && u !== BOT
      ? [{ seat, name: r.players[u]?.name ?? '…', ok: r.players[u]?.rematch === v, me: u === this.s.uid }] : []));
  }
  voteRematch() {
    const st = this.s.room?.state;
    if (!st || st.phase !== 'over' || this.mySeat < 0) return;
    set(node('rooms', this.code, 'players', this.s.uid, 'rematch'), st.v)
      .then(() => this.tryRematch())
      .catch(() => toast('Ta réponse n’est pas passée. Réessaie.', 2400));
  }
  /** Tout le monde est d'accord : la nouvelle partie part (un seul envoi passe, la version de l'état fait foi). */
  private tryRematch() {
    const votes = this.rematchVotes();
    if (this.s.room?.state?.phase === 'over' && votes.length && votes.every((x) => x.ok)) this.s.rematch().catch(() => undefined);
  }
  leave() {}
}
