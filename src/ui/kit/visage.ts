// Le visage des avatars : yeux, sourcils, bouche et petits détails, dessinés pour chaque humeur. Il se pose entre les deux
// images de Blender (la bille derrière ; cheveux, chapeau et lunettes devant). Il reste en dessin pour cligner des yeux,
// suivre la partie du regard et changer d'humeur sans rien recalculer. Repère : 160 × 160, bille centrée en (80, 86), rayon 44.
import type { Humeur } from './perso';
import { type Recette, couleurDe, idDe } from './recette';

const INK = '#16131f';
const X0 = 80, Y0 = 87, DX = 17.8;
const f1 = (n: number) => +n.toFixed(1);
/** Mélange deux couleurs (#rrggbb). */
export function melange(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
  return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join('');
}
const ell = (cx: number, cy: number, rx: number, ry: number, attrs: string) => `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" ${attrs}/>`;
const trait = (d: string, w: number, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const plein = (d: string, c: string, w = 0) => `<path d="${d}" fill="${c}"${w ? ` stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : ''}/>`;
const etoile = (cx: number, cy: number, r: number, q = 0.46) => 'M' + Array.from({ length: 10 }, (_, i) => {
  const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * q : r;
  return `${f1(cx + d * Math.cos(a))} ${f1(cy + d * Math.sin(a))}`;
}).join('L') + 'Z';
const coeur = (cx: number, cy: number, r: number) => `M${f1(cx)} ${f1(cy + r)}C${f1(cx - r * 1.5)} ${f1(cy)} ${f1(cx - r * 0.95)} ${f1(cy - r * 1.15)} ${f1(cx)} ${f1(cy - r * 0.3)}C${f1(cx + r * 0.95)} ${f1(cy - r * 1.15)} ${f1(cx + r * 1.5)} ${f1(cy)} ${f1(cx)} ${f1(cy + r)}Z`;

/** Une paupière : le haut de l'œil, couvert jusqu'à une ligne (h : sa hauteur sous le centre, pente : vers l'extérieur). */
function paupiere(cx: number, cy: number, rx: number, ry: number, h: number, pente: number, peau: string): string {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2 + Math.PI / 2, x = cx + (rx + 0.6) * Math.cos(a), y = cy + (ry + 0.6) * Math.sin(a);
    if (y <= cy + h + pente * (x - cx)) pts.push([x, y]);
  }
  if (pts.length < 3) return '';
  const [g, d] = [pts[0], pts[pts.length - 1]];
  return plein('M' + pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L') + 'Z', peau, 3) + trait(`M${f1(g[0])} ${f1(g[1])}L${f1(d[0])} ${f1(d[1])}`, 4.2);
}

/** Un œil ouvert. petit : iris rétréci (la panique) ; s : -1 à gauche, 1 à droite. */
function oeil(style: string, iris: string, cx: number, s: number, o: { petit?: boolean; dx?: number; dy?: number; grand?: number }, uid: string): string {
  const k = o.grand ?? 1, cy = Y0, sombre = melange(iris, '#140a2a', 0.55);
  const regard = (d: string) => `<g class="rg">${d}</g>`;
  const px = cx + (o.dx ?? 0), py = cy + (o.dy ?? 0);
  const reflets = (r: number) => ell(px - r * 0.36, py - r * 0.52, r * 0.34, r * 0.4, 'fill="#fff"') + ell(px + r * 0.4, py + r * 0.5, r * 0.17, r * 0.19, 'fill="#fff"');
  if (style === 'billes') {
    const r = o.petit ? 4.4 : 8.4 * k;
    return regard(ell(px, py, r, r * 1.28, `fill="${melange(INK, iris, 0.16)}"`) + (o.petit ? '' : ell(px, py + r * 0.62, r * 0.62, r * 0.42, `fill="${iris}" opacity=".75"`)) + reflets(r * 1.02));
  }
  const rx = (style === 'petillants' ? 12.4 : 12) * k, ry = (style === 'petillants' ? 15.2 : 14.2) * k;
  const R = o.petit ? 4.6 : style === 'petillants' ? 10.6 : 8.8, fond = ell(cx, cy, rx, ry, `fill="#fff" stroke="${INK}" stroke-width="3.2"`);
  let pupille = o.petit ? ell(px, py, R * 0.6, R * 0.7, `fill="${INK}"`)
    : style === 'chat' ? ell(px, py, R * 0.26, R * 0.98, `fill="${INK}"`)
      : style === 'etoiles' ? plein(etoile(px, py + 0.6, R * 0.78, 0.5), INK) : style === 'coeurs' ? plein(coeur(px, py + 0.4, R * 0.66), INK)
        : ell(px, py, R * 0.54, R * 0.64, `fill="${INK}"`);
  pupille = regard(ell(px, py, R, R * 1.16, `fill="url(#${uid})" stroke="${sombre}" stroke-width="1.4"`) + pupille + (o.petit ? ell(px - 1.4, py - 2, 1.3, 1.3, 'fill="#fff"') : reflets(R))
    + (style === 'petillants' && !o.petit ? plein(etoile(px + R * 0.36, py + R * 0.52, R * 0.3, 0.42), '#fff') : ''));
  const cils = style === 'cils' ? trait([[-0.35, 1], [0.2, 1.02], [0.72, 0.8]].map(([a, b]) => `M${f1(cx + s * rx * a)} ${f1(cy - ry * b * 0.93)}l${f1(s * (2 + a * 5))} ${f1(-6 + a * 2)}`).join(''), 3.2) : '';
  return fond + ell(cx, cy - ry * 0.62, rx * 0.78, ry * 0.3, `fill="${melange('#ffffff', iris, 0.16)}" opacity=".8"`) + pupille + cils;
}

const fermes = (cils: boolean) => trait([-1, 1].map((s) => `M${f1(X0 + s * DX - 11)} ${Y0 + 4}q11 -16 22 0` + (cils ? `M${f1(X0 + s * DX + s * 10.5)} ${Y0 + 1}l${s * 5} -3` : '')).join(''), 5.2);
const croix = trait([-1, 1].map((s) => `M${f1(X0 + s * DX - 8)} ${Y0 - 8}l16 16m0 -16l-16 16`).join(''), 5.6);

/** Les bouches du visage calme (choisies dans l'atelier). */
const BOUCHES: Record<string, string> = {
  sourire: plein('M67 103.500Q80 108.500 93 103.500Q92.500 119 80 119Q67.500 119 67 103.500Z', '#6b1f2a', 3) + plein('M72.500 114.500Q80 109.500 87.500 114.500Q84.500 118 80 118Q75.500 118 72.500 114.500Z', '#ff8a8f'),
  petit: trait('M70.500 105Q80 114 89.500 105', 4.2),
  chat: trait('M66.500 104.500Q67.500 111.500 73.500 111.500Q79.500 111.500 80 105Q80.500 111.500 86.500 111.500Q92.500 111.500 93.500 104.500', 4),
  dents: plein('M67.500 103.500Q80 108 92.500 103.500Q91.500 118 80 118Q68.500 118 67.500 103.500Z', '#6b1f2a', 3) + plein('M73.800 105.600h6v6.600q-3 1.400 -6 0ZM80.200 105.600h6v6.600q-3 1.400 -6 0Z', '#fff', 1.6),
  langue: trait('M68 104Q80 112 92 104', 4.2) + plein('M78 109.500H89Q90 119 83.500 119Q77.500 119 78 109.500Z', '#ff7a86', 3) + trait('M83.500 111v4', 1.8, '#d94a5c'),
  o: ell(80, 109, 5, 6.2, `fill="#6b1f2a" stroke="${INK}" stroke-width="3"`),
  canine: trait('M69 104.500Q80 112.500 91 103.500', 4.2) + plein('M83.500 108.200L87.800 106.200L87 112.600Z', '#fff', 2),
  moue: plein('M75 106Q77.500 103 80 105.500Q82.500 103 85 106Q82.500 112.500 80 112.500Q77.500 112.500 75 106Z', '#ff5f7e', 2.6) + trait('M75.500 107.500Q80 109.500 84.500 107.500', 1.8),
};
const RIRE = plein('M63.500 101Q80 107.500 96.500 101Q96 122.500 80 122.500Q64 122.500 63.500 101Z', '#6b1f2a', 3.2) + plein('M71 117Q80 110.500 89 117Q85.500 121 80 121Q74.500 121 71 117Z', '#ff8a8f') + plein('M67.500 103.600Q80 108 92.500 103.600L91.600 107.600Q80 111.500 68.400 107.600Z', '#fff');

function details(id: string, poil: string): string {
  const deux = (f: (s: number) => string) => f(-1) + f(1);
  const joues = deux((s) => ell(X0 + s * 29, 102, 7.6, 4.8, 'fill="#ff5f8a" opacity=".42"') + trait(`M${X0 + s * 29 - 3} 103.500l2.400 -3.600M${X0 + s * 29 + 1} 103.500l2.400 -3.600`, 1.5, 'rgba(255,255,255,.75)'));
  switch (id) {
    case 'joues': return joues;
    case 'rousseur': return deux((s) => [[26, 100], [31, 98.5], [29, 103.5], [34, 102]].map(([x, y]) => ell(X0 + s * x, y, 1.5, 1.5, 'fill="#8a3a12" opacity=".6"')).join(''));
    case 'coeurs': return deux((s) => plein(coeur(X0 + s * 30, 101, 5), '#ff4f86', 2));
    case 'moustaches': return joues + trait(deux((s) => `M${X0 + s * 24} 101l${s * 15} -3M${X0 + s * 24} 105.500l${s * 15} 1.500`), 2.4);
    case 'pansement': return joues + `<g transform="rotate(-24 51 101)"><rect x="42" y="97" width="18" height="8" rx="4" fill="#ffd9b0" stroke="${INK}" stroke-width="2.4"/><rect x="48" y="97.600" width="6" height="6.800" fill="#ffc48a"/></g>`;
    case 'etoiles': return deux((s) => plein(etoile(X0 + s * 30, 101, 5.6), '#ffcf1f', 2));
    case 'moustache': return plein('M80 101.500Q72 95.500 66 101Q62 105 57.500 101.500Q60 111 69.500 109.500Q77 108.500 80 104.500Q83 108.500 90.500 109.500Q100 111 102.500 101.500Q98 105 94 101Q88 95.500 80 101.500Z', poil, 2.6);
    default: return '';
  }
}

/** Par-dessus tout, chapeau compris : la goutte de la panique, les étoiles du K.-O. */
export function dessusSvg(humeur: Humeur): string {
  const d = humeur === 'panique' ? `<g class="goutte">${plein('M127 44Q136 57 130 63Q122 65 121 57Q121 51 127 44Z', '#9bdcff', 3)}</g>`
    : humeur === 'ko' ? `<g class="vertige">${plein(etoile(40, 44, 9.5), '#ffcf1f', 3)}${plein(etoile(122, 38, 7.5), '#fff', 3)}${plein(etoile(82, 26, 6.5), '#ffcf1f', 2.6)}</g>` : '';
  return d && `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" aria-hidden="true">${d}</svg>`;
}

let suite = 0;
/**
 * Le visage, en SVG. peau : couleur de la bille (les paupières) ; poil : couleur des cheveux (sourcils, moustache).
 * Les yeux (.yx) clignent et le regard (.rg) se déplace en CSS : voir kit.css.
 */
export function visageSvg(r: Recette, humeur: Humeur, peau: string, poil: string): string {
  const style = idDe(r, 'yeux'), iris = couleurDe(r, 'iris'), id = `v${++suite}`, sombre = melange(poil, INK, 0.62);
  const mou = melange(peau, '#ffffff', 0.12);
  const deux = (f: (s: number, cx: number) => string) => f(-1, X0 - DX) + f(1, X0 + DX);
  const ouverts = (o: Parameters<typeof oeil>[4] = {}) => deux((s, cx) => oeil(style, iris, cx, s, o, id));
  const lourd = style === 'billes' ? 0 : 1;
  let yeux = '', bouche = '', sourcils: [number, number, number, number][] = [];
  // Sourcils : hauteur du bout intérieur, du milieu et du bout extérieur, au-dessus des yeux ; puis leur écart.
  switch (humeur) {
    case 'joie': yeux = fermes(style === 'cils'); bouche = RIRE; sourcils = [[-21, -26, -20, 0], [-21, -26, -20, 0]]; break;
    case 'malin':
      yeux = ouverts({ dx: 2.6, dy: 2.5 }) + (lourd ? deux((s, cx) => paupiere(cx, Y0, 12, 14.2, -3, s * 0.1, mou)) : '');
      bouche = trait('M68 108.500Q81 114 94 101.500M94 101.500Q97 99.500 96.500 96.800', 4.2); sourcils = [[-15, -16, -17, 0], [-21, -27, -22, 0]]; break;
    case 'concentre':
      yeux = ouverts({ dx: 2.4, dy: 3.4 }) + (lourd ? deux((s, cx) => paupiere(cx, Y0, 12, 14.2, -6.5, -s * 0.12, mou)) : '');
      bouche = trait('M70 107Q80 110 91 105.500', 4.2) + plein('M84 107.500Q92 106 92.500 112Q92 117.500 87.500 116.500Q83.500 115 84 107.500Z', '#ff7a86', 2.6); sourcils = [[-15, -19, -20, 0], [-15, -19, -20, 0]]; break;
    case 'furieux':
      yeux = ouverts({ dy: 1.5 }) + (lourd ? deux((s, cx) => paupiere(cx, Y0, 12, 14.2, -4, -s * 0.5, mou)) : '');
      bouche = plein('M68 103.500H92Q96 103.500 96 108V110Q96 115 92 115H68Q64 115 64 110V108Q64 103.500 68 103.500Z', '#fff', 3.2) + trait('M71.500 103.500V115M80 103.500V115M88.500 103.500V115M64 109.200H96', 2.4); sourcils = [[-9, -16, -23, 0], [-9, -16, -23, 0]]; break;
    case 'panique':
      yeux = ouverts({ petit: true, grand: 1.1 });
      bouche = plein('M68.500 108Q71 102 76 104.500Q80.500 101 85 104.500Q90 102.500 91.500 108Q93 117 86.500 117.500Q83 114.500 80 117.500Q76.500 114.500 73 117.500Q67 116.500 68.500 108Z', '#6b1f2a', 3); sourcils = [[-25, -24, -19, 0], [-25, -24, -19, 0]];
      break;
    case 'ko':
      yeux = croix; bouche = trait('M66 109Q70.500 102 75 109T84 109T93 106.500', 4.4);
      break;
    default:
      yeux = ouverts({ dx: 0.8, dy: 0.6 }) + (style === 'dodo' ? deux((s, cx) => paupiere(cx, Y0, 12, 14.2, -4, s * 0.08, mou)) : '');
      bouche = BOUCHES[idDe(r, 'bouche')] ?? BOUCHES.sourire; sourcils = [[-20, -24, -19, 0], [-20, -24, -19, 0]];
  }
  const genre = idDe(r, 'sourcils'), ep = genre === 'epais' ? 7 : 4.4;
  const arcs = genre === 'aucun' ? '' : sourcils.map(([a, m, b], k) => {
    const s = k ? 1 : -1, cx = X0 + s * DX;
    return genre === 'ronds' ? ell(cx + s * 1, Y0 + m + 1, 4.4, 3.2, `fill="${sombre}"`) : trait(`M${f1(cx - s * 9)} ${Y0 + a}Q${f1(cx)} ${Y0 + m - 2} ${f1(cx + s * 10)} ${Y0 + b}`, ep, sombre);
  }).join('');
  const clair = melange(iris, '#ffffff', 0.5), fonce = melange(iris, '#140a2a', 0.45);
  const bouge = humeur !== 'joie' && humeur !== 'ko';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${fonce}"/><stop offset=".55" stop-color="${iris}"/><stop offset="1" stop-color="${clair}"/></linearGradient></defs>`
    + details(idDe(r, 'details'), poil) + `<g${bouge ? ' class="yx"' : ''}>${yeux}</g>` + arcs + bouche + '</svg>';
}
