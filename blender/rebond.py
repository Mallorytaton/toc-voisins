"""Les objets des cartes Rebondissement, image par image : le rocher du Barrage, le drapeau de la Trêve, le boomerang, la cape,
et la loupe du Pickpocket (une seule image, son verre reste vide : le jeu y montre les cartes en plus grand).
Usage : blender -b --factory-startup --python blender/rebond.py -- <dossier de travail> [rocher|drapeau|boomerang|cape|loupe …]
Puis : python blender/planches_rebond.py <dossier de travail>"""
import bmesh, bpy, math, os, random, sys
from mathutils import Euler, Vector, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import ENCRE, args, cerner, dessine, lin, rendre, scene, uni

OUT, QUOI = args()[0], args()[1:] or ['rocher', 'drapeau', 'boomerang', 'cape', 'loupe']


def pas(a, b, t):
    t = min(1, max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t)


def maille(nom, bm, mat, trait, lisse=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(nom); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = lisse
    if trait:
        cerner(o, trait)
    return o


def solide(contour, ep, arrondi, mat, trait, nom='s'):
    """Un contour plat mis en volume."""
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y, -ep / 2)) for x, y in contour]); e = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [q for q in e['geom'] if isinstance(q, bmesh.types.BMVert)]:
        v.co.z += ep
    o = maille(nom, bm, mat, 0)
    b = o.modifiers.new('b', 'BEVEL'); b.width = arrondi; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40)
    if trait:
        cerner(o, trait)
    return o


def rocher():
    """16 images. 0 à 3 : le rocher posé (il se tasse en touchant le bois) ; 4 à 15 : il se fend et s'éboule."""
    sc, cam = scene(300, 5.4, ech=16); cam.rotation_euler = (math.radians(26), 0, 0); cam.location = (0, -13.1, 26.9)
    mat = dessine('roc', clair=.34, fonce=.42, seuils=(.18, .74)); r = random.Random(7)
    # Un bloc taillé à coups de plans, puis découpé en morceaux : ensemble, ils refont le rocher.
    def bloc(bm):
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.5)
        for v in bm.verts:
            v.co.x *= 1.12; v.co.y *= .92; v.co.z *= 1.02
            v.co *= 1 + .16 * noise.noise(v.co * .9 + Vector((3, 1, 7)))
        for a, b, d in ((0, 1.2, 1.28), (1.1, .5, 1.32), (2.3, .9, 1.3), (3.3, .35, 1.36), (4.4, .8, 1.26), (5.4, .45, 1.34), (.6, 1.45, 1.34)):
            n = Vector((math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b)))
            for v in bm.verts:
                q = v.co.dot(n) - d
                if q > 0:
                    v.co -= n * q
        for v in bm.verts:
            v.co.z = max(v.co.z, -.95)
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(9), verts=bm.verts, edges=bm.edges)
    plans = [(Vector((.25, .1, .2)), Vector((1, .25, .1))), (Vector((-.2, 0, .15)), Vector((-.3, .2, 1))), (Vector((0, .1, 0)), Vector((.2, 1, -.3)))]
    morceaux = []
    for k in range(8):
        bm = bmesh.new(); bloc(bm)
        for j, (c, n) in enumerate(plans):
            s = 1 if k >> j & 1 else -1
            q = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=c, plane_no=n * s, clear_outer=True)
            bords = [e for e in q['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
            if bords:
                bmesh.ops.edgeloop_fill(bm, edges=bords)
        if len(bm.verts) < 4:
            bm.free(); continue
        m = sum((v.co for v in bm.verts), Vector()) / len(bm.verts); bmesh.ops.translate(bm, vec=-m, verts=bm.verts)
        o = maille(f'm{k}', bm, mat, .055); o.color = lin(('#9b93b8', '#a89fc6', '#8d85ab')[k % 3])
        morceaux.append(dict(o=o, m=m, v=Vector((m.x * .95 + r.uniform(-.3, .3), m.y * .9, 2.0 + r.random() * 1.2)), tour=Vector((r.uniform(-3, 3), r.uniform(-3, 3), r.uniform(-3, 3)))))
    # Le bloc entier porte le trait le plus épais ; il disparaît quand le rocher s'ouvre.
    bm = bmesh.new(); bloc(bm); entier = maille('entier', bm, mat, .12); entier.color = lin('#9b93b8')
    # Le panneau « sens interdit », planté devant.
    rouge, blanc = uni('rouge', lin('#ff5433')), uni('blanc', lin('#ffffff')); signe = bpy.data.objects.new('signe', None); sc.collection.objects.link(signe)
    rond = lambda q, n=40: [(q * math.cos(i * math.tau / n), q * math.sin(i * math.tau / n)) for i in range(n)]
    for c, ep, z, m, t in ((rond(.74), .16, 0, blanc, .09), (rond(.62), .05, .1, rouge, 0), ([(-.4, -.13), (.4, -.13), (.4, .13), (-.4, .13)], .05, .15, blanc, .05)):
        o = solide(c, ep, .015, m, t); o.location.z = z; o.parent = signe
    for f in range(16):
        tasse = (0, .13, -.05, 0)[f] if f < 4 else 0
        t = max(0, f - 3) / 12
        entier.hide_render = t > 0
        entier.scale = (1 + tasse * .6, 1 + tasse * .6, 1 - tasse)
        for q in morceaux:
            o = q['o']; o.hide_render = t == 0; s = 1 - pas(.45, 1, t); o.scale = (max(s, .01),) * 3
            p = q['m'] + q['v'] * t * 1.5 + Vector((0, 0, -7.5 * t * t)); p.z = max(p.z, -.95 + .2 * s); o.location = p
            o.rotation_euler = Euler(q['tour'] * t * 1.3)
        signe.location = (0, -1.62 - .9 * t, 1.0 - tasse * .7 + 2.6 * t - 5.6 * t * t); signe.rotation_euler = (math.radians(38) - t * 2.6, t * 1.2, math.radians(4) + t)
        signe.scale = (max(.01, 1 - pas(.5, 1, t)),) * 3
        rendre(f'{OUT}/rocher-{f:02d}.png')


def drapeau():
    """16 images en boucle : le drapeau blanc au cœur rouge, qui claque au vent."""
    sc, _ = scene(300, 5.2, ech=16); toile = dessine('toile', clair=.0, fonce=.2, seuils=(.42, .9), vers=(-.45, .35, .82)); bois = dessine('bois', clair=.35, fonce=.35)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.13, depth=4.6, location=(-1.75, -.05, 0), rotation=(math.pi / 2, 0, 0)); m = bpy.context.object; bpy.ops.object.shade_smooth()
    m.data.materials.append(bois); cerner(m, .085); m.color = lin('#c98342')
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=.24, location=(-1.75, 2.3, 0)); b = bpy.context.object; bpy.ops.object.shade_smooth(); b.data.materials.append(bois); cerner(b, .085); b.color = lin('#ffcf1f')
    NX, NY, W, H = 40, 18, 3.5, 2.15
    onde = lambda u, v, ph: Vector((-1.62 + W * u * (1 - .07 * u), .95 + H * (v - .5) + .16 * u * math.sin(ph + 1.1 - u * 5) - .12 * u * u, .46 * u ** .7 * math.sin(ph - u * 6.6 + v * .7)))
    bm = bmesh.new(); vs = [[bm.verts.new((i / NX, j / NY, 0)) for i in range(NX + 1)] for j in range(NY + 1)]
    for j in range(NY):
        for i in range(NX):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    t = maille('toile', bm, toile, 0, True); t.color = (1, 1, 1, 1); s = t.modifiers.new('e', 'SOLIDIFY'); s.thickness = .05; s.offset = 0; cerner(t, .09)
    base = [v.co.copy() for v in t.data.vertices]
    # Le cœur : une surface à part, qui suit la toile.
    co = [(16 * math.sin(a) ** 3, 13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) for a in (i * math.tau / 60 for i in range(60))]
    def coeur(k, mat, dz):
        bm = bmesh.new(); c = bm.verts.new((.5, .5, 0)); rings = [[bm.verts.new((.5 + x * k * q / W, .52 + y * k * q / H, 0)) for x, y in co] for q in (.25, .5, .75, 1)]
        for i in range(60):
            bm.faces.new((c, rings[0][i], rings[0][(i + 1) % 60]))
            for a, b in zip(rings, rings[1:]):
                bm.faces.new((a[i], b[i], b[(i + 1) % 60], a[(i + 1) % 60]))
        o = maille('coeur', bm, mat, 0, True); return o, [v.co.copy() for v in o.data.vertices], dz
    cs = [coeur(.052, uni('n', ENCRE), .07), coeur(.044, uni('r', lin('#ff5433')), .1)]
    for f in range(16):
        ph = -f * math.tau / 16
        for v, q in zip(t.data.vertices, base):
            v.co = onde(q.x, q.y, ph)
        t.data.update()
        for o, b, dz in cs:
            for v, q in zip(o.data.vertices, b):
                v.co = onde(q.x, q.y, ph) + Vector((0, 0, dz))
            o.data.update()
        rendre(f'{OUT}/drapeau-{f:02d}.png')


def boomerang():
    """16 images : un tour complet du boomerang, penché vers nous."""
    scene(220, 3.9, ech=16); mat = dessine('b', clair=.4, fonce=.36, vers=(-.4, .5, .78)); ext, inte = [], []
    # Deux bras droits et un coude arrondi ; les bouts s'amincissent.
    axe = lambda x: (x, 1.12 * math.sqrt(x * x + .1) - 1.25)
    for i in range(61):
        u = i / 60 * 2 - 1; x0 = u * 1.5; (x, y), (xa, ya), (xb, yb) = axe(x0), axe(x0 - .01), axe(x0 + .01)
        l = math.hypot(xb - xa, yb - ya); nx, ny = (yb - ya) / l, -(xb - xa) / l
        e = (.4 - .1 * abs(u)) * math.sqrt(max(0, 1 - abs(u) ** 14)) + .012
        ext.append((x + nx * e, y + ny * e)); inte.append((x - nx * e * .86, y - ny * e * .86))
    pivot = bpy.data.objects.new('p', None); bpy.context.scene.collection.objects.link(pivot)
    o = solide(ext + inte[::-1], .3, .09, mat, .12); o.color = lin('#d9812f'); o.parent = pivot
    bande = lambda i, j: [ext[k] for k in range(i, j)] + [inte[k] for k in range(j - 1, i - 1, -1)]
    for z in (.17, -.17):
        for i, j, c in ((8, 13, '#ffcf1f'), (47, 52, '#ffcf1f'), (17, 20, '#ff5433'), (40, 43, '#ff5433')):
            s = solide([(x * .985, y * .985 - .004) for x, y in bande(i, j)], .03, .004, uni('c' + c, lin(c)), 0); s.location.z = z; s.parent = pivot
    cadre = bpy.data.objects.new('c', None); bpy.context.scene.collection.objects.link(cadre); pivot.parent = cadre; cadre.rotation_euler = (math.radians(-38), math.radians(14), 0)
    for f in range(16):
        pivot.rotation_euler = (0, 0, -f * math.tau / 16); rendre(f'{OUT}/boomerang-{f:02d}.png')


def cape():
    """16 images en boucle : la cape rouge d'une bille, nouée devant, qui flotte derrière elle."""
    scene(260, 4.6, ech=16); mat = dessine('tissu', clair=.26, fonce=.34, seuils=(.2, .8), vers=(-.4, .45, .8)); NX, NY = 36, 26
    bm = bmesh.new(); vs = [[bm.verts.new((i / NX * 2 - 1, j / NY, 0)) for i in range(NX + 1)] for j in range(NY + 1)]
    for j in range(NY):
        for i in range(NX):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    o = maille('cape', bm, mat, 0, True); o.color = lin('#ff5433'); s = o.modifiers.new('e', 'SOLIDIFY'); s.thickness = .06; s.offset = 0; cerner(o, .11)
    base = [v.co.copy() for v in o.data.vertices]
    for f in range(16):
        ph = f * math.tau / 16
        for v, q in zip(o.data.vertices, base):
            x, t = q.x, q.y; large = .72 + 1.15 * t ** .8
            v.co = Vector((x * large + .1 * t * math.sin(ph + t * 3), 1.2 - 2.7 * t - .22 * t * math.cos(x * math.pi * 2.5) + .13 * t * math.sin(ph + x * 4 + 1), (.34 * math.cos(x * math.pi * 2.5 + .35 * math.sin(ph)) * t + .22 * t * math.sin(ph - t * 4 + x * 1.4)) - .5 * (x * x)))
        o.data.update(); rendre(f'{OUT}/cape-{f:02d}.png')



def loupe():
    """1 image : la loupe du voleur vue de face, le manche en bas à droite. Le centre du verre est à 37 % du bord gauche et du haut."""
    scene(560, 4.0, ech=32); sc = bpy.context.scene; CX, CY = -.52, .52
    or_, rouge, noir = dessine('or', clair=.45, fonce=.36, vers=(-.4, .55, .74)), dessine('manche', clair=.4, fonce=.36, vers=(-.4, .55, .74)), dessine('bague', clair=.4, fonce=.4, vers=(-.4, .55, .74))
    def tour(profil, mat, c, trait, n=96):
        """Un profil (rayon, hauteur) tourné autour de l'axe z."""
        bm = bmesh.new(); k = len(profil); rs = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in profil] for a in (i * math.tau / n for i in range(n))]
        for i in range(n):
            for j in range(k):
                a, b = (i, (i + 1) % n), (j, (j + 1) % k)
                if profil[j][0] + profil[b[1]][0] > 1e-5:
                    bm.faces.new((rs[a[0]][b[0]], rs[a[1]][b[0]], rs[a[1]][b[1]], rs[a[0]][b[1]]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        o = maille('t', bm, mat, trait, True); o.color = lin(c); return o
    # L'anneau.
    rond = [(1.18 + .115 * math.cos(q), .17 * math.sin(q)) for q in (i * math.tau / 24 for i in range(24))]
    tour(rond, or_, '#ffcf1f', .085).location = (CX, CY, 0)
    # Le manche : une bague, puis la poignée renflée, couchés vers le bas à droite.
    axe = bpy.data.objects.new('axe', None); sc.collection.objects.link(axe); axe.location = (CX, CY, 0); axe.rotation_euler = (math.radians(90), 0, math.radians(45))
    def long_(pts):
        return [(0, pts[0][0])] + [(r, z) for z, r in pts] + [(0, pts[-1][0])]
    for pts, mat, c, trait in (([(1.22, .13), (1.24, .16), (1.5, .16), (1.52, .13)], noir, '#8f86b5', .075), ([(1.5, .2), (1.53, .24), (1.62, .24), (1.65, .2)], or_, '#ffcf1f', .075),
                               ([(1.63, .17), (1.7, .2), (1.95, .245), (2.25, .25), (2.45, .235), (2.56, .205), (2.63, .155), (2.665, .09), (2.675, .04)], rouge, '#ff5433', .085)):
        o = tour(long_(pts), mat, c, trait, 72); o.parent = axe; o.rotation_euler = (0, 0, 0)
    rendre(f'{OUT}/loupe-00.png')


for q in QUOI:
    globals()[q](); print('fini', q)
