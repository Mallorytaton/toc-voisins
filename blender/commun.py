"""Ce que partagent les scènes de Blender : matières dessinées (trois tons francs), trait d'encre, rendu à fond transparent."""
import bpy, math, os, sys
from mathutils import Vector

ENCRE = (0.0080, 0.0065, 0.0137, 1)   # #16131f
NUIT = (0.0176, 0.0137, 0.1247, 1)    # #241f63


def lin(h, a=1.0):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c], a)


def args():
    return sys.argv[sys.argv.index('--') + 1:]


def scene(taille, cadre, moteur='BLENDER_EEVEE', ech=16):
    """Une scène vide, une caméra de face sans perspective, un fond transparent et des couleurs rendues telles quelles."""
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    sc = bpy.context.scene
    sc.render.engine = moteur
    if moteur == 'CYCLES':
        sc.cycles.samples = ech; sc.cycles.use_denoising = True
    else:
        sc.eevee.taa_render_samples = ech
    sc.view_settings.view_transform = 'Standard'
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = taille if isinstance(taille, tuple) else (taille, taille)
    cam = bpy.data.cameras.new('oeil'); o = bpy.data.objects.new('oeil', cam); sc.collection.objects.link(o); sc.camera = o
    cam.type = 'ORTHO'; cam.ortho_scale = cadre; o.location = (0, 0, 30)
    return sc, o


def dessine(nom, clair=.45, fonce=.38, ton=None, vers=(-.5, .62, .6), seuils=(.28, .86), par_objet=True, ombre=NUIT):
    """Trois aplats (lumière, ton, ombre) selon l'orientation de la surface : le volume des cases de BD, sans dégradé."""
    m = bpy.data.materials.new(nom); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); L = nt.links
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    geo = nt.nodes.new('ShaderNodeNewGeometry'); dot = nt.nodes.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
    dot.inputs[1].default_value = Vector(vers).normalized()
    L.new(geo.outputs['Normal'], dot.inputs[0])
    if par_objet:
        base = nt.nodes.new('ShaderNodeObjectInfo').outputs['Color']
    else:
        rgb = nt.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = ton; base = rgb.outputs[0]

    def mele(a, b, f):
        x = nt.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.inputs['Factor'].default_value = f
        L.new(a, x.inputs[6])
        if isinstance(b, tuple):
            x.inputs[7].default_value = b
        else:
            L.new(b, x.inputs[7])
        return x

    def marche(seuil):
        x = nt.nodes.new('ShaderNodeMapRange'); x.inputs[1].default_value = seuil - .015; x.inputs[2].default_value = seuil + .015
        L.new(dot.outputs['Value'], x.inputs[0]); return x.outputs[0]
    sombre, vif = mele(base, ombre, fonce), mele(base, (1, 1, 1, 1), clair)
    a = mele(sombre.outputs[2], base, 0); L.new(marche(seuils[0]), a.inputs['Factor'])
    b = mele(a.outputs[2], vif.outputs[2], 0); L.new(marche(seuils[1]), b.inputs['Factor'])
    L.new(b.outputs[2], em.inputs[0]); L.new(em.outputs[0], out.inputs[0])
    return m


def uni(nom, c):
    m = bpy.data.materials.new(nom); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = c
    nt.links.new(em.outputs[0], out.inputs[0]); return m


def encre():
    """Le trait : la même forme, un peu plus grosse, dont on ne voit que l'intérieur."""
    m = bpy.data.materials.get('encre')
    if m:
        return m
    m = uni('encre', ENCRE); nt = m.node_tree
    out = nt.nodes['Material Output'] if 'Material Output' in nt.nodes else next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    em = next(n for n in nt.nodes if n.type == 'EMISSION')
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mx = nt.nodes.new('ShaderNodeMixShader'); geo = nt.nodes.new('ShaderNodeNewGeometry')
    nt.links.new(geo.outputs['Backfacing'], mx.inputs[0]); nt.links.new(em.outputs[0], mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs[0]); m.surface_render_method = 'DITHERED'
    return m


def cerner(o, ep):
    """Ajoute le trait d'encre autour d'un objet (épaisseur en unités de la scène)."""
    o.data.materials.append(encre())
    s = o.modifiers.new('encre', 'SOLIDIFY'); s.thickness = -ep; s.offset = -1; s.use_flip_normals = True
    s.use_rim = False; s.material_offset = len(o.data.materials) - 1; s.use_quality_normals = True
    return s


def rendre(chemin):
    bpy.context.scene.render.filepath = chemin
    bpy.ops.render.render(write_still=True)
