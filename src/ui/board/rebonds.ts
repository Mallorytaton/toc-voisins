// Les mises en scène des cartes Rebondissement : l'annonce de la carte, puis ce qu'elle fait au plateau. Les volumes (rocher,
// drapeau, boomerang, cape) viennent de Blender (blender/rebond.py). Rien ici ne change la partie : src/engine/rebond.ts décide.
import { type CarteRebond, FAMILLE, NOM_REBOND } from '../../engine';
import { h } from '../dom';
import { cardBack } from '../kit/kit';
import { carteRebond, dosRebond, familleDe } from '../kit/rebond';
import { anime, film, fondImage } from '../rendus';
import { sfx } from '../sound';
import type { Etincelles } from './etincelles';
import { type Fx, burstPath } from './fx';

type Pt = [number, number];
/** Ce que l'écran de jeu prête aux mises en scène. Les points sont dans le repère du plateau (360 × 360). */
export interface Table {
  /** Le calque de la scène (393 × 750), par-dessus le plateau */
  scene(): HTMLElement;
  /** Le plateau, qu'on secoue ; `dessus` : le calque des effets posé sur lui ; `billes` : celui des billes debout */
  board: HTMLElement;
  dessus: HTMLElement;
  billes: HTMLElement;
  sol: Etincelles;
  eclats: Etincelles;
  fx(it: Fx): void;
  calm(): boolean;
  /** Pliants : la case du plateau dans la scène (gauche, haut, droite, bas) ; null sur téléphone */
  cadre(): [number, number, number, number] | null;
}
/** Le haut de l'annonce dans la scène. */
const HAUT = 56;
export const secousse = (t: Table, forte = true) => {
  t.board.classList.remove('board--shake', 'board--fremit');
  void t.board.offsetWidth;
  t.board.classList.add(forte ? 'board--shake' : 'board--fremit');
};
const dodo = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * Joue une animation et rend la main quand elle est finie. Jamais plus tard que prévu : en arrière-plan, le navigateur ne la
 * fait plus avancer, et la partie ne doit pas l'attendre.
 */
export const jouer = (el: HTMLElement | undefined | null, k: Keyframe[], o: KeyframeAnimationOptions): Promise<unknown> => {
  const a = el?.animate?.(k, { fill: 'both', ...o });
  return a ? Promise.race([a.finished.catch(() => undefined), dodo(Number(o.duration) + (o.delay ?? 0) + 150)]) : Promise.resolve();
};

// ---------- L'annonce : la carte surgit, se retourne, se lit, puis file faire son effet ----------
export interface Annonce {
  c: CarteRebond;
  /** Le perso de celui qui joue, et ce qu'on lit à côté de lui (« Mimi joue ») */
  qui?: HTMLElement;
  mot: string;
  /** D'où elle part et où elle disparaît (repère de la scène) */
  de: Pt;
  vers?: Pt;
  /** Temps de lecture (ms) */
  lire: number;
  /** On vient de la piocher : elle finit petite, à sa place près de la main, sans s'effacer */
  range?: boolean;
}
export async function annoncer(t: Table, a: Annonce): Promise<void> {
  const f = familleDe(a.c), W = 194, bleu = FAMILLE[a.c] === 'chambard' && !a.range, CX = 196, CY = 186;
  let passe: () => void = () => undefined;
  const touche = new Promise<void>((r) => { passe = r; });
  const pointes = burstPath(17, 50, 37);
  const voile = h('i', { class: 'rb-annonce__voile' });
  const eclat = h('div', { class: 'rb-annonce__eclat', 'aria-hidden': 'true' },
    h('i', { style: { clipPath: pointes } }), h('i', { style: { clipPath: pointes, background: f.fond } }), h('i', { style: { clipPath: burstPath(13, 50, 33, 9) } }));
  const face = carteRebond(a.c, W), dos = dosRebond(W);
  const tour = h('div', { class: 'rb-annonce__tour' }, face, dos);
  const vol = h('div', { class: 'rb-annonce__vol', style: { left: CX - W / 2, top: CY - W * 0.81, width: W, height: W * 1.62 } }, tour);
  const qui = h('div', { class: 'rb-annonce__qui' }, a.qui ?? null, h('span', null, a.mot));
  const bandeau = bleu ? h('div', { class: 'rb-annonce__bandeau', 'aria-hidden': 'true' }, h('span', null, NOM_REBOND[a.c] + ' !')) : null;
  const el = h('div', { class: 'rb-annonce', role: 'status', 'aria-label': `${a.mot} ${NOM_REBOND[a.c]}`, onclick: () => passe() }, voile, eclat, vol, qui, bandeau);
  // Sur un pliant, la case est moins haute que la scène du téléphone : toute l'annonce rapetisse autour de son milieu.
  const c = t.cadre(), k = c ? Math.min(1, (c[3] - c[1]) / 384) : 1, OY = c ? (c[1] + c[3]) / 2 - HAUT : 0;
  if (c) { el.style.transformOrigin = `${CX}px ${CY}px`; el.style.translate = `0 ${OY - CY}px`; el.style.scale = k.toFixed(3); }
  /** Un point de la scène, vu depuis le milieu de la carte. */
  const depuis = ([x, y]: Pt): Pt => [(x - CX) / k, (y - HAUT - (c ? OY : CY)) / k];
  t.scene().append(el);
  sfx('rebond');
  if (t.calm()) {
    await Promise.race([touche, dodo(a.lire + 500)]);
    el.remove();
    return;
  }
  const [x0, y0] = depuis(a.de);
  void jouer(voile, [{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  void jouer(eclat, [{ transform: 'scale(0) rotate(-70deg)' }, { transform: 'scale(1.12) rotate(7deg)', offset: 0.7 }, { transform: 'scale(1) rotate(0deg)' }], { duration: 480, delay: 170, easing: 'cubic-bezier(.2,.8,.3,1)' });
  void jouer(qui, [{ transform: 'translateX(-150px) rotate(-9deg)', opacity: 0 }, { transform: 'translateX(8px) rotate(-2deg)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: 330, easing: 'ease-out' });
  if (bandeau) void jouer(bandeau, [{ clipPath: 'inset(-30px 100% -30px 0)' }, { clipPath: 'inset(-30px 0 -30px 0)' }], { duration: 380, delay: 560, easing: 'cubic-bezier(.65,0,.35,1)' });
  // Elle se retourne en vol. La face visible est choisie ici, d'après l'angle : Safari ne cache pas toujours le revers d'une carte.
  void anime(640, (u) => {
    const v = 1 - (1 - u) ** 2.6, w = Math.min(1, v / 0.9), fin = Math.max(0, (v - 0.9) / 0.1);
    const y = fin ? 14 * (1 - fin) : -540 + 554 * w, z = fin ? 2 - 4.5 * fin : -14 + 16 * w, devant = Math.cos((y * Math.PI) / 180) > 0;
    tour.style.transform = `rotateY(${y.toFixed(1)}deg) rotateZ(${z.toFixed(1)}deg)`;
    face.style.visibility = devant ? 'visible' : 'hidden';
    dos.style.visibility = devant ? 'hidden' : 'visible';
  });
  await jouer(vol, [{ transform: `translate(${x0}px,${y0}px) scale(.16)` }, { transform: 'translate(0,-12px) scale(1.08)', offset: 0.74 }, { transform: 'none' }], { duration: 640, easing: 'cubic-bezier(.25,.75,.3,1)' });
  await Promise.race([touche, dodo(a.lire)]);
  // Elle repart : vers la bille, le plateau, ou sa place près de la main.
  const [x1, y1] = a.vers ? depuis(a.vers) : [0, 30];
  for (const x of [voile, eclat, qui, bandeau]) void jouer(x, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
  await jouer(vol, [{ transform: 'none', opacity: 1 }, { transform: 'translate(0,-8px) scale(1.06) rotate(-4deg)', opacity: 1, offset: 0.2 },
    { transform: `translate(${x1}px,${y1}px) scale(${a.range ? 0.28 : 0.06}) rotate(${a.range ? 8 : 200}deg)`, opacity: a.range ? 1 : 0.4 }], { duration: a.range ? 420 : 340, easing: 'cubic-bezier(.5,0,.7,.4)' });
  el.remove();
}

// ---------- Cape de héros ----------
/** L'étoffe tombe du ciel en tournoyant et s'enroule autour de la bille. */
export async function capeTombe(t: Table, x: number, y: number) {
  sfx('cape');
  if (!t.calm()) {
    const el = film('rebond-cape-film', 120, { ms: 520, boucle: true, style: { left: x - 60, top: y - 60 } });
    t.dessus.append(el);
    await jouer(el, [{ transform: 'translate(46px,-190px) rotate(-50deg) scale(1.25)', opacity: 0 }, { transform: 'translate(34px,-120px) rotate(24deg) scale(1.15)', opacity: 1, offset: 0.3 },
      { transform: 'translate(-14px,-46px) rotate(-16deg) scale(.8)', offset: 0.65 }, { transform: 'translate(0,0) rotate(0deg) scale(.34)' }], { duration: 620, easing: 'ease-in-out' });
    el.remove();
  }
  t.sol.onde(x, y, '#ffffff', 46, 560);
  setTimeout(() => t.sol.onde(x, y, '#6fa0ff', 70, 640), 110);
  t.eclats.etoiles(x, y - 4, 9, { force: 130, ms: 850 });
  t.fx({ kind: 'float', x, y: y - 16, c: '#ffcf1f', t: 'INTOUCHABLE !', fs: 21, ms: 1300 });
}
/** Elle s'envole quand son tour est passé. */
export async function capePart(t: Table, x: number, y: number) {
  if (t.calm()) return;
  const el = film('rebond-cape-film', 44, { ms: 520, boucle: true, style: { left: x - 22, top: y - 24 } });
  t.dessus.append(el);
  await jouer(el, [{ transform: 'none', opacity: 1 }, { transform: 'translate(26px,-46px) rotate(22deg) scale(1.1)', opacity: 1, offset: 0.5 }, { transform: 'translate(-12px,-110px) rotate(-18deg) scale(.7)', opacity: 0 }], { duration: 780, easing: 'ease-in' });
  el.remove();
}

// ---------- Barrage ----------
const ROC = 58;
const image = (de: number, a: number, ms: number) => film('rebond-rocher-film', ROC, { ms, de, a, garde: true, style: { transformOrigin: '50% 70%' } });
/** Le rocher posé sur une case : le milieu bas de son image est sur le trou. */
export const placerRoc = (el: HTMLElement, x: number, y: number, k: number) => {
  el.style.left = `${(x - ROC / 2).toFixed(1)}px`;
  el.style.top = `${(y - ROC * 0.7).toFixed(1)}px`;
  el.style.scale = k.toFixed(3);
  el.style.zIndex = String(Math.round(y) + 2);
};
export const rocher = () => image(0, 0, 1);
export async function rocTombe(t: Table, x: number, y: number, k: number) {
  sfx('roc');
  if (!t.calm()) {
    const el = rocher(), ombre = h('i', { class: 'rb-ombre', style: { left: x - 22, top: y - 12 } });
    t.billes.append(ombre, el);
    placerRoc(el, x, y, k);
    el.style.zIndex = '1050';
    void jouer(ombre, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 0.5 }], { duration: 370, easing: 'ease-in' });
    await jouer(el, [{ transform: 'translateY(-330px) rotate(-38deg) scale(1.5)' }, { transform: 'translateY(0) rotate(0deg) scale(1)' }], { duration: 370, easing: 'cubic-bezier(.5,0,.9,.5)' });
    ombre.remove();
    el.remove();
    const tasse = image(1, 3, 260);
    t.billes.append(tasse);
    placerRoc(tasse, x, y, k);
    setTimeout(() => tasse.remove(), 270);
  }
  secousse(t);
  t.sol.onde(x, y, '#cfc8e6', 84, 560);
  t.sol.poussiere(x, y + 4, 120, 560);
  t.sol.poussiere(x - 20, y + 2, 70, 480);
  t.sol.poussiere(x + 20, y + 2, 70, 480);
  t.eclats.traits(x, y - 6, 12, 26, 74, '#fff', 340);
  t.fx({ kind: 'sticker', x: Math.min(288, Math.max(72, x)), y: Math.max(40, y - 46), t: 'BONK !', ms: 1100 });
  await dodo(t.calm() ? 0 : 255);
}
export async function rocCede(t: Table, x: number, y: number, k: number) {
  if (t.calm()) return;
  sfx('eboule');
  const el = image(4, 15, 640);
  t.billes.append(el);
  placerRoc(el, x, y, k);
  t.sol.poussiere(x, y, 90, 560);
  setTimeout(() => t.sol.poussiere(x + 8, y + 3, 64, 460), 160);
  await dodo(650);
  el.remove();
}

// ---------- Trêve ----------
const DRAPEAU = 56;
export const drapeau = () => film('rebond-drapeau-film', DRAPEAU, { ms: 1100, boucle: true });
/** Le pied du mât est sur le point donné. */
export const placerDrapeau = (el: HTMLElement, x: number, y: number, k: number) => {
  el.style.transformOrigin = '16% 95%';
  el.style.left = `${(x - DRAPEAU * 0.16).toFixed(1)}px`;
  el.style.top = `${(y - DRAPEAU * 0.95).toFixed(1)}px`;
  el.style.scale = k.toFixed(3);
  el.style.zIndex = String(Math.round(y));
};
export async function drapeauPlante(t: Table, el: HTMLElement, x: number, y: number) {
  sfx('paix');
  if (!t.calm()) await jouer(el, [{ transform: 'translateY(-260px) rotate(16deg)' }, { transform: 'translateY(0) rotate(-3deg)', offset: 0.7 }, { transform: 'rotate(5deg)', offset: 0.84 }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.5,0,.6,1)' });
  secousse(t, false);
  t.sol.onde(x, y, '#ffffff', 150, 900);
  t.sol.poussiere(x, y, 60);
  for (let k = 0; k < 3; k++) setTimeout(() => t.fx({ kind: 'hearts', x: 110 + k * 70, y: 190 - (k % 2) * 34, ms: 1500 }), k * 160);
}
export const drapeauPart = (el: HTMLElement) =>
  jouer(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(10px)', offset: 0.2 }, { transform: 'translateY(-190px) rotate(-12deg)', opacity: 0 }], { duration: 560, easing: 'ease-in' });

// ---------- Double page ----------
export async function doublePage(t: Table, x: number, y: number) {
  sfx('double');
  const un = h('i', null, h('b', null, '1')), deux = h('i', null, h('b', null, '2')), mot = h('span', null, '×2');
  const el = h('div', { class: 'rb-fois2', 'aria-hidden': 'true', style: { left: x, top: y } }, un, deux, mot);
  t.dessus.append(el);
  if (t.calm()) { await dodo(700); el.remove(); return; }
  t.eclats.traits(x, y, 16, 40, 128, '#fff', 420);
  void jouer(un, [{ transform: 'rotate(0deg) scale(.3)' }, { transform: 'translate(-42px,0) rotate(-19deg) scale(1.12)', offset: 0.6 }, { transform: 'translate(-36px,0) rotate(-14deg)' }], { duration: 380, easing: 'ease-out' });
  void jouer(deux, [{ transform: 'rotate(0deg) scale(.3)' }, { transform: 'translate(42px,-6px) rotate(19deg) scale(1.12)', offset: 0.6 }, { transform: 'translate(36px,-4px) rotate(13deg)' }], { duration: 380, easing: 'ease-out' });
  await jouer(mot, [{ transform: 'translate(-50%,-50%) scale(3.4) rotate(-20deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(.9) rotate(-9deg)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%,-50%) rotate(-9deg)', opacity: 1 }], { duration: 300, delay: 210, easing: 'ease-in' });
  secousse(t, false);
  t.eclats.etoiles(x, y, 10, { force: 190, ms: 850 });
  await dodo(430);
  await jouer(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(90px) scale(.5)', opacity: 0 }], { duration: 240, easing: 'ease-in' });
  el.remove();
}

// ---------- Mains croisées ----------
/** Deux grandes flèches de BD se croisent entre les deux joueurs. */
export async function fleches(t: Table, [ax, ay]: Pt, [bx, by]: Pt) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2, l = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / l) * 62, ny = ((bx - ax) / l) * 62;
  const trait = (x0: number, y0: number, x1: number, y1: number, s: number, c: string) => {
    const qx = mx + nx * s, qy = my + ny * s, a = Math.atan2(y1 - qy, x1 - qx), p = `M${x0} ${y0}Q${qx} ${qy} ${x1 - Math.cos(a) * 16} ${y1 - Math.sin(a) * 16}`;
    const pointe = [[0, 0], [-26, -17], [-26, 17]].map(([u, v]) => `${(x1 + u * Math.cos(a) - v * Math.sin(a)).toFixed(1)},${(y1 + u * Math.sin(a) + v * Math.cos(a)).toFixed(1)}`).join(' ');
    return `<path pathLength="100" d="${p}" stroke="#16131f" stroke-width="19"/><path pathLength="100" d="${p}" stroke="${c}" stroke-width="11"/><polygon points="${pointe}" fill="${c}" stroke="#16131f" stroke-width="4.5"/>`;
  };
  const el = h('div', { class: 'rb-fleches', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 360 360" fill="none" stroke-linecap="round" stroke-linejoin="round">${trait(ax, ay, bx, by, 1, '#fff')}${trait(bx, by, ax, ay, -1, '#ffcf1f')}</svg>`;
  t.dessus.append(el);
  sfx('echange');
  await dodo(t.calm() ? 500 : 900);
  await jouer(el, [{ opacity: 1 }, { opacity: 0 }], { duration: t.calm() ? 1 : 220 });
  el.remove();
}

// ---------- Pickpocket ----------
/** Une carte dans le repère de l'écran de jeu : son centre, sa hauteur (px), son angle (comme Pose, dans cartes3d.ts). */
export interface Place { x: number; y: number; h: number; rot?: number }
/** Les cartes qu'on fouille : leur boîte, les cartes dedans (relues à chaque image : la main se redessine), et où elles sont. */
export interface Paquet { boite: HTMLElement; cartes(): HTMLElement[]; places(): Place[] }
export interface Fouille {
  /** La loupe passe sur toutes les cartes ; ensuite, elle continue d'hésiter jusqu'à `choisir` ou `partir`. */
  parcourir(presse: boolean): Promise<void>;
  /** Elle s'arrête sur la carte n° k, qui sort du rang. Rend l'endroit d'où cette carte s'envole. */
  choisir(k: number): Promise<Place>;
  /** La carte n° k est partie (sa place reste vide), ou une autre l'a remplacée. */
  place(k: number, vide: boolean): void;
  partir(): Promise<void>;
  nombre(): number;
}
/** Le verre, dans l'image de la loupe (blender/rebond.py) : son centre et son rayon, en part du côté de l'image. */
const VERRE = 0.3702, RAYON = 0.244;
/** Ce que le verre grossit, et de combien la carte attrapée sort du rang (en part de la hauteur d'une carte). */
const ZOOM = 1.28, SORTIE = 0.2;
/**
 * La loupe du voleur passe sur des cartes et les montre en plus grand : la vraie main de la victime sur son téléphone, un éventail
 * de dos pour les autres. Tout se lit sur l'écran à chaque image, donc la scène suit la main si elle se redessine ou se déplace.
 */
export function fouiller(racine: HTMLElement, q: Paquet, de: Place, o: { calme: boolean; tete?: HTMLElement; voile?: HTMLElement }): Fouille {
  const gauche = de.x < racine.clientWidth / 2, H = q.places()[0]?.h ?? 142, R = H * 0.42, D = 235;
  const verre = h('div', { class: 'rb-loupe__verre', style: { width: R * 2, height: R * 2, left: -R, top: -R } });
  const cote = R / RAYON, monture = h('i', { class: 'rb-loupe__monture', style: { width: cote, height: cote, left: -VERRE * cote, top: -VERRE * cote, transformOrigin: `${VERRE * 100}% ${VERRE * 100}%`, backgroundImage: fondImage('rebond-loupe') } });
  const el = h('div', { class: 'rb-loupe', 'aria-hidden': 'true' }, verre, monture);
  racine.append(el);
  q.boite.classList.add('rb-fouillee');
  if (o.tete) { o.tete.classList.add('rb-guetteur'); q.boite.before(o.tete); }
  sfx('vole');

  let copie: HTMLElement | null = null, modele: Element | null = null, choisie = -1, levee = false, fin = false;
  let x = de.x, y = de.y, s = 0.2, penche = 0, tx = de.x, avant = performance.now();
  const t0 = avant, doux = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
  /** Où va la loupe : d'une carte à l'autre, avec un arrêt sur chacune, et retour. */
  const vers = (t: number, n: number) => {
    if (choisie >= 0) return Math.min(choisie, n - 1);
    if (o.calme || n < 2) return (n - 1) / 2;
    const k = Math.floor(t / D), v = (k + doux((t / D - k - 0.3) / 0.6)) % (2 * (n - 1)), u = v <= n - 1 ? v : 2 * (n - 1) - v;
    return gauche ? u : n - 1 - u;
  };
  const pas = () => {
    if (fin || !el.isConnected) return;
    const t = performance.now(), dt = Math.min(50, t - avant), p = q.places(), cs = q.cartes(), n = p.length;
    avant = t;
    if (!n) return void requestAnimationFrame(pas);
    const u = vers(t - t0, n), i = Math.floor(u), j = Math.min(n - 1, i + 1), f = u - i, mix = (a: number, b: number) => a + (b - a) * f;
    const cx = mix(p[i].x, p[j].x), cy = mix(p[i].y, p[j].y) - H * (levee ? 0.2 + SORTIE : 0.2) - (o.calme ? 0 : Math.sin(t / 210) * H * 0.02), suivi = o.calme ? 1 : 1 - Math.exp(-dt / 72);
    const x0 = x;
    x += (cx - x) * suivi;
    y += (cy - y) * suivi;
    s += ((levee ? 1.12 : 1) - s) * suivi;
    penche += (Math.max(-13, Math.min(13, ((x - x0) / (dt || 16)) * 22)) - penche) * Math.min(1, suivi * 1.4);
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s.toFixed(3)})`;
    monture.style.transform = `${gauche ? 'scaleX(-1) ' : ''}rotate(${(gauche ? -penche : penche).toFixed(1)}deg)`;
    // La carte sous le verre se dresse ; celle qu'on attrape sort du rang.
    const la = Math.round(u);
    const marquer = (liste: Element[]) => liste.forEach((c, k) => { c.classList.toggle('rb-vue', k === la && !levee); c.classList.toggle('rb-prise', k === choisie && levee); });
    // La main s'est redessinée : le verre en reprend une copie.
    if (modele !== cs[0] || !copie || copie.childElementCount !== q.boite.childElementCount) {
      modele = cs[0];
      copie = q.boite.cloneNode(true) as HTMLElement;
      copie.removeAttribute('role');
      copie.classList.remove('rb-fouillee');
      copie.inert = true;
      copie.querySelectorAll('.pcard--wait').forEach((c) => c.classList.remove('pcard--wait'));
      verre.replaceChildren(copie);
    }
    marquer(cs);
    marquer([...copie.querySelectorAll(CARTES)]);
    const b = q.boite.getBoundingClientRect(), r = racine.getBoundingClientRect(), k = b.width / (q.boite.offsetWidth || 1);
    copie.style.cssText = `position:absolute;left:0;top:0;right:auto;bottom:auto;margin:0;width:${q.boite.offsetWidth}px;height:${q.boite.offsetHeight}px;transform-origin:0 0;transform:translate(${(R - (x - b.left + r.left) * ZOOM).toFixed(1)}px,${(R - (y - b.top + r.top) * ZOOM).toFixed(1)}px) scale(${(k * ZOOM).toFixed(4)})`;
    // Le voleur suit sa loupe, caché derrière les cartes.
    if (o.tete) {
      tx += ((gauche ? -1 : 1) * H * 0.34 + x - tx) * (o.calme ? 1 : 1 - Math.exp(-dt / 150));
      const bx = (tx - b.left + r.left) / k, by = (Math.min(...p.map((c) => c.y)) - H * 0.5 - b.top + r.top) / k;
      o.tete.style.left = `${(q.boite.offsetLeft + bx).toFixed(1)}px`;
      o.tete.style.top = `${(q.boite.offsetTop + by).toFixed(1)}px`;
    }
    requestAnimationFrame(pas);
  };
  pas();
  return {
    nombre: () => q.places().length,
    parcourir: (presse) => dodo(o.calme ? 500 : presse ? 620 : 420 + D * Math.max(1, q.places().length - 1) + 160),
    async choisir(k) {
      choisie = k;
      await dodo(o.calme ? 150 : 400);
      levee = true;
      sfx('carte');
      const mot = h('b', { class: 'rb-loupe__mot', style: { top: -R * 1.42, fontSize: `${(R * 0.62).toFixed(1)}px` } }, 'Hop là !');
      el.append(mot);
      await dodo(o.calme ? 500 : 330);
      const p = q.places()[k] ?? de;
      return { ...p, y: p.y - p.h * SORTIE };
    },
    place(k, vide) { const c = q.cartes()[k]; if (c) c.style.visibility = vide ? 'hidden' : ''; },
    async partir() {
      if (fin) return;
      fin = true;
      q.cartes().forEach((c) => c.classList.remove('rb-vue', 'rb-prise'));
      const ms = o.calme ? 1 : 300;
      void jouer(o.voile, [{ opacity: 1 }, { opacity: 0 }], { duration: ms }).then(() => o.voile?.remove());
      void jouer(o.tete, [{ translate: '-50% -78%' }, { translate: '-50% 10%' }], { duration: ms, easing: 'ease-in' }).then(() => { o.tete?.remove(); q.boite.classList.remove('rb-fouillee'); });
      if (!o.tete) q.boite.classList.remove('rb-fouillee');
      await jouer(el, [{ transform: el.style.transform, opacity: 1 }, { transform: `translate(${((x + de.x) / 2).toFixed(1)}px,${((y + de.y) / 2 - 30).toFixed(1)}px) scale(.5)`, opacity: 0 }], { duration: ms, easing: 'ease-in' });
      el.remove();
    },
  };
}
/** Les cartes d'une boîte fouillée : celles de la main, ou les dos de l'éventail. */
const CARTES = '.pcard, .pback';
/** Les cartes d'un autre joueur, de dos, en éventail devant lui. `place` : le centre de l'éventail et la hauteur de ses cartes. */
export function eventail(racine: HTMLElement, n: number, p: Place, de: Place, calme: boolean): { paquet: Paquet; fermer(): Promise<void> } {
  const k = p.h / 76, pas = Math.min(54 * k * 0.62, (p.h * 2.3) / Math.max(1, n)), L = pas * (n - 1) + 54 * k, places = Array.from({ length: n }, (_, i): Place => { const m = i - (n - 1) / 2; return { x: p.x + m * pas, y: p.y + Math.abs(m) ** 1.6 * p.h * 0.035, h: p.h, rot: m * 7 }; });
  const boite = h('div', { class: 'rb-eventail', 'aria-hidden': 'true', style: { left: p.x - L / 2, top: p.y - p.h / 2, width: L, height: p.h } },
    ...places.map((q) => { const c = cardBack(); c.style.cssText = `left:${(q.x - p.x + L / 2 - 27).toFixed(1)}px;top:${(q.y - p.y + p.h / 2 - 38).toFixed(1)}px;transform:rotate(${q.rot}deg) scale(${k.toFixed(3)})`; return c; }));
  racine.append(boite);
  const ferme = { transform: `translate(${(de.x - p.x).toFixed(1)}px,${(de.y - p.y).toFixed(1)}px) scale(.2)`, opacity: 0 };
  void jouer(boite, [ferme, { transform: 'none', opacity: 1 }], { duration: calme ? 1 : 300, easing: 'cubic-bezier(.25,1.3,.5,1)' });
  return { paquet: { boite, cartes: () => [...boite.children] as HTMLElement[], places: () => places },
    async fermer() { await jouer(boite, [{ transform: 'none', opacity: 1 }, ferme], { duration: calme ? 1 : 260, easing: 'ease-in' }); boite.remove(); } };
}

// ---------- Sosie ----------
/** La carte du milieu se dédouble : son reflet file vers celle du joueur (points de la scène). */
export async function reflet(t: Table, carte: HTMLElement, [x0, y0]: Pt, [x1, y1]: Pt) {
  sfx('miroir');
  const el = h('div', { class: 'rb-reflet', 'aria-hidden': 'true', style: { left: x0, top: y0 } }, carte);
  t.scene().append(el);
  if (t.calm()) { await dodo(400); el.remove(); return; }
  await jouer(el, [{ transform: 'translate(-50%,-50%) scale(.4) rotateY(0deg)', opacity: 0 }, { transform: 'translate(-50%,-72%) scale(.72) rotateY(0deg)', opacity: 1, offset: 0.35 },
    { transform: 'translate(-50%,-72%) scale(.78) rotateY(180deg)', offset: 0.6 }, { transform: `translate(calc(-50% + ${x1 - x0}px),calc(-50% + ${y1 - y0}px)) scale(.62) rotateY(360deg)`, opacity: 0.9 }], { duration: 760, easing: 'ease-in-out' });
  el.remove();
}

// ---------- Évasion ----------
/** La réserve craque en trois fois, sous la bille qui pousse (x, y : le milieu de la réserve). */
export async function reserveCraque(t: Table, x: number, y: number) {
  sfx('crac');
  const el = h('div', { class: 'rb-fissures', 'aria-hidden': 'true', style: { left: x - 60, top: y - 45 } });
  // Des fissures brisées qui partent du centre, toujours les mêmes.
  const ligne = ([a, l, s]: number[]) => {
    let p = 'M60 45';
    for (let i = 1; i <= 4; i++) { const r = (l * i) / 4, b = a + (i % 2 ? 0.34 : -0.26) * s; p += `L${(60 + Math.cos(b) * r).toFixed(1)} ${(45 + Math.sin(b) * r * 0.72).toFixed(1)}`; }
    return p;
  };
  const ls = [[0.2, 44, 1], [1.3, 40, -1], [2.4, 46, 1], [3.5, 42, -1], [4.5, 38, 1], [5.5, 45, -1]].map(ligne);
  el.innerHTML = `<svg viewBox="0 0 120 90" fill="none" stroke-linecap="round" stroke-linejoin="round">${ls.map((d, i) => `<g style="--i:${i}"><path pathLength="100" d="${d}" stroke="#16131f" stroke-width="5.5"/><path pathLength="100" d="${d}" stroke="#fff" stroke-width="2"/></g>`).join('')}</svg>`;
  t.billes.append(el);
  for (const [ms, n] of [[0, 46], [170, 70], [360, 120]]) setTimeout(() => {
    secousse(t, n > 100);
    t.sol.poussiere(x, y, n);
    t.eclats.traits(x, y, 8, 12, n * 0.6, '#fff', 260);
  }, t.calm() ? 0 : ms);
  t.fx({ kind: 'sticker', x: Math.min(288, Math.max(72, x)), y: Math.max(44, y - 44), t: 'CRAC !', ms: 1200 });
  await dodo(t.calm() ? 300 : 470);
  setTimeout(() => void jouer(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 500 }).then(() => el.remove()), 700);
}

// ---------- Boomerang ----------
/** Il part de la victime, décrit une grande courbe, cogne la bille coupable (`touche`) et revient. */
export async function boomerangVole(t: Table, A: Pt, B: Pt, touche: () => void) {
  sfx('boomerang');
  const T = 66, el = film('rebond-boomerang-film', T, { ms: 420, boucle: true, style: { left: -T / 2, top: -T / 2 } });
  t.dessus.append(el);
  if (t.calm()) { touche(); await dodo(500); el.remove(); return; }
  const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, nx = -(B[1] - A[1]) / l, ny = (B[0] - A[0]) / l, c = Math.max(90, l * 0.55);
  let ou: [number, number, number] | null = null;
  /** Une moitié de la boucle : d'un point à l'autre en passant au large, d'un côté ou de l'autre. */
  const courbe = (P: Pt, Q: Pt, s: number, k0: number, k1: number) => (u: number) => {
    const qx = (P[0] + Q[0]) / 2 + nx * c * s, qy = (P[1] + Q[1]) / 2 + ny * c * s, v = 1 - u;
    const x = v * v * P[0] + 2 * v * u * qx + u * u * Q[0], y = v * v * P[1] + 2 * v * u * qy + u * u * Q[1], z = (k0 + (k1 - k0) * u) * (1 + 0.5 * Math.sin(Math.PI * u));
    ou = [x, y, 7 * z];
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${z.toFixed(3)})`;
  };
  t.eclats.trainee('#ffb44d', () => ou);
  await anime(620, courbe(A, B, 1, 0.7, 0.9));
  touche();
  await anime(560, courbe(B, A, -1, 0.9, 0.55));
  ou = null;
  await jouer(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
  el.remove();
}

// ---------- Marche arrière ----------
/** La partie se rembobine : la bande se brouille et les trous du circuit (dans l'ordre) s'allument à l'envers. */
export async function rembobiner(t: Table, trous: Pt[], rond: number) {
  sfx('rembobine');
  const el = h('div', { class: 'rb-rembobine', 'aria-hidden': 'true' }, h('i'), h('i'), h('b', null, h('span'), h('span'), h('span'))), c = t.cadre();
  if (c) Object.assign(el.style, { left: `${c[0]}px`, top: `${c[1]}px`, width: `${c[2] - c[0]}px`, height: `${c[3] - c[1]}px` });
  t.scene().append(el);
  if (!t.calm()) {
    secousse(t, false);
    const n = trous.length, pts = trous.map(([x, y], k) => {
      const d = h('i', { class: 'rb-recul', style: { left: x - rond / 2, top: y - rond / 2, width: rond, height: rond } });
      // Deux vagues qui remontent le circuit.
      void jouer(d, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.35 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 330, delay: (((n - 1 - k) % (n / 2)) / (n / 2)) * 760, easing: 'ease-out' });
      return d;
    });
    t.dessus.append(...pts);
    setTimeout(() => pts.forEach((p) => p.remove()), 1250);
  }
  await dodo(t.calm() ? 700 : 1080);
  await jouer(el, [{ opacity: 1 }, { opacity: 0 }], { duration: t.calm() ? 1 : 180 });
  el.remove();
}
