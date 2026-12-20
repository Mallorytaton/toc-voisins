"""Cerne d'encre les images de blender/lancers.py, les range en planches WebP et écrit leurs cotes dans src/ui/lancers-data.ts.
Usage : python blender/planches_lancers.py <dossier de travail>"""
import glob, os, sys
import numpy as np
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; DEST = os.path.join(ICI, '..', 'public', 'rendus')


def cerner(im, ep):
    """La silhouette élargie de `ep` pixels, à l'encre, derrière l'image."""
    a = np.asarray(im.getchannel('A'), dtype='uint8'); h, w = a.shape; out = a.copy(); n = 48
    for r in (ep, ep * .55):
        for k in range(n):
            dx, dy = round(r * np.cos(k * 2 * np.pi / n)), round(r * np.sin(k * 2 * np.pi / n)); s = np.zeros_like(a)
            s[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = a[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]; out = np.maximum(out, s)
    f = Image.new('RGBA', im.size, (22, 19, 31, 0)); f.putalpha(Image.fromarray(out)); f.alpha_composite(im); return f


def reduire(im, px):
    """Réduit sans bord gris : les couleurs sont pesées par leur transparence."""
    a = np.asarray(im, dtype='float32') / 255; a = a.copy(); a[..., :3] *= a[..., 3:]
    b = np.stack([np.asarray(Image.fromarray(a[..., i], mode='F').resize((px, px), Image.LANCZOS)) for i in range(4)], -1)
    al = np.clip(b[..., 3:], 0, 1); rgb = np.where(al > 1e-3, b[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(np.concatenate([rgb, al], -1), 0, 1) * 255 + .5).astype('uint8'), 'RGBA')


def teindre(im, ombre, plein, opacite=1.0):
    """L'éclaboussure grise prend une matière : des ombres `ombre` aux pleins `plein`, les reflets restent blancs."""
    a = np.asarray(im).astype('float32'); v = a[..., :3].mean(-1, keepdims=True) / 255; o, p = np.array(ombre, 'float32'), np.array(plein, 'float32')
    t = np.clip((v - .42) / .46, 0, 1) ** 1.3; c = o + (p - o) * t; r = np.clip((v - .93) / .06, 0, 1); a[..., :3] = c + (255 - c) * r; a[..., 3] *= opacite
    return Image.fromarray(a.astype('uint8'), 'RGBA')


# nom de la planche, images de départ, côté (px), épaisseur du trait, colonnes, teinte
PLANCHES = (('tomate', 'tomate', 130, 15, 4, None), ('coeur', 'coeur', 116, 13, 4, None), ('neige', 'neige', 116, 13, 4, None), ('tarte', 'tarte', 130, 12, 4, None), ('ballon', 'ballon', 124, 12, 4, None),
            ('poulet', 'poulet', 150, 12, 4, None), ('bouquet', 'bouquet', 150, 11, 4, None), ('couronne', 'couronne', 130, 12, 4, None), ('reveil', 'reveil', 136, 11, 4, None),
            ('splat', 'splat', 200, 11, 4, None), ('splat-neige', 'splatgris', 200, 11, 4, ((122, 172, 216), (238, 249, 255))), ('splat-creme', 'splatgris', 200, 11, 4, ((206, 150, 84), (255, 243, 216))),
            ('splat-eau', 'splatgris', 200, 11, 4, ((18, 96, 214), (92, 190, 255), .88)))
lignes = []
for nom, source, px, ep, cols, teinte in PLANCHES:
    fs = sorted(glob.glob(f'{OUT}/lancer-{source}-[0-9][0-9].png')); rangs = -(-len(fs) // cols)
    if not fs:
        sys.exit('il manque ' + nom)
    im = Image.new('RGBA', (cols * px, rangs * px))
    for i, f in enumerate(fs):
        q = Image.open(f).convert('RGBA'); q = teindre(q, *teinte) if teinte else q
        im.paste(reduire(cerner(q, ep), px), ((i % cols) * px, (i // cols) * px))
    f = os.path.join(DEST, f'lancer-{nom}.webp'); im.save(f, quality=84, method=6, alpha_quality=88); print(nom, im.size, os.path.getsize(f) // 1024, 'Ko')
    lignes.append(f"  'lancer-{nom}': [{cols}, {rangs}, {len(fs)}, {px}],\n")
# La main : une seule image, en gris neutre (le jeu y met la couleur du joueur, comme sur les avatars).
m = cerner(Image.open(f'{OUT}/lancer-main-00.png').convert('RGBA'), 15); g = np.asarray(m).astype('float32'); v = g[..., :3].mean(-1); g[..., 0] = g[..., 1] = g[..., 2] = v
f = os.path.join(DEST, 'lancer-main.webp'); reduire(Image.fromarray(g.astype('uint8'), 'RGBA'), 260).save(f, quality=86, method=6, alpha_quality=90); print('main', os.path.getsize(f) // 1024, 'Ko')
for nom, px in (('enclume', 230), ('nuage', 240)):
    f = os.path.join(DEST, f'lancer-{nom}.webp'); reduire(cerner(Image.open(f'{OUT}/lancer-{nom}-00.png').convert('RGBA'), 12), px).save(f, quality=86, method=6, alpha_quality=90); print(nom, os.path.getsize(f) // 1024, 'Ko')
with open(os.path.join(ICI, '..', 'src', 'ui', 'lancers-data.ts'), 'w', encoding='utf8', newline='\n') as f:
    f.write('// Écrit par blender/planches_lancers.py. Ne pas modifier à la main.\n/** Planches animées de ce que les billes se lancent : colonnes, rangées, nombre d’images, côté d’une image (px). */\nexport const FEUILLES_LANCERS = {\n' + ''.join(lignes) + '} as const;\n')
