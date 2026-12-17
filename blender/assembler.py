"""Redresse les rendus du plateau dans son plan et les écrit en WebP pour le jeu.
Usage : python blender/assembler.py <dossier de travail>
Vu de sa place, le rendu a déjà la perspective : on la retire ici (l'inverse de projector dans geom.ts), et le navigateur
la remet en inclinant le plan. Le fond des trous garde ainsi sa vraie profondeur, et l'inclinaison, le zoom et les pliants
marchent comme avant. Là où la couleur du joueur doit apparaître, l'image ne garde que les ombres et les reflets."""
import json, math, os, sys
import numpy as np
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
DEST = os.path.join(ICI, '..', 'public', 'rendus')
os.makedirs(DEST, exist_ok=True)
V = json.load(open(os.path.join(ICI, 'geometrie.json')))['seated']
CADRE, T, SUR = 400, 1200, 2


def lire(f):
    a = np.asarray(Image.open(f).convert('RGBA'), dtype='float32') / 255
    a[..., :3] *= a[..., 3:]     # couleurs prémultipliées : pas de liseré sur les bords
    return a


def prendre(a, px, py):
    h, w = a.shape[:2]
    px, py = np.clip(px - .5, 0, w - 1.001), np.clip(py - .5, 0, h - 1.001)
    x0, y0 = px.astype(int), py.astype(int)
    fx, fy = (px - x0)[..., None], (py - y0)[..., None]
    return (a[y0, x0] * (1 - fx) + a[y0, x0 + 1] * fx) * (1 - fy) + (a[y0 + 1, x0] * (1 - fx) + a[y0 + 1, x0 + 1] * fx) * fy


def redresser(a, vue):
    n = T * SUR
    yy, xx = (np.mgrid[0:n, 0:n].astype('float32') + .5) * 360 / n
    if vue == 'assis':
        k, d, t = V['k'], V['dist'], math.radians(V['deg'])
        X, Y = (xx - 180) * k, (yy - 180) * k
        s = d / (d - Y * math.sin(t))
        sx, sy = X * s, Y * math.cos(t) * s
    else:
        sx, sy = xx - 180, yy - 180
    e = a.shape[0] / CADRE
    r = prendre(a, (sx + CADRE / 2) * e, (sy + CADRE / 2) * e)
    qx, qy = np.abs(xx - 180) - 140, np.abs(yy - 180) - 140
    bord = 40 - (np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0))
    r = r * np.clip(bord * n / 360 + .5, 0, 1)[..., None]
    return r.reshape(T, SUR, T, SUR, 4).mean((1, 3))


for N in (4, 6):
    for vue in ('assis', 'dessus'):
        f = f'{OUT}/lum{N}-{vue}.png'
        if not os.path.exists(f):
            continue
        lum, m = redresser(lire(f), vue), redresser(lire(f'{OUT}/masque{N}-{vue}.png'), vue)[..., :1]
        rgb, al = lum[..., :3], lum[..., 3:]
        v = rgb.mean(-1, keepdims=True) / np.maximum(al, 1e-4)
        # Zone teintée : sombre = voile d'encre ; au-dessus du blanc mat = reflet blanc.
        mat = .97
        ombre, reflet = np.clip(1 - v / mat, 0, 1) * .9, np.clip((v - mat) / (1 - mat), 0, 1) * .55
        encre = np.array([74, 14, 26], dtype='float32') / 255   # une ombre chaude : le jaune ne vire pas à l'olive
        va = np.maximum(ombre, reflet)
        vrgb = np.where(ombre > reflet, encre * ombre, reflet)
        pre = rgb * (1 - m) + vrgb * m * al
        a = al * (1 - m) + va * m * al
        out = np.concatenate([np.where(a > 1e-4, pre / np.maximum(a, 1e-4), 0), a], -1)
        im = Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype('uint8'), 'RGBA')
        dst = os.path.join(DEST, f'plateau{N}-{vue}.webp')
        im.save(dst, quality=86, method=6, alpha_quality=90)
        print(os.path.basename(dst), os.path.getsize(dst) // 1024, 'Ko')
