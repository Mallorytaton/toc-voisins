// Les tables ouvertes de ta bande : qui attend des joueurs en ce moment, et combien de places il reste. Chaque joueur assis
// dans une salle qui attend l'annonce dans sa présence (status/<uid>/table, voir social.ts) ; les parties d'album sont aussi
// notées dans l'album. Ici, on rassemble ces codes et on suit chaque salle : seulement sa fiche et ses places, jamais la partie.
import { onValue } from 'firebase/database';
import { DEFAULT_VARIANTS, type Variants } from '../engine';
import type { CharId, ColorName } from '../ui/kit/data';
import { arr, node, serverNow } from './firebase';
import { type League, watchMyLeagues } from './league';
import { type FriendView, currentUid, watchFriends } from './social';

export interface Convive { uid: string; name: string; char: CharId; color: ColorName }
export interface OpenTable {
  code: string;
  n: 4 | 6;
  /** Celui qui l'a ouverte */
  host: Convive;
  /** Les joueurs assis (sans les robots), l'hôte d'abord */
  players: Convive[];
  /** Places encore libres */
  free: number;
  variants: Variants;
  createdAt: number;
  slow: boolean;
  /** Partie d'album : son code et son nom */
  league?: string;
  title?: string;
  /** waiting : on peut s'y asseoir ; playing : partie d'album commencée, où ta place t'attend */
  status: 'waiting' | 'playing';
  /** Personne n'a l'app ouverte à cette table pour l'instant (l'hôte est parti envoyer le lien, par exemple) */
  away: boolean;
}

/** Ce qu'on lit d'une salle. */
export interface RoomBits {
  meta?: { host: string; createdAt: number; n: number; status: string; title?: string; league?: string; slow?: boolean; prive?: boolean; reserved?: unknown; variants?: Partial<Variants> } | null;
  seats?: unknown;
  players?: Record<string, { name?: string; char?: CharId; color?: ColorName }> | null;
  presence?: Record<string, boolean> | null;
  phase?: string | null;
}

const BOT = 'bot';
const WEEK = 7 * 86_400_000;

/** La table telle que ce joueur peut la rejoindre ; null si elle n'est pas pour lui (complète, lancée, privée, réservée à d'autres). */
export function tableFrom(code: string, r: RoomBits, me: string, now: number): OpenTable | null {
  const m = r.meta;
  if (!m || (!m.slow && m.createdAt < now - WEEK)) return null;
  const n = m.n === 6 ? 6 : 4;
  const seats = arr<string>(r.seats, n, () => ''), seated = seats.includes(me);
  const who = (uid: string): Convive => ({ uid, name: r.players?.[uid]?.name ?? '…', char: r.players?.[uid]?.char ?? 'tuque', color: r.players?.[uid]?.color ?? 'coral' });
  const humans = [...new Set(seats.filter((u) => u && u !== BOT))].sort((a, b) => Number(b === m.host) - Number(a === m.host));
  const reserved = m.reserved ? arr<string>(m.reserved, n, () => '') : null;
  const base = {
    code, n, host: who(m.host), players: humans.map(who), free: seats.filter((u) => !u).length, variants: { ...DEFAULT_VARIANTS, ...m.variants },
    createdAt: m.createdAt, slow: !!m.slow, league: m.league, title: m.title, away: !humans.some((u) => r.presence?.[u] === true),
  } as const;
  if (m.status === 'playing') return seated && !!m.league && !m.slow && !!r.phase && r.phase !== 'over' ? { ...base, status: 'playing' } : null;
  if (m.status !== 'waiting' || !humans.length) return null;
  // Places fixes d'un album : celle de ce joueur, et elle seule.
  if (reserved ? !reserved.includes(me) : (!base.free && !seated) || (m.prive && !seated)) return null;
  return { ...base, status: 'waiting' };
}

type Ranked = Pick<OpenTable, 'players' | 'createdAt' | 'code' | 'away'>;
/** La table où quelqu'un attend d'abord, puis celle où il y a le plus de monde, puis la première ouverte. Tous les téléphones les rangent pareil. */
export const tableOrder = (a: Ranked, b: Ranked) =>
  Number(a.away) - Number(b.away) || b.players.length - a.players.length || a.createdAt - b.createdAt || a.code.localeCompare(b.code);

// ---------- En direct, pour toute l'app ----------

let tables: OpenTable[] = [];
let ready = false;
const subs = new Set<(list: OpenTable[]) => void>();
const rooms = new Map<string, { bits: RoomBits; stop: () => void }>();

/** Les tables que tu peux rejoindre maintenant (celles où l'on attend des joueurs, et les parties d'album où ta place t'attend). */
export const openTables = () => tables;
/** Celles où tu n'es pas encore assis : à te proposer. */
export const toJoin = (list: OpenTable[]) => list.filter((t) => t.status === 'waiting' && !t.players.some((p) => p.uid === currentUid()));
export const tablesToJoin = () => toJoin(tables);

/** Les tables qu'on a vues et laissées pour en ouvrir une autre : on n'insiste pas. */
const declined = new Set<string>();
export const declineTables = () => tablesToJoin().forEach((t) => declined.add(t.code));
export const isDeclined = (code: string) => declined.has(code);

export function onTables(cb: (list: OpenTable[]) => void): () => void {
  subs.add(cb);
  return () => { subs.delete(cb); };
}

/** Les tables, une fois la base entendue (au plus `ms` d'attente : sans réponse, on fait sans). */
export function whenTables(ms = 1500): Promise<OpenTable[]> {
  if (ready || !started) return Promise.resolve(tables);
  return new Promise((ok) => {
    const end = () => { clearTimeout(timer); off(); ok(tables); };
    const timer = window.setTimeout(end, ms), off = onTables(() => { if (ready) end(); });
  });
}

function emit() {
  const me = currentUid(), now = serverNow();
  const next = [...rooms].flatMap(([code, r]) => tableFrom(code, r.bits, me, now) ?? [])
    // (Dans un album, c'est toi qu'on attend, à ta place : cette table passe avant les autres.)
    .sort((a, b) => Number(a.away) - Number(b.away) || Number(!!b.league) - Number(!!a.league) || tableOrder(a, b));
  const wasReady = ready;
  ready = heard.friends && heard.leagues && [...rooms.values()].every((r) => r.bits.meta !== undefined && (r.bits.meta === null || r.bits.meta.status !== 'waiting' || (r.bits.seats !== undefined && r.bits.players !== undefined)));
  if (wasReady === ready && JSON.stringify(next) === JSON.stringify(tables)) return;
  tables = next;
  subs.forEach((cb) => cb(tables));
}

/** Suit une salle : sa fiche d'abord ; ses places tant qu'elle attend ; la fin de la partie si c'est celle d'un album. */
function follow(code: string) {
  const bits: RoomBits = {}, offs = new Map<keyof RoomBits, () => void>();
  const listen = (k: keyof RoomBits, path: string, on: boolean) => {
    if (on === offs.has(k)) return;
    if (!on) { offs.get(k)!(); offs.delete(k); return; }
    offs.set(k, onValue(node('rooms', code, ...path.split('/')), (s) => { (bits as Record<string, unknown>)[k] = s.val(); if (k === 'meta') sync(); emit(); }, () => { (bits as Record<string, unknown>)[k] = null; emit(); }));
  };
  const sync = () => {
    const waiting = bits.meta?.status === 'waiting', album = bits.meta?.status === 'playing' && !!bits.meta.league;
    // (Les fiches des joueurs portent le chat de la table : on ne les écoute plus une fois la partie lancée.)
    listen('seats', 'seats', waiting || album);
    listen('players', 'players', waiting);
    listen('presence', 'presence', waiting);
    listen('phase', 'state/phase', album);
  };
  rooms.set(code, { bits, stop: () => offs.forEach((f) => f()) });
  listen('meta', 'meta', true);
}

/** Tes albums complets, où tu as ta place : une partie s'y lance pour leurs seuls membres. */
let albums: League[] = [];
export const myAlbums = () => albums;
let friends = 0;
/** Combien d'amis seraient prévenus d'une table ouverte à tous. */
export const friendCount = () => friends;

const heard = { friends: false, leagues: false };
const codes = { friends: [] as string[], leagues: [] as string[] };
function retune() {
  const want = new Set([...codes.friends, ...codes.leagues]);
  for (const [c, r] of rooms) if (!want.has(c)) { r.stop(); rooms.delete(c); }
  for (const c of want) if (!rooms.has(c)) follow(c);
  emit();
}

/** Une partie lancée par un membre d'un album est proposée aux autres pendant deux heures. */
const LIVE_MS = 2 * 3_600_000;
let started = false;
/** Lancé une fois, dès que le joueur est connecté (main.ts). */
export function startTables() {
  if (started) return;
  started = true;
  watchFriends((all: FriendView[]) => { heard.friends = true; friends = all.length; codes.friends = all.flatMap((f) => (f.table ? [f.table] : [])); retune(); });
  watchMyLeagues((all: League[]) => {
    heard.leagues = true;
    albums = all.filter((l) => l.seats.every(Boolean) && l.seats.includes(currentUid()));
    codes.leagues = all.flatMap((l) => Object.values(l.members).flatMap((m) => (m.room?.code && serverNow() - (m.room.at ?? 0) < LIVE_MS ? [m.room.code] : [])));
    retune();
  });
  // Une table dont tout le monde est parti cesse d'être proposée au bout d'un moment, même si rien ne bouge dans la base.
  setInterval(emit, 60_000);
}
