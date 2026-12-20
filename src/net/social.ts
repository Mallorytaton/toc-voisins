// Social en ligne (sous v2/) : profil public, code ami, amis, présence, invitations, chat d'équipe,
// et classement. Chaque joueur n'écrit que ses propres données.
//   users/<uid>            profil public (surnom, perso, couleur, XP, jetons, points, ville)
//   codes/<CODE>           uid du propriétaire du code ami
//   friends/<uid>/<ami>    true (les deux côtés sont écrits à l'ajout)
//   status/<uid>           { state: online | game | offline, at, away, table } (table : code de la salle où il attend des joueurs)
//   invites/<uid>/<de>     { code, name, at }
//   chats/<a_b>/msgs/<id>  { from, t, at } ; chats/<a_b>/typing/<uid> = true
import {
  get, limitToLast, onDisconnect, onValue, orderByChild, push, query, ref, remove, runTransaction, serverTimestamp, set, update,
} from 'firebase/database';
import { type Profile, draftProfile, getProfile, profileOwner, saveProfile, setProfileOwner } from '../app/profile';
import { GAINS, type OnlineProfile, mergeProfile, sameProgress } from '../app/progress';
import type { CharId, ColorName } from '../ui/kit/data';
import { database, ensureAuth, node, serverNow } from './firebase';
import { notifyPlayers } from './push';
import type { Look } from '../app/shop';
import { type GameResult, type PlayerStats, addGame } from '../app/player-stats';

export interface PublicProfile {
  nick: string;
  char: CharId;
  color: ColorName;
  xp: number;
  tokens: number;
  points: number;
  city: string;
  qc: boolean;
  code: string;
  /** Boutique : objets achetés et portés */
  owned?: string[];
  look?: Look;
}

export type Presence = 'on' | 'game' | 'off';

export interface FriendView {
  uid: string;
  name: string;
  char: CharId;
  color: ColorName;
  presence: Presence;
  status: string;
  /** Il est assis à une table qui attend des joueurs : son code (voir tables.ts) */
  table?: string;
}

export interface ChatLine {
  from: string;
  t: string;
  at: number;
}

let myUid = '';
const uid = async () => (myUid ||= await ensureAuth());
export const currentUid = () => myUid;

const codeKey = (code: string) => code.replace('#', '-');

/** Ce que le rapprochement avec le compte a rendu au joueur (XP et pièces en plus sur ce téléphone). */
export interface Recovered { xp: number; tokens: number }

/**
 * Rapproche le profil du téléphone de celui du compte, envoie le résultat et réserve le code ami (une seule fois).
 * Le compte est lu avant d'être écrit : le profil du téléphone ne doit jamais écraser une progression déjà en ligne
 * (voir app/progress.ts). Si la lecture échoue, rien n'est écrit. Renvoie ce que le joueur a retrouvé, ou null.
 * mine : ce profil vient d'être rapproché de ce compte (second passage, après un code ami déjà pris).
 */
export async function syncProfile(p: Profile = draftProfile(), mine = false): Promise<Recovered | null> {
  const me = await uid();
  const online = (await get(node('users', me))).val() as OnlineProfile | null;
  // Le profil a pu changer pendant la lecture (un achat, une fin de partie) : on repart de celui du moment.
  const before = getProfile() ?? p;
  p = mergeProfile(before, online, mine || profileOwner() === me);
  const back = p.xp > before.xp || p.tokens > before.tokens ? { xp: Math.max(0, p.xp - before.xp), tokens: Math.max(0, p.tokens - before.tokens) } : null;
  if (getProfile() && !sameProgress(p, before)) p = saveProfile(p);
  setProfileOwner(me);
  // L'écran déjà affiché montre encore les anciens chiffres : main.ts le prévient.
  if (back && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Recovered>('toc:progression', { detail: back }));
  // Profil créé avant les codes amis : on lui en donne un.
  if (!p.friendCode && getProfile()) p = saveProfile(p);
  if (p.friendCode) {
    const k = codeKey(p.friendCode);
    const owner = (await get(node('codes', k))).val();
    if (owner && owner !== me) {
      // Code déjà pris par quelqu'un d'autre : on en tire un nouveau.
      p = saveProfile({ ...p, friendCode: undefined });
      // Second passage avec le nouveau code : sans « mine », le code du compte (déjà pris) reviendrait sans fin.
      return (await syncProfile(p, true)) ?? back;
    }
    if (!owner) await set(node('codes', k), me);
  }
  await update(node('users', me), {
    nick: p.nick, char: p.char, color: p.color, xp: p.xp, tokens: p.tokens, points: p.points ?? 0,
    city: p.city ?? '', qc: !!p.qc, code: p.friendCode ?? '', owned: p.owned ?? [], look: p.look ?? {}, updatedAt: serverTimestamp(),
  });
  return back;
}

/** Présence globale : en ligne tant que l'app est ouverte, « en partie » pendant une partie. */
export async function startPresence() {
  const me = await uid();
  const mine = node('status', me);
  onValue(ref(database(), '.info/connected'), (s) => {
    branche = s.val() === true;
    if (branche) void direStatut();
  });
  // App en arrière-plan : les notifications peuvent te prévenir (le service les garde pour les absents).
  document.addEventListener('visibilitychange', () => {
    void update(mine, { away: document.hidden }).catch(() => undefined);
  });
}
let inGame = false, branche = false;
/** La salle où l'on attend des joueurs, annoncée à la bande ('' : aucune). */
let maTable = '';
/**
 * Ce que la bande voit de toi. La table reste annoncée si la connexion se coupe : l'hôte quitte souvent l'app un instant, le
 * temps d'envoyer le lien (elle s'efface d'elle-même au bout de TABLE_MS, voir watchFriends).
 */
async function direStatut() {
  const mine = node('status', await uid()), table = maTable ? { table: maTable } : {};
  await Promise.all([
    onDisconnect(mine).set({ state: 'offline', at: serverTimestamp(), ...table }),
    set(mine, { state: inGame ? 'game' : 'online', at: serverTimestamp(), away: document.hidden, ...table }),
  ]).catch(() => undefined);
}
export async function setInGame(on: boolean) {
  inGame = on;
  await direStatut();
}
/** Annonce à la bande la table où l'on attend ('' : plus aucune). Appelé à chaque changement de la salle : n'écrit que si ça change. */
export function setTable(code: string) {
  if (code === maTable) return;
  maTable = code;
  if (branche) void direStatut();
}
/** Une table dont l'hôte a quitté l'app reste proposée ce temps-là. */
const TABLE_MS = 10 * 60_000;

function ago(at: number) {
  const m = Math.max(0, Math.round((serverNow() - at) / 60000));
  if (m < 2) return 'Vu·e à l’instant';
  if (m < 60) return `Vu·e il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `Vu·e il y a ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'Vu·e hier' : `Vu·e il y a ${d} jours`;
}

/** Lien à partager : l'ouvrir propose d'ajouter ce joueur en ami. */
export const friendLink = (code: string) => `${location.origin}${location.pathname}?ami=${encodeURIComponent(code)}`;

/** Le joueur derrière un code ami (lien partagé), sans l'ajouter. null si le code n'existe pas. */
export async function lookupFriendCode(raw: string): Promise<{ uid: string; nick: string; char: CharId; color: ColorName; mine: boolean; already: boolean } | null> {
  const me = await uid();
  const code = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]+[#-]\d{4}$/.test(code)) return null;
  const other = (await get(node('codes', codeKey(code)))).val() as string | null;
  if (!other) return null;
  const [p, f] = await Promise.all([get(node('users', other)), get(node('friends', me, other))]);
  const pub = p.val() as PublicProfile | null;
  return { uid: other, nick: pub?.nick ?? code.split(/[#-]/)[0], char: pub?.char ?? 'tuque', color: pub?.color ?? 'coral', mine: other === me, already: !!f.val() };
}

export type { PlayerStats } from '../app/player-stats';

/** Ajoute une partie terminée à la fiche du joueur (une seule fois par partie, sur ce téléphone). */
export async function recordPlayerStats(key: string, r: GameResult) {
  try {
    if (localStorage.getItem('toc.stats.last') === key) return;
    localStorage.setItem('toc.stats.last', key);
  } catch { /* sans stockage, on compte quand même */ }
  const me = await uid();
  await runTransaction(node('users', me, 'stats'), (cur: Partial<PlayerStats> | null) => addGame(cur, r));
}

/** Le profil public et la fiche d'un joueur (null s'il n'existe pas). */
export async function playerProfile(id: string): Promise<(PublicProfile & { stats?: PlayerStats }) | null> {
  await uid();
  return (await get(node('users', id))).val();
}

/** Ajoute un ami par son code (ex. FREDO#2741). Renvoie son surnom. */
export async function addFriend(raw: string): Promise<string> {
  const me = await uid();
  const code = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]+[#-]\d{4}$/.test(code)) throw new Error('Un code ami ressemble à FREDO#2741.');
  const other = (await get(node('codes', codeKey(code)))).val() as string | null;
  if (!other) throw new Error('Aucun joueur avec ce code.');
  if (other === me) throw new Error('C’est ton propre code !');
  await update(node('friends'), { [`${me}/${other}`]: true, [`${other}/${me}`]: true });
  const p = (await get(node('users', other))).val() as PublicProfile | null;
  return p?.nick ?? 'Ton ami';
}

/** Liste d'amis avec leur présence, mise à jour en direct. */
export function watchFriends(cb: (list: FriendView[]) => void): () => void {
  const offs: (() => void)[] = [];
  const per = new Map<string, () => void>();
  const profiles = new Map<string, PublicProfile>();
  const statuses = new Map<string, { state: string; at: number; table?: string }>();
  let ids: string[] = [];
  const emit = () => cb(ids.filter((f) => profiles.has(f)).map((f) => {
    const p = profiles.get(f)!, s = statuses.get(f);
    const presence: Presence = s?.state === 'game' ? 'game' : s?.state === 'online' ? 'on' : 'off';
    return {
      uid: f, name: p.nick, char: p.char, color: p.color, presence,
      status: presence === 'game' ? 'En partie' : presence === 'on' ? 'En ligne' : s ? ago(s.at) : 'Hors ligne',
      table: s?.table && (presence !== 'off' || serverNow() - s.at < TABLE_MS) ? s.table : undefined,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'fr')));
  void uid().catch(() => '').then((me) => {
    if (!me) return;
    offs.push(onValue(node('friends', me), (snap) => {
      ids = Object.keys(snap.val() ?? {});
      for (const f of ids) {
        if (per.has(f)) continue;
        const a = onValue(node('users', f), (s) => { if (s.val()) profiles.set(f, s.val()); emit(); });
        const b = onValue(node('status', f), (s) => { if (s.val()) statuses.set(f, s.val()); emit(); });
        per.set(f, () => { a(); b(); });
      }
      emit();
    }));
  });
  return () => { offs.forEach((f) => f()); per.forEach((f) => f()); };
}

/** Dernière table annoncée à tous les amis : en rouvrir une coup sur coup ne les dérange pas une deuxième fois. */
const CALL_KEY = 'toc.appel', CALL_MS = 3 * 60_000;
/**
 * Une table ouverte à tous : chaque ami est prévenu (le service n'envoie qu'à ceux qui n'ont pas l'app sous les yeux ; les autres la
 * voient sur leur une). `except` : ceux qu'on invite déjà par ailleurs. Renvoie le nombre d'amis, 0 si l'appel est trop récent.
 */
export async function callFriends(code: string, except: string[] = [], again = false): Promise<number> {
  try {
    if (!again && Date.now() - Number(localStorage.getItem(CALL_KEY) ?? 0) < CALL_MS) return 0;
    localStorage.setItem(CALL_KEY, String(Date.now()));
  } catch { /* sans stockage : on prévient */ }
  const to = (await friendIds()).filter((f) => !except.includes(f));
  // Le service prend huit destinataires à la fois.
  for (let k = 0; k < to.length; k += 8) notifyPlayers(to.slice(k, k + 8), 'invite', { code });
  return to.length;
}

/** Invite un ami dans sa salle. */
export async function inviteFriend(friend: string, code: string) {
  const me = await uid();
  await set(node('invites', friend, me), { code, name: draftProfile().nick || 'Un ami', at: serverTimestamp() });
  notifyPlayers([friend], 'invite', { code });
}

/** Invitations reçues (les plus récentes, de moins de 10 minutes). */
/** Invite un ami dans un tournoi : bandeau dans l'app (valable 7 jours) et notification s'il est absent. */
export async function inviteToLeague(friend: string, code: string, league: string) {
  const me = await uid();
  await set(node('invites', friend, me), { code, league: league.slice(0, 30), name: draftProfile().nick || 'Un ami', at: serverTimestamp() });
  notifyPlayers([friend], 'league', { code });
}

/** Une salle (code de salle), ou un tournoi si `league` (son nom) est présent. */
export interface Invite {
  from: string;
  name: string;
  code: string;
  league?: string;
}

export function watchInvites(cb: (inv: Invite) => void): () => void {
  let off = () => {};
  void uid().catch(() => '').then((me) => {
    if (!me) return;
    off = onValue(node('invites', me), (snap) => {
      const all = (snap.val() ?? {}) as Record<string, { code: string; name: string; at: number; league?: string }>;
      for (const [from, v] of Object.entries(all)) {
        remove(node('invites', me, from)).catch(() => undefined);
        // Une salle ne vaut que pour la partie qui commence ; un tournoi attend la semaine.
        if (serverNow() - v.at < (v.league ? 7 * 86_400_000 : 10 * 60_000)) cb({ from, name: v.name, code: v.code, league: v.league });
      }
    });
  });
  return () => off();
}

// ---------- Chat d'équipe ----------

export const chatKey = (a: string, b: string) => [a, b].sort().join('_');

export function watchChat(other: string, cb: (lines: ChatLine[], typing: boolean) => void): () => void {
  let offs: (() => void)[] = [];
  let lines: ChatLine[] = [];
  let typing = false;
  void uid().catch(() => '').then((me) => {
    if (!me) return;
    const k = chatKey(me, other);
    offs = [
      onValue(query(node('chats', k, 'msgs'), limitToLast(60)), (s) => {
        lines = Object.values((s.val() ?? {}) as Record<string, ChatLine>).sort((x, y) => x.at - y.at);
        cb(lines, typing);
      }),
      onValue(node('chats', k, 'typing', other), (s) => { typing = s.val() === true; cb(lines, typing); }),
    ];
  });
  return () => offs.forEach((f) => f());
}

export async function sendChat(other: string, t: string) {
  const me = await uid();
  const k = chatKey(me, other);
  await push(node('chats', k, 'msgs'), { from: me, t: t.slice(0, 300), at: serverTimestamp() });
  notifyPlayers([other], 'chat', { text: t.slice(0, 140) });
  await set(node('chats', k, 'typing', me), false).catch(() => undefined);
}

export async function setTyping(other: string, on: boolean) {
  const me = await uid();
  const r = node('chats', chatKey(me, other), 'typing', me);
  if (on) onDisconnect(r).set(false);
  await set(r, on).catch(() => undefined);
}

// ---------- Classement ----------

export interface RankEntry extends PublicProfile {
  uid: string;
}

/** Meilleurs joueurs (points), du plus fort au plus faible. */
export async function topPlayers(limit = 100): Promise<RankEntry[]> {
  const snap = await get(query(node('users'), orderByChild('points'), limitToLast(limit)));
  const out: RankEntry[] = [];
  snap.forEach((c) => { out.push({ uid: c.key!, ...(c.val() as PublicProfile) }); });
  return out.filter((p) => (p.points ?? 0) > 0).sort((a, b) => b.points - a.points);
}

export async function friendIds(): Promise<string[]> {
  const me = await uid();
  return Object.keys((await get(node('friends', me))).val() ?? {});
}

/** Gains de fin de partie en ligne (une fois par partie). */
export async function awardGame(key: string, won: boolean) {
  const p = getProfile();
  if (!p) return;
  try {
    if (localStorage.getItem('toc.awarded') === key) return;
    localStorage.setItem('toc.awarded', key);
  } catch { /* sans stockage, on accorde quand même */ }
  const gain = won ? GAINS.win : GAINS.loss;
  saveProfile({ xp: p.xp + gain.xp, tokens: p.tokens + gain.tokens, points: Math.max(0, (p.points ?? 0) + gain.points) });
  await syncProfile().catch(() => undefined);
}

