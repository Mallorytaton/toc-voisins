// Règles de la partie : les variantes proposées à la création d'une salle ou d'un tournoi.
import { DEFAULT_VARIANTS, type Variants } from '../../engine';
import { h } from '../dom';
import { cardLook } from '../kit/data';
import { button } from '../kit/kit';
import { LES_ONZE, carteRebond, dosRebond, familleDe } from '../kit/rebond';

interface Option {
  label: string;
  desc: string;
  get: (v: Variants) => boolean;
  set: (v: Variants, on: boolean) => Variants;
}

/** Chaque interrupteur s'écarte des règles de base quand il est activé (sauf la bille bloquante). */
const OPTIONS: Option[] = [
  { label: 'Le Roi avance aussi de 13', desc: 'En plus de sortir une bille.', get: (v) => v.kingThirteen, set: (v, on) => ({ ...v, kingThirteen: on }) },
  { label: 'Le Valet avance de 11', desc: 'Au lieu d’échanger deux billes.', get: (v) => v.jackEleven, set: (v, on) => ({ ...v, jackEleven: on }) },
  { label: 'Le 7 sur plus de deux billes', desc: 'Les 7 pas se partagent entre autant de billes qu’on veut.', get: (v) => v.sevenAnyPawns, set: (v, on) => ({ ...v, sevenAnyPawns: on }) },
  { label: 'Le 7 prend les billes dépassées', desc: 'Chaque bille sautée retourne dans sa réserve.', get: (v) => !v.sevenNoPassCapture, set: (v, on) => ({ ...v, sevenNoPassCapture: !on }) },
  { label: 'Jokers dans le paquet', desc: 'Deux jokers par paquet, qui remplacent n’importe quelle carte.', get: (v) => v.jokers > 0, set: (v, on) => ({ ...v, jokers: on ? 2 : 0 }) },
  { label: 'Le 5 fait avancer un autre joueur', desc: 'On avance de 5 la bille de quelqu’un d’autre.', get: (v) => v.fiveOthers, set: (v, on) => ({ ...v, fiveOthers: on }) },
  { label: 'Défausser une seule carte', desc: 'Sans coup possible, on jette une carte au lieu de toute sa main.', get: (v) => v.discardOne, set: (v, on) => ({ ...v, discardOne: on }) },
  { label: 'Sortie de secours', desc: 'Après deux donnes passées sans bille sur le parcours ni carte pour sortir, on peut défausser deux cartes pour sortir une bille.', get: (v) => v.rescueExit, set: (v, on) => ({ ...v, rescueExit: on }) },
  { label: 'Bille bloquante au départ', desc: 'Une bille qui vient de sortir ne peut être ni dépassée ni prise.', get: (v) => v.startBlocks, set: (v, on) => ({ ...v, startBlocks: on }) },
];

/** Les Rebondissements ont leur propre interrupteur, en tête des règles : ce sont des cartes en plus, pas un détail. */
const REBONDS: Option = {
  label: 'Rebondissements', desc: 'Un paquet de 14 cartes à part. Celui qui prend un BOUM en pioche une : de quoi se refaire, sans jamais offrir la partie.',
  get: (v) => v.rebondissements, set: (v, on) => ({ ...v, rebondissements: on }),
};

/** Règles complètes (les vieilles parties n'ont pas toutes les clés). */
export const withDefaults = (v?: Partial<Variants>): Variants => ({ ...DEFAULT_VARIANTS, ...v });

/** « Règles classiques » ou « Règles classiques + 2 variantes ». */
export function variantsSummary(v: Variants): string {
  const n = OPTIONS.filter((o) => o.get(v) !== o.get(DEFAULT_VARIANTS)).length;
  const plus = n ? ` + ${n} variante${n > 1 ? 's' : ''}` : '';
  return (v.rebondissements ? 'Rebondissements' : 'Règles classiques') + plus;
}

/** Rappel des règles de base, en tête de la feuille. */
const BASE = 'As : sortir ou 1 · Roi : sortir · 4 : recule de 4, même pour ressortir de sa maison · 7 : une bille ou partagé entre deux, sans prendre les billes dépassées · Valet : échange avec une bille de ton équipe ou adverse · les autres cartes avancent de leur valeur.';

/** Feuille « Règles de la partie ». editable = false : simple lecture (invités, tournoi). */
export function openVariantsSheet(current: Variants, editable: boolean, onSave: (v: Variants) => void) {
  let v = withDefaults(current);
  const rows = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } });
  const draw = () => rows.replaceChildren(...[REBONDS, ...OPTIONS].flatMap((o) => {
    const on = o.get(v), rebond = o === REBONDS;
    const ligne = h('label', { class: 'variant' + (editable ? '' : ' variant--ro') + (rebond ? ' variant--rebond' : '') },
      rebond ? dosRebond(40) : null,
      h('span', { class: 'variant__text' }, h('b', null, o.label), h('span', null, o.desc)),
      h('input', {
        type: 'checkbox', class: 'switch', role: 'switch', checked: on, disabled: !editable,
        onchange: (e: Event) => { v = o.set(v, (e.target as HTMLInputElement).checked); draw(); },
      }));
    return rebond ? [ligne, h('button', { class: 'rb-voir', type: 'button', onclick: openRebondsSheet }, 'Voir les 11 cartes')] : [ligne];
  }));
  draw();
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet sheet--tall', role: 'dialog', 'aria-label': 'Règles de la partie' },
      h('span', { class: 'sheet__title' }, 'Règles de la partie'),
      h('span', { class: 'sheet__text', style: { marginBottom: 2 } }, BASE),
      h('div', { class: 'scroll-y', style: { maxHeight: '46vh' } }, rows),
      editable
        ? [button('Valider', 'primary', () => { onSave(v); close(); }, { size: 'md', block: true }),
          button('Revenir aux règles classiques', 'text', () => { v = { ...DEFAULT_VARIANTS }; draw(); })]
        : button('Fermer', 'white', close, { size: 'md', block: true })));
  (document.getElementById('app') ?? document.body).append(wrap);
}

/** Les cartes Rebondissement : le principe et les 11 cartes, à faire défiler. */
export function openRebondsSheet() {
  const close = () => wrap.remove();
  const points = h('div', { class: 'rb-points', 'aria-hidden': 'true' }, ...LES_ONZE.map((c, i) => h('i', { class: i ? undefined : 'on', style: { '--f': familleDe(c).fond } })));
  const defile = h('div', { class: 'rb-defile', tabindex: 0, 'aria-label': 'Les 11 cartes' }, ...LES_ONZE.map((c) => carteRebond(c, 236)));
  defile.addEventListener('scroll', () => {
    const k = Math.round((defile.scrollLeft / Math.max(1, defile.scrollWidth - defile.clientWidth)) * (LES_ONZE.length - 1));
    [...points.children].forEach((p, i) => p.classList.toggle('on', i === k));
  }, { passive: true });
  const bloc = (titre: string, p: string, ...l: string[]) => h('section', { style: { '--p': p } }, h('h4', null, titre), h('ul', null, ...l.map((t) => h('li', null, h('span', null, t)))));
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet sheet--tall sheet--rebonds', role: 'dialog', 'aria-label': 'Rebondissements' },
      h('span', { class: 'rb-titre' }, 'Rebondissements'),
      h('span', { class: 'rb-intro' }, 'Un paquet de 14 cartes à part. Celui qui prend un BOUM en pioche une : de quoi se refaire, sans jamais offrir la partie.'),
      h('div', { class: 'scroll-y', style: { maxHeight: '64dvh', margin: 0, display: 'flex', flexDirection: 'column', gap: 12 } },
        defile, points,
        h('div', { class: 'rb-regles', style: { padding: '6px 24px 12px 18px' } },
          bloc('Comment on en gagne une', '#ffcf1f', 'Un adversaire renvoie une de tes billes : tu pioches une carte Rebondissement.', 'Tu dois passer ta donne sans aucune bille sur le parcours : tu en pioches une aussi.', 'Une seule en main à la fois.'),
          bloc('Comment on la joue', '#ff5433', 'À ton tour, avant ta carte. Chaque carte dit si elle s’ajoute à ta carte ou la remplace.', 'Une seule par équipe et par donne.', 'Le Boomerang est la seule qui se joue hors de ton tour : elle part toute seule.', 'Si un Rebondissement t’empêche de jouer, tu ne défausses qu’une carte, pas toute ta main.'),
          bloc('Les garde-fous', '#3b5bff', 'Dernière page : dès qu’une équipe a 6 billes rentrées, les cartes rouges et bleues ne se jouent plus.', 'Les billes rentrées ne bougent jamais.', 'Le paquet : 2 Capes, 2 Barrages, 2 Sosies et 1 de chacune des autres.'))),
      button('Fermer', 'yellow', close, { size: 'md', block: true })));
  (document.getElementById('app') ?? document.body).append(wrap);
}

/** Rappel des règles pendant la partie : le but, chaque carte (selon les variantes), les variantes actives. */
export function openRulesSheet(current: Variants) {
  const v = withDefaults(current);
  const ranks = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2', ...(v.jokers > 0 ? ['X'] : [])];
  const cards = ranks.map((r) => {
    const c = cardLook(r + (r === 'X' ? 'J0' : 'S0'), v);
    return h('div', { class: 'rule-card' },
      h('span', { class: 'rule-card__rank' }, c.r),
      h('div', { class: 'rule-card__text' },
        h('span', { class: 'rule-card__badge', style: { background: c.bg, color: c.bc } }, c.badge),
        h('span', null, c.rule)));
  });
  const active = OPTIONS.filter((o) => o.get(v) !== o.get(DEFAULT_VARIANTS));
  const game = [
    'Le but : rentrer les 4 billes de chaque joueur de ton équipe dans sa maison, avant les autres équipes.',
    'Tes billes partent de ta réserve et sortent sur ton trou de départ (As ou Roi).',
    'On fait un tour complet, puis on entre dans sa maison depuis le trou juste avant son départ, au compte exact.',
    'S’arrêter sur une bille la renvoie dans sa réserve, même celle de ton partenaire.',
    ...(v.startBlocks ? ['Une bille qui vient de sortir bloque son trou de départ : personne ne la dépasse ni ne la prend.'] : []),
    v.discardOne ? 'Sans coup possible, tu défausses une carte de ton choix.' : 'Sans coup possible, tu défausses ta main et tu attends la donne suivante.',
    'Quand tes 4 billes sont rentrées, tu joues celles de ton partenaire.',
  ];
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet sheet--tall', role: 'dialog', 'aria-label': 'Règles du TOC' },
      h('span', { class: 'sheet__title' }, 'Règles du TOC'),
      h('div', { class: 'scroll-y', style: { maxHeight: '58vh', display: 'flex', flexDirection: 'column', gap: 12 } },
        h('span', { class: 't-label' }, 'Les cartes'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, ...cards),
        h('span', { class: 't-label' }, 'Le jeu'),
        h('ul', { class: 'rule-list' }, ...game.map((t) => h('li', null, t))),
        v.rebondissements ? button('Les cartes Rebondissement', 'yellow', openRebondsSheet, { size: 'sm', block: true }) : null,
        h('span', { class: 't-label' }, 'Variantes de cette partie'),
        active.length || v.rebondissements
          ? h('ul', { class: 'rule-list' }, ...(v.rebondissements ? [REBONDS, ...active] : active).map((o) => h('li', null, h('b', null, o.label), ' : ', o.desc)))
          : h('span', { class: 't-body' }, 'Aucune : on joue avec les règles classiques.')),
      button('Fermer', 'primary', close, { size: 'md', block: true })));
  (document.getElementById('app') ?? document.body).append(wrap);
}

/** Carte « Règles » (salle, création de tournoi) : résumé, et la feuille au toucher. */
export function variantsCard(get: () => Variants, editable: () => boolean, onSave: (v: Variants) => void): { el: HTMLElement; refresh: () => void } {
  const summary = h('span', { class: 'variants-card__sum' });
  const action = h('span', { class: 'variants-card__go' });
  const el = h('button', {
    class: 'variants-card', type: 'button',
    onclick: () => openVariantsSheet(get(), editable(), onSave),
  }, h('span', { class: 'variants-card__title' }, 'Règles'), summary, action);
  const refresh = () => {
    summary.textContent = variantsSummary(withDefaults(get()));
    action.textContent = editable() ? 'Modifier ›' : 'Voir ›';
  };
  refresh();
  return { el, refresh };
}
