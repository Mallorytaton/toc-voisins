"""Sculpte et éclaire le plateau dans Blender, puis le rend deux fois : vu de sa place (caméra exacte de la partie) et de dessus.
Usage : blender -b --factory-startup --python blender/plateau.py -- <dossier de travail> <4|6> [échantillons]
Sorties : rendu{N}-{assis|dessus}.png (la lumière) et masque{N}-{assis|dessus}.png (ce qui prend la couleur des joueurs)."""
import bmesh, bpy, json, math, os, sys
from mathutils import Matrix, Vector

ICI = os.path.dirname(os.path.abspath(__file__))
OUT, N = sys.argv[sys.argv.index('--') + 1], int(sys.argv[sys.argv.index('--') + 2])
SPP = int(sys.argv[sys.argv.index('--') + 3]) if len(sys.argv) > sys.argv.index('--') + 3 else 64
D = json.load(open(os.path.join(ICI, 'geometrie.json')))
G, VUE = D['g%d' % N], D['seated']
U = .01       # un pixel du plateau, en unités Blender
hs, ss = (12, 15) if N == 4 else (10.5, 13)

sc = bpy.context.scene
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()


def P(x, y, z=0.0):
    """Du repère du plateau (y vers le bas) à celui de Blender."""
    return Vector(((x - 180) * U, (180 - y) * U, z * U))


# ---------- Matières ----------
def matiere(nom, couleur=None, image=None, rough=.6, spec=.25, teinte=0.0, masque=None):
    """teinte : part de la matière qui prend la couleur du joueur dans le jeu (rendue blanche ici, isolée par le masque)."""
    m = bpy.data.materials.new(nom); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = spec
    if image:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(image); t.extension = 'EXTEND'
        co = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Location'].default_value = (.5, .5, 0); mp.inputs['Scale'].default_value = (1 / (360 * U), 1 / (360 * U), 1)
        nt.links.new(co.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    else:
        b.inputs['Base Color'].default_value = (*[c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in couleur], 1)
    m['teinte'] = teinte; m['masque'] = masque or ''
    return m


hexa = lambda h: [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
bois = matiere('bois', image=f'{OUT}/peinture{N}.png', rough=.6, spec=.08, masque=f'{OUT}/teinte{N}.png')
tranche = matiere('tranche', hexa('#c8762b'))
trou = matiere('trou', hexa('#6b3a1a'), rough=.8, spec=.1)
depart = matiere('depart', hexa('#ffffff'), rough=.35)
auge = matiere('auge', (.93, .93, .93), rough=.35, spec=.5, teinte=1)
creux = matiere('creux', (.62, .62, .62), rough=.5, spec=.3, teinte=1)
feutre = bois

# ---------- La dalle ----------
bm = bmesh.new()
R, E = 40, 22
ring = []
for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
    for i in range(17):
        a = math.radians(a0 + i * 90 / 16)
        ring.append((qx * (180 - R) + R * math.cos(a), qy * (180 - R) + R * math.sin(a)))
haut = bm.faces.new([bm.verts.new((x * U, y * U, 0)) for x, y in ring])
ext = bmesh.ops.extrude_face_region(bm, geom=[haut])
for v in [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]:
    v.co.z = -E * U
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('dalle'); bm.to_mesh(me); bm.free()
dalle = bpy.data.objects.new('dalle', me); sc.collection.objects.link(dalle)
for m in (bois, tranche):
    me.materials.append(m)
for f in me.polygons:
    f.material_index = 0 if f.normal.z > .5 else 1
bv = dalle.modifiers.new('arrondi', 'BEVEL'); bv.width = 2.6 * U; bv.segments = 4; bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(60); bv.material = 0


# ---------- Les creux : un profil tourné (trous) ou suivi (auges) ----------
def outil(nom, formes, mat):
    """Réunit des creux en un seul objet à soustraire. Une forme = une pile de contours fermés, du haut vers le bas."""
    bm = bmesh.new()
    for contours in formes:
        prev = None
        for c in contours:
            vs = [bm.verts.new(p) for p in c]
            if prev is None:
                bm.faces.new(vs)
            else:
                for i in range(len(vs)):
                    bm.faces.new((prev[i], prev[(i + 1) % len(vs)], vs[(i + 1) % len(vs)], vs[i]))
            prev = vs
        bm.faces.new(list(reversed(prev)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(nom); bm.to_mesh(me); bm.free()
    for f in me.polygons:
        f.use_smooth = True
    o = bpy.data.objects.new(nom, me); sc.collection.objects.link(o); me.materials.append(mat)
    o.hide_render = True; o.hide_viewport = False; o.display_type = 'WIRE'
    return o


def bol(x, y, r, prof, z0=0.0):
    """Un trou : un bord adouci puis une cuvette ronde."""
    prof_pts = [(r, z0 + 3), (r, z0)] + [(r - 1.0 * t, z0 - 1.2 * t * t) for t in (.5, 1)]
    r1 = r - 1.0
    prof_pts += [(r1 * math.cos(a), z0 - 1.2 - (prof - 1.2) * math.sin(a)) for a in [math.radians(k * 10) for k in range(1, 9)]]
    return [[P(x + rr * math.cos(t), y + rr * math.sin(t), z) for t in [i * math.tau / 40 for i in range(40)]] for rr, z in prof_pts]


def auge_de(b, prof):
    cx, cy, rot = b['x'] + b['w'] / 2, b['y'] + b['h'] / 2, math.radians(b['rot'])
    out = []
    for moins, z in ((0, 3), (0, 0), (.5, -.35), (.9, -1.1), (1.1, -prof + 1), (1.7, -prof + .3), (2.7, -prof)):
        w, h = b['w'] - 2 * moins, b['h'] - 2 * moins
        r = min(b['r'] - moins, w / 2 - .01, h / 2 - .01)
        c = []
        for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for i in range(13):
                a = math.radians(a0 + i * 7.5)
                px, py = qx * (w / 2 - r) + r * math.cos(a), qy * (h / 2 - r) + r * math.sin(a)
                c.append(P(cx + px * math.cos(rot) - py * math.sin(rot), cy + px * math.sin(rot) + py * math.cos(rot), z))
        out.append(c)
    return out


PA = 3.6
trous = [p for i, p in enumerate(G['track']) if i % 16 != G['sj']]
departs = [p for i, p in enumerate(G['track']) if i % 16 == G['sj']]
dedans = [p for l in G['lanes'] + G['res'] for p in l]
R0 = 75 if N == 4 else 52.5
centre = [[P(180 + r * math.cos(t), 180 + r * math.sin(t), z) for t in [i * math.tau / 128 for i in range(128)]]
          for r, z in ((R0 - 5.6, 3), (R0 - 5.6, 0), (R0 - 6, -1.2), (R0 - 6.2, -3.4), (R0 - 7, -4))]
coupes = [
    outil('auges', [auge_de(a[k], PA) for a in G['arms'] for k in ('rpad', 'lpad')], auge),
    outil('centre', [centre], feutre),
    outil('trous', [bol(x, y, hs / 2, 7.5) for x, y in trous], trou),
    outil('departs', [bol(x, y, ss / 2 + .2, 5) for x, y in departs], depart),
    outil('creux', [bol(x, y, hs / 2 - .2, 5.5, -PA) for x, y in dedans], creux),
]
for c in coupes:
    md = dalle.modifiers.new(c.name, 'BOOLEAN'); md.object = c; md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; md.material_mode = 'TRANSFER'
dg = bpy.context.evaluated_depsgraph_get()
fini = bpy.data.objects.new('plateau', bpy.data.meshes.new_from_object(dalle.evaluated_get(dg), depsgraph=dg))
sc.collection.objects.link(fini)
for o in [dalle] + coupes:
    bpy.data.objects.remove(o)
print('faces', len(fini.data.polygons), [m.name for m in fini.data.materials])

# ---------- Lumière : une surface blanche à plat ressort blanche, la palette du jeu est donc gardée telle quelle ----------
sc.render.engine = 'CYCLES'; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = True
w = bpy.data.worlds.new('ciel'); sc.world = w; w.use_nodes = True
AMB = .5
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = AMB
pivot = bpy.data.objects.new('pivot', None); sc.collection.objects.link(pivot); fini.parent = pivot
# Le soleil vient d'en haut à gauche, comme le reflet et l'ombre des billes dans le jeu.
sol = bpy.data.lights.new('soleil', 'SUN'); sol.angle = math.radians(7)
so = bpy.data.objects.new('soleil', sol); sc.collection.objects.link(so); so.parent = pivot
vers = Vector((.55, -.48, -1)).normalized()
so.rotation_euler = vers.to_track_quat('-Z', 'Y').to_euler()
sol.energy = (1 - AMB) * math.pi / -vers.z

cam = bpy.data.cameras.new('oeil'); co = bpy.data.objects.new('oeil', cam); sc.collection.objects.link(co); sc.camera = co
sc.render.resolution_x = sc.render.resolution_y = 1600
CADRE = 400     # le cadre rendu dépasse un peu du plateau
cam.sensor_fit = 'HORIZONTAL'


def rendre(vue):
    if vue == 'assis':
        # La vue de sa place, aux cotes exactes de projector(SEATED) : mêmes angle, distance et échelle.
        cam.type = 'PERSP'; cam.angle = 2 * math.atan(CADRE / 2 / VUE['dist'])
        co.location = (0, 0, VUE['dist'] * U)
        pivot.rotation_euler = (math.radians(-VUE['deg']), 0, 0); pivot.scale = (VUE['k'],) * 3
    else:
        cam.type = 'ORTHO'; cam.ortho_scale = CADRE * U; co.location = (0, 0, 10)
        pivot.rotation_euler = (0, 0, 0); pivot.scale = (1, 1, 1)
    sc.render.filepath = f'{OUT}/rendu{N}-{vue}.png'
    bpy.ops.render.render(write_still=True)


def masquer():
    """Remplace chaque matière par son masque : blanc là où la couleur du joueur doit apparaître."""
    for m in fini.data.materials:
        nt = m.node_tree; out = nt.nodes['Material Output']; em = nt.nodes.new('ShaderNodeEmission')
        v = m['teinte']; em.inputs[0].default_value = (v, v, v, 1)
        if m['masque']:
            src = next(n for n in nt.nodes if n.type == 'TEX_IMAGE'); t = nt.nodes.new('ShaderNodeTexImage')
            t.image = bpy.data.images.load(m['masque']); t.image.colorspace_settings.name = 'Non-Color'; t.extension = 'EXTEND'
            nt.links.new(src.inputs['Vector'].links[0].from_socket, t.inputs['Vector']); nt.links.new(t.outputs['Color'], em.inputs[0])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
    w.node_tree.nodes['Background'].inputs[1].default_value = 0; sol.energy = 0
    sc.cycles.samples = 24; sc.cycles.use_denoising = False


def vitrine(fichier):
    """La scène à regarder dans Blender : le plateau à ses couleurs, ses billes, la caméra de la partie. Rien n'est rendu."""
    noms = ['coral', 'blue', 'yellow', 'teal'] if N == 4 else ['coral', 'blue', 'rose', 'yellow', 'teal', 'violet']
    moi, me = N // 2, fini.data
    coul = [D['col'][noms[(k - moi) % N]] for k in range(N)]
    idx = {m.name: i for i, m in enumerate(me.materials)}
    base = {idx['auge']: [], idx['creux']: []}
    for k, c in enumerate(coul):
        for i, (nom, ton) in {idx['auge']: ('auge', 'c'), idx['creux']: ('creux', 'd')}.items():
            m = matiere(f'{nom}-{k}', hexa(c[ton]), rough=.35, spec=.5); me.materials.append(m); base[i].append(len(me.materials) - 1)
    ou = [(P(*p[:2]), k) for k in range(N) for p in G['lanes'][k] + G['res'][k]]
    for f in me.polygons:
        if f.material_index in base:
            f.material_index = base[f.material_index][min(ou, key=lambda q: (q[0].xy - f.center.xy).length)[1]]
    for k in range(N):
        v = matiere(f'bille-{k}', hexa(coul[k]['c']), rough=.12, spec=.6); v.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value = 1
        for i, (x, y) in enumerate(G['res'][k]):
            if i == 3:
                x, y = G['track'][(k * 16 + G['sj'] + 5 * k) % len(G['track'])]
            bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=hs * .72 * U, location=P(x, y, (3.2 if i == 3 else 1.0)))
            o = bpy.context.object; bpy.ops.object.shade_smooth(); o.name = f'bille {noms[(k - moi) % N]} {i + 1}'; o.data.materials.append(v); o.parent = pivot
    cam.type = 'PERSP'; cam.angle = 2 * math.atan(CADRE / 2 / VUE['dist']); co.location = (0, 0, VUE['dist'] * U)
    pivot.rotation_euler = (math.radians(-VUE['deg']), 0, 0); pivot.scale = (VUE['k'],) * 3
    bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=fichier)


if os.environ.get('TOC_VITRINE'):
    vitrine(os.path.abspath(os.environ['TOC_VITRINE'])); sys.exit(0)
for v in ('assis', 'dessus'):
    rendre(v)
masquer()
for v in ('assis', 'dessus'):
    os.replace(f'{OUT}/rendu{N}-{v}.png', f'{OUT}/lum{N}-{v}.png')
    rendre(v)
    os.replace(f'{OUT}/rendu{N}-{v}.png', f'{OUT}/masque{N}-{v}.png')
