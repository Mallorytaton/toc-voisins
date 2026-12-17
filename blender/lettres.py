"""Les grands mots en volume (BOUM !, VICTOIRE !), rendus lettre par lettre pour que chacune claque à son tour.
Le trait d'encre est posé ensuite, par planches.py : il épouse la silhouette de chaque lettre.
Usage : blender -b --factory-startup --python blender/lettres.py -- <dossier de travail>"""
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import args, dessine, lin, rendre, scene

OUT = args()[0]
POLICE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'node_modules', '@fontsource', 'bangers', 'files', 'bangers-latin-400-normal.woff')


def mot(nom, texte, taille_px, face, cote, tailles, montee):
    """tailles : grosseur de chaque lettre ; montee : de combien le mot grimpe (la pente des cris de BD)."""
    sc, cam = scene(taille_px, 10, ech=16)
    sc.render.resolution_x, sc.render.resolution_y = taille_px
    police = bpy.data.fonts.load(POLICE)
    m1, m2 = dessine('face', clair=0, fonce=.12, vers=(-.2, .3, .9), seuils=(.5, 2)), dessine('cote', clair=.25, fonce=.35, vers=(-.6, .3, .5), seuils=(.1, .9))
    x, lettres = 0, []
    for i, c in enumerate(texte):
        if c == ' ':
            x += .28; continue
        def lettre():
            cu = bpy.data.curves.new(c, 'FONT'); cu.body = c; cu.font = police; cu.size = 2.6 * tailles[i]; cu.extrude = .34
            cu.bevel_depth = .045; cu.bevel_resolution = 2; cu.resolution_u = 8
            o = bpy.data.objects.new(c, cu); sc.collection.objects.link(o)
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH')
            return bpy.context.object
        o = lettre()
        larg = max(v.co.x for v in o.data.vertices); gauche = min(v.co.x for v in o.data.vertices)
        me = o.data; me.materials.clear(); me.materials.append(m1); me.materials.append(m2)
        for p in me.polygons:
            p.material_index = 0 if p.normal.z > .75 else 1
        o.location = (x - gauche, montee * i / max(1, len(texte) - 1), .05 * i); o.rotation_euler = (math.radians(-13), math.radians(16), math.radians((-5, 3, -3, 4, -2, 3, -4, 2, -3, 4)[i]))
        x += (larg - gauche) * .93 + .1; lettres.append(o)
    for m, c in ((m1, face), (m2, cote)):
        nt = m.node_tree; oi = next(n for n in nt.nodes if n.type == 'OBJECT_INFO'); rgb = nt.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = lin(c)
        for l in list(oi.outputs['Color'].links):
            nt.links.new(rgb.outputs[0], l.to_socket)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in lettres for v in o.data.vertices]
    x0, x1, y0, y1 = min(p.x for p in pts) - .12, max(p.x for p in pts) + .12, min(p.y for p in pts) - .12, max(p.y for p in pts) + .12
    cam.location = ((x0 + x1) / 2, (y0 + y1) / 2, 30)
    L, H = taille_px; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.ortho_scale = max((x1 - x0) * 1.06, (y1 - y0) * 1.1 * L / H)
    for k, o in enumerate(lettres):
        for q in lettres:
            q.hide_render = q is not o
        rendre(f'{OUT}/mot-{nom}-{k}.png')
    print('mot', nom, len(lettres))


mot('boum', 'BOUM !', (1080, 560), '#ffffff', '#ff5433', (1, .96, 1, 1.1, 1, 1.25), 1.0)
mot('victoire', 'VICTOIRE !', (1200, 400), '#ffcf1f', '#e0331b', (1.12, .95, .95, .95, 1, .95, .95, 1, 1, 1.12), .5)
