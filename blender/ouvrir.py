"""Règle la fenêtre de Blender pour regarder une scène : vue de la caméra, matières et lumières visibles.
Usage : blender blender/scenes/plateau4.blend --python blender/ouvrir.py"""
import bpy


def regler():
    for w in bpy.context.window_manager.windows:
        for a in w.screen.areas:
            if a.type == 'VIEW_3D':
                s = a.spaces.active
                s.shading.type = 'MATERIAL'; s.shading.use_scene_lights = True; s.shading.use_scene_world = True
                s.region_3d.view_perspective = 'CAMERA'; s.overlay.show_extras = False; s.overlay.show_floor = False; s.overlay.show_axis_x = False; s.overlay.show_axis_y = False
                with bpy.context.temp_override(window=w, area=a, region=next(r for r in a.regions if r.type == 'WINDOW')):
                    bpy.ops.object.select_all(action='DESELECT'); bpy.ops.view3d.view_center_camera()
    return None


bpy.app.timers.register(regler, first_interval=.8)
