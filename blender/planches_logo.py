"""Pose le trait d'encre autour des pièces du logo et les range dans blender/logo (bille.png, T.png, C.png).
Usage : python blender/planches_logo.py <dossier de travail>"""
import os, sys
import numpy as np
from PIL import Image
ICI = os.path.dirname(os.path.abspath(__file__)); DEST = os.path.join(ICI, 'logo'); os.makedirs(DEST, exist_ok=True)
# Le trait, en pixels du rendu : la même épaisseur partout une fois le logo composé (scripts/icones.ts).
for nom, ep in (('bille', 78), ('T', 34), ('C', 34)):
    im = Image.open(os.path.join(sys.argv[1], f'logo-{nom}.png')).convert('RGBA')
    g = Image.new('RGBA', (1360, 1360), (0, 0, 0, 0)); g.paste(im, (80, 80)); a = np.asarray(g.getchannel('A')); h, w = a.shape; out = a.copy()
    for r in (ep, ep * .7, ep * .4):
        for k in range(72):
            dx, dy = round(r * np.cos(k * np.pi / 36)), round(r * np.sin(k * np.pi / 36)); s = np.zeros_like(a)
            s[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = a[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]; out = np.maximum(out, s)
    f = Image.new('RGBA', g.size, (22, 19, 31, 0)); f.putalpha(Image.fromarray(out)); f.alpha_composite(g)
    f = f.crop(f.getchannel('A').getbbox()); f.save(os.path.join(DEST, nom + '.png'), optimize=True); print(nom, f.size)
