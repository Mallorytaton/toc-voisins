"""Les gestes des cartes : poser, donner, recevoir, jeter, distribuer. La carte est une vraie feuille souple, animée avec des
clés dans Blender (elle se cambre, se retourne, claque) ; chaque image est ensuite relevée sommet par sommet et écrite dans
src/ui/board/cartes-data.ts. Le jeu rejoue ces gestes avec n'importe quelle carte, d'un point à un autre de l'écran.
Usage : blender -b --factory-startup --python blender/cartes.py          (TOC_VITRINE=fichier.blend : la scène à regarder)"""
import base64, bpy, math, os, sys
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ICI = os.path.dirname(os.path.abspath(__file__))
IMAGES, COLS, RANGS, LARG = 31, 6, 8, 92 / 132

# Les clés : (instant, avance du départ à l'arrivée, hauteur, bascule x, y, z en degrés, cambrure en long, cambrure en large).
# Bascule y = 180 : on voit le dos. Les gestes commencent et finissent à plat.
GESTES = {
    # Une carte abattue : elle se cambre en arrière, tournoie, puis claque sur le paquet et se détend.
    'poser': (560, [(0, 0, 0, 0, 0, 0, 0, 0), (.13, -.03, .10, -20, 0, 4, -46, 0), (.38, .40, .96, 30, -24, 150, 52, 22), (.60, .84, .74, -34, 12, 296, -42, -12),
                    (.75, 1, 0, -5, 0, 360, -24, 0), (.83, 1, .09, 7, 0, 360, 20, 0), (.92, 1, 0, 0, 0, 360, -7, 0), (1, 1, 0, 0, 0, 360, 0, 0)]),
    # La même, jouée par un autre : elle arrive de dos et se retourne au sommet de sa course.
    'abattre': (620, [(0, 0, 0, 0, 180, 0, 0, 0), (.14, .02, .16, -14, 180, -10, -34, 0), (.36, .34, .92, 16, 118, -34, 44, 26), (.58, .80, .84, -26, 18, -16, -44, -18),
                      (.75, 1, 0, -5, 0, 0, -24, 0), (.83, 1, .09, 7, 0, 0, 20, 0), (.92, 1, 0, 0, 0, 0, -7, 0), (1, 1, 0, 0, 0, 0, 0, 0)]),
    # Donnée à son partenaire : elle se retourne pour cacher sa face, plane jusqu'à lui et se pose.
    'donner': (820, [(0, 0, 0, 0, 0, 0, 0, 0), (.12, -.02, .12, -16, -8, 0, -40, 0), (.32, .10, .62, 12, 150, -12, 46, 24), (.52, .42, 1, -14, 196, 12, -30, -16),
                     (.74, .82, .62, 12, 170, -9, 24, 10), (.89, 1.02, .16, -8, 184, 4, -16, 0), (1, 1, 0, 0, 180, 0, 0, 0)]),
    # Reçue : elle plane de dos, puis se dévoile d'un coup de poignet au-dessus de la main.
    'recevoir': (900, [(0, 0, 0, 0, 180, 0, 0, 0), (.18, .08, .46, -14, 172, 12, -30, 0), (.44, .50, 1, 14, 192, -11, 30, 12), (.64, .88, .92, -12, 168, 5, -34, 0),
                       (.80, 1, .58, 10, 40, 0, 50, 34), (.90, 1, .18, -8, -14, -3, -28, -10), (.96, 1, .03, 3, 5, 0, 8, 0), (1, 1, 0, 0, 0, 0, 0, 0)]),
    # Jetée (défausse, donne passée) : elle culbute sans soin et retombe de travers.
    'jeter': (640, [(0, 0, 0, 0, 0, 0, 0, 0), (.12, -.02, .08, -24, 0, -6, -50, 0), (.44, .48, 1, 190, 34, 74, 56, 34), (.72, .94, .42, 338, -16, 148, -48, -18),
                    (.84, 1, 0, 356, 0, 172, -22, 0), (.92, 1, .05, 366, 0, 180, 12, 0), (1, 1, 0, 360, 0, 180, 0, 0)]),
    # Distribuée : un disque qui file en tournant, de dos, à peine bombé.
    'distribuer': (400, [(0, 0, 0, 0, 180, 0, 0, 0), (.25, .22, .72, -16, 180, -120, 20, 14), (.6, .72, .9, 10, 180, -285, -16, 12), (.88, .98, .2, -6, 180, -352, -12, 0), (1, 1, 0, 0, 180, -360, 0, 0)]),
}


def carte(nom):
    """Une carte souple : trajet > bascule > redressement > feuille (cambrée par deux déformations)."""
    sc = bpy.context.scene
    def vide(n, pere=None):
        o = bpy.data.objects.new(f'{nom} {n}', None); o.empty_display_size = .15; sc.collection.objects.link(o); o.parent = pere; return o
    trajet, bascule = vide('trajet'), None
    bascule = vide('bascule', trajet); bascule.rotation_mode = 'ZXY'; droit = vide('droit', bascule); droit.rotation_euler = (math.radians(-90), 0, 0)
    v = [(LARG * (i / (COLS - 1) - .5), 0, .5 - j / (RANGS - 1)) for j in range(RANGS) for i in range(COLS)]
    f = [(j * COLS + i, (j + 1) * COLS + i, (j + 1) * COLS + i + 1, j * COLS + i + 1) for j in range(RANGS - 1) for i in range(COLS - 1)]
    me = bpy.data.meshes.new(nom); me.from_pydata(v, [], f); me.update(); uv = me.uv_layers.new(name='UVMap')
    for l in me.loops:
        x, _, z = v[l.vertex_index]; uv.data[l.index].uv = (x / LARG + .5, z + .5)
    o = bpy.data.objects.new(nom, me); sc.collection.objects.link(o); o.parent = droit
    mods = []
    for n, axe in (('cambrure en long', 'X'), ('cambrure en large', 'Z')):
        m = o.modifiers.new(n, 'SIMPLE_DEFORM'); m.deform_method = 'BEND'; m.deform_axis = axe; m.angle = 0; mods.append(m)
    return o, trajet, bascule, mods


def animer(cles, trajet, bascule, mods, course=(0, 0, 0), leve=.9, debut=1):
    """Pose les clés ; Blender arrondit le mouvement entre elles."""
    depart = trajet.location.copy()
    for t, av, h, rx, ry, rz, bx, bz in cles:
        k = debut + t * (IMAGES - 1); trajet.location = depart + Vector(course) * av + Vector((0, 0, h * leve)); trajet['avance'], trajet['hauteur'] = float(av), float(h)
        trajet.keyframe_insert('location', frame=k); trajet.keyframe_insert('["avance"]', frame=k); trajet.keyframe_insert('["hauteur"]', frame=k)
        bascule.rotation_euler = [math.radians(a) for a in (rx, ry, rz)]; bascule.keyframe_insert('rotation_euler', frame=k)
        for m, a in zip(mods, (bx, bz)):
            m.angle = math.radians(a); m.keyframe_insert('angle', frame=k)


def relever(nom, cles):
    """Rejoue le geste image par image et note la place de chaque sommet autour du centre de la carte."""
    o, trajet, bascule, mods = carte(nom); animer(cles, trajet, bascule, mods); sc = bpy.context.scene; av, ht, P = [], [], []
    for k in range(IMAGES):
        sc.frame_set(1 + k); dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh(); M = e.matrix_world; c = trajet.evaluated_get(dg).matrix_world.translation
        P.append([list((M @ v.co) - c) for v in me.vertices]); e.to_mesh_clear(); tr = trajet.evaluated_get(dg); av.append(round(float(tr['avance']), 4)); ht.append(round(float(tr['hauteur']), 4))
    P = np.array(P); print(nom, 'étendue', P.min((0, 1)).round(2), P.max((0, 1)).round(2)); return av, ht, P


if os.environ.get('TOC_VITRINE'):
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(); sc = bpy.context.scene; sc.render.fps = 30; sc.frame_start, sc.frame_end = 1, IMAGES + 14

    def matiere(nom, image):
        m = bpy.data.materials.new(nom); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .35
        geo, mix = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; im = []
        for n in (image, 'dos'):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(os.environ['TOC_CARTES'], n + '.png')); im.append(t)
        nt.links.new(geo.outputs['Backfacing'], mix.inputs['Factor']); nt.links.new(im[0].outputs['Color'], mix.inputs[6]); nt.links.new(im[1].outputs['Color'], mix.inputs[7]); nt.links.new(mix.outputs[2], b.inputs['Base Color']); nt.links.new(im[0].outputs['Alpha'], b.inputs['Alpha']); return m
    for i, (nom, (ms, cles)) in enumerate(GESTES.items()):
        o, trajet, bascule, mods = carte(nom); x = (i % 3 - 1) * 3.1; y = 1.7 if i < 3 else -1.9; trajet.location = (x - .75, y - .5, .03); animer(cles, trajet, bascule, mods, (1.5, .95, 0), .95)
        o.data.materials.append(matiere(nom, ('face', 'face2', 'face3')[i % 3])); s = o.modifiers.new('lisse', 'SUBSURF'); s.levels = s.render_levels = 2
        for p in o.data.polygons: p.use_smooth = True
        cu = bpy.data.curves.new(nom, 'FONT'); cu.body = nom; cu.size = .3; cu.align_x = 'CENTER'; t = bpy.data.objects.new('mot ' + nom, cu); sc.collection.objects.link(t); t.location = (x, y - 1.5, .01)
        mt = bpy.data.materials.get('encre') or bpy.data.materials.new('encre'); mt.use_nodes = True; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, .63, .012, 1); cu.materials.append(mt)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0)); sol = bpy.context.object; ms_ = bpy.data.materials.new('feutre'); ms_.use_nodes = True; ms_.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.018, .014, .125, 1); ms_.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .9; sol.data.materials.append(ms_)
    l = bpy.data.lights.new('soleil', 'SUN'); l.energy = 3.4; l.angle = .12; lo = bpy.data.objects.new('soleil', l); sc.collection.objects.link(lo); lo.rotation_euler = Vector((.45, -.5, -1)).to_track_quat('-Z', 'Y').to_euler()
    c = bpy.data.cameras.new('oeil'); co = bpy.data.objects.new('oeil', c); sc.collection.objects.link(co); sc.camera = co; co.location = (0, -7.6, 9.4); co.rotation_euler = (Vector((0, -.25, .2)) - co.location).to_track_quat('-Z', 'Y').to_euler(); c.lens = 40
    w = bpy.data.worlds.new('ciel'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = .7; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    sc.view_settings.view_transform = 'Standard'; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = 1280, 900; bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.environ['TOC_VITRINE'])); sys.exit(0)

ECH = 20000
with open(os.path.join(ICI, '..', 'src', 'ui', 'board', 'cartes-data.ts'), 'w', encoding='utf8', newline='\n') as f:
    f.write('// Écrit par blender/cartes.py : les gestes des cartes, relevés image par image dans Blender. Ne pas modifier à la main.\n')
    f.write(f'export const GRILLE = {{ cols: {COLS}, rangs: {RANGS}, images: {IMAGES}, echelle: {ECH} }} as const;\n')
    f.write('/** ms : durée ; av : avance du départ à l’arrivée ; ht : hauteur ; p : les sommets (entiers de 16 bits, en hauteurs de carte). */\nexport const GESTES: Record<string, { ms: number; av: number[]; ht: number[]; p: string }> = {\n')
    for nom, (ms, cles) in GESTES.items():
        av, ht, P = relever(nom, cles); p = base64.b64encode(np.clip(P * ECH, -32767, 32767).round().astype('<i2').tobytes()).decode()
        f.write(f"  {nom}: {{ ms: {ms}, av: {av}, ht: {ht}, p: '{p}' }},\n")
    f.write('};\n')
