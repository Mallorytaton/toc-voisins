"""Les billes : la lumière (reflets, ombre, éclat du verre) et les motifs qui tournent quand la bille roule.
Usage : blender -b --factory-startup --python blender/billes.py -- <dossier de travail>
Tout est neutre : la couleur du joueur reste celle du jeu, dessous. Chaque motif a 24 images, un tour complet vers le bas."""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import args, lin, rendre, scene, uni

OUT = args()[0]
# ---------- La lumière ----------
sc, cam = scene(256, 2.0, 'CYCLES', 96)
w = bpy.data.worlds.new('ciel'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .2
bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, radius=1); b = bpy.context.object; bpy.ops.object.shade_smooth()
m = bpy.data.materials.new('verre'); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
p.inputs['Base Color'].default_value = (.86, .86, .86, 1); p.inputs['Roughness'].default_value = .55; p.inputs['Specular IOR Level'].default_value = 0
p.inputs['Coat Weight'].default_value = 1; p.inputs['Coat Roughness'].default_value = .1; p.inputs['Coat IOR'].default_value = 1.8
b.data.materials.append(m)


def lampe(x, y, z, l, h, e, r=0):
    """Une fenêtre de lumière qu'on ne voit que dans le reflet du verre."""
    d = bpy.data.lights.new('l', 'AREA'); d.shape = 'RECTANGLE'; d.size = l; d.size_y = h; d.energy = e
    o = bpy.data.objects.new('l', d); sc.collection.objects.link(o); o.location = (x, y, z)
    o.rotation_euler = (-o.location).to_track_quat('-Z', 'Y').to_euler(); o.rotation_euler.rotate_axis('Z', r)
    o.visible_diffuse = False


def soleil(vers, e):
    """La lumière qui modèle la boule, sans reflet."""
    d = bpy.data.lights.new('s', 'SUN'); d.energy = e * math.pi; d.angle = .5
    o = bpy.data.objects.new('s', d); sc.collection.objects.link(o); o.rotation_euler = Vector(vers).to_track_quat('-Z', 'Y').to_euler()
    o.visible_glossy = False


soleil((.5, -.58, -.8), .84)                  # d'en haut à gauche
soleil((-.72, .78, -.2), .5)                    # la lueur qui ressort du verre, à l'opposé
lampe(-2.5, 2.9, 4.0, 3.0, 2.1, 620, .35)      # la fenêtre
lampe(3.4, -3.6, 1.6, 2.4, .55, 60, .1)         # son petit écho
rendre(f'{OUT}/bille-lum.png')

if 'lumiere' in args():
    sys.exit(0)
# ---------- Les motifs ----------
H, W = 512, 1024
v, u = np.mgrid[0:H, 0:W]
lon, lat = (u + .5) / W * math.tau, (v + .5) / H * math.pi
X, Y, Z = np.sin(lat) * np.cos(lon), np.sin(lat) * np.sin(lon), np.cos(lat)
rng = np.random.default_rng(3)


def axe(a, b, c):
    n = math.sqrt(a * a + b * b + c * c); return (X * a + Y * b + Z * c) / n


def doux(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def ruban(t, c, l, f=.02):
    d = np.abs(((t - c + .5) % 1) - .5); return 1 - doux(d, l - f, l + f)


def couche(dest, alpha, coul):
    """Pose une couleur (0 à 1, gamma de l'écran) sur l'image, comme un calque."""
    a0, c0 = dest[..., 3], dest[..., :3]
    a = alpha + a0 * (1 - alpha)
    for i in range(3):
        c0[..., i] = np.where(a > 0, (coul[i] * alpha + c0[..., i] * a0 * (1 - alpha)) / np.maximum(a, 1e-5), 0)
    dest[..., 3] = a


def vide():
    return np.zeros((H, W, 4), dtype='float64')


def semis(n, graine):
    """Des points bien répartis sur la bille, un peu bousculés."""
    r = np.random.default_rng(graine); out = []
    for i in range(n):
        z = 1 - 2 * (i + .5) / n; a = i * 2.39996 + r.random() * .5; q = math.sqrt(1 - z * z)
        out.append((q * math.cos(a), q * math.sin(a), z))
    return out


BLANC, SOMBRE = (1, 1, 1), (.07, .04, .16)
# Pôle du motif légèrement penché : en roulant, les rubans balaient la bille au lieu de tourner sur place.
PX, PY = axe(1, .25, .35), None
ang = np.arctan2(axe(0, 1, -.25), axe(-.3, .25, 1)) / math.tau


def classique():
    t = vide(); eff = np.sqrt(np.clip(1 - PX ** 2, 0, 1))
    k = ang + .16 * PX
    couche(t, ruban(k, .06, .062 * 1) * doux(eff, .12, .5) * .30, SOMBRE)
    couche(t, ruban(k, 0, .07) * doux(eff, .12, .5) * .92, BLANC)
    couche(t, ruban(k, .5, .045) * doux(eff, .12, .5) * .75, BLANC)
    couche(t, ruban(k, .27, .03) * doux(eff, .2, .6) * .6, BLANC)
    couche(t, ruban(k, .76, .035) * doux(eff, .2, .6) * .6, BLANC)
    return t


def rayee():
    t = vide(); a = axe(.45, 1, .2)
    for c in (-.62, 0, .62):
        couche(t, 1 - doux(np.abs(a - c), .13, .16), BLANC)
    return t


def pois():
    t = vide()
    for x, y, z in semis(20, 1):
        couche(t, doux(X * x + Y * y + Z * z, .955, .962), BLANC)
    return t


def voronoi(n, graine):
    d = np.sort(np.stack([np.arccos(np.clip(X * x + Y * y + Z * z, -1, 1)) for x, y, z in semis(n, graine)], 0), 0)
    return d[0], d[1] - d[0]


def cristal():
    t = vide(); pts = semis(16, 5); r = np.random.default_rng(9)
    d = np.stack([X * x + Y * y + Z * z for x, y, z in pts], 0); qui = d.argmax(0); tri = np.sort(d, 0)
    ton = r.random(16)[qui]
    couche(t, np.where(ton > .5, (ton - .5) * 1.1, 0), BLANC); couche(t, np.where(ton <= .5, (.5 - ton) * .5, 0), SOMBRE)
    couche(t, (1 - doux(tri[-1] - tri[-2], .012, .03)) * .85, BLANC)
    return t


def lave():
    t = vide(); d, e = voronoi(15, 4)
    couche(t, np.full_like(X, .62), (.16, .05, .08))
    couche(t, 1 - doux(e, .13, .19), (1, .45, .08)); couche(t, 1 - doux(e, .05, .1), (1, .85, .25))
    return t


def etoile5(x, y, z, r):
    """Une étoile à cinq branches posée sur la bille."""
    n = np.array((x, y, z)); a = np.cross(n, (0, 0, 1) if abs(z) < .9 else (1, 0, 0)); a = a / np.linalg.norm(a); b = np.cross(n, a)
    px, py = X * a[0] + Y * a[1] + Z * a[2], X * b[0] + Y * b[1] + Z * b[2]
    face = X * x + Y * y + Z * z > 0
    th, q = np.arctan2(py, px), np.hypot(px, py)
    s = np.abs(((th / math.tau * 5) % 1) - .5) * 2
    return (1 - doux(q, r * (.45 + .55 * s ** 1.4) - .012, r * (.45 + .55 * s ** 1.4) + .012)) * face


def or_():
    t = vide(); a = axe(.3, 1, .25)
    couche(t, 1 - doux(np.abs(a), .34, .37), (1, .81, .12)); couche(t, (1 - doux(np.abs(np.abs(a) - .35), .035, .055)), (.55, .33, .02))
    couche(t, (1 - doux(np.abs(a - .2), .03, .05)) * .8, (1, .95, .62))
    n = np.array((.3, 1, .25)) / np.linalg.norm((.3, 1, .25)); e1 = np.cross(n, (0, 0, 1)); e1 /= np.linalg.norm(e1); e2 = np.cross(n, e1)
    for i in range(5):
        c = e1 * math.cos(i * math.tau / 5) + e2 * math.sin(i * math.tau / 5); couche(t, etoile5(*c, .26), BLANC)
    return t


def galaxie():
    t = vide(); a = axe(.2, 1, .35)
    couche(t, np.full_like(X, .58), (.07, .04, .2))
    bande = np.exp(-((a + .12 * np.sin(ang * math.tau * 2)) / .26) ** 2)
    couche(t, bande * .75, (.78, .42, 1)); couche(t, np.exp(-((a + .12 * np.sin(ang * math.tau * 2)) / .1) ** 2) * .9, (1, .86, 1))
    for i, (x, y, z) in enumerate(semis(34, 8)):
        r = (.06, .1, .045)[i % 3]; couche(t, etoile5(x, y, z, r * 1.7) if i % 3 == 1 else doux(X * x + Y * y + Z * z, math.cos(r), math.cos(r * .6)), BLANC)
    return t


sc, cam = scene(176, 2.0, 'BLENDER_EEVEE', 16)
bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, radius=1); b = bpy.context.object; bpy.ops.object.shade_smooth()
im = bpy.data.images.new('motif', W, H, alpha=True); im.alpha_mode = 'STRAIGHT'
m = uni('motif', (1, 1, 1, 1)); nt = m.node_tree; em = next(n for n in nt.nodes if n.type == 'EMISSION'); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = im; mx = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent')
geo = nt.nodes.new('ShaderNodeNewGeometry'); mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1
nt.links.new(geo.outputs['Backfacing'], inv.inputs[1]); nt.links.new(tx.outputs['Alpha'], mu.inputs[0]); nt.links.new(inv.outputs[0], mu.inputs[1])
nt.links.new(tx.outputs['Color'], em.inputs[0]); nt.links.new(mu.outputs[0], mx.inputs[0]); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(em.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])
m.surface_render_method = 'BLENDED'
b.data.materials.append(m)
for nom, f in (('classique', classique), ('rayee', rayee), ('pois', pois), ('cristal', cristal), ('lave', lave), ('or', or_), ('galaxie', galaxie)):
    im.pixels.foreach_set(f().astype('float32').ravel()); im.update()
    for k in range(24):
        b.rotation_euler = (k * math.tau / 24, 0, 0)      # roule vers le bas de l'écran
        rendre(f'{OUT}/motif-{nom}-{k:02d}.png')
    print('motif', nom)
