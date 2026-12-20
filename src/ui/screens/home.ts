// La une : ce qui se passe maintenant, en grand (la table que quelqu'un de ta bande vient d'ouvrir, une partie à reprendre, le
// prochain épisode de ton album), « Nouvelle partie » et « J'ai un code », tes parties à ton rythme, et Toc qui raconte.
import { draftProfile, levelOf } from '../../app/profile';
import { lastTime, nemesis } from '../../app/rivaux';
import { type League, parseLeagueCode, refusedBy, watchMyLeagues } from '../../net/league';
import { type OpenTable, onTables, openTables, toJoin } from '../../net/tables';
import { modeLine, openNewGame, placesLeft, savedMode, seatStrip, seenTable, tableTicket, tableTitle } from '../bande';
import { savedRules } from '../../app/modes';
import { miniRebond } from '../kit/rebond';
import { RoomSession, deleteRoom } from '../../net/session';
import { type SlowGame, forgetGame, watchMyGames } from '../../net/slow';
import { type FriendView, currentUid, friendIds, topPlayers, watchFriends } from '../../net/social';
import { SHOP, owns } from '../../app/shop';
import { signets, spread } from '../album/spread';
import { soireeLabel } from './league';
import { DEMO, DEMO_FRIENDS, DEMO_LEAGUE, DEMO_RANKS, DEMO_TABLE, DEMO_UID, type Friend } from '../demo';
import { type CharId, type ColorName, TEAM_BG, TEAM_INK, TEAM_NAMES } from '../kit/data';
import { deNom, h, toast } from '../dom';
import { ICONS, avatar, bille, billeSkin, button, icon, tabbar } from '../kit/kit';
import { bille3d } from '../rendus';
import { mascot } from '../mascot';
import { ROUTES, go } from '../nav';
import { confirmSheet } from '../confirm';
import { nudgePlayers } from '../../net/push';
import { openScanner } from '../qr';

const fmt = (n: number) => n.toLocaleString('fr-FR');
/** Code saisi (« TOC-4821 », « toc 4821 », « 4821 ») ramené à ses 4 chiffres. */
export function parseRoomCode(raw: string): string | null {
  const m = /^\s*(?:toc[\s-]*)?(\d{4})\s*$/i.exec(raw);
  return m ? m[1] : null;
}

/** Adresse lue dans un QR code d'invitation (salle « ?g=4821 », album « ?t=4821 ») : l'écran à ouvrir, ou null. */
function routeFromScan(text: string): string | null {
  const m = /[?&]([gt])=(\d{4})\b/.exec(text);
  if (m) return (m[1] === 'g' ? '/salle/' : '/tournoi/') + m[2];
  const t = parseLeagueCode(text);
  if (t) return '/tournoi/' + t;
  const c = parseRoomCode(text);
  return c ? '/salle/' + c : null;
}

/** Les conseils de Toc, un par jour, quand il n'a rien de plus pressant à raconter. */
const TIPS = [
  'Le Valet échange deux billes de place. Garde-le pour les coups durs.',
  'Avec un 7, tu partages tes 7 trous entre plusieurs billes. De quoi en renvoyer deux d’un coup.',
  'Le 4 recule de 4 trous : depuis ta case de départ, c’est un raccourci vers la maison.',
  'Quand tes 4 billes sont rentrées, tu joues celles de ton partenaire. On gagne à deux.',
  'Avant chaque donne, tu passes une carte à ton partenaire. Pense à ce qui lui manque.',
];

type Face = { char: CharId; color: ColorName };
/** Ce qui passe à la une : l'épisode du moment, avec son bouton. */
interface Story {
  tag: string;
  title: string;
  /** Le score, par équipe (victoires de l'album) */
  score?: number[];
  chip: string;
  cta: string;
  go: () => void;
  /** Supprimer la partie (hôte seulement) */
  del?: () => void;
  /** Une table ouverte, où l'on t'attend : le héros change de couleur, l'hôte passe en grand et les places s'affichent */
  live?: OpenTable;
  /** Ton partenaire (en bas à droite) et tes adversaires (en haut à droite) */
  partner?: Face;
  rivals: Face[];
}

/** Les compères par défaut, quand on ne sait pas encore avec qui tu joues : ceux des parties contre les robots. */
const MIMI: Face = { char: 'lunettes', color: 'yellow' }, BOSS: Face = { char: 'couronne', color: 'blue' }, COCO: Face = { char: 'casquette', color: 'teal' };

/** wide : la une en double page (pliants, tablettes), le sommaire à gauche et « ce soir dans la bande » à droite. */
export function homeScreen(o: { wide?: boolean } = {}): { el: HTMLElement; cleanup: () => void } {
  const p = draftProfile();
  const { level } = levelOf(p.xp);
  const fresh = !p.xp;
  // Ton perso ne se croise pas lui-même : si tu portes la tête ou la couleur d'un compère, il en change.
  const other = (f: Face): Face => (f.color === p.color ? { ...f, color: f.color === 'violet' ? 'rose' : 'violet' } : f);

  // ---------- En-tête : le titre du journal, tes pièces, ta fiche de héros ----------
  // Les pièces ouvrent le kiosque.
  const tokensBtn = h('button', { class: 'tokens', type: 'button', 'aria-label': `${p.tokens} pièces · ouvrir le kiosque`, onclick: () => go('/boutique') }, h('i'), h('span', null, fmt(p.tokens)));
  const meBtn = h('button', { class: 'une-me', type: 'button', 'aria-label': `Ta fiche de héros, niveau ${level}`, onclick: () => go('/joueur/moi') },
    avatar(p.char, p.color, 52), h('span', { class: 'badge-count' }, level));
  const head = h('div', { class: 'une-head' }, h('span', { class: 'une-logo', 'aria-hidden': 'true' }, 'TOC !'), ...(o.wide ? [] : [tokensBtn, meBtn]));

  // ---------- Nouvelle partie, rejoindre ----------
  const sheet = (title: string, ...kids: (HTMLElement | null | false)[]) => {
    const close = () => wrap.remove();
    const wrap: HTMLElement = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('span', { class: 'sheet__title' }, title), ...kids));
    (document.getElementById('app') ?? document.body).append(wrap);
    return close;
  };
  const openNew = () => openNewGame({ live: toJoin(tables) });
  const canScan = !!navigator.mediaDevices?.getUserMedia;
  const scan = () => openScanner('Rejoindre une partie', 'Vise le QR code affiché sur le téléphone de celui qui t’invite.', 'Ce QR code n’est pas une invitation TOC.', (text) => {
    const to = routeFromScan(text);
    if (to) go(to);
    return !!to;
  });
  const openJoin = () => {
    const code = h('input', {
      class: 'field field--big', placeholder: 'TOC-4821', 'aria-label': 'Code de salle ou de bande',
      inputmode: 'text', autocapitalize: 'characters', enterkeyhint: 'go',
    }) as HTMLInputElement;
    const join = () => {
      // Code de salle (TOC-4821) ou d'album (T-4821)
      const t = parseLeagueCode(code.value);
      if (t) return go('/tournoi/' + t);
      const c = parseRoomCode(code.value);
      if (!c) return toast('Le code ressemble à TOC-4821 (salle) ou T-4821 (bande)');
      go('/salle/' + c);
    };
    code.addEventListener('keydown', (e) => e.key === 'Enter' && join());
    const live = toJoin(tables);
    const close = sheet('Rejoindre',
      // Les tables de ta bande n'ont pas besoin de code.
      ...live.slice(0, 2).map((t) => tableTicket(t, () => { close(); go('/salle/' + t.code); })),
      h('span', { class: 'sheet__text' }, 'Tape le code qu’on t’a donné (TOC-4821 pour une salle, T-4821 pour une bande), ou scanne le QR code de l’invitation.'),
      code,
      button('Rejoindre', 'primary', join, { size: 'md', block: true }),
      // Le QR code affiché sur le téléphone de celui qui invite.
      canScan && button('Scanner un QR code', 'white', () => { close(); scan(); }, { size: 'sm', block: true }),
      button('Annuler', 'text', () => close()));
    setTimeout(() => code.focus(), 60);
  };

  // ---------- Ce qu'on sait en direct : amis, albums, parties à ton rythme, partie interrompue ----------
  let online: Pick<Friend, 'name' | 'char' | 'color'>[] = [];
  let leagues: League[] = [];
  let slow: SlowGame[] = [];
  let resume: { host: boolean } | null = null;
  let tables: OpenTable[] = openTables();
  let lastRoom = '';
  try { lastRoom = localStorage.getItem('toc.lastRoom') ?? ''; } catch { /* sans stockage */ }
  const demo = DEMO ? new URLSearchParams(location.search).get('demo') : null;
  const myUid = () => (DEMO ? DEMO_UID : currentUid());

  /** Toi, ton partenaire et tes adversaires dans un album : les places sont fixes. */
  const castOf = (l: League): Pick<Story, 'partner' | 'rivals'> => {
    const uid = myUid(), k = l.seats.indexOf(uid), half = l.n / 2;
    const face = (u: string): Face | null => (l.members[u] ? { char: l.members[u].char, color: l.members[u].color } : null);
    if (k < 0) return { rivals: l.seats.map(face).filter((f): f is Face => !!f).slice(0, 2) };
    return {
      partner: face(l.seats[(k + half) % l.n]) ?? undefined,
      rivals: l.seats.filter((_, i) => i % half !== k % half).map(face).filter((f): f is Face => !!f).slice(0, 2),
    };
  };
  /** L'épisode à la une : une table qui se lance, une partie à reprendre, ton tour, le prochain épisode de ton album, sinon l'invitation à jouer. */
  const story = (): Story => {
    if (demo === 'cours') return {
      tag: 'Épisode 13 · en cours', title: DEMO_LEAGUE.name, score: [3, 1], chip: 'À toi de jouer !', cta: 'Reprendre !',
      go: () => toast('Démonstration : pas de partie à reprendre.'), ...castOf(DEMO_LEAGUE),
    };
    // Ta partie d'album a commencé sans toi (app fermée) : ta place t'attend.
    const back = tables.find((t) => t.status === 'playing'), album = back && leagues.find((l) => l.code === back.league);
    if (back && album) return { tag: `Épisode ${album.games.length + 1} · en cours`, title: album.name, score: album.wins, chip: 'Ta place t’attend', cta: 'Reprendre !', go: () => go('/salle/' + back.code), ...castOf(album) };
    // Quelqu'un de la bande a ouvert une table : c'est la nouvelle du moment.
    const open = toJoin(tables)[0];
    if (open) return {
      tag: open.league ? 'En direct · nouvel épisode' : 'En direct', title: tableTitle(open), chip: placesLeft(open), cta: 'Rejoindre !',
      go: () => (DEMO ? toast('Démonstration : pas de table à rejoindre.') : go('/salle/' + open.code)), live: open, partner: { char: p.char, color: p.color }, rivals: [],
    };
    if (resume) return {
      tag: 'Épisode en cours', title: 'Ta partie t’attend', chip: 'La table est restée ouverte', cta: 'Reprendre !', go: () => go('/salle/' + lastRoom),
      partner: other(MIMI), rivals: [other(BOSS), other(COCO)],
      // L'hôte peut aussi la supprimer pour tout le monde.
      del: resume.host ? () => confirmSheet('Supprimer la partie en cours ?', 'Elle s’arrête pour tout le monde. C’est définitif.', 'Supprimer la partie', async () => {
        await deleteRoom(lastRoom);
        resume = null;
        try { localStorage.removeItem('toc.lastRoom'); } catch { /* sans stockage */ }
        toast('Partie supprimée.');
        draw();
      }) : undefined,
    };
    const mine = slow.find((g) => g.status === 'mine');
    if (mine) return { tag: 'À ton rythme', title: mine.title, chip: 'À toi de jouer !', cta: 'Jouer !', go: () => go('/salle/' + mine.code), partner: other(MIMI), rivals: [other(BOSS), other(COCO)] };
    // Ton album le plus récent : son prochain épisode.
    const l = leagues[0];
    if (l) return {
      tag: `Épisode ${l.games.length + 1} · à jouer`, title: l.name, score: l.wins, chip: l.soiree ? soireeLabel(l.soiree.at) : 'Qui lance la partie ?',
      cta: 'Jouer !', go: () => go('/tournoi/' + l.code), ...castOf(l),
    };
    const friends: Pick<Story, 'partner' | 'rivals'> = online.length
      ? { partner: online[0], rivals: online.slice(1, 3) }
      : { partner: other(MIMI), rivals: [other(BOSS), other(COCO)] };
    // Jamais joué : la une propose l'initiation.
    if (fresh) return { tag: `Salut ${p.nick || 'toi'} !`, title: 'Apprends à jouer', chip: 'Une partie guidée', cta: 'Commencer !', go: () => go('/initiation'), ...friends };
    return {
      tag: `Salut ${p.nick || 'toi'} !`, title: 'On joue ?',
      // Court : le bandeau tient sur une ligne (Toc, dessous, donne les prénoms).
      chip: online.length === 1 ? `${online[0].name} est là !` : online.length ? `${online.length} amis sont là !` : 'Appelle tes amis !',
      cta: 'C’est parti !', go: openNew, ...friends,
    };
  };

  // ---------- Le héros de la une : une composition fixe, comme une couverture ----------
  const hero = h('div', { class: 'une-hero' });
  const drawHero = (s: Story) => {
    const half = s.score?.length ?? 0;
    hero.classList.toggle('une-hero--live', !!s.live);
    hero.replaceChildren(...[
      h('div', { class: 'une-hero__bg', 'aria-hidden': 'true' }, h('i', { class: 'rays' }), h('i', { class: 'une-hero__dots' })),
      h('span', { class: 'tag une-hero__tag' }, s.live ? h('i', { class: 'direct', 'aria-hidden': 'true' }) : null, s.tag),
      ...s.rivals.slice(0, 2).map((f, k) => h('span', { class: 'une-hero__rival une-hero__rival--' + k }, avatar(f.char, f.color, k ? 62 : 54, k ? 'furieux' : 'malin', { flip: true }))),
      h('h1', { class: 'une-hero__title' + (s.title.length > 18 ? ' une-hero__title--long' : '') }, s.title),
      // Le score de l'album : une case par équipe, à sa couleur.
      s.score ? h('div', { class: 'une-hero__score', role: 'img', 'aria-label': s.score.map((w, t) => `${TEAM_NAMES[t]} ${w}`).join(', ') },
        ...s.score.map((w, t) => h('div', { style: { background: TEAM_BG[t], color: TEAM_INK[t], flexDirection: t === half - 1 && half === 2 ? 'row-reverse' : 'row' } }, h('span', null, TEAM_NAMES[t]), h('b', null, w)))) : null,
      // Une table ouverte : qui y est déjà, et les places qui restent.
      s.live ? seatStrip(s.live, s.live.n === 4 ? 40 : 32) : null,
      // Toi, en grand : c'est toi le héros de l'épisode. Ton partenaire passe la tête en bas à droite.
      // (Quand une table t'attend, c'est celui qui l'a ouverte qui t'appelle, et toi qui arrives.)
      h('span', { class: 'une-hero__star' }, s.live ? avatar(s.live.host.char, s.live.host.color, 176, 'joie', { flip: true, ombre: true }) : avatar(p.char, p.color, 196, 'malin', { flip: true, ombre: true })),
      // Le pinceau : l'atelier, pour composer son avatar.
      s.live ? null : h('button', { class: 'une-hero__atelier' + (s.score || s.title.length > 12 ? ' une-hero__atelier--mini' : ''), type: 'button', 'aria-label': 'Composer mon avatar', onclick: () => go(ROUTES.atelier) }, icon(ICONS.edit, 17, 3), s.score || s.title.length > 12 ? null : 'Mon avatar'),
      s.partner ? h('span', { class: 'une-hero__partner' }, avatar(s.partner.char, s.partner.color, 96, 'joie', { flip: true })) : null,
      h('span', { class: 'une-hero__chip' + (s.score ? '' : ' une-hero__chip--haut') }, s.chip),
      h('button', { class: 'une-hero__cta' + (s.score ? '' : ' une-hero__cta--haut'), type: 'button', onclick: s.go }, s.cta),
      s.del ? h('button', { class: 'une-hero__del', type: 'button', onclick: s.del }, 'Supprimer') : null,
    ].filter((x): x is HTMLElement => !!x));
  };

  const tile = (cls: string, ic: string, title: string, sub: string, onclick: () => void) => h('button', { class: 'une-tile ' + cls, type: 'button', onclick },
    h('i', { class: 'une-tile__ic' }, icon(ic, 18, 3.8)), h('span', null, h('b', null, title), h('small', null, sub)));
  const newTile = tile('une-tile--rouge', ICONS.plus, 'Nouvelle partie', '4 ou 6 joueurs', openNew);
  const tiles = h('div', { class: 'une-tiles' }, newTile, tile('', ICONS.arrow, 'J’ai un code', 'Ou un QR code', openJoin));
  // Les autres tables ouvertes, quand il y en a plusieurs.
  const others = h('div', { class: 'une-autres', hidden: true });
  const drawTables = () => {
    const open = toJoin(tables);
    open.forEach((t) => seenTable(t.code));
    others.hidden = open.length < 2;
    // Quelqu'un t'attend : rien d'autre à te proposer.
    teaser.hidden = teaserOff || open.length > 0;
    others.replaceChildren(...open.slice(1, 4).map((t) => tableTicket(t)));
    // Une table t'attend : en ouvrir une autre passe au second plan.
    newTile.classList.toggle('une-tile--rouge', !open.length);
    newTile.querySelector('small')!.textContent = open.length ? 'Une autre table' : '4 ou 6 joueurs';
  };

  // ---------- Les Rebondissements, tant qu'on n'y a pas goûté ----------
  const RB_KEY = 'toc.rebonds.vu';
  const rebondVu = () => { try { return !!localStorage.getItem(RB_KEY) || !!localStorage.getItem('toc.rebonds') || savedRules().rebondissements; } catch { return true; } };
  let teaserOff = fresh || rebondVu();
  const teaser = h('div', { class: 'une-rb', hidden: true },
    h('button', { class: 'une-rb__go', type: 'button', onclick: () => openNewGame({ rebond: true, live: toJoin(tables) }) },
      h('span', { class: 'une-rb__c', 'aria-hidden': 'true' }, miniRebond('pickpocket'), miniRebond('quart'), miniRebond('cape')),
      h('span', { class: 'une-rb__t' }, h('b', null, 'Rebondissements'), h('small', null, 'Tu prends un BOUM ? Tu pioches une carte surprise. On essaie ?'))),
    h('button', { class: 'une-rb__x', type: 'button', 'aria-label': 'Ne plus afficher', onclick: () => { try { localStorage.setItem(RB_KEY, '1'); } catch { /* sans stockage */ } teaserOff = true; teaser.hidden = true; } }, '×'));

  // ---------- Parties à ton rythme : celles où c'est ton tour d'abord ----------
  const ago = (t: number) => {
    const m = Math.max(1, Math.round((Date.now() - t) / 60_000));
    return m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
  };
  const slowList = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } });
  const slowCard = h('div', { class: 'card slow-card', hidden: true },
    h('span', { class: 't-label' }, 'À ton rythme'), slowList);
  const NUDGE_KEY = (code: string) => 'toc.secouer.' + code;
  const nudgedAt = (code: string) => { try { return Number(localStorage.getItem(NUDGE_KEY(code)) ?? 0); } catch { return 0; } };
  const canNudge = (g: SlowGame) => g.status === 'theirs' && g.waiting.length > 0 && Date.now() - g.at > 3_600_000 && Date.now() - nudgedAt(g.code) > 12 * 3_600_000;
  const nudge = async (g: SlowGame) => {
    const names = g.waiting.map((w) => w.name).join(' et ');
    try {
      const sent = await nudgePlayers(g.waiting.map((w) => w.uid), g.code);
      try { localStorage.setItem(NUDGE_KEY(g.code), String(Date.now())); } catch { /* sans stockage */ }
      toast(sent > 0 ? `${names} ${g.waiting.length > 1 ? 'ont été secoués' : 'a été secoué·e'} !`
        : sent < 0 ? 'Déjà secoué·e il y a moins de 12 h. Patience !'
          : `${names} n’a pas activé les notifications : le tour l’attend dans l’app.`, 2600);
    } catch {
      toast('Relance impossible pour l’instant. Réessaie.');
    }
    drawSlow();
  };
  const drawSlow = () => {
    slowCard.hidden = !slow.length;
    slowList.replaceChildren(...slow.slice(0, 3).map((g) => h('div', { class: 'slow-row' + (g.status === 'mine' ? ' slow-row--mine' : '') },
      h('button', { class: 'slow-row__main', type: 'button', onclick: () => go('/salle/' + g.code) },
        h('span', { class: 'slow-row__title' }, g.title),
        h('span', { class: 'slow-row__status' },
          g.status === 'mine' ? 'À toi de jouer' : g.status === 'waiting' ? 'En attente des joueurs'
            : g.status === 'over' ? 'Terminée' : g.who ? `Tour ${deNom(g.who)} · ${ago(g.at)}` : `On attend les autres · ${ago(g.at)}`)),
      // La partie attend quelqu'un depuis plus d'une heure : on peut le secouer (une fois toutes les 12 h).
      canNudge(g) && h('button', { class: 'slow-row__nudge', type: 'button', onclick: () => nudge(g) }, g.waiting.length === 1 ? `Secouer ${g.waiting[0].name}` : 'Secouer'),
      // L'hôte supprime la partie pour tous ; une partie terminée se retire simplement de la liste.
      (g.host || g.status === 'over') && h('button', {
        class: 'slow-row__x', type: 'button', 'aria-label': g.host ? `Supprimer « ${g.title} »` : `Retirer « ${g.title} »`,
        onclick: () => (g.host
          ? confirmSheet(`Supprimer « ${g.title} » ?`, 'La partie s’arrête pour tout le monde et disparaît de vos listes. C’est définitif.', 'Supprimer la partie', () => deleteRoom(g.code).then(() => toast('Partie supprimée.')))
          : forgetGame(g.code).then(() => toast('Partie retirée de ta liste.'))),
      }, '×'))),
    ...(slow.length > 3 ? [h('span', { class: 't-mini' }, `+ ${slow.length - 3} autre${slow.length > 4 ? 's' : ''}`)] : []));
  };

  // ---------- Toc raconte : tes rivalités, ce qui se passe autour de toi, sinon un conseil ----------
  const tocText = h('span', { class: 'une-toc__t' });
  const toc = h('div', { class: 'une-toc' }, mascot('content', 84, 'buste'),
    h('div', { class: 'une-toc__bubble' }, h('span', { class: 'une-toc__k' }, 'Toc raconte'), tocText));
  /** Un album a besoin de toi : une table se lance, ou une partie hors app attend ton accord. */
  const liveIn = (l: League) => tables.some((t) => t.league === l.code);
  const needsMe = (l: League) => {
    const uid = myUid();
    return liveIn(l) || (l.seats.includes(uid) && l.offline.some((o) => !o.votes[uid] && !refusedBy(o).length));
  };
  const tocLine = () => {
    if (demo === 'cours') return 'Jeudi dernier, Coco a renvoyé 3 de tes billes à la réserve. Ce soir, tu lui en dois une.';
    if (fresh) return 'Bienvenue à la table ! Lance l’initiation : une partie guidée où chaque carte est expliquée.';
    const uid = myUid();
    const open = toJoin(tables)[0];
    if (open) {
      const who = open.players.filter((x) => x.uid !== uid).map((x) => x.name);
      return `${who.slice(0, 2).join(' et ') || open.host.name} ${who.length > 1 ? 'sont' : 'est'} à table. Mode : ${modeLine(open)}. ${open.league ? 'Ta place t’attend.' : open.free === 1 ? 'C’est la dernière place, file !' : `Il reste ${open.free} places.`}`;
    }
    const pending = leagues.find((l) => !liveIn(l) && needsMe(l));
    if (pending) return `Une partie jouée hors de l’app attend ton accord dans « ${pending.name} ». Va voir dans Bandes.`;
    // La rivalité du moment : celui qui t'a le plus renvoyé à la réserve.
    const foe = nemesis();
    if (foe && Date.now() - foe.at < 14 * 86_400_000)
      return `${lastTime(foe)}, ${foe.name} a renvoyé ${foe.dayOn > 1 ? `${foe.dayOn} de tes billes` : 'une de tes billes'} à la réserve. ${foe.on > foe.by ? 'Tu lui en dois une.' : 'Vous êtes quittes… pour l’instant.'}`;
    const soon = leagues.filter((l) => l.soiree && l.soiree.at - Date.now() < 7 * 86_400_000).sort((a, b) => a.soiree!.at - b.soiree!.at)[0];
    if (soon) return `Soirée « ${soon.name} » : ${soireeLabel(soon.soiree!.at).toLowerCase()}. Prépare tes valets.`;
    const theirs = slow.find((g) => g.status === 'theirs' && g.who);
    if (theirs) return `Dans « ${theirs.title} », on attend ${theirs.who}. Tu peux le secouer s’il traîne.`;
    if (online.length) return `${online.slice(0, 2).map((f) => f.name).join(' et ')} ${online.length > 1 ? 'sont' : 'est'} en ligne. C’est le moment d’ouvrir une table.`;
    return TIPS[Math.floor(Date.now() / 86_400_000) % TIPS.length];
  };

  let tabs = tabbar('home');
  /** La double page se redessine avec le reste (posée plus bas, quand elle est demandée). */
  let drawWide: (albums: number) => void = () => {};
  const draw = () => {
    drawHero(story());
    drawTables();
    drawSlow();
    tocText.textContent = tocLine();
    // La pastille des Albums : ceux qui ont besoin de toi.
    const n = leagues.filter(needsMe).length;
    const next = tabbar('home', n ? { albums: n } : {});
    tabs.replaceWith(next);
    tabs = next;
    drawWide(n);
  };

  /** Toute ta bande (la double page la montre, en ligne ou pas). */
  let friends: (Omit<FriendView, 'uid'> & { uid?: string })[] = DEMO ? DEMO_FRIENDS : [];
  online = DEMO ? DEMO_FRIENDS.filter((f) => f.presence !== 'off') : [];
  if (demo === 'album' || (DEMO && o.wide)) leagues = [DEMO_LEAGUE];
  if (demo === 'direct') tables = [DEMO_TABLE];
  const live = !DEMO && navigator.onLine;
  const stopFriends = live ? watchFriends((all) => { friends = all; online = all.filter((f) => f.presence !== 'off'); draw(); }) : () => {};
  const stopLeagues = live ? watchMyLeagues((list) => { leagues = list; draw(); }) : () => {};
  const stopSlow = live ? watchMyGames((list) => { slow = list; draw(); }) : () => {};
  const stopTables = live ? onTables((list) => { tables = list; draw(); }) : () => {};
  // Partie en ligne interrompue (app fermée) : on propose de la reprendre.
  let alive = true;
  if (lastRoom && live)
    RoomSession.resumable(lastRoom).then((ok) => {
      if (!ok) try { localStorage.removeItem('toc.lastRoom'); } catch { /* sans stockage */ }
      if (!alive) return;
      resume = ok ? { host: !!ok.host } : null;
      draw();
    }).catch(() => undefined);

  // ---------- Pliants : la une en double page (maquette « TOC sur pliants ») ----------
  // À gauche, le sommaire : la couverture du jour (toi, Toc et ce qu'il raconte), « Nouvelle partie », « Rejoindre », et
  // l'épisode qui t'attend. À droite, ce soir dans la bande : qui est là, ton album, la nouveauté du kiosque, le classement.
  if (o.wide) {
    const sp = spread({ tone: 'jaune', cls: 'une2' });
    const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
    const cover = h('div', { class: 'une2__couv' },
      h('div', { class: 'une-hero__bg', 'aria-hidden': 'true' }, h('i', { class: 'rays' }), h('i', { class: 'une-hero__dots' })),
      h('span', { class: 'tag une2__date' }, day),
      h('div', { class: 'une2__bulle' }, tocText),
      h('span', { class: 'une2__moi' }, avatar(p.char, p.color, 204, 'joie', { ombre: true })),
      h('span', { class: 'une2__toc' }, mascot('content', 150)));
    const suite = h('div', { class: 'une2__suite', hidden: true });
    let marks = signets('home');
    sp.left.append(
      h('div', { class: 'une2__tete' }, h('span', { class: 'une-logo', 'aria-hidden': 'true' }, 'TOC !'), h('span', { class: 'tag tag--dark' }, 'Le sommaire')),
      h('div', { class: 'livre__corps' }, cover, suite, others,
        h('button', { class: 'livre__go', type: 'button', onclick: openNew }, 'Nouvelle partie'),
        h('div', { class: 'livre__duo' },
          h('button', { class: 'livre__btn', type: 'button', onclick: openJoin }, 'J’ai un code'),
          canScan ? h('button', { class: 'livre__btn', type: 'button', onclick: scan }, 'Scanner un code') : null),
        teaser, slowCard),
      marks);
    const bande = h('div', { class: 'card une2__bande' }), album = h('div', { class: 'une2__album' }), kiosque = h('div', { class: 'card une2__kiosque' }), rang = h('div', { class: 'une2__rang', hidden: true });
    sp.right.append(
      h('div', { class: 'une2__tete une2__tete--d' }, h('span', { class: 'tag' }, 'Ce soir chez tes amis'), tokensBtn, meBtn),
      h('div', { class: 'livre__corps' }, bande, album, kiosque, rang));

    // Le classement de la bande : les trois premiers, et ta place.
    type Row = { name: string; pts: number; char: CharId; color: ColorName; me: boolean };
    const drawRank = (rows: Row[]) => {
      const mine = rows.findIndex((r) => r.me);
      rang.hidden = rows.length < 2;
      rang.replaceChildren(
        h('span', { class: 'une2__rang-t' }, mine < 0 ? 'Le classement de tes amis' : mine === 0 ? 'Tu mènes devant tes amis' : `Tu es ${mine + 1}ᵉ parmi tes amis`),
        ...rows.slice(0, 3).map((r, k) => h('div', { class: 'une2__rang-l' + (r.me ? ' une2__rang-l--moi' : '') },
          h('b', null, k + 1), avatar(r.char, r.color, 34, k === 0 ? 'joie' : 'content'), h('span', null, r.me ? 'Toi' : r.name), h('em', null, fmt(r.pts)))),
        h('button', { class: 'une2__lien', type: 'button', onclick: () => go(ROUTES.ranking) }, 'Tout le classement'));
    };
    if (DEMO) drawRank([...DEMO_RANKS.amis.slice(0, 1).map((r) => ({ ...r, me: false })), { name: 'Toi', pts: 1840, char: p.char, color: p.color, me: true }, ...DEMO_RANKS.amis.slice(2, 3).map((r) => ({ ...r, pts: 1620, me: false }))]);
    else if (live)
      Promise.all([topPlayers(), friendIds()]).then(([all, ids]) => {
        if (!alive) return;
        const uid = currentUid(), mates = new Set(ids);
        drawRank(all.filter((e) => mates.has(e.uid) || e.uid === uid).map((e) => ({ name: e.nick, pts: e.points, char: e.char, color: e.color, me: e.uid === uid })));
      }).catch(() => undefined);

    // La nouveauté du kiosque : la plus belle bille que tu n'as pas encore.
    const novelty = SHOP.filter((x) => x.kind === 'bille' && !owns(x.id)).sort((a, b) => b.price - a.price)[0];
    kiosque.hidden = !novelty;
    if (novelty) kiosque.append(
      h('span', { class: 'une2__kiosque-b' }, bille3d(billeSkin(bille(p.color, { size: 62 }), novelty.id), novelty.id, true)),
      h('div', null, h('span', { class: 'tag tag--dark' }, 'Nouveau au kiosque'), h('b', null, `Bille ${novelty.name}`), h('span', { class: 'une2__prix' }, h('i'), fmt(novelty.price))),
      h('button', { class: 'livre__btn livre__btn--turq', type: 'button', onclick: () => go('/boutique') }, 'Essayer'));

    drawWide = (albums) => {
      // L'épisode qui t'attend (partie à reprendre, table qui se lance, ton tour, prochain épisode de l'album).
      const s = story();
      suite.hidden = s.go === openNew;
      suite.classList.toggle('une2__suite--live', !!s.live);
      if (!suite.hidden) suite.replaceChildren(
        s.live ? h('span', { class: 'une2__mini', 'aria-hidden': 'true' }, avatar(s.live.host.char, s.live.host.color, 92, 'joie')) : h('span', { class: 'une2__mini', 'aria-hidden': 'true' }, h('i')),
        h('div', null, h('span', { class: 'tag tag--dark' }, s.live ? h('i', { class: 'direct', 'aria-hidden': 'true' }) : null, s.tag), h('b', null, s.title), h('span', null, s.live ? `${s.chip} · ${modeLine(s.live)}` : s.chip), s.live ? seatStrip(s.live, 30) : null,
          h('div', { class: 'une2__suite-a' },
            h('button', { class: 'livre__btn livre__btn--jaune', type: 'button', onclick: s.go }, s.cta.replace(/ !$/, '')),
            s.del ? h('button', { class: 'une2__lien', type: 'button', onclick: s.del }, 'Supprimer') : null)));
      // Ta bande : qui est là ce soir.
      const here = friends.filter((f) => f.presence === 'on'), shown = [...friends].sort((a, b) => Number(b.presence !== 'off') - Number(a.presence !== 'off')).slice(0, 4);
      const invite = here.slice(0, 2);
      bande.replaceChildren(
        h('div', { class: 'une2__bande-t' }, h('b', null, 'Tes amis'), online.length ? h('span', { class: 'une2__pastille' }, `${online.length} en ligne`) : null),
        ...(shown.length ? [h('div', { class: 'une2__amis' }, ...shown.map((f) => h(f.uid ? 'button' : 'div', { class: 'une2__ami', ...(f.uid ? { type: 'button', onclick: () => go('/joueur/' + f.uid) } : {}) },
          avatar(f.char, f.color, 52, f.presence === 'off' ? 'content' : 'joie'), h('b', null, f.name),
          h('span', { class: 'une2__etat une2__etat--' + f.presence }, f.presence === 'on' ? 'en ligne' : f.presence === 'game' ? 'en partie' : f.status.toLowerCase()))))]
          : [h('span', { class: 'une2__vide' }, 'Pas encore d’amis ici. Partage ton code ami, ou ajoute celui d’un voisin.')]),
        invite.length
          ? h('button', { class: 'livre__btn livre__btn--jaune livre__btn--large', type: 'button', onclick: () => {
            const ids = invite.map((f) => f.uid).filter(Boolean);
            if (ids.length) go(`/salle/nouvelle?n=${savedMode()}&invite=${ids.join(',')}`);
            else toast('Démonstration : personne à inviter pour de vrai.');
          } }, `Inviter ${invite.map((f) => f.name).join(' et ')}`)
          : h('button', { class: 'livre__btn livre__btn--large', type: 'button', onclick: () => go(ROUTES.friends) }, shown.length ? 'Voir tes amis' : 'Ajouter un voisin'));
      // Ton album : son score, sa prochaine soirée.
      const l = leagues[0];
      album.replaceChildren(...(l ? [
        h('span', { class: 'tag tag--dark' }, `Ta bande · ${l.name}`),
        h('div', { class: 'une2__score', role: 'img', 'aria-label': l.wins.map((w, t) => `${TEAM_NAMES[t]} ${w}`).join(', ') },
          ...l.wins.map((w, t) => h('div', { style: { background: TEAM_BG[t], color: TEAM_INK[t], flexDirection: t ? 'row-reverse' : 'row' } }, h('span', null, TEAM_NAMES[t]), h('b', null, w)))),
        h('span', { class: 'une2__album-t' }, l.soiree ? `Prochaine soirée : ${soireeLabel(l.soiree.at).toLowerCase()}.` : `Épisode ${l.games.length + 1} : qui lance la partie ?`),
        h('button', { class: 'livre__btn', type: 'button', onclick: () => go('/tournoi/' + l.code) }, 'Ouvrir la bande'),
      ] : [
        h('span', { class: 'tag tag--dark' }, 'Ta bande'),
        h('span', { class: 'une2__album-t' }, 'Une bande, c’est un groupe fixe et ses soirées : mêmes équipes à chaque partie, et les victoires s’additionnent.'),
        h('button', { class: 'livre__btn', type: 'button', onclick: () => go('/tournoi/nouveau') }, 'Créer une bande'),
      ]));
      const next = signets('home', albums ? { albums } : {});
      marks.replaceWith(next);
      marks = next;
    };
    draw();
    return { el: sp.el, cleanup: () => { sp.dispose(); alive = false; stopFriends(); stopLeagues(); stopSlow(); stopTables(); } };
  }

  // Le milieu défile si besoin (parties à ton rythme) ; l'en-tête et les onglets restent en place.
  const el = h('div', { class: 'screen screen--tabs une', 'data-fit': 'tabs', 'data-tone': 'jaune', style: { gap: 0, paddingTop: 'calc(var(--safe-top) + 6px)' } },
    head,
    h('div', { class: 'scroll-y une-body' }, hero, others, tiles, slowCard, toc, teaser),
    tabs);
  draw();
  return { el, cleanup: () => { alive = false; stopFriends(); stopLeagues(); stopSlow(); stopTables(); } };
}
