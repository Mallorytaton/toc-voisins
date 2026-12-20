"""Le logo de TOC : le T et le C en volume, et la bille qui fait le O.
Usage : blender -b --factory-startup --python blender/logo.py -- <dossier de travail> [bille T C …]
Puis : python blender/planches_logo.py <dossier de travail>, et npx tsx scripts/icones.ts"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import args, lin

OUT, QUOI = args()[0], args()[1:] or ['bille', 'T', 'C']
POLICE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'node_modules', '@fontsource', 'bangers', 'files', 'bangers-latin-400-normal.woff')


def scene(cadre, ciel, force):
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = 1200
    c = bpy.data.cameras.new('oeil'); o = bpy.data.objects.new('oeil', c); sc.collection.objects.link(o); sc.camera = o; c.type = 'ORTHO'; c.ortho_scale = cadre; o.location = (0, 0, 40)
    w = bpy.data.worlds.new('ciel'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = ciel; w.node_tree.nodes['Background'].inputs[1].default_value = force
    return sc


def rendre(nom):
    bpy.context.scene.render.filepath = os.path.join(OUT, f'logo-{nom}.png'); bpy.ops.render.render(write_still=True); print('rendu', nom)


def bille():
    """Une bille de verre rouge, trois lames jaunes torsadées à l'intérieur."""
    R = 4.4
    sc = scene(10, (1, .5, .32, 1), .5)      # un ciel chaud : l'ombre reste rouge, jamais grise
    for vers, e, mou in (((.5, -.62, -.8), .6, .5), ((-.85, .35, .1), .25, .3)):
        d = bpy.data.lights.new('s', 'SUN'); d.energy = e * math.pi; d.angle = mou; q = bpy.data.objects.new('s', d); sc.collection.objects.link(q); q.rotation_euler = Vector(vers).to_track_quat('-Z', 'Y').to_euler(); q.visible_glossy = False
    d = bpy.data.lights.new('l', 'AREA'); d.shape = 'RECTANGLE'; d.size = 11; d.size_y = 7; d.energy = 6500; q = bpy.data.objects.new('l', d); sc.collection.objects.link(q); q.location = (-11, 13, 17); q.rotation_euler = (-q.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=640, ring_count=400, radius=R); o = bpy.context.object; bpy.ops.object.shade_smooth(); me = o.data
    co = np.empty(len(me.vertices) * 3, 'float32'); me.vertices.foreach_get('co', co); p = co.reshape(-1, 3) / R
    ax = np.array([-.42, .62, .66]); ax /= np.linalg.norm(ax); e1 = np.cross(ax, [0, 0, 1.]); e1 /= np.linalg.norm(e1); e2 = np.cross(ax, e1)
    h = p @ ax; w = np.mod((np.arctan2(p @ e2, p @ e1) + 2.1 * h) / (2 * np.pi) * 3, 1)
    larg = .2 * np.sqrt(np.clip(1 - h * h, 0, 1)) ** .6 * np.clip((.93 - np.abs(h)) / .5, 0, 1)
    jaune = np.clip((larg - np.abs(w - .5)) / .012, 0, 1)[:, None]; sombre = np.clip((larg * .55 - np.abs(np.mod(w + .27, 1) - .5)) / .012, 0, 1)[:, None]
    A, B, C = (np.array(lin(c)[:3]) for c in ('#ff2a10', '#ffc400', '#c01000'))
    col = np.ones((len(p), 4), 'float32'); col[:, :3] = (A * (1 - sombre) + C * sombre) * (1 - jaune) + B * jaune
    at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', col.ravel())
    m = bpy.data.materials.new('verre'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .45; b.inputs['Specular IOR Level'].default_value = .1
    b.inputs['Coat Weight'].default_value = .8; b.inputs['Coat Roughness'].default_value = .06
    n = nt.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'c'; nt.links.new(n.outputs[0], b.inputs['Base Color']); me.materials.append(m); rendre('bille')


def aplat(c):
    m = bpy.data.materials.new('aplat'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = lin(c)
    s = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], s.inputs[0]); return m


def lettre(c, penche):
    """Une lettre en relief, en aplats francs comme dans une BD : la face blanche, les côtés rouges, le dessous plus sombre."""
    sc = scene(13, (1, 1, 1, 1), 1)
    cu = bpy.data.curves.new(c, 'FONT'); cu.body = c; cu.font = bpy.data.fonts.load(POLICE); cu.size = 13.5; cu.extrude = 1.3; cu.bevel_depth = .16; cu.bevel_resolution = 3; cu.resolution_u = 32; cu.offset = .3
    o = bpy.data.objects.new(c, cu); sc.collection.objects.link(o); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH'); o = bpy.context.object; me = o.data
    xs, ys = [v.co.x for v in me.vertices], [v.co.y for v in me.vertices]; mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    for v in me.vertices:
        v.co.x -= mx; v.co.y -= my
    me.materials.clear()
    for k in ('#fffdf6', '#ff5433', '#c42a12'):
        me.materials.append(aplat(k))
    for p in me.polygons:
        p.material_index = 0 if p.normal.z > .5 else 2 if p.normal.y < -.45 else 1
    o.rotation_euler = (math.radians(-15), math.radians(13), math.radians(penche)); rendre(c)


for q in QUOI:
    bille() if q == 'bille' else lettre(q, {'T': 4, 'C': -4}[q])
