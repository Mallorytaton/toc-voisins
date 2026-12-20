// Jouer ensemble : la table que quelqu'un vient d'ouvrir (son ticket, ses places), la feuille « Nouvelle partie » qui la propose
// avant d'en ouvrir une autre, et « Appeler des amis » depuis la salle.
import { houseRules, modeName, saveRules, savedRules } from '../app/modes';
import type { Room } from '../app/room';
import { type League, nextRules, setNextRules } from '../net/league';
import { type FriendView, callFriends, currentUid, inviteFriend, watchFriends } from '../net/social';
import { type OpenTable, declineTables, friendCount, myAlbums, tablesToJoin } from '../net/tables';
import { deNom, h, toast } from './dom';
import { DEMO, DEMO_FRIENDS, DEMO_LEAGUE, DEMO_UID } from './demo';
import { ICONS, avatar, bille, button, icon } from './kit/kit';
import { ROUTES, go } from './nav';
import { modePicker, openModeSheet } from './screens/rules';

const MODE_KEY = 'toc.mode';
export function savedMode(): 4 | 6 {
  try { return localStorage.getItem(MODE_KEY) === '6' ? 6 : 4; } catch { return 4; }
}
const saveMode = (n: 4 | 6) => { try { localStorage.setItem(MODE_KEY, String(n)); } catch { /* sans stockage, on garde en mémoire */ } };

// ---------- Une table ouverte ----------
export const tableTitle = (t: OpenTable) => t.title ?? `La table ${deNom(t.host.name)}`;
export const placesLeft = (t: OpenTable) => (t.league ? 'Ta place t’attend' : t.free > 1 ? `Il reste ${t.free} places` : 'Il reste 1 place');
/** « Mode Rebondissements », « Mode Classique + 2 règles maison ». */
export const modeLine = (t: OpenTable) => { const n = houseRules(t.variants).length; return modeName(t.variants) + (n ? ` + ${n} règle${n > 1 ? 's' : ''} maison` : ''); };
/** Les places de la table : qui est assis, et les chaises vides. */
export function seatStrip(t: OpenTable, size: number): HTMLElement {
  return h('span', { class: 'places', role: 'img', 'aria-label': `${t.n - t.free} sur ${t.n} : ${t.players.map((p) => p.name).join(', ')}`, style: { '--p': size + 'px' } },
    ...Array.from({ length: t.n }, (_, k) => {
      const p = t.players[k];
      // (Un robot déjà assis : une place prise, sans visage.)
      return h('i', { class: p ? undefined : k < t.n - t.free ? 'places__bot' : 'places__libre' }, p ? avatar(p.char, p.color, Math.round(size * 0.86)) : null);
    }));
}
/** Le ticket d'une table : où, avec qui, dans quel mode, et « Rejoindre ». */
export function tableTicket(t: OpenTable, join: () => void = () => go('/salle/' + t.code)): HTMLElement {
  return h('div', { class: 'tablee' },
    h('div', { class: 'tablee__t' }, h('b', null, tableTitle(t)), seatStrip(t, 30), h('small', null, t.away ? `${t.host.name} revient dans un instant` : placesLeft(t)), h('small', { class: 'tablee__m' }, modeLine(t))),
    h('button', { class: 'tablee__go', type: 'button', 'aria-label': `Rejoindre ${tableTitle(t)}`, onclick: join }, 'Rejoindre'));
}

function sheet(label: string, ...kids: (HTMLElement | null | false)[]) {
  const close = () => wrap.remove();
  const wrap: HTMLElement = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet sheet--tall', role: 'dialog', 'aria-label': label }, ...kids));
  (document.getElementById('app') ?? document.body).append(wrap);
  return { close, wrap };
}

// ---------- Nouvelle partie ----------
const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' et $1');
/** Avec qui : tous tes amis, un de tes albums (ses membres, et eux seuls), ou des robots. */
type Who = 'amis' | 'robots' | League;

/** Avec qui, à combien, dans quel mode : et la table s'ouvre. Si quelqu'un attend déjà, sa table passe devant. */
export function openNewGame(o: { rebond?: boolean; live?: OpenTable[] } = {}) {
  const online = DEMO || navigator.onLine, albums = DEMO ? [DEMO_LEAGUE] : online ? myAlbums() : [];
  let n = savedMode(), v = savedRules(), who: Who = online ? 'amis' : 'robots';
  if (o.rebond) v = { ...v, rebondissements: true };
  const live = o.live ?? tablesToJoin();
  const choices: [Who, string][] = [...(online ? [['amis', 'Mes amis'] as [Who, string]] : []), ...albums.slice(0, 4).map((l): [Who, string] => [l, l.name]), ['robots', 'Des robots']];
  const whoBtns = choices.map(([w, label]) => h('button', { class: 'qui__b', type: 'button', role: 'radio', onclick: () => {
    who = w;
    // Un album garde ses règles d'un épisode à l'autre.
    if (typeof w === 'object' && !o.rebond) { v = nextRules(w); picker.refresh(); }
    draw();
  } }, typeof w === 'object' ? h('span', { class: 'qui__duo', 'aria-hidden': 'true' }, ...w.seats.slice(0, 3).map((u) => w.members[u]).filter(Boolean).map((m) => avatar(m.char, m.color, 24))) : null, label));
  const note = h('span', { class: 'qui__note', 'aria-live': 'polite' });
  const sizes = ([4, 6] as const).map((m) => h('button', { class: 'une-go', type: 'button', onclick: () => { n = m; draw(); } }, h('b', null, `${m} joueurs`), h('small', null, `${m / 2} équipes de 2`)));
  const gos = h('div', { class: 'une-gos', role: 'group', 'aria-label': 'Nombre de joueurs' }, ...sizes);
  const picker = modePicker(() => v, (x) => { v = x; draw(); });
  const maison = h('button', { class: 'rb-voir', type: 'button', onclick: () => openModeSheet(v, true, (x) => { v = x; picker.refresh(); draw(); }) });
  const draw = () => {
    whoBtns.forEach((b, k) => b.setAttribute('aria-checked', String(choices[k][0] === who)));
    sizes.forEach((b, k) => { const on = (k ? 6 : 4) === n; b.classList.toggle('une-go--hot', on); b.setAttribute('aria-pressed', String(on)); });
    // Un album a ses équipes : le nombre de joueurs est déjà fixé.
    gos.hidden = typeof who === 'object';
    const r = houseRules(v);
    maison.textContent = r.length ? `Règles maison : ${r.map((x) => x.short).join(', ')} · Changer` : 'Ajouter des règles maison';
    const me = DEMO ? DEMO_UID : currentUid();
    note.textContent = who === 'robots' ? 'Personne n’est prévenu, la partie commence tout de suite.'
      : who === 'amis' ? (friendCount() || DEMO ? 'Tous tes amis sont prévenus, et voient ta table sur leur une.' : 'Pas encore d’amis dans l’app ? Tu pourras envoyer le lien de la table.')
        : `Seuls ses joueurs sont prévenus : ${list(who.seats.filter((u) => u && u !== me).map((u) => (who as League).members[u]?.name ?? '…'))}.`;
    open.textContent = who === 'robots' ? 'Jouer !' : who === 'amis' ? (live.length ? 'Ouvrir une autre table' : 'Ouvrir la table') : `Jouer l’épisode ${who.games.length + 1}`;
  };
  const open = button('', live.length ? 'white' : 'primary', () => {
    saveRules(v);
    declineTables();
    close();
    if (typeof who === 'object') {
      setNextRules(who, v);
      return go(`/salle/nouvelle?n=${who.n}&ligue=${who.code}`);
    }
    saveMode(n);
    go(`/salle/nouvelle?n=${n}&autre=1${who === 'robots' ? '&robots=1' : ''}`);
  }, { size: 'md', block: true });
  draw();
  const { close } = sheet('Nouvelle partie',
    live.length
      ? h('div', { class: 'deja' }, h('span', { class: 'sheet__title' }, live.length > 1 ? 'On t’attend déjà !' : `${live[0].host.name} t’attend déjà !`),
        ...live.slice(0, 3).map((t) => tableTicket(t, () => { close(); go('/salle/' + t.code); })))
      : h('span', { class: 'sheet__title' }, 'Nouvelle partie'),
    h('div', { class: 'scroll-y mode-corps' },
      h('span', { class: 't-label' }, live.length ? 'Ou bien, une autre table. Avec qui ?' : 'Avec qui ?'),
      h('div', { class: 'qui', role: 'radiogroup', 'aria-label': 'Avec qui ?' }, ...whoBtns), note,
      gos, picker.el, maison),
    open,
    // Une partie commencée en vrai, qu'on ne peut pas finir autour de la table.
    online ? h('button', { class: 'vraie', type: 'button', onclick: () => { close(); go('/reprise'); } }, h('i', { 'aria-hidden': 'true' }, ...(['coral', 'blue', 'yellow', 'teal'] as const).map((c) => bille(c, { size: 15 }))),
      h('span', null, h('b', null, 'Finir une vraie partie'), h('small', null, 'Commencée sur un plateau, terminée ici'))) : null,
    h('div', { class: 'deux-liens' },
      // L'initiation : une partie guidée, pour apprendre ou faire découvrir le jeu.
      h('button', { class: 'link-btn', type: 'button', onclick: () => { close(); go('/initiation'); } }, 'Partie d’initiation'),
      h('button', { class: 'link-btn', type: 'button', onclick: () => close() }, 'Annuler')));
}

/** Quelqu'un attend déjà : avant d'ouvrir une deuxième table (depuis un ami, une fiche…), on demande. */
export function alreadyOpenScreen(live: OpenTable[], join: (t: OpenTable) => void, other: () => void): HTMLElement {
  return h('div', { class: 'screen deja-page', 'data-tone': 'rouge' },
    avatar(live[0].host.char, live[0].host.color, 120, 'joie'),
    h('h1', { class: 'deja-page__t' }, live.length > 1 ? 'On t’attend déjà !' : `${live[0].host.name} t’attend déjà !`),
    h('p', { class: 't-body' }, live.length > 1 ? 'Tes amis ont déjà ouvert ces tables. Tu en rejoins une ?' : 'Sa table est ouverte, et il reste de la place. Tu la rejoins ?'),
    h('div', { class: 'deja-page__l' }, ...live.slice(0, 3).map((t) => tableTicket(t, () => join(t)))),
    button('Ouvrir une autre table', 'white', () => { declineTables(); other(); }, { size: 'md', block: true }),
    h('button', { class: 'link-btn', type: 'button', onclick: () => go(ROUTES.home) }, 'Retour à la une'));
}

// ---------- Appeler des amis ----------
/** Dernier appel de tous les amis, par salle : pas plus d'un par minute. */
const called = new Map<string, number>();
/** La table vient de s'ouvrir à tous : les amis sont prévenus d'office. */
export async function announceTable(code: string, except: string[]) {
  const n = await callFriends(code, except).catch(() => 0);
  if (!n) return;
  called.set(code, Date.now());
  toast(n > 1 ? 'Table ouverte : tes amis sont prévenus !' : 'Table ouverte : ton ami·e est prévenu·e !', 2400);
}

/** Depuis la salle : tes amis, présents d'abord, à appeler d'un toucher ; tous d'un coup ; ou le lien pour les autres. */
export function openCallSheet(room: Room, shareLink: () => void) {
  const code = room.snapshot().code, invited = new Set<string>();
  const list = h('div', { class: 'invite-list' });
  let here: FriendView[] = [];
  const invite = (f: FriendView) => {
    if (invited.has(f.uid)) return;
    invited.add(f.uid);
    if (!DEMO) inviteFriend(f.uid, code).catch(() => { invited.delete(f.uid); toast('Invitation non envoyée. Réessaie.'); draw(); });
  };
  const all = button('Rappeler tous mes amis', 'primary', () => {
    if (Date.now() - (called.get(code) ?? 0) < 60_000) return toast('Tes amis viennent d’être prévenus. Laisse-leur une minute !');
    called.set(code, Date.now());
    here.forEach(invite);
    draw();
    toast(`${here.length > 1 ? `${here.length} amis prévenus` : `${here[0].name} est prévenu·e`} !`, 2400);
  }, { size: 'md', block: true });
  const draw = () => {
    all.hidden = !here.length;
    list.replaceChildren(...(here.length ? here.map((f) => h('div', { class: 'invite-row' },
      avatar(f.char, f.color, 40, f.presence === 'off' ? 'content' : 'joie'),
      h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } }, h('span', { class: 'invite-row__name' }, f.name), h('span', { class: 'invite-row__status' }, f.status)),
      button(invited.has(f.uid) ? 'Appelé·e' : 'Appeler', invited.has(f.uid) ? 'ok' : 'yellow', () => { invite(f); draw(); }, { size: 'xs' })))
      : [h('span', { class: 't-body' }, 'Personne à appeler pour l’instant. Envoie le lien de la table : il marche pour tout le monde.')]));
  };
  const show = (friends: FriendView[]) => {
    const seated = new Set(room.snapshot().seats.map((p) => p?.name));
    const rank = { on: 0, game: 1, off: 2 } as const;
    here = friends.filter((f) => !seated.has(f.name)).sort((a, b) => rank[a.presence] - rank[b.presence]);
    draw();
  };
  show(DEMO ? DEMO_FRIENDS.map((f) => ({ ...f, uid: f.name })) : []);
  const stop = DEMO ? () => {} : watchFriends(show);
  const { wrap, close } = sheet('Appeler des amis',
    h('span', { class: 'sheet__title' }, 'Appeler des amis'),
    h('span', { class: 'sheet__text' }, room.snapshot().prive ? 'Ta table est sur invitation : seuls ceux que tu appelles la voient.' : 'Tes amis ont été prévenus à l’ouverture, s’ils ont activé les notifications. Tu peux en rappeler un.'),
    all,
    h('div', { class: 'scroll-y', style: { maxHeight: '38vh' } }, list),
    button('Envoyer le lien de la table', 'white', () => { close(); shareLink(); }, { size: 'sm', block: true }),
    button('Fermer', 'text', () => close()));
  // La feuille se ferme de plusieurs façons : on arrête d'écouter dès qu'elle n'est plus là.
  const seen = new MutationObserver(() => { if (!wrap.isConnected) { stop(); seen.disconnect(); } });
  seen.observe(document.getElementById('app') ?? document.body, { childList: true });
}

// ---------- Le bandeau, sur les autres rubriques ----------
/** « Mimi ouvre une table ! » : en haut de l'écran, là où l'on n'est pas sur la une. Une seule fois par table. */
const told = new Set<string>();
export function tellTable(t: OpenTable) {
  if (told.has(t.code)) return;
  told.add(t.code);
  document.querySelector('.invite-banner')?.remove();
  const banner = h('div', { class: 'invite-banner invite-banner--table', role: 'alert' },
    avatar(t.host.char, t.host.color, 44, 'joie'),
    h('span', null, t.title ? `${t.host.name} lance « ${t.title} » !` : `${t.host.name} ouvre une table !`, h('small', null, placesLeft(t))),
    button('Rejoindre', 'primary', () => { banner.remove(); go('/salle/' + t.code); }, { size: 'xs' }),
    h('button', { class: 'btn btn--text', type: 'button', 'aria-label': 'Fermer', onclick: () => banner.remove() }, icon(ICONS.close, 16, 3)));
  (document.getElementById('app') ?? document.body).append(banner);
  setTimeout(() => banner.remove(), 15_000);
}
/** Déjà vue (sur la une, ou annoncée par une invitation) : pas de bandeau en plus. */
export const seenTable = (code: string) => { told.add(code); };
