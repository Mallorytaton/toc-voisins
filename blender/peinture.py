"""Peint le dessus du plateau (bois, chemin marqueté, feutre, cernes d'encre) et son masque de teinte, depuis geometrie.json.
Usage : python blender/peinture.py <dossier de travail>
Le relief, la lumière et les ombres viennent ensuite de Blender (plateau.py) : ici, que des couleurs à plat."""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw

ICI = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
G = json.load(open(os.path.join(ICI, 'geometrie.json')))
S = 8          # pixels par unité du plateau
W = 360 * S
INK = (22, 19, 31)
rng = np.random.default_rng(7)


def bruit(nx, ny):
    """Bruit lisse en [0, 1], nx × ny cases, agrandi à la taille du plateau."""
    a = rng.random((ny, nx)).astype('float32')
    return np.clip(np.asarray(Image.fromarray(a, mode='F').resize((W, W), Image.BICUBIC), dtype='float32'), 0, 1)


def mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + np.array(b, dtype='float32') * t


def masque(dessine):
    """Un masque antialiasé dessiné au double de la taille."""
    im = Image.new('L', (W * 2, W * 2), 0)
    dessine(ImageDraw.Draw(im), S * 2)
    return np.asarray(im.resize((W, W), Image.LANCZOS), dtype='float32') / 255


def rond(d, k, x, y, r, f=255):
    d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=f)


def pastille(d, k, b, plus, f=255):
    """Rectangle arrondi tourné (maison ou réserve), élargi de `plus`."""
    cx, cy, w, h, rot = b['x'] + b['w'] / 2, b['y'] + b['h'] / 2, b['w'] + 2 * plus, b['h'] + 2 * plus, math.radians(b['rot'])
    r = min(b['r'] + plus, w / 2, h / 2)
    pts = []
    for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(13):
            a = math.radians(a0 + i * 7.5)
            px, py = qx * (w / 2 - r) + r * math.cos(a), qy * (h / 2 - r) + r * math.sin(a)
            pts.append(((cx + px * math.cos(rot) - py * math.sin(rot)) * k, (cy + px * math.sin(rot) + py * math.cos(rot)) * k))
    d.polygon(pts, fill=f)


def peindre(N):
    g = G['g%d' % N]
    hs, ss = (12, 15) if N == 4 else (10.5, 13)
    yy, xx = np.mgrid[0:W, 0:W].astype('float32') / S
    # Le bois : un aplat chaud, des veines dessinées comme au pinceau (deux tons), des planches à peine marquées.
    im = np.ones((W, W, 3), dtype='float32') * np.array((246, 176, 92), dtype='float32')
    large, fin = bruit(5, 9), bruit(9, 40)
    champ = yy + 46 * (large - .5) + 5 * (fin - .5)
    veine = np.abs(((champ / 9.5) % 1) - .5) * 2
    im = mix(im, (232, 154, 68), np.clip((veine - .86) * 11, 0, 1) * (.35 + .5 * bruit(6, 26)))
    im = mix(im, (255, 200, 126), np.clip((.2 - veine) * 6, 0, 1) * .55 * bruit(7, 30))
    # Trame de points BD : elle naît au fond du plateau et s'éteint vers le joueur.
    p = 7.2
    dots = np.hypot((xx + (np.floor(yy / p) % 2) * p / 2) % p - p / 2, yy % p - p / 2)
    rayon = 2.1 * np.clip(1 - yy / 175, 0, 1) ** .8
    im = mix(im, (214, 132, 48), np.clip((rayon - dots) * S * .6 + .5, 0, 1) * (rayon > .25) * .6)
    # Le chemin : une marqueterie claire qui relie les trous du circuit.
    tr = [tuple(q) for q in g['track']]
    def chemin(larg):
        def f(d, k):
            d.line([(x * k, y * k) for x, y in tr + [tr[0], tr[1]]], fill=255, width=int(larg * k), joint='curve')
            for x, y in tr:
                rond(d, k, x, y, larg / 2)
        return f
    lw = hs + 8
    im = mix(im, (196, 116, 42), masque(chemin(lw + 2.4)))
    route = masque(chemin(lw))
    im = mix(im, (255, 214, 148), route)
    im = mix(im, (249, 200, 126), route * np.clip((veine - .8) * 7, 0, 1) * .8)
    # Le centre : un feutre bleu nuit à rayons, cerclé d'un jonc jaune.
    R = 75 if N == 4 else 52.5
    d0 = np.hypot(xx - 180, yy - 180)
    ang = (np.degrees(np.arctan2(yy - 180, xx - 180)) + 3.75) % 15
    aa = lambda r: np.clip((r - d0) * S * .6 + .5, 0, 1)
    im = mix(im, INK, aa(R + 2.2))
    im = mix(im, (255, 207, 31), aa(R - .6))
    im = mix(im, INK, aa(R - 5.2))
    feutre = aa(R - 6.8)
    im = mix(im, (43, 40, 128), feutre)
    im = mix(im, (58, 54, 158), feutre * (np.abs(ang - 7.5) < 3.75) * np.clip((d0 - 10) / 10, 0, 1))
    q = 5.2
    pts = np.hypot((xx + (np.floor(yy / q) % 2) * q / 2) % q - q / 2, yy % q - q / 2)
    rr = 1.9 * np.clip((d0 - (R - 40)) / 34, 0, 1)
    im = mix(im, (30, 27, 96), feutre * np.clip((rr - pts) * S * .6 + .5, 0, 1) * (rr > .25) * .8)
    # Les cernes d'encre : trous, départs, maisons et réserves.
    trous, encre, anneau = [], [], []
    for i, (x, y) in enumerate(tr):
        (anneau if i % 16 == g['sj'] else trous).append((x, y))
    def cernes(d, k):
        for a in g['arms']:
            pastille(d, k, a['rpad'], 2.1), pastille(d, k, a['lpad'], 2.1)
        for x, y in trous:
            rond(d, k, x, y, hs / 2 + 1.5)
        for x, y in anneau:
            rond(d, k, x, y, ss / 2 + 4.1)
    im = mix(im, INK, masque(cernes))
    # Autour des trous de départ, un anneau à la couleur du joueur : blanc ici, teinté dans le jeu.
    def bagues(d, k):
        for x, y in anneau:
            rond(d, k, x, y, ss / 2 + 2.7)
            rond(d, k, x, y, ss / 2 + .3, 0)
    b = masque(bagues)
    im = mix(im, (245, 245, 245), b)
    # Le bord du plateau : une baguette plus foncée, puis le trait d'encre.
    r = 40
    qx, qy = np.abs(xx - 180) - (180 - r), np.abs(yy - 180) - (180 - r)
    bord = r - (np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0))
    im = mix(im, (255, 222, 160), np.clip((5.4 - bord) * S * .6 + .5, 0, 1) * .9)
    im = mix(im, (206, 124, 46), np.clip((4.5 - bord) * S * .6 + .5, 0, 1))
    im = mix(im, INK, np.clip((2.9 - bord) * S * .6 + .5, 0, 1))
    Image.fromarray(np.clip(im, 0, 255).astype('uint8')).save(f'{OUT}/peinture{N}.png')
    Image.fromarray((b * 255).astype('uint8')).save(f'{OUT}/teinte{N}.png')


for n in (4, 6):
    peindre(n)
    print('peint', n)
