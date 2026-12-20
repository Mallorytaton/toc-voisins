// Les réactions à l'écran. Chacune a sa façon d'arriver (en cloche, ou du ciel), son bruit, son mot, et ce qu'elle fait à la
// bille visée : la tomate et la tarte coulent sur son visage, l'enclume l'aplatit, l'orage la noircit, la couronne reste posée…
// Tout se passe dans le calque de la scène (sous le chat, les feuilles et la page BOUM), sans jamais bloquer un toucher.
// Les objets viennent de blender/lancers.py. Avec les animations réduites, l'écran de partie affiche un simple message.
import type { Lancer } from '../../app/lancers';
import { h } from '../dom';
import { teinter } from '../kit/avatar3d';
import type { Humeur } from '../kit/perso';
import { FEUILLES, type Feuille, charger, film, fondImage } from '../rendus';
import { type Sfx, sfx } from '../sound';
import { burstPath } from './fx';
import './lancers.css';

/** Ce que l'écran de partie prête aux lancers. */
export interface ScenePourLancers {
  /** Le calque où tout se dessine : la scène, quelle que soit la mise en page. */
  hote(): HTMLElement;
  /** Ta place ; -1 sur un écran de table, où tout le monde est visible. */
  moi: number;
  /** Le visage d'un joueur s'il est à l'écran (sur le plateau, ou sur sa fiche). Le tien n'y est pas. */
  visage(s: number): HTMLElement | null;
  /** Ta bille passe la tête au bas du plateau pendant `ms` ; rend son visage et son centre dans la scène. */
  surgir(ms: number): { face: HTMLElement; x: number; y: number };
  /** D'où partent tes lancers : le bouton des réactions. */
  coin(): HTMLElement;
  /** Change l'humeur d'un joueur un moment (`face` : ta bille qui vient de surgir). */
  humeur(s: number, humeur: Humeur, ms: number, face?: HTMLElement): void;
  couleur(s: number): string;
  /** Ça t'arrive à toi : le téléphone le fait sentir. */
  senti(): void;
}

type Vol = Exclude<Lancer, 'main' | 'enclume' | 'orage'>;
/** En vol : sa taille, la durée d'une boucle de sa planche, de combien il tourne sur lui-même, et sa lenteur. */
const VOLS: Record<Vol, { taille: number; boucle: number; tour: number; ms: number }> = {
  tomate: { taille: 44, boucle: 430, tour: 200, ms: 430 },
  neige: { taille: 42, boucle: 420, tour: 160, ms: 400 },
  tarte: { taille: 52, boucle: 900, tour: 340, ms: 480 },
  ballon: { taille: 48, boucle: 380, tour: 70, ms: 520 },
  poulet: { taille: 62, boucle: 520, tour: 540, ms: 560 },
  coeur: { taille: 40, boucle: 820, tour: 0, ms: 720 },
  bouquet: { taille: 60, boucle: 700, tour: 30, ms: 640 },
  couronne: { taille: 50, boucle: 900, tour: 360, ms: 640 },
  reveil: { taille: 52, boucle: 300, tour: 360, ms: 520 },
};
/** Le mot qui claque, sa couleur, et le bruit. */
const EFFETS: Record<Lancer, { mot: string; couleur: string; son: Sfx }> = {
  tomate: { mot: 'Splatch !', couleur: '#ffcf1f', son: 'splatch' },
  neige: { mot: 'Pouf !', couleur: '#e4f6ff', son: 'pouf' },
  tarte: { mot: 'Splotch !', couleur: '#fff1cf', son: 'splatch' },
  ballon: { mot: 'Plouf !', couleur: '#7fe0ff', son: 'plouf' },
  poulet: { mot: 'Couic !', couleur: '#ffcf1f', son: 'couic' },
  enclume: { mot: 'Clonc !', couleur: '#fff', son: 'enclume' },
  orage: { mot: 'Zap !', couleur: '#ffe95c', son: 'zap' },
  reveil: { mot: 'Dring !', couleur: '#ffcf1f', son: 'dring' },
  coeur: { mot: 'Smack !', couleur: '#ff8fc4', son: 'bisou' },
  bouquet: { mot: 'Bravo !', couleur: '#ffcf1f', son: 'tada' },
  couronne: { mot: 'Champion !', couleur: '#ffcf1f', son: 'tada' },
  main: { mot: 'Clap !', couleur: '#fff', son: 'clap' },
};
/** Ce qui reste collé au visage : la planche, sa dernière image, et combien de temps. */
const TACHES: Partial<Record<Lancer, { feuille: Feuille; a?: number; ms: number; reste: number }>> = {
  tomate: { feuille: 'lancer-splat', ms: 1150, reste: 4400 },
  tarte: { feuille: 'lancer-splat-creme', a: 11, ms: 1500, reste: 4600 },
  neige: { feuille: 'lancer-splat-neige', a: 5, ms: 420, reste: 3000 },
  ballon: { feuille: 'lancer-splat-eau', ms: 900, reste: 1700 },
};
const PETALES = ['#f5220c', '#ffcf1f', '#ffffff', '#9b6bff', '#ff7ab8', '#ff9130'];

const dodo = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const fini = (a: Animation) => a.finished.then(() => undefined, () => undefined);
const IMAGE: Partial<Record<Lancer, string>> = { orage: 'lancer-nuage' };
const imageDe = (k: Lancer) => IMAGE[k] ?? 'lancer-' + k;
/** Toutes les images des lancers, pour les charger d'avance. */
export const IMAGES_LANCERS = [...new Set([...Object.keys(EFFETS).map((k) => imageDe(k as Lancer)), ...Object.values(TACHES).map((t) => t.feuille as string)])];

/** La première image d'un objet, en petit (boutons, petits morceaux). */
const premiere = (k: Lancer): Record<string, string> => {
  const nom = imageDe(k), f = nom in FEUILLES ? FEUILLES[nom as Feuille] : null;
  return { backgroundImage: fondImage(nom), backgroundSize: f ? `${f[0] * 100}% ${f[1] * 100}%` : 'contain' };
};
export const vignette = (k: Lancer): HTMLElement => h('i', { class: `jet-vignette jet-vignette--${k}`, 'aria-hidden': 'true', style: premiere(k) });

/** Celui qui reçoit : son visage, son centre et sa taille dans la scène. */
interface Cible { s: number; face: HTMLElement; x: number; y: number; t: number; moi: boolean }
/** Le réveil sonne au-dessus de la tête, bonnet compris (la tienne est plus grande, et la place ne manque pas au-dessus). */
const hautReveil = (c: Cible) => c.t * (c.moi ? 1.02 : 0.74);

export function lancers(o: ScenePourLancers) {
  let parti = false;
  const poses = new Set<HTMLElement>();
  const poser = <T extends HTMLElement>(el: T): T => { poses.add(el); o.hote().append(el); return el; };
  const oter = (el: HTMLElement) => { poses.delete(el); el.remove(); };
  /** Joue une animation sur un élément posé, puis le retire. */
  const passage = (el: HTMLElement, images: Keyframe[], opt: KeyframeAnimationOptions) => fini(poser(el).animate(images, { fill: 'forwards', ...opt })).then(() => oter(el));

  const echelle = () => { const H = o.hote(); return H.getBoundingClientRect().width / (H.offsetWidth || 1) || 1; };
  /** Le centre d'un élément, dans le repère de la scène (qui est mise à l'échelle de l'écran). */
  const centre = (el: HTMLElement): [number, number] => {
    const a = o.hote().getBoundingClientRect(), b = el.getBoundingClientRect(), k = echelle();
    return [(b.left + b.width / 2 - a.left) / k, (b.top + b.height / 2 - a.top) / k];
  };
  const visible = (el: HTMLElement | null): el is HTMLElement => !!el && el.getBoundingClientRect().width > 0;
  const viser = (s: number, ms: number): Cible | null => {
    if (s === o.moi) { const q = o.surgir(ms); return { s, ...q, t: q.face.offsetWidth || 62, moi: true }; }
    const face = o.visage(s);
    if (!visible(face)) return null;
    const [x, y] = centre(face);
    return { s, face, x, y, t: face.getBoundingClientRect().width / echelle(), moi: false };
  };
  const humeur = (c: Cible, hu: Humeur, ms: number) => { if (!parti) o.humeur(c.s, hu, ms, c.moi ? c.face : undefined); };
  /** D'abord un choc, puis ce qu'il en pense. */
  const humeurs = (c: Cible, choc: Humeur, ms: number, apres: Humeur) => { humeur(c, choc, ms + 60); setTimeout(() => humeur(c, apres, 2600), ms); };

  // ---------- Les gestes communs ----------
  /** Un mot de BD qui claque, puis s'envole ; jamais coupé par le bord de l'écran. */
  const mot = (k: Lancer, x: number, y: number) => {
    const { mot: t, couleur } = EFFETS[k], el = poser(h('span', { class: 'jet-mot', style: { left: x, top: y, color: couleur } }, t));
    const l = el.offsetWidth / 2 + 6, W = o.hote().offsetWidth;
    el.style.left = Math.max(l, Math.min(W - l, x)) + 'px';
    void passage(el, [
      { transform: 'translate(-50%, -50%) rotate(-7deg) scale(.2)', opacity: 0 },
      { transform: 'translate(-50%, -50%) rotate(-7deg) scale(1.25)', opacity: 1, offset: 0.16 },
      { transform: 'translate(-50%, -50%) rotate(-7deg) scale(1)', opacity: 1, offset: 0.26 },
      { transform: 'translate(-50%, -54%) rotate(-7deg) scale(1)', opacity: 1, offset: 0.78 },
      { transform: 'translate(-50%, -110%) rotate(-4deg) scale(.9)', opacity: 0 },
    ], { duration: 1150, easing: 'ease-out' });
  };
  /** Le mot se pose du côté où il y a la place : sous un perso du fond, au-dessus des autres. */
  const motSur = (k: Lancer, c: Cible, ciel = false) => mot(k, c.x, c.y < 130 || ciel ? c.y + c.t * 0.82 : c.y - c.t * 0.84);
  /** Celui qui lance prend son élan, puis se détend vers sa cible. */
  const elan = (face: HTMLElement | null, dx: number, dy: number) => {
    const d = Math.hypot(dx, dy) || 1, [ux, uy] = [dx / d, dy / d];
    face?.animate([{ translate: '0 0' }, { translate: `${-7 * ux}px ${-7 * uy}px`, offset: 0.45 }, { translate: `${9 * ux}px ${9 * uy}px`, offset: 0.7 }, { translate: '0 0' }], { duration: 420, easing: 'ease-in-out' });
  };
  const recul = (c: Cible, dx: number, dy: number, f = 9) => c.face.animate([{ translate: '0 0' }, { translate: `${f * dx}px ${f * dy}px`, offset: 0.2 }, { translate: `${-0.45 * f * dx}px ${-0.45 * f * dy}px`, offset: 0.5 }, { translate: '0 0' }], { duration: 420, easing: 'ease-out' });
  const rebond = (c: Cible) => c.face.animate([{ scale: 1 }, { scale: 1.18, offset: 0.3 }, { scale: 0.96, offset: 0.6 }, { scale: 1 }], { duration: 460, easing: 'ease-out' });
  /** Aplati comme une crêpe, puis il se regonfle. */
  const aplatir = (c: Cible, ms: number, force = 0.42) => {
    c.face.style.transformOrigin = '50% 92%';
    void fini(c.face.animate([
      { scale: '1 1', easing: 'ease-in' }, { scale: `${1.5 - force * 0.35} ${force}`, offset: 0.08 }, { scale: `${1.42 - force * 0.35} ${force + 0.05}`, offset: 0.62, easing: 'cubic-bezier(.3, 1.6, .5, 1)' },
      { scale: '.9 1.16', offset: 0.78 }, { scale: '1.05 .95', offset: 0.9 }, { scale: '1 1' },
    ], { duration: ms })).then(() => { c.face.style.transformOrigin = ''; });
  };
  /** Des petits morceaux qui partent en gerbe. faire(i) : le morceau, centré sur la cible. */
  const gerbe = (c: Cible, n: number, r: number, faire: (i: number, taille: number) => HTMLElement, chute = -26) => {
    for (let i = 0; i < n; i++) {
      const q = -Math.PI / 2 + (i - (n - 1) / 2) * (3 / n), l = r + (i % 3) * 13, t = 13 + (i % 4) * 4, el = faire(i, t);
      Object.assign(el.style, { left: `${c.x - t / 2}px`, top: `${c.y - t / 2}px`, width: `${t}px`, height: `${t}px` });
      void passage(el, [
        { transform: 'scale(.3)', opacity: 1 },
        { transform: `translate(${Math.cos(q) * l}px, ${Math.sin(q) * l}px) rotate(${(i - n / 2) * 30}deg) scale(1.1)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${Math.cos(q) * l * 1.2}px, ${Math.sin(q) * l * 1.15 + chute}px) rotate(${(i - n / 2) * 70}deg) scale(.7)`, opacity: 0 },
      ], { duration: 950 + (i % 3) * 160, easing: 'ease-out' });
    }
  };
  /** Ce qui reste sur le visage : ça suit le perso, ça coule, puis ça s'efface. */
  const coller = (c: Cible, el: HTMLElement, S: number, haut: number, reste: number, sortie: Keyframe = { opacity: 0, translate: '0 9px' }) => {
    c.face.querySelectorAll(':scope > .jet-tache').forEach((n) => n.remove());
    const t = c.face.offsetWidth || 44, tache = h('span', { class: 'jet-tache', style: { width: S, height: S, left: t / 2 - S / 2, top: haut } }, el);
    c.face.append(tache);
    setTimeout(() => { void fini(tache.animate([{ opacity: 1, translate: '0 0' }, sortie], { duration: 600, fill: 'forwards' })).then(() => tache.remove()); }, reste);
    return tache;
  };
  const tacher = (c: Cible, k: Lancer) => {
    const q = TACHES[k]!, t = c.face.offsetWidth || 44, S = t * 0.94;
    coller(c, film(q.feuille, S, { ms: q.ms, garde: true, a: q.a }), S, t * 0.23 - S * 0.345, q.reste);
  };

  /** Le vol : une cloche, l'objet grossit en passant au-dessus de la table, son ombre file tout droit. */
  const voler = async (k: Vol, [x0, y0]: [number, number], [x1, y1]: [number, number]) => {
    const { taille, boucle, tour, ms } = VOLS[k], dist = Math.hypot(x1 - x0, y1 - y0), duree = ms + dist * 0.65, N = 22;
    const haut = Math.min(34 + dist * 0.2, Math.max(20, (y0 + y1) / 2 - 24)), sens = x1 < x0 ? -1 : 1;
    const objet = poser(h('div', { class: 'jet' }, film(imageDe(k) as Feuille, taille, { ms: boucle, boucle: true, style: { left: -taille / 2, top: -taille / 2 } })));
    const pas = (f: (u: number) => Keyframe) => Array.from({ length: N + 1 }, (_, i) => f(i / N));
    void passage(h('i', { class: 'jet-ombre' }), pas((u) => ({ transform: `translate(${x0 + (x1 - x0) * u}px, ${y0 + (y1 - y0) * u + 12}px) scale(${1 - 0.45 * Math.sin(Math.PI * u)})`, opacity: 0.28 * Math.min(1, 5 * u, 5 * (1 - u)) })), { duration: duree });
    await fini(objet.animate(pas((u) => {
      // Le cœur se dandine ; le reste tourne et file droit.
      const bal = k === 'coeur' ? Math.sin(u * Math.PI * 3) * 13 * (1 - u) : 0, x = x0 + (x1 - x0) * u + bal, y = y0 + (y1 - y0) * u - haut * 4 * u * (1 - u);
      return { transform: `translate(${x}px, ${y}px) rotate(${k === 'coeur' ? bal : sens * tour * u}deg) scale(${0.65 + 0.35 * Math.min(1, u * 4) + 0.55 * Math.sin(Math.PI * u)})` };
    }), { duration: duree, fill: 'forwards' }));
    oter(objet);
  };

  // ---------- Ce que chacun fait en arrivant ----------
  const arrivee: Record<Vol, (c: Cible, dx: number, dy: number) => void | Promise<void>> = {
    tomate: (c, dx, dy) => { tacher(c, 'tomate'); humeurs(c, 'ko', 700, 'furieux'); recul(c, dx, dy); },
    neige: (c, dx, dy) => {
      tacher(c, 'neige'); humeurs(c, 'ko', 600, 'panique'); recul(c, dx, dy);
      gerbe(c, 9, 26, () => h('i', { class: 'jet-flocon' }), 22);
    },
    tarte: (c, dx, dy) => {
      tacher(c, 'tarte'); humeurs(c, 'ko', 900, 'furieux'); recul(c, dx, dy);
      // Le moule reste collé un instant, puis glisse et tombe.
      const T = 46;
      void passage(h('i', { class: 'jet-image', style: { ...premiere('tarte'), width: T, height: T, left: c.x - T / 2, top: c.y - T * 0.62 } }), [
        { transform: 'rotate(10deg) scale(1.05)', opacity: 1 }, { transform: 'translateY(4px) rotate(12deg)', opacity: 1, offset: 0.35, easing: 'ease-in' }, { transform: 'translateY(74px) rotate(50deg) scale(.8)', opacity: 0 },
      ], { duration: 900 });
    },
    ballon: (c, dx, dy) => {
      tacher(c, 'ballon'); humeurs(c, 'panique', 800, 'furieux'); recul(c, dx, dy);
      gerbe(c, 11, 32, () => h('i', { class: 'jet-goutte' }), 34);
    },
    poulet: (c, dx, dy) => {
      humeurs(c, 'ko', 800, 'furieux'); aplatir(c, 620, 0.72); recul(c, dx, dy, 6);
      // Il rebondit sur la tête et repart en tournoyant.
      const T = 60, s = dx < 0 ? 1 : -1;
      void passage(h('i', { class: 'jet-image', style: { ...premiere('poulet'), width: T, height: T, left: c.x - T / 2, top: c.y - T / 2 } }), [
        { transform: 'scale(1.1, .6)', easing: 'ease-out' }, { transform: `translate(${s * 26}px, -58px) rotate(${s * 200}deg)`, opacity: 1, offset: 0.42, easing: 'ease-in' }, { transform: `translate(${s * 58}px, 66px) rotate(${s * 460}deg) scale(.85)`, opacity: 0 },
      ], { duration: 1050 });
    },
    coeur: (c) => {
      humeur(c, 'joie', 2600); rebond(c);
      gerbe(c, 8, 30, () => h('i', { class: 'jet-petit', style: premiere('coeur') }));
    },
    bouquet: (c) => {
      humeur(c, 'joie', 3200); rebond(c);
      gerbe(c, 14, 30, (i) => h('i', { class: 'jet-petale', style: { background: PETALES[i % PETALES.length] } }), 30);
      // Le bouquet reste dans ses bras, le temps d'être admiré.
      const t = c.face.offsetWidth || 44, S = t * 0.74;
      coller(c, film('lancer-bouquet', S, { ms: 1500, boucle: true }), S, t * 0.5, 3000, { opacity: 0, translate: '0 12px' });
    },
    couronne: (c) => {
      humeur(c, 'joie', 4200); rebond(c);
      const t = c.face.offsetWidth || 44, S = t * 0.72;
      coller(c, film('lancer-couronne', S, { ms: 2200, boucle: true }), S, -S * 0.38, 4200, { opacity: 0, translate: '0 -16px' })
        .animate([{ translate: '0 -12px' }, { translate: '0 3px', offset: 0.4 }, { translate: '0 -4px', offset: 0.65 }, { translate: '0 0' }], { duration: 460, easing: 'ease-out' });
      gerbe(c, 7, 30, () => h('i', { class: 'jet-eclat' }));
    },
    reveil: async (c) => {
      // Il sonne juste au-dessus de la tête, jusqu'à ce que tout le monde ait entendu.
      const T = 54, x = c.x, y = c.y - hautReveil(c);
      humeurs(c, 'panique', 1500, 'concentre');
      for (let i = 0; i < 4; i++) setTimeout(() => { if (!parti) void passage(h('i', { class: 'jet-onde', style: { left: x, top: y } }), [{ transform: 'scale(.4)', opacity: 0.95 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 620, easing: 'ease-out' }); }, i * 320);
      c.face.animate([{ translate: '0 0' }, { translate: '0 -7px' }, { translate: '0 0' }], { duration: 200, iterations: 6, easing: 'ease-in-out' });
      await passage(h('div', { class: 'jet' }, film('lancer-reveil', T, { ms: 260, boucle: true, style: { left: -T / 2, top: -T / 2 } })), [
        { transform: `translate(${x}px, ${y}px) scale(1.15)`, opacity: 1 }, { transform: `translate(${x}px, ${y - 3}px)`, opacity: 1, offset: 0.1 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: 0.88 }, { transform: `translate(${x}px, ${y - 20}px) scale(.3)`, opacity: 0 },
      ], { duration: 1550 });
    },
  };
  const jeter = async (k: Vol, de: number, vers: number): Promise<boolean> => {
    const lanceur = de === o.moi ? null : o.visage(de), depart = de === o.moi ? o.coin() : lanceur;
    if (!visible(depart)) return false;
    const c = viser(vers, k === 'couronne' ? 5600 : k === 'bouquet' ? 4600 : 3900);
    if (!c) return false;
    const a = centre(depart), dist = Math.hypot(c.x - a[0], c.y - a[1]) || 1, farce = !['coeur', 'bouquet', 'couronne'].includes(k);
    elan(lanceur, c.x - a[0], c.y - a[1]);
    if (lanceur) o.humeur(de, farce ? 'malin' : 'joie', 2600);
    // Ta bille a le temps de passer la tête avant de voir ce qui arrive.
    await dodo(c.moi ? 330 : 190);
    if (parti) return true;
    sfx('lance');
    if (farce) humeur(c, 'panique', 2000);
    await voler(k, a, k === 'reveil' ? [c.x, c.y - hautReveil(c)] : k === 'couronne' ? [c.x, c.y - c.t * 0.3] : [c.x, c.y]);
    if (parti) return true;
    sfx(EFFETS[k].son);
    motSur(k, c, k === 'reveil');
    if (c.moi) o.senti();
    await arrivee[k](c, (c.x - a[0]) / dist, (c.y - a[1]) / dist);
    return true;
  };

  /** L'enclume : une ombre grandit, un sifflement, et tout s'aplatit. */
  const enclume = async (de: number, vers: number): Promise<boolean> => {
    const c = viser(vers, 4200);
    if (!c) return false;
    const T = 70 * Math.max(0.8, Math.min(1.1, c.t / 58)), sol = c.y - c.t * 0.1;
    if (de !== o.moi) o.humeur(de, 'malin', 2600);
    if (c.moi) await dodo(300);
    sfx('siffle');
    humeur(c, 'panique', 1500);
    void passage(h('i', { class: 'jet-ombre jet-ombre--large', style: { left: c.x, top: c.y + c.t * 0.42 } }), [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.5)', opacity: 0.42, offset: 0.85 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 760 });
    await dodo(360);
    if (parti) return true;
    const el = poser(h('i', { class: 'jet-image', style: { ...premiere('enclume'), width: T, height: T, left: c.x - T / 2, top: sol - T } }));
    await fini(el.animate([{ transform: 'translateY(-260px) rotate(-9deg)', opacity: 0 }, { transform: 'translateY(-200px) rotate(-8deg)', opacity: 1, offset: 0.2 }, { transform: 'translateY(0) rotate(0deg)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.6, 0, 1, .7)', fill: 'forwards' }));
    if (parti) return true;
    sfx('enclume');
    if (c.moi) o.senti();
    aplatir(c, 1500, 0.4);
    humeurs(c, 'ko', 1500, 'furieux');
    motSur('enclume', c, true);
    gerbe(c, 7, 34, () => h('i', { class: 'jet-eclat' }));
    // Elle suit la tête qui s'écrase, reste là un instant, puis bascule.
    const s = c.x > o.hote().offsetWidth / 2 ? -1 : 1;
    await fini(el.animate([
      { transform: 'none', opacity: 1 }, { transform: `translateY(${c.t * 0.36}px)`, opacity: 1, offset: 0.06 }, { transform: `translateY(${c.t * 0.3}px)`, opacity: 1, offset: 0.1 }, { transform: `translateY(${c.t * 0.34}px)`, opacity: 1, offset: 0.14 },
      { transform: `translateY(${c.t * 0.34}px)`, opacity: 1, offset: 0.6, easing: 'ease-in' }, { transform: `translate(${s * 46}px, ${c.t * 0.2}px) rotate(${s * 60}deg)`, opacity: 1, offset: 0.82 }, { transform: `translate(${s * 62}px, ${c.t * 1.2}px) rotate(${s * 105}deg) scale(.8)`, opacity: 0 },
    ], { duration: 1450, fill: 'forwards' }));
    oter(el);
    return true;
  };

  /** L'orage : le nuage gonfle, gronde, et foudroie deux fois. */
  const orage = async (de: number, vers: number): Promise<boolean> => {
    const c = viser(vers, 4600);
    if (!c) return false;
    const T = 82 * Math.max(0.8, Math.min(1.1, c.t / 58)), y = c.y - c.t * 0.82;
    if (de !== o.moi) o.humeur(de, 'malin', 2600);
    if (c.moi) await dodo(300);
    sfx('gronde');
    humeur(c, 'panique', 1600);
    const nuage = passage(h('i', { class: 'jet-image jet-nuage', style: { ...premiere('orage'), width: T, height: T, left: c.x - T / 2, top: y - T / 2 } }), [
      { transform: 'translateX(-40px) scale(.1)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.14 }, { transform: 'scale(1)', opacity: 1, offset: 0.2 }, { transform: 'translate(2px, -2px) scale(1.03)', opacity: 1, offset: 0.5 },
      { transform: 'translate(-2px, 0) scale(1)', opacity: 1, offset: 0.82 }, { transform: 'translate(30px, -10px) scale(.2)', opacity: 0 },
    ], { duration: 2300 });
    for (const [ms, dx, miroir] of [[620, 3, 1], [430, -5, -1]] as const) {
      await dodo(ms);
      if (parti) return true;
      sfx('zap');
      const H = c.t * 0.98;
      void passage(h('i', { class: 'jet-eclair', style: { left: c.x + dx - H * 0.3, top: y + T * 0.16, width: H * 0.6, height: H } }, h('i')), [{ transform: `scale(${miroir}, .2)`, opacity: 1 }, { transform: `scale(${miroir}, 1.05)`, opacity: 1, offset: 0.18 }, { transform: `scale(${miroir}, 1)`, opacity: 1, offset: 0.7 }, { transform: `scale(${miroir}, 1)`, opacity: 0 }], { duration: 340 });
      c.face.animate([{ translate: '0 0' }, { translate: '-4px 1px' }, { translate: '4px -2px' }, { translate: '-3px 0' }, { translate: '0 0' }], { duration: 260 });
      if (c.moi) o.senti();
      if (miroir === 1) {
        motSur('orage', c, true);
        humeurs(c, 'ko', 1300, 'furieux');
        // Grillé : il reste noir de suie un moment.
        c.face.animate([{ filter: 'none' }, { filter: 'brightness(2.2)', offset: 0.03 }, { filter: 'brightness(.26) saturate(.3)', offset: 0.1 }, { filter: 'brightness(.3) saturate(.35)', offset: 0.72 }, { filter: 'none' }], { duration: 2600 });
      }
    }
    await nuage;
    return true;
  };

  /** Deux mains, aux couleurs des deux joueurs, qui se rejoignent au milieu de la table. */
  const taper = async (de: number, vers: number): Promise<boolean> => {
    const A = de === o.moi ? o.coin() : o.visage(de), B = vers === o.moi ? o.coin() : o.visage(vers);
    const modele = await charger('lancer-main');
    if (!visible(A) || !visible(B) || !modele) return false;
    const pa = centre(A), pb = centre(B), T = 66;
    // Ta main part de ton coin, mais tu es assis au milieu : elles se rejoignent en face de toi.
    const place = (s: number, q: [number, number]) => (s === o.moi ? o.hote().offsetWidth / 2 : q[0]);
    const M = [(place(de, pa) + place(vers, pb)) / 2, (pa[1] + pb[1]) / 2];
    // La plus à gauche reste à gauche : les mains ne se croisent pas en route.
    const gauche = pa[0] <= pb[0];
    const main = (s: number, [x, y]: [number, number], aGauche: boolean) => {
      const c = aGauche ? 1 : -1, pose = (px: number, py: number, r: number, k: number) => `translate(${px - T / 2}px, ${py - T / 2}px) scaleX(${-c}) rotate(${r}deg) scale(${k})`;
      const el = h('div', { class: 'jet jet--main', style: { width: T, height: T } }, teinter(modele, o.couleur(s))), mx = M[0] - c * 21, my = M[1];
      return { el, fin: passage(el, [
        { transform: pose(x, y, 0, 0.35), opacity: 0 },
        { transform: pose(x + (mx - x) * 0.3 - c * 22, y + (my - y) * 0.3, 26, 0.95), opacity: 1, offset: 0.2, easing: 'ease-in-out' },
        { transform: pose(mx - c * 46, my + (y - my) * 0.18, 34, 1), opacity: 1, offset: 0.4, easing: 'cubic-bezier(.6, 0, 1, .6)' },
        { transform: pose(mx, my, -6, 1.12), opacity: 1, offset: 0.5, easing: 'cubic-bezier(0, .5, .4, 1)' },
        { transform: pose(mx - c * 15, my - 5, 10, 1.04), opacity: 1, offset: 0.62, easing: 'ease-in-out' },
        { transform: pose(mx - c * 18, my - 6, 8, 1.02), opacity: 1, offset: 0.82, easing: 'ease-in' },
        { transform: pose(mx - c * 34, my - 30, 22, 0.6), opacity: 0 },
      ], { duration: 1500 }) };
    };
    for (const s of [de, vers]) if (s !== o.moi) o.humeur(s, 'joie', 2600);
    sfx('lance');
    const mains = [main(de, pa, gauche), main(vers, pb, !gauche)];
    await dodo(745);
    if (parti) return true;
    sfx('clap');
    const etoile = h('div', { class: 'jet-etoile', style: { left: M[0], top: M[1] - 8 } }, h('i', { style: { clipPath: burstPath(13, 50, 34, 4) } }), h('i', { style: { clipPath: burstPath(13, 50, 34, 4) } }));
    void passage(etoile, [{ transform: 'scale(.2) rotate(-20deg)', opacity: 1 }, { transform: 'scale(1.12) rotate(4deg)', opacity: 1, offset: 0.25 }, { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.7 }, { transform: 'scale(.4) rotate(14deg)', opacity: 0 }], { duration: 720, easing: 'ease-out' });
    mot('main', M[0], M[1] - 62);
    if (de === o.moi || vers === o.moi) o.senti();
    await Promise.all(mains.map((m) => m.fin));
    return true;
  };

  return {
    /** Joue un lancer ; faux si l'un des deux n'est pas à l'écran (l'écran de partie affiche alors un message). */
    jouer: async (de: number, k: Lancer, vers: number): Promise<boolean> => {
      // Ses images d'abord : sans elles, un message vaut mieux qu'un objet invisible.
      const noms = [imageDe(k), TACHES[k]?.feuille].filter((n): n is string => !!n);
      if (!(await Promise.all(noms.map(charger))).every(Boolean)) return false;
      return k === 'main' ? taper(de, vers) : k === 'enclume' ? enclume(de, vers) : k === 'orage' ? orage(de, vers) : jeter(k, de, vers);
    },
    stop() {
      parti = true;
      for (const el of poses) el.remove();
      poses.clear();
    },
  };
}
