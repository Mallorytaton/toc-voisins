// Le mode de la partie (classique ou Rebondissements) et ses règles maison : le ticket qui l'annonce, la feuille où on le
// change, et le rappel des règles du jeu.
import type { Variants } from '../../engine';
import { HOUSE_RULES, drawRules, houseRules, houseSummary, modeName, saveRules, withDefaults } from '../../app/modes';
import { h } from '../dom';
import { cardLook } from '../kit/data';
import { ICONS, button, icon, playingCard } from '../kit/kit';
import { LES_ONZE, carteRebond, familleDe, miniRebond } from '../kit/rebond';

/** Un dé, pour tirer des règles au sort. */
const DICE = 'M6.500 3.500h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3z M8.300 8.300h.01 M15.700 8.300h.01 M12 12h.01 M8.300 15.700h.01 M15.700 15.700h.01';

/** Un petit éventail de cartes, pour reconnaître le mode d'un coup d'œil. */
function fan(rebond: boolean, w: number): HTMLElement {
  const rots = [-13, 0, 13];
  const cards = rebond
    ? (['pickpocket', 'quart', 'cape'] as const).map((c) => miniRebond(c))
    : ['7H0', 'AS0', 'JH0'].map((c) => playingCard(c));
  return h('span', { class: 'mode-fan' + (rebond ? ' mode-fan--rebond' : ''), 'aria-hidden': 'true', style: { '--w': w + 'px' } },
    ...cards.map((c, k) => h('i', { style: { '--k': k - 1, '--r': rots[k] + 'deg' } }, c)));
}

/** Les deux modes, en grandes cartes : on touche celui qu'on veut. */
export function modePicker(get: () => Variants, set: (v: Variants) => void, editable = true): { el: HTMLElement; refresh: () => void } {
  const MODES = [
    { on: false, name: 'Classique', desc: 'Le TOC de toujours.' },
    { on: true, name: 'Rebondissements', desc: 'Tu prends un BOUM ? Tu pioches une carte surprise.' },
  ];
  const btns = MODES.map((m) => h('button', {
    class: 'mode' + (m.on ? ' mode--rebond' : ''), type: 'button', role: 'radio', 'aria-label': m.name, disabled: !editable,
    onclick: () => { set({ ...get(), rebondissements: m.on }); refresh(); },
  }, fan(m.on, 62), h('b', null, m.name), h('small', null, m.desc), h('span', { class: 'mode__ok', 'aria-hidden': 'true' }, icon(ICONS.check, 15, 4.4))));
  const refresh = () => btns.forEach((b, k) => b.setAttribute('aria-checked', String(get().rebondissements === MODES[k].on)));
  refresh();
  return { el: h('div', { class: 'modes', role: 'radiogroup', 'aria-label': 'Mode de jeu' }, ...btns), refresh };
}

/**
 * « On joue comment ? » : le mode, puis les règles maison. editable = false : simple lecture (les invités).
 * who : qui choisit, pour le leur dire.
 */
export function openModeSheet(current: Variants, editable: boolean, onSave: (v: Variants) => void, who = 'L’hôte', o: { title?: string; text?: string; ok?: string; sansMode?: boolean } = {}) {
  let v = withDefaults(current);
  const picker = modePicker(() => v, (x) => { v = x; draw(); }, editable);
  const eleven = h('button', { class: 'rb-voir', type: 'button', onclick: openRebondsSheet }, 'Voir les 11 cartes');
  const count = h('span', { class: 'maison__n', 'aria-live': 'polite' });
  const groups = h('div', { class: 'maison__l' });
  const dice = h('button', { class: 'maison__de', type: 'button', hidden: !editable, onclick: () => { v = drawRules(v); draw(); } }, icon(DICE, 19, 2.4), 'Tirer au sort');
  const draw = () => {
    const on = houseRules(v).length;
    count.textContent = on ? `${on} activée${on > 1 ? 's' : ''}` : 'aucune';
    eleven.hidden = !v.rebondissements;
    // En lecture, on ne montre que ce qui change.
    groups.replaceChildren(...HOUSE_RULES.flatMap((g) => {
      const rules = editable ? g.rules : g.rules.filter((r) => r.get(v));
      return rules.length ? [h('span', { class: 't-label maison__t' }, g.title), ...rules.map((r) => h('label', { class: 'variant' + (r.get(v) ? ' variant--on' : '') + (editable ? '' : ' variant--ro') },
        h('span', { class: 'variant__text' }, h('b', null, r.label), h('span', null, r.desc)),
        h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: r.get(v), disabled: !editable, hidden: !editable,
          onchange: (e: Event) => { v = r.set(v, (e.target as HTMLInputElement).checked); draw(); } })))] : [];
    }));
  };
  draw();
  const close = () => wrap.remove();
  const body = h('div', { class: 'scroll-y mode-corps' },
    o.sansMode ? null : picker.el, o.sansMode ? null : eleven,
    h('div', { class: 'maison' }, h('b', null, 'Règles maison'), count, dice),
    editable && !o.sansMode ? h('span', { class: 'maison__s' }, 'Elles s’ajoutent au mode, quel qu’il soit.') : null,
    groups,
    h('button', { class: 'rb-voir', type: 'button', onclick: () => openRulesSheet(v) }, 'Relire les règles du TOC'));
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) close(); } },
    h('div', { class: 'sheet sheet--tall sheet--mode', role: 'dialog', 'aria-label': 'On joue comment ?' },
      h('span', { class: 'sheet__title' }, o.title ?? (editable ? 'On joue comment ?' : 'Le mode de la partie')),
      o.text ? h('span', { class: 'sheet__text' }, o.text) : editable ? null : h('span', { class: 'sheet__text' }, `${who} choisit le mode avant de lancer.`),
      body,
      editable
        ? button(o.ok ?? 'C’est bon !', 'primary', () => { saveRules(v); onSave(v); close(); }, { size: 'md', block: true })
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
  const active = houseRules(v);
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
        h('span', { class: 't-label' }, 'Règles maison de cette partie'),
        active.length
          ? h('ul', { class: 'rule-list' }, ...active.map((o) => h('li', null, h('b', null, o.label), ' : ', o.desc)))
          : h('span', { class: 't-body' }, 'Aucune.')),
      button('Fermer', 'primary', close, { size: 'md', block: true })));
  (document.getElementById('app') ?? document.body).append(wrap);
}

/**
 * Le ticket du mode : ce qu'on va jouer, en grand, et « Changer » pour celui qui peut. Sur l'affiche, l'album et la création.
 * kicker : ce qu'il annonce (« Ce soir on joue en »…).
 */
export function modeTicket(get: () => Variants, editable: () => boolean, onSave: (v: Variants) => void, o: { kicker?: string; who?: () => string } = {}): { el: HTMLElement; refresh: () => void } {
  const name = h('b'), sum = h('small'), action = h('span', { class: 'ticket__go' }), pic = h('span', { class: 'ticket__pic' });
  const el = h('button', { class: 'ticket', type: 'button', onclick: () => openModeSheet(get(), editable(), onSave, o.who?.()) },
    pic, h('span', { class: 'ticket__t' }, h('span', { class: 'ticket__k' }, o.kicker ?? 'Mode de jeu'), name, sum), action);
  let shown: boolean | null = null;
  const refresh = () => {
    const v = withDefaults(get()), on = houseRules(v).length;
    if (shown !== v.rebondissements) pic.replaceChildren(fan(v.rebondissements, 34));
    shown = v.rebondissements;
    el.classList.toggle('ticket--rebond', v.rebondissements);
    name.textContent = modeName(v);
    sum.textContent = on ? '+ ' + houseSummary(v) : v.rebondissements ? '14 cartes surprises en plus' : 'Sans règle maison';
    action.textContent = editable() ? 'Changer' : 'Voir';
  };
  refresh();
  return { el, refresh };
}
