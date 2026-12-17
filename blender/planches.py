"""Range les images rendues par Blender en planches WebP pour le jeu, et écrit leurs cotes dans src/ui/rendus-data.ts.
Usage : python blender/planches.py <dossier de travail>"""
import glob, os, sys
import numpy as np
from PIL import Image, ImageDraw

ICI = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
DEST = os.path.join(ICI, '..', 'public', 'rendus')
os.makedirs(DEST, exist_ok=True)
feuilles, mots = {}, {}


def reduire(im, px):
    """Réduit sans liseré : les couleurs sont pondérées par leur opacité."""
    a = np.asarray(im.convert('RGBA'), dtype='float32') / 255
    a[..., :3] *= a[..., 3:]
    b = np.stack([np.asarray(Image.fromarray(a[..., i], mode='F').resize(px if isinstance(px, tuple) else (px, px), Image.LANCZOS)) for i in range(4)], -1)
    al = np.clip(b[..., 3:], 0, 1)
    rgb = np.where(al > 1e-3, b[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(np.concatenate([rgb, al], -1), 0, 1) * 255 + .5).astype('uint8'), 'RGBA')


def cerner(im, ep):
    """Le trait d'encre : la silhouette de l'image, élargie de `ep` pixels, posée derrière elle."""
    m = im.getchannel('A'); n = 2 * round(ep) + 1
    d = Image.new('L', (n, n)); ImageDraw.Draw(d).ellipse([0, 0, n - 1, n - 1], fill=255)
    a = np.pad(np.asarray(m), round(ep)); out = np.zeros_like(a[: im.height, : im.width]); k = np.asarray(d) > 127
    for y, x in zip(*np.nonzero(k & ~(np.roll(k, 1, 0) & np.roll(k, -1, 0) & np.roll(k, 1, 1) & np.roll(k, -1, 1)))):
        out = np.maximum(out, a[y:y + im.height, x:x + im.width])
    fond = Image.new('RGBA', im.size, (22, 19, 31, 0)); fond.putalpha(Image.fromarray(np.maximum(out, np.asarray(m))))
    fond.alpha_composite(im); return fond


def ecrire(im, nom, q=84):
    f = os.path.join(DEST, nom + '.webp'); im.save(f, quality=q, method=6, alpha_quality=88); print(f'{nom:22} {os.path.getsize(f) / 1024:6.0f} Ko', im.size)


def planche(prefixe, nom, cols, px, q=84, trait=0):
    fs = sorted(glob.glob(f'{OUT}/{prefixe}-[0-9][0-9].png'))
    if not fs:
        return
    rangs = -(-len(fs) // cols); im = Image.new('RGBA', (cols * px, rangs * px))
    for i, f in enumerate(fs):
        source = Image.open(f).convert('RGBA')
        im.paste(reduire(cerner(source, trait) if trait else source, px), ((i % cols) * px, (i // cols) * px))
    ecrire(im, nom, q); feuilles[nom] = (cols, rangs, len(fs), px)


# La lumière des billes : des ombres et des reflets transparents, à poser sur n'importe quelle couleur.
a = np.asarray(reduire(Image.open(f'{OUT}/bille-lum.png'), 160), dtype='float32') / 255
v, al = a[..., :3].mean(-1), a[..., 3]
MAT = .84
ombre, reflet = np.clip(1 - v / MAT, 0, 1) * .95, np.clip((v - MAT) / (1 - MAT), 0, 1) ** 1.15 * .96
sort = np.zeros_like(a); s = ombre > reflet
for i, c in enumerate((78, 12, 40)):
    sort[..., i] = np.where(s, c / 255, 1)
sort[..., 3] = np.maximum(ombre, reflet) * al
ecrire(Image.fromarray((sort * 255 + .5).astype('uint8'), 'RGBA'), 'bille-lumiere', 90)

for skin in ('classique', 'rayee', 'pois', 'cristal', 'lave', 'or', 'galaxie'):
    planche(f'motif-{skin}', f'motif-{skin}', 6, 160, 50)
planche('explosion', 'explosion', 6, 320, 80)
planche('poussiere', 'poussiere', 5, 112, 82)
planche('etoile', 'etoile', 6, 80)
planche('confetti', 'confetti', 6, 48)
planche('coupe', 'coupe', 6, 260, 82)

# Une bille en écrase une autre : les deux billes en gris (le jeu met leur couleur), et les effets.
for couche in 'abe':
    if glob.glob(f'{OUT}/ecrase-{couche}-*.png'):
        planche(f'ecrase-{couche}', f'ecrase-{couche}', 4, 300, 82, trait=5 if couche != 'e' else 0)

for nom, k in (('boum', .8), ('victoire', .8)):
    ls = []
    for i, f in enumerate(sorted(glob.glob(f'{OUT}/mot-{nom}-*.png'))):
        im = cerner(Image.open(f).convert('RGBA'), 11); W, H = im.size; x0, y0, x1, y1 = im.getchannel('A').getbbox()
        ecrire(reduire(im.crop((x0, y0, x1, y1)), (round((x1 - x0) * k), round((y1 - y0) * k))), f'mot-{nom}-{i}', 88)
        ls.append([round(v, 4) for v in (x0 / W, y0 / H, (x1 - x0) / W, (y1 - y0) / H)]); mots[nom] = (round(W / H, 4), ls)

with open(os.path.join(ICI, '..', 'src', 'ui', 'rendus-data.ts'), 'w', encoding='utf8', newline='\n') as f:
    f.write('// Écrit par blender/planches.py : les cotes des images rendues par Blender (public/rendus). Ne pas modifier à la main.\n')
    f.write('/** Planches animées : colonnes, rangées, nombre d’images, côté d’une image (px). */\nexport const FEUILLES = {\n')
    f.writelines(f"  '{n}': [{c}, {r}, {k}, {p}],\n" for n, (c, r, k, p) in feuilles.items())
    f.write('} as const;\n/** Les mots en volume : proportion du cadre, puis la place de chaque lettre dedans (x, y, largeur, hauteur). */\n')
    f.write('export const MOTS: Record<string, { ratio: number; lettres: number[][] }> = {\n')
    f.writelines(f'  {n}: {{ ratio: {r}, lettres: {l} }},\n' for n, (r, l) in mots.items())
    f.write('};\n')
