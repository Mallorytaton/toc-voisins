"""Range les pièces des avatars : trait d'encre autour de chacune, marges retirées, WebP, et leurs cotes dans src/ui/kit/pieces-data.ts.
Usage : python blender/planches_avatar.py <dossier des rendus>"""
import glob, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = [sys.argv[0], sys.argv[1]]
ICI, SRC = os.path.dirname(os.path.abspath(__file__)), sys.argv[1]
DEST = os.path.join(ICI, '..', 'public', 'rendus', 'avatar'); os.makedirs(DEST, exist_ok=True)


def cerner(im, ep):
    """La silhouette élargie de `ep` pixels, à l'encre, derrière l'image."""
    a = np.asarray(im.getchannel('A'), dtype='uint8'); h, w = a.shape; out = a.copy(); n = 40
    for r in (ep, ep * .55):
        for k in range(n):
            dx, dy = round(r * np.cos(k * 2 * np.pi / n)), round(r * np.sin(k * 2 * np.pi / n)); s = np.zeros_like(a)
            s[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = a[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]; out = np.maximum(out, s)
    f = Image.new('RGBA', im.size, (22, 19, 31, 0)); f.putalpha(Image.fromarray(out)); f.alpha_composite(im); return f


cotes, total = {}, 0
for f in sorted(glob.glob(f'{SRC}/av-*.png')):
    nom = os.path.basename(f)[3:-4]; im = Image.open(f).convert('RGBA')
    al = np.asarray(im.getchannel('A'))
    if al.max() < 40:
        print('vide', nom); continue
    im = cerner(im, 11 if nom.startswith('corps') else 9)
    if nom.endswith('-t'):      # une image en gris : le jeu y met la couleur du joueur
        g = np.asarray(im).astype('float32'); v = g[..., :3].mean(-1); g[..., 0] = g[..., 1] = g[..., 2] = v; im = Image.fromarray(g.astype('uint8'), 'RGBA')
    b = im.getchannel('A').point(lambda x: 255 if x > 6 else 0).getbbox(); im = im.crop(b); d = os.path.join(DEST, nom + '.webp')
    im.save(d, quality=84, method=6, alpha_quality=88); cotes[nom] = [b[0], b[1], b[2] - b[0], b[3] - b[1]]; total += os.path.getsize(d)
with open(os.path.join(ICI, '..', 'src', 'ui', 'kit', 'pieces-data.ts'), 'w', encoding='utf8', newline='\n') as o:
    o.write('// Écrit par blender/planches_avatar.py : la place de chaque pièce d’avatar (x, y, largeur, hauteur) dans un cadre de 720 px. Ne pas modifier à la main.\n')
    o.write('export const PIECES: Record<string, [number, number, number, number]> = {\n' + ''.join(f"  '{n}': {v},\n" for n, v in cotes.items()) + '};\n')
print(len(cotes), 'pièces', total // 1024, 'Ko')
