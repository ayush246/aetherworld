"""
Models Aetherfall's animals: one smooth, painted body each, which the game bends itself (see
engine/creatures.ts). Everything here is original geometry made by this script.

    blender -b -P tools/blender/animals.py -- --out public/models/wild/wild.glb [--preview <png>]
    blender -b -P tools/blender/animals.py -- --set strange --out public/models/wild/strange.glb

The second makes the animals of the realms that are not on the land: under the sea, in the sky and
under the ground. Those that swim or fly have `motion` and `wing` (where a wing or flipper starts:
how far from the middle, and its height) in place of joints.

Axes are the game's: metres, y up, +z forward, feet at y 0. Every body is built of overlapping
masses which are fused into one skin and smoothed; `paint` then colours it by place. The joints go
along with each model as custom properties: hip, elbow or knee, and wrist or hock of the front and
back legs, the roots of neck and head, and the root of the tail, all as (y, z).

The file is not packed by gltfpack: that would drop the colours, as no material uses them.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
opt = {argv[i][2:]: argv[i + 1] for i in range(0, len(argv) - 1, 2) if argv[i].startswith('--')}
V = Vector
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
bpy.ops.wm.read_factory_settings(use_empty=True)
SIDES = (-1, 1)
made = []


def rgb(h):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return V((lin(h >> 16 & 255), lin(h >> 8 & 255), lin(h & 255)))


def step(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def tube(bm, pts, radii, n=12, flat=1.0, sub=4):
    """A round limb through `pts`; `flat` narrows it sideways. Ends are closed and domed."""
    pts = [V(p) for p in pts]
    path, rs = [], []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(sub):
            t = k / sub
            path.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
            u = t * t * (3 - 2 * t)
            rs.append(radii[i] * (1 - u) + radii[i + 1] * u)
    path.append(pts[-1])
    rs.append(radii[-1])
    d0, d1 = (path[0] - path[1]).normalized(), (path[-1] - path[-2]).normalized()
    path = [path[0] + d0 * rs[0] * 0.85, path[0] + d0 * rs[0] * 0.5] + path + [path[-1] + d1 * rs[-1] * 0.5, path[-1] + d1 * rs[-1] * 0.85]
    rs = [rs[0] * 0.4, rs[0] * 0.82] + rs + [rs[-1] * 0.82, rs[-1] * 0.4]
    rings = []
    for i, (p, r) in enumerate(zip(path, rs)):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = V((1, 0, 0)) - d * d.x
        side = side.normalized() if side.length > 0.2 else V((0, 0, 1)).cross(d).normalized()
        up = d.cross(side)
        rings.append([bm.verts.new(p + side * math.cos(a) * r * flat + up * math.sin(a) * r) for a in (math.tau * k / n for k in range(n))])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def ball(bm, at, r, rot=(0, 0, 0), sub=3):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1, matrix=Matrix.LocRotScale(V(at), Euler(rot), V(r)))


def leaf(bm, base, tip, width, thick, cup=0.0):
    """An ear: a pointed oval from base to tip, facing +z."""
    base, tip = V(base), V(tip)
    d = tip - base
    side = d.cross(V((0, 0, 1))).normalized()
    n = side.cross(d).normalized()
    rows = []
    for i in range(7):
        t = i / 6
        w = width * math.sin(math.pi * (0.16 + 0.84 * t) ** 0.8) ** 0.8 if t < 1 else 0.001
        c = base + d * t
        rows.append([bm.verts.new(c + side * w * math.cos(a) + n * (thick * math.sin(a) * (1 - t * 0.6) - cup * (1 - abs(math.cos(a))) * w)) for a in (math.tau * k / 8 for k in range(8))])
    for a, b in zip(rows, rows[1:]):
        for k in range(8):
            bm.faces.new((a[k], a[(k + 1) % 8], b[(k + 1) % 8], b[k]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])


STRANGE = {'silverfin', 'manta', 'turtle', 'eel', 'shark', 'longneck', 'puffling', 'cloudram', 'drifter', 'falcon', 'gryphon', 'roc',
           'glowmoth', 'stoneback', 'digger', 'bat', 'stalker', 'wyrm'}


def animal(name, build, paint, extras, joints, voxel, tris, soft=6):
    """Fuse `build`'s masses into one skin, smooth and thin it, paint it, and add the `extras`:
    [(function(bm), colour or function(point))] that stay crisp (eyes, horns, hooves, saddle)."""
    if (name in STRANGE) != (opt.get('set') == 'strange'):
        return
    bm = bmesh.new()
    build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    for kind, setup in (('REMESH', {'mode': 'VOXEL', 'voxel_size': voxel}), ('SMOOTH', {'factor': 0.5, 'iterations': soft})):
        m = ob.modifiers.new(kind, kind)
        for k, v in setup.items():
            setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier=m.name)
    m = ob.modifiers.new('thin', 'DECIMATE')
    m.ratio = min(1, tris / (len(ob.data.polygons) * 2))
    bpy.ops.object.modifier_apply(modifier=m.name)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    col = bm.verts.layers.float_color.new('Col')
    bm.normal_update()
    for v in bm.verts:
        c = V(paint(v.co, v.normal))
        c *= 0.93 + 0.16 * noise.noise(v.co * 9)
        v[col] = (*c, 1)
    for f in bm.faces:
        f.smooth = True
    for make, colour in extras:
        part = bmesh.new()
        make(part)
        bmesh.ops.recalc_face_normals(part, faces=part.faces)
        bmesh.ops.triangulate(part, faces=part.faces)
        pc = part.verts.layers.float_color.new('Col')
        for v in part.verts:
            # Wings and flippers are told from the body by an alpha of 0: they are what flaps.
            v[pc] = (*(colour(v.co) if callable(colour) else rgb(colour)), 0 if getattr(make, 'beats', False) else 1)
        for f in part.faces:
            f.smooth = True
        tmp = bpy.data.meshes.new('tmp')
        part.to_mesh(tmp)
        part.free()
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    bm.transform(TO_BLENDER)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.validate()
    ob.data.color_attributes.active_color = ob.data.color_attributes['Col']
    ob.data.color_attributes.render_color_index = 0
    for k, v in joints.items():
        ob[k] = v if isinstance(v, str) else [float(x) for x in v]
    made.append(ob)
    print(f'ANIMAL {name}: {len(ob.data.polygons)} triangles')


def joints(front, back, neck, head, tail):
    """Leg paths are [(y, z) ...] of hip, elbow or knee, wrist or hock, foot."""
    j = {}
    for tag, p in (('front', front), ('back', back)):
        j[tag] = [c for q in p[:4] for c in q]
    return {**j, 'neck': neck, 'head': head, 'tail': tail}


def legs(bm, front, back, xf, xb, rf, rb, flat=0.85):
    for s in SIDES:
        tube(bm, [(s * xf * k, y, z) for (y, z), k in zip(front, (0.8, 1.0, 1.0, 1.0, 1.0))], rf, 10, flat)
        tube(bm, [(s * xb * k, y, z) for (y, z), k in zip(back, (0.75, 1.05, 1.0, 1.0, 1.0))], rb, 10, flat)


def eyes(x, y, z, r):
    return lambda bm: [ball(bm, (s * x, y, z), r, sub=2) for s in SIDES]


def nose(y, z, r):
    return lambda bm: ball(bm, (0, y, z), r, sub=2)


DARK, HOOF = 0x120d0b, 0x1d1613


def mix(a, b, k):
    return a.lerp(b, max(0.0, min(1.0, k)))


# ---------------------------------------------------------------------- deer and stag
def cervid(name, coat, belly_c, antler, spots, tack):
    # Shoulder, elbow, wrist, fetlock, hoof.
    front = [(0.98, 0.36), (0.72, 0.3), (0.42, 0.33), (0.1, 0.31), (0.03, 0.34)]
    back = [(0.98, -0.42), (0.7, -0.33), (0.47, -0.56), (0.1, -0.5), (0.03, -0.46)]

    def build(bm):
        tube(bm, [(0, 1.0, -0.56), (0, 1.02, -0.4), (0, 0.98, -0.05), (0, 0.97, 0.3), (0, 1.02, 0.47)], [0.13, 0.2, 0.2, 0.225, 0.14], 16, 0.82)
        tube(bm, [(0, 1.0, 0.34), (0, 1.22, 0.55), (0, 1.45, 0.67), (0, 1.58, 0.73)], [0.2, 0.125, 0.09, 0.085], 12, 0.8)
        tube(bm, [(0, 1.6, 0.7), (0, 1.6, 0.82), (0, 1.55, 0.96), (0, 1.52, 1.05)], [0.095, 0.088, 0.055, 0.046], 12, 0.85)
        for s in SIDES:
            ball(bm, (s * 0.11, 0.9, -0.4), (0.1, 0.22, 0.17), (0.2, 0, 0))
            ball(bm, (s * 0.1, 0.92, 0.34), (0.09, 0.2, 0.13), (-0.2, 0, 0))
            leaf(bm, (s * 0.05, 1.66, 0.7), (s * 0.23, 1.78, 0.62), 0.05, 0.016)
        legs(bm, front, back, 0.12, 0.125, [0.085, 0.062, 0.036, 0.026, 0.034], [0.12, 0.085, 0.042, 0.027, 0.034])
        tube(bm, [(0, 1.1, -0.6), (0, 1.02, -0.7), (0, 0.93, -0.72)], [0.05, 0.055, 0.02], 8)

    base, pale, dark = rgb(coat), rgb(belly_c), rgb(coat) * 0.42

    def paint(p, n):
        c = mix(base, dark, step(1.08, 1.26, p.y) * step(0.45, 0.2, p.z) * 0.55 * step(0.3, 0.9, n.y))
        c = mix(c, pale, step(-0.35, -0.85, n.y) * step(0.62, 0.72, p.y) * step(1.3, 0.8, p.y))
        c = mix(c, pale, step(0.93, 1.0, p.z) * step(1.56, 1.5, p.y))
        c = mix(c, pale, step(-0.58, -0.64, p.z) * step(0.82, 0.9, p.y))
        c = mix(c, pale, step(1.4, 1.2, p.y) * step(0.5, 0.6, p.z) * step(0.2, 0.7, n.z - n.y) * 0.6)
        c = mix(c, dark, step(0.55, 0.12, p.y) * 0.75)
        return c

    def dapples(bm):
        for i in range(26):
            a, t = 0.45 + (i * 0.618 % 1) * 0.85, (i * 0.755 % 1)
            z = -0.5 + t * 0.8
            s = 1 if i % 2 else -1
            r = 0.2 + 0.018 * step(-0.1, 0.3, z)
            ball(bm, (s * math.sin(a) * r * 0.82, 0.985 + math.cos(a) * r, z), (0.007, 0.007, 0.018), (0, 0, 0), 1)

    def horns(bm):
        big = 1.35 if tack else 1
        for s in SIDES:
            q = lambda x, y, z: (s * x * big, 1.66 + (y - 1.66) * big, 0.72 + (z - 0.72) * big)
            tube(bm, [q(0.05, 1.66, 0.72), q(0.16, 1.84, 0.62), q(0.25, 2.04, 0.68), q(0.23, 2.2, 0.8)], [0.02, 0.018, 0.014, 0.006], 7, sub=3)
            for a, b, c2 in (((0.07, 1.7, 0.7), (0.11, 1.78, 0.82), (0.1, 1.88, 0.88)), ((0.17, 1.86, 0.62), (0.22, 1.94, 0.74), (0.2, 2.03, 0.82)), ((0.25, 2.03, 0.68), (0.33, 2.12, 0.66), (0.35, 2.21, 0.68))):
                tube(bm, [q(*a), q(*b), q(*c2)], [0.014, 0.011, 0.004], 6, sub=2)

    def hooves(bm):
        for s in SIDES:
            tube(bm, [(s * 0.12, 0.06, 0.32), (s * 0.12, 0.0, 0.345)], [0.03, 0.04], 8, sub=1)
            tube(bm, [(s * 0.125, 0.06, -0.48), (s * 0.125, 0.0, -0.455)], [0.03, 0.04], 8, sub=1)

    extras = [(eyes(0.075, 1.61, 0.8, 0.017), DARK), (nose(1.525, 1.09, (0.03, 0.022, 0.02)), DARK), (horns, antler), (hooves, HOOF)]
    if spots:
        extras.append((dapples, 0xd8c4a0))
    if tack:
        extras += saddle(1.2, -0.02, 0.19, 0.225, 0x2f6a4a, 0xd8b45a)
    animal(name, build, paint, extras, joints(front, back, (1.06, 0.4), (1.57, 0.74), (1.06, -0.6)), 0.017, 3600)


def saddle(y, z, half, girth, cloth, trim):
    """A blanket and seat on a back whose top is at (y, z); `half` its half width there."""
    def sheet(grow, long, drop):
        def make(bm):
            rows = []
            for i in range(9):
                a = (i / 8 - 0.5) * 2 * drop
                x, h = math.sin(a) * (half + grow), y - (half * 1.15) + math.cos(a) * (half * 1.15 + grow)
                if abs(a) > 1.57:
                    h = y - half * 1.15 - (abs(a) - 1.57) * girth
                    x = math.copysign(half + grow, a)
                rows.append([bm.verts.new((x, h, z + (k / 4 - 0.5) * long)) for k in range(5)])
            for a, b in zip(rows, rows[1:]):
                for k in range(4):
                    bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            ext = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.012)
        return make

    def seat(bm):
        tube(bm, [(0, y + 0.02, z - 0.2), (0, y + 0.015, z), (0, y + 0.03, z + 0.18)], [0.1, 0.085, 0.07], 10)
        tube(bm, [(-0.1, y + 0.1, z - 0.24), (0, y + 0.14, z - 0.25), (0.1, y + 0.1, z - 0.24)], [0.03, 0.035, 0.03], 8)
    return [(sheet(0.022, 0.64, 2.1), trim), (sheet(0.034, 0.56, 2.0), cloth), (seat, 0x3a2218)]


cervid('deer', 0xa06a3a, 0xe8dcc6, 0x8a7250, True, False)
cervid('stag', 0xcfc4b2, 0xf4efe6, 0xc0a060, False, True)


# --------------------------------------------------------------------------- horse
def horse():
    front = [(1.12, 0.46), (0.86, 0.4), (0.5, 0.44), (0.14, 0.42), (0.04, 0.46)]
    back = [(1.12, -0.5), (0.86, -0.4), (0.55, -0.63), (0.14, -0.56), (0.04, -0.52)]

    def build(bm):
        tube(bm, [(0, 1.2, -0.7), (0, 1.22, -0.5), (0, 1.14, -0.08), (0, 1.14, 0.34), (0, 1.2, 0.56)], [0.17, 0.27, 0.275, 0.29, 0.18], 18, 0.84)
        tube(bm, [(0, 1.2, 0.42), (0, 1.48, 0.66), (0, 1.74, 0.82), (0, 1.88, 0.88)], [0.27, 0.185, 0.125, 0.11], 14, 0.66)
        tube(bm, [(0, 1.89, 0.86), (0, 1.86, 1.0), (0, 1.74, 1.2), (0, 1.64, 1.34)], [0.115, 0.115, 0.075, 0.068], 14, 0.78)
        for s in SIDES:
            ball(bm, (s * 0.14, 1.04, -0.48), (0.13, 0.28, 0.23), (0.2, 0, 0))
            ball(bm, (s * 0.13, 1.06, 0.42), (0.11, 0.25, 0.17), (-0.2, 0, 0))
            leaf(bm, (s * 0.055, 1.96, 0.86), (s * 0.075, 2.12, 0.87), 0.032, 0.018)
        legs(bm, front, back, 0.15, 0.155, [0.12, 0.085, 0.052, 0.038, 0.055], [0.17, 0.115, 0.06, 0.04, 0.056])

    def paint(p, n):
        # Near white: the coat's colour is put on by the game.
        c = V((0.82, 0.82, 0.82))
        c = mix(c, V((0.25, 0.25, 0.25)), step(0.7, 0.25, p.y) * 0.85)
        c = mix(c, V((0.35, 0.33, 0.33)), step(1.22, 1.36, p.z) * 0.8)
        return mix(c, V((1.5, 1.5, 1.5)), step(0.035, 0.015, abs(p.x)) * step(1.0, 1.06, p.z) * step(0.2, 0.6, n.y) * 0.8)

    def mane(bm):
        for i in range(15):
            t = i / 14
            y, z = 1.42 + t * 0.55, 0.42 + t * 0.44
            s = 1 if i % 2 else 0.6
            tube(bm, [(0.0, y + 0.06, z), (0.075, y + 0.03, z - 0.02), (0.11, y - 0.13 * s - 0.06, z + 0.0)], [0.03, 0.036, 0.008], 6, sub=2)
        tube(bm, [(0, 2.0, 0.92), (0, 1.97, 1.02), (0.01, 1.86, 1.08)], [0.03, 0.035, 0.01], 6, sub=2)

    def tail(bm):
        for dx, dz, r in ((0, 0, 0.075), (0.05, 0.02, 0.05), (-0.05, 0.02, 0.05), (0, -0.05, 0.05)):
            tube(bm, [(dx * 0.3, 1.33, -0.78), (dx * 0.8, 1.24, -0.94 + dz), (dx, 0.95, -1.0 + dz), (dx * 1.2, 0.56, -0.97 + dz)], [0.035, r, r * 0.95, 0.008], 7, sub=3)

    def hooves(bm):
        for s in SIDES:
            tube(bm, [(s * 0.15, 0.09, 0.44), (s * 0.15, 0.0, 0.47)], [0.045, 0.066], 9, sub=1)
            tube(bm, [(s * 0.155, 0.09, -0.54), (s * 0.155, 0.0, -0.51)], [0.045, 0.066], 9, sub=1)

    def bridle(bm):
        for s in SIDES:
            tube(bm, [(s * 0.07, 1.73, 1.25), (s * 0.13, 1.62, 0.95), (s * 0.16, 1.55, 0.6), (s * 0.08, 1.56, 0.22)], [0.009] * 4, 5, sub=4)
        for y, z, r in ((1.72, 1.23, 0.085), (1.87, 0.98, 0.12)):
            tube(bm, [(math.cos(a) * r * 0.86, y + math.sin(a) * r * 0.75, z + math.sin(a) * r * 0.55) for a in (math.tau * k / 10 for k in range(11))], [0.011] * 11, 5, sub=1)

    animal('horse', build, paint, [(eyes(0.085, 1.89, 0.99, 0.021), DARK), (mane, 0x241a14), (tail, 0x241a14), (hooves, 0x302824), (bridle, 0x3a2416)] + saddle(1.41, -0.06, 0.23, 0.3, 0x7a2430, 0xc8a04a), joints(front, back, (1.24, 0.46), (1.86, 0.88), (1.32, -0.76)), 0.022, 4200)


horse()


# ----------------------------------------------------------------- wolf, fox and bear
def canid(name, k, coat, under, back_c, sock, eye, muzzle, brush, ears):
    """`k` scales a wolf of 0.8 m at the shoulder."""
    q = lambda *a: tuple(c * k for c in a)
    front = [(0.62, 0.3), (0.42, 0.25), (0.16, 0.27), (0.05, 0.28), (0.025, 0.33)]
    back = [(0.62, -0.34), (0.42, -0.25), (0.22, -0.43), (0.05, -0.38), (0.025, -0.33)]
    front, back = [q(*p) for p in front], [q(*p) for p in back]

    def build(bm):
        tube(bm, [q(0, 0.67, -0.46), q(0, 0.68, -0.3), q(0, 0.66, -0.02), q(0, 0.65, 0.24), q(0, 0.68, 0.38)], [r * k for r in (0.085, 0.125, 0.125, 0.165, 0.11)], 16, 0.8)
        tube(bm, [q(0, 0.68, 0.24), q(0, 0.78, 0.42), q(0, 0.86, 0.54)], [r * k for r in (0.155, 0.12, 0.098)], 12, 0.86)
        ball(bm, q(0, 0.88, 0.57), q(0.092, 0.085, 0.098))
        tube(bm, [q(0, 0.865, 0.62), q(0, 0.845, 0.7), q(0, 0.835, 0.79)], [r * k for r in (0.062, 0.044 * muzzle, 0.03 * muzzle)], 10, 0.9)
        for s in SIDES:
            ball(bm, q(s * 0.085, 0.57, -0.32), q(0.065, 0.155, 0.12), (0.25, 0, 0))
            ball(bm, q(s * 0.085, 0.6, 0.27), q(0.06, 0.15, 0.1), (-0.2, 0, 0))
            leaf(bm, q(s * 0.055, 0.935, 0.545), q(s * 0.082, 0.935 + 0.12 * ears, 0.535), 0.04 * k * ears ** 0.5, 0.016 * k)
        legs(bm, front, back, 0.095 * k, 0.095 * k, [r * k for r in (0.07, 0.05, 0.032, 0.03, 0.034)], [r * k for r in (0.09, 0.062, 0.032, 0.03, 0.034)])
        tube(bm, [q(0, 0.72, -0.46), q(0, 0.66, -0.62), q(0, 0.52, -0.76), q(0, 0.4, -0.88)], [r * k * brush for r in (0.035, 0.06, 0.068, 0.02)], 10)

    c0, c1, c2, c3 = rgb(coat), rgb(under), rgb(back_c), rgb(sock)

    def paint(p, n):
        x, y, z = p / k
        c = mix(c0, c2, step(0.68, 0.8, y + noise.noise(p / k * 7) * 0.05) * step(0.4, 0.3, z) * 0.9)
        c = mix(c, c1, step(-0.1, -0.7, n.y) * step(0.44, 0.55, y))
        c = mix(c, c1, step(0.6, 0.72, z) * step(0.885, 0.85, y))
        c = mix(c, c1, step(0.3, 0.42, z) * step(0.78, 0.7, y) * step(0.5, 0.56, y))
        c = mix(c, c3, step(0.34, 0.2, y) * step(-0.5, -0.46, z))
        tip = c1 if name == 'fox' else c2
        c = mix(c, tip, step(-0.76, -0.82, z))
        return mix(c, c2 if name == 'wolf' else c3, step(1.0, 1.04, y) * 0.8)

    animal(name, build, paint, [(eyes(0.053 * k, 0.9 * k, 0.635 * k, 0.012 * k), eye), (nose(0.85 * k, 0.815 * k, (0.021 * k, 0.017 * k, 0.017 * k)), DARK)], joints(front, back, q(0.7, 0.3), q(0.87, 0.53), q(0.72, -0.46)), 0.0125 * k, 3200)


canid('wolf', 1.12, 0x7c7f86, 0xd2d0ca, 0x44474e, 0xa9a8a4, 0xd8a020, 1.0, 1.0, 1.0)
canid('fox', 0.62, 0xc45a22, 0xf2ece2, 0xb04c1a, 0x1c1512, 0x3a2408, 0.72, 1.55, 1.35)


def bear():
    front = [(0.86, 0.46), (0.56, 0.4), (0.24, 0.44), (0.07, 0.45), (0.05, 0.56)]
    back = [(0.84, -0.5), (0.54, -0.38), (0.24, -0.56), (0.07, -0.5), (0.05, -0.38)]

    def build(bm):
        tube(bm, [(0, 0.9, -0.78), (0, 0.98, -0.5), (0, 0.96, -0.05), (0, 1.0, 0.36), (0, 0.98, 0.6)], [0.24, 0.42, 0.44, 0.43, 0.27], 18, 0.86)
        ball(bm, (0, 1.28, 0.34), (0.27, 0.22, 0.32))
        tube(bm, [(0, 1.04, 0.5), (0, 1.1, 0.78), (0, 1.12, 0.92)], [0.34, 0.26, 0.22], 14, 0.9)
        ball(bm, (0, 1.13, 0.97), (0.215, 0.2, 0.21))
        tube(bm, [(0, 1.09, 1.08), (0, 1.05, 1.22), (0, 1.04, 1.3)], [0.13, 0.095, 0.078], 12, 0.92)
        for s in SIDES:
            ball(bm, (s * 0.165, 1.31, 0.92), (0.07, 0.075, 0.035))
            ball(bm, (s * 0.24, 0.78, -0.46), (0.19, 0.34, 0.28), (0.2, 0, 0))
            ball(bm, (s * 0.23, 0.8, 0.44), (0.17, 0.32, 0.22), (-0.15, 0, 0))
        legs(bm, front, back, 0.26, 0.27, [0.2, 0.155, 0.12, 0.105, 0.09], [0.24, 0.175, 0.125, 0.11, 0.1], 0.92)
        ball(bm, (0, 1.05, -0.96), 0.075)

    c0, c1, c2 = rgb(0x4a3020), rgb(0x8a684c), rgb(0x2a1a12)

    def paint(p, n):
        c = mix(c0, rgb(0x6a4830), step(1.1, 1.45, p.y) * 0.6)
        c = mix(c, c2, step(0.5, 0.1, p.y) * 0.85)
        c = mix(c, c2, step(-0.4, -0.9, n.y) * 0.5)
        return mix(c, c1, step(1.13, 1.22, p.z) * step(1.2, 1.1, p.y))

    def claws(bm):
        for s in SIDES:
            for i in range(4):
                for x, z in ((0.26, 0.6), (0.27, -0.34)):
                    dx = (i - 1.5) * 0.04
                    tube(bm, [(s * x + dx, 0.05, z), (s * x + dx, 0.01, z + 0.07)], [0.011, 0.004], 5, sub=1)

    animal('bear', build, paint, [(eyes(0.1, 1.175, 1.13, 0.018), DARK), (nose(1.065, 1.37, (0.045, 0.034, 0.03)), DARK), (claws, 0x15100d)], joints(front, back, (1.06, 0.56), (1.12, 0.88), (1.05, -0.9)), 0.03, 3400, 8)


bear()


# ------------------------------------------------------------------- boar and war boar
def boar(name, k, coat, war):
    q = lambda *a: tuple(c * k for c in a)
    front = [q(*p) for p in ((0.52, 0.26), (0.34, 0.22), (0.17, 0.24), (0.06, 0.23), (0.02, 0.255))]
    back = [q(*p) for p in ((0.52, -0.34), (0.34, -0.26), (0.2, -0.4), (0.06, -0.35), (0.02, -0.32))]

    def build(bm):
        tube(bm, [q(0, 0.52, -0.5), q(0, 0.58, -0.34), q(0, 0.58, 0.0), q(0, 0.62, 0.24), q(0, 0.6, 0.38)], [r * k for r in (0.13, 0.22, 0.25, 0.275, 0.19)], 16, 0.78)
        tube(bm, [q(0, 0.6, 0.3), q(0, 0.58, 0.48), q(0, 0.5, 0.64), q(0, 0.41, 0.82), q(0, 0.385, 0.88)], [r * k for r in (0.22, 0.185, 0.125, 0.07, 0.066)], 14, 0.8)
        for s in SIDES:
            leaf(bm, q(s * 0.095, 0.7, 0.46), q(s * 0.15, 0.84, 0.44), 0.05 * k, 0.018 * k)
            ball(bm, q(s * 0.1, 0.45, -0.32), q(0.085, 0.16, 0.13), (0.2, 0, 0))
            ball(bm, q(s * 0.1, 0.46, 0.25), q(0.08, 0.16, 0.12))
        legs(bm, front, back, 0.12 * k, 0.12 * k, [r * k for r in (0.09, 0.062, 0.038, 0.03, 0.036)], [r * k for r in (0.11, 0.075, 0.04, 0.03, 0.036)])
        tube(bm, [q(0, 0.62, -0.56), q(0, 0.54, -0.64), q(0, 0.42, -0.65)], [0.02 * k, 0.017 * k, 0.024 * k], 6)

    c0, c1 = rgb(coat), rgb(0x17110e)

    def paint(p, n):
        x, y, z = p / k
        c = mix(c0, rgb(0x7a6450), step(0.2, 0.9, n.y) * 0.35 * step(0.2, -0.3, z))
        c = mix(c, c1, step(0.34, 0.14, y) * 0.9)
        c = mix(c, c1, step(-0.3, -0.9, n.y) * 0.4)
        return mix(c, rgb(0x9a6a5c), step(0.875, 0.9, z))

    def ridge(bm):
        for i in range(17):
            t = i / 16
            z = 0.52 - t * 0.85
            y = 0.76 + math.sin(min(1, t * 1.7) * math.pi * 0.62) * 0.115 - t * 0.055
            h = 0.11 * (1 - t * 0.65)
            for dx in (-0.018, 0.018):
                tube(bm, [q(dx, y - 0.03, z), q(dx * 1.6, y + h * 0.6, z - 0.03), q(dx, y + h, z - 0.08)], [0.016 * k, 0.012 * k, 0.003 * k], 5, sub=2)

    def tusks(bm):
        g = 1.7 if war else 1
        for s in SIDES:
            tube(bm, [q(s * 0.055, 0.4, 0.8), q(s * (0.055 + 0.045 * g), 0.42, 0.8 + 0.03 * g), q(s * (0.055 + 0.04 * g), 0.4 + 0.1 * g, 0.8 + 0.02 * g)], [0.014 * k * g ** 0.5, 0.012 * k * g ** 0.5, 0.003 * k], 7, sub=3)

    def hooves(bm):
        for s in SIDES:
            tube(bm, [q(s * 0.12, 0.05, 0.24), q(s * 0.12, 0.0, 0.26)], [0.032 * k, 0.038 * k], 8, sub=1)
            tube(bm, [q(s * 0.12, 0.05, -0.335), q(s * 0.12, 0.0, -0.315)], [0.032 * k, 0.038 * k], 8, sub=1)

    extras = [(eyes(0.083 * k, 0.6 * k, 0.61 * k, 0.012 * k), 0xc04818 if war else DARK), (ridge, 0x1c1411), (tusks, 0xefe6cf), (hooves, HOOF)]
    if war:
        extras += saddle(0.8 * k, -0.12 * k, 0.2 * k, 0.16 * k, 0x8a2a1c, 0x3a3e46)
    animal(name, build, paint, extras, joints(front, back, q(0.62, 0.32), q(0.56, 0.5), q(0.62, -0.54)), 0.0155 * k, 3200)


boar('boar', 1.0, 0x43342a, False)
boar('hog', 1.62, 0x54443a, True)


# -------------------------------------------------------------------------- rabbit
def rabbit():
    front = [(0.17, 0.085), (0.11, 0.075), (0.045, 0.085), (0.015, 0.09), (0.012, 0.115)]
    back = [(0.16, -0.1), (0.1, -0.02), (0.045, -0.125), (0.016, -0.09), (0.014, 0.0)]

    def build(bm):
        tube(bm, [(0, 0.15, -0.17), (0, 0.18, -0.1), (0, 0.185, 0.0), (0, 0.18, 0.1)], [0.08, 0.105, 0.095, 0.07], 14, 0.84)
        tube(bm, [(0, 0.19, 0.07), (0, 0.245, 0.13), (0, 0.27, 0.15)], [0.068, 0.052, 0.05], 10, 0.9)
        ball(bm, (0, 0.285, 0.165), (0.05, 0.054, 0.066), (0.25, 0, 0))
        ball(bm, (0, 0.27, 0.215), (0.034, 0.032, 0.036))
        for s in SIDES:
            leaf(bm, (s * 0.026, 0.325, 0.145), (s * 0.08, 0.45, 0.095), 0.036, 0.011)
            ball(bm, (s * 0.06, 0.12, -0.09), (0.042, 0.075, 0.08))
        legs(bm, front, back, 0.045, 0.062, [0.03, 0.022, 0.016, 0.015, 0.015], [0.045, 0.034, 0.021, 0.018, 0.017])
        ball(bm, (0, 0.18, -0.255), 0.036)

    c0, c1 = rgb(0x94795a), rgb(0xf0e9dd)

    def paint(p, n):
        c = mix(c0, rgb(0x6a543e), step(0.2, 0.9, n.y) * 0.5)
        c = mix(c, c1, step(-0.25, -0.75, n.y))
        c = mix(c, c1, step(-0.225, -0.245, p.z))
        c = mix(c, c1, step(0.05, 0.02, p.y) * 0.6)
        c = mix(c, c1, step(0.215, 0.24, p.z) * step(0.275, 0.262, p.y) * 0.8)
        return mix(c, rgb(0xc89a88), step(0.35, 0.38, p.y) * step(0.3, 0.8, n.z) * 0.6)

    animal('rabbit', build, paint, [(eyes(0.043, 0.3, 0.185, 0.0095), DARK), (nose(0.278, 0.25, 0.007), 0xb87068)], joints(front, back, (0.2, 0.085), (0.275, 0.14), (0.18, -0.23)), 0.0068, 2200, 5)


rabbit()


# ================================================================ the strange ones
def wings(lead, trail, thick, both=True):
    """Wings, flippers or fins between a leading and a trailing edge, both given from root to tip."""
    def make(bm):
        for s in (SIDES if both else (1,)):
            rows = []
            for i in range(len(lead) * 3 - 2):
                t = i / 3
                j = min(len(lead) - 2, int(t))
                f = t - j
                a = V(lead[j]).lerp(V(lead[j + 1]), f)
                b = V(trail[j]).lerp(V(trail[j + 1]), f)
                k = thick * (1 - 0.75 * i / (len(lead) * 3 - 3))
                ring = []
                for q, h in ((0, 0), (0.18, 0.8), (0.45, 1), (0.75, 0.55), (1, 0), (0.75, -0.45), (0.45, -0.8), (0.18, -0.65)):
                    p = a.lerp(b, q)
                    up = V((0, 1, 0)) if both else V((1, 0, 0))
                    p = p + up * h * k
                    ring.append(bm.verts.new((s * p.x, p.y, p.z)))
                rows.append(ring)
            for a, b in zip(rows, rows[1:]):
                for k in range(8):
                    bm.faces.new((a[k], a[(k + 1) % 8], b[(k + 1) % 8], b[k]))
            bm.faces.new(rows[0][::-1])
            bm.faces.new(rows[-1])
    make.beats = both
    return make


def upright(lead, trail, thick):
    """A fin in the middle: back, tail or crest."""
    return wings(lead, trail, thick, False)


def fades(a, b, axis, lo, hi):
    a, b = rgb(a), rgb(b)
    return lambda p: mix(a, b, step(lo, hi, abs(p[axis]) if axis == 0 else p[axis]))


def swims(how='swim'):
    """'swim': the body sways from side to side; 'wave': up and down, as whales do."""
    return {'motion': how, 'wing': (0, 0)}


def flaps(x, y):
    return {'motion': 'flap', 'wing': (x, y)}


# ------------------------------------------------------------------- under the sea
def silverfin():
    def build(bm):
        tube(bm, [(0, 0.12, -0.24), (0, 0.12, -0.1), (0, 0.12, 0.06), (0, 0.12, 0.2), (0, 0.115, 0.25)], [0.02, 0.062, 0.088, 0.055, 0.025], 14, 0.5)
    top, side, belly = rgb(0x1f6a86), rgb(0x9fd6e4), rgb(0xf4fbff)

    def paint(p, n):
        c = mix(side, top, step(0.13, 0.17, p.y))
        c = mix(c, belly, step(0.1, 0.06, p.y))
        return mix(c, rgb(0xffb84a), step(0.012, 0.004, abs(p.y - 0.13)) * step(0.16, 0.1, p.z))
    fin = fades(0x2a86a0, 0xffc05a, 1, 0.1, 0.24)
    animal('silverfin', build, paint, [
        (eyes(0.03, 0.135, 0.19, 0.011), DARK),
        (upright([(0, 0.12, -0.21), (0, 0.17, -0.29), (0, 0.23, -0.36)], [(0, 0.12, -0.24), (0, 0.135, -0.31), (0, 0.2, -0.39)], 0.006), fin),
        (upright([(0, 0.12, -0.21), (0, 0.07, -0.29), (0, 0.01, -0.36)], [(0, 0.12, -0.24), (0, 0.105, -0.31), (0, 0.04, -0.39)], 0.006), fin),
        (upright([(0, 0.19, 0.08), (0, 0.25, 0.02)], [(0, 0.17, -0.1), (0, 0.21, -0.12)], 0.006), fin),
        (wings([(0.035, 0.1, 0.09), (0.12, 0.07, 0.03)], [(0.035, 0.09, 0.03), (0.1, 0.06, -0.03)], 0.005), fin),
    ], swims(), 0.008, 700, 3)


def manta():
    def build(bm):
        ball(bm, (0, 0.24, 0.1), (0.42, 0.17, 0.62))
        ball(bm, (0, 0.23, -0.35), (0.26, 0.11, 0.4))
        for s in SIDES:
            tube(bm, [(s * 0.2, 0.23, 0.55), (s * 0.24, 0.2, 0.78), (s * 0.18, 0.17, 0.92)], [0.07, 0.05, 0.03], 8)
    back, belly, spot = rgb(0x18324a), rgb(0xe6f2f4), rgb(0x54c6d8)

    def paint(p, n):
        c = mix(belly, back, step(-0.25, 0.1, n.y))
        return mix(c, spot, step(0.1, 0.3, noise.noise(p * 7)) * step(0.2, 0.7, n.y) * 0.8)
    wing = lambda p: mix(paint(p, V((0, 1 if p.y > 0.225 else -1, 0))), spot, step(1.35, 1.75, abs(p.x)) * 0.6)
    animal('manta', build, paint, [
        (eyes(0.33, 0.27, 0.52, 0.03), DARK),
        (wings([(0.25, 0.235, 0.6), (0.8, 0.235, 0.42), (1.35, 0.235, 0.02), (1.8, 0.235, -0.42)], [(0.25, 0.235, -0.5), (0.75, 0.235, -0.42), (1.25, 0.235, -0.36), (1.75, 0.235, -0.5)], 0.075), wing),
        (lambda bm: tube(bm, [(0, 0.23, -0.65), (0, 0.24, -1.1), (0, 0.22, -1.7)], [0.03, 0.015, 0.005], 6), 0x18324a),
        (upright([(0, 0.3, -0.45), (0, 0.44, -0.6)], [(0, 0.28, -0.62), (0, 0.4, -0.68)], 0.012), 0x18324a),
    ], flaps(0.3, 0.235), 0.028, 1100)


def turtle():
    def build(bm):
        ball(bm, (0, 0.32, 0), (0.5, 0.25, 0.64))
        ball(bm, (0, 0.25, 0.02), (0.46, 0.17, 0.6))
        tube(bm, [(0, 0.3, 0.5), (0, 0.33, 0.7), (0, 0.36, 0.84)], [0.13, 0.115, 0.1], 12)
        ball(bm, (0, 0.36, 0.88), (0.115, 0.11, 0.15))
        tube(bm, [(0, 0.26, -0.58), (0, 0.23, -0.76)], [0.06, 0.02], 8)
    shell, seam, skin, belly = rgb(0x5a6a2c), rgb(0xd0b060), rgb(0x3f7a68), rgb(0xe8dca8)

    def paint(p, n):
        on = step(0.26, 0.31, p.y) * step(0.62, 0.56, abs(p.z))
        plate = min(abs((p.z * 3.4 + 0.5) % 1 - 0.5), abs((abs(p.x) * 3.6 + (0.5 if int(p.z * 3.4 + 20.5) % 2 else 0)) % 1 - 0.5))
        c = mix(shell, seam, step(0.09, 0.03, plate) * 0.8)
        return mix(mix(skin, belly, step(-0.1, -0.7, n.y)), c, on)
    skinny = lambda p: mix(skin, seam, step(0.1, 0.4, noise.noise(p * 14)) * 0.5)
    animal('turtle', build, paint, [
        (eyes(0.085, 0.4, 0.95, 0.02), DARK),
        (wings([(0.34, 0.27, 0.46), (0.72, 0.25, 0.46), (1.15, 0.22, 0.1)], [(0.36, 0.27, 0.2), (0.7, 0.25, 0.18), (1.08, 0.22, -0.02)], 0.045), skinny),
        (wings([(0.28, 0.25, -0.42), (0.56, 0.23, -0.66)], [(0.18, 0.25, -0.56), (0.42, 0.23, -0.84)], 0.03), skinny),
    ], flaps(0.36, 0.27), 0.024, 1300)


def eel():
    def build(bm):
        tube(bm, [(0, 0.16, 0.95), (0, 0.17, 0.72), (0, 0.15, 0.4), (0, 0.15, -0.1), (0, 0.15, -0.6), (0, 0.15, -1.05)], [0.055, 0.1, 0.095, 0.09, 0.065, 0.015], 12, 0.72, 6)
        tube(bm, [(0, 0.11, 0.98), (0, 0.105, 0.76)], [0.035, 0.05], 8)
    base, band, belly = rgb(0xd8a42c), rgb(0x3a2418), rgb(0xf2e0a0)

    def paint(p, n):
        c = mix(base, band, step(0.0, 0.18, noise.noise(V((p.x * 6, p.y * 6, p.z * 9)))))
        return mix(c, belly, step(-0.3, -0.8, n.y))
    animal('eel', build, paint, [
        (eyes(0.05, 0.2, 0.9, 0.014), 0x9affe0),
        (upright([(0, 0.24, 0.6), (0, 0.31, 0.3), (0, 0.29, -0.4), (0, 0.24, -1.0)], [(0, 0.2, 0.55), (0, 0.19, 0.3), (0, 0.19, -0.4), (0, 0.12, -1.15)], 0.01), 0x7a5a1c),
    ], swims(), 0.014, 1000, 4)


def shark():
    def build(bm):
        tube(bm, [(0, 0.52, -1.35), (0, 0.5, -0.9), (0, 0.48, -0.2), (0, 0.48, 0.45), (0, 0.5, 1.05), (0, 0.53, 1.42)], [0.06, 0.17, 0.34, 0.37, 0.24, 0.07], 18, 0.84)
    back, belly = rgb(0x4a5f74), rgb(0xeef2f2)

    def paint(p, n):
        c = mix(belly, back, step(0.36, 0.5, p.y + noise.noise(p * 4) * 0.05))
        gill = step(0.02, 0.006, min(abs(p.z - z) for z in (0.58, 0.66, 0.74, 0.82))) * step(0.36, 0.42, p.y) * step(0.62, 0.56, p.y)
        c = mix(c, rgb(0x1c2630), gill)
        return mix(c, rgb(0x5a1a20), step(0.02, 0.008, abs(p.y - 0.36 - (1.1 - p.z) * 0.1)) * step(0.85, 0.95, p.z) * step(1.25, 1.18, p.z))
    fin = fades(0x4a5f74, 0x2a3844, 1, 0.6, 1.15)
    animal('shark', build, paint, [
        (eyes(0.19, 0.58, 1.06, 0.028), DARK),
        (upright([(0, 0.78, 0.25), (0, 1.02, 0.02), (0, 1.18, -0.16)], [(0, 0.74, -0.25), (0, 0.98, -0.22), (0, 1.14, -0.26)], 0.03), fin),
        (upright([(0, 0.54, -1.2), (0, 0.85, -1.5), (0, 1.12, -1.75)], [(0, 0.5, -1.4), (0, 0.78, -1.64), (0, 1.06, -1.82)], 0.026), fin),
        (upright([(0, 0.52, -1.2), (0, 0.3, -1.45), (0, 0.14, -1.58)], [(0, 0.54, -1.4), (0, 0.32, -1.56), (0, 0.16, -1.64)], 0.022), fin),
        (wings([(0.24, 0.36, 0.52), (0.58, 0.26, 0.3), (0.9, 0.2, -0.04)], [(0.24, 0.35, 0.12), (0.55, 0.26, 0.02), (0.85, 0.2, -0.14)], 0.03), fin),
        (wings([(0.12, 0.34, -0.62), (0.3, 0.24, -0.8)], [(0.1, 0.34, -0.82), (0.26, 0.24, -0.92)], 0.016), fin),
    ], swims(), 0.034, 1500)


def longneck():
    def build(bm):
        tube(bm, [(0, 0.72, -1.7), (0, 0.72, -1.1), (0, 0.75, -0.4), (0, 0.78, 0.3), (0, 0.84, 0.9)], [0.09, 0.3, 0.62, 0.66, 0.32], 18, 0.95)
        tube(bm, [(0, 0.84, 0.8), (0, 1.05, 1.5), (0, 1.5, 2.1), (0, 1.95, 2.55), (0, 2.12, 2.85)], [0.33, 0.21, 0.16, 0.14, 0.14], 12)
        ball(bm, (0, 2.14, 2.98), (0.16, 0.14, 0.26))
        tube(bm, [(0, 2.1, 3.1), (0, 2.06, 3.38)], [0.11, 0.06], 10, 1.1)
        tube(bm, [(0, 0.72, -1.6), (0, 0.76, -2.2), (0, 0.72, -2.8)], [0.14, 0.09, 0.02], 10)
    back, belly, spot = rgb(0x1f5a6a), rgb(0xd8e6cc), rgb(0x7ad0b0)

    def paint(p, n):
        c = mix(back, belly, step(-0.1, -0.65, n.y))
        return mix(c, spot, step(0.18, 0.34, noise.noise(p * 3.2)) * step(-0.1, 0.4, n.y) * 0.8)
    fl = fades(0x1f5a6a, 0x7ad0b0, 0, 0.8, 1.9)
    animal('longneck', build, paint, [
        (eyes(0.135, 2.2, 3.05, 0.03), DARK),
        (wings([(0.45, 0.62, 0.75), (1.05, 0.54, 0.62), (1.8, 0.45, 0.05)], [(0.45, 0.62, 0.25), (1.0, 0.54, 0.1), (1.7, 0.45, -0.15)], 0.075), fl),
        (wings([(0.4, 0.6, -0.75), (0.9, 0.52, -0.95), (1.4, 0.45, -1.4)], [(0.36, 0.6, -1.15), (0.82, 0.52, -1.35), (1.3, 0.45, -1.55)], 0.06), fl),
    ], flaps(0.5, 0.62), 0.05, 1900)


# --------------------------------------------------------------------- in the sky
def feathers(root, tip, reach):
    a, b = rgb(root), rgb(tip)

    def paint(p):
        c = mix(a, b, step(reach * 0.45, reach * 0.95, abs(p.x)))
        return c * (0.86 + 0.22 * step(0.25, 0.75, (abs(p.x) / reach * 11) % 1))
    return paint


def bird(name, k, body_c, belly_c, wing_c, tip_c, beak, round_, span):
    q = lambda *a: tuple(c * k for c in a)

    def build(bm):
        tube(bm, [q(0, 0.2, -0.3), q(0, 0.2, -0.12), q(0, 0.2, 0.1), q(0, 0.24, 0.26)], [r * k * round_ for r in (0.04, 0.115, 0.13, 0.08)], 14, 0.95)
        ball(bm, q(0, 0.27 + 0.02 * round_, 0.33), 0.088 * k * (0.5 + 0.5 * round_))
    b0, b1 = rgb(body_c), rgb(belly_c)

    def paint(p, n):
        return mix(mix(b0, b1, step(0.1, -0.5, n.y)), b1, step(0.36, 0.4, p.z / k) * 0.5)

    def bill(bm):
        tube(bm, [q(0, 0.28, 0.4), q(0, 0.27, 0.47), q(0, 0.23, 0.505)], [0.03 * k, 0.022 * k, 0.004 * k], 8, sub=3)

    def feet(bm):
        for s in SIDES:
            tube(bm, [q(s * 0.05, 0.12, -0.05), q(s * 0.055, 0.03, -0.16)], [0.014 * k, 0.01 * k], 6, sub=1)
    y = 0.24 * k
    w = [(x * span * k, y, z * k) for x, z in ((0.08, 0.19), (0.4, 0.27), (0.75, 0.16), (1.0, -0.06))]
    t = [(x * span * k, y, z * k) for x, z in ((0.08, -0.14), (0.38, -0.16), (0.7, -0.17), (0.96, -0.2))]
    animal(name, build, paint, [
        (eyes(0.066 * k * (0.5 + 0.5 * round_), 0.3 * k, 0.375 * k, 0.014 * k), DARK), (bill, beak), (feet, beak),
        (wings(w, t, 0.022 * k), feathers(wing_c, tip_c, span * k)),
        (wings([q(0.0, 0.2, -0.24), q(0.09, 0.2, -0.42), q(0.13, 0.2, -0.56)], [q(0.0, 0.2, -0.52), q(0.05, 0.2, -0.58), q(0.11, 0.2, -0.6)], 0.012 * k), feathers(wing_c, tip_c, 0.2 * k)),
    ], flaps(0.09 * k, y), 0.0135 * k, 900, 4)


def cloudram():
    front = [(0.62, 0.3), (0.4, 0.27), (0.2, 0.29), (0.06, 0.28), (0.02, 0.31)]
    back = [(0.62, -0.32), (0.4, -0.27), (0.22, -0.4), (0.06, -0.36), (0.02, -0.33)]

    def build(bm):
        for i in range(34):
            a, t = i * 2.4, i / 33
            z = -0.48 + t * 0.9
            r = 0.2 * math.sin(math.pi * (0.12 + 0.76 * t)) ** 0.5
            ball(bm, (math.cos(a) * r, 0.76 + math.sin(a) * r, z), 0.135 + 0.03 * math.sin(i * 1.7), sub=2)
        ball(bm, (0, 0.76, 0), (0.25, 0.25, 0.46))
        tube(bm, [(0, 0.84, 0.36), (0, 0.97, 0.52), (0, 0.99, 0.62)], [0.13, 0.1, 0.095], 12)
        tube(bm, [(0, 1.0, 0.6), (0, 0.95, 0.72), (0, 0.9, 0.8)], [0.09, 0.07, 0.05], 12, 0.85)
        for s in SIDES:
            leaf(bm, (s * 0.07, 1.02, 0.58), (s * 0.2, 0.97, 0.55), 0.035, 0.014)
            ball(bm, (s * 0.07, 1.07, 0.55), 0.07, sub=2)
        legs(bm, front, back, 0.13, 0.13, [0.075, 0.05, 0.035, 0.03, 0.034], [0.09, 0.06, 0.036, 0.03, 0.034])
    wool, sky, face = rgb(0xf6f4ff), rgb(0xb8d0f0), rgb(0x6a5a78)

    def paint(p, n):
        c = mix(wool, sky, step(0.1, -0.8, n.y) * 0.8)
        c = mix(c, face, step(0.5, 0.4, p.y))
        return mix(c, face, step(0.62, 0.67, p.z))

    def horns(bm):
        for s in SIDES:
            pts = [(s * (0.07 + 0.035 * i ** 0.9), 1.05 + 0.13 * math.cos(i * 0.62 - 0.6), 0.55 - 0.13 * math.sin(i * 0.62 - 0.2)) for i in range(9)]
            tube(bm, pts, [0.042 - 0.0042 * i for i in range(9)], 8, sub=3)
    animal('cloudram', build, paint, [(eyes(0.066, 1.0, 0.69, 0.014), DARK), (horns, 0xe8b84a)], joints(front, back, (0.86, 0.34), (0.99, 0.56), (0.8, -0.5)), 0.019, 1900, 4)


def drifter():
    def build(bm):
        tube(bm, [(0, 0.95, -1.7), (0, 0.85, -1.2), (0, 0.72, -0.4), (0, 0.7, 0.4), (0, 0.76, 1.0), (0, 0.8, 1.3)], [0.07, 0.2, 0.52, 0.66, 0.52, 0.26], 18, 0.92)
    back, belly = rgb(0x5a78b0), rgb(0xf4e8dc)

    def paint(p, n):
        c = mix(back, belly, step(0.62, 0.46, p.y + noise.noise(p * 2) * 0.08))
        c = c * (1 - 0.22 * step(0.4, 0.6, (p.x * 14) % 1) * step(0.55, 0.42, p.y) * step(-0.2, 0.2, p.z))
        return mix(c, rgb(0xd0e4ff), step(0.24, 0.36, noise.noise(p * 5)) * step(0.3, 0.8, n.y) * 0.7)
    fin = fades(0x5a78b0, 0xd0e4ff, 0, 0.5, 1.2)
    animal('drifter', build, paint, [
        (eyes(0.45, 0.74, 0.92, 0.035), DARK),
        (wings([(0.5, 0.55, 0.62), (0.95, 0.5, 0.35), (1.3, 0.5, -0.05)], [(0.5, 0.55, 0.2), (0.9, 0.5, 0.02), (1.22, 0.5, -0.18)], 0.04), fin),
        (wings([(0.0, 0.95, -1.5), (0.35, 0.98, -1.75), (0.7, 1.04, -2.1)], [(0.0, 0.95, -1.8), (0.3, 0.98, -2.0), (0.64, 1.04, -2.2)], 0.035), fin),
        (upright([(0, 1.2, -0.3), (0, 1.42, -0.6)], [(0, 1.12, -0.75), (0, 1.38, -0.8)], 0.025), 0x5a78b0),
    ], swims('wave'), 0.045, 1300)


def gryphon():
    def build(bm):
        tube(bm, [(0, 0.86, -0.62), (0, 0.9, -0.35), (0, 0.88, 0.05), (0, 0.92, 0.42)], [0.14, 0.2, 0.2, 0.24], 16, 0.85)
        tube(bm, [(0, 0.95, 0.35), (0, 1.15, 0.62), (0, 1.3, 0.78)], [0.22, 0.17, 0.14], 14)
        ball(bm, (0, 1.36, 0.86), (0.125, 0.13, 0.15))
        for s in SIDES:
            tube(bm, [(s * 0.13, 0.82, 0.38), (s * 0.14, 0.56, 0.42), (s * 0.14, 0.32, 0.28)], [0.09, 0.055, 0.035], 9)
            tube(bm, [(s * 0.13, 0.82, -0.42), (s * 0.15, 0.55, -0.36), (s * 0.14, 0.36, -0.62), (s * 0.14, 0.24, -0.7)], [0.13, 0.085, 0.045, 0.04], 9)
            leaf(bm, (s * 0.07, 1.46, 0.82), (s * 0.12, 1.64, 0.7), 0.045, 0.014)
        tube(bm, [(0, 0.92, -0.7), (0, 0.84, -1.0), (0, 0.95, -1.3)], [0.045, 0.03, 0.025], 8)
        ball(bm, (0, 0.98, -1.38), (0.05, 0.06, 0.1))
    gold, white, dark = rgb(0xc08a3c), rgb(0xf6efe0), rgb(0x5a3a20)

    def paint(p, n):
        c = mix(gold, white, step(0.42, 0.62, p.z + noise.noise(p * 9) * 0.1) * step(0.8, 0.95, p.y))
        c = mix(c, dark, step(-1.28, -1.32, p.z))
        return mix(c, rgb(0xe0b040), step(0.5, 0.42, p.y) * step(0, 0.1, p.z))

    def bill(bm):
        tube(bm, [(0, 1.37, 0.97), (0, 1.35, 1.09), (0, 1.27, 1.13)], [0.06, 0.042, 0.006], 9, sub=3)

    def claws(bm):
        for s in SIDES:
            for i in (-1, 0, 1):
                tube(bm, [(s * 0.14 + i * 0.03, 0.31, 0.28), (s * 0.14 + i * 0.045, 0.25, 0.36)], [0.016, 0.004], 5, sub=1)
    animal('gryphon', build, paint, [
        (eyes(0.1, 1.41, 0.92, 0.02), 0xffb020), (bill, 0xe0a030), (claws, 0x2a2018),
        (wings([(0.14, 1.03, 0.42), (0.7, 1.05, 0.62), (1.35, 1.05, 0.42), (1.95, 1.05, 0.02)], [(0.14, 1.03, -0.1), (0.65, 1.05, -0.25), (1.25, 1.05, -0.3), (1.85, 1.05, -0.34)], 0.045), feathers(0xc08a3c, 0xf6efe0, 1.95)),
    ], flaps(0.16, 1.03), 0.022, 2100)


# ----------------------------------------------------------------- under the ground
def glowmoth():
    def build(bm):
        tube(bm, [(0, 0.12, -0.2), (0, 0.12, -0.08), (0, 0.125, 0.04), (0, 0.13, 0.12)], [0.02, 0.045, 0.05, 0.035], 10)
        ball(bm, (0, 0.135, 0.15), 0.036, sub=2)
    fur, glow = rgb(0x8a7aa8), rgb(0x9affd0)

    def wing(p):
        r = math.hypot(abs(p.x) - 0.22, p.z - 0.02)
        return mix(mix(rgb(0x5a4a88), glow, step(0.07, 0.045, r)), glow, step(0.32, 0.4, abs(p.x)))

    def feelers(bm):
        for s in SIDES:
            tube(bm, [(s * 0.015, 0.155, 0.17), (s * 0.05, 0.2, 0.24), (s * 0.09, 0.2, 0.28)], [0.006, 0.006, 0.003], 5)
    animal('glowmoth', build, lambda p, n: mix(fur, glow, step(-0.12, -0.18, p.z)), [
        (eyes(0.025, 0.14, 0.17, 0.012), DARK), (feelers, 0xc8b8e8),
        (wings([(0.03, 0.14, 0.09), (0.2, 0.14, 0.19), (0.42, 0.14, 0.12)], [(0.03, 0.14, -0.05), (0.2, 0.14, -0.1), (0.36, 0.14, -0.04)], 0.007), wing),
        (wings([(0.03, 0.135, -0.03), (0.16, 0.13, -0.06), (0.27, 0.13, -0.14)], [(0.03, 0.135, -0.12), (0.12, 0.13, -0.2), (0.22, 0.13, -0.22)], 0.006), wing),
    ], flaps(0.035, 0.138), 0.0075, 500, 3)


def stoneback():
    front = [(0.62, 0.42), (0.42, 0.4), (0.2, 0.42), (0.06, 0.42), (0.03, 0.48)]
    back = [(0.62, -0.46), (0.42, -0.4), (0.2, -0.46), (0.06, -0.44), (0.03, -0.38)]

    def build(bm):
        ball(bm, (0, 0.82, -0.02), (0.52, 0.44, 0.78))
        ball(bm, (0, 0.6, 0), (0.42, 0.24, 0.7))
        tube(bm, [(0, 0.66, 0.6), (0, 0.64, 0.86), (0, 0.58, 1.08)], [0.2, 0.17, 0.12], 12)
        for s in SIDES:
            leaf(bm, (s * 0.12, 0.76, 0.84), (s * 0.27, 0.84, 0.76), 0.06, 0.02)
        legs(bm, front, back, 0.27, 0.27, [0.15, 0.12, 0.1, 0.1, 0.11], [0.16, 0.13, 0.1, 0.1, 0.11], 1)
        tube(bm, [(0, 0.6, -0.7), (0, 0.45, -1.0), (0, 0.4, -1.25)], [0.13, 0.08, 0.02], 10)
    rock, moss, skin = rgb(0x6a6672), rgb(0x4ab89a), rgb(0xa88c84)

    def paint(p, n):
        on = step(0.6, 0.68, p.y) * step(0.76, 0.68, p.z)
        seam = step(0.1, 0.03, abs((p.z * 4 + 0.5) % 1 - 0.5))
        c = mix(rock, rock * 0.35, seam)
        c = mix(c, moss, step(0.0, 0.3, noise.noise(p * 5)) * step(0.4, 0.9, n.y))
        return mix(skin, c, on)

    def spikes(bm):
        for i in range(7):
            for s in (-0.55, 0, 0.55):
                z = -0.55 + i * 0.18
                r = math.sqrt(max(0.05, 1 - (z / 0.8) ** 2))
                x, y = math.sin(s) * 0.5 * r, 0.82 + math.cos(s) * 0.42 * r
                tube(bm, [(x, y - 0.04, z), (x * 1.18, y + 0.13 * r, z - 0.05)], [0.05, 0.006], 5, sub=1)
    animal('stoneback', build, paint, [(eyes(0.135, 0.71, 0.96, 0.02), 0xc8fff0), (spikes, 0x7affd8)], joints(front, back, (0.68, 0.58), (0.65, 0.84), (0.62, -0.7)), 0.033, 2000)


def digger():
    front = [(0.36, 0.26), (0.24, 0.26), (0.1, 0.3), (0.04, 0.32), (0.02, 0.38)]
    back = [(0.36, -0.3), (0.24, -0.24), (0.12, -0.32), (0.04, -0.3), (0.02, -0.25)]

    def build(bm):
        tube(bm, [(0, 0.38, -0.48), (0, 0.42, -0.25), (0, 0.42, 0.1), (0, 0.4, 0.38)], [0.12, 0.23, 0.26, 0.18], 16, 0.95)
        tube(bm, [(0, 0.38, 0.36), (0, 0.34, 0.58), (0, 0.3, 0.74)], [0.17, 0.1, 0.05], 12)
        legs(bm, front, back, 0.2, 0.17, [0.1, 0.085, 0.075, 0.07, 0.07], [0.1, 0.07, 0.05, 0.045, 0.05])
        tube(bm, [(0, 0.38, -0.5), (0, 0.36, -0.68)], [0.04, 0.02], 8)
    fur, pale = rgb(0x4a3a4e), rgb(0xe8a0a0)

    def star(bm):
        for i in range(12):
            a = math.tau * i / 12
            tube(bm, [(math.cos(a) * 0.02, 0.29 + math.sin(a) * 0.02, 0.77), (math.cos(a) * 0.095, 0.29 + math.sin(a) * 0.095, 0.82)], [0.014, 0.008], 5, sub=1)

    def claws(bm):
        for s in SIDES:
            for i in range(4):
                x = s * 0.2 + (i - 1.5) * 0.045
                tube(bm, [(x, 0.05, 0.36), (x + s * 0.02, 0.01, 0.52)], [0.018, 0.004], 5, sub=1)
    animal('digger', build, lambda p, n: mix(fur, pale, max(step(0.64, 0.72, p.z), step(0.1, 0.04, p.y))), [(star, 0xff9aa8), (claws, 0xe8dcc8), (eyes(0.07, 0.405, 0.56, 0.012), DARK)], joints(front, back, (0.42, 0.34), (0.37, 0.54), (0.4, -0.5)), 0.018, 1300)


def bat():
    def build(bm):
        tube(bm, [(0, 0.16, -0.18), (0, 0.17, -0.04), (0, 0.18, 0.12)], [0.04, 0.08, 0.075], 12)
        ball(bm, (0, 0.21, 0.2), 0.07)
        ball(bm, (0, 0.195, 0.265), 0.032, sub=2)
        for s in SIDES:
            leaf(bm, (s * 0.035, 0.24, 0.2), (s * 0.085, 0.38, 0.17), 0.045, 0.024)
    fur, skin = rgb(0x5a3a3a), rgb(0x8a4a58)
    skinny = lambda p: mix(skin, rgb(0x3a2030), step(0.35, 0.1, (abs(p.x) * 5.2) % 1) * 0.8)
    animal('bat', build, lambda p, n: mix(fur, rgb(0xb08a70), step(0, -0.6, n.y)), [
        (eyes(0.036, 0.23, 0.255, 0.011), 0xffd060),
        (wings([(0.05, 0.2, 0.12), (0.26, 0.2, 0.26), (0.5, 0.2, 0.18), (0.72, 0.2, -0.08)], [(0.05, 0.2, -0.16), (0.24, 0.2, -0.1), (0.46, 0.2, -0.2), (0.7, 0.2, -0.14)], 0.01), skinny),
    ], flaps(0.06, 0.2), 0.0115, 700, 4)


def stalker():
    front = [(0.4, 0.5), (0.36, 0.5), (0.16, 0.54), (0.05, 0.52), (0.02, 0.6)]
    back = [(0.4, -0.42), (0.34, -0.36), (0.18, -0.48), (0.05, -0.44), (0.02, -0.36)]

    def build(bm):
        tube(bm, [(0, 0.4, -0.55), (0, 0.42, -0.2), (0, 0.42, 0.25), (0, 0.44, 0.6)], [0.13, 0.2, 0.2, 0.14], 14, 1.15)
        tube(bm, [(0, 0.45, 0.55), (0, 0.5, 0.82), (0, 0.5, 1.05), (0, 0.46, 1.3)], [0.13, 0.12, 0.13, 0.06], 12, 1.2)
        tube(bm, [(0, 0.4, -0.5), (0, 0.32, -1.0), (0, 0.26, -1.5), (0, 0.28, -1.95)], [0.13, 0.09, 0.05, 0.012], 10)
        legs(bm, front, back, 0.24, 0.24, [0.075, 0.06, 0.042, 0.038, 0.045], [0.09, 0.07, 0.045, 0.04, 0.045])
    skin, belly, band = rgb(0x8ea0b8), rgb(0xe0d8e0), rgb(0x2a3a60)

    def paint(p, n):
        c = mix(skin, band, step(0.3, 0.1, abs((p.z * 3 + noise.noise(p * 3) * 0.4) % 1 - 0.5)) * step(-0.1, 0.5, n.y) * 0.85)
        return mix(c, belly, step(-0.2, -0.7, n.y))

    def crest(bm):
        for i in range(13):
            z = 0.75 - i * 0.16
            y = 0.6 - max(0, i - 6) * 0.035
            tube(bm, [(0, y - 0.05, z), (0, y + 0.1 - i * 0.004, z - 0.06)], [0.026, 0.004], 5, sub=1)
    animal('stalker', build, paint, [(eyes(0.13, 0.56, 1.08, 0.022), 0xffe070), (crest, 0x6af0ff)], joints(front, back, (0.44, 0.56), (0.5, 0.82), (0.4, -0.52)), 0.021, 1800)


def wyrm():
    def build(bm):
        tube(bm, [(0, 0.62, 2.5), (0, 0.6, 2.1), (0, 0.46, 1.5), (0, 0.42, 0.6), (0, 0.42, -0.6), (0, 0.36, -1.8), (0, 0.2, -3.0)], [0.2, 0.36, 0.34, 0.42, 0.42, 0.3, 0.04], 16, 1.0, 5)
        tube(bm, [(0, 0.6, 2.4), (0, 0.55, 2.85)], [0.24, 0.13], 12, 1.15)
    plate, belly, glow = rgb(0x5a3f5e), rgb(0xd8b8a0), rgb(0xff9a5a)

    def paint(p, n):
        seg = abs((p.z * 3.2) % 1 - 0.5)
        c = mix(plate, plate * 0.4, step(0.36, 0.46, seg))
        c = mix(c, belly, step(-0.1, -0.6, n.y))
        return mix(c, glow, step(0.1, 0.05, abs(p.y - 0.42)) * step(0.2, 0.08, seg) * step(2.0, 1.8, p.z))

    def horns(bm):
        for s in SIDES:
            tube(bm, [(s * 0.2, 0.85, 2.2), (s * 0.4, 1.08, 1.95), (s * 0.42, 1.22, 1.6)], [0.07, 0.05, 0.008], 7)
            for i in range(3):
                tube(bm, [(s * (0.05 + i * 0.05), 0.5, 2.92 - i * 0.07), (s * (0.05 + i * 0.05), 0.36, 2.94 - i * 0.07)], [0.022, 0.003], 5, sub=1)
    animal('wyrm', build, paint, [(eyes(0.2, 0.74, 2.5, 0.036), 0xffe080), (horns, 0xe8dcc0)], swims(), 0.038, 2100)


silverfin(), manta(), turtle(), eel(), shark(), longneck()
bird('puffling', 0.75, 0xf2c6d8, 0xfff6ee, 0xe8a0c0, 0xfff0d0, 0xffa030, 1.35, 0.42)
bird('falcon', 1.35, 0x4a5a86, 0xf0ead8, 0x4a5a86, 0xffd070, 0xe8b030, 0.85, 0.72)
bird('roc', 4.6, 0x7a4a2c, 0xe8c890, 0x8a5430, 0xffe0a0, 0xd89828, 0.95, 0.85)
cloudram(), drifter(), gryphon(), glowmoth(), stoneback(), digger(), bat(), stalker(), wyrm()

if 'out' in opt:
    os.makedirs(os.path.dirname(opt['out']), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=opt['out'], export_format='GLB', export_materials='NONE', export_texcoords=False, export_animations=False, export_yup=True, export_extras=True, export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True)

if 'preview' in opt:
    scn = bpy.context.scene
    scn.render.engine = 'BLENDER_WORKBENCH'
    scn.display.shading.light = 'STUDIO'
    scn.display.shading.color_type = 'VERTEX'
    scn.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    cam.data.type = 'ORTHO'
    for i, o in enumerate(made):
        pts = [V(c) for c in o.bound_box]
        lo = V([min(p[k] for p in pts) for k in range(3)])
        hi = V([max(p[k] for p in pts) for k in range(3)])
        s = 1.25 / (hi - lo).length
        o.matrix_world = Matrix.Translation((i % 3 * 1.15, 0, -(i // 3) * 0.95)) @ Euler((math.radians(10), 0, 0)).to_matrix().to_4x4() @ Euler((0, 0, math.radians(58))).to_matrix().to_4x4() @ Matrix.Scale(s, 4) @ Matrix.Translation(-(lo + hi) / 2)
    cam.location = (1.15, -40, -0.95)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    rows = (len(made) + 2) // 3
    cam.location.z = -(rows - 1) * 0.475
    cam.data.ortho_scale = max(3.5, rows * 0.97)
    scn.render.resolution_x, scn.render.resolution_y = 1500, int(1500 * max(1, rows * 0.97 / 3.5)) if rows > 3 else 1250
    scn.render.filepath = opt['preview']
    bpy.ops.render.render(write_still=True)
