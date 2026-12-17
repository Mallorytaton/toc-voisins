// L'assemblage des avatars : les pièces rendues par Blender (public/rendus/avatar) sont teintées, empilées et gardées en
// mémoire. Un avatar, c'est trois couches : le fond (cape, oreilles, pieds et mains, bille), le visage (dessiné : visage.ts)
// et le devant (cheveux, chapeau, lunettes, écharpe).
import { COL, type ColorName } from './data';
import { PIECES } from './pieces-data';
import type { Humeur } from './perso';
import { ASSORTI, type Recette, couleurDe, idDe, lire } from './recette';
import { dessusSvg, visageSvg } from './visage';

/** Côté du cadre des pièces (px), pour un dessin de 160 unités. */
const CADRE = 720;
type Toile = HTMLCanvasElement;
const toile = (w: number, ht = w): Toile => { const c = document.createElement('canvas'); c.width = w; c.height = ht; return c; };
/** Le pinceau d'une toile. Un téléphone à court de mémoire peut le refuser : l'assemblage échoue alors, et le dessin d'origine reste. */
const pinceau = (c: Toile, lecture = false): CanvasRenderingContext2D => {
  const x = c.getContext('2d', { willReadFrequently: lecture });
  if (!x) throw new Error('toile refusée');
  return x;
};
/** Rend tout de suite la mémoire d'une toile (Safari, sur iPhone, en plafonne le total et tarde à la reprendre seul). */
const vider = (c: Toile) => { c.width = c.height = 0; };
const rvb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

// ---------- Les pièces ----------
const images = new Map<string, Promise<HTMLImageElement | null>>();
const charger = (nom: string) => {
  let p = images.get(nom);
  if (!p) {
    p = new Promise((ok) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => { images.delete(nom); ok(null); };
      im.src = `${import.meta.env.BASE_URL}rendus/avatar/${nom}.webp`;
    });
    images.set(nom, p);
  }
  return p;
};

/** Le gris d'une pièce blanche éclairée de face : au-dessus, un reflet ; en dessous, une ombre. */
const MAT = 208;
/** Met une pièce neutre à la couleur voulue : ombres chaudes et soutenues (jamais grises), reflets blancs, trait d'encre intact. */
export function teinter(im: HTMLImageElement, couleur: string): Toile {
  const c = toile(im.naturalWidth, im.naturalHeight), x = pinceau(c, true);
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data, [r, g, b] = rvb(couleur);
  // La table des 256 gris : calculée une fois par teinte, appliquée à tous les pixels.
  const T = new Uint8ClampedArray(768), O = [r * 0.5 + 16, g * 0.4 + 4, b * 0.5 + 22], E = [22, 19, 31];
  for (let v = 0; v < 256; v++) {
    const t = v / MAT;
    for (let i = 0; i < 3; i++) {
      const k = [r, g, b][i];
      let q: number;
      if (t >= 1) q = k + (255 - k) * Math.min(1, ((v - MAT) / (255 - MAT)) * 1.05);
      else if (t > 0.42) q = O[i] + (k - O[i]) * ((t - 0.42) / 0.58) ** 0.85;
      else q = E[i] + (O[i] - E[i]) * (Math.max(0, t - 0.12) / 0.3);
      T[v * 3 + i] = q;
    }
  }
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const v = p[i] * 3;
    p[i] = T[v];
    p[i + 1] = T[v + 1];
    p[i + 2] = T[v + 2];
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** Une pièce : son nom, sa couleur, et le bas de ce qu'on en garde (les cheveux s'arrêtent sous le bord d'un chapeau). */
interface Pose { nom: string; couleur: string; sous?: number }
/** Chapeaux qui couvrent le crâne : les cheveux ne dépassent que sous cette ligne (px du cadre). */
const COUVRE: Record<string, number> = { tuque: 300, casquette: 300, paille: 268, sorcier: 268, viking: 296, hautdeforme: 268, chef: 262, beret: 240 };

/** Pièces remontées d'un rien (px du cadre) : les yeux restent dégagés. */
const DECALE: Record<string, number> = { chapeau_tuque: -15, chapeau_casquette: -6 };

const HAUT: Humeur[] = ['joie', 'panique'];
export const poseDe = (h: Humeur) => (HAUT.includes(h) ? 'haut' : 'bas');

function couches(r: Recette, color: ColorName, pose: 'haut' | 'bas' | '', poil: string): { fond: Pose[]; devant: Pose[] } {
  const peau = teinte(color), fond: Pose[] = [], devant: Pose[] = [];
  const tenue = idDe(r, 'tenue'), chapeau = idDe(r, 'chapeau'), cheveux = idDe(r, 'cheveux'), oreilles = idDe(r, 'oreilles'), lunettes = idDe(r, 'lunettes');
  if (tenue === 'cape') fond.push({ nom: 'tenue_cape', couleur: couleurDe(r, 'tTenue') });
  if (oreilles) fond.push({ nom: 'oreilles_' + oreilles, couleur: peau });
  if (pose) fond.push({ nom: 'membres_' + pose, couleur: peau });
  fond.push({ nom: 'corps', couleur: peau });
  if (tenue && tenue !== 'cape') devant.push({ nom: 'tenue_' + tenue, couleur: couleurDe(r, 'tTenue') });
  if (lunettes === 'masque') devant.push({ nom: 'lunettes_masque', couleur: couleurDe(r, 'tLunettes') });
  if (cheveux) devant.push({ nom: 'cheveux_' + cheveux, couleur: poil, sous: COUVRE[chapeau] });
  if (lunettes && lunettes !== 'masque') devant.push({ nom: 'lunettes_' + lunettes, couleur: couleurDe(r, 'tLunettes') });
  if (chapeau) devant.push({ nom: 'chapeau_' + chapeau, couleur: couleurDe(r, 'tChapeau') });
  return { fond, devant };
}

/** Réduit une toile par moitiés successives (net même en tout petit, sur tous les navigateurs) ; celle de départ est vidée. */
function reduire(c: Toile, cote: number): Toile {
  let s = c;
  while (s.width / 2 >= cote) {
    const m = toile(s.width / 2), x = pinceau(m);
    x.imageSmoothingQuality = 'high';
    x.drawImage(s, 0, 0, m.width, m.height);
    vider(s);
    s = m;
  }
  return s;
}

/** Empile des pièces dans un cadre ; null s'il en manque une. */
async function empiler(poses: Pose[], k: number): Promise<Toile | null> {
  const parts = await Promise.all(poses.flatMap((p) => ['t', 'f'].filter((g) => PIECES[`${p.nom}-${g}`]).map(async (g) => ({ p, g, im: await charger(`${p.nom}-${g}`) }))));
  if (parts.some((q) => !q.im)) return null;
  const c = toile(CADRE * k), x = pinceau(c);
  x.imageSmoothingQuality = 'high';
  x.scale(k, k);
  for (const { p, g, im } of parts) {
    const [px, py, w, ht] = PIECES[`${p.nom}-${g}`];
    x.save();
    // Sous un chapeau, il reste le bas des cheveux, et ce qui dépasse sur les côtés (couettes, queue de cheval).
    if (p.sous) { x.beginPath(); x.rect(0, p.sous, CADRE, CADRE); x.rect(0, 0, 138, CADRE); x.rect(582, 0, CADRE, CADRE); x.clip(); }
    const teinte = g === 't' ? teinter(im!, p.couleur) : null;
    x.drawImage(teinte ?? im!, px, py + (DECALE[p.nom] ?? 0), w, ht);
    if (teinte) vider(teinte);
    x.restore();
  }
  return c;
}

/** tenu : quelqu'un s'en sert encore, on ne le vide pas. */
export interface Assemblage { fond: Toile; devant: Toile; tenu?: number }
const faits = new Map<string, Promise<Assemblage | null>>(), prets = new Map<string, Assemblage>();
const NIVEAUX = [180, 360, 720];
/** Combien d'avatars on garde prêts à chaque taille : de quoi remplir un écran, sans saturer la mémoire d'un téléphone. */
const GARDES: Record<number, number> = { 180: 40, 360: 14, 720: 5 };
function trier(n: number) {
  const ceux = [...prets.keys()].filter((k) => k.endsWith('|' + n));
  for (const k of ceux.slice(0, Math.max(0, ceux.length - GARDES[n]))) {
    const a = prets.get(k)!;
    if (a.tenu) continue;
    prets.delete(k);
    faits.delete(k);
    vider(a.fond);
    vider(a.devant);
  }
}
const cle = (char: string, color: ColorName, pose: string, n: number) => `${char}|${color}|${pose}|${n}`;
/** La taille gardée en mémoire pour un cadre affiché sur `px` pixels. */
const niveau = (px: number) => NIVEAUX.find((n) => n >= px * 0.9) ?? 720;

function assembler(char: string, color: ColorName, pose: 'haut' | 'bas' | '', n: number): Promise<Assemblage | null> {
  const k = cle(char, color, pose, n);
  let p = faits.get(k);
  if (!p) {
    const r = lire(char), l = couches(r, color, pose, couleurPoil(r, color));
    p = Promise.all([empiler(l.fond, 1), empiler(l.devant, 1)]).then(([fond, devant]) => {
      if (!fond || !devant) { faits.delete(k); return null; }
      // L'ombre du chapeau, des cheveux et de l'écharpe, posée sur la bille seulement.
      const x = pinceau(fond);
      x.globalCompositeOperation = 'source-atop';
      x.shadowColor = 'rgba(70, 10, 40, .42)';
      x.shadowBlur = 16;
      x.shadowOffsetX = 2000 + 5;
      x.shadowOffsetY = 13;
      x.drawImage(devant, -2000, 0);
      x.shadowColor = 'transparent';
      const a: Assemblage = { fond: reduire(fond, n), devant: reduire(devant, n) };
      prets.set(k, a);
      // Les plus anciens s'en vont, une fois celui-ci posé à l'écran.
      setTimeout(() => trier(n), 0);
      return a;
    }).catch(() => { faits.delete(k); return null; });
    faits.set(k, p);
  }
  return p;
}

/** La couleur d'une bille ; une valeur inconnue (fiche abîmée) retombe sur le rouge. */
const teinte = (color: ColorName) => (COL[color] ?? COL.coral).c;
export const couleurPoil = (r: Recette, color: ColorName) => couleurDe(r, 'tCheveux') || (ASSORTI[color] ?? ASSORTI.coral);
export const visage = (char: string, color: ColorName, humeur: Humeur) => {
  const r = lire(char);
  return visageSvg(r, humeur, teinte(color), couleurPoil(r, color));
};
export { dessusSvg } from './visage';

/** Les deux toiles d'un avatar affiché sur `cote` pixels (le cadre entier) : tout de suite si elles sont prêtes, sinon une promesse. */
export function toiles(char: string, color: ColorName, pose: 'haut' | 'bas' | '', cote: number): { pret: Assemblage | null; bientot: Promise<Assemblage | null> } {
  const n = niveau(cote);
  const k = cle(char, color, pose, n), pret = prets.get(k) ?? null;
  // Il vient de servir : il passe en fin de file, parmi les derniers à partir.
  if (pret) { prets.delete(k); prets.set(k, pret); }
  return { pret, bientot: assembler(char, color, pose, n) };
}

/** L'avatar entier en une seule image (image partagée de la planche) : `cote` pixels pour le cadre de 160 unités. */
export async function portrait(char: string, color: ColorName, humeur: Humeur, cote: number): Promise<Toile | null> {
  const a = await assembler(char, color, poseDe(humeur), 720);
  if (!a) return null;
  const c = toile(cote), x = pinceau(c);
  x.imageSmoothingQuality = 'high';
  a.tenu = (a.tenu ?? 0) + 1;
  x.drawImage(a.fond, 0, 0, cote, cote);
  const dessiner = async (svg: string) => {
    if (!svg) return;
    const im = new Image();
    const ok = await new Promise<boolean>((res) => { im.onload = () => res(true); im.onerror = () => res(false); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${cote}" height="${cote}" `)); });
    if (ok) x.drawImage(im, 0, 0, cote, cote);
  };
  await dessiner(visage(char, color, humeur));
  x.drawImage(a.devant, 0, 0, cote, cote);
  a.tenu--;
  await dessiner(dessusSvg(humeur));
  return c;
}
