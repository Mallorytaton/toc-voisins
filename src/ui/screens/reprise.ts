// « Finir une vraie partie » : une partie commencée sur un plateau en bois, terminée dans l'app. Sur un seul téléphone : on pose
// les billes, on dit où en est la donne, puis le téléphone passe de main en main et chacun choisit ses cartes à l'abri des
// regards. La table s'ouvre ensuite : chacun y entre avec son téléphone, touche sa couleur, et retrouve sa main.
import { houseRules, houseSummary, savedRules } from '../../app/modes';
import { draftProfile } from '../../app/profile';
import { MAIN_MAX, type Reprise, type Trou, enReserve, enTrop, etatDeReprise, poser, pourquoiPas, progressionDe, quiEstLa, repriseVide, resume, valeurs } from '../../app/reprise';
import type { Room } from '../../app/room';
import type { GameState, Rank, Variants } from '../../engine';
import { armOf, geom, pawnXY, seatOfArm } from '../board/geom';
import { h, toast } from '../dom';
import { COL, type ColorName, SEAT_COLORS, TEAM_NAMES, cardLook } from '../kit/data';
import { backButton, bille, button, playingCard } from '../kit/kit';
import { ROUTES, go } from '../nav';
import { qrCard } from '../qr';
import { urlRendu } from '../rendus';
import { openModeSheet } from './rules';
import './reprise.css';

/** Les couleurs telles qu'on les appelle autour d'un vrai plateau. */
export const NOM_DU_PLATEAU: Record<ColorName, string> = { coral: 'Rouge', blue: 'Bleu', yellow: 'Jaune', teal: 'Vert', violet: 'Violet', rose: 'Rose' };
const NOM_CARTE: Partial<Record<Rank, string>> = { A: 'As', J: 'Valets', Q: 'Dames', K: 'Rois', X: 'Jokers' };
const pluriel = (k: number, mot: string) => `${k} ${mot}${k > 1 ? 's' : ''}`;

type Etape = 'table' | 'plateau' | 'donne' | 'cartes' | 'fin';
interface Brouillon { etape: Etape; r: Reprise; moi: number; couleur: number; milieu: boolean | null; donneur: number; tour: number; mains: (Rank[] | null)[]; passage: number; ouvert: boolean; choix: Rank[]; variants: Variants }
/** La saisie en cours : elle survit à un aller-retour dans l'app (les mains, elles, ne se relisent jamais à l'écran). */
let garde: Brouillon | null = null;
const neuf = (): Brouillon => {
  const n = 4, c = SEAT_COLORS[n].indexOf(draftProfile().color);
  return { etape: 'table', r: repriseVide(n), moi: Math.max(0, c), couleur: Math.max(0, c), milieu: null, donneur: -1, tour: -1, mains: [], passage: 0, ouvert: false, choix: [], variants: { ...savedRules(), rebondissements: false } };
};

/** Le code de la table en grand : on le montre aux autres, qui le scannent depuis TOC ou l'appareil photo. */
export function montrerCode(room: Room) {
  const s = room.snapshot(), fermer = () => wrap.remove();
  const wrap = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === wrap) fermer(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Le code de la table', style: { alignItems: 'center', textAlign: 'center' } },
      h('span', { class: 'sheet__title' }, 'Montre-leur ce code'),
      h('span', { class: 'sheet__text' }, 'Chacun le scanne avec son téléphone (ou tape le numéro dans « J’ai un code »), puis touche sa couleur : ses cartes l’attendent.'),
      qrCard(room.link(), 230), h('b', { class: 'rp-code' }, `TOC-${s.code}`),
      button('Fermer', 'white', fermer, { size: 'md', block: true })));
  (document.getElementById('app') ?? document.body).append(wrap);
}

export function repriseScreen(ouvrir: (etat: GameState, variants: Variants, place: number) => Promise<void>): HTMLElement {
  const b = (garde ??= neuf());
  const el = h('div', { class: 'screen reprise', 'data-tone': 'turq' });
  const nom = (s: number) => NOM_DU_PLATEAU[SEAT_COLORS[b.r.n][s]], couleur = (s: number) => SEAT_COLORS[b.r.n][s];
  /** Les places dans l'ordre du tour, à partir de la sienne. */
  const autour = () => Array.from({ length: b.r.n }, (_, k) => (b.moi + k) % b.r.n);
  const aller = (e: Etape) => { b.etape = e; dessiner(); el.scrollTop = 0; };
  const ETAPES: Etape[] = ['table', 'plateau', 'donne', 'cartes', 'fin'];

  const entete = (titre: string, retour: () => void) => h('div', { class: 'rp-tete' }, backButton(retour),
    h('span', { class: 'rp-titre' }, titre), h('span', { class: 'rp-pas', role: 'img', 'aria-label': `Étape ${ETAPES.indexOf(b.etape) + 1} sur 5` }, ...ETAPES.map((e) => h('i', { class: ETAPES.indexOf(e) <= ETAPES.indexOf(b.etape) ? 'on' : undefined }))));
  const choixCouleur = (titre: string, val: number, prendre: (s: number) => void) => h('div', { class: 'rp-q' }, h('b', null, titre),
    h('div', { class: 'rp-couleurs', role: 'radiogroup', 'aria-label': titre, style: { '--n': String(b.r.n === 4 ? 4 : 3) } }, ...autour().map((s) => h('button', { class: 'rp-c', type: 'button', role: 'radio', 'aria-checked': String(s === val), style: { '--cc': COL[couleur(s)].c }, onclick: () => prendre(s) },
      bille(couleur(s), { size: 30 }), h('span', null, nom(s))))));

  // ---------- 1. La table ----------
  const table = () => {
    const taille = (n: 4 | 6) => h('button', { class: 'une-go' + (b.r.n === n ? ' une-go--hot' : ''), type: 'button', 'aria-pressed': String(b.r.n === n), onclick: () => {
      if (b.r.n === n) return;
      const c = couleur(b.moi), k = SEAT_COLORS[n].indexOf(c);
      Object.assign(b, { r: repriseVide(n), moi: Math.max(0, k), couleur: Math.max(0, k), milieu: null, donneur: -1, tour: -1, mains: [], passage: 0 });
      dessiner();
    } }, h('b', null, `${n} joueurs`), h('small', null, `${n / 2} équipes de 2`));
    return [entete('Vraie partie', () => go(ROUTES.home)),
      h('p', { class: 'rp-texte' }, 'Vous ne pouvez pas finir autour du plateau ? On recopie la partie ici en trois étapes, et chacun la termine sur son téléphone.'),
      h('ol', { class: 'rp-trois' }, ...['On pose les billes', 'On dit où en est la donne', 'Chacun choisit ses cartes'].map((t) => h('li', null, t))),
      h('div', { class: 'rp-q' }, h('b', null, 'Vous êtes combien ?'), h('div', { class: 'une-gos' }, taille(4), taille(6))),
      choixCouleur('Et toi, tu as quelle couleur ?', b.moi, (s) => { b.moi = b.couleur = s; dessiner(); }),
      b.r.n === 6 ? h('p', { class: 'rp-note' }, 'D’autres couleurs sur votre plateau ? Gardez l’ordre autour de la table, dans le sens du jeu.') : null,
      // Avant les cartes : avec des jokers, il faut pouvoir en choisir.
      h('div', { class: 'rp-regles' }, button(houseRules(b.variants).length ? `Règles maison : ${houseSummary(b.variants)}` : 'Vous jouez avec des règles maison ?', 'white', () => openModeSheet(b.variants, true, (v) => { b.variants = { ...v, rebondissements: false }; dessiner(); }, undefined,
        { title: 'Vos règles', text: 'Celles avec lesquelles vous jouez autour du plateau.', ok: 'C’est bon !', sansMode: true }), { size: 'sm' })),
      h('div', { class: 'spacer' }), button('Poser les billes', 'primary', () => aller('plateau'), { block: true })];
  };

  // ---------- 2. Le plateau ----------
  const plateau = () => {
    const n = b.r.n, g = geom(n), T = n === 4 ? 15 : 12;
    const plan = h('div', { class: 'rp-plan' });
    for (let k = 0; k < n; k++) {
      const c = COL[couleur(seatOfArm(n, b.moi, k))].c;
      for (const q of [g.arms[k].lpad, g.arms[k].rpad]) plan.append(h('i', { class: 'rp-pad', style: { left: q.x, top: q.y, width: q.w, height: q.h, borderRadius: q.r, transform: `rotate(${q.rot}deg)`, background: c } }));
      const [x, y] = g.track[(k * 16 + g.sj) % g.T];
      plan.append(h('i', { class: 'rp-depart', style: { left: x - T / 2 - 3, top: y - T / 2 - 3, width: T + 6, height: T + 6, background: c } }));
    }
    plan.append(h('img', { class: 'rp-bois', src: urlRendu(`plateau${n}-dessus`), alt: '', draggable: 'false' }));
    for (let s = 0; s < n; s++) b.r.billes[s].forEach((p, i) => {
      const [x, y] = pawnXY(g, b.moi, s, i, p);
      plan.append(bille(couleur(s), { size: T, style: { position: 'absolute', left: x - T / 2, top: y - T / 2 } }));
    });
    /** Tous les trous du parcours et des maisons, et leur place sur le plan. */
    const trous: { trou: Trou; x: number; y: number }[] = [];
    for (let sq = 0; sq < g.T; sq++) { const [x, y] = pawnXY(g, b.moi, 0, 0, progressionDe(n, 0, { t: 'piste', sq })!); trous.push({ trou: { t: 'piste', sq }, x, y }); }
    for (let s = 0; s < n; s++) g.lanes[armOf(n, b.moi, s)].forEach(([x, y], i) => trous.push({ trou: { t: 'maison', s, i }, x, y }));
    /** Une maison n'accueille que sa couleur : la toucher suffit, pas besoin de la choisir avant. */
    const qui = (trou: Trou) => (trou.t === 'maison' ? trou.s : b.couleur);

    const cadre = h('div', { class: 'rp-plateau', role: 'application', 'aria-label': `Le plateau. Touche un trou pour y poser une bille ${nom(b.couleur).toLowerCase()}.` }, plan);
    // Les trous sont petits sous un doigt : une loupe montre celui qu'on vise, juste au-dessus ; on glisse, puis on lâche.
    let loupe: HTMLElement | null = null, copie: HTMLElement | null = null, fantome: HTMLElement | null = null, vise: typeof trous[number] | null = null;
    const LOUPE = 118, ZOOM = 2.5;
    const viser = (e: PointerEvent) => {
      const r = cadre.getBoundingClientRect(), k = 360 / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
      const q = trous.reduce((a, t) => (Math.hypot(t.x - x, t.y - y) < Math.hypot(a.x - x, a.y - y) ? t : a));
      vise = Math.hypot(q.x - x, q.y - y) < 30 ? q : null;
      if (!loupe) {
        copie = plan.cloneNode(true) as HTMLElement;
        fantome = h('div', { class: 'rp-fantome' });
        copie.append(fantome);
        loupe = h('div', { class: 'rp-loupe', 'aria-hidden': 'true' }, copie);
        cadre.append(loupe);
      }
      loupe.hidden = !vise;
      if (!vise) return;
      const px = cadre.clientWidth / 360, lx = Math.max(LOUPE / 2, Math.min(cadre.clientWidth - LOUPE / 2, x * px)), dessus = y * px > LOUPE + 10;
      Object.assign(loupe.style, { left: `${lx - LOUPE / 2}px`, top: `${y * px + (dessus ? -LOUPE - 34 : 44)}px` });
      copie!.style.transform = `translate(${LOUPE / 2 - vise.x * ZOOM}px, ${LOUPE / 2 - vise.y * ZOOM}px) scale(${ZOOM})`;
      // Sur une bille déjà posée : on la reprend, elle s'entoure.
      const la = quiEstLa(b.r, vise.trou);
      fantome!.className = la ? 'rp-fantome rp-fantome--reprend' : 'rp-fantome';
      fantome!.replaceChildren(...(la ? [] : [bille(couleur(qui(vise.trou)), { size: T })]));
      Object.assign(fantome!.style, { left: `${vise.x - T / 2}px`, top: `${vise.y - T / 2}px`, width: `${T}px`, height: `${T}px` });
    };
    const finir = (poserIci: boolean) => {
      loupe?.remove();
      loupe = null;
      const q = vise;
      vise = null;
      if (!poserIci || !q) return;
      // Une bille qu'on touche revient en main, quelle que soit la couleur choisie ; un trou vide en reçoit une.
      const la = quiEstLa(b.r, q.trou), s = la ? la.s : qui(q.trou), suite = poser(b.r, s, q.trou);
      if (!suite) return toast(`Les 4 billes ${{ Rouge: 'rouges', Bleu: 'bleues', Jaune: 'jaunes', Vert: 'vertes', Violet: 'violettes', Rose: 'roses' }[nom(s)]} sont posées. Touches-en une pour la reprendre.`, 2800);
      b.r = suite;
      b.couleur = s;
      // Elles sont toutes posées : on passe à la couleur suivante qui en a encore.
      if (!la && !enReserve(suite, s)) b.couleur = autour().find((x) => enReserve(suite, x)) ?? s;
      dessiner();
    };
    cadre.addEventListener('pointerdown', (e) => { cadre.setPointerCapture(e.pointerId); e.preventDefault(); viser(e); });
    cadre.addEventListener('pointermove', (e) => { if (loupe) viser(e); });
    cadre.addEventListener('pointerup', () => finir(true));
    cadre.addEventListener('pointercancel', () => finir(false));

    return [entete('Les billes', () => aller('table')),
      h('p', { class: 'rp-texte rp-texte--court' }, 'Touche les trous : tu es en bas du plateau. Pour retirer une bille, touche-la.'),
      h('div', { class: 'rp-couleurs rp-palette', role: 'radiogroup', 'aria-label': 'Couleur à poser', style: { '--n': String(n === 4 ? 4 : 6) } }, ...autour().map((s) => h('button', { class: 'rp-c', type: 'button', role: 'radio', 'aria-checked': String(s === b.couleur), 'aria-label': `${nom(s)}, ${enReserve(b.r, s)} en réserve`, style: { '--cc': COL[couleur(s)].c }, onclick: () => { b.couleur = s; dessiner(); } },
        bille(couleur(s), { size: n === 4 ? 28 : 24 }), h('span', null, `× ${enReserve(b.r, s)}`)))),
      cadre,
      h('div', { class: 'spacer' }),
      button('C’est la même chose !', 'primary', () => { const non = pourquoiPas(b.r); if (non) return toast(non, 2800); aller('donne'); }, { block: true })];
  };

  // ---------- 3. Où en est la donne ----------
  const donne = () => {
    const opt = (m: boolean, t: string, x: string) => h('button', { class: 'rp-opt', type: 'button', role: 'radio', 'aria-checked': String(b.milieu === m), onclick: () => { b.milieu = m; dessiner(); } }, h('b', null, t), h('span', null, x));
    const pret = b.milieu !== null && b.donneur >= 0 && (!b.milieu || b.tour >= 0);
    return [entete('La donne', () => aller('plateau')),
      h('div', { class: 'rp-q' }, h('b', null, 'Vous avez des cartes en main ?'), h('div', { class: 'rp-opts', role: 'radiogroup', 'aria-label': 'Vous avez des cartes en main ?' },
        opt(true, 'Oui', 'Chacun va choisir les siennes'), opt(false, 'Non', 'L’app distribue la suite'))),
      b.milieu === null ? null : choixCouleur(b.milieu ? 'Qui a distribué ?' : 'À qui de distribuer ?', b.donneur, (s) => { b.donneur = s; dessiner(); }),
      b.milieu ? choixCouleur('À qui de jouer ?', b.tour, (s) => { b.tour = s; dessiner(); }) : null,
      b.milieu === null ? null : h('p', { class: 'rp-note' }, b.milieu ? 'Faites d’abord votre échange de cartes entre partenaires, si ce n’est pas fait. À la donne suivante, l’app repart d’un paquet neuf.' : 'L’app distribue cinq cartes à chacun, d’un paquet neuf.'),
      h('div', { class: 'spacer' }),
      button(b.milieu ? 'Passer aux cartes' : 'Continuer', 'primary', () => {
        Object.assign(b, { mains: Array(b.r.n).fill(null), passage: 0, ouvert: false, choix: [] });
        b.r = { ...b.r, donneur: b.donneur, tour: b.milieu ? b.tour : null };
        aller(b.milieu ? 'cartes' : 'fin');
      }, { block: true, disabled: !pret })];
  };

  // ---------- 4. Chacun ses cartes ----------
  const cartes = () => {
    const ordre = autour(), s = ordre[b.passage];
    // Entre deux joueurs, un rideau : rien de ce qu'a choisi le précédent ne reste à l'écran.
    if (!b.ouvert) return [entete('Les cartes', () => { if (!b.passage) return aller('donne'); b.passage--; b.choix = []; dessiner(); }),
      h('div', { class: 'rp-rideau', style: { '--cc': COL[couleur(s)].c } }, h('i', { class: 'rays' }),
        h('span', null, b.passage ? 'Passe le téléphone à' : 'On commence par toi'), bille(couleur(s), { size: 116 }), h('b', null, nom(s)), h('small', null, 'Les autres, on ne regarde pas !')),
      h('div', { class: 'spacer' }),
      button(b.passage ? 'C’est moi !' : 'Choisir mes cartes', 'primary', () => { b.ouvert = true; b.choix = []; dessiner(); }, { block: true })];
    const look = (r: Rank) => cardLook(r === 'X' ? 'XJ0' : r + 'S0');
    return [entete(`Tes cartes, ${nom(s)}`, () => { b.ouvert = false; b.choix = []; dessiner(); }),
      h('p', { class: 'rp-texte rp-texte--court' }, 'Touche chaque carte que tu as en main. La couleur (pique, cœur…) ne compte pas.'),
      h('div', { class: 'rp-clavier', role: 'group', 'aria-label': 'Les cartes' }, ...valeurs(b.variants).map((r) => h('button', { type: 'button', class: 'rp-touche', disabled: b.choix.length >= MAIN_MAX, 'aria-label': `Ajouter : ${look(r).t}`, onclick: () => { b.choix.push(r); dessiner(); } }, h('b', null, r === 'X' ? '★' : look(r).r), h('small', null, look(r).badge)))),
      h('div', { class: 'rp-main', 'aria-label': 'Ta main' }, b.choix.length ? b.choix.map((r, i) => h('button', { type: 'button', 'aria-label': `Retirer : ${look(r).t}`, onclick: () => { b.choix.splice(i, 1); dessiner(); } }, playingCard(r === 'X' ? 'XJ0' : r + 'S0'))) : h('span', null, 'Ta main apparaîtra ici. Touche une carte pour la retirer.')),
      h('div', { class: 'spacer' }),
      button(b.choix.length ? `C’est bon, ${pluriel(b.choix.length, 'carte')}` : 'Je n’ai plus de carte', b.choix.length ? 'primary' : 'white', () => {
        b.mains[s] = b.choix;
        Object.assign(b, { choix: [], ouvert: false });
        if (++b.passage < b.r.n) return dessiner();
        const trop = enTrop(b.r.n, b.variants, b.mains.map((m) => m ?? []));
        if (trop.length) {
          toast(`Il y a trop de ${trop.map((r) => NOM_CARTE[r] ?? r).join(', ')} en tout : quelqu’un s’est trompé. On refait un tour.`, 4200);
          Object.assign(b, { mains: Array(b.r.n).fill(null), passage: 0 });
          return dessiner();
        }
        aller('fin');
      }, { block: true })];
  };

  // ---------- 5. On relit, et on ouvre ----------
  const fin = () => {
    const nb = (s: number) => b.mains[s]?.length ?? 0, tailles = autour().map(nb).filter(Boolean), ecart = b.milieu && tailles.length > 1 && Math.max(...tailles) - Math.min(...tailles) > 1;
    const go_ = button('Ouvrir la table', 'primary', async () => {
      go_.disabled = true;
      try {
        await ouvrir(etatDeReprise(b.r, b.variants, b.milieu ? b.mains.map((m) => m ?? []) : null), b.variants, b.moi);
        garde = null;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'La table n’a pas pu s’ouvrir. Réessaie.', 3000);
        go_.disabled = false;
      }
    }, { block: true });
    return [entete('On y est !', () => aller('donne')),
      h('div', { class: 'rp-liste' }, ...autour().map((s) => h('div', { class: 'rp-ligne' }, bille(couleur(s), { size: 30 }),
        h('div', null, h('b', null, nom(s), s === b.moi ? h('em', null, 'toi') : null), h('span', null, resume(b.r, s))),
        h('span', { class: 'rp-ligne__c' }, b.milieu ? pluriel(nb(s), 'carte') : '', s === (b.milieu ? b.tour : (b.donneur + 1) % b.r.n) ? h('em', null, b.milieu ? 'à jouer' : 'commence') : null)))),
      h('p', { class: 'rp-note' }, ecart ? 'Quelqu’un a bien plus de cartes qu’un autre : vérifiez avant de continuer.' : `Équipes : ${Array.from({ length: b.r.n / 2 }, (_, t) => `${TEAM_NAMES[t]} (${nom(t).toLowerCase()} et ${nom(t + b.r.n / 2).toLowerCase()})`).join(', ')}.`),
      h('div', { class: 'spacer' }), h('p', { class: 'rp-texte rp-texte--court' }, 'La table s’ouvre, tu montres son code, et chacun retrouve sa couleur et ses cartes sur son téléphone.'), go_];
  };

  function dessiner() {
    const vues: Record<Etape, () => (HTMLElement | null)[]> = { table, plateau, donne, cartes, fin };
    el.replaceChildren(...vues[b.etape]().filter((x): x is HTMLElement => !!x));
    el.dataset.etape = b.etape;
  }
  dessiner();
  return el;
}
