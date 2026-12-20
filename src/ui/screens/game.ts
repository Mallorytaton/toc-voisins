// 06 Plateau de jeu : rendu de la maquette, sélection des coups, animations.
import type { GameSource, RematchVote, TableMsg } from '../../app/game-source';
import { draftProfile } from '../../app/profile';
import { noteCapture, rivalOf } from '../../app/rivaux';
import {
  type Column, type Option, type SevenMove, type Share, LETTERS, canAdd, canReach, canWalk, lapChoices, optionsWith, pawnKey, pickOption, sevenOptions, sevenPawns,
  splitTable, stepsOf,
} from '../../app/seven';
import {
  type Card, type CarteRebond, type Effet, type EvtRebond, type GameState, type Move, type PawnRef, type Rank, type RebondAction, HOME_SIZE, NOM_REBOND, applyMove, arriereDe, botMove, botRebond,
  controlledSeat, defausseUne, dernierEvt, enQuart, gene, homeEntry, homeIndex, inHome, isLap, isRescue, leavesHome, legalMovesFor, partner, progressAt, quartDe, rankOf, rebondActions, rebondTenu,
  refusRebond, rescuePawn, sameRef, stepForward, teamOf, trackLen, DEAL_CYCLE, decksFor,
} from '../../engine';
import { type Fx, playFx } from '../board/fx';
import { FLAT, SEATED, type Tilt, armOf, geom, pawnXY, planeShift, projector, seatedAvs, shiftCss, tilted, trackIndex } from '../board/geom';
import { paintedGeom } from '../board/painted';
import { anime, bille3d, charger, chargerMot, film, fondImage, mot3d, motPret, rouler } from '../rendus';
import { askRelief, relief, reliefAvailable, reliefOn, setReliefPref } from '../board/relief';
import { criOf, lookOf } from '../../app/shop';
import { deNom, h, toast as pageToast } from '../dom';
import { COL, SEAT_COLORS, TEAM_BG, TEAM_INK, TEAM_NAMES, cardLook } from '../kit/data';
import { ICONS, avatar, bille, billeSkin, button, cardBack, icon, pauseButton, playingCard, segmented, suitIcon } from '../kit/kit';
import { type Humeur, regarder, setHumeur } from '../kit/perso';
import { boomFx } from '../board/boom';
import { IMAGES_LANCERS, lancers, vignette } from '../board/lancers';
import { type Assis, annoncePremier, etiquettePronos, feuillePronos, feuilleVerdict } from '../pronos';
import { LANCERS, type Lancer, TOUS_LANCERS, apresBoum, ciblesDe, riposte, texteJet } from '../../app/lancers';
import { premierBoum, pronosOn, setPronosOn, verdicts } from '../../app/pronos';
import { type Pose as PoseCarte, cartes3d } from '../board/cartes3d';
import { etincelles } from '../board/etincelles';
import * as Rb from '../board/rebonds';
import { carteRebond, chargerRebonds, dosRebond, familleDe, miniRebond, raison } from '../kit/rebond';
import { choix, ecrire, lire } from '../kit/recette';
import { openModeSheet, openRulesSheet } from './rules';
import { houseRules, modeName } from '../../app/modes';
import { music, musicTension, sfx, soundSettings } from '../sound';
import { type Haptic, canTick, haptic, tickUnder } from '../haptics';
import { openTableSheet } from '../table-invite';
import { allowLandscape } from '../orientation';
import { type Pose, type Shape, closedFoldable, noteOpened, panes as foldPanes, pose as foldPose, shapeOf, viewSize, watchFold } from '../fold';
import { fond } from '../fond';
import { type Planche, type PlancheActor, type PlancheCase, burstEl, plancheDouble, plancheEl, sharePlanche } from '../planche';
import { GAINS } from '../../app/progress';

const STAGE_W = 393;
const STAGE_H = 750;
/** Le cadre du plateau (360 × 360) dans la scène */
const BOARD_X = 16;
const BOARD_Y = 70;
/** Le haut de la rangée d'actions (chat, consigne, bouton) dans la scène */
const ACTIONS_Y = 424;
/** Largeur d'une carte de la main */
const CARD_W = 98;
/** Épaisseur de la dalle du plateau, dans les unités du plan (elle se voit sur une douzaine de pixels, de sa place) */
const SLAB = 19;
/** Plateau en relief : de combien le regard tourne (gauche, droite) et monte ou descend, en degrés, téléphone incliné à fond */
const LOOK_YAW = 7, LOOK_PITCH = 5;
const VIEW_KEY = 'toc.vue';
const BOUM_KEY = 'toc.boum';
/** Réglage « Vue du plateau » : inclinée depuis sa place (par défaut), ou de dessus. */
const viewPref = (): 'inclinee' | 'plat' => { try { return localStorage.getItem(VIEW_KEY) === 'plat' ? 'plat' : 'inclinee'; } catch { return 'inclinee'; } };
/** Vue de dessus sur un téléphone : le plateau entier, dans la même place que la vue inclinée. */
const FLAT_PHONE: Tilt = { deg: 0, dist: 1400, k: 0.84 };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const r1 = (n: number) => Math.round(n * 10) / 10;
const key = (r: PawnRef) => `${r.s}.${r.i}`;
const JOKER_ORDER: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
const RANK_SHORT: Partial<Record<Rank, string>> = { K: 'R', Q: 'D', J: 'V' };
/** « les billes jaunes » */
const BILLES_DE = { coral: 'rouges', blue: 'bleues', yellow: 'jaunes', teal: 'turquoises', violet: 'violettes', rose: 'roses' } as const;
/** Trous de la maison, du bout du bras vers le centre */
const HOME_HOLES = ['1er trou', '2e trou', '3e trou', 'fond'];

/** onRebuild : la revanche change de mode, l'écran est à refaire (le décor des Rebondissements se pose à la construction). */
export function gameScreen(src: GameSource, o: { onQuit: () => void; onRebuild?: () => void }): { el: HTMLElement; cleanup: () => void } {
  const N = src.state.n as 4 | 6;
  // Écran de table (tablette, sans place) : le plateau seul, vu depuis la place 0, sans main ni « à toi ».
  const watching = src.mySeat < 0;
  const me = watching ? 0 : src.mySeat;
  // ---------- Retour haptique (src/ui/haptics.ts) ----------
  // Jamais sur l'écran de table : posé au milieu des joueurs, il n'est dans la main de personne.
  /** Un geste du joueur, ou un évènement qui le concerne (son tour, la donne, la fin). */
  const tap = (name: Haptic) => { if (!watching) haptic(name); };
  /** Le coup en cours d'animation se sent-il dans la main ? (pas un coup rejoué à la fin) ; mine : c'est toi qui le joues. */
  let felt = { on: false, mine: false };
  /** Un instant du coup animé : pour celui qui le joue, et (also) pour celui dont une bille est concernée. */
  const feel = (name: Haptic, also = false) => { if (felt.on && (felt.mine || also)) haptic(name); };
  /** iPhone : le tic du toucher sous chaque bouton redessiné avec la partie (tableau du 7, choix, manette). */
  const equip = () => {
    if (canTick()) for (const box of [svPanel, choicePop, padPanel]) box.querySelectorAll<HTMLElement>('button').forEach((b) => tickUnder(b));
  };
  // Plateau peint (boutique, à 4) : la photo du plateau, tournée pour que sa couleur soit en bas.
  const pg = !watching && N === 4 && lookOf(draftProfile().look).plateau === 'peint' ? paintedGeom(SEAT_COLORS[4][me]) : null;
  /** Le plateau dans son plan (trous, fonds teintés) ; `g`, plus bas, donne les mêmes positions vues à l'écran. */
  let flat = pg ? pg.g : geom(N);
  const L = trackLen(N);
  /** Quart de tour (Rebondissement) : le plateau a tourné d'une place, les billes du voisin de gauche sont devant soi. */
  let pivot: 0 | 1 = 0;
  /** La place dont les billes sont en bas du plateau. */
  const vu = () => (me + pivot) % N;
  const Z = N === 4
    ? { hs: 12, ss: 15, rs: 12, ps: pg ? 17 : 16.5, av: pg ? 32 : 50, lift: 11 }
    : { hs: 10.5, ss: 13, rs: 10.5, ps: 13.5, av: 34, lift: 8 };
  // Vue du plateau : inclinée, comme assis à sa place, ou de dessus (réglage dans la pause).
  // L'écran de table, posé à plat au milieu des joueurs, reste vu de dessus.
  const tiltFor = (): Tilt => (watching ? FLAT : viewPref() === 'plat' ? FLAT_PHONE : SEATED);
  let proj = projector(tiltFor());
  /** La vue de la maquette : à 4, depuis sa place, sur le plateau dessiné. */
  const mockView = () => N === 4 && !!tiltFor().deg && !pg && !watching;
  /** Vue de sa place : les billes dépassent un peu de leurs trous, comme sur la maquette (elles restent lisibles au fond). */
  const pawnBoost = () => (tiltFor().deg && !pg ? (N === 4 ? 1.2 : 1.1) : 1);
  // Pliants (src/ui/fold.ts) : la tenue en cours ('' hors pliant) et la forme de la double page.
  let fold: Exclude<Pose, 'phone'> | '' = '';
  let foldShape: Shape = 'duo';
  /** Ce que la case du plateau montre de la scène, dans le repère du plateau : les persos et les bulles n'en sortent pas. */
  const PHONE_VIS = { x0: -BOARD_X, x1: 360 + BOARD_X, y0: -BOARD_Y, y1: STAGE_H - BOARD_Y };
  let vis = PHONE_VIS;
  /** Échelle de la scène dans la case du plateau (pliants). */
  let foldScale = 1;
  /**
   * Où se tiennent les persos : dans les coins du plateau (téléphone, livre, clapet), dans les marges de la case
   * (double page), ou nulle part quand chacun a sa fiche à côté du plateau (double page large, chevalet).
   */
  const avMode = (): 'coins' | 'marges' | 'fiches' =>
    (fold === 'open' ? (foldShape === 'wide' ? 'fiches' : 'marges') : fold === 'tent' ? 'fiches' : 'coins');
  /** Double page : les marges de la case, de part et d'autre du plateau (repère du plateau). */
  const MARGIN_L = -26, MARGIN_R = 386;
  /**
   * Double page : les persos quittent le plateau pour les marges de la case, comme sur la maquette. À 4 : un adversaire
   * de chaque côté, le partenaire au fond, juste à gauche de la pliure. Vue de dessus, le plateau monte jusqu'en haut
   * de la case : le partenaire passe dans la marge de gauche.
   */
  const marginAvs = (avs: [number, number][]): [number, number][] => avs.map(([x, y], arm): [number, number] => {
    if (N === 4) return ((tiltFor().deg ? [[149, 53], [MARGIN_R, 135], [x, y], [MARGIN_L, 189]] : [[MARGIN_L, 66], [MARGIN_R, 135], [x, y], [MARGIN_L, 222]]) as [number, number][])[arm];
    return x < 120 ? [MARGIN_L, y] : x > 240 ? [MARGIN_R, y] : [Math.abs(x - 180) < 34 ? 146 : x, y];
  });
  /**
   * Les positions vues à l'écran. Vue inclinée : les persos passent au fond et dans le coin proche (seatedAvs).
   * À 6, ton perso quitte le bout de son bras pour le coin proche, à gauche, comme à 4 : le milieu du bord reste
   * libre pour les messages de la partie.
   */
  /** Où se tiennent les persos, dans le plan du plateau (avant projection). */
  const planeAvs = (): [number, number][] => {
    const t = tiltFor();
    let avs = t.deg && !pg ? seatedAvs(flat) : flat.avs;
    if (N === 6 && !watching) avs = avs.map((p, k): [number, number] => (k === N / 2 ? (t.deg ? [24, 360] : [17, 357]) : p));
    return avs;
  };
  const seen = () => {
    const t = tilted({ ...flat, avs: planeAvs() }, tiltFor());
    return avMode() === 'marges' ? { ...t, avs: marginAvs(t.avs) } : t;
  };
  let g = seen();
  const tint = (s: number) => COL[SEAT_COLORS[N][s]];
  const nick = draftProfile().nick || 'Toi';
  const nameOf = (s: number) => (s === me && !watching ? nick : src.players[s].name);

  let view: GameState = src.state;
  let shown: Card = view.lastCard;
  let busy = false;
  let dealing = false;
  let disposed = false;

  // ---------- Scène ----------
  const stage = h('div', { class: 'game__stage' });
  const frame = h('div', { class: 'game__frame' }, stage);
  const root = h('div', { class: 'game' }, frame);
  /** Contenu de l'écran de fin : mis à l'échelle de tout l'écran (son fond, lui, couvre tout l'écran). */
  let victoryInner: HTMLElement | null = null;

  // ---------- Mise en page ----------
  // Téléphone : la scène entière, à l'échelle de l'écran. Téléphone couché (manette) : la scène coupée en deux régions,
  // le haut (barre, billes à choisir) et le bas (consigne, main), dans deux volets : le bas est la même scène
  // décalée, les coordonnées ne changent pas, rien n'est reconstruit. Écran de table : le plateau et le journal.
  // Pliants et tablettes (src/ui/fold.ts) : la grille de la maquette « TOC sur pliants », où la scène ne garde que le
  // plateau (voir « Pliants : l'album ouvert », plus bas).
  const SPLIT_Y = 416;
  /** Journal de la partie, affiché en permanence sur l'écran de table. */
  const tableJournal = h('div', { class: 'table-journal', hidden: true });
  root.append(tableJournal);
  const LOW_H = 760 - SPLIT_Y;
  /** Écran de table : le plateau seul, des noms au-dessus des avatars du haut à ceux du bas (sans barre ni main). */
  const TABLE_Y = 26;
  const TABLE_H = 470;
  const stage2 = h('div', { class: 'game__stage' });
  const frame2 = h('div', { class: 'game__frame', hidden: true }, stage2);
  root.append(frame2);
  /** Éléments du bas (indice, main), rangés dans le second volet quand il y en a deux. */
  const lowEls: HTMLElement[] = [];
  let layout = '';
  /** Le chat suit la mise en page (rangé plus bas, une fois le chat construit). */
  let layoutHook: () => void = () => {};
  type Box = { x: number; y: number; w: number; h: number };
  const probe = (css: string) => {
    const p = h('div');
    p.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;${css}`;
    document.body.append(p);
    const r = p.getBoundingClientRect(), cs = getComputedStyle(p);
    const out = { x: r.left, y: r.top, w: r.width, h: r.height, t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0, r: parseFloat(cs.paddingRight) || 0 };
    p.remove();
    return out;
  };
  /** La grille des pliants : montée plus bas, une fois les éléments de la partie créés. */
  let foldUi: { mount: (on: boolean) => void; fit: (p: Exclude<Pose, 'phone'>) => void } | null = null;
  const isFold = (k: string): k is Exclude<Pose, 'phone'> => k === 'open' || k === 'book' || k === 'tent' || k === 'flip';
  const panes = (): { kind: string; a?: Box; b?: Box; j?: Box } | null => {
    const W = root.clientWidth, H = root.clientHeight;
    const sa = probe('padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)');
    const { t, b } = sa;
    const clip = (x: Box): Box => { const y = Math.max(x.y, t), y2 = Math.min(x.y + x.h, H - b); return { x: x.x, y, w: x.w, h: y2 - y }; };
    // Écran de table : le plateau et le journal de la partie (à côté en largeur, dessous en hauteur).
    if (watching) {
      const full = clip({ x: 0, y: 0, w: W, h: H });
      if (W >= H) {
        const J = Math.min(400, Math.round(W * 0.32));
        return { kind: 'table', a: { ...full, w: full.w - J - 8 }, j: { x: full.x + full.w - J, y: full.y + 16, w: J - 16, h: full.h - 32 } };
      }
      const JH = Math.round(full.h * 0.3);
      return { kind: 'table', a: { ...full, h: full.h - JH }, j: { x: 16, y: full.y + full.h - JH + 4, w: W - 32, h: JH - 20 } };
    }
    // Manette en paysage : la barre et les billes à gauche, les cartes en grand à droite.
    if (manette() && W > H) {
      const [L, R, T, B] = [sa.l, sa.r, sa.t, sa.b];
      const w = W - L - R, hh = H - T - B, wa = Math.round(w * 0.44);
      return { kind: 'manette', a: { x: L, y: T, w: wa - 4, h: hh }, b: { x: L + wa + 4, y: T, w: w - wa - 4, h: hh } };
    }
    if (document.documentElement.dataset.rot) return null;
    // Pliant (grand ouvert, en livre, en chevalet, à clapet) ou tablette : la grille s'occupe de tout.
    const p = foldPose();
    return p === 'phone' ? null : { kind: p };
  };
  /** Montre la région [y0, y0 + hReg] de la scène `st`, centrée et à la plus grande échelle possible dans `fr`. */
  const showRegion = (st: HTMLElement, fr: HTMLElement, y0: number, hReg: number, wReg = STAGE_W) => {
    const w = fr.clientWidth, ht = fr.clientHeight;
    const s = Math.min(w / wReg, ht / hReg);
    st.style.transform = `translate(${(w - wReg * s) / 2}px,${(ht - hReg * s) / 2 - y0 * s}px) scale(${s})`;
  };
  const putFrame = (fr: HTMLElement, x: Box) => {
    fr.style.cssText = `inset:auto;left:${x.x}px;top:${x.y}px;width:${x.w}px;height:${x.h}px`;
  };
  const fit = () => {
    const P = panes();
    if (layout && (P?.kind === 'manette') !== (layout === 'manette')) requestAnimationFrame(() => { if (!disposed) render(); });
    const kind = P?.kind ?? 'phone';
    if (kind !== layout) {
      // Plier, déplier, tourner : les éléments changent de place, la partie continue (carte choisie comprise).
      const ended = !!victoryEl && layout !== '';
      if (ended) closeVictory();
      if (isFold(kind) !== isFold(layout)) foldUi?.mount(isFold(kind));
      // L'écran de fin se remontre à la nouvelle taille.
      if (ended) requestAnimationFrame(() => { if (!disposed && lastEnd && !victoryEl && view.phase === 'over') showVictory(lastEnd.st, lastEnd.won); });
      if (!isFold(kind)) (P?.b ? stage2 : stage).append(...lowEls);
      frame2.hidden = !P?.b;
      root.dataset.layout = kind;
      if (layout) {
        root.classList.remove('game--relayout');
        void root.offsetWidth;
        root.classList.add('game--relayout');
      }
      layout = kind;
    }
    tableJournal.hidden = !P?.j;
    if (P?.j) tableJournal.style.cssText = `left:${P.j.x}px;top:${P.j.y}px;width:${P.j.w}px;height:${P.j.h}px`;
    if (isFold(kind)) foldUi?.fit(kind);
    else if (P?.a) {
      putFrame(frame, P.a);
      if (P.kind === 'table') showRegion(stage, frame, TABLE_Y, TABLE_H - TABLE_Y);
      else showRegion(stage, frame, 0, SPLIT_Y);
      if (P.b) {
        putFrame(frame2, P.b);
        showRegion(stage2, frame2, SPLIT_Y, LOW_H);
      }
    } else {
      frame.style.cssText = '';
      const w = frame.clientWidth, ht = frame.clientHeight;
      const s = Math.min(w / STAGE_W, ht / STAGE_H);
      stage.style.transform = `translate(${(w - STAGE_W * s) / 2}px,${Math.max(0, (ht - STAGE_H * s) / 2)}px) scale(${s})`;
    }
    layoutHook();
    if (victoryInner && !victoryInner.dataset.pli) {
      const fr = victoryInner.parentElement!, w = fr.clientWidth, ht = fr.clientHeight;
      const s = Math.min(w / STAGE_W, ht / STAGE_H);
      victoryInner.style.transform = `translate(${(w - STAGE_W * s) / 2}px,0) scale(${s})`;
      // Le contenu prend toute la hauteur : le titre en haut, les boutons et le chat en bas.
      victoryInner.style.height = `${ht / s}px`;
      calerFin();
    }
  };
  /** Fin de partie : tout doit se voir d'un coup. Quand la hauteur manque, c'est la planche qui rapetisse, jamais les boutons ni le chat. */
  function calerFin() {
    const pl = victoryInner?.querySelector<HTMLElement>(':scope > .planche'), bas = victoryInner && [...victoryInner.querySelectorAll<HTMLElement>(':scope > .victory__actions, :scope > .victory__links')].pop();
    if (!victoryInner || !pl || !bas || victoryInner.dataset.pli) return;
    pl.style.width = pl.style.margin = pl.style.transform = '';
    const large = pl.offsetWidth, trop = bas.offsetTop + bas.offsetHeight + 8 - victoryInner.clientHeight;
    // De la place en trop : la planche se pose au milieu de ce qui reste, au lieu de laisser un trou sous elle.
    if (trop <= 0) { pl.style.marginTop = `${Math.round(((victoryInner.querySelector<HTMLElement>(':scope > .victory__vide')?.offsetHeight ?? 6) - 6) * 0.45)}px`; return; }
    // Plus large puis réduite d'autant : elle garde toute la largeur de l'écran.
    const place = pl.offsetHeight - trop;
    let k = place / pl.offsetHeight;
    for (let i = 0; i < 3; i++) { pl.style.width = `${large / k}px`; k = Math.min(1, Math.max(0.6, place / pl.offsetHeight)); }
    pl.style.width = `${large / k}px`;
    pl.style.margin = `0 ${(large - large / k) / 2}px ${place - pl.offsetHeight}px`;
    pl.style.transform = `scale(${k})`;
  }
  allowLandscape(true);
  // Pendant une partie, la page ne défile pas (sinon l'iPhone peut la décaler en tournant).
  document.documentElement.classList.add('in-game');
  // iPhone : pendant une rotation, la taille passe par des valeurs intermédiaires ; on recale quand la mise en page
  // est stable (taille réelle de l'écran de jeu), puis encore un peu après la rotation.
  const sizeWatch = new ResizeObserver(() => { if (!disposed) fit(); });
  sizeWatch.observe(root);
  const settle = () => [120, 350, 800].forEach((ms) => setTimeout(() => {
    if (disposed) return;
    window.scrollTo(0, 0);
    fit();
  }, ms));
  window.addEventListener('orientationchange', settle);
  screen.orientation?.addEventListener?.('change', settle);
  // On plie, on déplie, on redimensionne : la mise en page suit.
  const unwatchFold = watchFold(() => { if (!disposed) fit(); });

  // Le fond de la case est le sol sur lequel le plateau est posé : ses rayons et ses trames le suivent (plateau en relief).
  const ground = h('div', { class: 'g-case__sol' }, h('i'), h('b'), h('b'));
  // Décor : deux trames de points dans les coins, et la case de BD derrière le plateau (ses rayons partent du centre).
  stage.append(
    h('div', { class: 'g-dots', style: { left: -150, top: 470 } }),
    h('div', { class: 'g-dots', style: { right: -170, top: -150 } }),
    h('div', { class: 'g-case', 'aria-hidden': 'true' }, ground),
  );
  // Trêve : la case devient un ciel ; Marche arrière : des chevrons y défilent à l'envers.
  if (view.rebond) stage.append(h('div', { class: 'g-ciel', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', { class: 'g-recule', 'aria-hidden': 'true' }));

  // ---------- Barre du haut ----------
  // La manche et la donne : un récitatif jaune à cheval sur le coin de la case. Le toucher montre les derniers coups.
  const roundEl = h('button', { class: 'g-round', type: 'button', 'aria-expanded': 'false', onclick: () => toggleJournal() });
  // À qui le tour : la consigne et les persos le montrent ; ce texte reste pour les lecteurs d'écran et l'écran de table.
  const turnEl = h('span', { class: 'g-top__turn', role: 'status' });
  const scoreEl = h('div', { class: 'g-score', role: 'img' });
  /** Vue du plateau (inclinée ou de dessus) : rien n'est reconstruit, les billes et les persos se replacent. */
  const retilt = () => {
    proj = projector(tiltFor());
    g = seen();
    applyTilt();
    placeAvatars();
    syncPawns(view);
    applyLean(lean[0], lean[1]);
    render();
  };
  // Journal : les 4 derniers coups joués, pour savoir ce qui s'est passé (demandé par Mallory).
  const journal = h('div', { class: 'g-journal-pop', role: 'dialog', 'aria-label': 'Les 4 derniers coups', hidden: true });
  const journalBtn = roundEl;
  // La barre, comme sur la maquette : la pause à gauche, le score des équipes à droite (à 6, il a trois cases et se resserre).
  // Les règles et les derniers coups sont aussi dans la pause.
  // Entre les deux : les Rebondissements en cours (toucher l'un d'eux le montre en grand).
  const effetsEl = h('div', { class: 'g-effets' });
  const gTop = h('div', { class: 'g-top' + (N === 6 ? ' g-top--six' : '') }, pauseButton(() => openPause()), effetsEl, turnEl, scoreEl);
  stage.append(gTop, roundEl, journal);

  // ---------- Plateau ----------
  const board = h('div', { class: 'board' });
  const pathLayer = h('div');
  const ghostLayer = h('div');
  const pawnLayer = h('div');
  const avLayer = h('div');
  // Les bulles vivent hors du plateau (au-dessus du panneau d'aide aussi), dans son repère : voir .g-bubbles.
  const bubbleLayer = h('div', { class: 'g-bubbles' });
  const fxBoard = h('div', { class: 'fx-layer', style: { zIndex: 1100 } });
  const discard = h('div', { class: 'discard' });
  /** Nombre de cartes restant dans la pioche, sur le paquet du centre */
  const deckCount = h('span', { class: 'pile__count', 'aria-label': 'Cartes dans la pioche' });
  const center = N === 4 ? (pg ? { x: 95, s: 170 } : { x: 105, s: 150 }) : { x: 122, s: 116 };
  // Le plan du plateau (bois, feutre, trous, pioche) est incliné d'un bloc par le navigateur ;
  // les billes, les persos et les effets restent debout, posés aux positions vues à l'écran (g).
  // Le socle : ce qui tourne avec le plateau (le bois, les trous, les couleurs). La pioche et les ombres restent en place.
  const socle = h('div', { class: 'board__socle' },
    h('div', { class: 'board__wood' }),
    h('div', { class: 'board__center', style: { left: center.x, top: center.x, width: center.s, height: center.s } }));
  const plane = h('div', { class: 'board__plane' }, socle);
  const photo = pg ? h('div', { class: 'board__photo', style: { backgroundImage: `url(${import.meta.env.BASE_URL}plateaux/peint.jpg)`, transform: `rotate(${pg.turn}deg)` } }) : null;
  if (pg) {
    // La photo porte déjà les trous, les maisons et les réserves : on ne dessine que les billes par-dessus.
    board.classList.add('board--painted');
    socle.append(photo!);
  }
  // Le plateau sculpté dans Blender (blender/plateau.py) : une image posée sur le plan, transparente là où la couleur des
  // joueurs doit apparaître. Le dessin d'origine reste dessous : il s'affiche si l'image manque.
  const rendu = pg ? null : h('div', { class: 'board__rendu', 'aria-hidden': 'true' });
  const poserRendu = async () => {
    if (!rendu) return;
    const nom = `plateau${N}-${tiltFor().deg ? 'assis' : 'dessus'}`;
    if (!(await charger(nom)) || disposed) return;
    rendu.style.backgroundImage = fondImage(nom);
    board.classList.add('board--rendu');
  };
  const rpads: HTMLElement[] = [], lpads: HTMLElement[] = [];
  /** Ce qui porte la couleur du joueur assis sur chaque bras : sa réserve, sa maison, puis ses trous. */
  const duBras: HTMLElement[][] = Array.from({ length: N }, () => []);
  /** La place dont les billes sont sur ce bras. */
  const placeDuBras = (arm: number) => (arm - armOf(N, vu(), 0) + N) % N;
  flat.arms.forEach((am, arm) => {
    const pad = (b: typeof am.rpad) =>
      h('div', { class: 'pad', style: { left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: b.r, transform: `rotate(${b.rot}deg)` } });
    duBras[arm].push(pad(am.rpad), pad(am.lpad));
    socle.append(...duBras[arm]);
  });
  const colorer = () => duBras.forEach(([rp, lp, ...trous], arm) => {
    const s = placeDuBras(arm), c = tint(s);
    rp.style.background = lp.style.background = c.c;
    rpads[s] = rp;
    lpads[s] = lp;
    for (const t of trous) { t.style.setProperty('--c', c.c); t.style.setProperty('--d', c.d); t.style.setProperty('--l', c.l); }
  });
  /** Un trou du plateau. kind : départ (blanc, cerclé de la couleur du joueur), maison ou réserve (à sa couleur). */
  const hole = (x: number, y: number, z: number, kind = '', arm = -1) => {
    const t = h('div', { class: 'hole' + (kind ? ' hole--' + kind : ''), style: { left: r1(x - z / 2), top: r1(y - z / 2), width: z, height: z } });
    if (arm >= 0) duBras[arm].push(t);
    socle.append(t);
  };
  flat.track.forEach(([x, y], i) => (i % 16 === flat.sj ? hole(x, y, Z.ss, 'start', Math.floor(i / 16)) : hole(x, y, Z.hs)));
  flat.lanes.forEach((ln, arm) => {
    ln.forEach(([x, y]) => hole(x, y, Z.hs, 'home', arm));
    flat.res[arm].forEach(([x, y]) => hole(x, y, Z.rs, 'res', arm));
  });
  colorer();
  if (rendu) socle.append(rendu);
  // Les ombres des billes, à plat sur le bois : elles restent au sol quand la bille se soulève ou s'envole.
  const shadeLayer = h('div', { class: 'board__shades', 'aria-hidden': 'true' });
  // Sur le bois : la défausse (une carte à plat) et l'ombre de la pioche. La pioche elle-même est un paquet en volume.
  const pileOf = (...kids: HTMLElement[]) => h('div', { class: 'pile', style: { transform: `scale(${N === 4 ? (pg ? 1 : 0.88) : 0.72})` } }, ...kids);
  plane.append(shadeLayer, pileOf(h('b', { class: 'pback-ombre' }), discard));
  // Rebondissements : leur petit paquet, entre la pioche et la défausse.
  const paquetRebond = view.rebond ? dosRebond(27) : null;
  if (paquetRebond) { paquetRebond.classList.add('pile__rebond'); plane.append(pileOf(paquetRebond)); void chargerRebonds(); }
  // La pioche en volume : des cartes empilées au-dessus du bois (leurs tranches), la carte « TOC » et son compteur tout en haut.
  const deck = h('div', { class: 'board__deck', 'aria-hidden': 'true' },
    ...[1, 3, 5].map((j) => h('i', { style: { '--j': j } }, pileOf(h('b', { class: 'pback-tranche' })))),
    h('i', { style: { '--j': 7 } }, pileOf(cardBack(), deckCount)));
  // La dalle en volume : sa tranche (des couches empilées sous le bois), son contour d'encre et son ombre sur le sol.
  // Chaque couche reprend la perspective du plan, un peu plus bas : la tranche se découvre vraiment quand le regard tourne.
  const slab = h('div', { class: 'board__slab', 'aria-hidden': 'true' },
    h('i', { class: 'board__slab-ombre', style: { '--j': SLAB } }), h('i', { class: 'board__slab-encre', style: { '--j': SLAB } }),
    ...Array.from({ length: 10 }, (_, k) => h('i', { style: { '--j': SLAB - 2 * k } })));
  // Les marques posées à plat (trajets, arrivées) suivent le plan par une seule déformation, depuis le coin du cadre.
  pathLayer.style.transformOrigin = ghostLayer.style.transformOrigin = '0 0';
  // Deux calques d'effets (src/ui/board/etincelles.ts) : `sol`, sous les billes (traînées, poussière, ondes sur le bois),
  // et `eclats`, au-dessus de tout (explosion, étoiles, confettis).
  const aplati = () => (tiltFor().deg ? 0.72 : 1);
  const sol = etincelles(360, 360, 40, aplati), eclats = etincelles(360, 360, 110, aplati);
  fxBoard.append(eclats.el);
  // Tout le plateau passe dans une « caméra » : pendant le partage du 7, elle se rapproche des arrivées.
  const cam = h('div', { class: 'board__cam' }, slab, plane, deck, pathLayer, ghostLayer, sol.el, pawnLayer, avLayer, fxBoard);
  board.append(cam);
  stage.append(board, bubbleLayer);
  const applyTilt = () => {
    const t = tiltFor();
    plane.style.transform = proj.css;
    board.classList.toggle('board--flat', !t.deg);
    void poserRendu();
    // Hors de la vue de la maquette (vue de dessus, plateau peint), le récitatif de la manche remonte au-dessus de la case :
    // les persos y sont dans les coins du plateau, et leurs étiquettes passent juste dessous.
    root.classList.toggle('game--coins', !t.deg || !!pg);
    // La perspective du plan, pour les couches en volume (la tranche de la dalle, la pioche) qui la reprennent.
    for (const [k, v] of [['--pitch', t.deg + 'deg'], ['--yaw', '0deg'], ['--k', String(t.k)], ['--dist', t.dist + 'px']]) cam.style.setProperty(k, v);
  };
  applyTilt();
  let zoomed = '';
  /** Mise en scène d'un BOUM en cours : la caméra lui appartient, le reste de l'écran n'y touche pas. */
  let staged = false;
  let zoomTimer = 0;
  /** Rapproche la caméra de la zone b du plateau (null : tout le plateau). */
  const zoomTo = (b: { x: number; y: number; w: number } | null) => {
    const sig = b ? `${r1(b.x)},${r1(b.y)},${r1(b.w)}` : '';
    if (sig === zoomed) return;
    const was = !!zoomed;
    zoomed = sig;
    clearTimeout(zoomTimer);
    // Le plateau est découpé à sa taille pendant le zoom ; le découpage part de loin pour ne rien couper d'un coup.
    if (b) {
      const k = 360 / b.w;
      if (!was) {
        board.style.clipPath = 'inset(-160px round 44px)';
        void board.offsetWidth;
      }
      board.classList.add('board--zoom');
      board.style.clipPath = 'inset(-4px -12px -8px -12px round 28px)';
      cam.style.transform = `translate(${r1(-b.x * k)}px, ${r1(-b.y * k)}px) scale(${k.toFixed(3)})`;
    } else {
      cam.style.transform = '';
      board.style.clipPath = 'inset(-160px round 44px)';
      zoomTimer = window.setTimeout(() => {
        board.style.clipPath = '';
        board.classList.remove('board--zoom');
      }, 520);
    }
  };
  // Mode manette : une tablette sert de plateau ; à sa place, le téléphone montre les billes jouables, numérotées.
  const padPanel = h('div', { class: 'pad-panel', hidden: true });
  stage.append(padPanel);
  const fxScreen = h('div', { class: 'fx-layer', style: { zIndex: 38 } });
  // Fin de partie serrée : le cadre de la case rougit et bat avec le cœur de la musique (sous le plateau, qui passe devant).
  stage.append(h('div', { class: 'g-tense', 'aria-hidden': 'true' }), fxScreen);
  /** La bille d'une place, telle qu'elle est à cette table. */
  const billeDe = (s: number, humeur: Humeur, size: number) => avatar(avEls[s].char, avEls[s].color, size, humeur);
  // BOUM : ta bille surgit au bas du plateau. Elle jubile quand ton équipe frappe, elle panique quand tu es touché.
  const coupDOeil = (s: number, humeur: Humeur) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    passerLaTete(s, humeur, 1700);
  };
  /** Une bille passe la tête au bas du plateau pendant `ms`. */
  const passerLaTete = (s: number, humeur: Humeur, ms: number) => {
    const face = billeDe(s, humeur, 62), el = h('div', { class: 'boum-peek', 'aria-hidden': 'true' }, face);
    (fold ? stageTop : stage).append(el);
    const a = el.animate?.([
      { translate: '0 60px', opacity: 0, easing: 'cubic-bezier(.3,1.4,.5,1)' }, { translate: '0 0', opacity: 1, offset: 280 / ms },
      { translate: '0 0', opacity: 1, offset: 1 - 240 / ms, easing: 'ease-in' }, { translate: '0 60px', opacity: 0 },
    ], { duration: ms });
    if (a) a.onfinish = () => el.remove();
    else setTimeout(() => el.remove(), ms);
    return { face, x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 };
  };
  // Fin de partie en grand : tout l'écran aux couleurs de l'équipe gagnante.
  let victoryEl: HTMLElement | null = null;
  // Barre d'état de l'app installée : elle prend la couleur de l'écran de fin, puis retrouve la sienne.
  let themeBefore: string | null = null;
  let finVue: ResizeObserver | null = null;
  const setTheme = (col: string) => { const avant = fond(col); themeBefore ??= avant; };
  /** Revanche en ligne : le bouton et qui est d'accord, mis à jour à chaque changement dans la salle. */
  let rematchUi: { btn: HTMLButtonElement; who: HTMLElement } | null = null;
  /** Entre deux parties : ce qu'on joue ensuite, et « Changer » pour celui qui choisit (l'hôte en ligne). */
  let modeUi: HTMLButtonElement | null = null;
  const renderMode = () => {
    const r = src.nextRules?.();
    if (!modeUi || !r) return;
    const n = houseRules(r.variants).length;
    modeUi.replaceChildren(h('span', null, 'On rejoue en ', h('b', null, modeName(r.variants)), n ? ` + ${n} règle${n > 1 ? 's' : ''} maison` : ''), h('em', null, r.mine ? 'Changer' : 'Voir'));
  };
  const modeBtn = () => {
    if (watching || src.initiation || !src.nextRules) return null;
    modeUi = h('button', { class: 'victory__mode', type: 'button', onclick: () => {
      const r = src.nextRules!();
      openModeSheet(r.variants, r.mine, (v) => { src.setNextRules?.(v); renderMode(); }, r.host || undefined);
    } });
    renderMode();
    return modeUi;
  };
  /** « Revanche ! » : celui qui choisit les règles les revoit d'abord (celles d'avant sont déjà cochées) ; les autres disent juste oui. */
  const askRematch = (go: () => void) => {
    const r = src.nextRules?.();
    if (!r?.mine || src.initiation) return go();
    openModeSheet(r.variants, true, (v) => { src.setNextRules?.(v); renderMode(); go(); }, undefined,
      { title: 'La revanche', text: 'Mêmes règles, ou on change ?', ok: 'C’est parti !' });
  };
  const renderRematch = () => {
    renderMode();
    if (!rematchUi || !src.rematchVotes) return;
    const votes: RematchVote[] = src.rematchVotes(), ok = votes.filter((x) => x.ok).length, mine = votes.find((x) => x.me)?.ok;
    // Libellés courts : le bouton partage sa ligne avec « Partager ». Qui est d'accord est écrit juste dessous.
    rematchUi.btn.textContent = mine ? `En attente… ${ok}/${votes.length}` : ok ? `Revanche (${ok}/${votes.length})` : 'Revanche !';
    rematchUi.btn.disabled = !!mine;
    rematchUi.who.replaceChildren(...votes.map((x) =>
      h('span', { class: 'victory__vote' + (x.ok ? ' victory__vote--ok' : '') }, `${x.ok ? '✓' : '…'} ${x.me ? 'Toi' : x.name}`)));
    calerFin();
  };
  /** L'écran de fin en double page est affiché : il a emprunté la table (messages, réactions) à la grille de la partie. */
  let victorySpread = false;
  /** La dernière fin de partie montrée, pour la remontrer à la bonne taille si on plie ou déplie devant elle. */
  let lastEnd: { st: GameState; won: boolean } | null = null;
  const closeVictory = () => {
    rematchUi = null;
    modeUi = null;
    finVue?.disconnect();
    closeEndChat();
    victoryEl?.remove();
    victoryEl = null;
    victoryInner = null;
    if (victorySpread) {
      victorySpread = false;
      // La table retourne à sa place dans la grille de la partie.
      if (fold) requestAnimationFrame(() => { if (!disposed) fit(); });
    }
    if (themeBefore !== null) fond(themeBefore);
    themeBefore = null;
  };
  /** Les bandeaux (« À toi de jouer ! ») passent sous le plateau, sur la consigne ; sur un pliant, en travers du plateau. */
  const bannerY = () => (fold ? BOARD_Y + 196 : 452);
  const fx = (layer: 'board' | 'screen', it: Fx) => {
    if (it.kind === 'float') it = { ...it, x: Math.min(300, Math.max(60, it.x)), y: Math.max(40, it.y) };
    playFx(layer === 'board' ? fxBoard : fxScreen, it);
  };

  // ---------- Billes ----------
  /** Ce que porte un joueur (boutique) : soi-même d'après son profil, les autres d'après la salle. */
  const lookOfSeat = (s: number) => (s === me && !watching ? draftProfile().look : src.players[s]?.look);
  /** Une bille : son élément, son ombre sur le bois, sa position à l'écran (regard droit devant) et dans le plan du plateau. */
  type PawnEl = { outer: HTMLElement; inner: HTMLElement; shade: HTMLElement; y: number; fx: number; fy: number; vol?: boolean; tours?: number };
  const pawnEls = new Map<string, PawnEl>();
  const xy = (s: number, i: number, p: number) => pawnXY(g, vu(), s, i, p);
  for (let s = 0; s < N; s++)
    for (let i = 0; i < 4; i++) {
      const inner = bille3d(billeSkin(bille(SEAT_COLORS[N][s], { size: Z.ps }), lookOfSeat(s)?.bille), lookOfSeat(s)?.bille);
      const outer = tickUnder(h('div', { class: 'pawn', style: { width: Z.ps, height: Z.ps } }, inner));
      outer.addEventListener('click', () => onPawn({ s, i }));
      const shade = h('i', { class: 'pawn-shade' });
      pawnEls.set(`${s}.${i}`, { outer, inner, shade, y: 0, fx: 0, fy: 0 });
      pawnLayer.append(outer);
      shadeLayer.append(shade);
    }
  /** Le regard en cours sur le plateau (plateau en relief), de -1 à 1 : 0, 0 droit devant. */
  let lean: [number, number] = [0, 0];
  /** L'inclinaison du plateau vue avec ce regard. */
  const leanTilt = (): Tilt => { const t = tiltFor(); return { ...t, deg: t.deg + lean[1] * LOOK_PITCH, yaw: lean[0] * LOOK_YAW }; };
  /** Décale une bille de sa place de repos à sa place vue avec le regard en cours (elle reste debout, face à nous). */
  const leanPawn = (e: PawnEl, live: ReturnType<typeof projector> | null) => {
    // En plein vol, la bille suit déjà le regard image par image (porter).
    if (e.vol) return;
    if (!live) { e.outer.style.transform = ''; return; }
    // On suit le milieu de la bille, un peu au-dessus du bois : debout sur son trou, elle bouge un rien plus que son ombre.
    const h0 = Z.ps * 0.9, [x0, y0, s0] = proj.at(e.fx, e.fy, h0), [x1, y1, s1] = live.at(e.fx, e.fy, h0);
    e.outer.style.transform = `translate(${r1(x1 - x0)}px, ${r1(y1 - y0)}px) scale(${(s1 / s0).toFixed(4)})`;
  };
  /** Place une bille sur la progression p (durée de transition en ms, soulèvement en px). */
  const place = (s: number, i: number, p: number, dur = 0, lift = 0, extraZ = 0) => {
    const e = pawnEls.get(`${s}.${i}`)!;
    const [x, y] = xy(s, i, p);
    if (e.vol) { e.vol = false; e.inner.style.transform = e.shade.style.opacity = e.shade.style.scale = ''; }
    e.y = y;
    [e.fx, e.fy] = pawnXY(flat, vu(), s, i, p);
    // Son ombre, à plat sur le bois, du côté opposé à la lumière : elle suit la bille au sol, pas son soulèvement.
    const d = Z.ps * pawnBoost(), sw = d * 0.95, sh = d * (tiltFor().deg ? 0.66 : 0.86);
    e.shade.style.transition = dur ? `left ${dur}ms ease-out, top ${dur}ms ease-out` : 'none';
    e.shade.style.width = r1(sw) + 'px';
    e.shade.style.height = r1(sh) + 'px';
    e.shade.style.left = r1(e.fx + d * 0.36 - sw / 2) + 'px';
    e.shade.style.top = r1(e.fy + d * 0.3 - sh / 2) + 'px';
    if (lean[0] || lean[1]) leanPawn(e, projector(leanTilt()));
    e.outer.style.transition = dur ? `left ${dur}ms ease-out, top ${dur}ms ease-out, translate ${Math.round(dur / 2)}ms ease-out, scale ${dur}ms ease-out` : 'none';
    e.outer.style.left = r1(x - Z.ps / 2) + 'px';
    e.outer.style.top = r1(y - Z.ps * 0.62) + 'px';
    // Plus une bille est loin, plus elle est petite (vue inclinée).
    e.outer.style.scale = (proj.scaleAtY(y) * pawnBoost()).toFixed(3);
    e.outer.style.translate = lift ? `0 ${-lift}px` : '0 0';
    e.outer.style.zIndex = String(Math.round(y) + extraZ);
  };
  /** Les persos suivent des yeux la bille qui bouge (x, y à l'écran), puis regardent de nouveau devant eux. */
  let regardAt = 0, regardFin = 0;
  const suivre = (x: number, y: number) => {
    const t = performance.now();
    if (t - regardAt < 90) return;
    regardAt = t;
    for (let s = 0; s < N; s++) {
      const [ax, ay] = g.avs[armOf(N, me, s)], l = Math.hypot(x - ax, y - ay) || 1;
      regarder(avEls[s].face, (x - ax) / l, (y - ay) / l);
    }
    clearTimeout(regardFin);
    regardFin = window.setTimeout(() => { if (!disposed) avEls.forEach((e) => regarder(e.face, 0, 0)); }, 900);
  };
  /**
   * Une bille en plein mouvement : (x, y) dans le plan du plateau, z au-dessus du bois. Sa taille, sa place et son ombre
   * sortent de la même perspective que le plateau. e : étirée (positif) ou écrasée (négatif) dans la direction `a` (radians).
   */
  const porter = (s: number, i: number, x: number, y: number, z: number, o: { e?: number; a?: number; gros?: number } = {}): [number, number, number] => {
    const b = pawnEls.get(`${s}.${i}`)!, [sx, sy, k] = projector(leanTilt()).at(x, y, z), st = b.outer.style;
    const t = k * pawnBoost() * (o.gros ?? 1), d = Z.ps * pawnBoost();
    b.vol = true;
    suivre(sx, sy);
    st.transition = 'none';
    st.transform = '';
    st.translate = '0 0';
    st.left = (sx - Z.ps / 2).toFixed(2) + 'px';
    st.top = (sy - Z.ps * 0.62).toFixed(2) + 'px';
    st.scale = t.toFixed(3);
    st.zIndex = String(Math.round(proj.at(x, y)[1]) + 500);
    const q = o.e ?? 0, a = o.a ?? Math.PI / 2;
    b.inner.style.transform = q ? `rotate(${a.toFixed(3)}rad) scale(${(1 + q).toFixed(3)},${(1 - q * 0.75).toFixed(3)}) rotate(${(-a).toFixed(3)}rad)` : '';
    // L'ombre reste au sol : plus la bille monte, plus elle s'éloigne de la lumière, rétrécit et pâlit.
    const sh = b.shade.style;
    sh.transition = 'none';
    sh.left = r1(x + d * 0.36 + z * 0.5 - (d * 0.95) / 2) + 'px';
    sh.top = r1(y + d * 0.3 + z * 0.42 - (d * (tiltFor().deg ? 0.66 : 0.86)) / 2) + 'px';
    sh.opacity = Math.max(0.3, 1 - z / 150).toFixed(2);
    sh.scale = (1 - Math.min(0.4, z / 260)).toFixed(3);
    return [sx, sy - Z.ps * 0.12, (Z.ps / 2) * t];
  };
  /** Fait tourner la bille de la distance parcourue, dans le sens de sa marche à l'écran. */
  const tourner = (s: number, i: number, dist: number, angle: number) => {
    const b = pawnEls.get(`${s}.${i}`)!;
    b.tours = (b.tours ?? 0) + dist / (Math.PI * Z.ps * pawnBoost() * 1.25);
    rouler(b.inner, b.tours, angle);
  };
  const syncPawns = (st: GameState) => st.pawns.forEach((row, s) => row.forEach((pw, i) => place(s, i, pw.p)));

  // ---------- Persos ----------
  // Chaque joueur est une bille à visage, posée autour du plateau là où elle ne cache aucun trou.
  // Son humeur suit la partie : elle réfléchit à son tour, panique quand on la vise, enrage quand on la renvoie.
  type SeatEl = { root: HTMLElement; rb: HTMLElement; don: HTMLElement; pulse: HTMLElement; spin: HTMLElement; cards: HTMLElement; chip: HTMLElement; face: HTMLElement; char: typeof src.players[number]['char']; color: typeof src.players[number]['color']; flip: boolean };
  const avEls: SeatEl[] = [];
  for (let s = 0; s < N; s++) {
    const size = Z.av, isMe = s === me && !watching;
    const pl = isMe ? { ...src.players[s], ...draftProfile() } : src.players[s];
    const pulse = h('div', { class: 'seat-av__pulse' });
    const spin = h('div', { class: 'seat-av__spin' });
    // L'étiquette : le nom et le nombre de cartes en main (« Mimi · 4 »). Dessous, une pastille : qui commence la donne
    // (pendant la donne et l'échange), puis qui joue après le joueur actif.
    const cards = h('span');
    const chip = h('i', { class: 'seat-av__chip', hidden: true });
    const name = h('span', { class: 'seat-av__name' }, pl.name, cards);
    const face = avatar(pl.char, pl.color, size);
    const don = h('span', { class: 'seat-av__don' + (N === 6 ? ' seat-av__don--six' : ''), role: 'img' });
    // Il tient un Rebondissement : on ne sait pas lequel.
    const rbEl = h('i', { class: 'seat-av__rb', hidden: true, role: 'img', 'aria-label': 'Tient un Rebondissement', style: { backgroundImage: fondImage('rebond-dos') } });
    // Ton perso n'est pas dessiné sur ton téléphone, comme sur la maquette : la consigne te parle (« À toi, Frédo ! »).
    const rootAv = h('div', { class: 'seat-av', hidden: isMe, style: { width: size, height: size, '--c': tint(s).c, '--d': tint(s).d } },
      pulse, spin, face, don, rbEl, h('div', { class: 'seat-av__tags' }, name, chip));
    avEls[s] = { root: rootAv, rb: rbEl, don, pulse, spin, cards, chip, face, char: pl.char, color: pl.color, flip: false };
    avLayer.append(rootAv);
  }
  /** Le haut et le bas des trous à l'écran (repère du plateau) : les noms et les bulles restent au-dessus ou en dessous. */
  const holesSpan = (): [number, number] => {
    const ys = [...g.track, ...g.lanes.flat(), ...g.res.flat()].map((p) => p[1]);
    return [Math.min(...ys) - 8, Math.max(...ys) + 8];
  };
  /** Pose les persos autour du plateau ; leur nom va du côté où il ne couvre aucun trou. */
  const placeAvatars = () => {
    const [, bot] = holesSpan();
    for (let s = 0; s < N; s++) {
      const [x0, y] = g.avs[armOf(N, me, s)], e = avEls[s], size = Z.av;
      const mode = avMode();
      // Jamais hors de ce qu'on voit : un perso posé dans un coin reste entier (plateau peint, vue inclinée).
      // Double page : il reste dans sa marge, même quand elle est étroite.
      const x = watching ? x0 : mode === 'marges' ? Math.min(vis.x1 - 21, Math.max(vis.x0 + 21, x0)) : Math.min(vis.x1 - size / 2 - 5, Math.max(vis.x0 + size / 2 + 5, x0));
      e.root.style.left = r1(x - size / 2) + 'px';
      e.root.style.top = r1(y - size / 2) + 'px';
      const isMe = s === me && !watching;
      // Au fond : le nom au-dessus du perso, dans la bande libre au-dessus du plateau. Sur les côtés proches :
      // à côté, vers le milieu (à 6, dessous : les persos des côtés sont au bout d'un bras).
      // Vue de la maquette : l'étiquette du partenaire part à sa gauche (sa bulle part à droite) ; celles des adversaires
      // se posent au-dessus d'eux, hors du plateau (dessous, elles couvriraient deux trous).
      const side = mode === 'marges' ? (x < 60 ? 'over-start' : x > 300 ? 'over-end' : 'left')
        : mockView() ? (x < 110 ? 'over-start' : x > 250 ? 'over-end' : 'left')
        // Tout en haut à gauche (vue de dessus), l'étiquette part à droite du perso : au-dessus, le récitatif de la manche
        // la cacherait ; dessous, elle couvrirait la réserve.
        : y < 150 ? (x < 110 ? (y - size / 2 < 40 ? 'right' : 'over-start') : x > 250 ? 'over-end' : 'right')
          : N === 6 && !isMe ? (x < 110 ? 'under-start' : x > 250 ? 'under-end' : 'under') : x < 110 ? 'right' : x > 250 ? 'left' : 'under';
      // Dans les coins proches (toi compris), l'étiquette part sur le côté, descendue sous la dernière rangée de trous.
      const low = y >= 150 && (side === 'right' || side === 'left');
      e.root.dataset.side = low ? side + '-low' : side;
      if (low) e.root.style.setProperty('--tag-top', r1(Math.max(size / 2 - 11, bot + 3 - (y - size / 2))) + 'px');
      // Les persos de droite regardent vers le plateau.
      const flip = x > 200;
      if (flip !== e.flip) { e.flip = flip; e.face.dataset.humeur = ''; }
    }
  };
  placeAvatars();

  // ---------- Le plateau en relief ----------
  // Incliner le téléphone change le point de vue : on regarde le plateau d'un peu plus à gauche, à droite, de plus haut
  // ou de plus bas. Le plan (bois, trous, ombres) reprend sa perspective, la tranche de la dalle se découvre, les billes
  // et les persos se replacent debout, le sol de la case suit : le plateau reste posé, il ne glisse pas sur son fond.
  const applyLean = (x: number, y: number) => {
    lean = [x, y];
    const rest = !x && !y;
    const t0 = tiltFor(), t1 = leanTilt(), live = rest ? null : projector(t1);
    // En mouvement, plus de transition sur le plan : il suit le capteur image par image, comme les billes.
    board.classList.toggle('board--live', !rest);
    plane.style.transform = (live ?? proj).css;
    cam.style.setProperty('--pitch', t1.deg.toFixed(2) + 'deg');
    cam.style.setProperty('--yaw', (t1.yaw ?? 0).toFixed(2) + 'deg');
    pathLayer.style.transform = ghostLayer.style.transform = rest ? '' : shiftCss(planeShift(t0, t1));
    // Le sol est sous la dalle : le coin du cadre du plateau, vu depuis l'intérieur de la case (bord de 3 px).
    ground.style.transform = rest ? '' : shiftCss(planeShift(t0, t1, -SLAB, [BOARD_X - 8, BOARD_Y - 81]));
    pawnEls.forEach((e) => leanPawn(e, live));
    placerEffets();
    // Le reflet des billes glisse un peu avec le regard.
    pawnLayer.style.setProperty('--hx', rest ? '0%' : r1(x * 9) + '%');
    pawnLayer.style.setProperty('--hy', rest ? '0%' : r1(-y * 8) + '%');
    const avs = planeAvs();
    for (let s = 0; s < N; s++) {
      // Dans les marges de la double page, les persos ne sont pas posés sur le plateau : ils ne le suivent pas.
      if (!live || avMode() !== 'coins') { avEls[s].root.style.translate = ''; continue; }
      const [ax, ay] = avs[armOf(N, me, s)], [x0, y0] = proj.at(ax, ay), [x1, y1] = live.at(ax, ay);
      // Un perso collé au bord de l'écran y reste : il ne sort pas du cadre en suivant le plateau.
      const left = parseFloat(avEls[s].root.style.left) || 0, lo = 3 + vis.x0 - left, hi = vis.x1 - Z.av - 3 - left;
      avEls[s].root.style.translate = `${r1(Math.min(Math.max(hi, 0), Math.max(Math.min(lo, 0), x1 - x0)))}px ${r1(y1 - y0)}px`;
    }
  };
  // Pas sur l'écran de table : posé à plat au milieu des joueurs, il ne bouge pas.
  const tilt3d = watching ? null : relief(applyLean);
  tilt3d?.sync();

  // ---------- Toast, émotes, choix ----------
  const toastBox = h('div');
  let toastTimer = 0;
  const toast = (t: string, ms = 1700) => {
    clearTimeout(toastTimer);
    toastBox.replaceChildren(h('div', { class: 'g-toast', role: 'status' }, t));
    toastTimer = window.setTimeout(() => toastBox.replaceChildren(), ms);
  };
  /** Ponctuation française : pas de « ! », « ? » ou « : » seul en début de ligne dans un message. */
  const typo = (t: string) => t.replace(/ (?=[!?:;»])/g, ' ').replace(/« /g, '« ');
  /**
   * Bulle d'un joueur. Elle ne couvre jamais les trous : pour les persos du fond, elle part sur le côté, dans la bande
   * au-dessus du plateau ; pour les autres (toi compris), elle se pose sous le plateau, sur une seule ligne.
   * Un message du chat tient sur deux lignes au fond ; le texte entier reste dans la barre du chat.
   */
  const bubble = (s: number, t: string, ms = 2200, long = false) => {
    if (s < 0) return;
    // Une réaction s'ajoute au fil de la table des pliants (les messages du chat y arrivent par ailleurs).
    if (!long) pushEmote(s, t);
    const mine = s === me && !watching;
    const mode = avMode();
    // Pliant : ton message est dans le fil de la table, sous ton pouce (ton perso n'est pas à l'écran) ;
    // quand les joueurs ont leur fiche, la bulle se pose sous les fiches.
    if (fold && mine) return;
    if (fold && mode === 'fiches') return foldBubble(s, t, ms);
    const [x, y] = g.avs[armOf(N, me, s)], half = Z.av / 2;
    const far = y < 180 && !mine;
    const b = h('div', { class: 'emote-bubble' + (long ? ' emote-bubble--chat' + (far ? '' : ' emote-bubble--line') : ''), 'data-seat': String(s), style: { '--c': tint(s).c } }, typo(t));
    bubbleLayer.querySelectorAll(`[data-seat="${s}"]`).forEach((n) => n.remove());
    bubbleLayer.append(b);
    const w = b.offsetWidth || 120, ht = b.offsetHeight || 34;
    const [top, bot] = holesSpan();
    // Repère du cadre du plateau : sur téléphone, l'écran va de -BOARD_X + 6 à 360 + BOARD_X - 6.
    const lo = vis.x0 + 6, hi = vis.x1 - 6 - w;
    let left: number, y0: number, tail: string;
    if (mode === 'marges') {
      // Double page : la bulle se pose au-dessus des étiquettes du perso, dans sa marge. Celle du partenaire, au fond,
      // part à sa gauche, par-dessus son étiquette : elle ne passe pas sur la pliure.
      const beside = avEls[s].root.dataset.side === 'left';
      left = beside ? x - half * 0.78 - 9 - w : x < 180 ? lo : hi;
      y0 = beside ? y - ht / 2 : Math.max(vis.y0 + 2, y - 56 - ht);
      tail = beside ? 'right' : x < 180 ? 'down' : 'down-end';
    } else if (mine) {
      // Ton perso n'est pas à l'écran : ta bulle sort du bouton du chat, au coin sous le plateau, sur une seule ligne.
      left = lo;
      y0 = ACTIONS_Y - BOARD_Y - ht - 6;
      tail = 'down';
    } else if (far) {
      // Dans les coins du fond, la bulle se cale contre le bord de l'écran, par-dessus le nom de celui qui parle :
      // elle ne masque ni les trous, ni le perso d'à côté. Au milieu du fond, elle part à droite du perso.
      left = x < 150 ? lo : x > 210 ? hi : x + half + 9;
      y0 = Math.max(60 - BOARD_Y, Math.min(y - ht / 2, top - 4 - ht));
      tail = x < 150 ? 'down' : x > 210 ? 'down-end' : 'left';
    } else {
      // Ton perso occupe déjà le coin sous le plateau : sa bulle part à sa droite, et celles des voisins s'écartent de lui.
      const own = y + half > bot;
      const meAv = watching ? null : g.avs[armOf(N, me, me)];
      const corner = !mine && meAv && meAv[1] + half > bot ? meAv[0] + half + 9 : lo;
      left = x < 180 ? Math.max(own ? x + half + 9 : x - half, corner) : x + half - w;
      y0 = own ? Math.max(bot + 2, y - ht / 2) : bot + 4;
      tail = own ? 'left' : x < 180 ? 'up' : 'up-end';
    }
    b.style.left = `${r1(Math.min(hi, Math.max(lo, left)))}px`;
    b.style.top = `${r1(y0)}px`;
    b.dataset.tail = tail;
    setTimeout(() => b.remove(), ms);
  };
  const emoteBtn = h('button', { class: 'btn-round btn-round--lg emote-btn', type: 'button', 'aria-label': 'Émotes', 'aria-expanded': 'false' },
    icon(ICONS.chat, 24, 2.8));
  tickUnder(emoteBtn);
  const ciblesEl = h('div', { class: 'pop__cibles' });
  const choisirCible = (k: Lancer) => {
    const cibles = ciblesDe(k, N, me);
    // Taper dans la main : il n'y a que ton partenaire, inutile de demander.
    if (cibles.length === 1) return lancer(k, cibles[0]);
    tap('touche');
    ciblesEl.replaceChildren(
      h('div', { class: 'pop__cibles-tete' }, tickUnder(h('button', { type: 'button', 'aria-label': 'Retour aux réactions', onclick: () => emotePop.classList.remove('pop--cibles') }, '‹')), vignette(k), h('span', { class: 'pop__title' }, LANCERS[k].titre)),
      h('div', { class: 'pop__qui' }, ...cibles.map((s) => tickUnder(h('button', { type: 'button', 'aria-label': nameOf(s), onclick: () => lancer(k, s) }, avatar(avEls[s].char, avEls[s].color, 46), h('span', null, nameOf(s)))))));
    emotePop.classList.add('pop--cibles');
  };
  const emotePop = h('div', { class: 'pop pop--emotes', hidden: true },
    h('div', { class: 'pop__lancers' }, ...TOUS_LANCERS.map((k) => tickUnder(h('button', { type: 'button', class: LANCERS[k].gentil ? 'pop__gentil' : undefined, onclick: () => choisirCible(k) }, vignette(k), h('span', null, LANCERS[k].nom))))),
    ciblesEl);
  // Chat de table (en ligne) : toute la table voit la conversation ; les messages des autres passent aussi en bulle.
  const chatList = h('div', { class: 'table-chat__list', 'aria-live': 'polite' });
  const chatInput = h('input', { class: 'table-chat__input', type: 'text', maxlength: 140, placeholder: 'Écrire à la table…', 'aria-label': 'Message à la table', enterkeyhint: 'send', autocomplete: 'off' }) as HTMLInputElement;
  const chatForm = h('form', { class: 'table-chat__form' }, chatInput, h('button', { type: 'submit', class: 'table-chat__send' }, 'Envoyer'));
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = chatInput.value.trim();
    if (!t || !src.chat) return;
    src.chat(t);
    chatInput.value = '';
    chatBubble(me, t);
  });
  // Fermer : la croix, le bouton bulle, ou un toucher ailleurs sur l'écran.
  const chatClose = h('button', { class: 'table-chat__close', type: 'button', 'aria-label': 'Fermer le chat' }, '×');
  /** Message du chat en bulle sur le plateau : jusqu'à 90 caractères, sur plusieurs lignes, le temps de le lire. */
  const chatBubble = (s: number, t: string) => bubble(s, t.length > 44 ? t.slice(0, 43) + '…' : t, Math.min(7000, 2600 + t.length * 60), true);
  const chatPop = h('div', { class: 'pop pop--chat', hidden: true, role: 'dialog', 'aria-label': 'Chat de la table' },
    h('div', { class: 'table-chat__head' }, h('span', { class: 'pop__title' }, 'Chat de la table'), chatClose), chatList, !watching && chatForm);
  const chatBadge = h('span', { class: 'emote-btn__badge', hidden: true });
  // Tiroir du chat (parties en ligne) : replié, une barre sous les cartes (dernier message, « Écrire ») ;
  // ouvert, le chat à la place des cartes, jamais sur le plateau. Il se replie quand c'est ton tour.
  const drawerOn = !!src.chat && !watching;
  if (src.chat && !drawerOn) { emoteBtn.append(chatBadge); emoteBtn.setAttribute('aria-label', 'Émotes et chat de la table'); }
  const lastLine = h('div', { class: 'chat-drawer__last chat-drawer__last--empty' }, 'Chat de la table : écris aux autres');
  const drawerBadge = h('span', { class: 'emote-btn__badge chat-drawer__badge', hidden: true });
  const writeBtn = h('button', { class: 'chat-drawer__write', type: 'button' }, 'Écrire');
  const drawerBar = h('div', { class: 'chat-drawer__bar', role: 'button', tabindex: 0, 'aria-label': 'Ouvrir le chat de la table' },
    h('i', { class: 'chat-drawer__grip' }), lastLine, drawerBadge, writeBtn);
  const drawerStatus = h('span', { class: 'chat-drawer__status' });
  const drawerClose = h('button', { class: 'chat-drawer__close', type: 'button', 'aria-label': 'Replier le chat' }, h('i'));
  const drawerHead = h('div', { class: 'chat-drawer__head' }, h('b', null, 'Chat de la table'), drawerStatus, drawerClose);
  const drawerPanel = h('div', { class: 'chat-drawer__panel', hidden: true, role: 'dialog', 'aria-label': 'Chat de la table' },
    h('i', { class: 'chat-drawer__grip' }), drawerHead);
  const drawer = h('div', { class: 'chat-drawer', hidden: !drawerOn }, drawerBar, drawerPanel);
  if (drawerOn) drawerPanel.append(chatList, chatForm);
  let drawerOpen = false;
  /** Le chat est-il sous les yeux ? (sinon les messages qui arrivent comptent comme pas lus) Sur un pliant, toujours : la table a sa place. */
  const chatVisible = () => (fold ? true : drawerOn ? drawerOpen : !chatPop.hidden);
  /** On lit ou on écrit dans le chat : aucune page ni case ne passe devant, les animations restent sur le plateau. */
  const chatOccupe = () => (fold ? document.activeElement === chatInput : drawerOn ? drawerOpen : !chatPop.hidden);
  /** Range la liste et le champ du chat là où ils s'affichent selon la mise en page. */
  const homeChat = () => {
    if (!drawerOn) return void chatPop.append(chatList, chatForm);
    drawerPanel.append(chatList, chatForm);
    // Pliant : le fil de la table y est redessiné à sa façon ; seul le champ de saisie change de place.
    if (fold) pliSaisie.append(chatForm);
  };
  const syncDrawer = () => {
    if (!drawerOn) return;
    drawerPanel.hidden = !!fold || !drawerOpen;
    drawerBar.hidden = !!fold || drawerOpen;
    root.classList.toggle('game--chat', !fold && drawerOpen);
  };
  const setDrawer = (open: boolean, write = false) => {
    if (!drawerOn) return;
    drawerOpen = open;
    syncDrawer();
    if (open) {
      unread = 0;
      showUnread();
      chatList.scrollTop = chatList.scrollHeight;
      if (write) { startTyping(); chatInput.focus({ preventScroll: true }); }
    } else {
      chatInput.blur();
      stopTyping();
    }
  };
  drawerBar.addEventListener('click', () => setDrawer(true));
  writeBtn.addEventListener('click', (e) => { e.stopPropagation(); setDrawer(true, true); });
  drawerClose.addEventListener('click', () => setDrawer(false));
  // Glisser vers le haut sur la barre ouvre, vers le bas sur l'en-tête replie.
  const swipe = (el: HTMLElement, dir: 1 | -1, act: () => void) => {
    let y0 = NaN;
    el.addEventListener('pointerdown', (e) => { y0 = e.clientY; });
    el.addEventListener('pointerup', (e) => { if ((e.clientY - y0) * dir > 24) act(); y0 = NaN; });
  };
  swipe(drawerBar, -1, () => setDrawer(true));
  swipe(drawerHead, 1, () => setDrawer(false));
  // Pendant la saisie, sur téléphone : le chat monte en haut de l'écran, dans la partie visible au-dessus du clavier.
  // L'iPhone fait glisser la page pour montrer le champ : on suit la zone visible (visualViewport), rien n'est coupé.
  // On déplace le panneau, jamais le champ (le déplacer lui ferait perdre le clavier).
  let typing = false;
  const vv = window.visualViewport;
  /** Pliant : pendant la saisie, toute la grille tient dans la partie de l'écran que le clavier laisse libre. */
  const foldTyping = () => {
    const on = !!fold && document.activeElement === chatInput;
    const vTop = vv?.offsetTop ?? 0, vH = vv?.height ?? innerHeight;
    const kbd = on && vH < innerHeight - 60;
    root.classList.toggle('game--ecrit', kbd);
    // (l'écran de fin en double page suit la même règle)
    for (const box of [pli, victorySpread ? victoryInner : null]) {
      if (!box) continue;
      box.style.top = kbd ? `${Math.round(vTop)}px` : '';
      box.style.height = kbd ? `${Math.round(vH)}px` : '';
    }
    fit();
  };
  const placeTyping = () => {
    if (fold) return foldTyping();
    if (!typing) return;
    const safeTop = probe('padding-top:env(safe-area-inset-top)').t;
    const vTop = vv?.offsetTop ?? 0, vH = vv?.height ?? innerHeight;
    // Clavier pas encore ouvert : on place déjà le champ assez haut pour que l'iPhone n'ait pas à faire glisser la page.
    const kbd = vH < innerHeight * 0.8;
    const top = Math.max(vTop + 8, safeTop + 4);
    const bottom = kbd ? Math.max(top + 140, vTop + vH - 8) : top + Math.min(330, innerHeight * 0.42);
    const r = drawer.parentElement!.getBoundingClientRect(), k = r.width / STAGE_W;
    drawerPanel.style.top = `${(top - r.top) / k}px`;
    drawerPanel.style.height = `${(bottom - top) / k}px`;
  };
  const startTyping = () => {
    if (typing || !drawerOpen || layout !== 'phone') return;
    typing = true;
    drawer.classList.add('chat-drawer--typing');
    placeTyping();
    // Le clavier et le glissement de la page arrivent juste après : on recale.
    [100, 250, 500, 900].forEach((ms) => setTimeout(placeTyping, ms));
    chatList.scrollTop = chatList.scrollHeight;
  };
  function stopTyping() {
    if (!typing) return;
    typing = false;
    drawer.classList.remove('chat-drawer--typing');
    drawerPanel.style.top = drawerPanel.style.height = '';
  }
  vv?.addEventListener('resize', placeTyping);
  vv?.addEventListener('scroll', placeTyping);
  // L'iPhone peut aussi faire défiler toute la page : pendant la saisie, on la remet en place et on recale le chat.
  const onPageScroll = () => {
    if (!typing && !(fold && document.activeElement === chatInput)) return;
    if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) window.scrollTo(0, 0);
    placeTyping();
  };
  window.addEventListener('scroll', onPageScroll, true);
  chatInput.addEventListener('focus', () => (fold ? foldTyping() : startTyping()));
  chatInput.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement === chatInput) return;
    stopTyping();
    if (fold) foldTyping();
  }, 300));
  chatForm.addEventListener('submit', () => { if (drawerOpen) chatInput.focus(); });
  let unread = 0;
  const endLine = h('span', { class: 'chat-drawer__last chat-drawer__last--empty' }, 'Discuter avec la table');
  const renderChat = (lines: TableMsg[]) => {
    chatList.replaceChildren(...(lines.length ? lines.slice(-40).map((m) => h('div', { class: 'table-chat__line' + (m.mine ? ' table-chat__line--me' : '') },
      h('b', { style: { color: m.seat >= 0 ? COL[SEAT_COLORS[N][m.seat]].c : 'var(--ink-2)' } }, m.mine ? 'Toi' : m.name), h('span', null, typo(m.t))))
      : [h('span', { class: 'table-chat__empty' }, 'Personne n’a encore écrit. Lance la discussion !')]));
    chatList.scrollTop = chatList.scrollHeight;
    chatFeed = lines.map((m) => ({ seat: m.seat, name: m.name, t: m.t, at: m.at, mine: m.mine }));
    renderFeed();
    const last = lines[lines.length - 1];
    for (const [l, vide] of [[lastLine, 'Chat de la table : écris aux autres'], [endLine, 'Discuter avec la table']] as const) {
      l.classList.toggle('chat-drawer__last--empty', !last);
      l.replaceChildren(...(last ? [h('b', { style: { color: last.seat >= 0 ? COL[SEAT_COLORS[N][last.seat]].d : 'var(--ink-2)' } }, last.mine ? 'Toi' : last.name), h('span', null, typo(last.t))] : [vide]));
    }
  };
  const setEmotes = (open: boolean) => {
    emotePop.hidden = !open;
    emotePop.classList.remove('pop--cibles');
    root.classList.toggle('game--reagit', open);
    emoteBtn.setAttribute('aria-expanded', String(open));
    chatPop.hidden = !open || !src.chat || drawerOn;
    // Pliant : le bouton ouvre aussi de quoi écrire à la table (en livre, le champ est toujours là).
    const plume = open && !!fold && drawerOn;
    root.classList.toggle('game--plume', plume);
    if (plume && fold !== 'book') requestAnimationFrame(() => chatInput.focus({ preventScroll: true }));
    else if (!open && fold && fold !== 'book') chatInput.blur();
    if (open && !drawerOn) { unread = 0; showUnread(); chatList.scrollTop = chatList.scrollHeight; }
  };
  /** Écran de fin : la même barre de chat que pendant la partie (dernier message, pastille des non-lus). */
  const endBadge = h('span', { class: 'emote-btn__badge chat-drawer__badge', hidden: true });
  const endBar = h('button', { class: 'victory__chat', type: 'button', 'aria-label': 'Discuter avec la table', onclick: () => openEndChat() }, endLine, endBadge, h('span', { class: 'chat-drawer__write', 'aria-hidden': 'true' }, 'Écrire'));
  const showUnread = () => {
    for (const b of [chatBadge, endBadge, drawerBadge]) { b.textContent = String(unread); b.hidden = !unread; }
  };
  // Après la partie, on continue de discuter : le chat s'ouvre par-dessus l'écran de fin (en haut, le clavier ne le cache pas).
  let endChat: HTMLElement | null = null;
  const closeEndChat = () => {
    if (!endChat) return;
    homeChat();
    endChat.remove();
    endChat = null;
  };
  const openEndChat = () => {
    if (endChat || !victoryInner) return;
    unread = 0;
    showUnread();
    endChat = h('div', { class: 'victory__chatsheet', role: 'dialog', 'aria-label': 'Chat de la table' },
      h('div', { class: 'table-chat__head' }, h('span', { class: 'pop__title' }, 'Chat de la table'),
        h('button', { class: 'table-chat__close', type: 'button', 'aria-label': 'Fermer le chat', onclick: closeEndChat }, '×')),
      chatList, chatForm);
    victoryInner.append(endChat);
    chatList.scrollTop = chatList.scrollHeight;
  };
  emoteBtn.addEventListener('click', () => setEmotes(!!emotePop.hidden));
  chatClose.addEventListener('click', () => setEmotes(false));
  const closeOutside = (e: Event) => {
    if (emotePop.hidden) return;
    const t = e.target as Node;
    if (!chatPop.contains(t) && !emotePop.contains(t) && !emoteBtn.contains(t) && !pliSaisie.contains(t)) setEmotes(false);
  };
  document.addEventListener('pointerdown', closeOutside, true);
  // ---------- Les réactions : ce que les billes se lancent (src/ui/board/lancers.ts) ----------
  const jets = lancers({
    hote: () => (fold ? stageTop : stage),
    moi: watching ? -1 : me,
    visage: (s) => {
      const el = (fold && avMode() === 'fiches' ? ficheEls.get(s)?.face : null) ?? avEls[s].face;
      return el.getBoundingClientRect().width ? el : null;
    },
    surgir: (ms) => passerLaTete(me, 'content', ms),
    coin: () => emoteBtn,
    humeur: (s, humeur, ms, face) => {
      if (face) setHumeur(face, avEls[s].char, avEls[s].color, humeur);
      else setFlash(s, humeur, ms);
    },
    couleur: (s) => tint(s).c,
    senti: () => tap('choc'),
  });
  /** Une page BOUM couvre la table : les lancers attendent qu'elle s'en aille. */
  let boumOuverte = false;
  const montrerJet = async (de: number, k: Lancer, vers: number) => {
    const moiAussi = (s: number) => s === me && !watching;
    pushEmote(de, texteJet(k, moiAussi(vers) ? 'toi' : nameOf(vers)));
    for (let i = 0; i < 40 && boumOuverte && !disposed; i++) await sleep(120);
    if (disposed || victoryEl) return;
    // Animations réduites, ou persos hors de l'écran (manette) : un mot suffit.
    if (!calm() && !manette() && await jets.jouer(de, k, vers).catch(() => false)) return;
    if (!disposed) toast(`${moiAussi(de) ? 'Toi' : nameOf(de)} : ${texteJet(k, moiAussi(vers) ? 'toi' : nameOf(vers))}`, 2200);
  };
  let dernierJet = 0;
  const lancer = (k: Lancer, vers: number) => {
    setEmotes(false);
    if (Date.now() - dernierJet < 1500) return toast('Doucement, ça glisse !', 1300);
    dernierJet = Date.now();
    tap('touche');
    void montrerJet(me, k, vers);
    src.jeter?.(k, vers);
    if (src.local && k !== 'main') riposter(k, vers);
  };
  /** D'un toucher (pliants) : la fenêtre s'ouvre directement sur « à qui ? ». */
  const raccourci = (k: Lancer) => { if (k !== 'main') setEmotes(true); choisirCible(k); };
  /** Contre des robots : celui qu'on vise répond souvent, une farce pour une farce, une gentillesse pour une gentillesse. */
  const riposter = (k: Lancer, s: number) => setTimeout(() => {
    if (!disposed && !victoryEl && Math.random() < 0.65) void montrerJet(s, riposte(k), me);
  }, 2900);
  /** Contre des robots : après un BOUM, ils réagissent aussi entre eux. La victime se venge, ou le partenaire félicite. */
  const robotsReagissent = (by: number, hit: number[]) => {
    const bot = (s: number) => src.players[s].bot, ami = partner(N, by), v = hit.find((s) => bot(s) && teamOf(N, s) !== teamOf(N, by));
    const r = Math.random();
    const jet: [number, Lancer, number] | null = v !== undefined && r < 0.4 ? [v, riposte('tomate'), by] : bot(ami) && r < 0.65 ? [ami, Math.random() < 0.5 ? 'main' : 'couronne', by] : null;
    // La page BOUM passe d'abord (montrerJet l'attend) ; sans elle, on laisse la bille retomber dans sa réserve.
    if (jet) setTimeout(() => { if (!disposed && !victoryEl) void montrerJet(...jet); }, 2400);
  };
  /** Réagir depuis la page BOUM : trois idées, selon qui a frappé qui. */
  const reagirJets = (by: number, hit: number[], done: () => void) => apresBoum(N, me, by, hit).map(({ k, a }) => tickUnder(h('button', {
    class: 'react-jet' + (LANCERS[k].gentil ? ' react-jet--gentil' : ''), type: 'button', 'aria-label': `${LANCERS[k].nom.replace(' !', '')} pour ${nameOf(a)}`,
    onclick: (e: Event) => { e.stopPropagation(); done(); lancer(k, a); },
  }, vignette(k))));
  const choicePop = h('div', { class: 'pop pop--choice', hidden: true });
  stage.append(toastBox, chatPop, emotePop, choicePop);

  // ---------- Barre d'action, main ----------
  const hintT = h('b');
  const hintS = h('span');
  // « Une astuce ? » : propose un bon coup (le robot le choisit) sans le jouer à la place du joueur.
  const tipBtn = tickUnder(h('button', { class: 'g-tip', type: 'button', onclick: () => suggest() }, 'Une astuce ?'));
  // Pliant : pendant un 7, son tableau de partage prend la place des cartes ; ce lien les ramène.
  const changeCard = tickUnder(h('button', { class: 'g-tip', type: 'button', hidden: true, onclick: () => { tap('touche'); clearSel(); render(); } }, 'Changer de carte'));
  const playBtn = tickUnder(button('Jouer !', 'primary', () => commit()));
  playBtn.classList.add('g-play');
  // Initiation : ta bille remplace le bouton des émotes et réagit à chaque leçon.
  const coach = h('div', { class: 'g-coach', 'aria-hidden': 'true' });
  let coachMood = '';
  const setCoach = (m: Humeur) => {
    if (m === coachMood) return;
    coachMood = m;
    coach.replaceChildren(billeDe(me, m, 54));
    coach.classList.remove('g-coach--pop');
    void coach.offsetWidth;
    coach.classList.add('g-coach--pop');
  };
  if (src.initiation) setCoach('content');
  const voirCarte = tickUnder(h('button', { class: 'g-tip', type: 'button', hidden: true, onclick: () => { tap('touche'); montrerCarte(); } }, 'Voir la carte'));
  const hintEl = h('div', { class: 'g-hint', 'aria-live': 'polite' }, hintT, hintS, tipBtn, changeCard, voirCarte);
  // Le 7 : son tableau de partage et ses choix, sous la consigne (jamais sur le plateau).
  const svPanel = h('div', { class: 'sv', hidden: true });
  const actions = h('div', { class: 'g-actions' }, src.initiation ? coach : emoteBtn, hintEl, playBtn, svPanel);
  const hand = h('div', { class: 'hand' });
  /** Étoile jaune derrière la carte choisie */
  const handHalo = h('div', { class: 'hand__halo', 'aria-hidden': 'true', hidden: true });
  // L'échange : la carte de ton partenaire t'attend ici, face cachée.
  const recueMot = h('span');
  const recue = h('div', { class: 'g-recue', hidden: true, role: 'img', 'aria-label': 'La carte de ton partenaire, face cachée' }, cardBack(), recueMot);
  // Ta carte Rebondissement : au-dessus de la main, à portée de pouce, jamais sur le plateau.
  const rebondBtn = tickUnder(h('button', { class: 'g-rebond', type: 'button', hidden: true, onclick: () => onRebond() }));
  stage.append(actions, recue, hand, rebondBtn);
  lowEls.push(actions, recue, hand, rebondBtn, drawer);
  root.classList.toggle('with-drawer', drawerOn);
  layoutHook = () => {
    if (!drawerOn) return;
    const home = fold ? pliSaisie : drawerPanel;
    if (!endChat && chatForm.parentElement !== home) homeChat();
    if (fold) { unread = 0; showUnread(); }
    syncDrawer();
  };

  // ---------- Pliants : l'album ouvert (maquette « TOC sur pliants ») ----------
  // Sur un pliant ou une tablette, la scène ne garde que le plateau : elle est posée dans une case de la grille, à son
  // échelle. Le reste quitte la scène pour les autres cases, à taille réelle : l'en-tête (pause, score, manche), les
  // fiches des joueurs, le fil des coups, les bavards (la table : messages et réactions) et la main (consigne, mèche,
  // cartes, « Jouer ! »). Chaque tenue range ces blocs à sa façon (game-fold.css) :
  //   grand ouvert : le plateau à cheval sur la pliure, les bavards sous le pouce gauche, la main sous le pouce droit ;
  //   en livre     : une page de chaque côté, rien sur la pliure ;
  //   en chevalet  : le plateau debout dans le volet du haut, la main à plat dans celui du bas ;
  //   à clapet     : pareil, sur un écran de téléphone.
  /** Quatre réactions sous le pouce (les autres sont derrière le bouton rond). */
  const SOUS_LE_POUCE: Lancer[] = ['main', 'coeur', 'tomate', 'enclume'];
  const pliCase = h('div', { class: 'pli__case', 'aria-hidden': 'true' }, h('i'), h('b'), h('b'), h('u'));
  if (view.rebond) pliCase.insertBefore(h('div', { class: 'g-ciel' }, h('i'), h('i'), h('i')), pliCase.lastChild).after(h('div', { class: 'g-recule' }));
  const pliTete = h('div', { class: 'pli__tete' });
  const pliPlateau = h('div', { class: 'pli__plateau' });
  const pliJoueurs = h('div', { class: 'pli__joueurs' });
  /** La bulle du dernier qui a parlé, sous les fiches (chevalet) */
  const pliBulle = h('div', { class: 'pli__bulle', hidden: true });
  const pliFilTitre = h('span', { class: 'pli__titre' });
  const pliCoups = h('div', { class: 'pli__coups' });
  const pliFil = h('div', { class: 'pli__fil' }, pliFilTitre, pliCoups);
  type FoldTab = 'table' | 'fil';
  let foldTab: FoldTab = 'table';
  /** Chevalet, clapet : le fil des coups s'ouvre en fenêtre depuis l'étiquette de la manche. */
  let filOpen = false;
  const tabBtn = (id: FoldTab, label: string) => h('button', { class: 'pli__onglet', type: 'button', 'aria-pressed': String(id === foldTab), onclick: () => { tap('touche'); foldTab = id; syncFoldTab(); } }, label);
  const tabTable = tabBtn('table', 'La table'), tabFil = tabBtn('fil', 'Le fil des coups');
  const pliCompte = h('span', { class: 'pli__compte' });
  const pliOnglets = h('div', { class: 'pli__onglets' }, tabTable, tabFil, pliCompte);
  const pliFeed = h('div', { class: 'pli__feed', role: 'log', 'aria-label': 'La table' });
  const pliBoite = h('div', { class: 'pli__boite' }, pliFeed);
  const pliPuces = h('div', { class: 'pli__puces', hidden: !!src.initiation },
    ...SOUS_LE_POUCE.map((k) => tickUnder(h('button', { class: 'pli__puce pli__puce--jet' + (LANCERS[k].gentil ? ' react-jet--gentil' : ''), type: 'button', 'aria-label': LANCERS[k].nom, onclick: () => raccourci(k) }, vignette(k)))));
  const pliSaisie = h('div', { class: 'pli__saisie' });
  const pliBavards = h('div', { class: 'pli__bavards' }, pliOnglets, pliBoite, pliPuces, pliSaisie);
  const pliRecit = h('div', { class: 'pli__recit' });
  const pliCartes = h('div', { class: 'pli__cartes' });
  const pliActions = h('div', { class: 'pli__actions' });
  const pliMain = h('div', { class: 'pli__main' }, pliRecit, pliCartes, pliActions);
  /** Ce qui passe par-dessus toute la grille (carte qui vole, bandeaux, messages, moments forts) : une seconde scène, calée sur la première. */
  const stageTop = h('div', { class: 'game__stage' });
  const pliDessus = h('div', { class: 'pli__dessus' }, stageTop);
  const pli = h('div', { class: 'pli', hidden: true }, h('i', { class: 'pli__pliure', 'aria-hidden': 'true' }), pliCase, pliTete, pliJoueurs, pliPlateau, pliFil, pliBavards, pliMain, pliDessus);
  root.append(pli);

  // La table : les messages du chat (en ligne) et les réactions, du plus ancien au plus récent.
  interface FeedLine { seat: number; name: string; t: string; at: number; mine: boolean }
  let chatFeed: FeedLine[] = [];
  const emoteFeed: FeedLine[] = [];
  const pushEmote = (s: number, t: string) => {
    emoteFeed.push({ seat: s, name: nameOf(s), t, at: Date.now(), mine: s === me && !watching });
    if (emoteFeed.length > 24) emoteFeed.shift();
    renderFeed();
  };
  const renderFeed = () => {
    if (!fold) return;
    const lines = [...chatFeed, ...emoteFeed].sort((a, b) => a.at - b.at).slice(-24);
    pliFeed.replaceChildren(...(lines.length
      ? lines.map((m) => h('div', { class: 'pli__msg' },
        m.seat >= 0 ? avatar(avEls[m.seat].char, avEls[m.seat].color, 30, m.mine ? 'malin' : 'content') : h('i'),
        h('span', null, h('b', null, m.mine ? 'Toi' : m.name), ' ' + typo(m.t))))
      : [h('span', { class: 'pli__vide' }, src.chat ? 'La table est bien calme. Lance la discussion !' : 'Les réactions de la table s’affichent ici.')]));
    pliFeed.scrollTop = pliFeed.scrollHeight;
    const here = src.players.filter((p, k) => k === me || p.bot || p.online).length;
    pliCompte.textContent = `${here} à table · ${lines.length} message${lines.length > 1 ? 's' : ''}`;
  };
  let bulleTimer = 0;
  /** Chevalet : la bulle de celui qui parle, sous les fiches (jamais sur le plateau). */
  const foldBubble = (s: number, t: string, ms: number) => {
    clearTimeout(bulleTimer);
    pliBulle.replaceChildren(h('b', { style: { color: tint(s).d } }, nameOf(s)), ' ' + typo(t.length > 44 ? t.slice(0, 43) + '…' : t));
    pliBulle.hidden = false;
    bulleTimer = window.setTimeout(() => { pliBulle.hidden = true; }, ms);
  };

  // Les fiches des joueurs (double page large, livre, chevalet) : dans l'ordre du tour, à partir de celui qui joue après toi.
  const ficheEls = new Map<number, { root: HTMLElement; face: HTMLElement; cards: HTMLElement; dots: HTMLElement; chip: HTMLElement }>();
  for (let k = 1; k < N; k++) {
    const s = (me + k) % N;
    const face = avatar(avEls[s].char, avEls[s].color, 44);
    const cards = h('span', { class: 'pli__fiche-cartes' });
    const dots = h('span', { class: 'pli__fiche-billes' }, h('i'), h('i'), h('i'), h('i'));
    const chip = h('em', { hidden: true });
    const rootF = h('div', { class: 'pli__fiche', style: { '--c': tint(s).c, '--d': tint(s).d, '--l': tint(s).l } }, face, h('div', null, h('b', null, nameOf(s)), cards, dots, chip));
    ficheEls.set(s, { root: rootF, face, cards, dots, chip });
    pliJoueurs.append(rootF);
  }
  pliJoueurs.append(pliBulle);

  // Le fil des coups : les derniers coups joués, puis à qui le tour.
  let filKey = '';
  const renderFil = () => {
    if (!fold) return;
    const round = `Manche ${Math.floor(view.dealNo / 3) + 1} · Donne ${(view.dealNo % 3) + 1}`;
    pliFilTitre.textContent = fold === 'book' ? `${round} · Le fil des coups` : 'Le fil des coups';
    const moves = view.log.filter((e) => e.card || e.r || /défausse/.test(e.text)).slice(-(fold === 'book' ? 3 : 4));
    const turn = view.phase === 'play' ? view.turn : -1;
    const key = [fold, foldShape, view.dealNo, view.phase, turn, ...moves.map((e) => `${e.seat}${e.card}${e.text}`)].join('|');
    if (key === filKey) return;
    filKey = key;
    pliCoups.replaceChildren(
      ...moves.map((e) => {
        const c = e.card ? cardLook(e.card, view.variants) : null;
        return h('div', { class: 'pli__coup' },
          avatar(avEls[e.seat].char, avEls[e.seat].color, 28),
          h('span', null, h('b', null, nameOf(e.seat)), ' ' + logText(e.text, e.seat)),
          c ? h('em', { style: { color: c.k === 'X' ? 'var(--violet-d)' : c.red ? 'var(--card-red)' : 'var(--ink)' } }, c.r) : e.r && h('em', { style: { color: 'var(--rouge)' } }, '★'));
      }),
      ...(moves.length ? [] : [h('span', { class: 'pli__vide' }, 'Aucun coup pour l’instant.')]),
      ...(turn >= 0 ? [h('div', { class: 'pli__coup pli__coup--tour' },
        avatar(avEls[turn].char, avEls[turn].color, 28, 'concentre'),
        h('span', null, turn === me && !watching ? 'À toi de jouer !' : `${nameOf(turn)} réfléchit…`))] : []),
      h('span', { class: 'pli__pioche' }, deckText()));
  };
  /** Qui montre le fil des coups : un onglet des bavards (double page), une fenêtre (chevalet, clapet), sinon il a sa place. */
  const syncFoldTab = () => {
    const tabs = fold === 'open' && foldShape === 'duo', pop = fold === 'tent' || fold === 'flip';
    const fil = tabs && foldTab === 'fil';
    tabTable.setAttribute('aria-pressed', String(!fil));
    tabFil.setAttribute('aria-pressed', String(fil));
    tabFil.hidden = !tabs;
    pliFeed.hidden = fil;
    pliFil.hidden = tabs ? !fil : pop && !filOpen;
    pliFil.classList.toggle('pli__fil--fenetre', pop);
    roundEl.setAttribute('aria-expanded', String(tabs ? fil : pop && filOpen));
  };
  /** L'étiquette de la manche (ou « Derniers coups », dans la pause) montre le fil des coups. */
  const foldJournal = (open?: boolean) => {
    if (fold === 'open' && foldShape === 'duo') foldTab = open ?? foldTab !== 'fil' ? 'fil' : 'table';
    else filOpen = open ?? !filOpen;
    syncFoldTab();
  };

  // La main sur un pliant : des cartes à plat, en rangées, dans un cadre mis à l'échelle de sa case.
  const HAND_GAP = 12, HAND_LIFT = 22, CARD_H = 142;
  const handGrid = (n: number) => {
    // Trois volets : la main tient dans le volet de droite, sur deux rangées.
    const per = fold === 'open' && foldShape === 'trio' ? 3 : Math.max(5, n);
    const rows = Math.max(1, Math.ceil(n / per));
    return { per, rows, bw: per * CARD_W + (per - 1) * HAND_GAP, bh: rows * CARD_H + (rows - 1) * HAND_GAP + HAND_LIFT };
  };
  /** Le coin haut gauche de la carte i d'une main de n cartes (repère du cadre de la main) ; `on` : la carte choisie, qui sort du rang. */
  const handSpot = (i: number, n: number, on = false): [number, number] => {
    const { per, bw } = handGrid(n);
    const row = Math.floor(i / per), inRow = Math.min(per, n - row * per);
    const x0 = (bw - (inRow * CARD_W + (inRow - 1) * HAND_GAP)) / 2;
    return [x0 + (i - row * per) * (CARD_W + HAND_GAP), row * (CARD_H + HAND_GAP) + (on ? 0 : HAND_LIFT)];
  };
  let handRows = 1;
  const fitHand = () => {
    const { bw, bh, rows } = handGrid(myHand().length);
    handRows = rows;
    // Plié à l'horizontale, la main tient dans le volet du bas : sur un écran court, les cartes rapetissent plutôt que de déborder.
    const low = fold === 'flip' || fold === 'tent' ? root.clientHeight - (foldPanes(fold)?.[1].y ?? root.clientHeight / 2) : 0;
    const room = fold === 'flip' ? low - 302 : fold === 'tent' ? low - 170 : Infinity;
    const k = Math.max(0.4, Math.min(pliCartes.clientWidth / bw, room / (bh + 6), fold === 'tent' ? 1.05 : 0.8));
    hand.style.width = bw + 'px';
    hand.style.height = bh + 'px';
    hand.style.setProperty('--hk', k.toFixed(4));
    // La rangée réserve la place de la main à son échelle (l'étoile de la carte choisie dépasse un peu au-dessus, comme sur la maquette).
    pli.style.setProperty('--ch', Math.round((bh + 6) * k) + 'px');
    hand.style.left = r1(Math.max(0, (pliCartes.clientWidth - bw * k) / 2)) + 'px';
    hand.style.top = Math.round(6 * k) + 'px';
  };
  /** Un point de l'écran, dans le repère de la scène. */
  const toStage = (cx: number, cy: number): [number, number] => {
    const r = stage.getBoundingClientRect(), k = r.width / STAGE_W || 1;
    return [(cx - r.left) / k, (cy - r.top) / k];
  };
  /**
   * La région de la scène que montre la case du plateau : largeur, hauteur et hauteur de son milieu (unités de la scène).
   * Dans les coins : comme sur le téléphone, le partenaire au-dessus du bord du fond. Dans les marges : le plateau et de
   * quoi loger un perso de chaque côté. Avec les fiches : le plateau seul.
   */
  const foldRegion = () => {
    const seated = !!tiltFor().deg;
    if (avMode() === 'coins') return { w: STAGE_W, h: seated ? 328 : 340, cy: BOARD_Y + (seated ? 176 : 180) };
    if (avMode() === 'fiches') return { w: 372, h: seated ? 292 : 322, cy: BOARD_Y + (seated ? 208 : 181) };
    return { w: 470, h: seated ? 300 : 326, cy: BOARD_Y + (seated ? 195 : 181) };
  };
  const mountFold = (on: boolean) => {
    pli.hidden = !on;
    root.classList.toggle('game--pli', on);
    if (on) {
      pliTete.append(gTop, roundEl);
      pliPlateau.append(frame);
      pliRecit.append(...(src.initiation ? [coach] : []), hintEl);
      pliActions.append(tipBtn, changeCard, voirCarte, playBtn);
      pliCartes.append(hand, recue, svPanel);
      // Ta carte Rebondissement partage la ligne de la consigne ; les effets en cours, un coin libre du plateau.
      pliRecit.append(rebondBtn);
      pliDessus.append(effetsEl);
      hand.style.translate = '';
      pliMain.append(choicePop);
      stageTop.append(fxScreen, toastBox);
      if (!src.initiation) pliPuces.append(emoteBtn, emotePop);
      frame.style.cssText = '';
      toggleJournal(false);
      setDrawer(false);
      return;
    }
    // On referme le pliant : tout retourne dans la scène, à ses cotes de téléphone.
    fold = '';
    foldScale = 1;
    vis = PHONE_VIS;
    filOpen = false;
    delete root.dataset.avs;
    root.classList.remove('game--ecrit', 'game--plume');
    pli.style.top = pli.style.height = '';
    root.prepend(frame);
    stage.append(gTop, roundEl, fxScreen, toastBox, emotePop, choicePop);
    gTop.insertBefore(effetsEl, turnEl);
    hintEl.append(tipBtn, changeCard, voirCarte);
    actions.append(src.initiation ? coach : emoteBtn, hintEl, playBtn, svPanel);
    pliBavards.append(pliBoite, pliPuces, pliSaisie);
    for (const p of ['width', 'height', 'left', 'top', '--hk']) hand.style.removeProperty(p);
    handHalo.style.top = '';
    root.style.removeProperty('--u');
    root.style.removeProperty('--bas');
    roundEl.setAttribute('aria-expanded', 'false');
    setEmotes(false);
    homeChat();
    retilt();
  };
  const fitFold = (p: Exclude<Pose, 'phone'>) => {
    // La forme se lit clavier rentré : écrire à la table ne fait pas basculer la double page d'une forme à l'autre.
    const view = viewSize();
    const shape: Shape = p === 'open' ? shapeOf(view.w, view.h) : 'duo';
    const changed = p !== fold || shape !== foldShape;
    fold = p;
    foldShape = shape;
    pli.dataset.tenue = p;
    pli.dataset.forme = shape;
    pli.style.setProperty('--teams', String(N / 2));
    root.dataset.avs = avMode();
    // Ce téléphone montre la double page : refermé, il saura dire « Déplie-moi ».
    if (p !== 'flip') noteOpened();
    // Plié : chaque volet a sa place de part et d'autre de la pliure, rien d'important dessus.
    const two = foldPanes(p);
    root.style.setProperty('--pa', two ? `${Math.round(p === 'book' ? two[0].x + two[0].w : two[0].y + two[0].h)}px` : '50%');
    root.style.setProperty('--pb', two ? `${Math.round(p === 'book' ? two[1].x : two[1].y)}px` : '50%');
    const filHome = p === 'open' && shape === 'duo' ? pliBoite : p === 'open' && shape === 'trio' ? pliMain : pli;
    if (pliFil.parentElement !== filHome) {
      if (filHome === pliMain) pliMain.insertBefore(pliFil, pliActions);
      else filHome.append(pliFil);
    }
    // Chevalet : les réactions, le dernier message et le champ de saisie rejoignent la main, dans le volet du bas ;
    // le bouton rond s'y range au bout du dernier message.
    // (Tant que l'écran de fin en double page est affiché, la table y reste.)
    const low = p === 'tent' ? pliMain : pliBavards;
    if (!victorySpread && pliBoite.parentElement !== low) low.append(pliBoite, pliPuces, pliSaisie);
    const btnHome = p === 'tent' && !victorySpread ? pliBoite : pliPuces;
    if (!src.initiation && emoteBtn.parentElement !== btnHome) btnHome.append(emoteBtn, emotePop);
    if (changed) filOpen = false;
    syncFoldTab();
    fitHand();
    fitSeven();
    const cw = pliPlateau.clientWidth, ch = pliPlateau.clientHeight;
    if (!cw || !ch) return;
    const R = foldRegion();
    const S = Math.min(cw / R.w, ch / R.h);
    const tx = cw / 2 - (STAGE_W / 2) * S, ty = ch / 2 - R.cy * S;
    foldScale = S;
    stage.style.transform = stageTop.style.transform = `translate(${r1(tx)}px,${r1(ty)}px) scale(${S.toFixed(4)})`;
    root.style.setProperty('--u', (1 / S).toFixed(4));
    root.style.setProperty('--bas', r1((ch - ty) / S) + 'px');
    vis = { x0: -tx / S - BOARD_X, x1: (cw - tx) / S - BOARD_X, y0: -ty / S - BOARD_Y, y1: (ch - ty) / S - BOARD_Y };
    if (changed) {
      filKey = '';
      retilt();
      renderFeed();
    } else {
      g = seen();
      placeAvatars();
    }
  };
  foldUi = { mount: mountFold, fit: fitFold };

  // ---------- Sélection ----------
  let sel: number | null = null;
  /** Sortie de secours : la 2e carte à défausser (la 1re est `sel`). */
  let sel2: number | null = null;
  let jokerAs: Rank | null = null;
  let pick: PawnRef | null = null;
  let target: PawnRef | null = null;
  // Le partage du 7 (src/app/seven.ts) : le joueur donne des pas à des billes, jamais un ordre de jeu.
  /** Les billes du partage, quand il y en a plus de deux à départager (sinon elles y sont toutes d'office). */
  let svSel: PawnRef[] = [];
  /** Les pas donnés à chaque bille (« place.bille » → pas) ; vide tant que rien n'est choisi. */
  let svSteps = new Map<string, number>();
  /** Les billes à qui le joueur fait refaire un tour au lieu de rentrer. */
  let svLaps = new Set<string>();
  /** Explication de l'astuce affichée tant que sa sélection est en place. */
  let tip: string | null = null;
  /**
   * Bille devant sa maison : la rentrer, refaire un tour, ou défausser (si refaire un tour est le seul coup).
   * Bille dans sa maison, avec le 4 : la faire ressortir, ou défausser (si c'est le seul coup).
   */
  type Way = 'home' | 'lap' | 'out' | 'discard';
  let way: Way | null = null;
  /** Ta carte Rebondissement est choisie : ce qu'elle vise (une bille, un adversaire, une carte de ta main). */
  let rb: { ref?: PawnRef; a?: number; card?: Card } | null = null;
  const clearSel = () => { rb = null; sel = null; sel2 = null; jokerAs = null; pick = null; target = null; svSel = []; svSteps = new Map(); svLaps = new Set(); tip = null; way = null; };

  const myHand = () => (watching ? [] : view.hands[me] ?? []);
  const myTurn = () => !watching && !busy && view.phase === 'play' && view.turn === me && !(view.rebond && view.rebond.demande);
  // L'échange se choisit même pendant l'animation de distribution.
  const giving = () => !watching && view.phase === 'exchange' && !view.exchange[me];
  /** Sortie de secours permise à ce tour : deux donnes sans bille sortie, et toujours aucune carte pour sortir. */
  const rescueOn = () => myTurn() && !!rescuePawn(view);

  /** Ce que l'écran montre pour un 7 : les billes jouables, celles du partage, et le partage choisi. */
  interface SevenPlan {
    /** Toutes les façons de jouer ce 7, une par partage */
    options: Option[];
    /** Les billes jouables, dans l'ordre de leurs lettres (A, B, C…) */
    pawns: PawnRef[];
    /** Les billes du partage en cours, dans l'ordre de leurs lettres : la première a la ligne blanche, la seconde la ligne noire */
    sel: PawnRef[];
    /** Deux billes : le tableau de partage (une colonne par façon de partager) */
    cols: Column[] | null;
    /** Variante, trois billes ou plus : les pas se donnent un à un */
    steppers: boolean;
    /** Pas encore donnés (variante) */
    left: number;
    /** Les partages qui donnent les pas choisis : plusieurs quand une bille peut rentrer ou refaire un tour */
    same: Option[];
    /** Le partage choisi, prêt à jouer */
    option: Option | null;
    /** Les billes du partage choisi qui ont le choix entre rentrer et refaire un tour */
    choices: PawnRef[];
  }
  /** Les façons de jouer sa carte Rebondissement (à ton rythme, on n'échange pas de cartes avec un absent). */
  const rbActs = () => (myTurn() ? rebondActions(view).filter((x) => x.a === undefined || (src.joignable?.(x.a) ?? true)) : []);
  /** Ce qu'il reste à choisir pour la jouer ; `action` : elle est prête. */
  const rbPlan = () => {
    if (!rb || !myTurn()) return null;
    const q = rb, all = rbActs(), c = rebondTenu(view, me) as CarteRebond;
    const va = (x: RebondAction, sauf = '') => (sauf === 'ref' || !q.ref || (!!x.ref && sameRef(x.ref, q.ref))) && (sauf === 'a' || q.a === undefined || x.a === q.a) && (sauf === 'card' || !q.card || x.card === q.card);
    const refs: PawnRef[] = [], places: number[] = [], cartes: Card[] = [];
    for (const x of all) {
      if (x.ref && va(x, 'ref') && !refs.some((y) => sameRef(y, x.ref!))) refs.push(x.ref);
      if (x.a !== undefined && va(x, 'a') && !places.includes(x.a)) places.push(x.a);
      if (x.card && va(x, 'card') && !cartes.includes(x.card)) cartes.push(x.card);
    }
    // Un seul choix possible : il est déjà fait.
    if (refs.length === 1) q.ref = refs[0];
    if (places.length === 1) q.a = places[0];
    const reste = all.filter((x) => va(x));
    return { c, refs: c === 'evasion' ? [] : refs, places, cartes, action: reste.length === 1 ? reste[0] : null };
  };
  /** Toucher sa carte Rebondissement : la choisir (à son tour), ou la lire en grand. */
  const onRebond = () => {
    tap('carte');
    setEmotes(false);
    if (rb) clearSel();
    else if (rbActs().length) { clearSel(); rb = {}; }
    else return montrerCarte();
    render();
  };
  interface Plan {
    moves: Move[];
    chosen: Move | null;
    cands: PawnRef[];
    targets: PawnRef[];
    jokerValues: Rank[];
    /** Partage du 7 (null pour les autres cartes) */
    seven: SevenPlan | null;
    /** Plusieurs façons de jouer la même bille (devant sa maison) : le joueur choisit */
    ways?: Way[];
  }
  /** discard : la défausse, quand elle est permise (tous les coups de la main sont facultatifs). */
  const decide = (opts: Move[], discard: Move | undefined): { chosen: Move | null; ways: Way[] } => {
    const by: Partial<Record<Way, Move>> = {
      home: opts.find((m) => !isLap(m) && !leavesHome(view, m)), lap: opts.find((m) => isLap(m)), out: opts.find((m) => leavesHome(view, m)),
    };
    // La défausse n'est permise que si tous les coups sont facultatifs (refaire un tour, ressortir de sa maison).
    if (by.lap || by.out) by.discard = discard;
    const ways = (['home', 'lap', 'out', 'discard'] as const).filter((w) => by[w]);
    if (ways.length <= 1) return { chosen: ways.length ? by[ways[0]]! : null, ways: [] };
    return { chosen: way && by[way] ? by[way]! : null, ways };
  };
  const empty: Plan = { moves: [], chosen: null, cands: [], targets: [], jokerValues: [], seven: null };

  // ---------- Partage du 7 : le tableau de partage ----------
  // Pendant un 7, chaque bille jouable porte une lettre (une lettre ne se confond pas avec un nombre de pas). Avec deux
  // billes, un tableau montre toutes les façons de partager les 7 pas, une colonne par façon : en haut (ligne blanche)
  // les pas de la première, en bas (ligne noire) ceux de la seconde ; on touche la colonne voulue. Aucun geste n'est
  // interprété : la consigne dit en toutes lettres ce que fera chaque bille, et c'est ce que le moteur jouera
  // (src/app/seven.ts). Le tableau est sous la consigne, jamais sur le plateau, qui reste entier sous les yeux.
  /** Le haut de la main dans la scène (.hand, game.css) : elle descend sous le tableau du 7 quand il s'affiche. */
  const HAND_Y = 538;
  /** Les façons de jouer le 7 choisi, calculées une fois par situation. */
  let svCache: { id: string; options: Option[] } | null = null;
  /** Deux billes au plus dans un partage, sauf variante. */
  const sevenMax = () => (view.variants.sevenAnyPawns ? Infinity : 2);
  /** La lettre d'une bille pendant un 7. */
  const letterOf = (sv: SevenPlan, r: PawnRef) => LETTERS[sv.pawns.findIndex((x) => sameRef(x, r))] ?? '';
  /** La ligne d'une bille dans le partage (0 : blanche, 1 : noire…), -1 si elle n'en fait pas partie. */
  const rowOf = (sv: SevenPlan, r: PawnRef) => sv.sel.findIndex((x) => sameRef(x, r));
  /** id : ce qui change la liste des coups (l'état de la partie, la carte, la valeur du Joker). */
  const planSeven = (id: string, sevens: SevenMove[]): SevenPlan => {
    if (svCache?.id !== id) svCache = { id, options: sevenOptions(view, sevens) };
    const options = svCache.options;
    const pawns = sevenPawns(view, options);
    // Une ou deux billes jouables, ou une seule façon de jouer : rien à départager, elles sont toutes dans le partage.
    const sel = pawns.length <= 2 || options.length === 1 ? pawns : pawns.filter((r) => svSel.some((x) => sameRef(x, r)));
    svSel = sel;
    // Une seule façon de jouer ce 7 : elle est déjà choisie.
    if (options.length === 1) svSteps = new Map(options[0].shares.map((sh) => [pawnKey(sh.pawn), sh.steps]));
    let cols: Column[] | null = null, steppers = false, left = 0, same: Option[] = [];
    if (sel.length === 1) same = optionsWith(options, sel, new Map([[pawnKey(sel[0]), 7]]));
    else if (sel.length === 2) {
      cols = splitTable(options, sel[0], sel[1]);
      const open = cols.filter((c) => c.options.length);
      // Une seule colonne possible : elle est déjà choisie.
      if (open.length === 1) svSteps = new Map([[pawnKey(sel[0]), open[0].a], [pawnKey(sel[1]), open[0].b]]);
      same = svSteps.size ? optionsWith(options, sel, svSteps) : [];
      if (!same.length) svSteps = new Map();
    } else if (sel.length > 2) {
      steppers = true;
      left = 7 - sel.reduce((a, r) => a + (svSteps.get(pawnKey(r)) ?? 0), 0);
      same = left === 0 ? optionsWith(options, sel, svSteps) : [];
    }
    const option = pickOption(same, svLaps);
    // Ce qui est affiché est ce qui sera joué : les tours retenus sont ceux du partage choisi.
    svLaps = new Set(option ? option.shares.filter((sh) => sh.lap).map((sh) => pawnKey(sh.pawn)) : []);
    return { options, pawns, sel, cols, steppers, left, same, option, choices: option ? lapChoices(same) : [] };
  };

  /** « la bille de Coco », « ta bille B »… : une bille renvoyée en réserve, dite au joueur. */
  const hitName = (sv: SevenPlan, v: PawnRef) => {
    if (v.s === me) return sv.sel.length > 1 && rowOf(sv, v) >= 0 ? `ta bille ${letterOf(sv, v)}` : 'ta propre bille';
    return `la bille ${deNom(nameOf(v.s))}` + (v.s === partner(N, me) ? ', ton partenaire' : '');
  };
  /** Ce que fait une bille du partage, en toutes lettres : « avance de 3 et rentre au 2e trou ». */
  const shareWords = (sv: SevenPlan, sh: Share) => {
    const hole = sh.kind === 'home' && sh.to >= 0 ? HOME_HOLES[homeIndex(N, sh.to)] : '';
    const bits = [hole && inHome(N, sh.from) ? `avance de ${sh.steps} dans sa maison, jusqu’au ${hole}` : `avance de ${sh.steps}`];
    if (hole && !inHome(N, sh.from)) bits.push(`rentre au ${hole}`);
    if (sh.kind === 'lap') bits.push('refait un tour');
    if (sh.hits.length) bits.push(`renvoie ${sh.hits.map((v) => hitName(sv, v)).join(' et ')}`);
    // Renvoyée par l'autre bille du partage (elles arrivent sur la même case, ou l'une dépasse l'autre).
    if (sh.to < 0) bits.push('repart en réserve');
    return bits.length > 1 ? `${bits.slice(0, -1).join(', ')} et ${bits[bits.length - 1]}` : bits[0];
  };
  /** La pastille d'une bille du partage : sa lettre, sur la couleur de sa ligne (et la bille elle-même, dans le tableau). */
  const whoTile = (sv: SevenPlan, r: PawnRef, mini = false) =>
    h('span', { class: `sv-qui sv-qui--r${rowOf(sv, r)}` + (mini ? ' sv-qui--mini' : '') }, mini ? null : bille(SEAT_COLORS[N][r.s], { size: 15 }), h('b', null, letterOf(sv, r)));
  /** La consigne d'un partage choisi : une ligne par bille, « A avance de 3 et rentre au 2e trou. » */
  const shareLines = (sv: SevenPlan, o: Option): HTMLElement[] => sv.sel.map((r) => {
    const sh = o.shares.find((x) => sameRef(x.pawn, r));
    const what = sh ? shareWords(sv, sh) : 'ne bouge pas';
    // Une seule bille jouable : pas de lettre, on parle d'elle directement.
    if (sv.pawns.length === 1) return h('span', { class: 'sv-ligne' }, `${r.s === me ? 'Ta bille' : `La bille ${deNom(nameOf(r.s))}`} ${what}.`);
    return h('span', { class: 'sv-ligne' }, whoTile(sv, r, true), ` ${what}.`);
  });

  /** Le tableau de partage entre deux billes : une colonne par façon de partager les 7 pas. */
  const tableEl = (sv: SevenPlan) => {
    const [a, b] = sv.sel, o = sv.option;
    /** Les deux billes, l'une au-dessus de l'autre : à gauche du tableau (et de sa seconde rangée, quand sa case est étroite). */
    const who = (bis = false) => h('div', { class: 'sv-tab__qui' + (bis ? ' sv-tab__qui--bis' : ''), 'aria-hidden': 'true' }, whoTile(sv, a), whoTile(sv, b));
    return h('div', { class: 'sv-tab', role: 'radiogroup', 'aria-label': `Partage des 7 pas entre la bille ${letterOf(sv, a)} et la bille ${letterOf(sv, b)}` },
      who(),
      ...sv.cols!.flatMap((c, k) => {
        const on = !!o && stepsOf(o, a) === c.a && stepsOf(o, b) === c.b;
        return [k === 4 ? who(true) : null, h('button', {
          class: 'sv-col' + (on ? ' sv-col--on' : ''), type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-disabled': c.options.length ? undefined : 'true',
          'aria-label': `${letterOf(sv, a)} : ${c.a} pas, ${letterOf(sv, b)} : ${c.b} pas${c.options.length ? '' : ' (impossible ici)'}`,
          onclick: () => onColumn(sv, c),
        }, h('b', null, c.a), h('i', null, c.b))];
      }));
  };
  /** Variante (trois billes ou plus) : les pas se donnent un à un, bille par bille. */
  const steppersEl = (sv: SevenPlan) => h('div', { class: 'sv-pas' },
    ...sv.sel.map((r) => {
      const n = svSteps.get(pawnKey(r)) ?? 0;
      const more = sv.left > 0 && canReach(sv.options, sv.sel, new Map(svSteps).set(pawnKey(r), n + 1));
      return h('div', { class: 'sv-pas__l' }, whoTile(sv, r),
        h('button', { type: 'button', 'aria-label': `Un pas de moins pour ${letterOf(sv, r)}`, disabled: n <= 0, onclick: () => onStep(sv, r, -1) }, '−'),
        h('b', { 'aria-label': `${letterOf(sv, r)} : ${n} pas` }, n),
        h('button', { type: 'button', 'aria-label': `Un pas de plus pour ${letterOf(sv, r)}`, disabled: !more, onclick: () => onStep(sv, r, 1) }, '+'));
    }),
    h('span', { class: 'sv-pas__reste' }, sv.left > 0 ? `Encore ${sv.left} pas à donner` : sv.option ? 'Les 7 pas sont donnés' : 'Ce partage ne se joue pas'));
  /** Une bille du partage devant sa maison : elle rentre (d'office), ou elle refait un tour. */
  const waysEl = (sv: SevenPlan) => sv.choices.map((r) => {
    const lap = svLaps.has(pawnKey(r));
    const btn = (label: string, on: boolean, toLap: boolean) => h('button', { type: 'button', 'aria-pressed': String(on), onclick: () => onWay(r, toLap) }, label);
    return h('div', { class: 'sv-way', role: 'group', 'aria-label': sv.sel.length > 1 ? `La bille ${letterOf(sv, r)}, devant sa maison` : 'Ta bille, devant sa maison' },
      sv.sel.length > 1 ? whoTile(sv, r, true) : null, btn('Rentre à la maison', !lap, false), btn('Refait un tour', lap, true));
  });
  /** Le 7 ne peut que faire refaire un tour : le tour, ou la défausse (les mêmes mots qu'avec les autres cartes). */
  const askEl = () => h('div', { class: 'chips sv-ask' }, ...(['lap', 'discard'] as const).map((w) =>
    h('button', { type: 'button', 'aria-pressed': String(way === w), onclick: () => { tap('touche'); way = w; render(); } },
      w === 'discard' && !defausseUne(view) ? 'Défausser ma main' : WAY_LABEL[w])));
  /** Le 7 à l'écran : sa question d'abord (un tour ou la défausse), puis le partage. null tant que la question n'a pas sa réponse. */
  const sevenShown = (pl: Plan) => (pl.seven && (!pl.ways || way === 'lap') ? pl.seven : null);
  const renderSeven = (pl: Plan) => {
    const sv = sevenShown(pl);
    const kids: HTMLElement[] = pl.seven && pl.ways ? [askEl()] : [];
    if (sv?.cols) kids.push(tableEl(sv));
    else if (sv?.steppers) kids.push(steppersEl(sv));
    if (sv) kids.push(...waysEl(sv));
    svPanel.replaceChildren(...kids);
    svPanel.hidden = !kids.length;
    root.classList.toggle('game--sept', kids.length > 0);
    fitSeven();
  };
  /**
   * Pliant : le tableau du 7 prend la place des cartes, centré sur leur case. Il peut déborder dans le vide qui l'entoure,
   * jusqu'aux blocs voisins (la consigne au-dessus, les boutons ou le fil des coups dessous) ; au-delà, il rapetisse.
   */
  const fitSeven = () => {
    svPanel.style.scale = '';
    svPanel.classList.remove('sv--plat');
    if (!fold || svPanel.hidden) return;
    const zone = pliCartes.getBoundingClientRect(), mid = (zone.top + zone.bottom) / 2, box = pliMain.getBoundingClientRect();
    let top = box.top, bottom = box.bottom;
    for (const el of pliMain.children) {
      const r = el.getBoundingClientRect();
      // Seuls comptent les blocs au-dessus ou au-dessous de la case (pas ceux d'à côté, ni les fenêtres par-dessus).
      if (el === pliCartes || el === choicePop || !r.height || r.right <= zone.left + 4 || r.left >= zone.right - 4) continue;
      if (r.bottom <= mid) top = Math.max(top, r.bottom);
      else if (r.top >= mid) bottom = Math.min(bottom, r.top);
    }
    const room = Math.max(zone.height + 14, 2 * Math.min(mid - top, bottom - mid) - 8);
    const fits = () => Math.min(1, room / (svPanel.offsetHeight || 1), zone.width / (svPanel.offsetWidth || 1));
    let k = fits();
    // Case étroite et basse : sur deux rangées, le tableau rapetisserait trop pour se lire ; il reste sur une seule.
    if (k < 0.75) {
      svPanel.classList.add('sv--plat');
      const flat = fits();
      if (flat > k) k = flat;
      else svPanel.classList.remove('sv--plat');
    }
    if (k < 1) svPanel.style.scale = k.toFixed(3);
  };

  const plan = (): Plan => {
    if (sel === null || !myTurn()) return empty;
    const card = myHand()[sel];
    let ms = legalMovesFor(view, me, card);
    // Sortie de secours : avec une 2e carte choisie, les deux sont défaussées et la bille sort ; sinon la carte se joue comme d'habitude.
    const pair = sel2 === null ? '' : myHand()[sel2];
    const rescue = pair ? ms.filter(isRescue).find((m) => m.pair === pair) : undefined;
    if (rescue) {
      pick = rescue.pawn;
      return { ...empty, moves: [rescue], chosen: rescue, cands: [rescue.pawn] };
    }
    ms = ms.filter((m) => !isRescue(m));
    if (!ms.length) return empty;
    if (ms.every((m) => m.kind === 'discard')) return { ...empty, moves: ms, chosen: ms.find((m) => m.card === card) ?? ms[0] };
    // La défausse permise parce qu'il ne reste que des coups facultatifs : gardée de côté, pour la proposer aussi
    // avec le 7 et avec le Joker (une fois sa valeur choisie, ses coups ne la contiennent plus).
    const discard = ms.find((m) => m.kind === 'discard');
    let jokerValues: Rank[] = [];
    if (rankOf(card) === 'X') {
      const vals = new Set(ms.flatMap((m) => (m.kind === 'discard' ? [] : [m.as])));
      jokerValues = JOKER_ORDER.filter((r) => vals.has(r));
      if (jokerAs === null && jokerValues.length === 1) jokerAs = jokerValues[0];
      if (jokerAs === null) return { ...empty, moves: ms, jokerValues };
      ms = ms.filter((m) => m.kind !== 'discard' && m.as === jokerAs);
    }
    const play = ms.filter((m): m is Exclude<Move, { kind: 'discard' }> => m.kind !== 'discard');
    const cands: PawnRef[] = [];
    const add = (r: PawnRef) => { if (!cands.some((c) => sameRef(c, r))) cands.push(r); };
    play.forEach((m) => (m.kind === 'seven' ? m.parts.forEach((p) => add(p.pawn)) : add(m.pawn)));
    if (play[0]?.kind === 'seven') {
      const sv = planSeven(`${view.v}|${card}|${jokerAs ?? ''}`, play.filter((m): m is SevenMove => m.kind === 'seven'));
      // Le 7 ne peut que faire refaire un tour, et rien d'autre ne se joue : comme avec les autres cartes, le joueur
      // choisit d'abord entre refaire un tour et défausser (refaire un tour n'est jamais obligatoire).
      const chosen = discard && way !== 'lap' ? (way === 'discard' ? discard : null) : sv.option?.move ?? null;
      return { moves: ms, chosen, cands: sv.pawns, targets: [], jokerValues, seven: sv, ways: discard ? ['lap', 'discard'] : undefined };
    }
    if (!pick && cands.length === 1) pick = cands[0];
    if (!pick) return { moves: ms, chosen: null, cands, targets: [], jokerValues, seven: null };
    const mine = play.filter((m): m is Exclude<typeof m, { kind: 'seven' }> => m.kind !== 'seven' && sameRef(m.pawn, pick!));
    if (mine[0]?.kind === 'swap') {
      const targets = mine.map((m) => (m.kind === 'swap' ? m.target : m.pawn));
      if (!target && targets.length === 1) target = targets[0];
      const chosen = target ? mine.find((m) => m.kind === 'swap' && sameRef(m.target, target!)) ?? null : null;
      return { moves: ms, chosen, cands, targets, jokerValues, seven: null };
    }
    const { chosen, ways } = decide(mine, discard);
    return { moves: ms, chosen, cands, targets: [], jokerValues, ways, seven: null };
  };

  const onPawn = (r: PawnRef) => {
    if (rb) {
      if (!rbPlan()?.refs.some((x) => sameRef(x, r))) return;
      rb.ref = r;
      tap('bille');
      return render();
    }
    const pl = plan();
    tip = null; // le joueur choisit lui-même : l'explication de l'astuce ne vaut plus
    if (pl.targets.some((t) => sameRef(t, r))) target = r;
    else if (pl.seven) {
      const sv = pl.seven;
      if (!sv.pawns.some((c) => sameRef(c, r))) return;
      // Le tour ou la défausse se choisit d'abord, sous la consigne.
      if (pl.ways && way !== 'lap') {
        tap('refus');
        return toast('Choisis d’abord : un tour, ou la défausse.');
      }
      if (sv.pawns.length <= 2 || sv.options.length === 1) {
        // Les billes jouables sont déjà toutes dans le partage : en toucher une, c'est lui donner les 7 pas (comme avec les autres cartes).
        if (!optionsWith(sv.options, sv.sel, new Map([[pawnKey(r), 7]])).length) {
          tap('refus');
          return toast(`${letterOf(sv, r)} ne peut pas faire les 7 pas : choisis un partage.`);
        }
        svSteps = new Map([[pawnKey(r), 7]]);
      } else if (rowOf(sv, r) >= 0) {
        // Bille déjà dans le partage : la retoucher la retire.
        svSel = svSel.filter((x) => !sameRef(x, r));
        svSteps = new Map();
      } else {
        const ok = canAdd(sv.options, svSel, r, sevenMax());
        if (ok !== 'ok') {
          tap('refus');
          return toast(ok === 'max' ? 'Deux billes au plus : retouche une bille pour la retirer.' : 'Ces billes ne peuvent pas se partager ce 7.');
        }
        svSel = [...svSel, r];
        svSteps = new Map();
      }
      svLaps = new Set();
    } else if (pl.cands.some((c) => sameRef(c, r))) {
      pick = r;
      target = null;
      way = null;
    } else return;
    tap('bille');
    render();
  };

  /** Une colonne du tableau touchée : ce partage est choisi (on rentre d'office ; refaire un tour se choisit ensuite). */
  const onColumn = (sv: SevenPlan, c: Column) => {
    const [a, b] = sv.sel;
    tip = null;
    if (!c.options.length) {
      // On dit pourquoi, sans se tromper de bille : laquelle ne peut pas faire ses pas, là où elle est.
      tap('refus');
      return toast(!canWalk(view, a, c.a) ? `${letterOf(sv, a)} ne peut pas avancer de ${c.a} ici.`
        : !canWalk(view, b, c.b) ? `${letterOf(sv, b)} ne peut pas avancer de ${c.b} ici.`
          // Une bille du partenaire ne joue qu'une fois sa propre dernière bille rentrée.
          : a.s !== b.s ? `${letterOf(sv, b)} ne joue que si ${letterOf(sv, a)} rentre à la maison.` : 'Ces deux mouvements ne vont pas ensemble.');
    }
    tap('bille');
    svSteps = new Map([[pawnKey(a), c.a], [pawnKey(b), c.b]]);
    svLaps = new Set();
    render();
  };
  /** Rentrer ou refaire un tour, pour une bille du partage choisi. */
  const onWay = (r: PawnRef, lap: boolean) => {
    const sv = plan().seven;
    if (!sv) return;
    tip = null;
    const want = new Set(svLaps);
    if (lap) want.add(pawnKey(r));
    else want.delete(pawnKey(r));
    const o = pickOption(sv.same, want, r);
    if (o) svLaps = new Set(o.shares.filter((sh) => sh.lap).map((sh) => pawnKey(sh.pawn)));
    tap('touche');
    render();
  };
  /** Variante (trois billes ou plus) : un pas de plus ou de moins pour une bille. */
  const onStep = (sv: SevenPlan, r: PawnRef, d: 1 | -1) => {
    const n = (svSteps.get(pawnKey(r)) ?? 0) + d;
    if (n < 0) return;
    const next = new Map(svSteps).set(pawnKey(r), n);
    if (d > 0 && (sv.left <= 0 || !canReach(sv.options, sv.sel, next))) return void tap('refus');
    tip = null;
    svSteps = next;
    svLaps = new Set();
    tap('bille');
    render();
  };

  /** Progressions successives d'un pion qui fait `steps` pas (négatif = recule). */
  const walk = (p: number, steps: number, lap = false) => {
    const out: number[] = [];
    // À reculons, une bille en maison redescend vers son 1er trou puis ressort par le trou d'entrée.
    const back = (q: number) => (inHome(N, q) ? (q === L + 1 ? homeEntry(N) : q - 1) : (q - 1 + L) % L);
    for (let k = 0; k < Math.abs(steps); k++) out.push((p = steps > 0 ? (lap && p === homeEntry(N) ? 0 : stepForward(N, p)) : back(p)));
    return out;
  };

  /** Écran de table : le coup que prépare le joueur dont c'est le tour (envoyé par son téléphone). */
  const aimedMove = (): Move | null => {
    const raw = view.phase === 'play' ? src.aims?.[view.turn]?.m : '';
    if (!raw) return null;
    try { return JSON.parse(raw) as Move; } catch { return null; }
  };
  /** Écran de table : les billes du partage du 7 que prépare le joueur et leurs pas, 0 compris (« s.i:n,… »). */
  const aimedSplit = (): [string, number][] => {
    const raw = view.phase === 'play' ? src.aims?.[view.turn]?.sp : '';
    return (raw ? raw.split(',') : []).map((x) => x.split(':')).filter((x) => x.length === 2 && Number(x[1]) >= 0)
      .map(([k, n]) => [k, Number(n)] as [string, number]);
  };
  /** Places dont le coup renverrait une bille. Sur la tablette, la main du joueur n'est pas connue : on y met la carte jouée. */
  const victimsOf = (m: Move): number[] => {
    try {
      const st = watching ? { ...view, hands: view.hands.map((hd, k) => (k === view.turn ? (isRescue(m) ? [m.card, m.pair] : [m.card]) : hd ?? [])) } : view;
      return applyMove(st, m).lastCaptures.map((c) => c.s);
    } catch { return []; }
  };
  const captures = (m: Move) => victimsOf(m).length > 0;

  const preview = (pl: Plan) => {
    pathLayer.replaceChildren();
    ghostLayer.replaceChildren();
    if (rb) return previewRebond();
    if (!watching && pl.seven) return previewShares(sevenShown(pl));
    const m = watching ? aimedMove() : pl.chosen;
    const sevenSplit = watching ? aimedSplit() : [];
    if (sevenSplit.length && (!m || m.kind === 'seven')) return previewAimed(sevenSplit, m);
    if (m?.kind === 'swap') {
      // Valet : une ligne animée relie les deux billes qui vont s'échanger, avant de confirmer.
      const [x1, y1] = xy(m.pawn.s, m.pawn.i, view.pawns[m.pawn.s][m.pawn.i].p);
      const [x2, y2] = xy(m.target.s, m.target.i, view.pawns[m.target.s][m.target.i].p);
      const len = Math.hypot(x2 - x1, y2 - y1), ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      pathLayer.append(
        h('div', { class: 'swap-line', style: { left: r1(x1), top: r1(y1), width: r1(len), transform: `rotate(${r1(ang)}deg)` } }),
        h('div', { class: 'swap-mid', style: { left: r1((x1 + x2) / 2), top: r1((y1 + y2) / 2) } }, '⇄'));
      const z = Z.ps + 10;
      for (const [x, y] of [[x1, y1], [x2, y2]]) ghostLayer.append(h('div', { class: 'ghost ghost--swap', style: { left: r1(x - z / 2), top: r1(y - z / 2), width: z, height: z } }));
      return false;
    }
    if (!m || m.kind === 'discard') return false;
    const cap = captures(m);
    const ghost = (s: number, i: number, p: number) => {
      const [x, y] = xy(s, i, p), z = Z.ps + 8;
      ghostLayer.append(h('div', { class: 'ghost', style: { left: r1(x - z / 2), top: r1(y - z / 2), width: z, height: z, borderColor: cap ? 'var(--ink)' : 'var(--coral)' } }));
    };
    const dots = (s: number, ps: number[]) => ps.slice(0, -1).forEach((p, k) => {
      if (inHome(N, p)) return;
      const [x, y] = g.track[trackIndex(g, vu(), s, p)], dz = Z.hs * 0.5;
      pathLayer.append(h('div', { class: 'path-dot', style: { left: r1(x - dz / 2), top: r1(y - dz / 2), width: r1(dz), height: r1(dz), animation: `tocPath 1.1s ease-in-out ${((k + 1) * 0.07).toFixed(2)}s infinite` } }));
    });
    if (m.kind === 'exit') ghost(m.pawn.s, m.pawn.i, 0);
    else if (m.kind === 'step') {
      const ps = walk(view.pawns[m.pawn.s][m.pawn.i].p, m.steps, m.lap);
      dots(m.pawn.s, ps);
      ghost(m.pawn.s, m.pawn.i, ps[ps.length - 1]);
    } else {
      const cur = new Map<string, number>();
      for (const part of m.parts) {
        const k = key(part.pawn);
        const ps = walk(cur.get(k) ?? view.pawns[part.pawn.s][part.pawn.i].p, part.steps, part.lap);
        cur.set(k, ps[ps.length - 1]);
        dots(part.pawn.s, ps);
      }
      cur.forEach((p, k) => { const [s, i] = k.split('.').map(Number); ghost(s, i, p); });
    }
    return cap;
  };

  /**
   * Une bille d'un partage du 7 sur le plateau : son chemin et sa case d'arrivée, qui porte sa lettre, à la couleur de sa
   * ligne dans le tableau (blanche, noire…). row < 0 : une bille seule, dessinée comme avec les autres cartes.
   * off : partage pas encore jouable (écran de table), en gris.
   */
  const drawShare = (r: PawnRef, from: number, steps: number, lap: boolean, row: number, letter: string, o: { off?: boolean; hit?: boolean } = {}) => {
    const ps = walk(from, steps, lap), tone = o.off ? ' path-dot--off' : row < 0 ? '' : ' path-dot--r' + row;
    ps.slice(0, -1).forEach((p, j) => {
      if (inHome(N, p)) return;
      const [x, y] = g.track[trackIndex(g, vu(), r.s, p)], dz = Z.hs * 0.5;
      pathLayer.append(h('div', { class: 'path-dot' + tone, style: { left: r1(x - dz / 2), top: r1(y - dz / 2), width: r1(dz), height: r1(dz), animation: `tocPath 1.1s ease-in-out ${((j + 1) * 0.07).toFixed(2)}s infinite` } }));
    });
    const [x, y] = xy(r.s, r.i, ps[ps.length - 1]), z = Z.ps + 8;
    const at = { left: r1(x - z / 2), top: r1(y - z / 2), width: z, height: z };
    if (row < 0 && !o.off) ghostLayer.append(h('div', { class: 'ghost', style: { ...at, borderColor: o.hit ? 'var(--ink)' : 'var(--coral)' } }));
    else ghostLayer.append(h('div', { class: `ghost ghost--qui ghost--${o.off ? 'off' : 'r' + row}` + (o.hit ? ' ghost--hit' : ''), style: at }, h('b', null, letter)));
  };
  /** Le partage du 7 choisi, sur son téléphone : le chemin et l'arrivée de chaque bille. Vrai si une bille est renvoyée. */
  const previewShares = (sv: SevenPlan | null) => {
    const o = sv?.option;
    if (!sv || !o) return false;
    const many = sv.sel.length > 1;
    for (const sh of o.shares) drawShare(sh.pawn, sh.from, sh.steps, sh.lap, many ? rowOf(sv, sh.pawn) : -1, many ? letterOf(sv, sh.pawn) : '', { hit: sh.hits.length > 0 });
    return o.captures.length > 0;
  };
  /**
   * Écran de table : le partage que prépare le joueur dont c'est le tour, avec les mêmes lettres et les mêmes couleurs
   * que sur son téléphone. Gris tant que le partage n'est pas jouable.
   */
  const previewAimed = (parts: [string, number][], m: Move | null) => {
    const order = (src.aims?.[view.turn]?.n ?? '').split(',');
    parts.forEach(([k, n], row) => {
      const [s, i] = k.split('.').map(Number), pw = view.pawns[s]?.[i];
      if (!pw || n <= 0) return;
      const lap = m?.kind === 'seven' && m.parts.some((p) => key(p.pawn) === k && !!p.lap);
      drawShare({ s, i }, pw.p, n, lap, parts.length > 1 ? row : -1, parts.length > 1 ? LETTERS[order.indexOf(k)] ?? '' : '', { off: !m });
    });
    return !!m && captures(m);
  };

  const commit = () => {
    if (giving() && sel !== null) {
      const card = myHand()[sel];
      tap('jouer');
      clearSel();
      src.give(card);
      return;
    }
    if (rb) {
      const x = rbPlan()?.action;
      if (!x) return;
      tap('jouer');
      clearSel();
      render();
      src.rebondir(x);
      return;
    }
    const pl = plan();
    if (!pl.chosen) return;
    tap('jouer');
    clearSel();
    src.play(pl.chosen);
  };

  /** « ton As », « ta Dame », « ton 8 »… */
  const cardName = (c: Card) => {
    const r = rankOf(c);
    return r === 'Q' ? 'ta Dame' : 'ton ' + (({ A: 'As', K: 'Roi', J: 'Valet', X: 'Joker' } as Record<string, string>)[r] ?? r);
  };
  const suggest = () => {
    if (!myTurn()) return;
    // Sa carte Rebondissement serait un bon coup : elle est choisie, prête à jouer.
    const carte = rbActs().length ? botRebond(view, () => 0.5) : null;
    if (carte && (carte.a === undefined || (src.joignable?.(carte.a) ?? true))) {
      tap('touche');
      clearSel();
      rb = { ref: carte.ref, a: carte.a, card: carte.card };
      return render();
    }
    const m = botMove(view, () => 0.5, 0);
    if (!m) return;
    tap('touche');
    clearSel();
    const hand = myHand();
    if (m.kind === 'discard') {
      sel = Math.max(0, m.card ? hand.indexOf(m.card) : 0);
      tip = m.card ? 'Aucun coup possible : défausse cette carte.' : 'Aucun coup possible : tu passes la donne.';
      return render();
    }
    sel = hand.indexOf(m.card);
    if (isRescue(m)) {
      sel2 = hand.indexOf(m.pair);
      tip = 'Deux donnes sans bille sortie : défausse ces deux cartes pour en sortir une.';
      return render();
    }
    if (rankOf(m.card) === 'X') jokerAs = m.as;
    if (m.kind === 'seven') {
      svSel = m.parts.map((p) => p.pawn);
      svSteps = new Map(m.parts.map((p) => [key(p.pawn), p.steps]));
      svLaps = new Set(m.parts.filter((p) => p.lap).map((p) => key(p.pawn)));
    } else {
      pick = m.pawn;
      if (m.kind === 'swap') target = m.target;
    }
    // Devant ou dans sa maison, l'astuce a déjà choisi sa façon de jouer : le coup proposé est prêt.
    if (m.kind === 'step' || m.kind === 'seven') way = isLap(m) ? 'lap' : leavesHome(view, m) ? 'out' : 'home';
    const after = applyMove(view, m);
    const victims = [...new Set(after.lastCaptures.filter((c) => teamOf(N, c.s) !== teamOf(N, me)).map((c) => nameOf(c.s)))];
    const home = m.kind !== 'seven' && inHome(N, after.pawns[m.pawn.s][m.pawn.i].p) && !inHome(N, view.pawns[m.pawn.s][m.pawn.i].p);
    let text = m.kind === 'exit' ? `Sors une bille avec ${cardName(m.card)}.`
      : m.kind === 'swap' ? `Échange ta bille avec celle ${deNom(nameOf(m.target.s))}.`
        : m.kind === 'seven' ? (m.parts.length > 1 ? `Partage ton 7 : ${m.parts.map((p) => p.steps).join(' + ')}.` : 'Avance cette bille de 7.')
          : m.steps < 0 ? (leavesHome(view, m) ? 'Fais ressortir cette bille de ta maison avec le 4.' : 'Recule cette bille de 4 : elle se rapproche de sa maison.')
            : `Avance cette bille de ${m.steps} avec ${cardName(m.card)}.`;
    if (home) text += ' Elle rentre à la maison !';
    if (victims.length) text += ` Ça renvoie ${victims.join(' et ')} dans sa réserve !`;
    tip = text;
    render();
  };

  // ---------- Pioche : un vrai paquet, mélangé à chaque manche, donnes de 5, 4 puis 4 cartes ----------
  /** Cartes restant dans la pioche (comme sur la table) et taille de la prochaine donne (null : nouvelle manche, paquet remélangé). */
  const deckLeft = () => {
    const k = view.dealNo % DEAL_CYCLE.length;
    const total = (52 + view.variants.jokers) * decksFor(N);
    // Avant la distribution (« On distribue… »), la donne en cours n'est pas encore sortie du paquet.
    const dealt = DEAL_CYCLE.slice(0, view.phase === 'deal' ? k : k + 1).reduce((a, b) => a + b, 0) * N;
    const nextK = (k + 1) % DEAL_CYCLE.length;
    return { left: Math.max(0, total - dealt), next: view.phase === 'deal' ? DEAL_CYCLE[k] : nextK === 0 ? null : DEAL_CYCLE[nextK] };
  };
  const deckText = () => {
    const { left, next } = deckLeft();
    return `Pioche : ${left} carte${left > 1 ? 's' : ''} · ${next === null ? 'ensuite : nouveau paquet mélangé' : `${view.phase === 'deal' ? 'donne de' : 'prochaine donne :'} ${next} cartes`}`;
  };

  // ---------- Journal des derniers coups ----------
  /** Le texte du moteur (« @2 avance un pion de 5 et renvoie à la base @1 ») dit avec les mots de l'app. */
  const logText = (text: string, seat: number) => text
    .replace(new RegExp(`^@${seat} `), '')
    // Les parenthèses du moteur : le partage du 7 (« 4 + 3 ») est gardé, le nom de la carte (déjà montrée) retiré.
    .replace(/ \(([^)]*)\)/g, (_, inner: string) => (inner.includes('+') ? ` : ${inner}` : ''))
    .replace(/ et renvoie à la base (.*)$/, ' : BOUM sur $1')
    .replace(/un autre de ses pions/g, 'une autre de ses billes').replace(/un de ses pions/g, 'une de ses billes')
    .replace(/un pion/g, 'une bille').replace(/ses pions/g, 'ses billes').replace(/pion/g, 'bille')
    .replace(/@(\d+)/g, (_, k: string) => nameOf(Number(k)));
  const journalRows = (count: number) => {
    const moves = view.log.filter((e) => e.card || e.r || /défausse/.test(e.text)).slice(-count).reverse();
    return moves.length ? moves.map((e) => {
        const c = e.card ? cardLook(e.card, view.variants) : null;
        return h('div', { class: 'g-journal-row' },
          h('i', { style: { background: tint(e.seat).c } }),
          h('span', { class: 'g-journal-text' }, h('b', null, nameOf(e.seat)), ' ' + logText(e.text, e.seat)),
          c ? h('span', { class: 'g-journal-card', style: { color: c.red ? '#e5482a' : '#2b2a3d' } }, c.r + c.s) : e.r && h('span', { class: 'g-journal-card', style: { color: familleDe(e.r).fond === '#ffcf1f' ? '#e3a700' : familleDe(e.r).fond } }, '★'));
      }) : [h('span', { class: 't-body' }, 'Aucun coup pour l’instant.')];
  };
  const renderJournal = () => {
    renderFil();
    if (journal.hidden) return;
    journal.replaceChildren(h('span', { class: 't-label' }, 'Les 4 derniers coups'), h('span', { class: 'g-deck-line' }, deckText()), ...journalRows(4));
  };
  const toggleJournal = (want?: boolean) => {
    // Pliant : le fil des coups a sa place dans la grille (un onglet, une colonne ou une fenêtre).
    if (fold) return foldJournal(want);
    const open = want ?? !!journal.hidden;
    journal.hidden = !open;
    journalBtn.setAttribute('aria-expanded', String(open));
    renderJournal();
  };
  // Un toucher ailleurs referme le journal.
  const closeJournalOutside = (e: Event) => {
    const t = e.target as Node;
    if (fold) { if (filOpen && !pliFil.contains(t) && !journalBtn.contains(t)) foldJournal(false); }
    else if (!journal.hidden && !journal.contains(t) && !journalBtn.contains(t)) toggleJournal(false);
  };
  document.addEventListener('pointerdown', closeJournalOutside, true);

  // ---------- Initiation : une leçon au moment où elle sert ----------
  interface Lesson { id: string; mood: Humeur; title: string; text: () => string; ranks: () => string[]; when: () => boolean }
  const reserve = () => view.pawns[me].some((pw) => pw.p < 0);
  const onTrack = () => view.pawns[me].filter((pw) => pw.p >= 0 && !inHome(N, pw.p)).length;
  const has = (r: string) => myHand().some((c) => rankOf(c) === r);
  const myMoves = () => myHand().flatMap((c) => legalMovesFor(view, me, c));
  const homeBefore = () => view.pawns[me].filter((pw) => inHome(N, pw.p)).length;
  const LESSONS: Lesson[] = [
    {
      id: 'echange', mood: 'concentre', title: 'L’échange', ranks: () => (has('9') ? ['9'] : []), when: () => giving(),
      text: () => `Passe une carte à ${nameOf(partner(N, me))}, face cachée.${has('9') ? ' Garde l’As, le Roi et le 7 : donne le 9.' : ' Garde tes As, Rois et 7.'}`,
    },
    {
      id: 'sortir', mood: 'content', title: 'Sortir une bille', ranks: () => ['A', 'K'], when: () => myTurn() && reserve() && (has('A') || has('K')),
      text: () => 'L’As et le Roi sortent une bille de ta réserve sur ta case de départ. Touche l’As, puis Jouer.',
    },
    {
      id: 'boum', mood: 'panique', title: 'BOUM !', when: () => myTurn() && myMoves().some((m) => m.kind !== 'discard' && applyMove(view, m).lastCaptures.some((c) => teamOf(N, c.s) !== teamOf(N, me))),
      ranks: () => myMoves().filter((m) => m.kind !== 'discard' && applyMove(view, m).lastCaptures.some((c) => teamOf(N, c.s) !== teamOf(N, me))).map((m) => rankOf(m.card)),
      text: () => 'Une de tes cartes tombe pile sur une bille adverse : elle retourne dans sa réserve !',
    },
    {
      id: 'maison', mood: 'joie', title: 'Rentrer à la maison', when: () => myTurn() && myMoves().some((m) => m.kind !== 'discard' && applyMove(view, m).pawns[me].filter((pw) => inHome(N, pw.p)).length > homeBefore()),
      ranks: () => myMoves().filter((m) => m.kind !== 'discard' && applyMove(view, m).pawns[me].filter((pw) => inHome(N, pw.p)).length > homeBefore()).map((m) => rankOf(m.card)),
      text: () => 'Au compte exact, ta bille entre dans ta maison. Les 4 rentrées, tu joues celles de ton partenaire.',
    },
    {
      id: 'sept', mood: 'concentre', title: 'Le 7 se partage', ranks: () => ['7'], when: () => myTurn() && has('7') && onTrack() >= 2,
      text: () => 'Touche le 7 : un tableau montre toutes les façons de partager ses 7 pas entre tes deux billes. Touche celle que tu veux.',
    },
    {
      id: 'quatre', mood: 'concentre', title: 'Le 4 recule', ranks: () => ['4'], when: () => myTurn() && has('4') && onTrack() >= 1,
      text: () => 'Le 4 fait reculer de 4 trous. Juste après ton départ, ça te rapproche de ta maison !',
    },
    {
      id: 'valet', mood: 'panique', title: 'Le Valet échange', ranks: () => ['J'], when: () => myTurn() && myMoves().some((m) => m.kind === 'swap'),
      text: () => 'Le Valet échange une de tes billes avec une autre bille du parcours, même adverse.',
    },
    {
      id: 'avancer', mood: 'content', title: 'Avancer', ranks: () => [], when: () => myTurn() && myMoves().some((m) => m.kind === 'step' && m.steps > 0 && !['7', '4'].includes(rankOf(m.card))),
      text: () => 'Les autres cartes avancent d’autant de trous : le 9 de 9, la Dame de 12.',
    },
    {
      id: 'defausse', mood: 'panique', title: 'Aucun coup possible', ranks: () => [], when: () => myTurn() && myMoves().every((m) => m.kind === 'discard'),
      text: () => 'Aucune carte ne peut jouer : tu passes, et tu défausses.',
    },
  ];
  const learned = new Set<string>();
  let lesson: Lesson | null = null;
  let lessonNo = 0;
  let lessonFor = '';
  /**
   * La leçon à montrer maintenant (une seule à la fois), recalculée à chaque nouvel état et quand ton tour
   * commence vraiment (après les animations). Une leçon compte comme vue dès qu'elle s'affiche.
   */
  const currentLesson = () => {
    if (!src.initiation) return null;
    const active = myTurn() || giving();
    const id = `${view.v}|${view.phase}|${myHand().join()}|${active}`;
    if (id !== lessonFor) {
      lessonFor = id;
      lesson = active ? LESSONS.find((l) => !learned.has(l.id) && l.when()) ?? null : null;
      if (lesson) {
        learned.add(lesson.id);
        lessonNo = learned.size;
        if (lessonNo === LESSONS.length) setTimeout(() => toast('Dernière leçon : tu connais toutes les règles !', 2200), 300);
      }
    }
    return lesson;
  };

  // ---------- Rendu ----------
  let homesBefore: number[] = [];
  const renderTop = () => {
    roundEl.textContent = `Manche ${Math.floor(view.dealNo / 3) + 1} · Donne ${(view.dealNo % 3) + 1}`;
    roundEl.setAttribute('aria-label', `${roundEl.textContent} : voir les derniers coups`);
    deckCount.textContent = String(deckLeft().left);
    turnEl.textContent = view.phase === 'over' ? 'Partie terminée'
      : view.phase === 'deal' ? 'On distribue…'
        // Titre court : la consigne complète (« Elle part chez Mimi ») est dans le panneau sous le plateau.
        : view.phase === 'exchange' ? (watching ? 'Échange des cartes…' : view.exchange[me] ? 'On attend…' : 'L’échange')
          : view.turn === me && !watching ? 'À toi de jouer' : `Tour ${deNom(nameOf(view.turn))}`;
    const myTeam = teamOf(N, me);
    const teams = [myTeam, ...Array.from({ length: N / 2 }, (_, t) => t).filter((t) => t !== myTeam)];
    // Une case par équipe, à sa couleur : son nom et ses billes rentrées (la tienne d'abord, le nom vers l'extérieur).
    const homes = teams.map((t) => [t, t + N / 2].reduce((a, s) => a + view.pawns[s].filter((pw) => inHome(N, pw.p)).length, 0));
    const plus = homes.map((n, k) => homesBefore.length > 0 && n > (homesBefore[k] ?? 0));
    homesBefore = homes;
    scoreEl.setAttribute('aria-label', 'Billes rentrées : ' + teams.map((t, k) => `${TEAM_NAMES[t]} ${homes[k]}`).join(', '));
    scoreEl.replaceChildren(...teams.map((t, k) => h('div', { class: k ? 'g-score__rev' : undefined, style: { background: TEAM_BG[t], color: TEAM_INK[t] } },
      h('span', null, TEAM_NAMES[t]), h('b', { class: plus[k] ? 'g-score__plus' : undefined }, homes[k]))));
  };

  /** Le joueur qui jouera après le joueur actif (le suivant qui a encore des cartes), ou -1. */
  const nextSeat = () => {
    for (let k = 1; k < N; k++) {
      const s = (view.turn + k) % N;
      if (view.hands[s]?.length) return s;
    }
    return -1;
  };

  // ---------- Humeurs des persos ----------
  /** Humeurs passagères (après un BOUM) : place → humeur, jusqu'à une heure donnée. */
  const flash = new Map<number, { mood: Humeur; until: number }>();
  const setFlash = (s: number, mood: Humeur, ms = 3000) => {
    flash.set(s, { mood, until: Date.now() + ms });
    renderMoods();
    setTimeout(() => { if (!disposed) renderMoods(); }, ms + 40);
  };
  /** Places dont une bille est visée par le coup que tu prépares (ou que la table voit préparer). */
  let threatened = new Set<number>();
  const moodOf = (s: number): Humeur => {
    const f = flash.get(s);
    if (f && f.until > Date.now()) return f.mood;
    if (view.phase === 'over') return teamOf(N, s) === view.winner ? 'joie' : 'ko';
    if (threatened.has(s)) return 'panique';
    // À l'échange, celui qui n'a pas encore donné réfléchit ; celui à qui tu t'apprêtes à donner trépigne.
    if (view.phase === 'exchange') return giving() && sel !== null && s === partner(N, me) ? 'joie' : view.exchange[s] ? 'content' : 'concentre';
    return view.phase === 'play' && view.turn === s ? 'concentre' : 'content';
  };
  const renderMoods = () => {
    for (let s = 0; s < N; s++) setHumeur(avEls[s].face, avEls[s].char, avEls[s].color, moodOf(s), { flip: avEls[s].flip });
    if (fold) ficheEls.forEach((f, s) => setHumeur(f.face, avEls[s].char, avEls[s].color, moodOf(s)));
  };

  const renderAvatars = () => {
    const starting = view.phase === 'deal' || view.phase === 'exchange';
    const upNext = view.phase === 'play' ? nextSeat() : -1;
    for (let s = 0; s < N; s++) {
      const active = view.phase === 'play' && view.turn === s;
      const e = avEls[s];
      const label = starting && s === view.turn ? 'Commence' : starting && s === view.dealer ? 'Distribue' : s === upNext ? 'Ensuite' : '';
      e.chip.textContent = label;
      e.chip.hidden = !label;
      e.chip.classList.toggle('seat-av__chip--first', label === 'Commence');

      // L'échange : chacun voit qui a donné sa carte, et qui la choisit encore. (L'état vient de la partie, pas du vol.)
      const don = view.phase !== 'exchange' ? '' : view.exchange[s] ? 'oui' : 'non';
      if (e.root.dataset.don !== don) {
        e.root.dataset.don = don;
        e.don.replaceChildren(...(don === 'oui' ? [icon(ICONS.check, 13, 4.5)] : don === 'non' ? [h('i'), h('i'), h('i')] : []));
        e.don.setAttribute('aria-label', don === 'oui' ? 'A donné sa carte' : don === 'non' ? 'Choisit sa carte' : '');
      }
      e.root.classList.toggle('seat-av--receveur', giving() && sel !== null && s === partner(N, me));
      e.root.classList.toggle('seat-av--next', !!label);
      e.root.style.transform = `scale(${active ? 1.14 : 1})`;
      e.pulse.hidden = !active;
      // À qui le tour : un anneau tourne autour du joueur actif, les autres pâlissent un peu.
      e.spin.hidden = !active;
      e.root.classList.toggle('seat-av--turn', active);
      e.root.classList.toggle('seat-av--wait', view.phase === 'play' && !active);
      e.cards.textContent = ` · ${view.hands[s]?.length ?? 0}`;
      const tient = !!view.rebond && !!view.rebond.tenus[s] && !enVol.has(s);
      e.rb.hidden = !tient;
      e.root.classList.toggle('seat-av--off', !src.players[s].online && !src.players[s].bot && (watching || s !== me));
      rpads[s].classList.toggle('pad--glow', active);
      // Pliant : la fiche du joueur dit la même chose (ses cartes, ses billes rentrées, son tour).
      const f = fold ? ficheEls.get(s) : undefined;
      if (f) {
        const n = view.hands[s]?.length ?? 0, home = view.pawns[s].filter((pw) => inHome(N, pw.p)).length;
        f.cards.replaceChildren(`${n} carte${n > 1 ? 's' : ''}`, ...(tient ? [miniRebond('?')] : []));
        f.dots.setAttribute('aria-label', `${home} bille${home > 1 ? 's' : ''} rentrée${home > 1 ? 's' : ''}`);
        [...f.dots.children].forEach((d, k) => d.classList.toggle('on', k < home));
        const tag = don === 'oui' ? 'A donné ✓' : don === 'non' ? 'Choisit…' : label || (s === partner(N, me) ? 'Avec toi' : '');
        f.root.dataset.don = don;
        f.chip.textContent = tag;
        f.chip.hidden = !tag;
        f.chip.classList.toggle('doux', !label);
        f.root.classList.toggle('pli__fiche--tour', active);
        f.root.classList.toggle('pli__fiche--off', !src.players[s].online && !src.players[s].bot);
      }
    }
    renderMoods();
  };

  const renderDiscard = (thump = false) => {
    if (!shown) {
      discard.className = 'discard discard--empty';
      discard.replaceChildren();
      return;
    }
    const c = cardLook(shown);
    const col = c.k === 'X' ? 'var(--violet-d)' : c.red ? 'var(--card-red)' : 'var(--ink)';
    discard.className = 'discard' + (thump ? ' discard--thump' : '');
    const suit = suitIcon(c.k);
    suit.style.color = col;
    discard.replaceChildren(...(c.k === 'X' ? [suit] : [h('b', { style: { color: col } }, c.r), suit]));
  };

  /** Quand part la carte n° i du joueur servi en `rang`-ième : on distribue tour par tour, en un peu moins d'une seconde. */
  const dealDelay = (i: number, rang: number, n: number) => ((i * N + rang) / (n * N)) * 820;
  /** La donne des autres : leurs cartes filent du paquet vers eux, l'une après l'autre. */
  const distribuer = (st: GameState) => {
    if (calm() || fold === 'tent') return;
    deck.classList.remove('board__deck--donne');
    void deck.offsetWidth;
    deck.classList.add('board__deck--donne');
    if (volOk()) {
      const paquet = posePile(true);
      for (let k = 1; k <= N; k++) {
        const s = (me + k) % N, n = st.hands[s]?.length ?? 0, aMoi = s === me && !watching;
        for (let i = 0; i < n; i++) {
          const delai = dealDelay(i, k - 1, n), c = st.hands[s][i];
          if (aMoi) {
            // Tes cartes se retournent en arrivant dans ta main.
            enRoute.add(c);
            void vol3d.voler({ geste: 'abattre', ms: 520, delai, carte: c, main: true, de: paquet, a: poseMain(i, n) }).then(() => arrivee(c));
          } else void vol3d.voler({ geste: 'distribuer', delai, de: paquet, a: poseChez(s), fondu: 90,
            pose: () => { if (!disposed) avEls[s].face.animate?.([{ transform: 'none' }, { transform: 'translateY(3px) scale(1.12,.88)', offset: 0.35 }, { transform: 'translateY(-3px) scale(.95,1.07)', offset: 0.65 }, { transform: 'none' }], { duration: 260 }); } });
        }
      }
      for (const c of enRoute) hand.querySelector(`[data-carte="${c}"]`)?.classList.add('pcard--route');
      return;
    }
    const [x0, y0] = proj.at(146, 180, 8);
    for (let k = 1; k <= N; k++) {
      const s = (me + k) % N, n = st.hands[s]?.length ?? 0;
      if (s === me && !watching) continue;
      const [x1, y1] = g.avs[armOf(N, me, s)];
      for (let i = 0; i < n; i++) {
        const c = h('div', { class: 'g-vole', 'aria-hidden': 'true' }, cardBack());
        fxScreen.append(c);
        const tour = (Math.random() - 0.5) * 60, a = c.animate([
          { transform: `translate(${BOARD_X + x0}px,${BOARD_Y + y0}px) scale(.62) rotate(-7deg)`, opacity: 1 },
          { transform: `translate(${BOARD_X + (x0 + x1) / 2}px,${BOARD_Y + (y0 + y1) / 2 - 34}px) scale(.74) rotate(${190 + tour}deg)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${BOARD_X + x1}px,${BOARD_Y + y1}px) scale(.34) rotate(${360 + tour}deg)`, opacity: 1, offset: 0.94 },
          { transform: `translate(${BOARD_X + x1}px,${BOARD_Y + y1}px) scale(.2) rotate(${360 + tour}deg)`, opacity: 0 },
        ], { duration: 380, delay: dealDelay(i, k - 1, n), easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'both' });
        a.onfinish = () => c.remove();
        setTimeout(() => c.remove(), 1700);
        if (!watching || s !== me) setTimeout(() => avEls[s].face.animate?.([{ transform: 'none' }, { transform: 'translateY(3px) scale(1.12,.88)', offset: 0.35 }, { transform: 'translateY(-3px) scale(.95,1.07)', offset: 0.65 }, { transform: 'none' }], { duration: 260 }), dealDelay(i, k - 1, n) + 350);
      }
    }
  };
  const renderHand = () => {
    const cards = myHand();
    const n = cards.length;
    const active = myTurn() || giving();
    // Cartes injouables : elles pâlissent, sauf si aucune carte ne se joue (il faut alors défausser).
    // Avec une carte Rebondissement choisie, ce sont celles qu'elle peut viser.
    const rp = rbPlan(), choisie = sel ?? (rb?.card ? Math.max(0, cards.indexOf(rb.card)) : null);
    const playable = new Set(rp ? rp.cartes : myTurn() ? myMoves().filter((m) => m.kind !== 'discard').map((m) => m.card) : []);
    // Éventail : les cartes se serrent quand la main est pleine, la carte choisie sort du rang.
    const step = n > 1 ? Math.min(64, (STAGE_W - 28 - CARD_W) / (n - 1)) : 0;
    const mid = choisie ?? (n - 1) / 2;
    // Pliant : les cartes sont à plat, en rangées (handSpot) ; la carte choisie sort du rang, son étoile derrière elle.
    const flatRow = !!fold;
    handHalo.hidden = choisie === null || !active;
    if (choisie !== null && flatRow) {
      const [hx, hy] = handSpot(choisie, n, true);
      handHalo.style.left = r1(hx - 24) + 'px';
      handHalo.style.top = r1(hy - 22) + 'px';
    } else if (choisie !== null) handHalo.style.left = r1(STAGE_W / 2 - CARD_W / 2 + (choisie - (n - 1) / 2) * step - 24) + 'px';
    // La main change de nombre de rangées (trois volets) : la grille se recale.
    if (flatRow && handGrid(n).rows !== handRows) requestAnimationFrame(() => { if (!disposed) fit(); });
    hand.replaceChildren(handHalo, ...cards.map((card, i) => {
      const dead = playable.size > 0 && !playable.has(card);
      const m = i - (n - 1) / 2, on = choisie === i || sel2 === i;
      const el = playingCard(card, {
        selected: on, ...view.variants, arriere: arriereDe(view, me),
        onclick: () => {
          if (!active) { tap('refus'); return toast('Patience, c’est pas ton tour !'); }
          tap(choisie === i ? 'touche' : 'carte');
          // La carte que vise ton Rebondissement (à donner, à transformer, à défausser).
          if (rb && rp?.cartes.includes(card)) {
            rb.card = rb.card === card ? undefined : card;
            setEmotes(false);
            return render();
          }
          // Sortie de secours : une carte déjà choisie, la suivante est la 2e à défausser (la retoucher l'enlève).
          if (sel !== null && sel !== i && rescueOn()) {
            sel2 = sel2 === i ? null : i;
            pick = null; target = null; way = null; tip = null;
            setEmotes(false);
            return render();
          }
          if (sel === i) clearSel();
          else { clearSel(); sel = i; }
          setEmotes(false);
          render();
        },
      });
      tickUnder(el);
      if (flatRow) {
        const [hx, hy] = handSpot(i, n, on);
        el.style.left = r1(hx) + 'px';
        el.style.top = r1(hy) + 'px';
        el.style.transform = 'none';
        el.style.zIndex = on ? '20' : '12';
      } else {
        el.style.left = r1(STAGE_W / 2 - CARD_W / 2 + m * step) + 'px';
        el.style.top = (on ? 0 : r1(32 + Math.abs(m) * 10)) + 'px';
        el.style.transform = `rotate(${on ? 0 : r1(m * 6)}deg)`;
        // Le pouvoir de la carte s'écrit du côté qui dépasse de l'éventail : il reste lisible sous la carte voisine.
        el.dataset.side = i < mid ? 'start' : i > mid ? 'end' : '';
        // Les cartes se recouvrent vers l'extérieur : le rang reste lisible dans un coin de chacune.
        el.style.zIndex = String(on ? 20 : 12 - Math.round(Math.abs(i - mid) * 2));
      }
      // Le 7 choisi annonce son partage en toutes lettres (son bandeau n'est plus recouvert par la carte voisine).
      if (on && rankOf(card) === '7') el.querySelector('.pcard__badge')!.textContent = '+7 partagé';
      el.classList.toggle('pcard--wait', !active);
      el.classList.toggle('pcard--sosie', card.endsWith('9'));
      if (miroir === card) el.classList.add('pcard--miroir');
      el.classList.toggle('pcard--dead', active && dead && !on);
      const ls = sel === null ? currentLesson() : null;
      if (ls && ls.ranks().includes(rankOf(card))) el.classList.add('pcard--coach');
      el.dataset.carte = card;
      el.classList.toggle('pcard--route', enRoute.has(card));
      if (dealing && !volOk()) {
        el.classList.add('pcard--deal');
        // Chaque carte part du paquet, au centre du plateau, à son tour dans la donne, et se retourne en arrivant.
        const [dx, dy] = fold ? [-30, -380] : [BOARD_X + 148 - (parseFloat(el.style.left) + CARD_W / 2), BOARD_Y + 178 - (538 + parseFloat(el.style.top) + 71)];
        el.style.setProperty('--dx', r1(dx) + 'px');
        el.style.setProperty('--dy', r1(dy) + 'px');
        el.style.setProperty('--dt', Math.round(dealDelay(i, N - 1, n)) + 'ms');
      }
      return el;
    }));
  };

  const WAY_LABEL: Record<Way, string> = { home: 'Rentrer à la maison', lap: 'Refaire un tour', out: 'Ressortir de la maison', discard: 'Défausser' };
  const renderChoice = (pl: Plan) => {
    const rp = rbPlan();
    if (rp && rp.places.length > 1) {
      choicePop.hidden = false;
      choicePop.replaceChildren(h('span', { class: 'pop__title' }, rp.c === 'mains' ? 'Avec qui ?' : 'Chez qui ?'),
        h('div', { class: 'chips' }, ...rp.places.map((p) =>
          h('button', { type: 'button', class: 'rb-cible', 'aria-pressed': String(rb!.a === p), onclick: () => { tap('touche'); rb!.a = p; render(); } }, avatar(avEls[p].char, avEls[p].color, 30), nameOf(p)))));
      return;
    }
    if ((pl.ways?.length ?? 0) > 1 && !pl.seven) {
      choicePop.hidden = false;
      choicePop.replaceChildren(h('span', { class: 'pop__title' }, pl.ways!.includes('out') ? 'Ta bille est dans sa maison' : 'Ta bille est devant sa maison'),
        h('div', { class: 'chips' }, ...pl.ways!.map((w) =>
          h('button', { type: 'button', 'aria-pressed': String(way === w), onclick: () => { tap('touche'); way = w; render(); } },
            w === 'discard' && !defausseUne(view) ? 'Défausser ma main' : WAY_LABEL[w]))));
      return;
    }
    if (pl.jokerValues.length > 1) {
      choicePop.hidden = false;
      choicePop.replaceChildren(h('span', { class: 'pop__title' }, 'Joue ton Joker comme'),
        h('div', { class: 'chips' }, ...pl.jokerValues.map((r) =>
          h('button', { type: 'button', 'aria-pressed': String(jokerAs === r), onclick: () => { tap('touche'); jokerAs = r; pick = null; target = null; svSel = []; svSteps = new Map(); svLaps = new Set(); way = null; render(); } },
            RANK_SHORT[r] ?? r))));
      return;
    }
    choicePop.hidden = true;
  };

  // ---------- Mode manette et écran de table ----------
  // Mode manette : le téléphone tourné en paysage ne montre que les cartes et les billes à choisir ; en portrait, le plateau.
  const manette = () => !watching && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600
    && root.clientWidth > root.clientHeight;
  const rankName = (r: string) => (r === 'X' ? 'Joker' : RANK_SHORT[r as Rank] ?? r);
  /** Billes à choisir : les cibles du Valet une fois sa bille choisie, sinon les billes jouables. */
  const padList = (pl: Plan) => (rb ? rbPlan()?.refs ?? [] : pick && pl.targets.length ? pl.targets : pl.cands);
  const padHint = () => giving() ? `Choisis en bas la carte à passer à ${nameOf(partner(N, me))}.`
    : view.phase === 'exchange' ? `On attend ${view.exchange.flatMap((c, s) => (c || s === me ? [] : [nameOf(s)])).join(' et ') || 'les autres'}…`
      : view.phase !== 'play' ? 'Distribution des cartes…'
        : !myTurn() ? `Tour ${deNom(nameOf(view.turn))}…`
          : rb ? 'Ton Rebondissement se joue en bas.'
          : sel === null ? 'À toi de jouer : choisis une carte en bas.' : 'Pas de bille à choisir avec cette carte : touche le bouton en bas.';
  let lastAim = 'null';
  const renderPad = (pl: Plan) => {
    // Le téléphone dit à la tablette ce qu'il prépare (même s'il montre le plateau).
    if (src.setAim && src.tableOn && !watching) {
      const ready = pl.chosen && pl.chosen.kind !== 'discard' ? JSON.stringify(pl.chosen) : '';
      // Le 7 : les billes du partage dans l'ordre de leurs lignes, avec leurs pas (0 tant que rien n'est choisi).
      const sv = sevenShown(pl);
      const sp = sv ? sv.sel.map((r) => `${key(r)}:${sv.option ? stepsOf(sv.option, r) : svSteps.get(key(r)) ?? 0}`).join(',') : '';
      // « 7 » aussi pour un Joker joué comme un 7 : la tablette montre alors les mêmes lettres que le téléphone.
      const a = myTurn() && sel !== null ? { card: pl.seven ? '7' : rankOf(myHand()[sel]), n: padList(pl).map(key).join(','), pick: pick ? key(pick) : '', m: ready, sp } : null;
      const sig = JSON.stringify(a);
      if (sig !== lastAim) {
        lastAim = sig;
        src.setAim(a);
      }
    }
    // Écran de table : les billes possibles du joueur dont c'est le tour portent un numéro, la bille choisie brille.
    // Pendant un 7, elles portent les mêmes lettres que sur son téléphone, et celles du partage la couleur de leur ligne.
    if (watching) {
      const aim = view.phase === 'play' ? src.aims?.[view.turn] : undefined;
      const nums = aim?.n ? aim.n.split(',') : [];
      const letters = aim?.card === '7';
      const rows = letters ? aimedSplit().map(([k]) => k) : [];
      pawnEls.forEach(({ outer }, k) => {
        const i = nums.indexOf(k);
        outer.dataset.num = i >= 0 ? (letters ? LETTERS[i] ?? '' : String(i + 1)) : '';
        outer.dataset.row = rows.includes(k) ? String(rows.indexOf(k)) : '';
        outer.classList.toggle('pawn--aim', !!aim?.pick && aim.pick === k);
      });
      if (aim?.card) turnEl.textContent = `Tour ${deNom(nameOf(view.turn))} · ${rankName(aim.card)}`;
      // La barre du haut est cachée sur la tablette : la manche et le score passent en tête du journal.
      tableJournal.replaceChildren(
        h('div', { class: 'table-journal__top' }, h('span', { class: 't-label' }, roundEl.textContent ?? ''), scoreEl.cloneNode(true) as HTMLElement),
        h('span', { class: 'g-deck-line' }, deckText()),
        h('span', { class: 'table-journal__turn' }, view.phase === 'over' ? 'Partie terminée' : turnEl.textContent ?? ''),
        h('span', { class: 't-label' }, 'Journal de la partie'), ...journalRows(8));
    }
    const on = manette();
    root.classList.toggle('game--manette', on);
    padPanel.hidden = !on;
    if (!on) return;
    const list = padList(pl);
    // Sans les numéros sur la tablette, le bouton dit où est la bille (et à qui elle est, si ce n'est pas la sienne).
    const where = (r: PawnRef) => {
      const p = view.pawns[r.s][r.i].p;
      // Distance jusqu'à la meilleure place de sa maison : le trou libre le plus au fond qu'elle peut atteindre
      // (on n'y saute pas de bille). Les trous de maison sont L + 1 à L + 4.
      const home = view.pawns[r.s].map((pw) => pw.p).filter((q) => inHome(N, q) && q > p);
      const best = (home.length ? Math.min(...home) : L + HOME_SIZE + 1) - 1;
      const d = inHome(N, p) ? best - p : best - L + (L - 1 - p);
      const spot = p < 0 ? 'Réserve' : inHome(N, p) ? (d > 0 ? `Maison · encore ${d} case${d > 1 ? 's' : ''}` : 'Maison')
        : best <= L ? 'entrée de la maison bloquée' : `à ${d} case${d > 1 ? 's' : ''} du fond de la maison`;
      return (r.s === me ? '' : `${nameOf(r.s)} · `) + spot;
    };
    const head = h('div', { class: 'pad-panel__head' },
      h('span', { class: 'pad-panel__title' }, src.tableOn ? 'Le plateau est sur la tablette' : 'Mode cartes'));
    const foot = h('span', { class: 'pad-panel__turn' }, 'Tourne le téléphone en portrait pour revoir le plateau.');
    // Le 7 : les billes portent leur lettre ; le tableau de partage est sous la consigne, comme en portrait.
    const sv = sevenShown(pl), all = pl.seven;
    const what = rb ? 'Touche la bille à protéger' : all && !sv ? 'Un tour ou la défausse : choisis sous la consigne'
      : !sv ? (pick && pl.targets.length ? 'Touche la bille à échanger' : 'Touche la bille à jouer')
      : sv.pawns.length > 2 ? (sevenMax() > 2 ? 'Touche les billes qui avancent' : 'Touche la bille qui avance, ou deux billes pour partager')
        : sv.pawns.length > 1 ? 'Choisis le partage dans le tableau, sous la consigne' : 'Ta bille fait les 7 pas';
    padPanel.replaceChildren(head,
      h('span', { class: 'pad-panel__hint' }, list.length ? what + (src.tableOn ? (all ? ' : mêmes lettres sur la tablette.' : ' : même numéro sur la tablette.') : '.') : padHint()),
      h('div', { class: 'pad-pawns' }, ...list.map((r, k) => {
        const sh = sv?.option?.shares.find((x) => sameRef(x.pawn, r));
        const chosen = (!!rb?.ref && sameRef(rb.ref, r)) || (!!pick && sameRef(pick, r)) || (!!sv && rowOf(sv, r) >= 0 && sv.pawns.length > 2) || !!sh || (!!target && sameRef(target, r));
        return h('button', { class: 'pad-pawn' + (chosen ? ' pad-pawn--on' : ''), type: 'button', onclick: () => onPawn(r) },
          h('b', null, all ? letterOf(all, r) : String(k + 1)), bille(SEAT_COLORS[N][r.s], { size: 30 }),
          h('span', null, sv && sh ? shareWords(sv, sh) : where(r)));
      })),
      foot);
  };
  // Changement dans la salle (tablette qui arrive ou part, visée d'un joueur) : on redessine.
  const offRoom = src.onRoom?.(() => { if (!disposed) render(); });

  const rematchBox = () => {
    const btn = button('Revanche !', 'yellow', () => askRematch(() => src.voteRematch?.()), { size: 'md', block: true }) as HTMLButtonElement;
    const who = h('div', { class: 'victory__votes', 'aria-live': 'polite' });
    rematchUi = { btn, who };
    return h('div', { class: 'victory__rematch' }, btn, who);
  };
  const render = () => {
    // La 2e carte de la sortie de secours ne tient que tant que la règle s'applique.
    if (sel2 !== null && !rescueOn()) sel2 = null;
    renderRematch();
    if (drawerOn) drawerStatus.textContent = view.phase === 'play' ? (view.turn === me ? '· À toi de jouer' : `· ${nameOf(view.turn)} réfléchit…`)
      : view.phase === 'exchange' ? '· Échange des cartes' : '';
    renderTop();
    renderAvatars();
    renderHand();
    // La carte de ton partenaire est arrivée : elle attend, face cachée, que tout le monde ait donné.
    const aRecu = !watching && view.phase === 'exchange' && !!view.exchange[partner(N, me)];
    recue.hidden = !aRecu || layout === 'manette';
    if (aRecu) { recue.classList.remove('g-recue--partie'); recueMot.textContent = `De ${nameOf(partner(N, me))}`; }
    const pl = plan(), rp = rbPlan();
    renderRebond(aRecu);
    // Les persos dont une bille est visée par le coup préparé paniquent.
    const aim = watching ? aimedMove() : pl.chosen;
    threatened = new Set(aim && aim.kind !== 'discard' ? victimsOf(aim) : []);
    renderMoods();
    // Billes jouables, bille choisie, cibles du Valet
    // Le 7 : chaque bille jouable porte sa lettre ; celles du partage, la couleur de leur ligne dans le tableau.
    const sv = sevenShown(pl);
    pawnEls.forEach(({ outer, inner }, k) => {
      const [s, i] = k.split('.').map(Number), r = { s, i };
      const isPick = (!!pick && sameRef(pick, r) && pl.cands.length > 0) || (!!rp?.refs.length && !!rb?.ref && sameRef(rb.ref, r));
      const isTarget = !!target && sameRef(target, r);
      const cand = (pl.cands.some((c) => sameRef(c, r)) && (!pick || !!pl.seven)) || !!rp?.refs.some((c) => sameRef(c, r));
      const tgt = pl.targets.some((t) => sameRef(t, r));
      const n = sv ? rowOf(sv, r) : -1;
      // L'anneau ne pulse que quand il faut choisir une bille (au 7 : plus de deux billes jouables).
      const ring = cand && !isPick && n < 0 && (!pl.seven || (!!sv && sv.pawns.length > 2));
      inner.classList.toggle('bille--sel', isPick || n >= 0);
      inner.classList.toggle('bille--target', isTarget);
      outer.classList.toggle('pawn--pick', cand || tgt);
      outer.classList.toggle('pawn--cand', ring || (tgt && !isTarget));
      if (!watching) {
        outer.dataset.num = sv && cand && sv.pawns.length > 1 ? letterOf(sv, r) : '';
        outer.dataset.row = n >= 0 && sv!.pawns.length > 1 ? String(n) : '';
      }
      // Une bille qui porte sa lettre passe devant les persos : sa pastille reste lisible au bord du plateau.
      outer.style.zIndex = String(Math.round(pawnEls.get(k)!.y) + (outer.dataset.num && !watching ? 1000 : isPick || n >= 0 ? 300 : 0));
    });
    const cap = preview(pl);
    // Le plateau reste entier sous les yeux : la caméra ne se rapproche que pour un BOUM.
    if (!staged) zoomTo(null);
    renderChoice(pl);
    renderSeven(pl);
    renderPad(pl);
    // Carte d'indice et bouton
    let t: string, sub: string, label = '';
    /** La consigne en plusieurs lignes (le partage du 7 : une ligne par bille) ; sinon `sub`. */
    let lines: HTMLElement[] | null = null;
    /** Un grand chambard en cours colore la consigne ; la pastille dit quelles billes on joue. */
    let ton = '', pastille = '';
    const chambard = chambardPour(me);
    if (view.phase === 'over') { t = 'Partie terminée'; sub = 'Bien joué, tout le monde !'; }
    else if (view.phase === 'exchange') {
      if (!view.exchange[me] && sel === null && currentLesson()) {
        const ls = currentLesson()!;
        setCoach(ls.mood);
        t = `Leçon ${lessonNo} sur ${LESSONS.length} · ${ls.title}`;
        sub = ls.text();
      } else if (view.exchange[me]) {
        t = 'Carte donnée';
        // Ton perso n'est pas à l'écran : la consigne nomme ceux qui n'ont pas encore donné.
        const lents = view.exchange.flatMap((c, s) => (c || s === me ? [] : [nameOf(s)]));
        const qui = lents.length > 2 ? `${lents.slice(0, -1).join(', ')} et ${lents[lents.length - 1]}` : lents.join(' et ');
        sub = src.slow ? `On attend ${qui} : la donne reprendra à leur retour.`
          : `On attend ${qui || 'les autres'}. Ensuite, ${view.turn === me ? 'c’est toi qui commences' : nameOf(view.turn) + ' commence'}.`;
      }
      // Pendant le choix de la carte, on sait déjà qui ouvrira la donne.
      else if (sel === null) { t = 'Échange'; sub = `Choisis une carte pour ${nameOf(partner(N, me))}. Ensuite, ${view.turn === me ? 'c’est toi qui commences' : nameOf(view.turn) + ' commence'}.`; }
      else { t = cardLook(myHand()[sel]).t; sub = `Elle part chez ${nameOf(partner(N, me))}, face cachée.`; label = 'Donner'; }
    } else if (!myTurn()) {
      const p = src.players[view.turn];
      if (src.slow && view.phase === 'play' && view.turn !== me && p && !p.bot && !p.online) {
        t = `On attend ${nameOf(view.turn)}`;
        sub = 'Tu seras prévenu·e quand ce sera ton tour.';
      } else {
        t = view.phase === 'play' && view.turn !== me ? `${nameOf(view.turn)} réfléchit…` : 'Beau coup…';
        if (view.rebond && view.rebond.demande) t = `${NOM_REBOND[view.rebond.demande.c]}…`;
        else if (sceneDe) t = `${NOM_REBOND[sceneDe.c]} !`;
        // Ton perso n'est pas à l'écran : c'est la consigne qui te dit quand tu es le suivant.
        sub = view.rebond && view.rebond.demande ? (fouille && view.rebond.demande.a === me ? `${nameOf(view.rebond.demande.par)} fouille dans ta main.` : 'Les cartes changent de main.') : view.phase === 'play' && nextSeat() === me ? 'Tu joues juste après : prépare ton coup.' : 'Prépare ton prochain coup.';
        if (sceneDe) { sub = sceneDe.c === 'pickpocket' && sceneDe.a === me && !watching ? `${nameOf(sceneDe.par)} fouille dans ta main.` : `${joueMot(sceneDe.par)} un Rebondissement.`; ton = familleDe(sceneDe.c).fond === '#3b5bff' ? 'bleu' : familleDe(sceneDe.c).fond === '#ff5433' ? 'rouge' : ''; }
        else if (view.phase === 'play' && chambard && !(view.rebond && view.rebond.demande)) { sub = chambard.avant; ton = 'bleu'; pastille = chambard.pastille; }
      }
    } else if (rp) {
      t = NOM_REBOND[rp.c];
      sub = consigneRebond(rp);
      ton = familleDe(rp.c).fond === '#3b5bff' ? 'bleu' : familleDe(rp.c).fond === '#ff5433' ? 'rouge' : '';
      if (rp.action) label = 'Jouer !';
    } else if (sel === null && currentLesson()) {
      const ls = currentLesson()!;
      setCoach(ls.mood);
      t = `Leçon ${lessonNo} sur ${LESSONS.length} · ${ls.title}`;
      sub = ls.text();
    } else if (sel === null && rescueOn()) {
      t = 'Sortie de secours';
      sub = 'Deux donnes sans bille sortie : touche deux cartes à défausser pour en sortir une.';
    } else if (sel === null) {
      t = `À toi, ${nick} !`;
      sub = 'Choisis une carte dans ta main.';
      const e = view.rebond ? view.rebond.evts[view.rebond.evts.length - 1] : undefined;
      if (chambard) { sub = chambard.maintenant; ton = 'bleu'; pastille = chambard.pastille; }
      else if (view.rebond && view.rebond.double === me) { t = 'Double page'; sub = 'Choisis ta première carte : tu en joues deux d’affilée.'; }
      else if (e?.c === 'double' && e.par === me && view.lastMove && view.lastMove.seat === me) { t = 'Et de deux !'; sub = 'Choisis ta deuxième carte.'; }
      else if (e?.par === me && e.c !== 'boomerang' && rejoue) sub = 'Maintenant, joue ta carte.';
    }
    else if (tip) { t = 'Astuce'; sub = tip; label = pl.chosen ? (pl.chosen.kind === 'discard' ? 'Défausser' : isRescue(pl.chosen) ? 'Sortir !' : 'Jouer !') : ''; }
    else {
      const c = cardLook(myHand()[sel], view.variants);
      if (pl.chosen && isRescue(pl.chosen)) {
        t = 'Sortie de secours' + (cap ? ' · capture !' : '');
        sub = 'Tu défausses ces deux cartes et tu sors une bille.';
        label = 'Sortir !';
      } else if (pl.chosen?.kind === 'discard') {
        // Défausse choisie plutôt qu'un coup facultatif (refaire un tour, ressortir de sa maison), ou faute de coup.
        t = pl.ways ? 'Tu défausses' : 'Aucun coup possible';
        sub = pl.chosen.card ? (gene(view) ? 'Un Rebondissement te bloque : tu ne jettes que cette carte.' : 'Défausse cette carte.') : 'Tu passes la donne.';
        if (rescueOn()) {
          t = 'Sortie de secours';
          sub = `Touche une 2e carte : tu défausses les deux et tu sors une bille. Sinon, ${pl.chosen.card ? 'défausse celle-ci' : 'passe la donne'}.`;
        }
        label = 'Défausser';
      } else if (!pl.chosen && (pl.ways?.length ?? 0) > 1 && !pl.seven) {
        t = pl.ways!.includes('out') ? 'Dans ta maison' : 'Devant ta maison';
        sub = pl.ways!.includes('out') ? 'Fais-la ressortir avec le 4, ou défausse : choisis à droite.'
          : pl.ways!.includes('home') ? 'Rentre ta bille ou refais un tour : choisis à droite.' : 'Elle ne peut pas rentrer : refais un tour, ou défausse.';
      } else if (pl.seven) {
        // Le 7 : la consigne dit en toutes lettres ce que fera chaque bille ; le tableau de partage est juste dessous.
        const all = pl.seven;
        t = 'Le 7' + (cap ? ' · capture !' : '');
        if (!sv) sub = all.pawns.length > 1 ? 'Avec ce 7, une bille devrait refaire un tour : fais-le, ou défausse.' : 'Avec ce 7, ta bille dépasse sa maison : refais un tour, ou défausse.';
        else if (sv.option) {
          lines = shareLines(sv, sv.option);
          // Plus de deux billes jouables et une seule choisie : on rappelle comment partager.
          if (sv.sel.length === 1 && sv.pawns.length > 1) lines.push(h('span', { class: 'sv-ligne sv-ligne--note' }, sevenMax() > 2 ? 'Pour partager, touche d’autres billes.' : 'Pour partager, touche une 2e bille.'));
          sub = '';
          label = 'Jouer !';
        } else if (!sv.sel.length) sub = sevenMax() > 2 ? 'Touche les billes qui avancent : une seule, ou plusieurs pour partager.' : 'Touche la bille qui avance. Pour partager le 7, touches-en deux.';
        else if (sv.sel.length === 1) sub = `${letterOf(sv, sv.sel[0])} ne peut pas faire les 7 pas seule : touche une autre bille pour partager.`;
        else if (sv.cols) sub = `Touche un partage : en haut les pas de ${letterOf(sv, sv.sel[0])}, en bas ceux de ${letterOf(sv, sv.sel[1])}.`;
        else sub = sv.left > 0 ? `Encore ${sv.left} pas à donner : touche + à côté d’une bille.` : 'Ce partage ne se joue pas : change les pas.';
      } else {
        t = c.t + (cap ? ' · capture !' : '');
        sub = pl.jokerValues.length > 1 && !jokerAs ? 'Choisis la carte que ton Joker remplace.'
          : !pl.chosen && pl.cands.length > 1 && !pick ? 'Touche la bille à jouer.'
            : !pl.chosen && pl.targets.length > 1 ? 'Touche la bille à échanger.'
              : c.rule;
        if (pl.chosen && leavesHome(view, pl.chosen)) sub = 'Ta bille ressort de sa maison à reculons.';
        if (pl.chosen) label = 'Jouer !';
        // Carte injouable : on dit pourquoi pour le 7 (règle la plus souvent mal comprise).
        if (!pl.moves.length)
          sub = rankOf(myHand()[sel]) !== '7' ? 'Cette carte ne peut pas être jouée pour l’instant.'
            : view.variants.sevenAnyPawns ? 'Le 7 se joue en entier : pas assez de pas possibles ici.'
              : 'Le 7 se joue en entier, sur deux billes au plus : pas possible ici.';
        if (!pl.moves.length && view.rebond && view.rebond.effets.length && legalMovesFor({ ...view, rebond: { ...view.rebond, effets: [] } }, me, myHand()[sel]).some((m) => m.kind !== 'discard'))
          sub = 'Un Rebondissement en cours t’empêche de la jouer.';
        // Sortie de secours : la carte choisie peut aussi partir à la défausse avec une autre.
        if (rescueOn()) sub = `Sortie de secours : touche une 2e carte pour défausser les deux et sortir une bille.${pl.chosen ? ' Ou joue celle-ci.' : ''}`;
      }
    }
    hintT.replaceChildren(...(pastille ? [h('i', { style: { '--c': pastille } })] : []), t);
    hintEl.dataset.ton = ton;
    if (lines) hintS.replaceChildren(...lines);
    else hintS.textContent = sub;
    tipBtn.hidden = !(myTurn() && sel === null && !rb);
    // Prête à jouer, la consigne partage sa ligne avec le bouton : le lien laisse la place (toucher la carte la repose).
    voirCarte.hidden = !rb || (!!label && !fold);
    // Pliant : le tableau du 7 a pris la place des cartes ; « Changer de carte » les ramène.
    changeCard.hidden = !(fold && !svPanel.hidden);
    playBtn.hidden = !label;
    if (label && playBtn.textContent !== label) {
      playBtn.textContent = label;
      // Le texte remplacé a emporté l'interrupteur invisible du bouton (iPhone) : on le remet.
      tickUnder(playBtn);
      playBtn.style.animation = 'none';
      void playBtn.offsetWidth;
      playBtn.style.animation = '';
    }
    // Téléphone : la main descend juste sous le tableau du 7 (les cartes restent visibles, pour en changer).
    const low = !fold && !svPanel.hidden ? Math.max(0, actions.offsetTop + actions.offsetHeight + 12 - HAND_Y) : 0;
    hand.style.translate = low ? `0 ${low}px` : '';
    // Elle se glisse sous la consigne quand celle-ci prend plus de lignes.
    const bas = actions.offsetTop + actions.offsetHeight;
    rebondBtn.style.translate = fold ? '' : `${rebondX}px ${low || Math.min(16, Math.max(0, bas + 5 - 508))}px`;
    if (!fold && bas > 520) rebondBtn.classList.add('g-rebond--seule');
    renderJournal();
    equip();
  };

  // ---------- Animations des coups ----------
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Rancunes de la partie : qui a renvoyé une bille de qui en dernier (pour « VENGEANCE ! »). */
  const grudge = new Map<number, number>();
  /** Le film de la partie : les coups marquants (prises, moments annoncés, coup de la victoire), rejouables à la fin. */
  const highlights: { n: number; prev: GameState; next: GameState; tag: string; home: string; score: number }[] = [];
  /** Le perso d'une place, tel qu'on le dessine (le sien suit son profil). */
  const actor = (s: number, humeur: Humeur): PlancheActor => ({ char: avEls[s].char, color: avEls[s].color, humeur });
  const isMe = (s: number) => s === me && !watching;
  /** Le récitatif d'un moment fort. by : celui qui joue le coup ; hit : ceux dont une bille est renvoyée. */
  const momentText = (tag: string, by: number, hit: number[]) => {
    const others = hit.filter((s) => s !== by);
    const list = others.map((s) => (isMe(s) ? 'toi' : nameOf(s))).join(' et ');
    if (tag.startsWith('VENGEANCE') && others.length)
      return isMe(by) ? `${nameOf(others[0])} t’avait renvoyé juste avant.`
        : isMe(others[0]) ? `Tu avais renvoyé ${nameOf(by)} juste avant.` : `${nameOf(others[0])} avait renvoyé ${nameOf(by)} juste avant.`;
    if (tag.startsWith('DOUBLÉ') || tag.startsWith('TRIPLÉ')) return isMe(by) ? `Tu renvoies ${list} d’un seul coup.` : `${nameOf(by)} renvoie ${list} d’un seul coup.`;
    if (tag.startsWith('OUPS')) return isMe(by) ? 'Tu renvoies une bille de ton propre camp.' : `${nameOf(by)} renvoie une bille de son propre camp.`;
    return '';
  };
  /**
   * Un moment fort : une case de BD claque sous le plateau, jamais dessus, avec ses acteurs et son mot.
   * by : celui qui joue le coup ; hit : ceux qui le subissent ; text : le récitatif.
   */
  const moment = async (t: string, by = -1, hit: number[] = [], text = '') => {
    sfx('moment');
    // Le chat a pris la place de la case : le mot suffit, juste au-dessus.
    if (chatOccupe()) return toast(t, 2400);
    const oops = t.startsWith('OUPS');
    const el = h('div', { class: 'g-moment', 'aria-hidden': 'true' },
      h('div', { class: 'g-moment__case', style: { '--mc': by >= 0 && avEls[by].color === 'blue' ? 'var(--rouge)' : 'var(--bleu)' } },
        h('i'),
        h('div', { class: 'g-moment__burst' }, ...burstEl(by >= 0 && avEls[by].color === 'yellow' ? '#fff' : '#ffcf1f', 13, 36)),
        by >= 0 ? h('span', { class: 'g-moment__who g-moment__who--by' }, avatar(avEls[by].char, avEls[by].color, 104, oops ? 'panique' : hit.length ? 'malin' : 'joie')) : null,
        hit.length ? h('span', { class: 'g-moment__who g-moment__who--hit' }, avatar(avEls[hit[0]].char, avEls[hit[0]].color, 84, 'ko', { flip: true })) : null,
        h('span', { class: 'g-moment__word' + (t.length > 10 ? ' g-moment__word--long' : '') }, t)),
      text ? h('div', { class: 'g-moment__text' }, text) : null);
    (fold ? stageTop : stage).append(el);
    // La case claque (elle dépasse un peu, puis se pose), tient le temps d'être lue, puis retombe.
    if (!calm()) el.animate?.([
      { transform: 'translateY(60px) scale(.6) rotate(4deg)', opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1)' },
      { transform: 'translateY(-6px) scale(1.05) rotate(-1deg)', opacity: 1, offset: 0.12, easing: 'ease-out' },
      { transform: 'none', opacity: 1, offset: 0.2 },
      { transform: 'none', opacity: 1, offset: 0.88, easing: 'ease-in' },
      { transform: 'translateY(40px) scale(.9)', opacity: 0 },
    ], { duration: 1750, easing: 'linear' });
    await sleep(1700);
    el.remove();
  };
  // ---------- La page BOUM (maquette « Boum ») ----------
  /** Réglage « Planche BOUM » (dans la pause) : une page de BD plein écran à chaque bille renvoyée. */
  const boumPref = () => { try { return localStorage.getItem(BOUM_KEY) !== 'non'; } catch { return true; } };
  /** La page est composée pour la scène du téléphone ; ailleurs (pliant, tablette, manette, écran de table), la case sous le plateau suffit. */
  const boumPageOn = () => boumPref() && !watching && (layout === 'phone' || layout === 'open') && !manette();
  /** Étoile d'explosion aux pointes irrégulières (toujours les mêmes : pas de hasard). */
  const wobBurst = (n: number, inner: number, rot: number, wob: number) => {
    const pts: string[] = [];
    for (let i = 0; i < n * 2; i++) {
      const a = ((rot + (i * 180) / n) * Math.PI) / 180, r = (i % 2 ? inner : 50) * (1 - (wob * ((i * 7) % 5)) / 5);
      pts.push(`${(50 + r * Math.cos(a)).toFixed(1)}% ${(50 + r * Math.sin(a)).toFixed(1)}%`);
    }
    return `polygon(${pts.join(',')})`;
  };
  /** « son 7 », « sa Dame », « ton As » : la carte abattue, dans le récitatif. */
  const cardOf = (card: Card, mine: boolean) => {
    const r = rankOf(card), fem = r === 'Q';
    return `${mine ? (fem ? 'ta' : 'ton') : fem ? 'sa' : 'son'} ${r === 'A' ? 'As' : r === 'K' ? 'Roi' : r === 'Q' ? 'Dame' : r === 'J' ? 'Valet' : r === 'X' ? 'Joker' : r}`;
  };
  /**
   * La page BOUM : la grande case (celui qui frappe, l'explosion, celui qui s'envole), le bandeau du moment
   * (« VENGEANCE ! », « DOUBLÉ ! »… ou « À LA RÉSERVE ! »), deux petites cases (les copains qui jubilent, la bille de retour
   * dans sa réserve) et trois réactions à envoyer d'un toucher. Elle passe toute seule ; un toucher la passe tout de suite.
   * by : celui qui joue le coup ; hit : ceux dont une bille repart (jamais lui-même) ; replaying : le coup est rejoué à la fin.
   */
  const boumPage = async (by: number, hit: number[], card: Card, tag: string, replaying: boolean, after: GameState) => {
    boumOuverte = true;
    try { await boumPlanche(by, hit, card, tag, replaying, after); } finally { boumOuverte = false; }
  };
  const boumPlanche = async (by: number, hit: number[], card: Card, tag: string, replaying: boolean, after: GameState) => {
    toastBox.replaceChildren();
    sfx('moment');
    // Pliant grand ouvert : le BOUM prend toute la double page.
    if (fold === 'open') return boumSpread(by, hit, card, tag, replaying, after);
    const v = hit[0], oops = tag.startsWith('OUPS');
    const face = (s: number, size: number, humeur: Humeur) => avatar(avEls[s].char, avEls[s].color, size, humeur);
    const gone = hit.length > 1 ? `${hit.length} billes s’envolent vers leur réserve`
      : isMe(v) ? 'ta bille s’envole vers ta réserve' : `la bille ${deNom(nameOf(v))} s’envole vers sa réserve`;
    const caption = `${isMe(by) ? `Tu abats ${cardOf(card, true)}` : `${nameOf(by)} abat ${cardOf(card, false)}`} : ${gone} !`;
    // Sous le bandeau : pourquoi ce moment compte ; sinon, où en est votre rivalité (elle est tenue sur ce téléphone).
    const feud = isMe(by) ? rivalOf(nameOf(v)) : isMe(v) ? rivalOf(nameOf(by)) : null;
    const sub = tag ? momentText(tag, by, hit)
      : feud && isMe(by) && feud.by > 1 ? `Ça fait ${feud.by} fois que tu renvoies ${nameOf(v)}.`
        : feud && isMe(v) && feud.on > 1 ? `Ça fait ${feud.on} fois que ${nameOf(by)} te renvoie.`
          : hit.length > 1 ? 'Elles repartent toutes de leur réserve.' : isMe(v) ? 'Ta bille repart de ta réserve.' : `La bille ${deNom(nameOf(v))} repart de sa réserve.`;
    // La petite case de gauche : le partenaire de celui qui frappe jubile (s'il a renvoyé son propre camp, c'est un adversaire qui rit).
    const fan = oops ? (by + 1) % N : partner(N, by);
    const big = wobBurst(13, 34, 3, 0.16), small = wobBurst(10, 31, 11, 0.12);
    const layer = (inset: string, background: string, clipPath: string, extra: Record<string, string> = {}) => h('i', { style: { inset, background, clipPath, ...extra } });
    let done: () => void = () => {};
    const closed = new Promise<void>((r) => { done = r; });
    const react = !replaying && !src.initiation
      ? h('div', { class: 'g-boum__react' }, h('span', null, 'Réagis'),
        ...reagirJets(by, hit, () => done()))
      : null;
    // Elle voit venir le coup, puis le prend.
    const victime = face(v, 112, calm() ? 'ko' : 'panique');
    if (!calm()) setTimeout(() => setHumeur(victime, avEls[v].char, avEls[v].color, 'ko'), 430);
    const page = h('div', { class: 'g-boum' + (calm() ? ' g-boum--calm' : ''), onclick: () => done() },
      h('i', { class: 'g-boum__dots' }),
      h('div', { class: 'g-boum__case' }, h('i'), h('i')),
      h('i', { class: 'g-boum__choc' }),
      h('div', { class: 'g-boum__burst' },
        layer('auto', 'var(--ink)', big, { left: '8px', top: '10px', width: '100%', height: '100%' }),
        layer('-5px', 'var(--ink)', big), layer('0', 'var(--jaune)', big), layer('62px', 'var(--ink)', small), layer('66px', '#fff', small)),
      ...[[6, 226, 46], [0, 254, 58], [12, 284, 40]].map(([left, top, width]) => h('i', { class: 'g-boum__line', style: { left, top, width } })),
      calm() ? null : null,
      h('span', { class: 'g-boum__hit' }, h('span', null, h('span', null, victime))),
      h('span', { class: 'g-boum__by' }, h('span', null, face(by, 152, oops ? 'panique' : 'malin'))),
      // Le mot en volume, lettre par lettre (Blender) ; en lettrage ordinaire si ses images ne sont pas là.
      motPret('boum') ? mot3d('boum', 'BOUM !') : h('div', { class: 'g-boum__word', role: 'img', 'aria-label': 'BOUM !' }, 'BOUM !'),
      h('div', { class: 'g-boum__cap' }, caption),
      h('div', { class: 'g-boum__band' }, h('span', { class: (tag || 'À LA RÉSERVE !').length > 12 ? 'g-boum__band--long' : undefined }, tag || 'À la réserve !')),
      h('div', { class: 'g-boum__sub' }, sub),
      h('div', { class: 'g-boum__mini g-boum__mini--a' }, h('i'), face(fan, 94, 'joie'), h('span', { class: 'g-boum__say' }, oops ? 'Hahaha !' : 'Ouiii !')),
      h('div', { class: 'g-boum__mini g-boum__mini--b' },
        h('div', { class: 'g-boum__pad', style: { background: tint(v).c } }, ...[0, 1, 2, 3].map(() => h('i', { style: { background: tint(v).d } }))),
        face(v, 62, 'ko'), h('span', { class: 'g-boum__pof' }, 'Pof !')),
      react);
    stage.append(page);
    // Le choc d'abord, l'explosion juste après : on voit l'un écraser l'autre.
    if (!calm()) setTimeout(() => page.querySelector('.g-boum__hit')?.before(film('explosion', 350, { ms: 1050, style: { left: 63, top: 8 } })), 640);
    // La bille retombe dans sa réserve : un nuage de poussière à chaque rebond, et des étoiles tout autour.
    if (!calm())
      for (const [ms, t, x, y] of [[1640, 92, 78, 46], [1890, 58, 95, 64]]) setTimeout(() => {
        page.querySelector('.g-boum__mini--b')?.append(film('poussiere', t, { ms: 380, style: { left: x, top: y } }));
      }, ms);
    await Promise.race([closed, sleep(tag ? 3500 : 2950)]);
    if (disposed) return;
    page.classList.add('g-boum--out');
    await sleep(calm() ? 0 : 300);
    page.remove();
  };
  /** « Le 5 de pique », « La Dame de cœur », « Le Joker » : la carte abattue, en toutes lettres. */
  const cardFull = (card: Card) => {
    const r = rankOf(card), suit = ({ S: 'pique', H: 'cœur', D: 'carreau', C: 'trèfle' } as Record<string, string>)[card[card.length - 2]];
    const name = r === 'A' ? 'L’As' : r === 'K' ? 'Le Roi' : r === 'Q' ? 'La Dame' : r === 'J' ? 'Le Valet' : r === 'X' ? 'Le Joker' : `Le ${r}`;
    return suit && r !== 'X' ? `${name} de ${suit}` : name;
  };
  /**
   * La page BOUM en double page (maquette « TOC sur pliants ») : l'explosion et son mot à cheval sur la pliure, celui qui
   * s'envole en haut à droite, celui qui frappe et son partenaire en bas à gauche, et « pendant ce temps », la réserve
   * de celui qui vient d'y retourner. Elle passe toute seule ; un toucher (ou « La suite ») la passe tout de suite.
   */
  const boumSpread = async (by: number, hit: number[], card: Card, tag: string, replaying: boolean, after: GameState) => {
    const v = hit[0], oops = tag.startsWith('OUPS');
    const face = (s: number, size: number, humeur: Humeur, ombre = false) => avatar(avEls[s].char, avEls[s].color, size, humeur, { ombre });
    const gone = hit.length > 1 ? `renvoie ${hit.length} billes d’un coup` : isMe(v) ? 'renvoie ta bille' : `renvoie la bille ${deNom(nameOf(v))}`;
    const caption = `${isMe(by) ? 'Tu fonces… et tu ' + gone.replace(/^renvoie /, 'renvoies ') : `${nameOf(by)} fonce… et ${gone}`} !`;
    const why = tag ? momentText(tag, by, hit) : '';
    const fan = oops ? (by + 1) % N : partner(N, by);
    // Pendant ce temps : sa réserve, la bille qui vient d'y retomber cerclée de jaune.
    const back = after.pawns[v].filter((pw) => pw.p < 0).length;
    const count = ['Aucune bille', 'Une bille', 'Deux billes', 'Trois billes', 'Quatre billes'][back] ?? `${back} billes`;
    const exits = isMe(v) ? ' dans ta réserve. Il te faut un Roi ou un As pour ressortir.' : ' dans sa réserve. Il lui faut un Roi ou un As pour ressortir.';
    let done: () => void = () => {};
    const closed = new Promise<void>((r) => { done = r; });
    const react = !replaying && !src.initiation
      ? h('div', { class: 'pb__react' }, h('span', null, 'Réagis'),
        ...reagirJets(by, hit, () => done()))
      : null;
    const inner = h('div', { class: 'pb__in' },
      h('i', { class: 'pb__burst pb__burst--encre' }), h('i', { class: 'pb__burst pb__burst--jaune' }), h('i', { class: 'pb__burst pb__burst--blanc' }),
      h('span', { class: 'pb__tag' }, `Manche ${Math.floor(view.dealNo / 3) + 1} · ${cardFull(card)}`),
      h('div', { class: 'pb__cap' }, caption, why ? h('small', null, why) : null),
      calm() ? null : film('explosion', 620, { ms: 1200, style: { left: 66, top: 60 } }),
      motPret('boum') ? mot3d('boum', 'BOUM !') : h('div', { class: 'pb__word', role: 'img', 'aria-label': 'BOUM !' }, 'BOUM !'),
      h('span', { class: 'pb__hit' }, face(v, 150, 'ko')),
      ...[[470, 190, 86], [500, 222, 64], [446, 170, 52]].map(([left, top, width]) => h('i', { class: 'pb__line', style: { left, top, width } })),
      h('span', { class: 'pb__band' }, tag || 'À la réserve !'),
      h('span', { class: 'pb__by' }, face(by, 216, oops ? 'panique' : 'joie', true)),
      h('span', { class: 'pb__fan' }, face(fan, 118, 'joie', true)),
      h('span', { class: 'pb__say' }, oops ? 'Hahaha !' : 'Ouiii !'),
      h('div', { class: 'pb__temps' },
        h('span', { class: 'pb__temps-k' }, isMe(v) ? 'Pendant ce temps, chez toi' : `Pendant ce temps, chez ${nameOf(v)}`),
        h('div', { class: 'pb__temps-billes', style: { '--c': tint(v).c } }, ...[0, 1, 2, 3].map((k) => h('i', { class: k < back ? (k === back - 1 ? 'on neuf' : 'on') : undefined }))),
        h('span', { class: 'pb__temps-t' }, count + exits)),
      react,
      h('button', { class: 'pb__suite', type: 'button', onclick: (e: Event) => { e.stopPropagation(); done(); } }, 'La suite'),
      h('i', { class: 'pb__pli pb__pli--haut' }), h('i', { class: 'pb__pli pb__pli--bas' }));
    const page = h('div', { class: 'pb' + (calm() ? ' pb--calm' : ''), onclick: () => done() },
      h('i', { class: 'pb__rays' }), h('i', { class: 'pb__dots pb__dots--a' }), h('i', { class: 'pb__dots pb__dots--b' }), inner);
    // La page est composée pour 752 × 832 : elle se met à l'échelle de l'écran, son fond couvre tout.
    const W = root.clientWidth, H = root.clientHeight, s = Math.min(W / 752, H / 832);
    inner.style.transform = `translate(${r1((W - 752 * s) / 2)}px,${r1((H - 832 * s) / 2)}px) scale(${s.toFixed(4)})`;
    root.append(page);
    await Promise.race([closed, sleep(tag ? 3700 : 3100)]);
    if (disposed) return;
    page.classList.add('pb--out');
    await sleep(calm() ? 0 : 170);
    page.remove();
  };
  /** La musique et l'ambiance suivent la partie : de 0 (début) à 3 (une équipe n'a plus qu'une bille à rentrer). */
  const syncTension = (st: GameState) => {
    let best = 0;
    for (let t = 0; t < N / 2; t++) best = Math.max(best, [t, t + N / 2].reduce((a, s) => a + st.pawns[s].filter((pw) => inHome(N, pw.p)).length, 0));
    const out = st.pawns.some((row) => row.some((pw) => pw.p >= 0));
    const lvl = st.phase === 'over' ? 0 : best >= 2 * HOME_SIZE - 1 ? 3 : best >= 3 ? 2 : out ? 1 : 0;
    musicTension(lvl);
    root.classList.toggle('game--tense', lvl === 3);
  };
  const center2 = (s: number, i: number, p: number) => xy(s, i, p);
  /** Une bille rentre chez elle : sa maison s'illumine, une étoile file vers le score de son équipe. */
  const fete = (s: number, x: number, y: number) => {
    lpads[s].classList.remove('pad--fete');
    void lpads[s].offsetWidth;
    lpads[s].classList.add('pad--fete');
    setTimeout(() => lpads[s].classList.remove('pad--fete'), 900);
    eclats.etoiles(x, y, 10, { force: 120, haut: 120, ms: 950 });
    setTimeout(() => sol.onde(x, y, '#ffcf1f', 46, 620), 120);
    const myTeam = teamOf(N, me), t = teamOf(N, s), order = [myTeam, ...Array.from({ length: N / 2 }, (_, k) => k).filter((k) => k !== myTeam)];
    const cell = scoreEl.children[order.indexOf(t)]?.querySelector('b');
    if (calm() || watching || !cell?.getClientRects().length) return;
    const r = cell.getBoundingClientRect(), [x1, y1] = toStage(r.left + r.width / 2, r.top + r.height / 2), x0 = BOARD_X + x, y0 = BOARD_Y + y;
    const star = film('etoile', 38, { ms: 420, boucle: true, style: { left: -19, top: -19 } });
    fxScreen.append(star);
    const a = star.animate([
      { transform: `translate(${x0}px,${y0}px) scale(.4)`, easing: 'cubic-bezier(.2,.8,.4,1)' },
      { transform: `translate(${x0 + (x1 - x0) * 0.2}px,${y0 - 46}px) scale(1.25)`, offset: 0.35, easing: 'cubic-bezier(.6,0,.8,.4)' },
      { transform: `translate(${x1}px,${y1}px) scale(.7)` },
    ], { duration: 720 });
    a.onfinish = () => star.remove();
    setTimeout(() => star.remove(), 900);
  };
  /** La bille se pose. how : ce qu'on sent dans la main quand elle n'arrive pas dans sa maison. */
  const land = (s: number, i: number, p: number, label: string, n: number, how: Haptic = 'pose') => {
    const [x, y] = center2(s, i, p), c = tint(s).c;
    if (inHome(N, p)) sfx('maison');
    // Se poser ne se sent que pour le coup qu'on joue ; une sortie ou une rentrée, aussi quand c'est sa propre bille.
    const what: Haptic = inHome(N, p) ? 'maison' : how;
    feel(what, what !== 'pose' && s === me);
    sol.onde(x, y, c, how === 'sortie' ? 62 : 34, how === 'sortie' ? 620 : 460);
    sol.poussiere(x, y, how === 'sortie' ? 86 : 54);
    eclats.traits(x, y - 2, 9, 11, 25);
    if (inHome(N, p)) fete(s, x, y);
    fx('board', { kind: 'float', x, y: y - 12, c, t: label, fs: Math.abs(n) >= 10 ? 26 : 20, ms: 950 });
    ecraser(s, i);
  };
  /** Le rebond d'une bille qui vient de se poser : écrasée, étirée, puis immobile. */
  const ecraser = (s: number, i: number) => {
    const { inner } = pawnEls.get(`${s}.${i}`)!;
    inner.classList.remove('bille--land');
    void inner.offsetWidth;
    inner.classList.add('bille--land');
    setTimeout(() => inner.classList.remove('bille--land'), 440);
  };
  /** Où est posée une bille en ce moment, dans le plan du plateau. */
  const posee = (s: number, i: number): [number, number] => { const e = pawnEls.get(`${s}.${i}`)!; return [e.fx, e.fy]; };
  /**
   * Un vol d'une place à une autre : un seul arc, la bille roule sur elle-même et laisse sa traînée.
   * allure : fait avancer le temps à sa guise (ralenti, accélération) ; haut : le sommet de l'arc ; gros : grossit au sommet.
   */
  const vol = async (s: number, i: number, A: [number, number], B: [number, number], ms: number, haut: number,
    o: { allure?: (u: number) => number; gros?: number; tours?: number; ruban?: boolean } = {}) => {
    let ou: [number, number, number] | null = null, av: [number, number] | null = null, w0 = 0;
    const dist = Math.hypot(B[0] - A[0], B[1] - A[1]) + haut * 1.4;
    if (o.ruban !== false) sol.trainee(tint(s).c, () => ou);
    await anime(ms, (u) => {
      const w = o.allure ? o.allure(u) : u;
      const x = A[0] + (B[0] - A[0]) * w, y = A[1] + (B[1] - A[1]) * w, z = 4 * haut * w * (1 - w);
      const [px, py] = projector(leanTilt()).at(x, y, z), a = av && Math.hypot(px - av[0], py - av[1]) > 0.3 ? Math.atan2(py - av[1], px - av[0]) : Math.PI / 2;
      ou = porter(s, i, x, y, z, { e: w > 0.02 && w < 0.97 ? 0.14 : 0, a, gros: 1 + (o.gros ?? 0) * Math.sin(Math.PI * w) });
      tourner(s, i, dist * (w - w0) * (o.tours ?? 1), a);
      av = [px, py];
      w0 = w;
    });
    ou = null;
  };
  /** Sortir de la réserve : la bille prend son élan dans son creux, jaillit et claque sur son trou de départ. */
  const sortir = async (s: number, i: number) => {
    const A = posee(s, i), B = pawnXY(flat, vu(), s, i, 0);
    if (calm()) { place(s, i, 0, 400); await sleep(420); return; }
    await anime(190, (u) => porter(s, i, A[0] + Math.sin(u * 30) * 1.3 * u, A[1], 0, { e: -0.3 * u }));
    const [ax, ay] = center2(s, i, -1);
    sol.poussiere(ax, ay, 60);
    eclats.traits(ax, ay, 7, 9, 22, tint(s).l);
    await vol(s, i, A, B, 520, 92, { gros: 0.22 });
    place(s, i, 0);
  };
  /** Le Valet : les deux billes s'envolent, tournoient l'une autour de l'autre et se posent chacune à la place de l'autre. */
  const echanger = async (a: PawnRef, pa: number, b: PawnRef, pb: number) => {
    const A = posee(a.s, a.i), B = posee(b.s, b.i);
    if (calm()) { place(a.s, a.i, pa, 500); place(b.s, b.i, pb, 500); await sleep(520); return; }
    const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], R = Math.hypot(A[0] - B[0], A[1] - B[1]) / 2, a0 = Math.atan2(A[1] - M[1], A[0] - M[0]);
    const ou: ([number, number, number] | null)[] = [null, null];
    sol.trainee(tint(a.s).c, () => ou[0]);
    sol.trainee(tint(b.s).c, () => ou[1]);
    let w0 = 0;
    await anime(880, (u) => {
      const w = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2, th = w * Math.PI * 3, sin = Math.sin(Math.PI * w);
      // Loin l'une de l'autre, elles se rapprochent au milieu ; voisines, elles s'écartent pour qu'on les voie tourner.
      const r = R + (Math.min(62, Math.max(30, R * 0.45)) - R) * sin;
      [a, b].forEach((q, k) => {
        const g = a0 + th + k * Math.PI;
        ou[k] = porter(q.s, q.i, M[0] + r * Math.cos(g), M[1] + r * Math.sin(g), 62 * sin, { gros: 1 + 0.25 * sin });
        tourner(q.s, q.i, (w - w0) * Math.PI * 3 * Math.max(r, 30), g + Math.PI / 2);
      });
      w0 = w;
    });
    ou[0] = ou[1] = null;
    place(a.s, a.i, pa);
    place(b.s, b.i, pb);
  };
  /** La caméra se rapproche du point (x, y) du plateau, le temps d'un choc. */
  const focus = (x: number, y: number) => {
    if (calm()) return;
    staged = true;
    zoomTo({ x: Math.min(120, Math.max(0, x - 120)), y: Math.min(120, Math.max(0, y - 120)), w: 240 });
  };
  /** La bille renvoyée : projetée très haut en tournoyant, elle retombe dans sa réserve et y rebondit deux fois. */
  const knock = async (s: number, i: number) => {
    const A = posee(s, i), B = pawnXY(flat, vu(), s, i, -1);
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, d = [(B[0] - A[0]) / l, (B[1] - A[1]) / l];
    const poc = (x: number, y: number, t: number) => { const [px, py] = proj.at(x, y); sol.poussiere(px, py, t); };
    if (calm()) { place(s, i, -1, 500); await sleep(520); return; }
    const C: [number, number] = [B[0] - d[0] * 9, B[1] - d[1] * 9], D: [number, number] = [B[0] + d[0] * 4, B[1] + d[1] * 4];
    const [ax, ay] = proj.at(A[0], A[1]);
    eclats.etoiles(ax, ay, 8, { force: 190, ms: 900 });
    await vol(s, i, A, C, 640, 150, { gros: 0.5, tours: 1.6, allure: (u) => (u < 0.55 ? 0.5 * (1 - (1 - u / 0.55) ** 2) : 0.5 + 0.5 * ((u - 0.55) / 0.45) ** 1.9) });
    sfx('roule');
    poc(C[0], C[1], 60);
    await vol(s, i, C, D, 200, 26, { ruban: false });
    poc(D[0], D[1], 34);
    await vol(s, i, D, B, 130, 8, { ruban: false });
    place(s, i, -1);
    ecraser(s, i);
  };
  /**
   * La bille avance de trou en trou : un seul trajet continu, un rebond par trou, qui s'allonge au dernier.
   * impact : le dernier saut part très haut et retombe au ralenti sur la bille qu'il va renvoyer ; suspendue : elle reste en
   * l'air au-dessus d'elle (c'est l'écrasement de Blender qui la fait retomber).
   */
  const cacher = (r: PawnRef, oui: boolean) => {
    const e = pawnEls.get(key(r))!;
    e.outer.classList.toggle('pawn--cachee', oui);
    e.shade.classList.toggle('pawn--cachee', oui);
  };
  /**
   * L'écrasement : la bille suspendue s'abat sur l'autre et l'aplatit comme une crêpe, le bois se fend. On rend la main quand
   * la victime est éjectée ; la vraie bille reprend alors sa place sous nos yeux.
   */
  const ecraserBille = async (a: PawnRef, p: number, v: PawnRef) => {
    const [x, y] = center2(a.s, a.i, p), k = proj.scaleAtY(y) * pawnBoost(), MS = 860;
    if (!eclats.ecraser(x, y - Z.ps * 0.12, (Z.ps / 2) * k * 1.5, tint(a.s).c, tint(v.s).c, MS)) { place(a.s, a.i, p); return; }
    cacher(a, true);
    cacher(v, true);
    place(a.s, a.i, p);
    setTimeout(() => cacher(a, false), MS - 60);
    // L'instant du contact (quatrième image sur seize).
    await sleep((MS * 3) / 16);
  };
  const hop = async (s: number, i: number, from: number, steps: number, sp: number, lap = false, impact = false, suspendue = false) => {
    const path = walk(from, steps, lap), fin = path[path.length - 1] ?? from;
    if (!path.length) return from;
    if (calm()) {
      for (const [k, p] of path.entries()) {
        sfx('toc', k);
        feel('pas');
        place(s, i, p, Math.round(sp * 0.87));
        await sleep(sp);
      }
      return fin;
    }
    const pts = [from, ...path].map((p) => pawnXY(flat, vu(), s, i, p)), nb = impact ? path.length - 1 : path.length;
    const r = Z.ps * pawnBoost();
    // L'élan : la bille s'écrase un instant dans son trou avant de partir.
    await anime(90, (u) => porter(s, i, ...pts[0], 0, { e: -0.24 * Math.sin((u * Math.PI) / 2) }));
    if (nb) {
      const durees = Array.from({ length: nb }, (_, k) => sp * (k === 0 ? 1.12 : k === nb - 1 && !impact ? 1.45 : 0.94));
      const fins = durees.reduce<number[]>((a, d) => [...a, (a[a.length - 1] ?? 0) + d], []), total = fins[nb - 1];
      let seg = 0, ou: [number, number, number] | null = null, av: [number, number] | null = null, v0 = 0;
      const touche = (k: number) => {
        sfx('toc', k);
        feel('pas');
        if (k < nb - 1 || impact) { const [x, y] = center2(s, i, path[k]); sol.poussiere(x, y, 22, 280); }
      };
      sol.trainee(tint(s).c, () => ou);
      await anime(total, (u) => {
        const t = u * total;
        while (seg < nb - 1 && t >= fins[seg]) { touche(seg++); v0 = 0; }
        const v = Math.min(1, (t - (fins[seg - 1] ?? 0)) / durees[seg]), A = pts[seg], B = pts[seg + 1];
        const z = 4 * Z.lift * (seg === nb - 1 && !impact ? 2.3 : 1.25) * v * (1 - v);
        const x = A[0] + (B[0] - A[0]) * v, y = A[1] + (B[1] - A[1]) * v;
        const [px, py] = projector(leanTilt()).at(x, y, 0), a = av && Math.hypot(px - av[0], py - av[1]) > 0.05 ? Math.atan2(py - av[1], px - av[0]) : 0;
        // Écrasée à l'appel et à la réception, un peu étirée en l'air.
        const e = v < 0.16 ? -(0.16 - v) * 1.5 : v > 0.86 ? -(v - 0.86) * 1.5 : 0.1 * Math.sin(Math.PI * v);
        ou = porter(s, i, x, y, z, { e, a: e < 0 ? Math.PI / 2 : a });
        tourner(s, i, Math.hypot(B[0] - A[0], B[1] - A[1]) * Math.max(0, v - v0), a);
        av = [px, py];
        v0 = v;
      });
      ou = null;
      touche(nb - 1);
    }
    // Dernier saut avant un choc : la caméra se rapproche, la bille monte, reste suspendue, puis s'abat.
    if (impact) {
      const A = pts[nb], B = pts[nb + 1];
      focus(...center2(s, i, fin));
      sfx('elan');
      await anime(80, (u) => porter(s, i, A[0], A[1], 0, { e: -0.3 * u }));
      if (suspendue) {
        // Elle monte au-dessus de sa victime et s'y arrête, le temps qu'on comprenne : la suite est dans `ecraserBille`.
        let ou: [number, number, number] | null = null, u0 = 0;
        sol.trainee(tint(s).c, () => ou);
        await anime(430, (u) => {
          const w = 1 - (1 - u) ** 2.4;
          ou = porter(s, i, A[0] + (B[0] - A[0]) * w, A[1] + (B[1] - A[1]) * w, r * 3.1 * Math.sin((Math.min(1, u * 1.15) * Math.PI) / 2), { gros: 1 + 0.45 * w });
          tourner(s, i, (u - u0) * 60, Math.atan2(B[1] - A[1], B[0] - A[0]));
          u0 = u;
        });
        ou = null;
        return fin;
      }
      await vol(s, i, A, B, 560, r * 3.4, { gros: 0.4, tours: 1.3, allure: (u) => (u < 0.66 ? 0.56 * (1 - (1 - u / 0.66) ** 2.2) : 0.56 + 0.44 * ((u - 0.66) / 0.34) ** 2.6) });
    }
    place(s, i, fin);
    return fin;
  };
  // ---------- Les cartes en vol (src/ui/board/cartes3d.ts) ----------
  // Elles vivent dans un calque posé sur tout l'écran : chaque place est donc donnée dans le repère de l'écran de jeu.
  const vol3d = cartes3d(root, '.chat-drawer__panel, .pop, .pli__boite, .pli__saisie');
  /** Peut-on montrer les cartes en volume ? (sinon, la carte plate d'avant ; en manette, la table est sur la tablette) */
  const volOk = () => vol3d.pret && layout !== 'manette' && !calm();
  /** Un point de la scène, dans le repère de l'écran de jeu, avec l'échelle de la scène. */
  const ecran = (x: number, y: number): [number, number, number] => {
    const r = stage.getBoundingClientRect(), o0 = root.getBoundingClientRect(), k = r.width / STAGE_W || 1;
    return [r.left - o0.left + x * k, r.top - o0.top + y * k, k];
  };
  /** La carte n° i d'une main de n cartes : à sa place dans l'éventail (ou dans la rangée, sur un pliant). */
  const poseMain = (i: number, n: number): PoseCarte => {
    if (fold) {
      const [hx, hy] = handSpot(i, n), r = hand.getBoundingClientRect(), o0 = root.getBoundingClientRect(), k = r.width / (hand.offsetWidth || 1);
      return { x: r.left - o0.left + (hx + CARD_W / 2) * k, y: r.top - o0.top + (hy + CARD_H / 2) * k, h: CARD_H * k };
    }
    const m = i - (n - 1) / 2, pas = n > 1 ? Math.min(64, (STAGE_W - 28 - CARD_W) / (n - 1)) : 0, [x, y, k] = ecran(STAGE_W / 2 + m * pas, 538 + 32 + Math.abs(m) * 10 + CARD_H / 2);
    return { x, y, h: CARD_H * k, rot: m * 6 };
  };
  /** Chez un joueur : sur son perso (ou sur sa fiche, à côté du plateau). */
  const poseChez = (s: number): PoseCarte => {
    const f = fold && avMode() === 'fiches' ? ficheEls.get(s)?.root.getBoundingClientRect() : null, o0 = root.getBoundingClientRect();
    if (f?.width) return { x: f.left - o0.left + f.width / 2, y: f.top - o0.top + f.height / 2, h: 46, rot: -8 };
    const [ax, ay] = g.avs[armOf(N, me, s)], [x, y, k] = ecran(BOARD_X + ax, BOARD_Y + ay);
    return { x, y, h: 44 * k, rot: ax < 150 ? -14 : ax > 210 ? 14 : 5 };
  };
  const posePile = (deck = false): PoseCarte => {
    const ds = N === 4 ? (pg ? 1 : 0.88) : 0.72, [dx, dy, sc] = proj.at(180 + (deck ? -34 : 34) * ds, 180, deck ? 8 : 0), [x, y, k] = ecran(BOARD_X + dx, BOARD_Y + dy);
    return { x, y, h: 76 * ds * sc * k, rot: deck ? -7 : 6, couche: tiltFor().deg };
  };
  /** La carte reçue de ton partenaire attend ici, face cachée, le temps que tout le monde ait donné. */
  const poseRecue = (): PoseCarte => {
    const cache = recue.hidden;
    recue.hidden = false;
    const r = recue.getBoundingClientRect(), o0 = root.getBoundingClientRect();
    recue.hidden = cache;
    return { x: r.left - o0.left + r.width / 2, y: r.top - o0.top + r.height / 2, h: r.height * 0.9, rot: 8 };
  };
  /** Cartes en route vers ta main : leur place reste vide jusqu'à ce qu'elles s'y posent. */
  const enRoute = new Set<Card>();
  const arrivee = (c: Card) => {
    enRoute.delete(c);
    hand.querySelector(`[data-carte="${c}"]`)?.classList.remove('pcard--route');
  };
  /** Le choc d'une carte qui claque sur la pile. */
  const clac = () => {
    const ds = N === 4 ? (pg ? 1 : 0.88) : 0.72, [dx, dy] = proj.at(180 + 34 * ds, 180);
    sol.onde(dx, dy, '#fff', 40, 380);
    eclats.traits(dx, dy, 8, 24, 44, '#fff', 260);
  };

  /** Une carte jouée : elle part de ta main, ou de chez celui qui joue (elle se retourne alors en vol). jetee : défaussée sans soin. */
  const flyCard = (seat: number, card: Card, prev: GameState, jetee = false) => {
    const aMoi = seat === me && !watching;
    if (volOk()) {
      const hd = prev.hands[me], de = aMoi ? poseMain(Math.max(0, hd.indexOf(card)), hd.length) : poseChez(seat);
      sfx('carte');
      void vol3d.voler({ geste: jetee ? 'jeter' : aMoi ? 'poser' : 'abattre', carte: card, de: aMoi ? { ...de, y: de.y - 24 } : de, a: posePile(), pose: () => {
        if (disposed) return;
        shown = card;
        renderDiscard(true);
        clac();
      } });
      return;
    }
    const c = cardLook(card), ds = N === 4 ? (pg ? 1 : 0.88) : 0.72;
    let x0: number, y0: number, r0: number, s0: number;
    if (aMoi) {
      const hd = prev.hands[me], idx = Math.max(0, hd.indexOf(card)), m = idx - (hd.length - 1) / 2;
      [x0, y0, r0, s0] = [STAGE_W / 2 + m * 56, 592, 0, 1];
      if (fold) {
        // Pliant : la main n'est plus dans la scène ; la carte part de sa place dans la rangée, à sa taille.
        const [hx, hy] = handSpot(idx, hd.length), r = hand.getBoundingClientRect(), k = r.width / (hand.offsetWidth || 1);
        [x0, y0] = toStage(r.left + (hx + CARD_W / 2) * k, r.top + (hy + CARD_H / 2) * k);
        s0 = (CARD_W * k) / (92 * foldScale);
      }
    } else {
      const [ax, ay] = g.avs[armOf(N, me, seat)];
      [x0, y0, r0, s0] = [BOARD_X + ax, BOARD_Y + ay, -20, 0.3];
      // Les joueurs ont leur fiche à côté du plateau : la carte part de la fiche.
      const f = fold && avMode() === 'fiches' ? ficheEls.get(seat)?.root.getBoundingClientRect() : null;
      if (f?.width) [x0, y0] = toStage(f.left + f.width / 2, f.top + f.height / 2);
    }
    // La carte atterrit sur la défausse, au centre du plateau (vue à l'écran).
    const [dx, dy, dsc] = proj.at(180 + 34 * ds, 180);
    const col = c.k === 'X' ? '#7646e0' : c.red ? '#e0331b' : '#16131f';
    fx('screen', { kind: 'card', x0, y0, x1: BOARD_X + dx, y1: BOARD_Y + dy, r0, r1: 6, s0, s1: 0.59 * ds * dsc, r: c.k === 'X' ? '' : c.r, k: c.k, col, ms: 460 });
    sfx('carte');
    setTimeout(() => { shown = card; renderDiscard(true); }, 450);
  };
  /** Aucun coup possible : toute la main part au milieu de la table, jetée carte après carte, puis s'efface. */
  const jeterMain = async (seat: number, prev: GameState) => {
    const cartes = prev.hands[seat] ?? [], aMoi = seat === me && !watching;
    if (!volOk() || !cartes.length) return;
    const pile = posePile(), n = cartes.length;
    await Promise.all(cartes.map((c, i) => {
      const a = (i * 2.4 + seat) % 6.28, d = pile.h * 0.34;
      setTimeout(() => { if (!disposed) sfx('carte'); }, i * 90);
      return vol3d.voler({ geste: 'jeter', carte: aMoi ? c : '', de: aMoi ? poseMain(i, n) : poseChez(seat), delai: i * 90, fondu: 260,
        a: { ...pile, x: pile.x - pile.h * 0.2 + Math.cos(a) * d, y: pile.y + Math.sin(a) * d * 0.6, rot: (i * 47 + seat * 20) % 70 - 35 } });
    }));
  };
  // ---------- L'échange : qui a donné, et les cartes qui changent de main ----------
  const dons = new Set<string>();
  /** Une place vient de donner : sa carte vole, face cachée, jusqu'à son partenaire. */
  const volerDon = (s: number, prev: GameState, next: GameState) => {
    const cle = `${prev.dealNo}.${s}`, vers = partner(N, s);
    if (dons.has(cle)) return;
    dons.add(cle);
    if (!volOk()) return;
    const aMoi = s === me && !watching, pourMoi = vers === me && !watching;
    const reste = next.hands[me] ?? [], i = aMoi ? prev.hands[me].findIndex((c) => !reste.includes(c)) : -1;
    sfx('carte');
    if (pourMoi) recue.classList.add('g-recue--vol');
    void vol3d.voler({
      // La tienne se retourne en partant ; celles des autres se voient toujours de dos.
      geste: aMoi ? 'donner' : 'distribuer', ms: aMoi ? undefined : 620, carte: aMoi && i >= 0 ? prev.hands[me][i] : '', main: true,
      de: aMoi ? { ...poseMain(Math.max(0, i), prev.hands[me].length) } : poseChez(s), a: pourMoi ? poseRecue() : poseChez(vers), fondu: pourMoi ? 0 : 140,
      pose: () => {
        if (disposed) return;
        // Celui qui la reçoit l'attrape.
        if (!pourMoi) avEls[vers].face.animate?.([{ transform: 'none' }, { transform: 'translateY(4px) scale(1.16,.84)', offset: 0.3 }, { transform: 'translateY(-5px) scale(.93,1.1)', offset: 0.62 }, { transform: 'none' }], { duration: 420 });
      },
    }).then(() => { if (!disposed) recue.classList.remove('g-recue--vol'); });
  };
  /** Tout le monde a donné : la carte de ton partenaire se retourne et entre dans ta main. */
  const recevoir = async (prev: GameState, next: GameState) => {
    const avant = prev.hands[me] ?? [], carte = next.hands[me]?.find((c) => !avant.includes(c) && c !== '?');
    if (!carte || watching || !volOk()) return;
    enRoute.add(carte);
    render();
    recue.classList.add('g-recue--partie');
    const i = next.hands[me].indexOf(carte);
    await vol3d.voler({ geste: 'recevoir', carte, main: true, de: poseRecue(), a: poseMain(i, next.hands[me].length) });
    sfx('carte');
    arrivee(carte);
  };

  // ---------- Les cartes Rebondissement (src/engine/rebond.ts ; mises en scène : src/ui/board/rebonds.ts) ----------
  const table: Rb.Table = { scene: () => (fold ? stageTop : stage), board, dessus: fxBoard, billes: pawnLayer, sol, eclats, fx: (it) => fx('board', it), calm,
    cadre: () => (fold ? [BOARD_X + vis.x0, BOARD_Y + vis.y0, BOARD_X + vis.x1, BOARD_Y + vis.y1] : null) };
  /** Les cartes jouées entre deux états. */
  const rebondsDe = (prev: GameState, next: GameState): EvtRebond[] => {
    const vus = prev.rebond ? dernierEvt(prev.rebond) : 0;
    return next.rebond ? next.rebond.evts.filter((e) => e.n > vus) : [];
  };
  /** La grande annonce se pose sur le plateau : pas pendant qu'on écrit dans le chat, ni quand le plateau est sur la tablette. */
  const annonceOk = () => layout !== 'manette' && !chatOccupe() && !document.hidden;

  // ---- Ce qui reste sur le plateau, redessiné d'après l'état de la partie ----
  const cleEffet = (e: Effet) => `${e.c}.${e.par}.${e.ref ? key(e.ref) : ''}.${e.sq ?? ''}`;
  const effetsVus = new Map<string, { e: Effet; els: HTMLElement[] }>();
  /** Un point du plan du plateau, vu à l'écran avec le regard en cours : sa place et son grossissement. */
  const aLEcran = (p: [number, number]) => projector(leanTilt()).at(p[0], p[1]);
  /** Une case du circuit (numéro du moteur), dans le plan du plateau. */
  const casePlan = (sq: number) => flat.track[trackIndex(flat, vu(), vu(), progressAt(N, vu(), sq))];
  const MAT: [number, number] = N === 4 ? [194, 127] : [188, 136];
  /** Replace le rocher et le drapeau (le regard a bougé, la vue a changé) ; tour : pendant que le plateau tourne. */
  const placerEffets = (tour?: (p: [number, number]) => [number, number]) => effetsVus.forEach(({ e, els }) => {
    if (e.c === 'barrage') Rb.placerRoc(els[0], ...aLEcran((tour ?? ((p) => p))(casePlan(e.sq!))));
    else if (e.c === 'treve') { const [x, y, k] = aLEcran(MAT); Rb.placerDrapeau(els[0], x, y, k * (N === 6 ? 0.76 : 1)); }
  });
  const syncEffets = () => {
    const es = view.rebond ? view.rebond.effets : [], cles = es.map(cleEffet);
    for (const [k, { els }] of effetsVus) if (!cles.includes(k)) { els.forEach((el) => el.remove()); effetsVus.delete(k); }
    for (const e of es) {
      const k = cleEffet(e);
      if (effetsVus.has(k) || e.c === 'quart' || e.c === 'arriere') continue;
      let els: HTMLElement[];
      if (e.c === 'cape') {
        const tissu = film('rebond-cape-film', 46, { ms: 620, boucle: true }), bulle = h('i', { class: 'rb-bulle' });
        tissu.classList.add('rb-tissu');
        pawnEls.get(key(e.ref!))!.outer.append(tissu, bulle);
        els = [tissu, bulle];
      } else {
        els = [e.c === 'barrage' ? Rb.rocher() : Rb.drapeau()];
        pawnLayer.append(els[0]);
      }
      effetsVus.set(k, { e, els });
    }
    pawnEls.forEach(({ outer }, k) => outer.classList.toggle('pawn--cape', es.some((e) => e.c === 'cape' && key(e.ref!) === k)));
    for (const c of ['treve', 'arriere', 'quart'] as const) root.classList.toggle('game--' + c, es.some((e) => e.c === c));
    placerEffets();
  };
  /** Ce que change un grand chambard pour cette place : à dire avant son tour, et quand il commence. */
  const chambardPour = (s: number): { avant: string; maintenant: string; pastille: string } | null => {
    if (watching || !view.rebond || !view.rebond.effets.length) return null;
    if (quartDe(view, s)) {
      const q = controlledSeat(N, view.pawns, (s + 1) % N), couleur = BILLES_DE[SEAT_COLORS[N][q]];
      return { avant: `Le plateau a tourné : à ton tour, tu joues les billes ${couleur} ${deNom(nameOf(q))}.`, maintenant: `Joue les billes ${couleur} ${deNom(nameOf(q))}.`, pastille: tint(q).c };
    }
    if (arriereDe(view, s)) return { avant: 'Marche arrière : à ton tour, tes cartes de 2 à 10 font reculer.', maintenant: 'Tes cartes de 2 à 10 font reculer.', pastille: '' };
    if (view.rebond.effets.some((e) => e.c === 'treve')) return { avant: 'Trêve : pendant ce tour, personne ne renvoie personne.', maintenant: 'Trêve : on ne s’arrête pas sur une bille.', pastille: '' };
    return null;
  };

  // ---- Ta carte, et les effets en cours dans la barre du haut ----
  /** Places dont la carte piochée est encore en l'air. */
  const enVol = new Set<number>();
  /** On vient de jouer un Rebondissement « en plus » : il reste à jouer sa carte. */
  let rejoue = false;
  /** La carte que le Sosie vient de transformer (elle luit un instant). */
  let miroir: Card = '';
  let rebondX = 0;
  let effetsCle = '';
  const renderRebond = (aRecu: boolean) => {
    syncEffets();
    const c = view.rebond && !watching ? view.rebond.tenus[me] : '';
    rebondBtn.hidden = !c;
    if (c) {
      if (rebondBtn.dataset.c !== c) {
        rebondBtn.dataset.c = c;
        rebondBtn.replaceChildren(miniRebond(c), h('span', null, 'Ta carte', h('br'), 'Rebondissement'));
        rebondBtn.setAttribute('aria-label', c === '?' ? 'Ta carte Rebondissement' : `Ta carte Rebondissement : ${NOM_REBOND[c]}`);
        tickUnder(rebondBtn);
      }
      const refus = refusRebond(view, me), prete = !rb && sel === null && rbActs().length > 0;
      rebondBtn.setAttribute('aria-pressed', String(!!rb));
      rebondBtn.classList.toggle('g-rebond--prete', prete);
      rebondBtn.classList.toggle('g-rebond--dort', !rb && (refus === 'equipe' || refus === 'page' || (myTurn() && !prete && refus !== 'seule' && sel === null)));
      rebondBtn.classList.toggle('g-rebond--vide', enVol.has(me));
      rebondBtn.classList.toggle('g-rebond--seule', aRecu || sel !== null || !svPanel.hidden);
      // La carte de la main qui sort du rang (ou celle du partenaire, à l'échange) a besoin de la place : elle se pousse.
      const n = myHand().length, i = sel ?? (rb?.card ? myHand().indexOf(rb.card) : -1), pas = n > 1 ? Math.min(64, (STAGE_W - 28 - CARD_W) / (n - 1)) : 0;
      const gauche = STAGE_W / 2 - CARD_W / 2 + (i - (n - 1) / 2) * pas;
      rebondX = aRecu ? -62 : i >= 0 && gauche + CARD_W > 312 ? Math.round(gauche - 22 - 380) : 0;
    } else delete rebondBtn.dataset.c;
    const es = view.rebond ? view.rebond.effets : [], cle = es.map((e) => cleEffet(e)).join();
    if (cle !== effetsCle) {
      effetsCle = cle;
      effetsEl.classList.toggle('g-effets--serre', es.length > 2);
      effetsEl.replaceChildren(...es.slice(0, N === 6 ? 2 : 3).map((e) => h('button', { type: 'button', 'aria-label': `En cours : ${NOM_REBOND[e.c]}, joué par ${nameOf(e.par)}`, style: { '--c': tint(e.par).c, '--f': familleDe(e.c).fond }, onclick: () => montrerEffet(e) }, miniRebond(e.c), h('i'))));
    }
  };
  /** Sa carte en grand, et ce qu'on peut en faire maintenant. */
  const montrerCarte = () => {
    const c = view.rebond ? view.rebond.tenus[me] : '';
    if (!c || c === '?') return;
    const jouable = rbActs().length > 0, refus = refusRebond(view, me);
    const mot = jouable ? '' : raison(refus || 'cible', c) || (refus === 'tour' ? '' : 'Personne à qui la jouer pour l’instant.');
    openSheet(carteRebond(c, 236), mot ? h('span', { class: 'sheet__text', style: { textAlign: 'center' } }, mot) : h('span'),
      jouable ? button('La jouer', 'primary', () => { closeSheet(); if (!rb) { clearSel(); rb = {}; } render(); }, { size: 'md', block: true }) : h('span'),
      button(jouable ? 'La garder' : 'Compris', jouable ? 'white' : 'primary', () => { closeSheet(); if (jouable && rb) { clearSel(); render(); } }, { size: 'md', block: true }));
  };
  const montrerEffet = (e: Effet) => {
    tap('touche');
    const reste = e.reste.filter((s) => s !== e.par).map((s) => (isMe(s) ? 'toi' : nameOf(s)));
    openSheet(carteRebond(e.c, 236), h('span', { class: 'sheet__text', style: { textAlign: 'center' } }, `${isMe(e.par) ? 'Tu l’as jouée' : `Jouée par ${nameOf(e.par)}`}.${reste.length ? ` Encore en place pour ${reste.join(', ')}.` : ''}`), button('Fermer', 'primary', closeSheet, { size: 'md', block: true }));
  };
  /** Ce qu'il reste à faire pour jouer la carte choisie. */
  const consigneRebond = (p: NonNullable<ReturnType<typeof rbPlan>>): string => {
    const lui = rb?.a === undefined ? '' : nameOf(rb.a), carte = rb?.card ? cardName(rb.card) : '', milieu = view.lastCard ? cardName(view.lastCard).replace(/^ton /, 'un ').replace(/^ta /, 'une ') : '';
    switch (p.c) {
      case 'cape': return rb?.ref ? 'Ni BOUM ni Valet sur cette bille, jusqu’à ton prochain tour.' : 'Touche la bille à protéger.';
      case 'barrage': return rb?.ref ? 'Le rocher tombe juste derrière elle : aucun adversaire ne passe.' : 'Touche une bille : le rocher se pose juste derrière elle.';
      case 'double': return 'Tu vas jouer deux cartes d’affilée.';
      case 'treve': return 'Pendant un tour de table, personne ne renvoie personne. Puis tu joues ta carte.';
      case 'mains': return lui ? `Tu prends toute la main ${deNom(lui)}, qui prend la tienne.` : 'Avec qui échanges-tu toute ta main ?';
      case 'pickpocket': return !lui ? 'Choisis qui tu vas voler.' : carte ? `Une carte ${deNom(lui)} au hasard, contre ${carte}.` : `Touche la carte que tu laisses à ${lui}.`;
      case 'sosie': return carte ? `${carte[0].toUpperCase()}${carte.slice(1)} devient ${milieu}.` : `Touche la carte qui devient ${milieu}.`;
      case 'evasion': return carte ? `Tu défausses ${carte}, et une bille sort de ta réserve.` : 'Touche la carte à défausser : une bille s’évade.';
      case 'quart': return carte ? `Tu défausses ${carte}, et le plateau tourne.` : 'Touche la carte à défausser : le plateau tourne.';
      case 'arriere': return carte ? `Tu défausses ${carte}, et tes adversaires reculent.` : 'Touche la carte à défausser : tes adversaires reculeront.';
      default: return '';
    }
  };
  /** Le bouclier ou le rocher qu'on s'apprête à poser, en transparence. */
  const previewRebond = () => {
    const p = rbPlan();
    if (!p || !rb?.ref || (p.c !== 'cape' && p.c !== 'barrage')) return false;
    const { s, i } = rb.ref, pr = view.pawns[s][i].p;
    if (p.c === 'cape') {
      const [x, y] = xy(s, i, pr);
      ghostLayer.append(h('i', { class: 'rb-bulle rb-fantome', style: { left: r1(x), top: r1(y), zIndex: 400 } }));
    } else {
      const el = Rb.rocher(), [fx0, fy0] = pawnXY(flat, vu(), s, i, (pr - 1 + L) % L);
      el.classList.add('rb-fantome');
      ghostLayer.append(el);
      Rb.placerRoc(el, ...proj.at(fx0, fy0));
    }
    return false;
  };

  // ---- Le plateau qui tourne ----
  const appliquerPivot = (v: 0 | 1) => {
    pivot = v;
    if (pg) {
      const q = paintedGeom(SEAT_COLORS[4][vu()]);
      flat = q.g;
      photo!.style.transform = `rotate(${q.turn}deg)`;
    }
    colorer();
    socle.style.transform = '';
    cam.style.removeProperty('--tour');
    g = seen();
  };
  const pivotDe = (st: GameState): 0 | 1 => (st.rebond && st.rebond.effets.some((e) => e.c === 'quart') ? 1 : 0);
  /** Cale le plateau sur l'état, sans animation. */
  const poserPivot = (st: GameState) => { if (pivotDe(st) !== pivot) appliquerPivot(pivotDe(st)); };
  /** Le plateau tourne pour de vrai, avec ses billes : celles du voisin de gauche arrivent devant toi (ou repartent chez lui). */
  const pivoter = async (v: 0 | 1) => {
    if (pivot === v) return;
    if (calm() || document.hidden) { appliquerPivot(v); syncPawns(view); placerEffets(); return; }
    sfx('tournis');
    tap('choc');
    const sens = v ? -1 : 1, doux = (x: number) => { const q = Math.min(1, Math.max(0, x)); return q * q * (3 - 2 * q); };
    const tourne = ([x, y]: [number, number], a: number): [number, number] => { const q = (a * Math.PI) / 180, c = Math.cos(q), d = Math.sin(q); return [180 + (x - 180) * c - (y - 180) * d, 180 + (x - 180) * d + (y - 180) * c]; };
    const billes = [...pawnEls.keys()].map((k) => { const [s, i] = k.split('.').map(Number); return { s, i, p: posee(s, i) }; });
    const rocs = [...effetsVus.values()].filter(({ e }) => e.c === 'barrage').map(({ e, els }) => ({ el: els[0], p: casePlan(e.sq!) }));
    // Le bois est carré : à 4, un vrai quart de tour. À 6, il fait un tour complet et les couleurs glissent d'une place au plus vite.
    const ou = new Map<string, [number, number, number]>();
    let encore = true, basculee = false;
    for (const b of billes.filter((q) => view.pawns[q.s][q.i].p >= 0).slice(0, 10)) sol.trainee(tint(b.s).c, () => (encore ? ou.get(`${b.s}.${b.i}`) ?? null : null));
    board.classList.add('board--live');
    for (let k = 0; k < 3; k++) setTimeout(() => { if (!disposed) eclats.traits(180, 180, 12, 90, 190, '#fff', 420); }, 160 + k * 230);
    await anime(1300, (u) => {
      const e = u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
      const bois = sens * (N === 4 ? 90 : 360) * e, angle = N === 4 ? bois : bois + sens * 60 * doux((u - 0.32) / 0.36);
      if (N === 6 && !basculee && u > 0.5) { basculee = true; pivot = v; colorer(); }
      socle.style.transform = `rotate(${bois.toFixed(2)}deg)`;
      cam.style.setProperty('--tour', `${bois.toFixed(2)}deg`);
      for (const b of billes) { const [x, y] = tourne(b.p, angle); ou.set(`${b.s}.${b.i}`, porter(b.s, b.i, x, y, 9 * Math.sin(Math.PI * u))); }
      for (const q of rocs) Rb.placerRoc(q.el, ...aLEcran(tourne(q.p, angle)));
    });
    encore = false;
    if (disposed) return;
    // (Sans transition : le bois est carré, le passage de 90° à 0 ne se voit pas.)
    // Il se cale dans sa nouvelle place : le choc couvre le passage de relais entre l'image qui tourne et le plateau recoloré.
    appliquerPivot(v);
    void board.offsetWidth;
    syncPawns(view);
    applyLean(lean[0], lean[1]);
    sfx('clonc');
    Rb.secousse(table);
    for (const [x, y] of [[40, 40], [320, 40], [320, 320], [40, 320]] as const) { const [px, py] = proj.at(x, y); sol.poussiere(px, py, 78, 520); }
    pawnEls.forEach((_, k) => { const [s, i] = k.split('.').map(Number); ecraser(s, i); });
    await sleep(320);
  };

  // ---- Les cartes jouées ----
  type Pt = [number, number];
  /** Un joueur, dans le repère du plateau (toi : en bas, devant ta main). */
  const auPerso = (s: number): Pt => (isMe(s) ? [180, 372] : g.avs[armOf(N, me, s)]);
  /** Un point du plateau dans la scène. */
  const enScene = ([x, y]: Pt): Pt => [BOARD_X + x, BOARD_Y + y];
  /** D'où part la carte d'un joueur : de sa place près de ta main, ou de son perso. */
  const deChez = (s: number): Pt => {
    const b = isMe(s) ? rebondBtn.getBoundingClientRect() : null;
    return b?.width ? toStage(b.left + b.width / 2, b.top + b.height / 2) : enScene(auPerso(s));
  };
  /** Le petit paquet, entre la pioche et la défausse. */
  const auPaquet = (): Pt => { const k = N === 4 ? (pg ? 1 : 0.88) : 0.72, [x, y] = proj.at(180, 180 + 55 * k); return enScene([x, y]); };
  /** Le temps de lire une carte ; la première fois qu'on la voit sur ce téléphone, on en laisse davantage (un toucher la passe). */
  const lecture = (c: CarteRebond, ms: number) => {
    let vues: string[] = [];
    try { vues = (localStorage.getItem('toc.rebonds') ?? '').split(','); } catch { /* sans stockage : chaque fois est la première */ }
    if (vues.includes(c)) return ms;
    try { localStorage.setItem('toc.rebonds', [...vues.filter(Boolean), c].join()); } catch { /* idem */ }
    return ms + 1400;
  };
  /** D'autres coups attendent déjà : on lit plus vite, pour ne pas prendre de retard sur la table. */
  const sansTraine = (ms: number) => (queue.length ? Math.min(ms, 900) : ms);
  const joueMot = (s: number) => (isMe(s) ? 'Tu joues' : `${nameOf(s)} joue`);
  /** L'annonce de la carte, en grand ; si le chat a pris la place, un mot suffit. */
  const annoncer = async (e: EvtRebond, vers?: Pt, de?: Pt) => {
    if (!annonceOk()) return toast(`${joueMot(e.par)} ${NOM_REBOND[e.c]} !`, 2600);
    tap('jouer');
    await Rb.annoncer(table, { c: e.c, mot: joueMot(e.par), qui: avatar(avEls[e.par].char, avEls[e.par].color, 62, 'malin'), de: de ?? deChez(e.par), vers: enScene(vers ?? [180, 180]), lire: sansTraine((isMe(e.par) ? 620 : lecture(e.c, 1500)) + (familleDe(e.c).fond === '#3b5bff' ? 450 : 0)) });
  };
  /** Les cartes passent d'une main à l'autre, de dos (pour ceux qui regardent). */
  const passerCartes = (de: number, vers: number, n: number) => {
    if (volOk()) for (let k = 0; k < n; k++) void vol3d.voler({ geste: 'distribuer', ms: 640, delai: k * 70, de: poseChez(de), a: poseChez(vers), fondu: 120 });
  };
  /** La loupe d'un Pickpocket en cours : en ligne, elle hésite jusqu'à ce que le téléphone visé ait répondu. */
  let fouille: Rb.Fouille | null = null;
  const fermerFouille = () => { void fouille?.partir(); fouille = null; };
  const ouvrirFouille = (e: EvtRebond, prev: GameState): Rb.Fouille => {
    const de = poseChez(e.par), voile = h('i', { class: 'rb-voile', 'aria-hidden': 'true' });
    if (isMe(e.a!)) {
      // C'est ta main qu'on fouille : le plateau s'assombrit, le voleur masqué passe la tête derrière tes cartes.
      if (!fold) stage.append(voile);
      const masque = ecrire({ ...lire(avEls[e.par].char), lunettes: choix('lunettes', 'masque'), tLunettes: choix('tLunettes', 'noir') });
      const paquet: Rb.Paquet = { boite: hand, cartes: () => [...hand.querySelectorAll<HTMLElement>('.pcard')], places: () => { const n = myHand().length; return myHand().map((_, i) => poseMain(i, n)); } };
      return Rb.fouiller(root, paquet, de, { calme: calm(), voile, tete: h('span', { 'aria-hidden': 'true' }, avatar(masque, avEls[e.par].color, 74, 'malin')) });
    }
    // Sinon, ses cartes s'ouvrent de dos, entre son perso et le milieu du plateau.
    const chez = poseChez(e.a!), [mx, my, k] = ecran(BOARD_X + 180, BOARD_Y + 176), n = Math.max(1, prev.hands[e.a!].length);
    const ev = Rb.eventail(root, n, { x: chez.x + (mx - chez.x) * 0.62, y: chez.y + (my - chez.y) * 0.62, h: 92 * k }, chez, calm()), f = Rb.fouiller(root, ev.paquet, de, { calme: calm() });
    return { ...f, partir: async () => { await Promise.all([f.partir(), ev.fermer()]); } };
  };
  /** La carte dont on joue la scène : la consigne la nomme. */
  let sceneDe: EvtRebond | null = null;
  const sceneRebond = async (e: EvtRebond, prev: GameState, next: GameState) => {
    sceneDe = e;
    try { await scenes(e, prev, next); } finally { sceneDe = null; }
  };
  const scenes = async (e: EvtRebond, prev: GameState, next: GameState) => {
    const concerne = !watching && (e.par === me || e.a === me);
    rejoue = isMe(e.par);
    clearSel();
    render();
    const reserve = (): Pt => { const r = g.res[armOf(N, vu(), e.ref!.s)]; return [r.reduce((a, p) => a + p[0], 0) / 4, r.reduce((a, p) => a + p[1], 0) / 4]; };
    const maBille = (): Pt => xy(e.ref!.s, e.ref!.i, prev.pawns[e.ref!.s][e.ref!.i].p);
    const roc = () => aLEcran(casePlan(e.sq!));
    const vers: Pt | undefined = e.c === 'cape' ? maBille() : e.c === 'barrage' ? [roc()[0], roc()[1]] : e.c === 'evasion' ? reserve() : e.a !== undefined ? auPerso(e.a) : undefined;
    // Sa carte quitte sa place dès qu'elle est annoncée.
    const tenue = { ...prev, rebond: prev.rebond && { ...prev.rebond, tenus: prev.rebond.tenus.map((c, s) => (s === e.par ? '' : c)) as typeof prev.rebond.tenus } };
    const depart = deChez(e.par);
    view = tenue;
    render();
    await annoncer(e, vers, depart);
    if (disposed) return;
    setFlash(e.par, 'malin', 2600);
    /** L'état suivant s'affiche : ce que la carte laisse sur la table est dessiné d'après lui. */
    const voir = () => { view = next; render(); };
    switch (e.c) {
      case 'cape': await Rb.capeTombe(table, ...maBille()); voir(); await sleep(420); break;
      case 'barrage': tap('choc'); await Rb.rocTombe(table, ...roc()); voir(); await sleep(380); break;
      case 'treve': {
        voir();
        const el = [...effetsVus.values()].find((q) => q.e.c === 'treve')?.els[0];
        for (let s = 0; s < N; s++) setFlash(s, 'joie', 2200);
        if (el) await Rb.drapeauPlante(table, el, ...(aLEcran(MAT).slice(0, 2) as Pt));
        await sleep(520);
        break;
      }
      case 'double': await Rb.doublePage(table, 180, 176); break;
      case 'mains':
        if (e.a !== undefined) setFlash(e.a, 'panique', 2400);
        if (!concerne) { passerCartes(e.par, e.a!, prev.hands[e.par].length); passerCartes(e.a!, e.par, prev.hands[e.a!].length); }
        await Rb.fleches(table, ...([e.par, e.a!].map((q): Pt => (isMe(q) ? [180, 338] : auPerso(q))) as [Pt, Pt]));
        break;
      case 'pickpocket': {
        setFlash(e.a!, 'panique', 3200);
        if (!annonceOk()) { if (!concerne) { passerCartes(e.a!, e.par, 1); passerCartes(e.par, e.a!, 1); } break; }
        fouille = ouvrirFouille(e, prev);
        await fouille.parcourir(queue.length > 1);
        // Pour ceux qui regardent, tout se joue de dos ; les deux joueurs, eux, voient leurs cartes changer de main (croiserMains).
        if (concerne || disposed) break;
        const f = fouille, k = Math.floor(Math.random() * f.nombre());
        fouille = null;
        const ici = await f.choisir(k);
        f.place(k, true);
        if (volOk()) {
          void vol3d.voler({ geste: 'distribuer', ms: 560, de: ici, a: poseChez(e.par), fondu: 120 });
          await vol3d.voler({ geste: 'distribuer', ms: 560, delai: 260, de: poseChez(e.par), a: { ...ici, y: ici.y + ici.h * 0.2 } });
        } else await sleep(300);
        f.place(k, false);
        await f.partir();
        break;
      }
      case 'sosie': {
        const pile = proj.at(180 + 34 * (N === 4 ? (pg ? 1 : 0.88) : 0.72), 180), avant = prev.hands[me]?.find((c) => !next.hands[me].includes(c)) ?? '';
        const el = isMe(e.par) ? hand.querySelector<HTMLElement>(`[data-carte="${avant}"]`) : null, b = el?.getBoundingClientRect();
        const ici = b?.width ? toStage(b.left + b.width / 2, b.top + b.height / 2) : enScene(auPerso(e.par));
        await Rb.reflet(table, playingCard(prev.lastCard), enScene([pile[0], pile[1]]), ici);
        if (el) {
          // Ta carte se retourne : de l'autre côté, elle a pris la valeur du milieu.
          if (!calm()) await Rb.jouer(el, [{ transform: el.style.transform }, { transform: `${el.style.transform} scaleX(0)` }], { duration: 150, easing: 'ease-in' });
          miroir = e.card ?? '';
          voir();
          const neuve = hand.querySelector<HTMLElement>(`[data-carte="${miroir}"]`);
          if (!calm()) neuve?.animate([{ transform: `${neuve.style.transform} scaleX(0)` }, { transform: `${neuve.style.transform} scale(1.08)`, offset: 0.6 }, { transform: neuve.style.transform }], { duration: 300, easing: 'ease-out' });
          tap('carte');
          await sleep(460);
          miroir = '';
        } else {
          const [x, y] = auPerso(e.par);
          eclats.etoiles(x, y, 7, { force: 120, ms: 700 });
          fx('board', { kind: 'sticker', x: Math.min(300, Math.max(60, x)), y: Math.max(36, y), t: '=', ms: 900 });
          await sleep(560);
        }
        break;
      }
      case 'evasion': await Rb.reserveCraque(table, ...reserve()); break;
      case 'quart':
        flyCard(e.par, e.card!, prev, true);
        await sleep(480);
        voir();
        syncPawns(next);
        for (let s = 0; s < N; s++) if (s !== e.par) setFlash(s, 'panique', 2400);
        await pivoter(1);
        break;
      case 'arriere':
        flyCard(e.par, e.card!, prev, true);
        await sleep(480);
        for (let s = 0; s < N; s++) if (teamOf(N, s) !== teamOf(N, e.par)) setFlash(s, 'panique', 2600);
        await Rb.rembobiner(table, g.track, Z.hs * 1.05);
        voir();
        break;
      default:
    }
  };
  /** Mains croisées, Pickpocket : tes cartes partent chez l'autre, les siennes se découvrent en arrivant dans ta main. */
  const croiserMains = async (prev: GameState, next: GameState) => {
    const e = next.rebond ? next.rebond.evts[next.rebond.evts.length - 1] : undefined;
    if (watching || !e || (e.c !== 'mains' && e.c !== 'pickpocket') || (e.par !== me && e.a !== me)) return;
    const avant = prev.hands[me] ?? [], apres = next.hands[me] ?? [], partent = avant.filter((c) => !apres.includes(c)), arrivent = apres.filter((c) => !avant.includes(c) && c !== '?');
    if (!partent.length && !arrivent.length) return;
    sceneDe = e;
    const autre = e.par === me ? e.a! : e.par, f = fouille, vole = e.a === me;
    fouille = null;
    // Pickpocket : la loupe s'arrête sur la carte volée, et elle sort du rang.
    const k = !f ? 0 : vole ? Math.max(0, avant.indexOf(partent[0])) : Math.floor(Math.random() * f.nombre()), prise = f ? await f.choisir(k) : null;
    if (disposed) return;
    if (!volOk()) { view = next; render(); await Promise.all([f?.partir(), sleep(300)]); return; }
    arrivent.forEach((c) => enRoute.add(c));
    if (f && prise) {
      tap(vole ? 'aie' : 'carte');
      if (vole) {
        // La tienne s'en va d'abord, la loupe derrière elle ; la sienne arrive ensuite, et se découvre dans ta main.
        view = next;
        render();
        void sleep(140).then(() => f.partir());
        await Promise.all([...partent.map((c) => vol3d.voler({ geste: 'donner', carte: c, main: true, ms: 720, de: prise, a: poseChez(autre), fondu: 140 })),
          ...arrivent.map((c) => vol3d.voler({ geste: 'recevoir', carte: c, main: true, delai: 620, de: poseChez(autre), a: poseMain(apres.indexOf(c), apres.length) }).then(() => { arrivee(c); tap('carte'); }))]);
        return;
      }
      // Tu voles : sa carte file dans ta main, la tienne prend la place vide.
      f.place(k, true);
      view = next;
      render();
      await Promise.all([...partent.map((c) => vol3d.voler({ geste: 'donner', carte: c, main: true, de: poseMain(avant.indexOf(c), avant.length), a: { ...prise, y: prise.y + prise.h * 0.2 } }).then(() => f.place(k, false))),
        ...arrivent.map((c) => vol3d.voler({ geste: 'recevoir', carte: c, main: true, delai: 160, de: prise, a: poseMain(apres.indexOf(c), apres.length) }).then(() => { arrivee(c); tap('carte'); }))]);
      await f.partir();
      return;
    }
    sfx('donne');
    const vols = partent.map((c, k) => vol3d.voler({ geste: 'donner', carte: c, main: true, delai: k * 70, de: poseMain(avant.indexOf(c), avant.length), a: poseChez(autre), fondu: 140 }));
    view = next;
    render();
    await Promise.all([...vols, ...arrivent.map((c, k) => vol3d.voler({ geste: 'recevoir', carte: c, main: true, delai: 240 + k * 90, de: poseChez(autre), a: poseMain(apres.indexOf(c), apres.length) }).then(() => { arrivee(c); tap('carte'); }))]);
  };
  /** Boomerang : il part de la victime, cogne la bille qui l'a touchée, et revient. */
  const sceneBoomerang = async (e: EvtRebond) => {
    const r = e.ref!, [x, y] = proj.at(...posee(r.s, r.i));
    await annoncer(e, auPerso(e.par));
    if (disposed) return;
    setFlash(e.par, 'malin', 3200);
    setFlash(r.s, 'panique', 900);
    let chute: Promise<void> = Promise.resolve();
    await Rb.boomerangVole(table, auPerso(e.par), [x, y], () => {
      sfx('boum');
      tap(r.s === me ? 'aie' : 'choc');
      Rb.secousse(table);
      sol.onde(x, y, '#ffcf1f', 92, 620);
      eclats.explosion(x, y - 6, 170);
      eclats.traits(x, y, 13, 34, 104, '#fff', 360);
      setFlash(r.s, 'ko', 2600);
      fx('board', { kind: 'sticker', x: Math.min(250, Math.max(110, x)), y: Math.max(50, y - 34), t: 'À L’ENVOYEUR !', ms: 1400 });
      chute = knock(r.s, r.i);
    });
    await chute;
    await sleep(350);
  };
  /** Un effet s'éteint : la cape s'envole, le rocher s'éboule, le drapeau s'en va, le plateau revient. */
  const finEffets = async (prev: GameState, next: GameState) => {
    const restent = next.rebond ? next.rebond.effets.map(cleEffet) : [], fins: Promise<unknown>[] = [];
    for (const [k, { e, els }] of [...effetsVus]) {
      if (restent.includes(k)) continue;
      effetsVus.delete(k);
      if (e.c === 'cape') {
        const { s, i } = e.ref!, [x, y] = xy(s, i, next.pawns[s][i].p);
        els.forEach((el) => el.remove());
        fins.push(Rb.capePart(table, x, y));
      } else if (e.c === 'barrage') {
        els[0].remove();
        fins.push(Rb.rocCede(table, ...aLEcran(casePlan(e.sq!))));
      } else if (e.c === 'treve') fins.push(Rb.drapeauPart(els[0]).then(() => els[0].remove()));
    }
    // On n'attend pas la fin de l'envol : la partie continue.
    if (fins.length) await Promise.race([Promise.all(fins), sleep(380)]);
    if (pivotDe(prev) && !pivotDe(next)) {
      root.classList.remove('game--quart');
      toast('Le plateau revient : chacun retrouve ses billes.', 2000);
      await pivoter(0);
    }
  };
  /** Qui vient de piocher un Rebondissement : le tien se découvre en grand, ceux des autres filent vers eux, de dos. */
  const piocherRebonds = async (prev: GameState, next: GameState) => {
    const r = next.rebond;
    if (!r) return;
    const joues = rebondsDe(prev, next), qui = r.tenus.flatMap((c, s) => (c && (!prev.rebond || !prev.rebond.tenus[s] || joues.some((e) => e.par === s)) ? [s] : []));
    if (!qui.length) return;
    qui.forEach((s) => enVol.add(s));
    render();
    for (const s of qui) {
      if (isMe(s)) {
        // En ligne, la carte peut arriver juste après l'annonce de la pioche.
        const tenue = () => (src.state.rebond ? src.state.rebond.tenus[me] : '');
        for (let k = 0; k < 25 && tenue() === '?'; k++) await sleep(80);
        const c = tenue() || r.tenus[s];
        if (view.rebond && c) view = { ...view, rebond: { ...view.rebond, tenus: view.rebond.tenus.map((q, k) => (k === me ? c : q)) } };
        render();
        tap('donne');
        if (c && c !== '?' && annonceOk()) await Rb.annoncer(table, { c, mot: 'Rebondissement !', de: auPaquet(), vers: deChez(me), lire: sansTraine(lecture(c, 1900)), range: true });
        else toast('Tu pioches un Rebondissement !', 2200);
      } else {
        toast(`${nameOf(s)} pioche un Rebondissement`, 1900);
        if (!calm() && layout !== 'manette') {
          const el = dosRebond(30), [x0, y0] = auPaquet(), [x1, y1] = deChez(s);
          el.style.cssText += `;position:absolute;left:${x0 - 15}px;top:${y0 - 21}px;z-index:5`;
          fxScreen.append(el);
          sfx('carte');
          await Rb.jouer(el, [{ transform: 'none' }, { transform: `translate(${(x1 - x0) / 2}px,${(y1 - y0) / 2 - 40}px) rotate(200deg) scale(1.5)`, offset: 0.5 }, { transform: `translate(${x1 - x0}px,${y1 - y0}px) rotate(350deg) scale(.7)` }], { duration: 520, easing: 'cubic-bezier(.4,0,.3,1)' });
          el.remove();
        }
      }
      enVol.delete(s);
      render();
    }
  };

  /** replay : le coup est rejoué à la fin de la partie, avec le moment annoncé la première fois ('' : aucun). */
  const animateMove = async (prev: GameState, next: GameState, replay?: string) => {
    if (!next.lastMove) return;
    const { seat, move } = next.lastMove;
    const mine = seat === me && !watching;
    felt = { on: !watching && replay === undefined, mine };
    const sp = mine ? 150 : 110;
    // La main et les compteurs passent tout de suite à l'état suivant ; les billes partent de l'état précédent.
    // (Une carte Rebondissement jouée est déjà partie ; ceux qui viennent d'en piocher une ne la montrent pas encore.)
    const rebond = prev.rebond && { ...prev.rebond, tenus: prev.rebond.tenus.map((c, s) => (next.rebond && next.rebond.tenus[s] ? c : '')) };
    view = { ...prev, hands: next.hands, turn: next.turn, phase: prev.phase, rebond };
    clearSel();
    render();
    if (move.kind === 'discard') {
      const jet = move.card ? (flyCard(seat, move.card, prev, true), null) : jeterMain(seat, prev);
      toast(mine ? (move.card ? 'Carte défaussée.' : 'Aucun coup : tu passes la donne.') : `${nameOf(seat)} ${move.card ? 'défausse' : 'passe la donne'}`);
      await Promise.all([jet, sleep(700)]);
      return;
    }
    flyCard(seat, move.card, prev);
    if (isRescue(move)) {
      // Sortie de secours : la 2e carte suit la première sur la défausse.
      const second = move.pair;
      setTimeout(() => { if (!disposed) flyCard(seat, second, prev, true); }, 170);
      if (!mine) toast(`${nameOf(seat)} défausse deux cartes pour sortir une bille`);
    }
    if (mine) {
      const victim = next.lastCaptures.find((c) => teamOf(N, c.s) !== teamOf(N, me));
      toast(move.kind === 'exit' ? 'Une bille de sortie. En avant !'
        : move.kind === 'swap' ? (move.target.s === me ? 'Échange !' : `Échange ! Désolé, ${nameOf(move.target.s)}.`)
          : move.kind === 'step' && move.steps < 0 ? 'Recule pour mieux sauter !'
            : victim ? 'BOUM ! Bien visé.' : move.kind === 'step' && move.steps >= 10 ? 'Grosse avance !' : 'Beau coup !');
    }
    await sleep(380);
    let crepe: PawnRef | null = null;
    if (move.kind === 'exit') {
      await sortir(move.pawn.s, move.pawn.i);
      const [x, y] = center2(move.pawn.s, move.pawn.i, 0);
      eclats.confettis(x, y, 16, { force: 170, ms: 1000, couleurs: [tint(move.pawn.s).c, '#fff', '#ffcf1f'] });
      sfx('sortie');
      land(move.pawn.s, move.pawn.i, 0, 'SORTI !', 0, 'sortie');
    } else if (move.kind === 'step') {
      // Une seule victime, sur le trou d'arrivée : elle se fait écraser sous nos yeux.
      const seule = next.lastCaptures.length === 1 ? next.lastCaptures[0] : null;
      if (seule && eclats.preparer(tint(move.pawn.s).c, tint(seule.s).c)) crepe = seule;
      const p = await hop(move.pawn.s, move.pawn.i, prev.pawns[move.pawn.s][move.pawn.i].p, move.steps, sp, move.lap, next.lastCaptures.length > 0, !!crepe);
      if (crepe) await ecraserBille(move.pawn, p, crepe);
      else land(move.pawn.s, move.pawn.i, p, move.steps > 0 ? '+' + move.steps : String(move.steps), move.steps);
    } else if (move.kind === 'swap') {
      const a = move.pawn, b = move.target;
      const pa = next.pawns[a.s][a.i].p, pb = next.pawns[b.s][b.i].p;
      sfx('echange');
      feel('echange', a.s === me || b.s === me);
      await echanger(a, pa, b, pb);
      for (const [r, p] of [[a, pa], [b, pb]] as const) {
        const [x, y] = center2(r.s, r.i, p);
        sol.onde(x, y, tint(r.s).c, 40);
        sol.poussiere(x, y, 56);
        eclats.etoiles(x, y, 5, { force: 100, ms: 650 });
        ecraser(r.s, r.i);
      }
      const [x, y] = center2(a.s, a.i, pa);
      fx('board', { kind: 'float', x, y: y - 14, c: '#6a4bd8', t: 'ÉCHANGE !', fs: 22, ms: 1000 });
    } else {
      const cur = new Map<string, number>();
      for (const part of move.parts) {
        const k = key(part.pawn);
        const from = cur.get(k) ?? prev.pawns[part.pawn.s][part.pawn.i].p;
        const p = await hop(part.pawn.s, part.pawn.i, from, part.steps, sp, part.lap);
        cur.set(k, p);
        land(part.pawn.s, part.pawn.i, p, '+' + part.steps, part.steps);
        await sleep(180);
      }
    }
    // Captures : la caméra est sur le choc, BOUM, tremblement, puis la bille est projetée vers sa réserve.
    const caps = next.lastCaptures;
    let tag = replay ?? '', score = 0;
    if (caps.length) {
      const spot = (v: PawnRef) => center2(v.s, v.i, prev.pawns[v.s][v.i].p);
      if (caps.length === 1) focus(...spot(caps[0]));
      // Arrêt sur image : deux battements de cil sur le choc, avant que tout parte.
      const secouer = () => {
        board.classList.remove('board--shake');
        void board.offsetWidth;
        board.classList.add('board--shake');
        sfx('boum');
      };
      if (crepe) {
        // La crêpe d'abord : le plateau tremble, on la voit s'aplatir, et l'explosion ne part qu'ensuite.
        secouer();
        feel(crepe.s === me ? 'aie' : mine ? 'boum' : 'choc', true);
        if (crepe.s !== seat) setFlash(crepe.s, 'ko', 1500);
        await sleep(250);
        const v = crepe;
        setTimeout(() => cacher(v, false), 60);
      } else if (!calm()) {
        const eclair = h('i', { class: 'g-eclair', 'aria-hidden': 'true' });
        stage.append(eclair);
        setTimeout(() => eclair.remove(), 260);
        await sleep(70);
      }
      for (const v of caps) {
        const [x, y] = spot(v);
        sol.onde(x, y, '#ffcf1f', 92, 620);
        if (crepe) setTimeout(() => { if (!disposed) eclats.explosion(x, y - 10, 150); }, 170);
        else eclats.explosion(x, y - 6, caps.length > 1 ? 150 : 185);
        eclats.traits(x, y, 13, 34, 104, '#fff', 360);
        // L'effet et le cri de celui qui renvoie la bille (boutique).
        // (Après une crêpe, il attend un instant : on la voit d'abord.)
        setTimeout(() => { if (!disposed) boomFx((it) => fx('board', it), lookOfSeat(seat), x, y, tint(seat).c, { x: Math.min(290, Math.max(70, x)), y: Math.max(50, y - 34) }, eclats); }, crepe ? 190 : 0);
      }
      // Un écran de table n'a pas de joueur à lui : on y voit celui qui frappe.
      if (watching) coupDOeil(seat, 'joie');
      else coupDOeil(me, caps.some((v) => v.s === me) ? 'panique' : mine || seat === partner(N, me) ? 'joie' : 'content');
      if (!crepe) secouer();
      // Les persos réagissent : ceux qu'on renvoie sont sonnés, puis enragent ; celui qui frappe jubile.
      const hitSeats = [...new Set(caps.map((v) => v.s))];
      hitSeats.forEach((s) => { if (s !== seat) setFlash(s, 'ko', 1500); });
      if (src.local && !src.initiation && replay === undefined) robotsReagissent(seat, hitSeats);
      // Dans la main : fort quand une de tes billes repart dans ta réserve, net quand c'est toi qui renvoies,
      // et un petit choc pour toute la table quand le plateau tremble.
      if (!crepe) feel(caps.some((v) => v.s === me) ? 'aie' : mine ? 'boum' : 'choc', true);
      // Arrêt sur image, puis la caméra recule pour suivre la bille jusqu'à sa réserve.
      await sleep(280);
      staged = false;
      zoomTo(null);
      const names = [...new Set(caps.map((v) => nameOf(v.s)))];
      setTimeout(() => toast(`Retour à la réserve, ${names.join(' et ')} !`, 1900), 100);
      await Promise.all(caps.map((v) => knock(v.s, v.i)));
      // Moments forts : plusieurs billes d'un coup, une revanche, ou son propre camp renvoyé par mégarde.
      const foes = caps.filter((v) => teamOf(N, v.s) !== teamOf(N, seat));
      score = foes.length * 2;
      if (replay === undefined) {
        const revenge = foes.some((v) => grudge.get(seat) === v.s);
        for (const v of foes) grudge.set(v.s, seat);
        if (revenge) grudge.delete(seat);
        tag = foes.length >= 3 ? 'TRIPLÉ !' : foes.length === 2 ? 'DOUBLÉ !' : revenge ? 'VENGEANCE !' : !foes.length ? 'OUPS !' : '';
      }
      // La mémoire des rivalités (sur ce téléphone) : qui a renvoyé tes billes, et à qui tu l'as rendu.
      if (replay === undefined && !watching && !src.initiation)
        for (const f of foes) {
          if (seat === me) noteCapture(src.players[f.s], 'by');
          else if (f.s === me) noteCapture(src.players[seat], 'on');
        }
      setFlash(seat, foes.length ? 'joie' : 'panique', 3400);
      hitSeats.forEach((s) => { if (s !== seat) setFlash(s, 'furieux', 3400); });
      // Une bille renvoyée : la page BOUM (sur téléphone) ; sinon, la case du moment fort sous le plateau.
      const victims = hitSeats.filter((s) => s !== seat);
      // Ton doublé, ta vengeance : le moment fort se sent aussi.
      if (tag && !tag.startsWith('OUPS')) feel('bravo');
      if (victims.length && boumPageOn() && !chatOccupe()) await boumPage(seat, victims, move.card, tag, replay !== undefined, next);
      else if (tag) await moment(tag, seat, victims, momentText(tag, seat, hitSeats));
    }
    // Boomerang : la bille qui a frappé repart aussi dans sa réserve.
    for (const e of rebondsDe(prev, next)) if (e.c === 'boomerang') await sceneBoomerang(e);
    // Maison : la bille qui file droit au fond, ou un joueur qui vient de rentrer sa dernière bille.
    let home = '';
    if (next.phase !== 'over') {
      let done = false, exact = false, who = seat;
      next.pawns.forEach((row, s) => row.forEach((pw, i) => {
        const was = prev.pawns[s][i].p;
        if (!inHome(N, pw.p) || inHome(N, was)) return;
        if (row.every((q) => inHome(N, q.p))) { done = true; who = s; }
        else if (row.filter((q) => q.p > pw.p).length === HOME_SIZE - 1 - homeIndex(N, pw.p)) { exact = true; if (!done) who = s; }
      }));
      home = done ? 'TOUT RENTRÉ !' : exact ? 'AU MILLIMÈTRE !' : '';
      if (home) {
        setFlash(who, 'joie', 3200);
        feel('bravo', who === me);
        await moment(home, who, [], !done ? 'Du parcours, droit au fond de la maison.'
          : isMe(who) ? `Tes 4 billes sont rentrées : tu joues maintenant celles ${deNom(nameOf(partner(N, who)))}.`
            : `${nameOf(who)} a rentré ses 4 billes et joue maintenant celles ${deNom(nameOf(partner(N, who)))}.`);
        score += done ? 3 : 2;
      }
    } else score += 5;
    // Le film de la partie garde ce coup s'il a marqué la table.
    if (replay === undefined && score + (tag ? 3 : 0) > 0) highlights.push({ n: highlights.length, prev, next, tag, home, score: score + (tag ? 3 : 0) });
    await sleep(mine ? 500 : 350);
  };

  const animate = async (prev: GameState, next: GameState, reset: boolean) => {
    if (reset) {
      enRoute.clear();
      fermerFouille();
      closeSheet();
      closeVictory();
      view = next;
      shown = next.lastCard;
      clearSel();
      enVol.clear();
      poserPivot(next);
      syncPawns(next);
      staged = false;
      syncTension(next);
      renderDiscard();
      render();
      return;
    }
    const moved = !!next.lastMove && JSON.stringify(next.lastMove) !== JSON.stringify(prev.lastMove);
    // Une carte Rebondissement vient d'être jouée : sa mise en scène d'abord (le Boomerang, lui, répond au coup : voir animateMove).
    const cartes = rebondsDe(prev, next).filter((e) => e.c !== 'boomerang');
    for (const e of cartes) await sceneRebond(e, prev, next);
    if (moved && !cartes.some((e) => e.c === 'quart' || e.c === 'arriere')) await animateMove(prev, next);
    if (!moved && prev.phase === 'play' && next.phase === 'play') await croiserMains(prev, next);
    // Vol annulé (le téléphone visé n'a pas répondu) : la loupe repart bredouille.
    if (fouille && !(next.rebond && next.rebond.demande)) fermerFouille();
    sceneDe = null;
    const wasMyTurn = !watching && prev.phase === 'play' && prev.turn === me;
    let opened = false;
    // Le coup d'un autre (ex. un robot qui échange sa carte) ne doit pas effacer la sélection en cours.
    const sameHand = JSON.stringify(prev.hands[me]) === JSON.stringify(next.hands[me]);
    if (moved || prev.phase !== next.phase || !sameHand) clearSel();
    // Pendant l'échange : chaque carte donnée traverse la table, pour tout le monde. La partie n'attend pas la fin du vol.
    const donneurs = prev.phase === 'exchange' && (next.phase === 'exchange' || next.phase === 'play')
      ? prev.exchange.flatMap((c, s) => (!c && (next.phase === 'play' || next.exchange[s]) ? [s] : [])) : [];
    donneurs.forEach((s) => volerDon(s, prev, next));
    view = next;
    syncPawns(next);
    syncTension(next);
    await finEffets(prev, next);
    await piocherRebonds(prev, next);
    if (prev.phase === 'deal' && next.phase === 'exchange') {
      if (drawerOpen && document.activeElement !== chatInput) setDrawer(false);
      shown = '';
      renderDiscard();
      dealing = true;
      render();
      dealing = false;
      distribuer(next);
      const size = next.hands[me].length;
      sfx('donne');
      tap('donne');
      if (next.dealNo === 0) fx('screen', { kind: 'banner', y: bannerY(), t: 'C’EST PARTI !', ms: 1500 });
      else toast(!watching && next.dealer === me ? `Tu distribues ${size} cartes` : `${nameOf(next.dealer)} distribue ${size} cartes`);
      await sleep(1300);
    } else if (prev.phase === 'exchange' && next.phase === 'play') {
      render();
      if (!watching) {
        // Un instant après : si c'est ta carte qui boucle l'échange, ton « Donner » vibre encore sous le doigt.
        setTimeout(() => { if (!disposed) tap('carte'); }, 180);
        toast(`${nameOf(partner(N, me))} t’a passé une carte`, 1300);
        // La dernière carte donnée finit son vol, puis la tienne se dévoile.
        if (volOk()) {
          const c = next.hands[me]?.find((q) => !(prev.hands[me] ?? []).includes(q) && q !== '?');
          if (c) { enRoute.add(c); render(); }
          if (donneurs.length) await sleep(donneurs.includes(partner(N, me)) ? 600 : 260);
          await recevoir(prev, next);
        } else await sleep(1050);
      }
      // Qui ouvre la donne, en grand pour toute la table.
      const first = nameOf(next.turn);
      const mine = !watching && next.turn === me;
      fx('screen', { kind: 'banner', y: bannerY(), t: mine ? 'TU COMMENCES !' : `${(first.length > 9 ? first.slice(0, 8) + '…' : first).toUpperCase()} COMMENCE !`, ms: 1700 });
      opened = true;
      if (!mine) await sleep(500);
    }
    if (!watching && next.phase === 'play' && next.turn === me && (!wasMyTurn || moved)) {
      if (drawerOpen && document.activeElement !== chatInput) setDrawer(false);
      const encore = wasMyTurn && moved && !!next.rebond && next.rebond.evts.some((e) => e.c === 'double' && e.par === me);
      if (!opened) fx('screen', { kind: 'banner', y: bannerY(), t: encore ? 'DEUXIÈME CARTE !' : enQuart(next) ? `BILLES ${BILLES_DE[SEAT_COLORS[N][controlledSeat(N, next.pawns, (me + 1) % N)]].toUpperCase()} !` : 'À TOI DE JOUER !', ms: 1500 });
      sfx('tour');
      tap('tour');
    }
    if (next.phase === 'over' && prev.phase !== 'over') showEnd(next);
  };

  /** Coups joués pendant que cet écran dormait : on se recale d'un coup sur la partie, sans rejouer un trajet qui n'a plus de sens. */
  const rattraper = async (prev: GameState, next: GameState) => {
    await animate(prev, next, true);
    if (next.phase === 'over' && prev.phase !== 'over') showEnd(next);
    else if (next.v > prev.v + 1 && next.phase === 'play') toast(`${next.v - prev.v} coups joués pendant ton absence`, 2600);
  };
  const queue: { prev: GameState; next: GameState; reset: boolean }[] = [];
  const pump = async () => {
    if (busy) return;
    busy = true;
    while (queue.length && !disposed) {
      // Retour dans l'app (ou gros retard) : on ne rejoue pas chaque coup en retard, on saute au dernier état.
      if (document.hidden || queue.length > 2) {
        const first = queue[0], last = queue[queue.length - 1];
        queue.length = 0;
        await rattraper(first.prev, last.next);
        continue;
      }
      const e = queue.shift()!;
      try {
        // Il manque des coups entre les deux (connexion coupée un moment) : on rattrape.
        if (!e.reset && e.next.v > e.prev.v + 1) await rattraper(e.prev, e.next);
        else await animate(e.prev, e.next, e.reset);
        if (!e.reset) annoncerPremier(e.prev, e.next);
      } catch (err) {
        // Une animation qui échoue ne doit jamais figer la partie : l'écran se recale sur l'état réel et continue.
        console.warn('animation', err);
        staged = false;
        zoomTo(null);
        await animate(e.prev, e.next, true);
        if (e.next.phase === 'over' && e.prev.phase !== 'over') showEnd(e.next);
      }
    }
    busy = false;
    if (disposed) return;
    render();
    src.settled();
    proposerPronos();
  };
  const avecRebond = !!src.state.rebond;
  const unsub = src.subscribe((prev, reset) => {
    if (reset && !!src.state.rebond !== avecRebond && o.onRebuild) return o.onRebuild();
    queue.push({ prev, next: src.state, reset });
    void pump();
  });
  const unsubEmote = src.onEmote?.((seat, t, jet) => (jet ? void montrerJet(seat, jet.k, jet.a) : bubble(seat, t)));
  const unsubChat = src.onChat?.((lines, fresh) => {
    renderChat(lines);
    for (const m of fresh) {
      chatBubble(m.seat, m.t);
      if (!chatVisible() && !endChat) { unread++; showUnread(); }
    }
  });

  // ---------- Pause et fin ----------
  let sheet: HTMLElement | null = null;
  const closeSheet = () => { sheet?.remove(); sheet = null; };
  const openSheet = (...kids: HTMLElement[]) => {
    closeSheet();
    sheet = h('div', { class: 'sheet-wrap', onclick: (e: Event) => { if (e.target === sheet) closeSheet(); } }, h('div', { class: 'sheet', role: 'dialog' }, ...kids));
    root.append(sheet);
  };
  // ---------- Les pronostics (src/app/pronos.ts) ----------
  const assis = (s: number): Assis => ({ seat: s, nom: nameOf(s), char: avEls[s].char, color: avEls[s].color, moi: s === me && !watching });
  let votePro: HTMLElement | null = null;
  /** Avant la première carte de la partie, une seule fois : les deux questions. */
  const proposerPronos = () => {
    const p = src.pronos, debut = view.phase === 'exchange' && view.dealNo === 0;
    // La première donne est partie : on ne vote plus.
    if (votePro && votePro === sheet && !debut) closeSheet();
    if (!p || !debut || watching || !pronosOn() || p.pose === p.cle || sheet || chatOccupe() || p.votes().some((v) => v.seat === me)) return;
    p.pose = p.cle;
    openSheet(...feuillePronos({
      joueurs: Array.from({ length: N }, (_, k) => assis((me + k) % N)), equipes: N / 2, sienne: teamOf(N, me),
      voter: (x) => { closeSheet(); tap('touche'); p.voter(x); toast('C’est noté ! Réponse au premier BOUM.', 2400); },
      passer: closeSheet,
      jamais: () => { closeSheet(); setPronosOn(false); toast('Entendu. Ça se rallume dans la pause.', 2400); },
    }));
    votePro = sheet;
  };
  /** Le premier BOUM vient de tomber : qui l'avait dit ? (seulement si un joueur a voté, les robots ne font pas la fête seuls) */
  const annoncerPremier = (prev: GameState, next: GameState) => {
    const p = src.pronos, s = p ? premierBoum(prev, next) : null, votes = p?.votes() ?? [];
    if (s === null || !votes.some((v) => !v.bot) || next.phase === 'over') return;
    toastBox.replaceChildren();
    const el = annoncePremier(assis(s), votes.filter((v) => v.b === s).map((v) => assis(v.seat)));
    (fold ? stageTop : stage).append(el);
    setTimeout(() => el.remove(), 3400);
  };
  /** À la fin : qui avait vu juste. Null si aucun joueur n'a voté. */
  const verdictDe = (st: GameState) => {
    const p = src.pronos, votes = p?.votes() ?? [];
    return p && votes.some((v) => !v.bot) ? { premier: p.premier(), v: verdicts(votes, p.premier(), st.winner) } : null;
  };
  const ouvrirVerdict = (st: GameState) => {
    const r = verdictDe(st);
    if (!r) return;
    openSheet(...feuilleVerdict({ verdicts: r.v, qui: assis, premier: r.premier, boums: st.stats.captures.some((c) => c > 0), gagnants: st.winner, fermer: closeSheet }));
    sheet!.classList.add('sheet-wrap--verdict');
  };
  const pronosRow = () => {
    const sw = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: pronosOn(), 'aria-label': 'Pronostics' }) as HTMLInputElement;
    sw.addEventListener('change', () => setPronosOn(sw.checked));
    return h('label', { class: 'push-row' },
      h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2 } }, h('b', null, 'Pronostics'), h('span', { class: 'push-row__text' }, 'Deux questions secrètes au début de chaque partie.')), sw);
  };
  const boumRow = () => {
    const sw = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: boumPref(), 'aria-label': 'Planche BOUM' }) as HTMLInputElement;
    sw.addEventListener('change', () => { try { localStorage.setItem(BOUM_KEY, sw.checked ? 'oui' : 'non'); } catch { /* sans stockage : pour cette partie seulement */ } });
    return h('label', { class: 'push-row' },
      h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2 } }, h('b', null, 'Planche BOUM'), h('span', { class: 'push-row__text' }, 'Une page de BD à chaque bille renvoyée.')), sw);
  };
  const reliefRow = () => {
    const sw = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: reliefOn(), 'aria-label': 'Plateau en relief' }) as HTMLInputElement;
    sw.addEventListener('change', async () => {
      // Certains téléphones (iPhone) demandent un accord pour lire leurs mouvements : ce toucher sert à le demander.
      const ok = !sw.checked || await askRelief();
      if (!ok) {
        sw.checked = false;
        toast('Ton téléphone n’a pas donné accès à ses mouvements.', 2600);
      }
      setReliefPref(sw.checked);
      tilt3d?.sync();
    });
    return h('label', { class: 'push-row' },
      h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2 } }, h('b', null, 'Plateau en relief'), h('span', { class: 'push-row__text' }, 'Il bascule légèrement quand tu inclines le téléphone.')), sw);
  };
  const openPause = () => openSheet(
    h('span', { class: 'sheet__title' }, 'Pause'),
    h('span', { class: 'sheet__text' }, watching ? 'Écran de table : la partie continue sur les téléphones des joueurs.'
      : src.slow ? 'Partie à ton rythme : elle t’attend sur l’accueil, reviens quand tu veux.' : 'Les autres t’attendent, fais vite !'),
    // Les actions d'abord : reprendre, les règles et les derniers coups (aussi sous l'étiquette « Manche · Donne »).
    button('Reprendre', 'primary', closeSheet, { size: 'md', block: true }),
    h('div', { class: 'pause-duo' },
      button('Règles', 'white', () => openRulesSheet(view.variants), { size: 'sm' }),
      button('Derniers coups', 'white', () => { closeSheet(); toggleJournal(true); }, { size: 'sm' })),
    // Puis les réglages : la feuille défile si elle dépasse de l'écran.
    h('span', { class: 't-label' }, 'Réglages'),
    soundSettings(),
    // Vue du plateau : chacun la sienne (l'écran de table reste vu de dessus).
    watching ? h('span') : h('div', { class: 'push-row view-row' },
      h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2 } }, h('b', null, 'Vue du plateau'), h('span', { class: 'push-row__text' }, 'Comme assis à ta place, ou vu de dessus.')),
      segmented([{ value: 'inclinee' as const, label: 'Inclinée' }, { value: 'plat' as const, label: 'Dessus' }], viewPref(), (v) => {
        try { localStorage.setItem(VIEW_KEY, v); } catch { /* sans stockage : pour cette partie seulement */ }
        retilt();
      })),
    // La planche BOUM : une page de BD à chaque bille renvoyée (on peut préférer rester sur le plateau).
    watching ? h('span') : boumRow(),
    watching || !src.pronos ? h('span') : pronosRow(),
    !watching && reliefAvailable() ? reliefRow() : h('span'),
    src.local ? button('Recommencer la donne', 'white', () => { closeSheet(); src.restartDeal(); }, { size: 'md', block: true }) : h('span'),
    !src.local && !watching ? button('Afficher le plateau sur une tablette', 'white', () => { closeSheet(); openTableSheet(src.code); }, { size: 'md', block: true }) : h('span'),
    button(watching ? 'Fermer l’écran de table' : src.slow ? 'Revenir à l’accueil' : 'Quitter la partie', src.slow || watching ? 'white' : 'danger', () => { closeSheet(); o.onQuit(); }, { size: 'md', block: true }),
    src.canDelete ? button('Supprimer la partie', 'text', () => openSheet(
      h('span', { class: 'sheet__title' }, 'Supprimer la partie ?'),
      h('span', { class: 'sheet__text' }, 'Elle s’arrête pour tout le monde et disparaît de vos listes. C’est définitif.'),
      button('Supprimer la partie', 'danger', () => { closeSheet(); src.deleteGame?.().catch(() => toast('Suppression impossible pour l’instant.')); }, { size: 'md', block: true }),
      button('Annuler', 'text', () => openPause()),
    )) : h('span'),
  );
  /** Fin de partie : rejoue les trois coups les plus marquants, dans l'ordre, puis revient à l'écran de fin. */
  const replayHighlights = async (st: GameState, won: boolean) => {
    if (busy || !highlights.length) return;
    busy = true;
    closeVictory();
    const best = [...highlights].sort((a, b) => b.score - a.score || b.n - a.n).slice(0, 3).sort((a, b) => a.n - b.n);
    let skip = false;
    const skipBtn = h('button', { class: 'g-skip', type: 'button', onclick: () => { skip = true; skipBtn.disabled = true; } }, 'Passer');
    (fold ? stageTop : stage).append(skipBtn);
    const show = (x: GameState) => { view = x; poserPivot(x); syncPawns(x); shown = x.lastCard; clearSel(); renderDiscard(); render(); };
    for (let k = 0; k < best.length && !skip && !disposed; k++) {
      show(best[k].prev);
      fx('screen', { kind: 'banner', y: bannerY(), t: best.length > 1 ? `MOMENT FORT ${k + 1}/${best.length}` : 'LE MOMENT FORT', ms: 1200 });
      await sleep(1250);
      await animateMove(best[k].prev, best[k].next, best[k].tag);
      if (disposed) return;
      syncPawns(best[k].next);
      await sleep(400);
    }
    skipBtn.remove();
    staged = false;
    zoomTo(null);
    busy = false;
    if (disposed) return;
    // Une nouvelle partie a pu démarrer pendant le film (revanche) : elle passe devant.
    if (queue.length) { pump(); return; }
    show(st);
    showVictory(st, won);
  };
  /**
   * La planche de la partie : ses trois coups les plus marquants racontés en cases de BD, puis la case « Fin ».
   * Elle s'affiche sur l'écran de fin et se partage en image.
   */
  const plancheOf = (st: GameState, won: boolean): Planche => {
    const t = st.winner;
    const mover = (x: { next: GameState }) => (x.next.lastMove ? x.next.lastMove.seat : 0);
    const best = highlights.filter((x) => x.next.phase !== 'over').sort((a, b) => b.score - a.score || b.n - a.n).slice(0, 3).sort((a, b) => a.n - b.n);
    // La partie se raconte d'une case à l'autre, comme sur la maquette : « Manche 1. Coco frappe le premier… »,
    // « Puis Frédo se venge de Coco. », « …et rentre sa dernière bille. »
    const cases: PlancheCase[] = best.map((x, k) => {
      const by = mover(x);
      const hit = [...new Set(x.next.lastCaptures.map((v) => v.s))].filter((s) => s !== by);
      const told = x.tag.startsWith('VENGEANCE') && hit.length ? `${nameOf(by)} se venge ${deNom(nameOf(hit[0]))}`
        : x.tag.startsWith('DOUBLÉ') ? `${nameOf(by)} en renvoie deux d’un coup`
          : x.tag.startsWith('TRIPLÉ') ? `${nameOf(by)} en renvoie trois d’un coup`
            : x.tag.startsWith('OUPS') ? `${nameOf(by)} renvoie son propre camp`
              : hit.length ? (k === 0 ? `${nameOf(by)} frappe le premier` : `${nameOf(by)} renvoie ${hit.map(nameOf).join(' et ')}`)
                : x.home.startsWith('TOUT') ? `${nameOf(by)} rentre ses 4 billes` : `${nameOf(by)} file droit au fond`;
      const cap = k === 0 ? `Manche ${Math.floor(x.prev.dealNo / 3) + 1}. ${told}${best.length > 1 ? '…' : '.'}` : `Puis ${told}.`;
      return {
        cap, fx: x.tag || x.home || (hit.length ? criOf(lookOfSeat(by)) : 'TOC !'),
        by: actor(by, x.tag.startsWith('OUPS') ? 'panique' : hit.length ? 'malin' : 'joie'), hits: hit.map((s) => actor(s, 'ko')),
      };
    });
    // Le titre de l'histoire : un exploit des gagnants s'il y en a eu (revanche, coup multiple), sinon leur plus gros frappeur.
    const ours = best.filter((x) => teamOf(N, mover(x)) === t);
    const rev = ours.find((x) => x.tag.startsWith('VENGEANCE')), multi = ours.find((x) => x.tag.startsWith('DOUBLÉ') || x.tag.startsWith('TRIPLÉ'));
    const caps = st.stats.captures, top = (caps[t] ?? 0) >= (caps[t + N / 2] ?? 0) ? t : t + N / 2;
    const story = rev ? `La vengeance ${deNom(nameOf(mover(rev)))}` : multi ? `Le ${multi.tag.startsWith('TRIPLÉ') ? 'triplé' : 'doublé'} ${deNom(nameOf(mover(multi)))}`
      : (caps[top] ?? 0) >= 3 ? `${nameOf(top)}, roi du BOUM` : `L’équipe ${TEAM_NAMES[t]} s’impose`;
    const last = st.lastMove ? st.lastMove.seat : t;
    const homes = Array.from({ length: N / 2 }, (_, k) => `${TEAM_NAMES[k]} ${[k, k + N / 2].reduce((a, s) => a + st.pawns[s].filter((pw) => inHome(N, pw.p)).length, 0)}`);
    const boums = caps.reduce((a, v) => a + (v ?? 0), 0);
    // La dernière case enchaîne sur la précédente quand c'est le même joueur qui conclut.
    const sameHero = best.length > 0 && mover(best[best.length - 1]) === last;
    return {
      // La victoire se fête en rouge, comme sur la maquette ; la défaite passe à l'ardoise.
      won: won || watching, color: won || watching ? '#ff5433' : '#55517a',
      title: won || watching ? 'Victoire !' : 'Défaite…',
      duo: [actor(t, 'joie'), actor(t + N / 2, 'joie')],
      // Partie d'album : son épisode et son nom ; sinon, l'équipe gagnante.
      kicker: src.album ? `${src.album.episode ? `Épisode ${src.album.episode}` : 'Bande'} · ${src.album.title}` : `Équipe ${TEAM_NAMES[t]} · ${nameOf(t)} et ${nameOf(t + N / 2)}`,
      story, cases,
      fin: { cap: sameHero ? '…et rentre sa dernière bille.' : `…et ${nameOf(last)} rentre la dernière bille.`, par: actor(last, 'joie') },
      foot: `${homes.join(' · ')} · ${boums} BOUM`,
      // Gains : seulement pour les parties en ligne (comme awardGame).
      reward: src.local || watching ? undefined : { n: won ? '+100' : '+20', label: 'pièces' },
      text: won ? 'On a gagné au TOC !' : 'Belle partie de TOC !',
      // La grande case de la double page : les perdants dans les coins, et le verdict (les billes rentrées de chaque équipe).
      rivals: Array.from({ length: N }, (_, s) => s).filter((s) => teamOf(N, s) !== t).map((s, k) => actor(s, k % 2 ? 'ko' : 'furieux')),
      verdict: `${TEAM_NAMES[t]} gagne ${homeCount(st, t)} à ${Array.from({ length: N / 2 }, (_, k) => k).filter((k) => k !== t).map((k) => homeCount(st, k)).join(' et ')}.`,
    };
  };
  /** Les billes rentrées d'une équipe. */
  const homeCount = (st: GameState, t: number) => [t, t + N / 2].reduce((a, s) => a + st.pawns[s].filter((pw) => inHome(N, pw.p)).length, 0);
  /**
   * L'écran de fin en double page (pliants, maquette « La planche ») : la planche sur toute la largeur ; dessous, la table
   * d'après partie sous le pouce gauche, et sous le pouce droit les gains, les moments forts, la revanche et le retour.
   */
  const showVictorySpread = (st: GameState, won: boolean, p: Planche) => {
    const myTeam = teamOf(N, me);
    const teams = [myTeam, ...Array.from({ length: N / 2 }, (_, t) => t).filter((t) => t !== myTeam)];
    const score = h('div', { class: 'g-score', role: 'img', 'aria-label': 'Billes rentrées : ' + teams.map((t) => `${TEAM_NAMES[t]} ${homeCount(st, t)}`).join(', ') },
      ...teams.map((t, k) => h('div', { class: k ? 'g-score__rev' : undefined, style: { background: TEAM_BG[t], color: TEAM_INK[t] } }, h('span', null, TEAM_NAMES[t]), h('b', null, homeCount(st, t)))));
    const mins = st.startedAt ? Math.max(1, Math.round((Date.now() - st.startedAt) / 60_000)) : 0;
    const coups = st.log.filter((e) => e.card).length;
    const gain = won ? GAINS.win : GAINS.loss;
    const shareBtn = h('button', { class: 'pv__btn', type: 'button', onclick: () => shareEnd(p, shareBtn) }, 'Partager la planche') as HTMLButtonElement;
    const rematch = watching ? button('Fermer', 'white', closeVictory, { size: 'md', block: true })
      // En ligne, la revanche part quand tout le monde a dit oui.
      : src.voteRematch ? rematchBox()
        : h('div', { class: 'victory__rematch' }, button('Revanche !', 'primary', () => askRematch(() => { closeVictory(); src.rematch(); }), { size: 'md', block: true }));
    // Sur la double page, « Revanche ! » est le grand bouton rouge, comme « Jouer ! ».
    rematchUi?.btn.classList.replace('btn--yellow', 'btn--primary');
    const table = h('div', { class: 'pv__table' }, h('span', { class: 'pv__tag' }, 'La table, après la partie'));
    victoryInner = h('div', { class: 'pv__in', 'data-pli': '1', 'data-tenue': fold, 'data-forme': foldShape },
      h('div', { class: 'pv__tete' },
        // Court : l'étiquette tient à gauche du score (l'équipe et ses joueurs sont dans la grande case).
        h('span', { class: 'pv__tag pv__tag--blanc' }, src.album?.episode ? `Épisode ${src.album.episode} · La planche` : 'La planche'),
        score,
        mins ? h('span', { class: 'pv__duree' }, `${mins} min · ${coups} coups`) : null),
      plancheDouble(p),
      table,
      h('div', { class: 'pv__gains' },
        src.local || watching ? null : h('div', { class: 'pv__pastilles' },
          h('span', null, `+${gain.xp} XP`), h('span', null, h('i'), `+${gain.tokens} pièces`), h('span', null, `+${gain.points} points`)),
        watching ? null : h('div', { class: 'pv__duo' },
          highlights.length ? h('button', { class: 'pv__btn', type: 'button', onclick: () => replayHighlights(st, won) }, 'Les moments forts') : null,
          shareBtn),
        verdictDe(st) ? h('button', { class: 'pv__btn pv__verdict', type: 'button', onclick: () => ouvrirVerdict(st) }, 'Le verdict des pronostics') : null,
        modeBtn(),
        rematch,
        watching ? null : h('button', { class: 'pv__retour', type: 'button', onclick: () => { closeVictory(); o.onQuit(); } }, 'Retour à la une')));
    victoryEl = h('div', { class: 'victory pv' + (p.won ? '' : ' pv--perdu'), role: 'dialog', 'aria-label': p.won ? 'Victoire' : 'Partie perdue', 'data-tenue': fold, 'data-forme': foldShape },
      h('i', { class: 'pli__pliure', 'aria-hidden': 'true' }), victoryInner);
    root.append(victoryEl);
    // La table d'après partie : le fil des messages et des réactions, emprunté à la grille de la partie.
    victorySpread = true;
    foldTab = 'table';
    filOpen = false;
    syncFoldTab();
    table.append(pliBoite, pliPuces, pliSaisie);
    if (!src.initiation) pliPuces.append(emoteBtn, emotePop);
    pliFeed.scrollTop = pliFeed.scrollHeight;
    renderRematch();
    setTheme('#241f63');
  };
  /** Fin de partie : la planche en image, à envoyer aux copains. */
  const shareEnd = async (p: Planche, btn: HTMLButtonElement) => {
    btn.disabled = true;
    const res = await sharePlanche(p);
    btn.disabled = false;
    if (res === 'enregistree') pageToast('Planche enregistrée dans tes images.', 2400);
    else if (res === 'impossible') pageToast('Impossible de créer l’image sur ce téléphone.', 2400);
  };
  const showVictory = (st: GameState, won: boolean) => {
    closeVictory();
    lastEnd = { st, won };
    const p = plancheOf(st, won);
    // Pliant (sauf à clapet, qui garde l'écran du téléphone) : la fin de partie en double page.
    if (fold && fold !== 'flip') return showVictorySpread(st, won, p);
    const pronostic = verdictDe(st);
    const shareBtn = h('button', { class: 'btn btn--white btn--md victory__share', type: 'button', 'aria-label': 'Partager la planche', onclick: () => shareEnd(p, shareBtn) },
      icon(ICONS.share, 22, 2.8), 'Partager') as HTMLButtonElement;
    // Le fond (couleur, rayons, confettis) couvre tout l'écran, encoche et bas compris ;
    // le contenu suit l'échelle de la scène, comme le plateau.
    victoryInner = h('div', { class: 'victory__inner' + (src.chat && !watching ? ' victory__inner--chat' : '') },
      h('div', { class: 'victory__head' + (p.won && motPret('victoire') ? ' victory__head--3d' : '') },
        p.won && motPret('victoire') ? mot3d('victoire', p.title) : h('span', { class: 'victory__title' + (p.title.length > 10 ? ' victory__title--long' : '') }, p.title),
        h('div', { class: 'victory__duo' },
          p.won && !calm() ? film('coupe', 86, { ms: 2600, boucle: true, style: { position: 'relative' } }) : null,
          ...p.duo.map((a) => avatar(a.char, a.color, 58, a.humeur)))),
      plancheEl(p),
      // (À côté de la planche, pas autour : calerFin rapetisse la planche quand la hauteur manque.)
      pronostic ? h('div', { class: 'victory__sous' },
        h('button', { class: 'victory__pronos', type: 'button', onclick: () => ouvrirVerdict(st) }, h('i', { 'aria-hidden': 'true' }, '?'), h('span', null, etiquettePronos(pronostic.v, assis)))) : null,
      h('div', { class: 'victory__vide' }),
      h('div', { class: 'victory__actions' },
        watching ? button('Fermer', 'white', closeVictory, { size: 'md', block: true })
          // En ligne, la revanche part quand tout le monde a dit oui.
          : src.voteRematch ? rematchBox()
            : button('Revanche !', 'yellow', () => askRematch(() => { closeVictory(); src.rematch(); }), { size: 'md', block: true }),
        watching ? null : shareBtn),
      modeBtn(),
      // Après la partie, on continue de discuter avec la table.
      src.chat && !watching ? endBar : null,
      watching ? null : h('div', { class: 'victory__links' },
        highlights.length ? h('button', { class: 'btn btn--white btn--sm', type: 'button', 'aria-label': 'Revoir les moments forts', onclick: () => replayHighlights(st, won) }, icon(ICONS.play, 15, 0), 'Moments forts') : null,
        h('button', { class: 'btn btn--white btn--sm', type: 'button', onclick: () => { closeVictory(); o.onQuit(); } }, 'Retour à la une')));
    victoryEl = h('div', { class: 'victory' + (p.won ? '' : ' victory--lost'), role: 'dialog', 'aria-label': p.won ? 'Victoire' : 'Partie perdue', style: { '--vc': p.color } },
      h('span', { class: 'victory__rays' }),
      h('div', { class: 'victory__frame' }, victoryInner));
    root.append(victoryEl);
    // Les barres du téléphone vont et viennent sans toujours prévenir : le cadre, lui, change de taille.
    finVue?.disconnect();
    finVue = new ResizeObserver(() => fit());
    finVue.observe(victoryInner.parentElement!);
    renderRematch();
    fit();
    setTheme(p.color);
    if (p.won && !calm()) {
      // Les confettis pleuvent derrière la planche, puis deux gerbes partent des coins.
      const W = root.clientWidth, H = root.clientHeight, pluie = etincelles(W, H, 30, () => 1);
      pluie.el.classList.add('victory__pluie');
      victoryEl.insertBefore(pluie.el, victoryEl.lastElementChild);
      pluie.pluie(90, 5200);
      [[0.08, 380], [0.92, 620], [0.5, 900]].forEach(([x, ms]) => setTimeout(() => { if (victoryEl?.contains(pluie.el)) pluie.confettis(W * x, H * 0.16, 34, { force: 420, ms: 1900 }); else pluie.stop(); }, ms));
    }
  };
  const showEnd = (st: GameState) => {
    const won = watching || teamOf(N, me) === st.winner;
    if (src.initiation) setCoach(won ? 'joie' : 'panique');
    sfx(won ? 'victoire' : 'defaite');
    tap(won ? 'victoire' : 'defaite');
    for (let k = 0; k < 3; k++) setTimeout(() => { if (!disposed) eclats.confettis(110 + k * 70, 170 + (k % 2) * 40, 22, { force: 280, ms: 1500 }); }, k * 220);
    setTimeout(() => showVictory(st, won), 900);
  };

  // Accès de test automatisé (?debug) : réafficher la partie après avoir modifié son état à la main.
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __tocJet: montrerJet, __tocSync: () => { view = src.state; poserPivot(view); syncPawns(view); syncTension(view); render(); } });

  // ---------- Démarrage ----------
  void chargerMot('boum');
  void chargerMot('victoire');
  void charger('coupe');
  // Les réactions peuvent venir des autres à tout moment : leurs images arrivent d'avance, sans gêner la première donne.
  if (!src.initiation) setTimeout(() => { if (!disposed) IMAGES_LANCERS.forEach((n) => void charger(n)); }, 2500);
  // Pliant refermé (il a déjà montré la double page) : on rappelle qu'elle attend, le temps de le lire.
  if (!watching && closedFoldable()) {
    const tip = h('div', { class: 'g-deplie', role: 'status' }, icon('M4 5.500 12 4v16l-8-1.500z M12 4l8 1.500v13L12 20', 18, 2.6), 'Déplie-moi : la double page t’attend');
    stage.append(tip);
    setTimeout(() => tip.remove(), 7000);
  }
  poserPivot(view);
  syncPawns(view);
  syncTension(view);
  music(true);
  renderDiscard();
  render();
  requestAnimationFrame(fit);
  if (view.phase !== 'deal') src.settled();
  // L'app se rouvre pendant le tout premier échange : les questions attendent encore une réponse.
  setTimeout(() => { if (!disposed && !busy) proposerPronos(); }, 900);
  if (src.initiation)
    openSheet(
      billeDe(me, 'joie', 120),
      h('span', { class: 'sheet__title' }, 'Bienvenue à la table !'),
      h('span', { class: 'sheet__text' }, `Tu joues avec ${nameOf(partner(N, me))}, en face de toi, contre deux robots. Le but : faire le tour du plateau avec tes 4 billes et les rentrer dans ta maison avant l’autre équipe.`),
      h('span', { class: 'sheet__text' }, 'Pour cette partie d’initiation, je t’explique chaque carte au moment où elle sert, juste à côté de ta main.'),
      button('C’est parti !', 'primary', closeSheet, { size: 'md', block: true }));

  return {
    el: root,
    cleanup: () => {
      disposed = true;
      sol.stop();
      eclats.stop();
      vol3d.stop();
      tilt3d?.stop();
      music(false);
      closeVictory();
      offRoom?.();
      allowLandscape(false);
      document.documentElement.classList.remove('in-game');
      sizeWatch.disconnect();
      window.removeEventListener('orientationchange', settle);
      screen.orientation?.removeEventListener?.('change', settle);
      if (lastAim !== 'null') src.setAim?.(null);
      document.removeEventListener('pointerdown', closeJournalOutside, true);
      unsub();
      unsubEmote?.();
      jets.stop();
      unsubChat?.();
      vv?.removeEventListener('resize', placeTyping);
      vv?.removeEventListener('scroll', placeTyping);
      window.removeEventListener('scroll', onPageScroll, true);
      document.removeEventListener('pointerdown', closeOutside, true);
      clearTimeout(toastTimer);
      unwatchFold();
      src.leave();
    },
  };
}
