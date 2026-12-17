"""Les effets dessinés image par image : l'explosion du BOUM, le nuage de poussière, l'étoile, le confetti et la pièce.
Usage : blender -b --factory-startup --python blender/effets.py -- <dossier de travail> [explosion|poussiere|etoile|confetti|piece|coupe …]"""
import bmesh, bpy, math, os, random, sys
from mathutils import Euler, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import ENCRE, args, cerner, dessine, encre, lin, rendre, scene, uni

OUT, QUOI = args()[0], args()[1:] or ['explosion', 'poussiere', 'etoile', 'confetti', 'coupe']


def pas(a, b, t):
    t = min(1, max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t)


def sortie(t, p=3):
    return 1 - (1 - min(1, max(0, t))) ** p


def melange(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


def boule_bosselee(nom, graine, mat, ep):
    """Une boule de fumée : une sphère gonflée de quelques bosses."""
    r = random.Random(graine)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1); o = bpy.context.object; o.name = nom
    bosses = [Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized() for _ in range(9)]
    for v in o.data.vertices:
        n = v.co.normalized(); v.co = n * (.86 + .2 * max(max(0, n.dot(b) - .55) / .45 for b in bosses) ** .6)
    bpy.ops.object.shade_smooth(); o.data.materials.append(mat); cerner(o, ep)
    return o


if os.environ.get('TOC_VITRINE'):
    # Pour regarder l'effet dans Blender (barre d'espace) : chaque image devient une clé d'animation, rien n'est rendu.
    def rendre(chemin):
        nom, f = os.path.basename(chemin)[:-4].rsplit('-', 1)
        sc = bpy.context.scene; sc.render.fps = 24; sc.frame_start, sc.frame_end = 1, int(f) + 1
        for o in sc.objects:
            if o.type in ('MESH', 'EMPTY'):
                o.hide_viewport = False
                for c in ('location', 'rotation_euler', 'scale'):
                    o.keyframe_insert(c, frame=int(f) + 1)
                if o.type == 'MESH':
                    o.keyframe_insert('color', frame=int(f) + 1); v = o.hide_render; o.hide_viewport = v; o.keyframe_insert('hide_viewport', frame=int(f) + 1); o.hide_viewport = False
        d = os.path.abspath(os.environ['TOC_VITRINE']); os.makedirs(d, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(d, nom + '.blend'))


def cacher(o, oui):
    o.hide_render = oui


def explosion():
    """24 images : un éclair blanc, une boule de feu qui se gonfle, la fumée qui s'ouvre et se dissipe."""
    sc, _ = scene(360, 7.4, ech=12)
    r = random.Random(11); mat = dessine('fumee', clair=.32, fonce=.26, seuils=(.12, .62))
    feu = [lin(c) for c in ('#fffbe6', '#ffe14a', '#ffa21f', '#ff6a33', '#d9657a', '#b9a3d6', '#e4defa')]
    boules = []
    for i in range(40):
        a = i * 2.39996 + r.random() * .4; q = math.sqrt((i + .5) / 40)
        boules.append(dict(o=boule_bosselee(f'b{i}', i, mat, .12), a=a, q=q, z=r.uniform(-.6, 1.1) * (1.15 - q), s=r.uniform(.68, 1.04) * (1.15 - .38 * q),
                           retard=.05 * r.random(), vif=r.uniform(.85, 1.2), tour=r.uniform(-1, 1)))
    eclats = []
    jaune = dessine('eclat')
    for i in range(16):
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=.17, radius2=0, depth=1.5); o = bpy.context.object; bpy.ops.object.shade_smooth()
        o.data.materials.append(jaune); cerner(o, .07); o.color = lin(('#ffcf1f', '#fffbe6', '#ff7a33')[i % 3])
        eclats.append(dict(o=o, a=i * math.tau / 16 + r.uniform(-.12, .12), v=r.uniform(.85, 1.15), l=r.uniform(.7, 1.25)))
    # L'éclair : une étoile à pointes irrégulières, deux épaisseurs.
    def eclair(n, r1, r2, z, mat):
        bm = bmesh.new(); vs = []
        for i in range(n * 2):
            a = i * math.pi / n; q = (r2 if i % 2 else r1) * (1 - .2 * ((i * 7) % 5) / 5); vs.append(bm.verts.new((q * math.cos(a), q * math.sin(a), 0)))
        bm.faces.new(vs); me = bpy.data.meshes.new('e'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('e', me); sc.collection.objects.link(o); me.materials.append(mat); o.location.z = z
        return o
    flash = [eclair(13, 3.55, 1.95, 5, uni('n', ENCRE)), eclair(13, 3.36, 1.82, 5.1, uni('j', lin('#ffcf1f'))), eclair(11, 2.4, 1.25, 5.2, uni('b', lin('#ffffff')))]
    for f in range(24):
        t = f / 23
        for k, o in enumerate(flash):
            s = (.55, 1, .92, .6)[f] if f < 4 else 0
            cacher(o, s == 0); o.scale = (s or 1,) * 3; o.rotation_euler = (0, 0, .25 * f + k * .05)
        for b in boules:
            u = max(0, (t - b['retard']) / (1 - b['retard']))
            d = sortie(u * 1.25, 3.4) * 2.75 * b['q'] + .12
            # Gonfle d'un coup, tient, puis se dégonfle : les boules du bord disparaissent les premières.
            vie = 1.0 - .30 * b['q']
            s = b['s'] * sortie(u * 5, 2) * (1 - pas(vie * .52, vie, u)) * (1 + .22 * u)
            cacher(b['o'], s < .03)
            b['o'].location = (d * math.cos(b['a'] + b['tour'] * .25 * u), d * math.sin(b['a'] + b['tour'] * .25 * u) + .5 * u * u, b['z'])
            b['o'].scale = (max(s, .001),) * 3; b['o'].rotation_euler = Euler((b['tour'] * u * 1.6, b['tour'] * u, u * 2 * b['tour']))
            # La couleur refroidit avec le temps, et plus vite au bord.
            c = min(5.999, max(0, (u * 7.2 * b['vif'] + b['q'] * 1.5 - .5))); i = int(c)
            b['o'].color = melange(feu[i], feu[i + 1], c - i)
        for e in eclats:
            u = min(1, t / .5); d = .7 + sortie(u, 2.6) * 2.5 * e['v']; s = (1 - pas(.35, 1, u)) * e['l']
            cacher(e['o'], s < .05 or f < 1)
            e['o'].location = (d * math.cos(e['a']), d * math.sin(e['a']), 2.4); e['o'].rotation_euler = (0, math.pi / 2, 0)
            e['o'].rotation_euler = Vector((math.cos(e['a']), math.sin(e['a']), 0)).to_track_quat('Z', 'Y').to_euler()
            e['o'].scale = (max(s, .01), max(s, .01), max(s, .01) * (.6 + .9 * (1 - u)))
        rendre(f'{OUT}/explosion-{f:02d}.png')


def poussiere():
    """10 images : une couronne de petites bouffées blanches qui s'écartent et fondent."""
    scene(128, 5.2, ech=12); r = random.Random(4)
    mat = dessine('p', clair=.6, fonce=.2)
    bs = [dict(o=boule_bosselee(f'p{i}', 50 + i, mat, .13), a=i * math.tau / 9 + r.uniform(-.2, .2), s=r.uniform(.6, .95)) for i in range(9)]
    for f in range(10):
        t = f / 9
        for b in bs:
            b['o'].color = lin('#f3eeff'); d = .55 + 1.2 * sortie(t, 2.2); s = b['s'] * (.55 + .5 * sortie(t * 3)) * (1 - pas(.25, 1, t))
            cacher(b['o'], s < .04); b['o'].location = (d * math.cos(b['a']), d * math.sin(b['a']) * .66 + .3 * t, -math.sin(b['a']))
            b['o'].scale = (max(s, .01),) * 3; b['o'].rotation_euler = (t, t * 2, b['a'])
        rendre(f'{OUT}/poussiere-{f:02d}.png')


def solide(contour, ep, arrondi, mat, trait):
    """Un contour plat mis en volume (étoile, pièce)."""
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y, -ep / 2)) for x, y in contour])
    e = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [q for q in e['geom'] if isinstance(q, bmesh.types.BMVert)]:
        v.co.z += ep
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('s'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('s', me); bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat); b = o.modifiers.new('b', 'BEVEL'); b.width = arrondi; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(50)
    cerner(o, trait); return o


def contour_etoile(r1, r2, n=5):
    return [((r2 if i % 2 else r1) * math.sin(i * math.pi / n), (r2 if i % 2 else r1) * math.cos(i * math.pi / n)) for i in range(n * 2)]


def etoile():
    """12 images : une étoile jaune en volume qui pivote (un demi-tour : elle est pareille des deux côtés)."""
    scene(96, 2.9, ech=16); o = solide(contour_etoile(1.15, .58), .5, .1, dessine('o', clair=.55, fonce=.3, vers=(-.35, .5, .8)), .13); o.color = lin('#ffcf1f')
    for f in range(12):
        o.rotation_euler = (math.radians(12), f * math.pi / 12, math.radians(-8)); rendre(f'{OUT}/etoile-{f:02d}.png')


def confetti():
    """12 images : une languette de papier courbée qui tournoie (blanche : le jeu la teinte)."""
    scene(64, 2.7, ech=16)
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=14, y_subdivisions=2, size=2); o = bpy.context.object
    for v in o.data.vertices:
        v.co.y *= .52; v.co.x *= .98; v.co.z = .42 * math.cos(v.co.x * 1.6)
    bpy.ops.object.shade_smooth(); o.data.materials.append(dessine('c', clair=0, fonce=.3)); s = o.modifiers.new('e', 'SOLIDIFY'); s.thickness = .05; s.offset = 0
    cerner(o, .12); o.color = (1, 1, 1, 1)
    for f in range(12):
        a = f * math.tau / 12; o.rotation_euler = (a, .5 * math.sin(a), .5 + .25 * math.sin(a)); rendre(f'{OUT}/confetti-{f:02d}.png')


def piece():
    """12 images : une pièce frappée d'une étoile."""
    scene(96, 2.9, ech=16); mat = dessine('o', clair=.5, fonce=.32, vers=(-.35, .5, .8))
    o = solide([(1.1 * math.cos(i * math.tau / 48), 1.1 * math.sin(i * math.tau / 48)) for i in range(48)], .34, .08, mat, .13); o.color = lin('#ffc21a')
    for z in (.2, -.2):
        e = solide(contour_etoile(.62, .3), .1, .02, mat, .05); e.parent = o; e.location.z = z; e.color = lin('#fff0a8')
    for f in range(12):
        o.rotation_euler = (math.radians(8), f * math.pi / 12, 0); rendre(f'{OUT}/piece-{f:02d}.png')


def coupe():
    """24 images : la coupe de la victoire, qui tourne (deux anses : un demi-tour suffit)."""
    sc, cam = scene(320, 5.0, ech=16); cam.rotation_euler = (math.radians(-10), 0, 0); cam.location = (0, 5.2, 29.5)
    or_, trait = dessine('or', clair=.6, fonce=.36, vers=(-.5, .45, .75)), .1
    prof = [(0, -2.0), (1.0, -2.0), (1.0, -1.72), (.62, -1.6), (.3, -1.3), (.22, -.95), (.36, -.7), (.8, -.5), (1.12, 0), (1.25, .7), (1.3, 1.35), (1.42, 1.5), (1.3, 1.6), (1.16, 1.42), (1.08, .7), (.9, .1), (0, -.15)]
    bm = bmesh.new(); rs = []
    for x, y in prof:
        rs.append([bm.verts.new((x * math.cos(i * math.tau / 64), y, x * math.sin(i * math.tau / 64))) for i in range(64)] if x else [bm.verts.new((0, y, 0))])
    for a, b in zip(rs, rs[1:]):
        for i in range(64):
            j = (i + 1) % 64
            q = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]; u = []
            [u.append(v) for v in q if v not in u]; bm.faces.new(u)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('c', me); sc.collection.objects.link(o); me.materials.append(or_); sub = o.modifiers.new('lisse', 'SUBSURF'); sub.levels = sub.render_levels = 2; cerner(o, trait); o.color = lin('#ffcf1f')
    pivot = bpy.data.objects.new('p', None); sc.collection.objects.link(pivot); o.parent = pivot
    for s in (1, -1):
        cu = bpy.data.curves.new('a', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .13; cu.bevel_resolution = 5; sp = cu.splines.new('NURBS'); pts = [(1.2, 1.15), (1.75, 1.35), (2.1, .9), (1.9, .25), (1.3, -.1), (.95, -.05)]
        sp.points.add(len(pts) - 1); sp.use_endpoint_u = True; sp.order_u = 4
        for q, (x, y) in zip(sp.points, pts):
            q.co = (s * x, y, 0, 1)
        a = bpy.data.objects.new('a', cu); sc.collection.objects.link(a); bpy.context.view_layer.objects.active = a
        [x.select_set(False) for x in sc.objects]; a.select_set(True); bpy.ops.object.convert(target='MESH'); a = bpy.context.object
        for p in a.data.polygons:
            p.use_smooth = True
        a.data.materials.append(or_); cerner(a, trait); a.color = lin('#ffb91a'); a.parent = pivot
    for z, ry in ((1.3, 0), (-1.3, math.pi)):
        e = solide(contour_etoile(.6, .3), .3, .04, or_, .08); e.parent = pivot; e.location = (0, .55, z); e.rotation_euler = (math.radians(-9 if z > 0 else 9), ry, 0); e.color = lin('#ff5433')
    # Des billes plein la coupe, aux couleurs du jeu.
    bil = dessine('bil', clair=.7, fonce=.35, vers=(-.5, .55, .67), seuils=(.2, .93))
    for i, (x, y, z, c) in enumerate([(-.6, 1.62, .3, '#ff5433'), (.55, 1.66, .45, '#3b5bff'), (0, 1.75, -.5, '#19c6a4'), (.02, 2.0, .28, '#ffcf1f'), (-.55, 1.6, -.5, '#ff7ab8'), (.62, 1.6, -.4, '#9b6bff')]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=.46, location=(x, y, z)); s = bpy.context.object; bpy.ops.object.shade_smooth()
        s.data.materials.append(bil); cerner(s, .08); s.color = lin(c); s.parent = pivot
    pivot.location = (0, -.1, 0)
    for f in range(24):
        pivot.rotation_euler = (0, f * math.tau / 24, 0); rendre(f'{OUT}/coupe-{f:02d}.png')


for q in QUOI:
    globals()[q](); print('fini', q)
