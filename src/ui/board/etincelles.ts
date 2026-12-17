// Les effets du plateau, dessinés dans un calque : poussière, étoiles, confettis, explosion, onde de choc, traînée.
// Les images viennent de Blender (src/ui/rendus.ts) ; sans elles, des formes simples les remplacent. Le calque ne travaille
// que quand quelque chose y bouge : au repos, il est vide et ne coûte rien.
import { h } from '../dom';
import { FEUILLES } from '../rendus-data';
import { teinter as teinterVolume } from '../kit/avatar3d';
import { type Feuille, calme, charger, image } from '../rendus';

const ENCRE = '#16131f';
const PALETTE = ['#ff5433', '#3b5bff', '#ffcf1f', '#19c6a4', '#9b6bff', '#ff7ab8'];
/** Un élément animé : dessine l'instant t (ms depuis sa naissance) ; rend false quand il a fini. */
type Acteur = { t0: number; dessine: (x: CanvasRenderingContext2D, t: number, dt: number) => boolean };

export interface Etincelles {
  el: HTMLCanvasElement;
  poussiere(x: number, y: number, taille: number, ms?: number): void;
  etoiles(x: number, y: number, n: number, o?: { force?: number; haut?: number; taille?: number; ms?: number }): void;
  confettis(x: number, y: number, n: number, o?: { force?: number; couleurs?: string[]; ms?: number }): void;
  /** Pluie de confettis sur toute la largeur, pendant `ms`. */
  pluie(n: number, ms: number, couleurs?: string[]): void;
  /** Onde de choc couchée sur le bois. */
  onde(x: number, y: number, couleur: string, rayon: number, ms?: number): void;
  /** Traits de choc qui partent du point, comme dans une case de BD. */
  traits(x: number, y: number, n: number, r0: number, r1: number, couleur?: string, ms?: number): void;
  explosion(x: number, y: number, taille: number, ms?: number): void;
  /** Une bille en écrase une autre (séquence de Blender, blender/ecrasement.py). Faux si ses images ne sont pas prêtes. */
  ecraser(x: number, y: number, rayon: number, frappe: string, victime: string, ms: number): boolean;
  /** Prépare les couleurs de l'écrasement un peu avant qu'il n'arrive ; vrai si tout est là. */
  preparer(frappe: string, victime: string): boolean;
  /** Un ruban derrière une bille : `ou` donne sa place et son rayon à chaque image, null quand elle s'arrête. */
  trainee(couleur: string, ou: () => [number, number, number] | null): void;
  stop(): void;
}

const teintes = new Map<string, HTMLCanvasElement>();
/** Une planche teintée (le blanc prend la couleur, le trait reste à l'encre). */
function teinter(nom: Feuille, couleur: string): CanvasImageSource | null {
  const im = image(nom);
  if (!im) return null;
  const cle = nom + couleur;
  let c = teintes.get(cle);
  if (!c) {
    c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const x = c.getContext('2d');
    if (!x) return im;
    x.drawImage(im, 0, 0);
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = couleur;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(im, 0, 0);
    teintes.set(cle, c);
  }
  return c;
}

/** Les billes de l'écrasement, à la couleur des joueurs : on ne garde que les dernières (ces planches sont grandes). */
const billes = new Map<string, HTMLCanvasElement>();
function billeTeinte(couche: 'a' | 'b', couleur: string): HTMLCanvasElement | null {
  const cle = couche + couleur, im = image(`ecrase-${couche}`);
  let c = billes.get(cle) ?? null;
  if (!c && im) {
    try { c = teinterVolume(im, couleur); } catch { return null; }
    billes.set(cle, c);
    if (billes.size > 4) { const [k, v] = [...billes][0]; billes.delete(k); v.width = v.height = 0; }
  }
  return c;
}

/** Un calque d'effets de `w` × `ht` (repère de son parent), qui déborde de `marge` tout autour. ecrase : aplatissement des ronds posés au sol. */
export function etincelles(w: number, ht: number, marge: number, ecrase: () => number): Etincelles {
  const W = w + 2 * marge, H = ht + 2 * marge;
  const el = h('canvas', { class: 'etincelles', 'aria-hidden': 'true', style: { left: -marge, top: -marge, width: W, height: H } });
  const acteurs: Acteur[] = [];
  let x: CanvasRenderingContext2D | null = null, raf = 0, avant = 0, k = 0;
  for (const n of ['poussiere', 'etoile', 'confetti', 'explosion', 'ecrase-a', 'ecrase-b', 'ecrase-e'] as const) void charger(n);

  const tour = () => {
    raf = 0;
    if (!x) return;
    const t = performance.now(), dt = Math.min(50, t - avant) / 1000;
    avant = t;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, el.width, el.height);
    for (let i = 0; i < acteurs.length; i++) {
      const a = acteurs[i];
      if (t < a.t0) continue;
      x.setTransform(k, 0, 0, k, marge * k, marge * k);
      x.globalAlpha = 1;
      if (!a.dessine(x, t - a.t0, dt)) acteurs.splice(i--, 1);
    }
    if (acteurs.length) raf = requestAnimationFrame(tour);
    else x.clearRect(0, 0, el.width, el.height);
  };
  const jouer = (dessine: Acteur['dessine'], delai = 0) => {
    if (calme()) return;
    if (!x) {
      // La finesse du calque suit la taille réelle du plateau à l'écran (tablette comprise), sans dépasser 2,5 pixels par point.
      const r = el.getBoundingClientRect();
      k = Math.min(2.5, Math.max(1, (window.devicePixelRatio || 1) * ((r.width || W) / W)));
      el.width = Math.round(W * k);
      el.height = Math.round(H * k);
      x = el.getContext('2d');
      if (!x) return;
    }
    acteurs.push({ t0: performance.now() + delai, dessine });
    if (!raf) { avant = performance.now(); raf = requestAnimationFrame(tour); }
  };
  /** Dessine l'image `i` d'une planche, centrée en (px, py). */
  const vignette = (c: CanvasRenderingContext2D, src: CanvasImageSource, nom: Feuille, i: number, px: number, py: number, s: number, rot = 0) => {
    const [cols, , n, cote] = FEUILLES[nom], q = ((Math.floor(i) % n) + n) % n;
    c.save();
    c.translate(px, py);
    if (rot) c.rotate(rot);
    c.drawImage(src, (q % cols) * cote, Math.floor(q / cols) * cote, cote, cote, -s / 2, -s / 2, s, s);
    c.restore();
  };
  const rond = (c: CanvasRenderingContext2D, px: number, py: number, r: number, f: string) => {
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    c.fillStyle = f;
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = ENCRE;
    c.stroke();
  };
  /** Un petit objet qui vole : vitesse, pesanteur, freinage, rotation. */
  const volant = (nom: Feuille, couleur: string | null, o: { x: number; y: number; vx: number; vy: number; g: number; frein: number; s: number; ms: number; ips: number; delai?: number; rot?: number; sol?: number }) => {
    let { x: px, y: py, vx, vy } = o;
    const i0 = Math.random() * 12, r0 = Math.random() * 6.28, vr = (Math.random() - 0.5) * (o.rot ?? 0);
    jouer((c, t, dt) => {
      const u = t / o.ms;
      if (u >= 1) return false;
      const f = Math.exp(-o.frein * dt);
      vx *= f;
      vy = vy * f + o.g * dt;
      px += vx * dt;
      py += vy * dt;
      const s = o.s * Math.min(1, t / 70) * (u > 0.72 ? (1 - u) / 0.28 : 1);
      const src = couleur ? teinter(nom, couleur) : image(nom);
      if (src) vignette(c, src, nom, i0 + (t / 1000) * o.ips, px, py, s, r0 + (vr * t) / 1000);
      else if (s > 1) rond(c, px, py, s * 0.28, couleur ?? '#ffcf1f');
      return true;
    }, o.delai);
  };
  const al = (a: number, b: number) => a + Math.random() * (b - a);

  return {
    el,
    poussiere: (px, py, taille, ms = 420) => jouer((c, t) => {
      const u = t / ms, im = image('poussiere');
      if (u >= 1) return false;
      if (im) vignette(c, im, 'poussiere', u * 9.99, px, py - taille * 0.08, taille);
      else { c.globalAlpha = 1 - u; rond(c, px, py, taille * 0.2 * (1 + u), '#fff'); }
      return true;
    }),
    etoiles: (px, py, n, o = {}) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + al(-0.3, 0.3), v = (o.force ?? 150) * al(0.6, 1.15);
        volant('etoile', null, { x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - (o.haut ?? 60), g: 330, frein: 1.6, s: (o.taille ?? 17) * al(0.7, 1.25), ms: (o.ms ?? 800) * al(0.75, 1.1), ips: al(10, 20), rot: 3 });
      }
    },
    confettis: (px, py, n, o = {}) => {
      const pal = o.couleurs ?? PALETTE;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + al(-0.4, 0.4), v = (o.force ?? 230) * al(0.45, 1.15);
        volant('confetti', pal[i % pal.length], { x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.75 - 120, g: 300, frein: 1.9, s: al(11, 18), ms: (o.ms ?? 1300) * al(0.7, 1.1), ips: al(12, 26), rot: 8 });
      }
    },
    pluie: (n, ms, couleurs = PALETTE) => {
      for (let i = 0; i < n; i++)
        volant('confetti', couleurs[i % couleurs.length], { x: al(-marge, w + marge), y: -marge - al(10, 60), vx: al(-35, 35), vy: al(120, 260), g: 110, frein: 0.35, s: al(13, 24), ms: al(3200, 4600), ips: al(9, 18), rot: 4, delai: al(0, ms) });
    },
    onde: (px, py, couleur, rayon, ms = 480) => jouer((c, t) => {
      const u = t / ms;
      if (u >= 1) return false;
      const q = 1 - (1 - u) ** 3, r = rayon * (0.25 + 0.75 * q), e = rayon * 0.3 * (1 - q) + 0.4, plat = ecrase();
      for (const [f, plus] of [[ENCRE, 1.8], [couleur, 0]] as const) {
        c.beginPath();
        c.ellipse(px, py, r + plus, (r + plus) * plat, 0, 0, Math.PI * 2);
        c.ellipse(px, py, Math.max(0.1, r - e - plus), Math.max(0.1, (r - e - plus) * plat), 0, 0, Math.PI * 2, true);
        c.fillStyle = f;
        c.globalAlpha = u > 0.6 ? (1 - u) / 0.4 : 1;
        c.fill();
      }
      return true;
    }),
    traits: (px, py, n, r0, r1, couleur = '#fff', ms = 300) => {
      const ls = Array.from({ length: n }, (_, i) => [(i / n) * Math.PI * 2 + al(-0.15, 0.15), al(0.75, 1.2)]);
      jouer((c, t) => {
        const u = t / ms;
        if (u >= 1) return false;
        const q = 1 - (1 - u) ** 3;
        c.lineCap = 'round';
        for (const [f, lw] of [[ENCRE, 5.2], [couleur, 2.4]] as const) {
          c.strokeStyle = f;
          c.lineWidth = lw * (1 - u * 0.6);
          c.beginPath();
          for (const [a, l] of ls) {
            const d = r0 + (r1 * l - r0) * q, m = r0 + (r1 * l - r0) * Math.max(0, q * 1.5 - 0.5);
            c.moveTo(px + Math.cos(a) * m, py + Math.sin(a) * m * 0.85);
            c.lineTo(px + Math.cos(a) * d, py + Math.sin(a) * d * 0.85);
          }
          c.stroke();
        }
        return true;
      });
    },
    explosion: (px, py, taille, ms = 720) => jouer((c, t) => {
      const u = t / ms, im = image('explosion');
      if (u >= 1) return false;
      if (im) vignette(c, im, 'explosion', u * 23.99, px, py, taille);
      else { c.globalAlpha = 1 - u; rond(c, px, py, taille * 0.34 * (1 - (1 - u) ** 3), '#ffcf1f'); }
      return true;
    }),
    preparer: (frappe, victime) => !calme() && !!image('ecrase-e') && !!billeTeinte('a', frappe) && !!billeTeinte('b', victime),
    ecraser: (px, py, rayon, frappe, victime, ms) => {
      const e = image('ecrase-e'), a = billeTeinte('a', frappe), b = billeTeinte('b', victime);
      if (!e || !a || !b || calme()) return false;
      // Dans l'image, une bille fait 1/7,6 du cadre, et celle qui se pose a son centre à 58 % de la hauteur.
      const cote = rayon * 7.6, cy = py - cote * 0.08;
      jouer((c, t) => {
        const u = t / ms;
        if (u >= 1) return false;
        for (const [src, nom] of [[e, 'ecrase-e'], [b, 'ecrase-b'], [a, 'ecrase-a']] as const) vignette(c, src, nom, u * 15.99, px, cy, cote);
        return true;
      });
      return true;
    },
    trainee: (couleur, ou) => {
      const pts: [number, number, number, number][] = [];
      const VIE = 170;
      jouer((c, t) => {
        const p = ou();
        if (p) pts.push([p[0], p[1], p[2], t]);
        while (pts.length && t - pts[0][3] > VIE) pts.shift();
        if (pts.length < 3) return !!p;
        for (const [f, plus] of [[ENCRE, 1.7], [couleur, 0], ['rgba(255,255,255,.65)', -1]] as const) {
          const g: [number, number][] = [], d: [number, number][] = [];
          for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            const e = pts[i][2] * Math.max(0, 1 - (t - pts[i][3]) / VIE) * (plus < 0 ? 0.3 : 0.82) + (plus > 0 ? plus : 0);
            const nx = (-(b[1] - a[1]) / l) * e, ny = ((b[0] - a[0]) / l) * e;
            g.push([pts[i][0] + nx, pts[i][1] + ny]);
            d.unshift([pts[i][0] - nx, pts[i][1] - ny]);
          }
          c.beginPath();
          [...g, ...d].forEach(([gx, gy], i) => (i ? c.lineTo(gx, gy) : c.moveTo(gx, gy)));
          c.closePath();
          c.fillStyle = f;
          c.fill();
        }
        return true;
      });
    },
    stop: () => {
      cancelAnimationFrame(raf);
      raf = 0;
      acteurs.length = 0;
    },
  };
}
