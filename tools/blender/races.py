"""
Builds Aetherfall's race models from the KayKit Adventurers pack (Kay Lousberg, CC0 1.0):
https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0

Each variant: strip props and animations, recolour the skin swatch of the palette texture, add
race features (ears, tusks, horns, beard, nose, tail) skinned to the head or hip bone, and join
everything into ONE skinned mesh with ONE material (one draw call per person). The game plays
the shared KayKit clip set (public/models/risen/risen-anims.glb; same 41-bone rig).

    blender -b -P tools/blender/races.py -- --src <folder with Barbarian.glb etc> --out public/models/races [--preview <folder>]
"""
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
opt = {argv[i][2:]: argv[i + 1] for i in range(0, len(argv) - 1, 2) if argv[i].startswith('--')}
SRC, OUT, PREVIEW = opt['src'], opt['out'], opt.get('preview')

# Flat swatches painted into an unused corner of the palette (bottom-right cell, 128x128 px).
SWATCH = {
    'ivory': (0.93, 0.89, 0.78),
    'horn': (0.09, 0.06, 0.07),
    'hair_brown': (0.5, 0.32, 0.17),
    'hair_red': (0.74, 0.34, 0.13),
    'hair_grey': (0.62, 0.6, 0.58),
    'fin': (0.98, 0.52, 0.36),
    'plume': (0.96, 0.9, 0.78),
    'lamp': (1.0, 0.86, 0.45),
}

# name, base model, skin colour (None keeps the original), features, keep hats/helmets/hoods
VARIANTS = [
    ('human_knight', 'Knight', None, [], True),
    ('human_barbarian', 'Barbarian', None, [], True),
    ('human_mage', 'Mage', (0.72, 0.5, 0.36), [], True),
    ('human_rogue', 'Rogue', (0.45, 0.29, 0.2), [], True),
    ('elf_mage', 'Mage', (0.97, 0.88, 0.79), ['ears_long'], False),
    ('elf_rogue', 'Rogue', (0.9, 0.76, 0.62), ['ears_long'], False),
    ('halfelf_knight', 'Knight', (0.88, 0.7, 0.55), ['ears_short'], False),
    ('halfelf_rogue', 'Rogue', (0.78, 0.58, 0.42), ['ears_short'], False),
    ('dwarf_knight', 'Knight', (0.86, 0.6, 0.47), ['beard:hair_red'], False),
    ('dwarf_barbarian', 'Barbarian', (0.8, 0.56, 0.42), ['beard:hair_brown'], True),
    ('orc_barbarian', 'Barbarian', (0.37, 0.54, 0.24), ['tusks'], False),
    ('orc_knight', 'Knight', (0.44, 0.58, 0.28), ['tusks'], False),
    ('troll_barbarian', 'Barbarian', (0.44, 0.54, 0.56), ['tusks_small', 'nose'], False),
    ('demon_rogue', 'Rogue_Hooded', (0.62, 0.14, 0.14), ['horns', 'tail'], True),
    ('demon_mage', 'Mage', (0.4, 0.1, 0.2), ['horns', 'tail'], False),
    ('merfolk_mage', 'Mage', (0.3, 0.72, 0.7), ['fins', 'crest:fin'], False),
    ('merfolk_rogue', 'Rogue', (0.36, 0.6, 0.78), ['fins', 'crest:fin'], False),
    ('skyfolk_mage', 'Mage', (0.96, 0.84, 0.72), ['plumes'], False),
    ('skyfolk_knight', 'Knight', (0.72, 0.52, 0.42), ['plumes'], False),
    ('deepfolk_barbarian', 'Barbarian', (0.74, 0.68, 0.86), ['ears_wide', 'nose'], False),
    ('deepfolk_rogue', 'Rogue', (0.62, 0.7, 0.8), ['ears_wide', 'nose'], False),
]

HATS = ('_Hat', '_Helmet')


def body_prefix(base):
    return base.split('_')[0] + '_'


def lum(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def recolour(img, skin):
    """Recolour the skin swatch (top-left cell) and paint flat feature swatches (bottom-right cell)."""
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    cw, ch = w // 8, h // 4
    if skin is not None:
        cell = px[h - ch:h, 0:cw, :3]  # top-left in image space (Blender rows run bottom-up)
        l = lum(cell)
        ref = float(l.mean()) or 1.0
        px[h - ch:h, 0:cw, :3] = np.clip(np.array(skin)[None, None, :] * (l / ref)[..., None], 0, 1)
    # Bottom-right cell split into a 3x3 grid of flat colours.
    names = list(SWATCH)
    for i, n in enumerate(names):
        gx, gy = i % 3, i // 3
        x0, y0 = w - cw + gx * (cw // 3), gy * (ch // 3)
        px[y0:y0 + ch // 3, x0:x0 + cw // 3, :3] = SWATCH[n]
    img.pixels = px.ravel()
    img.update()


def swatch_uv(img, name):
    """UV at the centre of a flat swatch (or the skin cell for 'skin')."""
    if name == 'skin':
        return (1 / 16, 1 - 1 / 8 * 0.6)
    i = list(SWATCH).index(name)
    gx, gy = i % 3, i // 3
    w, h = img.size
    cw, ch = w / 8, h / 4
    return ((w - cw + (gx + 0.5) * cw / 3) / w, ((gy + 0.5) * ch / 3) / h)


def cone(name, base, direction, length, radius, uv, group, arm, mat, segments=8):
    d = Vector(direction).normalized()
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=segments, radius1=radius, radius2=0.0, depth=length)
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(base) + d * (length / 2)) @ rot, verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name='UVMap')
    for l in me.uv_layers[0].data:
        l.uv = uv
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = False
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name=group)
    vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return ob


def bounds(ob):
    pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return (mn + mx) / 2, (mx - mn) / 2


def build(name, base, skin, features, keep_hat):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f'{SRC}/{base}.glb')
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    prefix = body_prefix(base)
    # Props, weapons, stray helpers, and (for some races) hats go.
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        if not o.name.startswith(prefix) or (not keep_hat and o.name.endswith(HATS)):
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    if arm.animation_data:
        arm.animation_data_clear()
    parts = [o for o in bpy.data.objects if o.type == 'MESH']
    mat = parts[0].material_slots[0].material
    img = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE')
    img = img.copy()
    img.name = f'{name}_palette'
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE':
            n.image = img
    recolour(img, skin)
    img.pack()

    head = next((o for o in parts if '_Head' in o.name), None)
    c, half = bounds(head)
    hw, hd, hh = half.x, half.y, half.z
    hips = arm.matrix_world @ arm.data.bones['hips'].head_local
    made = []
    for f in features:
        kind, _, col = f.partition(':')
        for s in (-1, 1):
            if kind in ('ears_long', 'ears_short'):
                ln = hw * (0.8 if kind == 'ears_long' else 0.45)
                made.append(cone(f'ear{s}', (c.x + s * hw * 0.9, c.y + hd * 0.05, c.z + hh * 0.02), (s, 0.35, 0.5), ln, hw * 0.13, swatch_uv(img, 'skin'), 'head', arm, mat))
            elif kind in ('tusks', 'tusks_small'):
                ln = hh * (0.42 if kind == 'tusks' else 0.28)
                made.append(cone(f'tusk{s}', (c.x + s * hw * 0.32, c.y - hd * 0.9, c.z - hh * 0.45), (s * 0.25, -0.35, 1), ln, hw * 0.1, swatch_uv(img, 'ivory'), 'head', arm, mat))
            elif kind == 'horns':
                made.append(cone(f'horn{s}', (c.x + s * hw * 0.42, c.y + hd * 0.05, c.z + hh * 0.72), (s * 0.55, 0.45, 1), hh * 0.7, hw * 0.14, swatch_uv(img, 'horn'), 'head', arm, mat))
            elif kind == 'fins':
                # Three rays, spread like a fish's fin behind each cheek.
                for i, (up, ln) in enumerate(((0.9, 0.62), (0.25, 0.72), (-0.4, 0.5))):
                    made.append(cone(f'fin{s}{i}', (c.x + s * hw * 0.88, c.y + hd * 0.05, c.z + hh * (0.08 + 0.12 * (1 - i))), (s, 0.7, up), hw * ln, hw * 0.13, swatch_uv(img, 'fin'), 'head', arm, mat, 5))
            elif kind == 'ears_wide':
                made.append(cone(f'ear{s}', (c.x + s * hw * 0.84, c.y + hd * 0.05, c.z + hh * 0.05), (s, 0.25, 0.28), hw * 0.75, hw * 0.3, swatch_uv(img, 'skin'), 'head', arm, mat))
            elif kind == 'plumes':
                for i, (x, y, z, ln) in enumerate(((0.8, 0.55, 0.35, 0.6), (0.55, 0.8, 0.7, 0.75), (0.2, 0.75, 1.0, 0.8))):
                    made.append(cone(f'plume{s}{i}', (c.x + s * hw * x * 0.85, c.y + hd * y * 0.55, c.z + hh * z * 0.75), (s * x, y + 0.5, z), hw * ln, hw * 0.12, swatch_uv(img, 'plume'), 'head', arm, mat, 5))
        if kind == 'crest':
            for i in range(5):
                t = i / 4
                made.append(cone(f'crest{i}', (c.x, c.y + hd * (-0.45 + 1.3 * t), c.z + hh * (0.86 - 0.55 * t * t)), (0, 0.7 + t * 0.6, 1 - t * 0.6), hh * (0.5 - 0.12 * t), hw * 0.14, swatch_uv(img, col), 'head', arm, mat, 4))
        if kind == 'nose':
            made.append(cone('nose', (c.x, c.y - hd * 0.85, c.z - hh * 0.05), (0, -1, -0.25), hd * 0.42, hw * 0.14, swatch_uv(img, 'skin'), 'head', arm, mat))
        elif kind == 'beard':
            made.append(cone('beard', (c.x, c.y - hd * 0.62, c.z - hh * 0.62), (0, -0.45, -1), hh * 0.7, hw * 0.55, swatch_uv(img, col or 'hair_brown'), 'head', arm, mat, segments=12))
        elif kind == 'tail':
            p = Vector((hips.x, hips.y + 0.22, hips.z + 0.05))
            for i, (dv, ln, r) in enumerate((((0, 1, -0.7), 0.42, 0.06), ((0, 1, 0.15), 0.36, 0.045), ((0, 0.35, 1), 0.3, 0.035))):
                d = Vector(dv).normalized()
                made.append(cone(f'tail{i}', p, d, ln, r, swatch_uv(img, 'skin' if i < 2 else 'horn'), 'hips', arm, mat))
                p = p + d * ln * 0.85

    # Rigid, bone-parented parts (hats, capes) become skinned to that bone so everything joins.
    for o in parts:
        if o.parent_type == 'BONE' and o.parent_bone:
            vg = o.vertex_groups.get(o.parent_bone) or o.vertex_groups.new(name=o.parent_bone)
            vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
            mw = o.matrix_world.copy()
            o.parent = arm
            o.parent_type = 'OBJECT'
            o.matrix_world = mw
            if not any(m.type == 'ARMATURE' for m in o.modifiers):
                m = o.modifiers.new('Armature', 'ARMATURE')
                m.object = arm
    for o in made:
        mw = o.matrix_world.copy()
        o.parent = arm
        o.matrix_world = mw

    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    body = next(o for o in meshes if o.name.endswith('_Body'))
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = f'{name}_mesh'
    # One material slot.
    while len(body.material_slots) > 1:
        body.active_material_index = len(body.material_slots) - 1
        bpy.ops.object.material_slot_remove()
    body.material_slots[0].material = mat

    if PREVIEW:
        render(name)
    bpy.ops.export_scene.gltf(
        filepath=f'{OUT}/{name}.glb', export_format='GLB', export_animations=False, export_skins=True,
        export_yup=True, export_apply=False, export_morph=False, export_lights=False, export_cameras=False,
    )
    return len(body.data.vertices)


def render(name):
    scn = bpy.context.scene
    scn.render.engine = 'BLENDER_WORKBENCH'
    scn.display.shading.light = 'STUDIO'
    scn.display.shading.color_type = 'TEXTURE'
    scn.render.resolution_x = scn.render.resolution_y = 360
    scn.render.film_transparent = False
    cam_data = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cam_data)
    scn.collection.objects.link(cam)
    cam.location = (2.2, -4.6, 2.0)
    direction = Vector((0, 0, 1.15)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    cam_data.lens = 50
    scn.camera = cam
    scn.render.filepath = f'{PREVIEW}/{name}.png'
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)


import os

os.makedirs(OUT, exist_ok=True)
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
only = opt.get('only')
for v in VARIANTS:
    if only and v[0] not in only.split(','):
        continue
    n = build(*v)
    print(f'BUILT {v[0]} verts={n} size={os.path.getsize(f"{OUT}/{v[0]}.glb") // 1024}KB')
