// Les cartes en vol : de vraies feuilles souples, animées dans Blender (blender/cartes.py → cartes-data.ts) et rejouées ici
// avec n'importe quelle carte, d'un point à un autre de l'écran. Chaque geste est une suite de maillages : on glisse d'une
// image à la suivante, on éclaire la feuille selon sa cambrure, et son ombre s'éloigne quand elle monte.
// Sans WebGL, `pret` est faux : l'écran de partie garde sa carte plate.
import { h } from '../dom';
import { cardLook } from '../kit/data';
import { suitPath } from '../kit/kit';
import { LOGO_RATIO, calme, charger, image } from '../rendus';
import { GESTES, GRILLE } from './cartes-data';

export type Geste = 'poser' | 'abattre' | 'donner' | 'recevoir' | 'jeter' | 'distribuer';
/** Où est la carte : son centre (px de l'écran de jeu), sa hauteur (px), son angle, et de combien elle est couchée (degrés). */
export interface Pose { x: number; y: number; h: number; rot?: number; couche?: number }
export interface Vol {
  geste: Geste;
  /** La carte montrée ('' : on ne sait pas, seul son dos se voit) ; main : dessinée comme dans la main, sinon comme sur la pile. */
  carte?: string;
  main?: boolean;
  de: Pose;
  a: Pose;
  delai?: number;
  ms?: number;
  /** Elle touche la table (aux trois quarts du geste). */
  pose?: () => void;
  /** Une fois arrivée, elle s'efface en autant de ms au lieu de disparaître d'un coup. */
  fondu?: number;
}
export interface Cartes3d { readonly pret: boolean; voler(v: Vol): Promise<void>; stop(): void }

const ENCRE = '#16131f';
const { cols: C, rangs: R, images: N, echelle: E } = GRILLE;
const SOMMETS = C * R;
/** Les maillages de chaque geste, dépliés à la première utilisation. */
const lus = new Map<string, Int16Array>();
function maillage(g: Geste): Int16Array {
  let m = lus.get(g);
  if (!m) {
    const brut = atob(GESTES[g].p), o = new Uint8Array(brut.length);
    for (let i = 0; i < brut.length; i++) o[i] = brut.charCodeAt(i);
    m = new Int16Array(o.buffer);
    lus.set(g, m);
  }
  return m;
}

// ---------- Les faces ----------
const L = 92, H = 132, NET = 3;
function dessiner(carte: string | null, main: boolean): HTMLCanvasElement {
  const c = h('canvas', { width: L * NET, height: H * NET }), x = c.getContext('2d');
  if (!x) return c;
  x.scale(NET, NET);
  const fond = (f: string) => { x.beginPath(); x.roundRect(1.5, 1.5, L - 3, H - 3, 11.5); x.fillStyle = f; x.fill(); x.lineWidth = 3; x.strokeStyle = ENCRE; x.stroke(); };
  if (!carte) {
    fond('#ff5433');
    x.beginPath();
    x.roundRect(8, 8, L - 16, H - 16, 7);
    x.lineWidth = 2.4;
    x.strokeStyle = '#fff';
    x.stroke();
    const logo = image('logo'), w = 67;
    if (logo) {
      x.imageSmoothingQuality = 'high';
      x.drawImage(logo, (L - w) / 2, (H - w * LOGO_RATIO) / 2, w, w * LOGO_RATIO);
      return c;
    }
    // Le logo n'est pas encore arrivé : son nom, en attendant.
    x.font = '400 33px Bangers, Impact, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = '#fff';
    x.fillText('TOC', L / 2, H / 2 + 1);
    return c;
  }
  const k = cardLook(carte), col = k.k === 'X' ? '#7646e0' : k.red ? '#e0331b' : ENCRE, joker = k.k === 'X';
  const symbole = (cx: number, cy: number, t: number, a = 1) => { x.save(); x.globalAlpha = a; x.translate(cx - t / 2, cy - t / 2); x.scale(t / 24, t / 24); x.fillStyle = col; x.fill(new Path2D(suitPath(k.k))); x.restore(); };
  fond('#fffdf6');
  x.fillStyle = col;
  x.textBaseline = 'alphabetic';
  if (main) {
    // Comme dans la main : le rang et la couleur dans les deux coins, la couleur en grand, le bandeau de pouvoir.
    x.font = `400 ${k.r.length > 1 ? 29 : 36}px Bangers, Impact, sans-serif`;
    for (const cx of [20, L - 20]) {
      x.textAlign = 'center';
      if (!joker) x.fillText(k.r, cx, 38);
      symbole(cx, joker ? 24 : 50, joker ? 22 : 15);
    }
    symbole(L / 2, 78, 38, 0.2);
    x.save();
    x.beginPath();
    x.roundRect(3, 3, L - 6, H - 6, 10);
    x.clip();
    x.fillStyle = k.bg;
    x.fillRect(0, H - 29, L, 29);
    x.fillStyle = ENCRE;
    x.fillRect(0, H - 31, L, 3);
    x.restore();
    x.fillStyle = k.bc;
    x.font = '900 10px "Rubik Variable", Rubik, sans-serif';
    x.fillText(k.badge.toUpperCase(), L / 2, H - 11);
  } else if (joker) symbole(L / 2, H / 2, 56);
  else {
    x.textAlign = 'center';
    x.font = '400 58px Bangers, Impact, sans-serif';
    x.fillText(k.r, L / 2, 74);
    symbole(L / 2, 96, 30);
  }
  return c;
}

const VS = `attribute vec3 p;attribute vec2 u;attribute vec2 l;uniform vec2 t;varying vec2 v;varying vec2 w;
void main(){v=u;w=l;gl_Position=vec4(p.x/t.x*2.-1.,1.-p.y/t.y*2.,-p.z/4000.,1.);}`;
const FS = `precision mediump float;uniform sampler2D f;uniform sampler2D d;uniform float o;uniform float a;varying vec2 v;varying vec2 w;
void main(){bool dos=!gl_FrontFacing;vec4 c=dos?texture2D(d,vec2(1.-v.x,v.y)):texture2D(f,v);if(o>.5){gl_FragColor=vec4(.086,.075,.122,1.)*c.a*a;return;}
gl_FragColor=vec4(min(c.rgb*w.x+c.a*w.y,vec3(c.a)),c.a)*a;}`;

/** Le calque des cartes en vol, posé sur tout l'écran de jeu (`hote`). `dessus` : ce qui reste devant elles (le chat ouvert, un menu). */
export function cartes3d(hote: HTMLElement, dessus = ''): Cartes3d {
  const el = h('canvas', { class: 'cartes3d', 'aria-hidden': 'true' });
  const gl = calme() ? null : el.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  let ok = !!gl, raf = 0;
  const vols: { v: Vol; t0: number; ms: number; posee: boolean; fini: () => void }[] = [];
  if (!gl) return { pret: false, voler: () => Promise.resolve(), stop: () => undefined };
  el.addEventListener('webglcontextlost', () => { ok = false; for (const q of vols.splice(0)) { if (!q.posee) q.v.pose?.(); q.fini(); } });

  const atelier = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram()!;
  gl.attachShader(pr, atelier(gl.VERTEX_SHADER, VS));
  gl.attachShader(pr, atelier(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) ok = false;
  gl.useProgram(pr);
  const U = (n: string) => gl.getUniformLocation(pr, n), uT = U('t'), uO = U('o'), uA = U('a');
  gl.uniform1i(U('f'), 0);
  gl.uniform1i(U('d'), 1);
  // Sept nombres par sommet : sa place (x, y, profondeur), sa texture (u, v), sa lumière (ton, reflet).
  const S = new Float32Array(SOMMETS * 7), vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  for (const [n, t, d] of [['p', 3, 0], ['u', 2, 12], ['l', 2, 20]] as const) {
    const q = gl.getAttribLocation(pr, n);
    gl.enableVertexAttribArray(q);
    gl.vertexAttribPointer(q, t, gl.FLOAT, false, 28, d);
  }
  const I: number[] = [];
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < C - 1; i++) { const a = j * C + i, b = a + 1, c = a + C, d = c + 1; I.push(a, c, b, b, c, d); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const k = (j * C + i) * 7; S[k + 3] = i / (C - 1); S[k + 4] = j / (R - 1); }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);

  void charger('logo');
  const textures = new Map<string, WebGLTexture>();
  const texture = (carte: string | null, main = false) => {
    // Le dos se redessine une fois, quand le logo arrive.
    const cle = `${carte}|${main}` + (carte || image('logo') ? '' : '|attente');
    let t = textures.get(cle);
    if (!t) {
      // Une trentaine de cartes au plus : largement une donne, sans encombrer la mémoire du téléphone.
      if (textures.size > 30) { const [k, vieille] = [...textures].find(([q]) => !q.startsWith('null'))!; gl.deleteTexture(vieille); textures.delete(k); }
      t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dessiner(carte, main));
      for (const [k, q] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, q);
      textures.set(cle, t);
    }
    return t;
  };

  let W = 0, HT = 0;
  const cadrer = () => {
    const w = hote.clientWidth, ht = hote.clientHeight, k = Math.min(2.5, window.devicePixelRatio || 1);
    if (w === W && ht === HT && el.width) return;
    W = w;
    HT = ht;
    el.width = Math.round(w * k);
    el.height = Math.round(ht * k);
    gl.viewport(0, 0, el.width, el.height);
  };
  /** Le calque couvre tout l'écran : il est troué là où le chat ou un menu est ouvert, les cartes passent dessous. */
  let trous = '';
  const trouer = () => {
    const o = hote.getBoundingClientRect();
    let t = '';
    for (const e of dessus ? hote.querySelectorAll<HTMLElement>(dessus) : []) {
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const x = b.left - o.left, y = b.top - o.top, r = Math.min(parseFloat(getComputedStyle(e).borderRadius) || 0, b.width / 2, b.height / 2) * (b.width / (e.offsetWidth || b.width)), n = (q: number) => q.toFixed(1);
      t += `M${n(x + r)} ${n(y)}H${n(x + b.width - r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}V${n(y + b.height - r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}H${n(x + r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}V${n(y + r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`;
    }
    if (t === trous) return;
    trous = t;
    el.style.clipPath = t ? `path(evenodd, "M0 0H${W}V${HT}H0Z${t}")` : '';
  };
  const doux = (u: number) => u * u * (3 - 2 * u);
  const P = new Float32Array(SOMMETS * 3);
  /** Dessine une carte à l'avancement u (0 à 1) de son geste. */
  const peindre = (v: Vol, u: number, opacite: number) => {
    const G = GESTES[v.geste], m = maillage(v.geste), q = Math.min(N - 1.0001, u * (N - 1)), k = Math.floor(q), f = q - k, A = k * SOMMETS * 3, B = A + SOMMETS * 3;
    const av = G.av[k] + (G.av[k + 1] - G.av[k]) * f, ht = Math.max(0, G.ht[k] + (G.ht[k + 1] - G.ht[k]) * f), s = doux(Math.min(1, Math.max(0, av)));
    const taille = (v.de.h + (v.a.h - v.de.h) * s) * (1 + ht * 0.34), d = Math.hypot(v.a.x - v.de.x, v.a.y - v.de.y);
    const cx = v.de.x + (v.a.x - v.de.x) * av, cy = v.de.y + (v.a.y - v.de.y) * av - ht * Math.min(64, 22 + d * 0.16);
    const rot = -(((v.de.rot ?? 0) + ((v.a.rot ?? 0) - (v.de.rot ?? 0)) * s) * Math.PI) / 180, couche = (((v.de.couche ?? 0) + ((v.a.couche ?? 0) - (v.de.couche ?? 0)) * s) * Math.PI) / 180;
    const cr = Math.cos(rot), sr = Math.sin(rot), cc = Math.cos(couche), sc = Math.sin(couche);
    for (let i = 0; i < SOMMETS; i++) {
      const x = (m[A + i * 3] * (1 - f) + m[B + i * 3] * f) / E, y = (m[A + i * 3 + 1] * (1 - f) + m[B + i * 3 + 1] * f) / E, z = (m[A + i * 3 + 2] * (1 - f) + m[B + i * 3 + 2] * f) / E;
      const x1 = x * cr - y * sr, y1 = x * sr + y * cr;
      P[i * 3] = x1 * taille;
      P[i * 3 + 1] = (y1 * cc + z * sc) * taille;
      P[i * 3 + 2] = (z * cc - y1 * sc) * taille;
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      const n = j * C + i, g = (j * C + Math.max(0, i - 1)) * 3, dr = (j * C + Math.min(C - 1, i + 1)) * 3, hh = (Math.max(0, j - 1) * C + i) * 3, b = (Math.min(R - 1, j + 1) * C + i) * 3;
      const ax = P[dr] - P[g], ay = P[dr + 1] - P[g + 1], az = P[dr + 2] - P[g + 2], bx = P[hh] - P[b], by = P[hh + 1] - P[b + 1], bz = P[hh + 2] - P[b + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = (Math.hypot(nx, ny, nz) || 1) * (nz < 0 ? -1 : 1);
      nx /= l; ny /= l; nz /= l;
      // La lumière vient d'en haut à gauche, comme sur le plateau ; le vernis accroche un reflet quand la carte se cambre.
      const lum = -0.36 * nx + 0.5 * ny + 0.79 * nz, z = P[n * 3 + 2], per = 1100 / (1100 - z);
      S[n * 7] = cx + P[n * 3] * per;
      S[n * 7 + 1] = cy - P[n * 3 + 1] * per;
      S[n * 7 + 2] = z;
      S[n * 7 + 5] = Math.min(1.03, 0.76 + 0.34 * Math.max(0, lum));
      S[n * 7 + 6] = 0.5 * Math.max(0, -0.19 * nx + 0.27 * ny + 0.944 * nz) ** 60 * Math.min(1, ht * 3 + Math.abs(nx) + Math.abs(ny));
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture(null));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, v.carte ? texture(v.carte, v.main) : texture(null));
    gl.uniform2f(uT, W, HT);
    // D'abord l'ombre, couchée sur la table : la même feuille, décalée du côté opposé à la lumière.
    const ox = taille * (0.04 + ht * 0.34), oy = taille * (0.06 + ht * 0.42);
    for (let i = 0; i < SOMMETS; i++) { S[i * 7] += ox; S[i * 7 + 1] += oy; }
    gl.disable(gl.DEPTH_TEST);
    gl.uniform1f(uO, 1);
    gl.uniform1f(uA, opacite * (0.34 - ht * 0.14));
    gl.bufferData(gl.ARRAY_BUFFER, S, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0);
    for (let i = 0; i < SOMMETS; i++) { S[i * 7] -= ox; S[i * 7 + 1] -= oy; }
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(uO, 0);
    gl.uniform1f(uA, opacite);
    gl.bufferData(gl.ARRAY_BUFFER, S, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0);
  };
  const IMPACT = 0.75;
  const tour = () => {
    raf = 0;
    if (!ok) return;
    cadrer();
    trouer();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const t = performance.now();
    for (const q of [...vols]) {
      if (t < q.t0) continue;
      const u = (t - q.t0) / q.ms;
      if (!q.posee && u >= IMPACT) { q.posee = true; q.v.pose?.(); }
      const reste = q.v.fondu ? 1 - (t - q.t0 - q.ms) / q.v.fondu : 0;
      if (u >= 1 && reste <= 0) { vols.splice(vols.indexOf(q), 1); q.fini(); continue; }
      peindre(q.v, Math.min(1, u), u >= 1 ? Math.max(0, reste) : 1);
    }
    if (vols.length) raf = requestAnimationFrame(tour);
    else gl.clear(gl.COLOR_BUFFER_BIT);
  };
  hote.append(el);
  return {
    // L'app redressée à la main (téléphone couché) : les repères de l'écran ne sont plus les siens, on garde la carte plate.
    get pret() { return ok && !document.documentElement.dataset.rot; },
    voler: (v) => new Promise((fin) => {
      const ms = v.ms ?? GESTES[v.geste].ms, delai = v.delai ?? 0;
      const q = { v, t0: performance.now() + delai, ms, posee: false, fini: () => { clearTimeout(garde); fin(); } };
      // L'onglet passé en arrière-plan ne dessine plus : le vol se termine quand même.
      const garde = setTimeout(() => { const i = vols.indexOf(q); if (i < 0) return; vols.splice(i, 1); if (!q.posee) v.pose?.(); fin(); }, delai + ms + (v.fondu ?? 0) + 250);
      vols.push(q);
      if (!raf) raf = requestAnimationFrame(tour);
    }),
    stop: () => {
      cancelAnimationFrame(raf);
      raf = 0;
      ok = false;
      vols.length = 0;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      el.remove();
    },
  };
}
