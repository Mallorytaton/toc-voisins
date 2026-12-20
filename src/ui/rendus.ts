// Les images rendues par Blender (public/rendus, fabriquées par les scripts de blender/) : chargement, planches animées,
// billes en volume et grands mots. Tant qu'une image n'est pas là (ou si elle manque), le dessin d'origine reste affiché.
import { h } from './dom';
import { FEUILLES_LANCERS } from './lancers-data';
import { FEUILLES_REBOND } from './rebond-data';
import { FEUILLES as DU_JEU, MOTS } from './rendus-data';

/** Toutes les planches animées : celles du jeu, des cartes Rebondissement, et de ce que les billes se lancent. */
export const FEUILLES = { ...DU_JEU, ...FEUILLES_REBOND, ...FEUILLES_LANCERS };
export type Feuille = keyof typeof FEUILLES;
/** La hauteur du logo (rendus/logo.webp) pour une largeur de 1. */
export const LOGO_RATIO = 744 / 1004;
/** L'adresse d'une image de public/rendus. */
export const urlRendu = (nom: string) => `${import.meta.env.BASE_URL}rendus/${nom}.webp`;
const enCours = new Map<string, Promise<HTMLImageElement | null>>();
const pretes = new Map<string, HTMLImageElement>();

/** Charge une image (une seule fois) ; null si elle est introuvable. */
export function charger(nom: string): Promise<HTMLImageElement | null> {
  let p = enCours.get(nom);
  if (!p) {
    p = new Promise((ok) => {
      const im = new Image();
      im.onload = () => { pretes.set(nom, im); ok(im); };
      im.onerror = () => { enCours.delete(nom); ok(null); };
      im.src = urlRendu(nom);
    });
    enCours.set(nom, p);
  }
  return p;
}
/** L'image si elle est déjà chargée. */
export const image = (nom: string) => pretes.get(nom) ?? null;
/** Charge plusieurs images ; vrai quand elles sont toutes là. */
export const prets = async (...noms: string[]) => (await Promise.all(noms.map(charger))).every(Boolean);
export const fondImage = (nom: string) => `url("${urlRendu(nom)}")`;

/** Ce qu'il faut pour une partie, chargé d'avance (dès l'accueil) : le plateau ne change pas de tête une fois la partie lancée. */
export function prechargerPartie() {
  for (const n of ['plateau4-assis', 'bille-lumiere', 'motif-classique', 'poussiere', 'etoile', 'confetti', 'explosion', 'ecrase-a', 'ecrase-b', 'ecrase-e', 'coupe', 'plateau6-assis', 'logo']) void charger(n);
  void chargerMot('boum');
  void chargerMot('victoire');
}

export const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Une animation image par image : `f` reçoit l'avancement, de 0 à 1 (toujours appelée une dernière fois à 1).
 * Elle finit à l'heure même si l'onglet passe en arrière-plan, où le navigateur ne dessine plus.
 */
export function anime(ms: number, f: (u: number) => void): Promise<void> {
  return new Promise((ok) => {
    const t0 = performance.now();
    let fini = false;
    const fin = () => {
      if (fini) return;
      fini = true;
      clearTimeout(garde);
      f(1);
      ok();
    };
    const pas = () => {
      if (fini) return;
      const u = (performance.now() - t0) / ms;
      if (u >= 1) return fin();
      f(Math.max(0, u));
      requestAnimationFrame(pas);
    };
    const garde = setTimeout(fin, ms + 120);
    pas();
  });
}

/** Où se trouve l'image `k` d'une planche, en background-position. */
const cadrage = (cols: number, rangs: number, k: number) =>
  `${cols > 1 ? ((k % cols) * 100) / (cols - 1) : 0}% ${rangs > 1 ? (Math.floor(k / cols) * 100) / (rangs - 1) : 0}%`;

/**
 * Un élément qui joue une planche. ms : durée d'un passage ; boucle : recommence sans fin (en CSS, sans calcul) ;
 * de, a : seulement ces images-là ; garde : reste sur la dernière au lieu de disparaître.
 */
export function film(nom: Feuille, taille: number, o: { ms: number; boucle?: boolean; de?: number; a?: number; garde?: boolean; style?: Record<string, string | number> }): HTMLElement {
  const [cols, rangs, n] = FEUILLES[nom];
  const el = h('i', { class: 'film', 'aria-hidden': 'true', style: { width: taille, height: taille, backgroundImage: fondImage(nom), backgroundSize: `${cols * 100}% ${rangs * 100}%`, ...o.style } });
  const ligne = o.ms / rangs;
  if (o.boucle && n === cols * rangs)
    el.style.animation = `filmX ${ligne}ms steps(${cols}, jump-none) infinite, filmY ${o.ms}ms steps(${rangs}, jump-none) infinite`;
  else if (!o.boucle)
    void anime(o.ms, (u) => {
      const de = o.de ?? 0, nb = (o.a ?? n - 1) - de + 1;
      el.style.backgroundPosition = cadrage(cols, rangs, de + Math.min(nb - 1, Math.floor(u * nb)));
      if (u === 1 && !o.garde) el.remove();
    });
  return el;
}

// ---------- Les billes en volume ----------
/** Habille une bille : son motif (qui tourne quand elle roule) et la lumière du verre. Le contour et la couleur restent ceux du jeu. tourne : elle roule sur place (kiosque). */
export function bille3d(el: HTMLElement, skin = 'classique', tourne = false): HTMLElement {
  const nom = `motif-${skin}`;
  if (!(nom in FEUILLES)) return el;
  const motif = h('i', { class: 'bille__motif', style: { backgroundImage: fondImage(nom) } });
  // Chaque bille est posée à sa façon : deux voisines ne montrent pas le même côté.
  motif.style.backgroundPosition = cadrage(6, 4, Math.floor(Math.random() * 24));
  motif.style.rotate = tourne ? '-32deg' : Math.floor(Math.random() * 360) + 'deg';
  if (tourne) motif.classList.add('bille__motif--tourne');
  el.append(motif, h('i', { class: 'bille__lum', style: { backgroundImage: fondImage('bille-lumiere') } }));
  void prets(nom, 'bille-lumiere').then((ok) => ok && el.classList.add('bille--3d'));
  return el;
}
/** Fait rouler une bille : `tours` depuis le début du trajet, `angle` du déplacement à l'écran (radians). */
export function rouler(el: HTMLElement, tours: number, angle: number) {
  const m = el.querySelector<HTMLElement>('.bille__motif');
  if (!m) return;
  m.style.backgroundPosition = cadrage(6, 4, ((Math.floor(tours * 24) % 24) + 24) % 24);
  // Les motifs roulent vers le bas : on les tourne dans le sens de la marche.
  m.style.rotate = ((angle * 180) / Math.PI - 90).toFixed(1) + 'deg';
}

// ---------- Les grands mots ----------
/** Un mot en volume, lettre par lettre (chacune porte son rang dans --i). Sans ses images, il s'écrit en lettrage ordinaire. */
export function mot3d(nom: 'boum' | 'victoire', texte: string): HTMLElement {
  const { ratio, lettres } = MOTS[nom];
  const el = h('div', { class: `mot3d mot3d--${nom}`, role: 'img', 'aria-label': texte, style: { aspectRatio: String(ratio) } },
    ...lettres.map(([x, y, w, ht], i) => h('i', { style: { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${ht * 100}%`, backgroundImage: fondImage(`mot-${nom}-${i}`), '--i': i } })));
  return el;
}
export const motPret = (nom: 'boum' | 'victoire') => MOTS[nom].lettres.every((_, i) => !!image(`mot-${nom}-${i}`));
export const chargerMot = (nom: 'boum' | 'victoire') => prets(...MOTS[nom].lettres.map((_, i) => `mot-${nom}-${i}`));
