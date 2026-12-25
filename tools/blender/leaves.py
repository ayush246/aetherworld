"""
Renders the foliage sheet: four sprays of leaves on a clear ground, in greys, which the game tints
and scatters over tree crowns and bushes (engine/foliage.ts). Original artwork made by this script.

    blender -b -P tools/blender/leaves.py -- --out <png>

then colour the clear parts mid grey (so edges don't darken) and pack it: `toktx --t2 --encode uastc
--uastc_quality 2 --zcmp 18 --assign_oetf srgb --genmipmap
public/textures/leaves.ktx2 <png>`. Cells: broad leaves and pine above, small leaves and
long blades below.
"""
import math
import random
import sys

import bpy
from mathutils import Euler, Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[argv.index('--out') + 1]
V = Vector
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

mats = []
for i in range(5):
    m = bpy.data.materials.new(f'leaf{i}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    g = 0.42 + i * 0.12
    b.inputs['Base Color'].default_value = (g, g, g, 1)
    b.inputs['Roughness'].default_value = 0.65
    mats.append(m)


def leaf(at, along, up, length, width, fold=0.25, droop=0.25, tone=None):
    """A leaf from `at` toward `along`, folded on its midrib and curling down at the tip."""
    along = V(along).normalized()
    side = along.cross(V(up)).normalized()
    n = side.cross(along).normalized()
    vs, fs = [], []
    N = 7
    for i in range(N + 1):
        t = i / N
        w = width * math.sin(math.pi * t ** 0.75) ** 0.9 * 0.5 if 0 < t < 1 else 0.0005
        c = V(at) + along * length * t - n * droop * length * t * t
        vs += [c - side * w + n * w * fold, c, c + side * w + n * w * fold]
    for i in range(N):
        o = i * 3
        fs += [(o, o + 1, o + 4, o + 3), (o + 1, o + 2, o + 5, o + 4)]
    me = bpy.data.meshes.new('leaf')
    me.from_pydata([tuple(v) for v in vs], [], fs)
    for p in me.polygons:
        p.use_smooth = False
    ob = bpy.data.objects.new('leaf', me)
    me.materials.append(mats[tone if tone is not None else random.randrange(5)])
    scn.collection.objects.link(ob)


def twig(a, b, r):
    a, b = V(a), V(b)
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=r, radius2=r * 0.4, depth=(b - a).length, location=(a + b) / 2, rotation=(b - a).to_track_quat('Z', 'Y').to_euler())
    bpy.context.object.data.materials.append(mats[0])


def cell(i):
    return V((-0.5 + i % 2, 0.5 - i // 2, 0))


# Broad leaves, thrown out from the middle in layers.
c = cell(0)
for k in range(62):
    a = k * 2.39996
    r = 0.30 * math.sqrt(k / 62)
    d = V((math.cos(a), math.sin(a), 0.25 + random.random() * 0.5))
    leaf(c + V((math.cos(a) * r, math.sin(a) * r, 0.24 - r * 0.7 + random.random() * 0.05)), d, (random.uniform(-0.4, 0.4), random.uniform(-0.4, 0.4), 1), 0.17 + random.random() * 0.05, 0.095)
# A pine spray: a stem with side shoots, all set with needles.
c = cell(1)
shoots = [((0, -0.46), (0, 0.42))]
for k in range(6):
    y = -0.34 + k * 0.11
    for s in (-1, 1):
        l = 0.40 - k * 0.045
        shoots.append(((0, y), (s * l, y + l * 0.55)))
for (x0, y0), (x1, y1) in shoots:
    a, b = c + V((x0, y0, 0)), c + V((x1, y1, 0.02))
    twig(a, b, 0.009)
    d = (b - a).normalized()
    n = int((b - a).length / 0.0095)
    for k in range(n):
        p = a.lerp(b, k / n)
        for s in (-1, 1):
            out = d * 0.75 + V((-d.y, d.x, 0)) * s * random.uniform(0.6, 1.0) + V((0, 0, random.uniform(-0.1, 0.7)))
            leaf(p, out, (0, 0, 1), 0.078 + random.random() * 0.025, 0.0125, 0.1, 0.1)
# Small round leaves, packed close.
c = cell(2)
for k in range(150):
    a = k * 2.39996
    r = 0.385 * math.sqrt(k / 150)
    d = V((math.cos(a + random.uniform(-0.6, 0.6)), math.sin(a + random.uniform(-0.6, 0.6)), random.uniform(0.1, 0.9)))
    leaf(c + V((math.cos(a) * r, math.sin(a) * r, 0.22 - r * 0.5 + random.random() * 0.07)), d, (random.uniform(-0.5, 0.5), random.uniform(-0.5, 0.5), 1), 0.095 + random.random() * 0.03, 0.068)
# Long blades from one root, for reeds and undergrowth.
c = cell(3)
for k in range(34):
    a = math.pi / 2 + random.uniform(-0.75, 0.75)
    leaf(c + V((random.uniform(-0.07, 0.07), -0.47, random.random() * 0.12)), (math.cos(a), math.sin(a), 0.05), (random.uniform(-0.5, 0.5), 0, 1), random.uniform(0.6, 0.93), 0.036, 0.3, random.uniform(-0.12, 0.12))

sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy, sun.data.angle = 2.6, 0.6
sun.rotation_euler = (math.radians(-28), math.radians(14), 0)
scn.collection.objects.link(sun)
scn.world = bpy.data.worlds.new('w')
scn.world.use_nodes = True
scn.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scn.world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type, cam.data.ortho_scale = 'ORTHO', 2
cam.location = (0, 0, 5)
scn.collection.objects.link(cam)
scn.camera = cam
scn.render.engine = 'CYCLES'
scn.cycles.samples = 48
scn.cycles.use_denoising = False
scn.render.film_transparent = True
scn.render.threads_mode, scn.render.threads = 'FIXED', 6
scn.render.resolution_x = scn.render.resolution_y = 1024
scn.view_settings.view_transform = 'Standard'
scn.render.image_settings.color_mode = 'RGBA'
scn.render.filepath = OUT
bpy.ops.render.render(write_still=True)
