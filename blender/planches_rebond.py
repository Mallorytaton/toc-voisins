"""Range les images de blender/rebond.py en planches WebP et écrit leurs cotes dans src/ui/rebond-data.ts.
Usage : python blender/planches_rebond.py <dossier de travail>"""
import glob, os, sys
import numpy as np
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; DEST = os.path.join(ICI, '..', 'public', 'rendus')


def reduire(im, px):
    a = np.asarray(im.convert('RGBA'), dtype='float32') / 255; a = a.copy(); a[..., :3] *= a[..., 3:]
    b = np.stack([np.asarray(Image.fromarray(a[..., i], mode='F').resize((px, px), Image.LANCZOS)) for i in range(4)], -1)
    al = np.clip(b[..., 3:], 0, 1); rgb = np.where(al > 1e-3, b[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(np.concatenate([rgb, al], -1), 0, 1) * 255 + .5).astype('uint8'), 'RGBA')


lignes = []
for nom, px in (('rocher', 220), ('drapeau', 220), ('boomerang', 160), ('cape', 160)):
    fs = sorted(glob.glob(f'{OUT}/{nom}-[0-9][0-9].png')); cols = 4; rangs = -(-len(fs) // cols)
    if not fs:
        sys.exit('il manque ' + nom)
    im = Image.new('RGBA', (cols * px, rangs * px))
    for i, f in enumerate(fs):
        im.paste(reduire(Image.open(f), px), ((i % cols) * px, (i // cols) * px))
    f = os.path.join(DEST, f'rebond-{nom}-film.webp'); im.save(f, quality=84, method=6, alpha_quality=88); print(nom, os.path.getsize(f) // 1024, 'Ko')
    lignes.append(f"  'rebond-{nom}-film': [{cols}, {rangs}, {len(fs)}, {px}],\n")
# La loupe du Pickpocket : une seule image, posée telle quelle.
f = os.path.join(DEST, 'rebond-loupe.webp'); reduire(Image.open(f'{OUT}/loupe-00.png'), 420).save(f, quality=88, method=6, alpha_quality=92); print('loupe', os.path.getsize(f) // 1024, 'Ko')
with open(os.path.join(ICI, '..', 'src', 'ui', 'rebond-data.ts'), 'w', encoding='utf8', newline='\n') as f:
    f.write('// Écrit par blender/planches_rebond.py. Ne pas modifier à la main.\n/** Planches animées des Rebondissements : colonnes, rangées, nombre d’images, côté d’une image (px). */\nexport const FEUILLES_REBOND = {\n'); f.writelines(lignes); f.write('} as const;\n')
