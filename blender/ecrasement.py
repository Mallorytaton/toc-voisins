"""Une bille en écrase une autre : elle tombe dessus, l'aplatit comme une crêpe, le bois se fend, et la victime gicle.
Usage : blender -b --factory-startup --python blender/ecrasement.py -- <dossier de travail>
Trois couches pour chaque image : la bille qui frappe (a) et celle qui subit (b), neutres (le jeu leur donne leur couleur),
et les effets (e) : fentes du bois, éclats, poussière, étoiles, ombres. (TOC_VITRINE=fichier.blend : la scène à regarder)"""
import bmesh, bpy, math, os, random, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import ENCRE, args, cerner, dessine, lin, scene, uni

OUT = args()[0] if '--' in sys.argv else ''
N, r = 16, random.Random(8)
sc, cam = scene(360, 7.6, ech=16)
# On regarde le plateau de sa place : 40 degrés entre le regard et la verticale du bois, comme dans le jeu.
E = math.radians(40); cam.location = (0, -30 * math.sin(E), 30 * math.cos(E)); cam.rotation_euler = (E, 0, 0); cam.data.shift_y = .16
sc.render.fps = 24; sc.frame_start, sc.frame_end = 1, N
for a in (('l', (-.45, -.35, .82)),):
    vers = a[1]


def bille(nom):
    """Une bille de verre neutre, avec deux rubans clairs qui montrent qu'elle tourne et se déforme."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=1); o = bpy.context.object; o.name = nom; bpy.ops.object.shade_smooth()
    m = dessine(nom, clair=.9, fonce=.42, vers=vers, seuils=(.05, .955), par_objet=True, ombre=(0, 0, 0, 1)); nt = m.node_tree
    co, sep = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(co.outputs['Object'], sep.inputs[0])
    add = nt.nodes.new('ShaderNodeMath'); add.operation = 'MULTIPLY_ADD'; add.inputs[1].default_value = .35; nt.links.new(sep.outputs['X'], add.inputs[0]); nt.links.new(sep.outputs['Z'], add.inputs[2])
    ab = nt.nodes.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; nt.links.new(add.outputs[0], ab.inputs[0])
    lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = .17; nt.links.new(ab.outputs[0], lt.inputs[0])
    oi = next(n for n in nt.nodes if n.type == 'OBJECT_INFO'); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[7].default_value = (1, 1, 1, 1); nt.links.new(lt.outputs[0], mx.inputs['Factor'])
    cibles = [l.to_socket for l in oi.outputs['Color'].links]; nt.links.new(oi.outputs['Color'], mx.inputs[6])
    for c in cibles: nt.links.new(mx.outputs[2], c)
    o.data.materials.append(m); o.color = (.6, .6, .6, 1); o.rotation_mode = 'QUATERNION'; return o


A, B = bille('frappe'), bille('victime')
pa, pb = (bpy.data.objects.new(n, None) for n in ('a', 'b'))
for p, o in ((pa, A), (pb, B)): sc.collection.objects.link(p); o.parent = p


def plat(nom, pts, z, mat):
    bm = bmesh.new(); bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts]); me = bpy.data.meshes.new(nom); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(nom, me); sc.collection.objects.link(o); me.materials.append(mat); o.location.z = z; return o


effets = []
def effet(o): effets.append(o); return o
encre = uni('trait', ENCRE)
# Les fentes du bois : des éclairs d'encre qui partent du choc.
fentes = []
for i in range(9):
    a = i * math.tau / 9 + r.uniform(-.16, .16); l = r.uniform(2.2, 3.5); n = 5; g, d = [], []
    for k in range(n + 1):
        t = k / n; q = 1.0 + (l - 1.0) * t; e = .13 * (1 - t) + .012; dev = (0, .2, -.16, .14, -.1, 0)[k] * .8; x, y = q * math.cos(a) - dev * math.sin(a), q * math.sin(a) + dev * math.cos(a)
        g.append((x - e * math.sin(a), y + e * math.cos(a))); d.insert(0, (x + e * math.sin(a), y - e * math.cos(a)))
    fentes.append(effet(plat(f'fente{i}', g + d, .01, encre)))
# Les éclats de bois : des copeaux qui sautent.
bois = dessine('copeau', clair=.5, fonce=.4, vers=vers); eclats = []
for i in range(13):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = (r.uniform(.22, .5), r.uniform(.12, .22), .09); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for v in o.data.vertices: v.co.x *= 1.0 if v.co.y > 0 else r.uniform(.3, .8)
    o.data.materials.append(bois); cerner(o, .05); o.color = lin(('#f6b25f', '#ffd694', '#c8762b')[i % 3]); a = i * math.tau / 13 + r.uniform(-.2, .2)
    eclats.append(dict(o=effet(o), a=a, v=r.uniform(2.3, 4.0), h=r.uniform(1.4, 3.2), w=(r.uniform(-9, 9), r.uniform(-9, 9), r.uniform(-9, 9))))
# La poussière : une couronne de bouffées. Les étoiles : celles que voit la victime.
fumee = dessine('poussiere', clair=.5, fonce=.2, vers=vers); bouffees = []
for i in range(12):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(fumee); cerner(o, .09); o.color = lin('#fff6e6')
    bouffees.append(dict(o=effet(o), a=i * math.tau / 12 + r.uniform(-.15, .15), s=r.uniform(.42, .7)))
jaune = dessine('etoile', clair=.6, fonce=.3, vers=vers); etoiles = []
for i in range(5):
    pts = [((.36 if k % 2 == 0 else .17) * math.sin(k * math.pi / 5), (.36 if k % 2 == 0 else .17) * math.cos(k * math.pi / 5)) for k in range(10)]; bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y, -.06)) for x, y in pts]); ex = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [q for q in ex['geom'] if isinstance(q, bmesh.types.BMVert)]: v.co.z += .12
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('et'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('et', me); sc.collection.objects.link(o); me.materials.append(jaune); cerner(o, .06); o.color = lin('#ffcf1f')
    etoiles.append(dict(o=effet(o), a=i * math.tau / 5 + .4, v=r.uniform(2.4, 3.4)))
onde = []
for nom, r0, r1, m in (('onde encre', 1.0, .80, encre), ('onde', .97, .84, uni('blanc', (1, 1, 1, 1)))):
    bm = bmesh.new(); n = 72; e, i_ = [[bm.verts.new((q * math.cos(k * math.tau / n), q * math.sin(k * math.tau / n), 0)) for k in range(n)] for q in (r0, r1)]
    for k in range(n): bm.faces.new((e[k], e[(k + 1) % n], i_[(k + 1) % n], i_[k]))
    me = bpy.data.meshes.new(nom); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(nom, me); sc.collection.objects.link(o); me.materials.append(m); o.location.z = .02 if 'encre' in nom else .03; onde.append(effet(o))


def poser(o, loc, taille, mont=False):
    o.hide_render = o.hide_viewport = not mont and max(taille) < .03; o.location = loc; o.scale = [max(.001, q) for q in taille]


def instant(f):
    """Toute la scène à l'image f. Le contact a lieu à l'image 3 ; la victime gicle à partir de la 7."""
    # Celle qui frappe : étirée dans sa chute, écrasée au contact, puis elle prend la place.
    a = {0: (4.6, .86, 1.3), 1: (3.6, .84, 1.36), 2: (2.5, .86, 1.3), 3: (1.35, 1.12, .8), 4: (1.02, 1.2, .72), 5: (.98, 1.22, .7), 6: (1.12, 1.08, .9), 7: (1.6, .92, 1.16), 8: (1.9, .94, 1.1), 9: (1.7, 1, 1), 10: (1.2, 1.03, .96), 11: (.84, 1.15, .82), 12: (1.0, .95, 1.07), 13: (.97, 1.04, .95), 14: (.94, .99, 1.02), 15: (.95, 1, 1)}[f]
    pa.location = (0, 0, a[0]); pa.scale = (a[1], a[1], a[2])
    from mathutils import Quaternion
    A.rotation_quaternion = Quaternion((.4, 1, .2), .5 + f * .16)
    # Celle qui subit : elle tremble, devient une crêpe, puis gicle vers le haut à droite en tournoyant.
    if f < 3: b = ((.06 * (-1) ** f, 0, .95 - .06 * f), (1 + .04 * f, 1 + .04 * f, 1 - .07 * f))
    elif f < 7: b = ((0, 0, (.42, .27, .24, .34)[f - 3]), ((1.5, 1.82, 1.9, 1.62)[f - 3],) * 2 + ((.42, .25, .22, .34)[f - 3],))
    else: t = (f - 7) / 5; b = ((.9 + t * 4.4, .5 + t * 2.6, 1.1 + t * 4.2 - t * t * .9), ((1.2, .8, 1.1) if f == 7 else (1 - .08 * t,) * 3))
    pb.location, pb.scale = b; pb.rotation_euler = (0, -.5 if f == 7 else 0, 0); B.rotation_quaternion = Quaternion((.2, 1, .5), f * (.1 if f < 7 else .9)); pb_vu = f < 8
    B.hide_render = B.hide_viewport = not pb_vu
    u = max(0, (f - 3) / 12)
    for i, o in enumerate(fentes): s = min(1, max(0, (f - 2.4) / 2.6)); poser(o, (0, 0, .01), (s, s, 1) if f >= 3 and f < 14 else (0, 0, 0))
    for e in eclats:
        t = u * 1.25; q = 1 - (1 - min(1, t)) ** 2; z = e['h'] * 4 * t * (1 - t) if t < 1 else 0; s = 0 if f < 3 else 1 - max(0, (t - .8) / .25)
        poser(e['o'], (e['v'] * q * math.cos(e['a']), e['v'] * q * math.sin(e['a']), max(.06, z)), (max(0, s),) * 3); e['o'].rotation_euler = [w * t for w in e['w']]
    for e in bouffees:
        q = 1 - (1 - u) ** 3; s = 0 if f < 4 else e['s'] * min(1, (f - 3) / 2) * (1 - max(0, (u - .25) / .7)); d = 1.5 + 2.0 * q; poser(e['o'], (d * math.cos(e['a']), d * math.sin(e['a']), .28 + .5 * q), (max(0, s),) * 3)
    for e in etoiles:
        t = max(0, (f - 6) / 9); q = 1 - (1 - t) ** 2; s = 0 if f < 6 else 1 - max(0, (t - .7) / .3); poser(e['o'], (e['v'] * q * math.cos(e['a']), e['v'] * q * math.sin(e['a']), 1.2 + 2.6 * math.sin(math.pi * min(1, t * .8))), (max(0, s),) * 3); e['o'].rotation_euler = (.5, f * .55, f * .3 + e['a'])
    for o in onde: s = 0 if f < 3 or f > 9 else 1.4 + (1 - (1 - (f - 3) / 6) ** 2) * 1.9; poser(o, (0, 0, o.location.z), (s, s, 1))


if os.environ.get('TOC_VITRINE'):
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, -.01)); bpy.context.object.data.materials.append(uni('bois', lin('#f6b25f')))
    A.color, B.color = lin('#ff5433'), lin('#3b5bff')
    for f in range(N):
        instant(f)
        for o in [pa, pb, A, B] + effets:
            for c in ('location', 'scale', 'rotation_quaternion' if o in (A, B) else 'rotation_euler'): o.keyframe_insert(c, frame=f + 1)
            for c in ('hide_render', 'hide_viewport'): o.keyframe_insert(c, frame=f + 1)
    sc.frame_end = N + 8; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.environ['TOC_VITRINE'])); sys.exit(0)

for f in range(N):
    for couche, vus in (('a', [A]), ('b', [B]), ('e', effets)):
        instant(f)
        for o in [A, B] + effets: o.is_holdout = o not in vus
        sc.render.filepath = f'{OUT}/ecrase-{couche}-{f:02d}.png'; bpy.ops.render.render(write_still=True)
print('fini ecrasement')
