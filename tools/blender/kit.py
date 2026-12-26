"""
Models Aetherfall's part library: weapons, Hollow, spirit beasts, fighters, buildings and
landmarks. Everything here is original geometry made by this script (no source files needed).

Each part is one named mesh, WITHOUT a material, in exactly the frame the game attaches it in
(metres, y up, +z forward; "unit" building parts span 1 x 1 x 1 with their base at y = 0 and are
stretched by the game). The game supplies materials, glow and motion: see engine/models.ts.

    blender -b -P tools/blender/kit.py -- --out public/models/kit [--only land] [--preview <folder>]

Then run `npm run models:pack`. Three files, because packing rounds positions to a grid the size
of the whole file: gear.glb (hand-sized things and bodies), places.glb (buildings,
landmarks) and land.glb (mounts, ships, trees and what stands along the roads and shores).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
opt = {argv[i][2:]: argv[i + 1] for i in range(0, len(argv) - 1, 2) if argv[i].startswith('--')}
OUT, PREVIEW = opt['out'], opt.get('preview')
PI, TAU = math.pi, math.pi * 2
V = Vector
# The game's axes (y up) to Blender's (z up); the exporter turns them back.
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
# Rotations taking a shape built along +y to another axis.
ALONG = {'y': Matrix.Identity(4), 'z': Matrix.Rotation(PI / 2, 4, 'X'), '-y': Matrix.Rotation(PI, 4, 'X'), 'x': Matrix.Rotation(-PI / 2, 4, 'Z')}

bpy.ops.wm.read_factory_settings(use_empty=True)
GROUPS = {'gear': [], 'places': [], 'land': []}
ONLY = opt.get('only')
group = 'gear'


def place(at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return Matrix.LocRotScale(V(at), Euler(rot), V(scale))


class Part:
    """Collects shapes, then finish() turns them into one named object."""

    def __init__(self):
        self.bm = bmesh.new()

    def merge(self, bm, xf=None):
        if xf is not None:
            bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        bm.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        return self

    def raw(self, verts, faces, bevel=0.0, xf=None, seg=1):
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in verts]
        for f in faces:
            bm.faces.new([vs[i] for i in f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel > 0:
            es = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.5]
            bmesh.ops.bevel(bm, geom=es, offset=bevel, offset_type='OFFSET', segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        return self.merge(bm, xf)

    def box(self, at, size, bevel=0.0, rot=(0, 0, 0), taper=(1, 1)):
        """A box centred on `at`; `taper` narrows its top in x and z."""
        x, y, z = (s / 2 for s in size)
        tx, tz = taper
        vs = [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z), (-x * tx, y, -z * tz), (x * tx, y, -z * tz), (x * tx, y, z * tz), (-x * tx, y, z * tz)]
        fs = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        return self.raw(vs, fs, bevel, place(at, rot))

    def loft(self, rings, xf=None, bevel=0.0):
        """Skin a list of rings (equal point counts), closed at both ends."""
        n = len(rings[0])
        vs = [p for r in rings for p in r]
        fs = [tuple(range(n)), tuple(range(len(vs) - n, len(vs)))]
        for k in range(len(rings) - 1):
            a, b = k * n, (k + 1) * n
            fs += [(a + i, a + (i + 1) % n, b + (i + 1) % n, b + i) for i in range(n)]
        return self.raw(vs, fs, bevel, xf)

    def lathe(self, profile, n=12, at=(0, 0, 0), axis='y', phase=0.0, squash=(1, 1), rot=(0, 0, 0)):
        """Spin (radius, height) pairs around an axis."""
        rings = []
        for r, y in profile:
            r = max(r, 1e-4)
            rings.append([(math.sin(phase + i / n * TAU) * r * squash[0], y, math.cos(phase + i / n * TAU) * r * squash[1]) for i in range(n)])
        return self.loft(rings, place(at, rot) @ ALONG[axis])

    def shell(self, rings, n=12, xf=None):
        """Elliptical rings up a body: (y, rx, rz, cx, cz)."""
        out = []
        for r in rings:
            y, rx, rz, cx, cz = (*r, 0, 0)[:5]
            out.append([(cx + math.sin(i / n * TAU) * rx, y, cz + math.cos(i / n * TAU) * rz) for i in range(n)])
        return self.loft(out, xf)

    def tube(self, pts, radii, n=8, flat=1.0):
        """A tapering tube through points; `flat` < 1 squeezes it across."""
        pts = [V(p) for p in pts]
        if not hasattr(radii, '__len__'):
            radii = [radii] * len(pts)
        side = None
        rings = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if side is None:
                side = d.cross(V((0, 0, 1)) if abs(d.z) < 0.9 else V((1, 0, 0))).normalized()
            side = (side - d * side.dot(d)).normalized()
            up = d.cross(side)
            r = max(radii[i], 1e-4)
            rings.append([p + side * math.cos(k / n * TAU) * r * flat + up * math.sin(k / n * TAU) * r for k in range(n)])
        return self.loft(rings)

    def torus(self, R, r, at=(0, 0, 0), rot=(0, 0, 0), nu=24, nv=6, arc=TAU, squash=(1, 1)):
        """A ring in the xy plane (like three.js); an arc shorter than a turn gets end caps."""
        full = arc >= TAU - 1e-6
        rings = []
        for i in range(nu if full else nu + 1):
            a = i / nu * arc
            rings.append([((R + r * math.cos(k / nv * TAU)) * math.cos(a) * squash[0], (R + r * math.cos(k / nv * TAU)) * math.sin(a) * squash[1], r * math.sin(k / nv * TAU)) for k in range(nv)])
        if not full:
            return self.loft(rings, place(at, rot))
        vs = [p for q in rings for p in q]
        fs = [(i * nv + k, i * nv + (k + 1) % nv, ((i + 1) % nu) * nv + (k + 1) % nv, ((i + 1) % nu) * nv + k) for i in range(nu) for k in range(nv)]
        return self.raw(vs, fs, 0, place(at, rot))

    def ball(self, at, r, sub=1, rot=(0, 0, 0), rough=0.0, seed=0.0):
        """An icosphere, stretched by a 3-vector radius, optionally lumpy."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
        if rough:
            for v in bm.verts:
                v.co *= 1 + noise.noise(v.co * 1.7 + V((seed * 7.3, seed * 3.1, seed))) * rough
        r = r if hasattr(r, '__len__') else (r, r, r)
        return self.merge(bm, place(at, rot, r))

    def octa(self, at, r, rot=(0, 0, 0)):
        r = r if hasattr(r, '__len__') else (r, r, r)
        vs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
        fs = [(x, y, z) for x in (0, 1) for y in (2, 3) for z in (4, 5)]
        return self.raw(vs, fs, 0, place(at, rot, r))

    def extrude(self, outline, depth, xf=None, bevel=0.0):
        """A flat outline in xy, given thickness along z (centred)."""
        a = [(x, y, -depth / 2) for x, y in outline]
        b = [(x, y, depth / 2) for x, y in outline]
        return self.loft([a, b], xf, bevel)

    def blade(self, stations, at=(0, 0, 0)):
        """A bevelled blade along +z: (z, left edge x, right edge x, half thickness)."""
        rings = []
        for z, l, r, t in stations:
            m, h = (l + r) / 2, (r - l) / 2
            rings.append([(l, 0, z), (m - h * 0.45, t, z), (m + h * 0.45, t, z), (r, 0, z), (m + h * 0.45, -t, z), (m - h * 0.45, -t, z)])
        return self.loft(rings, place(at))

    def organic(self, build, voxel, tris):
        """Fuse overlapping shapes into one skin, then thin it to about `tris` triangles."""
        tmp = Part()
        build(tmp)
        me = bpy.data.meshes.new('organic')
        tmp.bm.to_mesh(me)
        tmp.bm.free()
        ob = bpy.data.objects.new('organic', me)
        bpy.context.scene.collection.objects.link(ob)
        m = ob.modifiers.new('fuse', 'REMESH')
        m.mode, m.voxel_size = 'VOXEL', voxel
        s = ob.modifiers.new('soften', 'SMOOTH')
        s.factor, s.iterations = 0.5, 3
        t = ob.modifiers.new('tri', 'TRIANGULATE')
        dg = bpy.context.evaluated_depsgraph_get()
        count = len(ob.evaluated_get(dg).data.polygons)
        d = ob.modifiers.new('thin', 'DECIMATE')
        d.ratio = min(1.0, tris / max(1, count))
        dg = bpy.context.evaluated_depsgraph_get()
        out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        self.bm.from_mesh(out)
        bpy.data.objects.remove(ob, do_unlink=True)
        return self

    def unit(self, sx, sy, sz):
        """Squeeze a part modelled at a typical real size into the unit frame."""
        bmesh.ops.transform(self.bm, matrix=Matrix.Diagonal((1 / sx, 1 / sy, 1 / sz, 1)), verts=self.bm.verts)
        return self

    def finish(self, name, angle=35):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=2e-4 if group == 'gear' else 5e-4)
        bmesh.ops.dissolve_degenerate(self.bm, edges=self.bm.edges, dist=1e-5)
        bmesh.ops.transform(self.bm, matrix=TO_BLENDER, verts=self.bm.verts)
        bmesh.ops.triangulate(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(angle))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        GROUPS[group].append(ob)


SIDES = (-1, 1)


def spin(n, off=0.0):
    return [(i, (i + off) / n * TAU) for i in range(n)]


# ================================================================== weapons
# Swords, staffs and hammers point along +z from the hand; guns and gauntlets along -y.

p = Part()
p.lathe([(0.012, -0.52), (0.03, -0.49), (0.026, -0.4), (0.03, -0.1), (0.027, 0.3), (0.024, 0.75), (0.03, 1.0), (0.034, 1.08)], 8, axis='z')
for s in (0, 1, 2):  # vines twisting up the shaft
    p.tube([(math.cos(s * TAU / 3 + t * 0.55) * 0.03, math.sin(s * TAU / 3 + t * 0.55) * 0.03, 0.2 + t * 0.07) for t in range(13)], [0.006 + 0.005 * math.sin(t / 12 * PI) for t in range(13)], 5)
p.finish('tempest_shaft')
p = Part()
for z, r in ((-0.44, 0.034), (-0.12, 0.036), (0.14, 0.036), (1.05, 0.042)):
    p.lathe([(r * 0.8, -0.022), (r, -0.014), (r, 0.014), (r * 0.8, 0.022)], 10, (0, 0, z), 'z')
for i, a in spin(4):  # claws holding the orb
    c, s = math.cos(a), math.sin(a)
    p.tube([(c * r, s * r, z) for r, z in ((0.03, 1.05), (0.085, 1.09), (0.125, 1.17), (0.128, 1.26), (0.095, 1.35), (0.05, 1.4))], [0.016, 0.018, 0.016, 0.013, 0.009, 0.001], 6, 0.6)
    p.octa((c * 0.13, s * 0.13, 1.2), (0.018, 0.018, 0.035))
p.finish('tempest_gold')

p = Part()
p.lathe([(0.05, -0.02), (0.062, -0.01), (0.06, 0.05), (0.066, 0.06), (0.064, 0.12), (0.074, 0.14), (0.082, 0.21), (0.07, 0.215)], 12)
for i in range(4):  # knuckle plates
    p.box(((i - 1.5) * 0.026, -0.04, 0.045), (0.022, 0.055, 0.03), 0.005, (0.35, 0, 0))
for y in (0.02, 0.085, 0.15):
    p.box((0, y, 0.066), (0.075, 0.05, 0.018), 0.006, (0.15, 0, 0))
p.finish('mind_gauntlet')
p = Part()
p.octa((0, 0.03, 0.082), (0.02, 0.03, 0.014))
for s in SIDES:
    p.octa((s * 0.03, 0.1, 0.08), (0.008, 0.022, 0.008))
p.finish('mind_gem')

p = Part()
p.blade([(0.1, -0.034, 0.034, 0.011), (0.16, -0.05, 0.05, 0.012), (0.3, -0.043, 0.043, 0.012), (0.62, -0.047, 0.047, 0.011), (0.95, -0.05, 0.05, 0.01), (1.06, -0.036, 0.036, 0.008), (1.23, -0.001, 0.001, 0.001)])
for s in SIDES:  # parrying hooks near the guard
    p.blade([(0.17, min(0, s * 0.075), max(0, s * 0.075), 0.007), (0.2, min(0, s * 0.082), max(0, s * 0.082), 0.007), (0.27, min(0, s * 0.04), max(0, s * 0.04), 0.005)])
p.finish('runeblade_blade', 20)
p = Part()
p.box((0, 0, 0.1), (0.1, 0.05, 0.055), 0.012)
for s in SIDES:
    p.tube([(s * 0.03, 0, 0.1), (s * 0.1, 0, 0.1), (s * 0.15, 0, 0.12), (s * 0.18, 0, 0.165)], [0.024, 0.02, 0.016, 0.001], 6, 0.8)
p.lathe([(0.014, -0.17), (0.03, -0.155), (0.036, -0.14), (0.028, -0.12), (0.018, -0.11)], 8, axis='z')
p.finish('runeblade_guard')
p = Part()
p.lathe([(0.02, -0.12)] + [(0.018 + (0.006 if i % 2 else 0.0), -0.11 + i * 0.0145) for i in range(13)] + [(0.02, 0.085)], 8, axis='z')
p.finish('runeblade_grip')
p = Part()
p.box((0, 0, 0.62), (0.013, 0.027, 0.78), 0.004)
for i in range(6):  # runes cut across the fuller
    z = 0.32 + i * 0.12
    p.box((0, 0, z), (0.034, 0.0255, 0.007), 0, (0, 0.7 if i % 2 else -0.7, 0))
for s in SIDES:
    p.octa((0, s * 0.028, 0.1), (0.022, 0.012, 0.022))
p.finish('runeblade_glow')

p = Part()
p.box((0, 0.02, 0), (0.15, 0.3, 0.15), 0.022)
p.box((0, 0.03, 0.082), (0.09, 0.2, 0.03), 0.01)
p.lathe([(0.066, -0.13), (0.066, -0.16), (0.05, -0.17), (0.046, -0.47), (0.056, -0.48)], 12)
for i in range(4):  # rails along the barrel
    a = i / 4 * TAU + PI / 4
    p.box((math.sin(a) * 0.062, -0.31, math.cos(a) * 0.062), (0.018, 0.32, 0.018), 0.004, (0, a, 0))
p.finish('forge_steel')
p = Part()
p.lathe([(0.05, -0.46), (0.07, -0.47), (0.082, -0.53), (0.075, -0.545), (0.05, -0.53)], 12)
for y in (0.15, 0.175, 0.2):
    p.box((0, y, 0), (0.168, 0.012, 0.13), 0.004)
for y in (-0.06, 0.1):  # clamps holding the tank
    p.box((0.1, y, 0), (0.085, 0.022, 0.085), 0.006)
p.tube([(0.1, -0.09, 0), (0.1, -0.15, 0.01), (0.07, -0.19, 0.02), (0.045, -0.2, 0.02)], 0.012, 6)
for x in SIDES:
    for y in (-0.09, 0.12):
        p.lathe([(0.012, 0), (0.012, 0.008), (0.006, 0.012)], 6, (x * 0.055, y, 0.074), 'z')
p.finish('forge_brass')

p = Part()
p.blade([(0.18, -0.075, 0.075, 0.016), (0.26, -0.1, 0.1, 0.018), (0.45, -0.085, 0.085, 0.018), (1.0, -0.088, 0.088, 0.016), (1.4, -0.1, 0.1, 0.014), (1.54, -0.07, 0.07, 0.01), (1.73, -0.001, 0.001, 0.001)])
p.finish('aegis_blade', 20)
p = Part()
p.box((0, 0, 0.18), (0.2, 0.09, 0.1), 0.02)
for s in SIDES:  # winged guard
    for k, (reach, lift, w) in enumerate(((0.36, 0.13, 0.034), (0.29, 0.16, 0.026), (0.21, 0.18, 0.02))):
        p.tube([(s * 0.06, 0, 0.17), (s * reach * 0.6, 0, 0.17 + lift * 0.15), (s * reach, 0, 0.17 + lift)], [w, w * 0.9, 0.001], 6, 0.6)
p.lathe([(0.02, -0.29), (0.03, -0.27), (0.03, -0.25)], 8, axis='z')
for i, a in spin(4):  # pommel cage
    p.tube([(math.cos(a) * r, math.sin(a) * r, z) for r, z in ((0.018, -0.26), (0.05, -0.225), (0.05, -0.185), (0.024, -0.15))], 0.009, 5)
p.finish('aegis_gold')
p = Part()
p.box((0, 0, 0.86), (0.026, 0.039, 1.12), 0.006)
for z in (0.42, 0.7, 0.98, 1.26):
    p.octa((0, 0, z), (0.036, 0.0205, 0.05))
p.ball((0, 0, -0.205), 0.036, 1)
for s in SIDES:
    p.octa((0, s * 0.046, 0.18), (0.03, 0.012, 0.03))
p.finish('aegis_glow')
p = Part()
p.lathe([(0.026, -0.17)] + [(0.024 + (0.006 if i % 2 else 0.0), -0.16 + i * 0.018) for i in range(17)] + [(0.026, 0.14)], 8, axis='z')
p.finish('aegis_grip')

FANG = [(0.06, -0.034, 0.012, 0.006), (0.16, -0.022, 0.034, 0.007), (0.28, -0.006, 0.044, 0.006), (0.4, 0.002, 0.036, 0.005), (0.48, -0.002, 0.018, 0.003), (0.56, -0.018, -0.017, 0.001)]
p = Part()
p.blade(FANG)
p.blade([(0.1, -0.05, 0.0, 0.004), (0.12, -0.056, 0.0, 0.004), (0.17, -0.02, 0.0, 0.003)])
p.finish('fang_blade', 20)
p = Part()
p.blade([(z, r - 0.004, r + 0.008, 0.0045) for z, l, r, t in FANG[:-1]] + [(0.565, -0.018, -0.016, 0.001)])
p.finish('fang_edge')
p = Part()
p.box((0, 0, 0.055), (0.085, 0.036, 0.022), 0.008)
for s in SIDES:
    p.tube([(s * 0.03, 0, 0.055), (s * 0.06, 0, 0.065), (s * 0.075, 0, 0.1)], [0.012, 0.01, 0.001], 5)
p.torus(0.022, 0.007, (0, 0, -0.1), (0, 0, 0), 12, 5)
p.finish('fang_guard')
p = Part()
p.lathe([(0.016, -0.085)] + [(0.015 + (0.004 if i % 2 else 0.0), -0.075 + i * 0.012) for i in range(10)] + [(0.017, 0.045)], 8, axis='z')
p.finish('fang_grip')

p = Part()
p.box((0, -0.13, 0.036), (0.05, 0.32, 0.06), 0.01, taper=(0.9, 1))
p.box((0, -0.11, 0.0), (0.04, 0.2, 0.03), 0.006)
for i in range(4):  # slide serrations
    p.box((0, -0.005 - i * 0.014, 0.036), (0.056, 0.006, 0.05), 0)
p.torus(0.026, 0.005, (0, -0.055, -0.03), (0, PI / 2, 0), 12, 5)
p.box((0, 0.028, 0.055), (0.018, 0.022, 0.03), 0.004, (0.5, 0, 0))
p.finish('pistol_body')
p = Part()
p.lathe([(0.018, 0.3), (0.018, 0.35), (0.026, 0.355), (0.026, 0.385), (0.014, 0.385)], 10, (0, 0, 0.04), '-y')
p.box((0, -0.26, 0.012), (0.02, 0.12, 0.012), 0.003)
p.finish('pistol_barrel')
p = Part()
p.box((0, 0.012, -0.055), (0.042, 0.056, 0.12), 0.012, (-0.25, 0, 0))
p.box((0, 0.026, -0.118), (0.05, 0.066, 0.016), 0.005, (-0.25, 0, 0))
p.finish('pistol_grip')
p = Part()
p.box((0, -0.13, 0.068), (0.014, 0.2, 0.01), 0.002)
for s in SIDES:
    for i in range(3):
        p.box((s * 0.0255, -0.1 - i * 0.045, 0.036), (0.004, 0.028, 0.03), 0, (0.35, 0, 0))
p.finish('pistol_coil')

p = Part()
p.lathe([(0.02, -0.34), (0.045, -0.32), (0.045, -0.28), (0.03, -0.26), (0.032, 0.95), (0.05, 0.98), (0.055, 1.05)], 8, axis='z')
for z in (0.3, 0.62):
    p.lathe([(0.032, -0.02), (0.044, -0.012), (0.044, 0.012), (0.032, 0.02)], 8, (0, 0, z), 'z')
p.finish('quake_shaft')
p = Part()
for z in (-0.02, 0.12, 0.45):
    p.lathe([(0.034, -0.07)] + [(0.036 + (0.007 if i % 2 else 0.0), -0.06 + i * 0.015) for i in range(9)] + [(0.034, 0.07)], 8, (0, 0, z), 'z')
p.finish('quake_wrap')
p = Part()  # head: centred on its own pivot
p.box((0, 0, 0), (0.4, 0.27, 0.3), 0.035)
for s in SIDES:
    p.box((s * 0.24, 0, 0), (0.14, 0.32, 0.36), 0.04)
    p.box((0, 0, s * 0.155), (0.16, 0.18, 0.05), 0.015)
p.tube([(0, 0, 0.16), (0, 0, 0.24), (0, 0, 0.34)], [0.06, 0.035, 0.001], 6)
p.finish('quake_block')
p = Part()
for s in SIDES:
    p.lathe([(0.15, 0.3), (0.19, 0.315), (0.19, 0.35), (0.16, 0.37), (0.12, 0.375)], 8, axis='x', rot=(0, 0, 0 if s > 0 else PI), phase=PI / 8)
    for y in SIDES:
        for z in SIDES:
            p.ball((s * 0.24, y * 0.155, z * 0.13), 0.02, 1)
p.finish('quake_faces')

p = Part()
p.extrude([(-0.05, 0.03), (0.02, 0.02), (0.045, 0.1), (0.05, 0.36), (-0.09, 0.39), (-0.1, 0.33), (-0.03, 0.14)], 0.055, Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1))), 0.012)
p.box((0, 0.0, -0.06), (0.042, 0.055, 0.12), 0.012, (-0.3, 0, 0))
p.box((0, -0.49, 0.018), (0.058, 0.32, 0.055), 0.014, taper=(1, 1))
p.finish('rifle_wood')
p = Part()
p.box((0, -0.15, 0.03), (0.06, 0.42, 0.085), 0.012)
p.lathe([(0.026, 0.34), (0.022, 0.5), (0.019, 0.9), (0.03, 0.905), (0.032, 0.965), (0.016, 0.97)], 10, (0, 0, 0.05), '-y')
p.lathe([(0.032, 0.02), (0.032, 0.06), (0.022, 0.08), (0.022, 0.22), (0.03, 0.24), (0.03, 0.28)], 10, (0, 0, 0.115), '-y')
for y in (-0.1, -0.21):
    p.box((0, y, 0.085), (0.02, 0.025, 0.04), 0.004)
p.torus(0.03, 0.005, (0, -0.06, -0.035), (0, PI / 2, 0), 12, 5)
p.tube([(0.03, -0.1, 0.05), (0.06, -0.09, 0.05), (0.075, -0.08, 0.035)], [0.007, 0.007, 0.012], 6)
for y in (-0.62, -0.36):
    p.lathe([(0.03, -0.012), (0.036, -0.008), (0.036, 0.008), (0.03, 0.012)], 10, (0, y, 0.035))
p.finish('rifle_steel')

p = Part()
p.tube([(0, 0, -0.5), (0, 0.012, -0.2), (0, 0, 0.1), (0, -0.012, 0.45), (0, 0, 0.8), (0, 0.008, 1.1), (0, 0, 1.4)], [0.02, 0.026, 0.024, 0.024, 0.024, 0.026, 0.034], 8)
p.tube([(0, 0, -0.48), (0, 0, -0.55), (0, 0, -0.64)], [0.03, 0.024, 0.001], 6)
for z in (0.0, 0.5, 1.2):
    p.lathe([(0.026, -0.03), (0.036, -0.02), (0.03, 0), (0.036, 0.02), (0.026, 0.03)], 8, (0, 0, z), 'z')
p.tube([(0, 0, 1.36), (-0.07, 0, 1.42), (-0.13, 0, 1.4), (-0.17, 0, 1.33)], [0.03, 0.024, 0.016, 0.001], 6)
p.finish('scythe_shaft')


def sickle(inner, outer, thick):
    """A curved blade sweeping from the shaft (x = 0) out and back toward the hand."""
    rings = []
    for i in range(11):
        t = i / 10
        a = 0.15 + t * 1.35
        cx, cz = math.sin(a) * 0.62, 1.32 - 0.52 + math.cos(a) * 0.55
        n = V((math.sin(a), 0, math.cos(a)))
        w = (1 - t) ** 0.7 * 0.13 + 0.001
        lo, hi = V((cx, 0, cz)) - n * w * inner, V((cx, 0, cz)) + n * w * outer
        h = thick * (1 - t * 0.7)
        mid = lo.lerp(hi, 0.7)
        rings.append([lo, mid + V((0, h, 0)), hi, mid - V((0, h, 0))])
    return rings


p = Part()
p.loft(sickle(1.0, 0.55, 0.012))
p.finish('scythe_blade', 20)
p = Part()
p.loft(sickle(1.13, -0.93, 0.006))
p.finish('scythe_edge')

# ================================================================== Hollow
# Black glass: hard facets, so the glowing edge lines the game adds trace the silhouette.

p = Part()
for i, a in spin(4, 0.5):  # petals of a cracked shell around the core
    for up in SIDES:
        c, s = math.cos(a), math.sin(a)
        r, h = (0.52, 0.86) if up > 0 else (0.5, 1.02)
        p.raw([(c * 0.12, up * h, s * 0.12), (c * r - s * 0.3, up * 0.1, s * r + c * 0.3), (c * r + s * 0.3, up * 0.1, s * r - c * 0.3), (c * 0.7, up * 0.24, s * 0.7), (c * 0.3, up * 0.24, s * 0.3)],
              [(0, 1, 3), (0, 3, 2), (1, 2, 3), (0, 4, 1), (0, 2, 4), (1, 4, 2)])
p.finish('wisp_shell', 1)
p = Part()
p.raw([(0, 0.42, 0), (0.12, 0.05, 0.04), (-0.06, 0.02, 0.13), (-0.09, 0.06, -0.09), (0.03, -0.26, 0)], [(0, 1, 2), (0, 2, 3), (0, 3, 1), (4, 2, 1), (4, 3, 2), (4, 1, 3)])
p.finish('hollow_shard', 1)

p = Part()  # sentinel: a gaunt knight; the core sits in its open chest at (0, .15, .32)
p.shell([(-0.5, 0.13, 0.1), (-0.3, 0.17, 0.13), (0.0, 0.24, 0.16, 0, -0.04), (0.35, 0.42, 0.24, 0, -0.03), (0.6, 0.46, 0.25), (0.72, 0.18, 0.16)], 7)
for s in SIDES:
    for k in range(3):  # ribs curling round the core
        y = 0.32 - k * 0.16
        p.tube([(s * 0.3, y + 0.04, 0.05), (s * 0.33, y, 0.24), (s * 0.2, y - 0.03, 0.42), (s * 0.08, y - 0.06, 0.46)], [0.05, 0.05, 0.04, 0.005], 4)
    p.tube([(s * 0.36, 0.58, 0), (s * 0.58, 0.72, -0.04), (s * 0.7, 1.0, -0.12)], [0.17, 0.12, 0.002], 5)
    p.tube([(s * 0.12, -0.42, 0.06), (s * 0.22, -0.62, 0.1), (s * 0.22, -0.8, 0.06)], [0.12, 0.09, 0.005], 4, 0.6)
p.finish('sentinel_body', 1)
p = Part()  # centred on the head
p.raw([(0, 0.34, -0.06), (0.21, 0.12, 0.02), (-0.21, 0.12, 0.02), (0, 0.12, 0.24), (0, -0.36, 0.2), (0.13, -0.08, 0.02), (-0.13, -0.08, 0.02), (0, 0.05, -0.24)],
      [(0, 3, 1), (0, 2, 3), (3, 4, 5, 1), (3, 2, 6, 4), (0, 1, 7), (0, 7, 2), (1, 5, 7), (2, 7, 6), (4, 6, 5), (5, 6, 7)])
for s in SIDES:
    p.tube([(s * 0.14, 0.16, 0), (s * 0.3, 0.32, -0.05), (s * 0.27, 0.62, -0.1)], [0.075, 0.055, 0.002], 4)
p.finish('sentinel_head', 1)
p = Part()
p.tube([(0, 0.05, 0), (0, -0.36, -0.03), (0, -0.45, 0)], [0.11, 0.075, 0.1], 5)
p.tube([(0, -0.42, 0), (0, -0.6, 0.03), (0, -0.78, 0.04)], [0.1, 0.12, 0.07], 5)
p.tube([(0, -0.7, 0.04), (0, -1.02, 0.1), (0, -1.4, 0.3)], [0.1, 0.075, 0.002], 4, 0.35)
p.finish('sentinel_arm', 1)
p = Part()
p.tube([(0, 0.02, 0), (0, -0.4, 0.12), (0, -0.62, -0.06), (0, -0.76, 0.0)], [0.13, 0.085, 0.055, 0.06], 5)
p.raw([(-0.09, -0.8, -0.1), (0.09, -0.8, -0.1), (0.12, -0.8, 0.12), (0, -0.8, 0.3), (-0.12, -0.8, 0.12), (0, -0.64, -0.03)], [(0, 1, 2, 3, 4), (0, 5, 1), (1, 5, 2), (2, 5, 3), (3, 5, 4), (4, 5, 0)])
p.finish('sentinel_leg', 1)
p = Part()
for s in SIDES:
    p.box((s * 0.08, 0, 0), (0.12, 0.035, 0.05), 0, (0, s * 0.4, s * 0.35))
p.finish('sentinel_eye')

p = Part()  # brute: hunched, core burning in the chest at (0, .2, .95)
p.shell([(-1.0, 0.62, 0.5), (-0.6, 0.95, 0.72), (0.0, 1.32, 0.88), (0.5, 1.6, 0.92, 0, -0.12), (0.92, 1.2, 0.8, 0, -0.25), (1.2, 0.5, 0.42, 0, -0.35)], 8)
p.shell([(0.45, 0.42, 0.36, 0, 0.72), (0.72, 0.46, 0.44, 0, 0.8), (1.0, 0.36, 0.36, 0, 0.62), (1.12, 0.12, 0.12, 0, 0.5)], 6)  # low-slung head
for s in SIDES:
    p.tube([(s * 0.28, 0.95, 0.66), (s * 0.62, 1.25, 0.8), (s * 0.6, 1.62, 1.15)], [0.15, 0.11, 0.003], 5)
    p.tube([(s * 0.2, 0.48, 1.05), (s * 0.26, 0.38, 1.24), (s * 0.24, 0.62, 1.38)], [0.08, 0.06, 0.003], 4)
    for k, (x, z, h) in enumerate(((0.5, -0.7, 0.8), (1.05, -0.35, 0.95), (1.4, 0.1, 0.65))):
        p.tube([(s * x, 0.7 - k * 0.05, z), (s * x * 1.12, 0.95 + h * 0.4, z - 0.25), (s * x * 1.15, 0.9 + h, z - 0.55)], [0.24, 0.15, 0.003], 5)
p.finish('brute_body', 1)
p = Part()
p.tube([(0, 0.2, 0), (0, -0.7, -0.08), (0, -0.95, 0)], [0.42, 0.28, 0.34], 6)
p.tube([(0, -0.85, 0), (0, -1.35, 0.08), (0, -1.75, 0.08)], [0.36, 0.44, 0.34], 6)
p.ball((0, -1.95, 0.1), (0.46, 0.38, 0.46), 1, rough=0.25, seed=3)
for x in (-0.28, 0, 0.28):
    p.tube([(x, -1.95, 0.38), (x * 1.15, -2.12, 0.62), (x * 1.1, -2.36, 0.66)], [0.13, 0.1, 0.003], 4)
p.tube([(0, -1.2, -0.2), (0, -1.0, -0.62), (0, -0.7, -0.85)], [0.2, 0.12, 0.003], 4)
p.finish('brute_arm', 1)
p = Part()
p.tube([(0, 0.15, 0), (0, -0.6, 0.16), (0, -0.95, -0.05), (0, -1.2, 0)], [0.46, 0.34, 0.27, 0.36], 6)
p.box((0, -1.28, 0.1), (0.72, 0.24, 0.84), 0.06, taper=(0.8, 0.8))
for x in (-0.24, 0, 0.24):
    p.tube([(x, -1.28, 0.45), (x, -1.3, 0.72), (x, -1.38, 0.86)], [0.11, 0.08, 0.003], 4)
p.finish('brute_leg', 1)
p = Part()
for s in SIDES:
    p.box((s * 0.17, 0.86, 1.13), (0.2, 0.06, 0.1), 0, (0.2, s * 0.35, s * 0.4))
p.finish('brute_eye')

p = Part()  # nest thorn: unit height, leaning in
p.tube([(0, -0.1, 0), (0.06, 0.25, 0.02), (0.02, 0.6, -0.06), (-0.12, 1.02, -0.16)], [0.52, 0.4, 0.24, 0.004], 5)
p.tube([(0.2, 0.2, 0.1), (0.55, 0.42, 0.2), (0.66, 0.7, 0.18)], [0.2, 0.12, 0.004], 4)
p.finish('nest_thorn', 1)
p = Part()  # a claw of glass closed around the heart at y 3.2
for i, a in spin(5):
    c, s = math.cos(a), math.sin(a)
    p.tube([(c * r, y, s * r) for r, y in ((0.75, 0), (1.05, 1.4), (1.25, 3.0), (0.85, 4.6), (0.2 + i * 0.05, 6.4 + (i % 2) * 0.7))], [0.55, 0.42, 0.34, 0.24, 0.005], 5)
    p.tube([(c * 1.2, 2.6, s * 1.2), (c * 1.8, 3.3, s * 1.8), (c * 2.0, 4.3, s * 2.0)], [0.24, 0.15, 0.004], 4)
p.lathe([(1.3, -0.1), (1.0, 0.7), (0.5, 1.7), (0.2, 2.2)], 7)
p.finish('nest_spire', 1)

# The stalker: a lean hunting beast, plates along its spine. Lifted to y .95; the neck is at (0, .12, .62).
p = Part()
p.shell([(-0.62, 0.1, 0.09), (-0.45, 0.19, 0.17), (-0.1, 0.15, 0.15), (0.25, 0.23, 0.24), (0.52, 0.2, 0.21), (0.68, 0.11, 0.12)], 7, Matrix.Rotation(PI / 2, 4, 'X'))
for k in range(6):
    z, h = 0.52 - k * 0.2, 0.42 - abs(k - 1.5) * 0.06
    p.tube([(0, 0.12, z), (0, 0.2 + h * 0.45, z - 0.07), (0, 0.16 + h, z - 0.26)], [0.09, 0.06, 0.002], 4, 0.5)
for s in SIDES:
    for k in range(3):
        p.tube([(s * 0.17, 0.08, 0.4 - k * 0.17), (s * 0.25, -0.08, 0.38 - k * 0.17), (s * 0.12, -0.24, 0.42 - k * 0.17)], [0.045, 0.045, 0.004], 4)
    p.tube([(s * 0.16, 0.12, 0.46), (s * 0.34, 0.26, 0.38), (s * 0.42, 0.46, 0.2)], [0.13, 0.08, 0.003], 5)
p.finish('stalker_body', 1)
p = Part()  # pivots at the neck
p.tube([(0, -0.04, -0.14), (0, 0.08, 0.12), (0, 0.12, 0.26)], [0.14, 0.11, 0.12], 6)
p.raw([(0, 0.26, 0.2), (0.15, 0.16, 0.26), (-0.15, 0.16, 0.26), (0.07, 0.09, 0.74), (-0.07, 0.09, 0.74), (0, 0.14, 0.72), (0.12, 0.02, 0.28), (-0.12, 0.02, 0.28), (0, 0.03, 0.7)],
      [(0, 1, 5), (0, 5, 2), (1, 3, 5), (2, 5, 4), (1, 6, 3), (2, 4, 7), (3, 8, 5), (4, 5, 8), (6, 8, 3), (7, 4, 8), (6, 7, 8), (0, 2, 7), (0, 7, 6), (0, 6, 1)])
p.raw([(0.09, -0.02, 0.26), (-0.09, -0.02, 0.26), (0, -0.08, 0.28), (0.045, -0.09, 0.62), (-0.045, -0.09, 0.62), (0, -0.13, 0.56)], [(0, 1, 4, 3), (0, 3, 5, 2), (1, 2, 5, 4), (0, 2, 1), (3, 4, 5)])
for s in SIDES:
    p.tube([(s * 0.1, 0.18, 0.24), (s * 0.2, 0.36, 0.1), (s * 0.18, 0.52, -0.14)], [0.055, 0.04, 0.002], 4)
    for k in range(4):
        p.tube([(s * 0.065, 0.04, 0.42 + k * 0.08), (s * 0.06, -0.05, 0.44 + k * 0.08)], [0.018, 0.001], 3)
p.finish('stalker_head', 1)
p = Part()  # hangs from the shoulder or the hip, .95 long
p.tube([(0, 0.06, 0), (0, -0.28, 0.1), (0, -0.4, 0.08)], [0.13, 0.085, 0.06], 5)
p.tube([(0, -0.36, 0.09), (0, -0.66, -0.1), (0, -0.86, -0.02)], [0.065, 0.045, 0.045], 5)
p.box((0, -0.89, 0.06), (0.12, 0.08, 0.2), 0, taper=(0.7, 0.7))
for x in (-0.045, 0, 0.045):
    p.tube([(x, -0.89, 0.14), (x * 1.3, -0.9, 0.23), (x * 1.3, -0.95, 0.27)], [0.025, 0.018, 0.001], 4)
p.finish('stalker_leg', 1)
p = Part()
p.tube([(0, 0, 0), (0, 0.02, -0.35), (0, -0.08, -0.75), (0, 0.06, -1.15)], [0.085, 0.06, 0.045, 0.02], 5)
p.raw([(0, 0.05, -1.05), (0.1, 0.09, -1.2), (-0.1, 0.09, -1.2), (0, 0.22, -1.58), (0, 0.0, -1.2)], [(0, 1, 3), (0, 3, 2), (1, 4, 3), (2, 3, 4), (0, 2, 4), (0, 4, 1)])
p.finish('stalker_tail', 1)
p = Part()
for s in SIDES:
    p.box((s * 0.09, 0.165, 0.42), (0.07, 0.025, 0.13), 0, (0.15, s * 0.3, s * -0.4))
p.finish('stalker_eye')

# The hexer: a hooded shape that never touches the ground, robes torn to splinters. Lifted to y 1.5; core at (0, .2, .26).
p = Part()
p.shell([(-1.05, 0.05, 0.05), (-0.75, 0.24, 0.2), (-0.35, 0.3, 0.24), (0.0, 0.22, 0.17, 0, -0.03), (0.35, 0.36, 0.22, 0, -0.04), (0.52, 0.3, 0.2), (0.6, 0.12, 0.12)], 8)
for i, a in spin(8):
    c, s = math.cos(a), math.sin(a)
    l = 0.55 + (i * 37 % 10) * 0.05
    p.tube([(c * 0.26, -0.42, s * 0.2), (c * 0.38, -0.8, s * 0.32), (c * 0.3, -0.8 - l, s * 0.26 - 0.1)], [0.11, 0.09, 0.002], 4, 0.4)
for s in SIDES:  # a high split collar
    p.raw([(s * 0.12, 0.5, -0.16), (s * 0.4, 0.5, -0.02), (s * 0.56, 1.16, -0.22), (s * 0.2, 0.98, -0.32), (s * 0.3, 0.6, -0.16)], [(0, 1, 2, 3), (0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0)])
p.finish('hexer_body', 1)
p = Part()  # centred on the head: a cowl with nothing in it but light
p.raw([(0, 0.4, -0.12), (0.2, 0.2, 0.02), (-0.2, 0.2, 0.02), (0, 0.27, 0.27), (0.19, -0.1, 0.06), (-0.19, -0.1, 0.06), (0.13, -0.22, 0.14), (-0.13, -0.22, 0.14), (0, 0.02, -0.26), (0, -0.2, -0.16)],
      [(0, 3, 1), (0, 2, 3), (1, 3, 4), (3, 2, 5), (0, 1, 8), (0, 8, 2), (1, 4, 8), (2, 8, 5), (4, 6, 9, 8), (5, 8, 9, 7), (6, 7, 9), (3, 6, 4), (3, 5, 7), (3, 7, 6)])
p.finish('hexer_head', 1)
p = Part()
p.tube([(0, 0.05, 0), (0, -0.34, 0.03), (0, -0.44, 0.08)], [0.1, 0.075, 0.1], 5)
p.tube([(0, -0.4, 0.06), (0, -0.62, 0.22), (0, -0.74, 0.32)], [0.13, 0.09, 0.05], 5)
for x in (-0.05, -0.015, 0.02, 0.05):
    p.tube([(x, -0.73, 0.31), (x * 1.5, -0.84, 0.42), (x * 1.3, -0.96, 0.42)], [0.022, 0.018, 0.001], 4)
p.finish('hexer_arm', 1)
p = Part()  # held upright in the hand: the light floats in its fork at y 1.12
p.tube([(0, -1.2, 0), (0.02, -0.4, 0), (-0.02, 0.4, 0), (0, 0.8, 0)], [0.012, 0.035, 0.035, 0.05], 5)
for i, a in spin(3):
    c, s = math.cos(a), math.sin(a)
    p.tube([(0, 0.74, 0), (c * 0.2, 0.92, s * 0.2), (c * 0.24, 1.18, s * 0.24), (c * 0.06, 1.5, s * 0.06)], [0.05, 0.045, 0.035, 0.002], 4)
p.finish('hexer_staff', 1)

# The bulwark: broad and low, plated like a gatehouse. Lifted to y 1.3; core at (0, .2, .5).
p = Part()
p.shell([(-0.6, 0.34, 0.3), (-0.35, 0.44, 0.36), (0.0, 0.5, 0.4, 0, -0.03), (0.4, 0.68, 0.46, 0, -0.05), (0.72, 0.6, 0.42, 0, -0.08), (0.86, 0.26, 0.26, 0, -0.04)], 8)
for s in SIDES:
    for k in range(3):  # stacked shoulder plates
        p.box((s * (0.66 + k * 0.1), 0.78 - k * 0.17, -0.04), (0.5 - k * 0.06, 0.13, 0.62 - k * 0.05), 0, (0, 0, s * (-0.35 - k * 0.12)), (0.8, 0.8))
    p.tube([(s * 0.5, 0.85, -0.2), (s * 0.72, 1.15, -0.28), (s * 0.7, 1.45, -0.42)], [0.12, 0.08, 0.002], 4)
    p.box((s * 0.24, -0.62, 0.24), (0.36, 0.5, 0.1), 0, (0.2, 0, s * 0.1), (1.0, 1.0))
p.box((0, 0.36, 0.4), (0.62, 0.12, 0.16), 0, taper=(0.9, 0.6))
p.finish('bulwark_body', 1)
p = Part()  # centred on the head: a closed helm
p.shell([(-0.24, 0.17, 0.19), (-0.05, 0.21, 0.23), (0.14, 0.2, 0.22), (0.28, 0.1, 0.13)], 6)
p.raw([(0, 0.22, 0.2), (0.17, 0.08, 0.14), (-0.17, 0.08, 0.14), (0, -0.3, 0.33), (0.15, -0.22, 0.12), (-0.15, -0.22, 0.12)], [(0, 3, 1), (0, 2, 3), (1, 3, 4), (2, 5, 3), (4, 3, 5), (0, 1, 4, 5, 2)])
p.extrude([(-0.02, 0.2), (0.2, 0.3), (0.26, 0.5), (0.05, 0.4), (-0.24, 0.34), (-0.26, 0.1)], 0.05, Matrix.Rotation(PI / 2, 4, 'Y'))
p.finish('bulwark_head', 1)
p = Part()
p.tube([(0, 0.08, 0), (0, -0.42, 0), (0, -0.52, 0.04)], [0.2, 0.15, 0.18], 6)
p.tube([(0, -0.5, 0.03), (0, -0.8, 0.14), (0, -1.02, 0.2)], [0.19, 0.2, 0.14], 6)
p.ball((0, -1.1, 0.23), (0.17, 0.15, 0.17), 1, rough=0.2, seed=5)
p.finish('bulwark_arm', 1)
p = Part()
p.tube([(0, 0.1, 0), (0, -0.4, 0.07), (0, -0.5, 0.05), (0, -0.85, 0)], [0.23, 0.18, 0.21, 0.16], 6)
p.box((0, -0.93, 0.07), (0.34, 0.16, 0.48), 0, taper=(0.8, 0.75))
p.finish('bulwark_leg', 1)
p = Part()  # a door of black glass, 1.5 wide and 2.2 tall, held at its middle; the front faces +z
for s in SIDES:
    p.raw([(0, 1.12, 0.16), (s * 0.62, 0.96, 0.0), (s * 0.76, 0.1, -0.04), (s * 0.5, -0.85, 0.0), (0, -1.15, 0.12), (0, 0, 0.26), (0, 0.98, 0.04), (0, -1.0, 0.0), (0, 0, 0.12)],
          [(0, 5, 2, 1), (5, 4, 3, 2), (6, 1, 2, 8), (8, 2, 3, 7), (0, 1, 6), (4, 7, 3), (0, 6, 8, 5), (5, 8, 7, 4)])
    for y in (0.62, -0.42):
        p.tube([(s * 0.45, y, 0.08), (s * 0.5, y, 0.3)], [0.09, 0.002], 4)
p.tube([(0, 0.0, 0.2), (0, 0.0, 0.52)], [0.17, 0.002], 6)
p.finish('bulwark_shield', 1)

# The burster: a swollen shell on three bent legs, split where the fire shows. Lifted to y 1.
p = Part()
for i, a in spin(6):
    c, s = math.cos(a), math.sin(a)
    for up in SIDES:
        p.raw([(c * 0.16, up * 0.6, s * 0.16), (c * 0.58 - s * 0.24, up * 0.07, s * 0.58 + c * 0.24), (c * 0.58 + s * 0.24, up * 0.07, s * 0.58 - c * 0.24), (c * 0.66, up * 0.3, s * 0.66), (c * 0.36, up * 0.2, s * 0.36)],
              [(0, 1, 3), (0, 3, 2), (1, 2, 3), (0, 4, 1), (0, 2, 4), (1, 4, 2)])
    p.tube([(c * 0.52, 0.28, s * 0.52), (c * 0.8, 0.52, s * 0.8)], [0.09, 0.002], 4)
p.finish('burster_body', 1)
p = Part()  # points out along +z from the shell
p.tube([(0, -0.1, 0.4), (0, 0.18, 0.82), (0, 0.1, 0.92)], [0.1, 0.07, 0.07], 5)
p.tube([(0, 0.16, 0.86), (0, -0.4, 1.02), (0, -1.0, 0.86)], [0.075, 0.05, 0.003], 5)
p.finish('burster_leg', 1)

# The tyrant: what a brute might become, crowned. Lifted to y 3; core at (0, .3, .95).
p = Part()
p.shell([(-1.3, 0.55, 0.45), (-0.8, 0.8, 0.6), (-0.2, 0.9, 0.7), (0.5, 1.35, 0.85, 0, -0.08), (1.1, 1.45, 0.8, 0, -0.2), (1.5, 0.9, 0.6, 0, -0.25), (1.75, 0.35, 0.35, 0, -0.1)], 9)
for s in SIDES:
    for k in range(4):
        y = 0.95 - k * 0.34
        p.tube([(s * 0.95, y + 0.1, 0.3), (s * 1.0, y, 0.8), (s * 0.55, y - 0.08, 1.12), (s * 0.18, y - 0.16, 1.16)], [0.13, 0.12, 0.09, 0.006], 5)
    for k, (x, z, h) in enumerate(((0.6, -0.65, 1.7), (1.15, -0.45, 1.45), (1.55, -0.1, 1.0))):
        p.tube([(s * x, 1.25 - k * 0.12, z), (s * x * 1.2, 1.5 + h * 0.4, z - 0.4), (s * x * 1.12, 1.3 + h, z - 0.85)], [0.27, 0.17, 0.003], 5)
    p.tube([(s * 0.4, -1.1, 0.2), (s * 0.7, -1.7, 0.4), (s * 0.62, -2.3, 0.3)], [0.32, 0.22, 0.004], 4, 0.4)
p.tube([(0, -1.1, -0.35), (0, -1.9, -0.75), (0, -2.7, -1.0)], [0.6, 0.45, 0.004], 5, 1.4)
p.finish('tyrant_body', 1)
p = Part()  # centred on the head
p.shell([(-0.42, 0.24, 0.3, 0, 0.12), (-0.1, 0.36, 0.4), (0.22, 0.36, 0.38), (0.42, 0.18, 0.2)], 7)
p.raw([(0, 0.2, 0.42), (0.24, 0.04, 0.3), (-0.24, 0.04, 0.3), (0, -0.62, 0.6), (0.2, -0.34, 0.3), (-0.2, -0.34, 0.3)], [(0, 3, 1), (0, 2, 3), (1, 3, 4), (2, 5, 3), (4, 3, 5), (0, 1, 4, 5, 2)])
for i in range(7):
    a = (i - 3) * 0.5 - PI / 2
    c, s = math.cos(a), math.sin(a)
    h = 1.15 - abs(i - 3) * 0.16
    p.tube([(-c * 0.0 + math.sin((i - 3) * 0.5) * 0.3, 0.3, -math.cos((i - 3) * 0.5) * 0.12), (math.sin((i - 3) * 0.5) * 0.52, 0.3 + h * 0.5, -0.22), (math.sin((i - 3) * 0.5) * 0.5, 0.3 + h, -0.3)], [0.12, 0.08, 0.002], 4)
p.finish('tyrant_head', 1)
p = Part()
p.tube([(0, 0.2, 0), (0, -0.8, -0.05), (0, -1.0, 0.02)], [0.42, 0.28, 0.33], 6)
p.tube([(0, -0.95, 0), (0, -1.5, 0.18), (0, -1.95, 0.28)], [0.34, 0.36, 0.24], 6)
p.tube([(0, -1.2, -0.2), (0, -1.0, -0.7), (0, -0.6, -1.0)], [0.2, 0.12, 0.003], 4)
p.ball((0, -2.08, 0.32), (0.3, 0.27, 0.3), 1, rough=0.22, seed=8)
for x in (-0.2, 0, 0.2):
    p.tube([(x, -2.12, 0.48), (x * 1.2, -2.35, 0.72), (x, -2.62, 0.7)], [0.09, 0.07, 0.002], 4)
p.finish('tyrant_arm', 1)
p = Part()
p.tube([(0, 0.2, 0), (0, -0.7, 0.24), (0, -0.85, 0.2)], [0.46, 0.32, 0.34], 6)
p.tube([(0, -0.8, 0.2), (0, -1.35, -0.1), (0, -1.7, 0)], [0.32, 0.22, 0.28], 6)
p.box((0, -1.8, 0.16), (0.62, 0.22, 0.9), 0, taper=(0.8, 0.75))
for x in (-0.2, 0, 0.2):
    p.tube([(x, -1.8, 0.55), (x, -1.82, 0.86), (x, -1.9, 1.02)], [0.09, 0.07, 0.002], 4)
p.finish('tyrant_leg', 1)
p = Part()
for s in SIDES:
    p.box((s * 0.15, 0.06, 0.41), (0.2, 0.05, 0.08), 0, (0.2, s * 0.45, s * 0.42))
p.finish('tyrant_eye')

# ============================================================= arms of outlaws
# Held in the hand at the origin: the grip runs along y, the business end up.
p = Part()
p.loft([[(-0.06, 0.1, -0.012), (0.05, 0.1, -0.012), (0.05, 0.1, 0.012), (-0.06, 0.1, 0.012)], [(-0.09, 0.45, -0.012), (0.05, 0.45, -0.012), (0.05, 0.45, 0.012), (-0.09, 0.45, 0.012)], [(-0.15, 0.85, -0.01), (-0.01, 0.8, -0.01), (-0.01, 0.8, 0.01), (-0.15, 0.85, 0.01)], [(-0.26, 1.08, -0.001), (-0.25, 1.08, -0.001), (-0.25, 1.08, 0.001), (-0.26, 1.08, 0.001)]])
p.finish('outlaw_blade', 20)
p = Part()
p.lathe([(0.035, -0.14), (0.05, -0.1), (0.034, -0.06), (0.034, 0.07)], 8)
p.box((0, 0.09, 0), (0.26, 0.04, 0.09), 0.012)
p.finish('outlaw_hilt')
p = Part()  # a longbow, the string side toward -z
p.tube([(0, -0.95, -0.2), (0, -0.8, -0.05), (0, -0.4, 0.09), (0, -0.1, 0.05), (0, 0.1, 0.05), (0, 0.4, 0.09), (0, 0.8, -0.05), (0, 0.95, -0.2)], [0.012, 0.022, 0.034, 0.038, 0.038, 0.034, 0.022, 0.012], 7)
p.finish('outlaw_bow')
p = Part()
p.tube([(0, -0.93, -0.19), (0, 0.93, -0.19)], 0.006, 4)
p.finish('outlaw_string')
p = Part()  # a captain's great axe
p.tube([(0, -0.55, 0), (0, 1.0, 0)], [0.032, 0.032], 7)
p.lathe([(0.0, 0.98), (0.05, 1.0), (0.045, 1.06), (0.0, 1.2)], 7)
p.finish('outlaw_haft')
p = Part()
for s in SIDES:
    p.loft([[(s * 0.03, 0.72, -0.03), (s * 0.03, 0.98, -0.03), (s * 0.03, 0.98, 0.03), (s * 0.03, 0.72, 0.03)], [(s * 0.2, 0.68, -0.018), (s * 0.2, 1.0, -0.018), (s * 0.2, 1.0, 0.018), (s * 0.2, 0.68, 0.018)], [(s * 0.34, 0.52, -0.001), (s * 0.34, 1.14, -0.001), (s * 0.34, 1.14, 0.001), (s * 0.34, 0.52, 0.001)]])
p.finish('outlaw_axe', 20)

# ============================================================ spirit beasts


def wolf_body(q):  # centred on (0, 0, 0): the game lifts it to y .75
    q.ball((0, 0.05, 0.32), (0.23, 0.28, 0.3), 2)
    q.ball((0, 0.02, 0), (0.18, 0.21, 0.4), 2)
    q.ball((0, 0.04, -0.38), (0.19, 0.23, 0.24), 2)
    q.tube([(0, 0.1, 0.35), (0, 0.2, 0.52), (0, 0.24, 0.62)], [0.21, 0.17, 0.12], 10)
    for x in SIDES:
        q.ball((x * 0.14, -0.08, 0.38), (0.09, 0.18, 0.12), 2)
        q.ball((x * 0.14, -0.08, -0.38), (0.09, 0.19, 0.14), 2)


p = Part().organic(wolf_body, 0.035, 420)
for i in range(5):  # hackles
    p.tube([(0, 0.2, 0.42 - i * 0.13), (0, 0.33 - i * 0.012, 0.34 - i * 0.13), (0, 0.4 - i * 0.03, 0.2 - i * 0.13)], [0.07, 0.045, 0.002], 4, 0.6)
p.finish('wolf_body', 1)


def wolf_head(q):
    q.ball((0, 0, 0), (0.16, 0.15, 0.18), 2)
    q.tube([(0, -0.02, 0.1), (0, -0.05, 0.28), (0, -0.06, 0.4)], [0.12, 0.08, 0.055], 10)
    q.tube([(0, -0.1, 0.05), (0, -0.13, 0.22), (0, -0.13, 0.33)], [0.09, 0.045, 0.03], 8)
    q.tube([(0, 0.0, -0.05), (0, -0.1, -0.16)], [0.15, 0.17], 10)


p = Part().organic(wolf_head, 0.024, 300)
for s in SIDES:
    p.tube([(s * 0.09, 0.1, -0.05), (s * 0.12, 0.22, -0.06), (s * 0.13, 0.34, -0.03)], [0.06, 0.045, 0.002], 4, 0.6)
    p.tube([(s * 0.12, -0.02, -0.02), (s * 0.19, -0.05, -0.1), (s * 0.21, -0.07, -0.22)], [0.07, 0.05, 0.002], 4)
    p.tube([(s * 0.035, -0.08, 0.36), (s * 0.035, -0.16, 0.37)], [0.014, 0.001], 4)
p.finish('wolf_head', 1)
p = Part()  # tail and legs hang from their joints
p.tube([(0, 0, 0), (0, 0.02, -0.18), (0, -0.06, -0.4), (0, -0.2, -0.58), (0, -0.3, -0.66)], [0.05, 0.09, 0.115, 0.07, 0.002], 6)
p.finish('wolf_tail', 1)
p = Part()
p.tube([(0, 0.06, 0), (0, -0.16, 0.03), (0, -0.34, -0.04), (0, -0.55, 0.0)], [0.1, 0.07, 0.042, 0.04], 6)
p.box((0, -0.585, 0.035), (0.095, 0.07, 0.15), 0.02, taper=(0.8, 0.7))
p.finish('wolf_leg', 1)


def bear_body(q):
    q.ball((0, 0.1, 0.6), (0.95, 0.95, 0.85), 2)
    q.ball((0, 0.0, -0.1), (0.98, 0.95, 1.05), 2)
    q.ball((0, 0.0, -0.8), (0.9, 0.92, 0.75), 2)
    q.ball((0, 0.65, 0.65), (0.6, 0.5, 0.6), 2)
    q.tube([(0, 0.3, 0.9), (0, 0.45, 1.35)], [0.7, 0.5], 12)


p = Part().organic(bear_body, 0.13, 480)
for i in range(6):  # a ridge of spirit fur
    p.tube([(0, 0.95 - i * 0.06, 0.9 - i * 0.32), (0, 1.32 - i * 0.07, 0.68 - i * 0.32), (0, 1.5 - i * 0.1, 0.35 - i * 0.32)], [0.22, 0.14, 0.004], 4, 0.6)
p.finish('bear_body', 1)


def bear_head(q):
    q.ball((0, 0, 0), (0.55, 0.5, 0.52), 2)
    q.tube([(0, -0.1, 0.3), (0, -0.14, 0.62), (0, -0.14, 0.78)], [0.32, 0.23, 0.17], 12)
    q.tube([(0, -0.28, 0.2), (0, -0.33, 0.6)], [0.24, 0.12], 10)
    for x in SIDES:
        q.ball((x * 0.38, -0.12, 0.05), (0.25, 0.3, 0.3), 2)
        q.ball((x * 0.38, 0.42, -0.05), (0.16, 0.17, 0.09), 2)


p = Part().organic(bear_head, 0.065, 380)
for s in SIDES:
    p.tube([(s * 0.12, -0.24, 0.7), (s * 0.12, -0.44, 0.73)], [0.045, 0.002], 5)
p.finish('bear_head', 1)
p = Part()
p.tube([(0, 0.25, 0), (0, -0.4, 0.05), (0, -0.8, -0.03), (0, -1.12, 0)], [0.42, 0.33, 0.25, 0.26], 8)
p.box((0, -1.22, 0.1), (0.52, 0.26, 0.66), 0.07, taper=(0.85, 0.8))
for x in (-0.17, -0.06, 0.06, 0.17):
    p.tube([(x, -1.24, 0.4), (x, -1.26, 0.52), (x, -1.34, 0.6)], [0.045, 0.035, 0.002], 4)
p.finish('bear_leg', 1)

# ================================================================= fighters
# One part per joint and material, in the joint frames of character.ts.

p = Part()
p.shell([(-0.19, 0.1, 0.09), (-0.13, 0.17, 0.13), (-0.02, 0.185, 0.14), (0.08, 0.17, 0.125), (0.13, 0.155, 0.115)], 12)
for s in SIDES:  # hip plates, front and back flaps
    p.box((s * 0.19, -0.1, 0), (0.03, 0.24, 0.17), 0.01, (0, 0, s * 0.22), (1, 0.8))
    p.box((0, -0.17, s * 0.135), (0.17, 0.26, 0.02), 0.007, (-s * 0.12, 0, 0), (1.15, 1))
p.finish('body_hips')
p = Part()
p.shell([(-0.06, 0.155, 0.115), (0.04, 0.17, 0.12), (0.13, 0.17, 0.12), (0.26, 0.205, 0.14), (0.4, 0.23, 0.15), (0.48, 0.205, 0.13), (0.54, 0.11, 0.095), (0.62, 0.062, 0.064), (0.68, 0.055, 0.058)], 14)
p.finish('body_chest')
p = Part()
p.shell([(0.2, 0.12, 0.1, 0, 0.045), (0.26, 0.17, 0.115, 0, 0.045), (0.38, 0.195, 0.12, 0, 0.045), (0.46, 0.17, 0.1, 0, 0.04), (0.5, 0.1, 0.07, 0, 0.03)], 14)  # breastplate
p.lathe([(0.125, 0.5), (0.14, 0.52), (0.12, 0.575), (0.105, 0.57), (0.105, 0.5)], 14, squash=(1, 0.92))  # collar
for s in SIDES:
    for k, (x, y, r) in enumerate(((0.245, 0.5, 0.115), (0.275, 0.445, 0.108), (0.292, 0.395, 0.096))):  # pauldron lames
        p.lathe([(r * 0.94, -0.012), (r, -0.004), (r * 0.96, 0.035), (r * 0.74, 0.068), (r * 0.36, 0.088), (0, 0.093)], 9, (s * x, y, 0), squash=(1, 1.08), rot=(0, 0, -s * (0.3 + k * 0.22)))
p.finish('body_armor')
p = Part()  # everything that glows on the torso
p.lathe([(0.178, 0.035), (0.19, 0.04), (0.19, 0.068), (0.178, 0.073)], 16, squash=(1, 0.72))
p.octa((0, 0.36, 0.17), (0.034, 0.05, 0.018))
for s in SIDES:
    p.tube([(s * 0.03, 0.34, 0.168), (s * 0.09, 0.4, 0.158), (s * 0.13, 0.44, 0.128)], 0.0055, 5)
    p.torus(0.118, 0.006, (s * 0.245, 0.492, 0), (PI / 2, s * 0.3, 0), 15, 4, squash=(1, 1.08))
p.finish('body_trim')
p = Part()  # centred on the skull
p.shell([(-0.15, 0.03, 0.03, 0, 0.055), (-0.125, 0.058, 0.066, 0, 0.035), (-0.08, 0.086, 0.1, 0, 0.012), (-0.02, 0.108, 0.118, 0, 0), (0.04, 0.115, 0.122, 0, -0.004), (0.09, 0.098, 0.108, 0, -0.008), (0.125, 0.058, 0.066, 0, -0.01), (0.135, 0.01, 0.01, 0, -0.01)], 14)
p.raw([(0, 0.02, 0.11), (0.018, -0.045, 0.11), (-0.018, -0.045, 0.11), (0, -0.04, 0.148)], [(0, 1, 3), (0, 3, 2), (1, 2, 3), (0, 2, 1)])
p.box((0, 0.035, 0.112), (0.13, 0.018, 0.026), 0.006)
p.finish('body_skull', 50)

p = Part()  # hood: an open sheet with a face hole, then given thickness
bm = bmesh.new()
HOOD = [(0.004, 0.315, -0.07, 0), (0.07, 0.3, -0.055, 0), (0.125, 0.262, -0.035, 14), (0.158, 0.2, -0.018, 36), (0.166, 0.13, -0.012, 46), (0.158, 0.06, -0.012, 46), (0.142, 0.0, -0.01, 38), (0.16, -0.05, -0.006, 28), (0.19, -0.085, 0.0, 20)]
COLS = 13
grid = []
for r, y, cz, gap in HOOD:
    g0 = math.radians(gap)
    row = []
    for i in range(COLS + 1):
        a = g0 + (TAU - 2 * g0) * i / COLS
        row.append(bm.verts.new((math.sin(a) * r, y, cz + math.cos(a) * r)))
    grid.append(row)
for a, b in zip(grid, grid[1:]):
    for i in range(COLS):
        bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-3)
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.ops.solidify(bm, geom=bm.faces, thickness=0.012)
p.merge(bm)
p.finish('body_hood', 50)
p = Part()
for s in SIDES:
    p.box((s * 0.046, 0.128, 0.117), (0.05, 0.014, 0.02), 0.003, (0, s * 0.35, s * 0.22))
p.finish('body_visor')
p = Part()
p.shell([(0.04, 0.035, 0.035), (0.015, 0.062, 0.062), (-0.07, 0.066, 0.064), (-0.18, 0.054, 0.054), (-0.27, 0.05, 0.05), (-0.31, 0.046, 0.046)], 10)
p.lathe([(0.052, -0.25), (0.062, -0.245), (0.06, -0.225), (0.052, -0.22)], 10)
p.finish('body_arm')
p = Part()
p.shell([(0.03, 0.036, 0.036), (0.0, 0.052, 0.054), (-0.06, 0.054, 0.056), (-0.18, 0.046, 0.046), (-0.27, 0.05, 0.05), (-0.29, 0.042, 0.042)], 10)
p.ball((0, 0.0, -0.045), (0.04, 0.045, 0.03), 1)  # elbow
p.box((0, -0.12, -0.048), (0.066, 0.19, 0.02), 0.008, (0.04, 0, 0), (1.15, 1))
p.finish('body_forearm')
p = Part()
p.lathe([(0.048, -0.212), (0.056, -0.206), (0.056, -0.194), (0.048, -0.188)], 12)
p.finish('body_band')
p = Part()
p.box((0, -0.005, 0.0), (0.078, 0.092, 0.095), 0.022)
for i in range(4):
    p.box((0, -0.05 + 0.002 * i, -0.034 + i * 0.023), (0.07, 0.026, 0.019), 0.007)
p.tube([(0, 0.03, 0.045), (0, 0.0, 0.066), (0, -0.032, 0.058)], [0.02, 0.018, 0.012], 6)
p.finish('body_hand')
p = Part()
p.shell([(0.05, 0.05, 0.055), (0.0, 0.086, 0.092), (-0.12, 0.085, 0.088), (-0.3, 0.068, 0.07), (-0.42, 0.06, 0.062), (-0.48, 0.05, 0.05)], 10)
p.box((0, -0.16, 0.082), (0.1, 0.2, 0.02), 0.008, (0.09, 0, 0), (1.15, 1))
p.finish('body_thigh')
p = Part()
p.shell([(0.03, 0.045, 0.045), (0.0, 0.06, 0.062), (-0.12, 0.062, 0.066, 0, -0.01), (-0.3, 0.05, 0.052), (-0.42, 0.048, 0.05)], 10)
p.finish('body_shin')
p = Part()
p.ball((0, 0.005, 0.045), (0.05, 0.06, 0.035), 1)
p.box((0, -0.15, 0.054), (0.075, 0.2, 0.022), 0.008, (-0.03, 0, 0), (1.15, 1))
p.shell([(-0.24, 0.072, 0.076), (-0.27, 0.074, 0.078), (-0.29, 0.062, 0.066), (-0.4, 0.056, 0.06), (-0.47, 0.054, 0.066), (-0.5, 0.05, 0.062)], 10)
p.extrude([(-0.075, -0.51), (0.165, -0.51), (0.172, -0.485), (0.12, -0.45), (0.04, -0.4), (-0.06, -0.4), (-0.08, -0.45)], 0.1, Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1))), 0.02)
p.finish('body_boot')
# Race features in the unit-cone frame (radius 1, height 1, centred, tip up).
p = Part()
p.lathe([(1.0, -0.5)] + [((1 - i / 9) * (1.0 if i % 2 else 0.86) + 0.02, -0.5 + i * 0.108) for i in range(1, 9)] + [(0, 0.5)], 8)
p.finish('race_horn')
p = Part()
p.lathe([(0.5, -0.5), (0.95, -0.4), (1.0, -0.2), (0.8, 0.05), (0.5, 0.18), (0.62, 0.24), (0.4, 0.32), (0.46, 0.38), (0, 0.5)], 9)
for i, a in spin(5):
    p.tube([(math.sin(a) * 0.8, -0.35, math.cos(a) * 0.8), (math.sin(a) * 0.78, 0.0, math.cos(a) * 0.78), (math.sin(a) * 0.4, 0.25, math.cos(a) * 0.4)], [0.2, 0.2, 0.02], 5)
p.finish('race_beard')

# ================================================================ buildings
group = 'places'
# Houses are modelled at a typical 5 x 3.7 x 4.7 m and squeezed to the unit frame.
W, H, D = 5.0, 3.7, 4.7

p = Part()  # a course of footing stones
for k, (n, w, along) in enumerate(((7, W, 0), (6, D, 1))):
    for s in SIDES:
        for i in range(n):
            t = (i + 0.5) / n * w - w / 2
            h = 0.62 + 0.1 * ((i * 7 + k * 3) % 3)
            at = (t, h / 2, s * (D / 2 + 0.03)) if not along else (s * (W / 2 + 0.03), h / 2, t)
            if not along and s > 0 and abs(t) < 0.75:
                continue
            size = (w / n * 0.96, h, 0.2)
            p.box(at, size if not along else (0.2, h, w / n * 0.96))
p.unit(W, H, D).finish('house_footing')
p = Part()  # timber frame: clear of the door (middle front) and windows
T = 0.16
for x in SIDES:
    for z in SIDES:
        p.box((x * (W / 2 - 0.05), H / 2, z * (D / 2 - 0.05)), (0.26, H, 0.26), 0.03)
for s in SIDES:
    z, x = s * (D / 2 + 0.02), s * (W / 2 + 0.02)
    p.box((x, 1.72, 0), (T * 0.7, T, D))
    for t in SIDES:
        p.box((t * 1.62, 1.72, z), (W / 2 - 0.86, T, T * 0.7))
        p.box((t * 1.65, 1.05, z), (0.13, 1.75, T * 0.6), 0, (0, 0, t * 0.85))
        p.box((x, 1.05, t * 1.3), (T * 0.6, 1.85, 0.13), 0, (-t * 0.9, 0, 0))
        p.box((x, 2.75, t * 1.65), (T * 0.6, 1.6, 0.13), 0, (t * 0.6, 0, 0))
        p.box((x, 1.85, t * 1.05), (T * 0.7, H * 0.98, T))
p.unit(W, H, D).finish('house_frame')
p = Part()  # pilasters round a domed house (unit radius)
for i, a in spin(8, 0.5):
    p.box((math.sin(a) * 1.0, 0.5, math.cos(a) * 1.0), (0.13, 1.0, 0.1), 0, (0, a, 0), (0.8, 0.8))
    p.box((math.sin(a) * 1.02, 0.86, math.cos(a) * 1.02), (0.19, 0.05, 0.13), 0, (0, a, 0))
p.lathe([(1.0, 0.0), (1.09, 0.0), (1.07, 0.14), (1.0, 0.16)], 20)
p.finish('house_ribs')


def tiled_slope(q, s, courses, tiles, run, rise, depth):
    """Overlapping rows of roof tiles down one side of a gable."""
    ang = math.atan2(rise, run)
    ln = math.hypot(run, rise)
    for c in range(courses):
        t = (c + 0.5) / courses
        for i in range(tiles):
            z = ((i + 0.5) / tiles - 0.5) * depth
            jitter = ((i * 5 + c * 3) % 4) * 0.014
            q.box((s * run * (1 - t), rise * t + 0.05 + jitter, z), (ln / courses * 1.22, 0.08, depth / tiles * 0.97), 0, (0, 0, -s * (ang - 0.07)))


p = Part()  # unit gable, modelled at 5.7 x 2.4 x 5.2
RW, RH, RD = 5.7, 2.4, 5.2
p.extrude([(-RW / 2 + 0.25, 0), (RW / 2 - 0.25, 0), (0, RH - 0.12)], RD - 0.5)
for s in SIDES:
    tiled_slope(p, s, 5, 6, RW / 2, RH, RD)
    for z in SIDES:  # barge boards
        p.box((s * RW / 4, RH / 2 + 0.02, z * (RD / 2 - 0.02)), (math.hypot(RW / 2, RH), 0.2, 0.1), 0.015, (0, 0, -s * math.atan2(RH, RW / 2)))
p.box((0, RH + 0.03, 0), (0.3, 0.16, RD + 0.15), 0.05)
p.unit(RW, RH, RD).finish('roof_gable')
p = Part()  # unit pyramid with a flared, stepped sweep
prof = []
for i in range(7):
    t = i / 7
    r = (1 - t) ** 1.18 * 0.5
    prof += [(r + 0.012, t * 0.92), (r + 0.004, t * 0.92 + 0.03)]
p.lathe([(x * math.sqrt(2), y) for x, y in prof] + [(0.03, 0.93), (0.045, 0.96), (0.02, 1.0), (0.0, 1.1)], 4, phase=PI / 4)
for i, a in spin(4, 0.5):
    p.tube([(math.sin(a) * ((1 - t) ** 1.18 * 0.707 + 0.01), t * 0.92 + 0.015, math.cos(a) * ((1 - t) ** 1.18 * 0.707 + 0.01)) for t in (0, 0.2, 0.4, 0.6, 0.8, 0.96)], 0.022, 5)
p.finish('roof_pyramid')
p = Part()  # unit dome: diameter 1, half a sphere, ribs and a finial
p.lathe([(0.47, -0.03), (0.52, -0.02), (0.52, 0.02), (0.495, 0.03)] + [(math.cos(t) * 0.495, 0.03 + math.sin(t) * 0.47) for t in (0.2, 0.45, 0.7, 0.95, 1.2, 1.42)] + [(0.05, 0.505), (0.06, 0.53), (0.025, 0.56), (0.045, 0.6), (0.0, 0.7)], 20)
for i, a in spin(10):
    p.tube([(math.sin(a) * math.cos(t) * 0.5, 0.03 + math.sin(t) * 0.475, math.cos(a) * math.cos(t) * 0.5) for t in (0.0, 0.35, 0.7, 1.05, 1.4)], [0.018, 0.018, 0.015, 0.012, 0.008], 5)
p.finish('roof_dome')
p = Part()  # flat roof with a parapet: the game makes it .35 m tall, the rim stands above
p.box((0, 0.5, 0), (1, 1, 1))
for s in SIDES:
    p.box((s * 0.485, 1.5, 0), (0.04, 1.6, 1.0), 0.004)
    p.box((0, 1.5, s * 0.485), (1.0, 1.6, 0.04), 0.004)
    for t in SIDES:
        p.box((s * 0.48, 1.8, t * 0.48), (0.075, 2.8, 0.075), 0.006, taper=(0.8, 0.8))
p.finish('roof_flat')
p = Part()  # door, unit
for i in range(5):
    p.box((-0.4 + i * 0.2, 0.5, 0), (0.185, 1.0, 0.8 + 0.12 * (i % 2)))
for y in (0.18, 0.78):
    p.box((0, y, 0.45), (0.96, 0.05, 0.3))
p.torus(0.05, 0.014, (0.3, 0.47, 0.75), (0, 0, 0), 10, 4, squash=(1, 0.55))
p.finish('door')
p = Part()  # its surround
for s in SIDES:
    p.box((s * 0.58, 0.52, 0.3), (0.16, 1.04, 1.9), 0.02)
p.box((0, 1.13, 0.3), (1.42, 0.09, 2.4), 0.02)
p.box((0, 0.02, 0.9), (1.35, 0.06, 4.0), 0.01)
p.finish('door_frame')
p = Part()  # window surround and shutters around a unit pane
for s in SIDES:
    p.box((s * 0.54, 0.5, 0.2), (0.12, 1.12, 1.5))
    p.box((s * 0.7, 0.5, 0.1), (0.2, 1.0, 0.8))
    for y in (0.22, 0.78):
        p.box((s * 0.7, y, 0.5), (0.17, 0.08, 0.5))
p.box((0, 1.05, 0.2), (1.24, 0.12, 1.9))
p.box((0, -0.06, 0.4), (1.3, 0.12, 2.6))
p.box((0, 0.5, 0.35), (0.06, 1.0, 0.7))
p.box((0, 0.5, 0.35), (1.0, 0.06, 0.7))
p.finish('window_frame')
p = Part()
for c in range(7):
    for x in SIDES:
        for z in SIDES:
            off = 0.05 if c % 2 else -0.05
            p.box((x * 0.25 + off * z, (c + 0.5) / 7 * 0.86, z * 0.25), (0.48 - x * z * off, 0.115, 0.48))
p.box((0, 0.88, 0), (1.25, 0.06, 1.25), 0.02)
p.box((0, 0.95, 0), (0.7, 0.1, 0.7), 0.03, taper=(0.85, 0.85))
p.finish('chimney')
p = Part()
p.box((0, 0.5, 0), (0.88, 0.9, 0.88))
for x in SIDES:
    for z in SIDES:
        p.box((x * 0.44, 0.5, z * 0.44), (0.13, 1.0, 0.13))
    for y in (0.06, 0.94):
        p.box((0, y, x * 0.45), (0.8, 0.12, 0.1))
        p.box((x * 0.45, y, 0), (0.1, 0.12, 0.8))
    p.box((0, 0.5, x * 0.45), (0.1, 1.05, 0.06), 0, (0, 0, 0.78))
    p.box((x * 0.45, 0.5, 0), (0.06, 1.05, 0.1), 0, (0.78, 0, 0))
p.finish('crate')
p = Part()
p.lathe([(0.78, 0.0), (0.8, 0.02), (0.9, 0.16), (0.99, 0.36), (1.0, 0.5), (0.99, 0.64), (0.9, 0.84), (0.8, 0.98), (0.74, 0.98), (0.74, 0.94)], 12)
for y, r in ((0.12, 0.9), (0.32, 1.0), (0.68, 1.0), (0.88, 0.9)):
    p.lathe([(r * 0.94, y - 0.035), (r + 0.05, y - 0.03), (r + 0.05, y + 0.03), (r * 0.94, y + 0.035)], 12)
p.finish('barrel')
p = Part()  # well: a ring of cut stones, open inside
for c in range(3):
    n = 11
    for i, a in spin(n, 0.5 * (c % 2)):
        p.box((math.sin(a) * 0.9, 0.18 + c * 0.32, math.cos(a) * 0.9), (0.48, 0.3, 0.2 + 0.03 * ((i + c) % 3)), 0.03, (0, a, 0))
p.torus(0.92, 0.1, (0, 1.12, 0), (PI / 2, 0, 0), 22, 4)
p.finish('well')
p = Part()  # market counter, modelled at 2.4 x .95 x .9
for i in range(4):
    p.box((0, 0.9, -0.34 + i * 0.227), (2.5, 0.08, 0.215), 0.012)
for i in range(8):
    p.box((-1.05 + i * 0.3, 0.44, 0.36), (0.27, 0.8, 0.05), 0.01)
for x in SIDES:
    p.box((x * 1.12, 0.43, 0), (0.09, 0.86, 0.74), 0.012)
p.box((0, 0.3, 0), (2.2, 0.05, 0.6))
p.unit(2.4, 0.95, 0.9).finish('counter')
p = Part()  # lamp post, modelled at 3.4 m; the bulb sits on top
p.lathe([(0.2, 0), (0.22, 0.06), (0.12, 0.2), (0.07, 0.45), (0.055, 1.6), (0.075, 1.65), (0.055, 1.7), (0.05, 3.1), (0.12, 3.25), (0.24, 3.36), (0.24, 3.4)], 8)
for i, a in spin(4, 0.5):
    p.tube([(math.sin(a) * r, y, math.cos(a) * r) for r, y in ((0.22, 3.38), (0.27, 3.6), (0.22, 3.82), (0.02, 3.98))], 0.018, 4)
p.lathe([(0.27, 3.8), (0.16, 3.92), (0.03, 4.0), (0.0, 4.14)], 8)
p.unit(0.14, 3.4, 0.14).finish('lamp')

p = Part()  # curtain wall: x is its thickness; 1.8 x 6.6 x 2.04
CW, CH, CD = 1.8, 6.6, 2.04
p.box((0, CH / 2, 0), (CW - 0.1, CH, CD))
for s in SIDES:
    for c in range(6):
        h = CH / 6
        cuts = (-0.5, -0.16, 0.2, 0.5) if c % 2 else (-0.5, 0.02, 0.5)
        for i in range(len(cuts) - 1):
            a, b = cuts[i] * CD, cuts[i + 1] * CD
            d = 0.08 + 0.035 * ((c * 5 + i * 3) % 3)
            p.box((s * (CW / 2 - 0.06), (c + 0.5) * h, (a + b) / 2), (d * 2, h * 0.94, (b - a) * 0.95))
p.box((0, CH - 0.05, 0), (CW + 0.24, 0.22, CD), 0.03)
p.unit(CW, CH, CD).finish('castle_wall')
p = Part()
p.box((0, 0.42, 0), (0.92, 0.84, 0.92), 0.03)
p.box((0, 0.87, 0), (1.12, 0.1, 1.12), 0.02)
p.box((0, 0.98, 0), (1.04, 0.14, 1.04), 0.0, taper=(0.35, 0.35))
p.finish('merlon')
p = Part()  # round tower, unit radius and height: plain where the lit band goes (y .85 - .94)
p.lathe([(1.13, 0), (1.11, 0.07), (0.965, 0.13), (0.95, 0.945), (1.1, 0.965), (1.1, 1.0)], 18)
for c in range(12):
    y = 0.155 + c * 0.057
    for i, a in spin(9, 0.5 * (c % 2)):
        if (i * 7 + c * 5) % 3 == 0:
            p.box((math.sin(a) * 0.945, y, math.cos(a) * 0.945), (0.34, 0.04, 0.07), 0, (0, a, 0))
for i, a in spin(14):
    p.box((math.sin(a) * 1.0, 0.945, math.cos(a) * 1.0), (0.13, 0.03, 0.18), 0, (0, a, 0))
for i, a in spin(4, 0.5):  # arrow slits
    for y in (0.4, 0.68):
        for s in SIDES:
            p.box((math.sin(a + s * 0.055) * 0.96, y, math.cos(a + s * 0.055) * 0.96), (0.05, 0.1, 0.07), 0, (0, a, 0))
            p.box((math.sin(a) * 0.965, y + s * 0.056, math.cos(a) * 0.965), (0.2, 0.014, 0.09), 0, (0, a, 0))
p.finish('castle_tower')
p = Part()  # conical roof, unit
prof = []
for i in range(8):
    t = i / 8
    r = (1 - t) ** 1.08
    prof += [(r * 1.03, t * 0.95), (r * 0.985, t * 0.95 + 0.02)]
p.lathe([(0.9, 0.0)] + prof + [(0.03, 0.95), (0.05, 0.965), (0.05, 0.985), (0.015, 1.0), (0.012, 1.12), (0.0, 1.14)], 18)
p.finish('castle_roof')
p = Part()  # keep: 9 x 13.6 x 9; clear of its lit band and windows
KW, KH = 9.0, 13.6
p.box((0, KH / 2, 0), (KW, KH, KW))
for x in SIDES:
    for z in SIDES:
        for c in range(16):
            long = c % 2
            p.box((x * (KW / 2 - 0.55), (c + 0.5) * 0.85, z * (KW / 2 - 0.55)), (1.5 if long else 1.28, 0.8, 1.28 if long else 1.5), 0.05)
for s in SIDES:
    for y, d in ((0.5, 0.3), (5.2, 0.14), (11.2, 0.14), (KH - 0.2, 0.3)):
        if y == 0.5:
            for t in SIDES:
                p.box((t * 2.9, y, s * KW / 2), (3.0, 1.2, d * 2), 0.08)
        else:
            p.box((0, y, s * KW / 2), (KW, 0.3, d * 2), 0.05)
        p.box((s * KW / 2, y, 0), (d * 2, 1.2 if y == 0.5 else 0.3, KW), 0.05)
    for t in SIDES:
        for c in range(9):
            if (c * 3 + (t > 0)) % 4 == 0:
                p.box((t * (1.0 + (c % 3) * 0.1), 1.8 + c * 1.15, s * (KW / 2 - 0.02)), (0.95, 0.45, 0.14), 0.03)
                p.box((s * (KW / 2 - 0.02), 1.8 + c * 1.15, t * (1.0 + (c % 3) * 0.1)), (0.14, 0.45, 0.95), 0.03)
p.unit(KW, KH, KW).finish('castle_keep')
p = Part()  # brazier, unit radius and height
p.lathe([(0.0, 0.62), (0.45, 0.64), (0.8, 0.78), (0.98, 0.98), (1.04, 1.0), (0.92, 1.02), (0.7, 0.86), (0.0, 0.8)], 12)
for i, a in spin(3):
    p.tube([(math.sin(a) * r, y, math.cos(a) * r) for r, y in ((0.95, 0.0), (0.5, 0.3), (0.55, 0.55), (0.92, 0.95))], [0.1, 0.09, 0.09, 0.08], 5)
p.torus(0.5, 0.05, (0, 0.32, 0), (PI / 2, 0, 0), 14, 4)
p.finish('brazier')
p = Part()  # broken wall, unit; modelled 1.6 x 2.2 x .8
for c in range(6):
    n = 3 if c % 2 else 2
    for i in range(n):
        if c == 5 and i != 0 or c == 4 and i == 2:
            continue
        w = 1.6 / n
        p.box(((i + 0.5) * w - 0.8, (c + 0.5) * 0.366, 0.02 * ((i + c) % 3 - 1)), (w * 0.97, 0.36, 0.72 + 0.07 * ((i * 2 + c) % 3)), 0.04)
p.unit(1.6, 2.2, 0.8).finish('ruin_wall')
p = Part()  # fluted column, unit radius and height
rings = []
for r, y in ((0.92, 0.07), (0.9, 0.35), (0.86, 0.7), (0.82, 0.96), (0.7, 1.0)):
    rings.append([(math.sin(i / 24 * TAU) * r * (1 if i % 2 else 0.9), y, math.cos(i / 24 * TAU) * r * (1 if i % 2 else 0.9)) for i in range(24)])
p.loft(rings)
p.lathe([(1.25, 0), (1.25, 0.035), (1.1, 0.045), (1.12, 0.07), (0.95, 0.085)], 16)
p.finish('ruin_column')
p = Part()
p.box((0, 0.7, 0), (1.05, 0.6, 1.05), 0.03)
p.box((0, 0.2, 0), (0.86, 0.4, 0.86), 0.03, taper=(1.15, 1.15))
p.finish('ruin_capital')

for k in range(3):  # boulders, about unit radius: lumpy, then sliced flat in places
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
    for v in bm.verts:
        v.co *= 1.02 + noise.noise(v.co * 1.1 + V((k * 9.1, 2.0, k * 4.7))) * 0.5
        for j in range(7):
            n = V((math.sin(j * 2.4 + k), math.cos(j * 1.7 + k * 2) * 0.8, math.cos(j * 2.4 + k * 1.3))).normalized()
            over = v.co.dot(n) - (0.74 + 0.05 * (j % 3))
            if over > 0:
                v.co -= n * over
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(9), verts=bm.verts, edges=bm.edges)
    Part().merge(bm).finish(f'rock{k}', 1)

# ================================================================ landmarks

p = Part()  # Nexus spire: the five tiers of realm.ts, ribbed
y = 0
for r1, r2, h in ((6, 7, 3), (4.5, 5.5, 6), (3, 4, 10), (1.8, 2.6, 14), (0.8, 1.6, 10)):
    p.lathe([(r2, y), (r2 * 0.985, y + h * 0.05), (r1, y + h - 0.8), (r1, y + h - 0.12), (r1 * 0.9, y + h)], 8, phase=PI / 8)
    for i, a in spin(8, 0.5):  # buttress fins on every corner
        o = max(0.35, r1 * 0.12)
        s, c = math.sin(a), math.cos(a)
        t = V((c, 0, -s)) * max(0.12, r1 * 0.045)
        pts = [V((s * r, yy, c * r)) for r, yy in ((r2 - 0.3, y), (r2 + o * 1.5, y), (r1 + o, y + h * 0.75), (r1 + o * 0.4, y + h + min(1.6, h * 0.14)), (r1 - 0.3, y + h))]
        p.loft([[q + t for q in pts], [q - t for q in pts]])
    y += h
p.finish('spire', 25)
p = Part()  # crown and corners for a city block, unit
for x in SIDES:
    for z in SIDES:
        p.box((x * 0.49, 0.51, z * 0.49), (0.06, 1.02, 0.06), 0.004)
    p.box((x * 0.49, 1.0, 0), (0.06, 0.05, 1.0), 0.004)
    p.box((0, 1.0, x * 0.49), (1.0, 0.05, 0.06), 0.004)
    p.box((x * 0.505, 0.5, 0), (0.02, 1.0, 0.05), 0)
p.box((0, 1.03, 0), (0.62, 0.09, 0.62), 0.01, taper=(0.85, 0.85))
p.box((0.12, 1.1, -0.1), (0.2, 0.08, 0.24), 0.005)
p.box((-0.18, 1.16, 0.12), (0.025, 0.3, 0.025), taper=(0.2, 0.2))
p.finish('city_trim')
p = Part()  # basalt column, unit
p.lathe([(1.0, 0), (0.98, 0.3), (1.02, 0.31), (1.0, 0.66), (0.95, 0.67), (0.96, 0.985), (0.88, 1.0)], 6)
p.finish('basalt', 20)
p = Part()  # crystal: the size of the old stretched octahedron
p.lathe([(0.0, -0.45), (0.2, -0.3), (0.34, 0.5), (0.36, 1.55), (0.22, 2.1), (0.0, 2.65)], 6, squash=(1, 0.85))
p.lathe([(0.0, -0.4), (0.14, -0.2), (0.17, 0.75), (0.0, 1.25)], 5, (0.3, 0, 0.12), rot=(0.1, 0, -0.32))
p.lathe([(0.0, -0.4), (0.12, -0.2), (0.14, 0.45), (0.0, 0.85)], 5, (-0.26, 0, -0.15), rot=(-0.15, 0, 0.38))
p.finish('crystal', 1)
p = Part()  # rune monolith, .9 x 2.6 x .4
p.extrude([(-0.45, -1.2), (-0.36, -1.3), (0.36, -1.3), (0.45, -1.2), (0.42, 0.9), (0.2, 1.32), (0, 1.4), (-0.2, 1.32), (-0.42, 0.9)], 0.39, None, 0.03)
for s in SIDES:
    p.box((s * 0.33, -0.1, 0), (0.07, 1.9, 0.46), 0.015)
p.box((0, -1.2, 0), (1.05, 0.2, 0.54), 0.03)
p.finish('monolith')
p = Part()  # foundry, unit; modelled 10 x 8 x 7. The lit vent runs across the front at y .6
p.box((0, 4, 0), (10, 8, 7), 0.12)
for x in SIDES:
    for z in SIDES:
        p.box((x * 4.9, 4.1, z * 3.4), (0.7, 8.2, 0.7), 0.08)
    p.box((x * 5.0, 7.9, 0), (0.5, 0.5, 7.2), 0.06)
    p.box((0, 7.9, x * 3.5), (10.2, 0.5, 0.5), 0.06)
    p.box((x * 5.02, 2.6, 0), (0.3, 0.35, 6.6), 0.04)
    for z in (-1.7, 0, 1.7):
        p.box((x * 5.02, 4, z), (0.26, 7.6, 0.4), 0.04)
    for k in (-3, -1.5, 1.5, 3):
        p.box((k, 1.9, x * 3.52), (0.4, 3.8, 0.28), 0.04)
    p.box((0, 3.9, x * 3.52), (9.4, 0.35, 0.3), 0.04)
p.box((0, 1.4, 3.55), (2.2, 2.8, 0.25), 0.06)
for i in range(6):
    p.box((0, 0.35 + i * 0.45, 3.68), (1.9, 0.08, 0.1))
p.tube([(4.0, 0, 3.75), (4.0, 6.4, 3.75), (4.0, 7.2, 3.4), (4.0, 8.6, 2.6)], 0.22, 8)
p.unit(10, 8, 7).finish('foundry')
p = Part()  # smokestack, unit radius (at the foot) and height
p.lathe([(1.12, 0), (1.12, 0.04), (0.98, 0.06), (0.84, 0.9), (0.96, 0.92), (0.96, 0.985), (0.78, 1.0), (0.66, 0.97)], 12)
for y in (0.25, 0.45, 0.65):
    r = 0.98 - (y - 0.06) * 0.166
    p.lathe([(r - 0.02, y - 0.012), (r + 0.07, y - 0.01), (r + 0.07, y + 0.01), (r - 0.02, y + 0.012)], 12)
p.finish('smokestack')
p = Part()  # gear, unit radius, lying in the xy plane
p.torus(1.0, 0.13, nu=36, nv=4)
p.torus(0.88, 0.09, nu=36, nv=6)
for i, a in spin(14):
    p.box((math.cos(a) * 1.17, math.sin(a) * 1.17, 0), (0.24, 0.24, 0.26), 0.02, (0, 0, a), (0.75, 1))
for i, a in spin(6):
    p.box((math.cos(a) * 0.56, math.sin(a) * 0.56, 0), (0.62, 0.15, 0.12), 0.02, (0, 0, a))
p.lathe([(0.24, -0.17), (0.36, -0.15), (0.36, 0.15), (0.24, 0.17)], 14, axis='z')
p.finish('gear')
p = Part()  # lattice pylon, 7 m, centred like the cylinder it replaces
for x in SIDES:
    for z in SIDES:
        p.tube([(x * 0.42, -3.5, z * 0.42), (x * 0.1, 3.2, z * 0.1)], [0.05, 0.035], 4)
for c in range(6):
    y0, y1 = -3.4 + c * 1.1, -2.3 + c * 1.1
    a, b = 0.42 - 0.32 * (y0 + 3.5) / 6.7, 0.42 - 0.32 * (y1 + 3.5) / 6.7
    for s in SIDES:
        d = 1 if c % 2 else -1
        p.tube([(-d * a, y0, s * a), (d * b, y1, s * b)], 0.022, 3)
        p.tube([(s * a, y0, d * a), (s * b, y1, -d * b)], 0.022, 3)
for y in (2.2, 2.7):
    p.box((0, y, 0), (1.1, 0.07, 0.07), 0.01)
    p.box((0, y, 0), (0.07, 0.07, 1.1), 0.01)
p.lathe([(0.12, 3.15), (0.2, 3.2), (0.1, 3.32), (0.18, 3.38), (0.08, 3.5)], 8)
p.finish('pylon')
p = Part()  # obsidian blade, centred unit block
p.raw([(-0.5, -0.5, -0.38), (0.42, -0.5, -0.5), (0.5, -0.5, 0.34), (-0.36, -0.5, 0.5), (-0.44, 0.12, -0.3), (0.36, 0.3, -0.4), (0.4, 0.02, 0.32), (-0.34, 0.24, 0.42), (-0.12, 0.5, 0.0), (0.1, 0.42, -0.1)],
      [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0), (4, 8, 9, 5), (5, 9, 6), (6, 9, 8, 7), (7, 8, 4)])
p.finish('obsidian', 1)
p = Part()  # planted stone sword: point underground, blade to y 12
p.loft([[(-w, y, 0), (-w * 0.25, y, t), (w * 0.25, y, t), (w, y, 0), (w * 0.25, y, -t), (-w * 0.25, y, -t)] for y, w, t in ((-2, 0.02, 0.02), (0, 0.72, 0.2), (4, 0.7, 0.2), (12, 0.86, 0.24))])
p.box((0, 12.4, 0), (3.2, 0.9, 0.95), 0.12)
for s in SIDES:
    p.tube([(s * 1.4, 12.4, 0), (s * 2.3, 12.35, 0), (s * 2.8, 11.7, 0)], [0.42, 0.36, 0.2], 6)
p.lathe([(0.36, 12.7)] + [(0.33 + (0.07 if i % 2 else 0), 12.9 + i * 0.24) for i in range(12)] + [(0.36, 15.6), (0.62, 15.75), (0.7, 16.05), (0.5, 16.4), (0.0, 16.6)], 8)
p.octa((0, 12.4, 0), (0.42, 0.42, 0.62))
p.finish('stone_sword')
p = Part()  # mirror monolith, centred unit block (x is the thin side)
p.extrude([(-0.5, -0.5), (0.5, -0.5), (0.5, 0.26), (0.3, 0.42), (0, 0.5), (-0.3, 0.42), (-0.5, 0.26)], 1.0, Matrix.Rotation(PI / 2, 4, 'Y'))
p.finish('mirror', 20)
p = Part()  # tuning fork, 14 m
p.lathe([(1.5, 0), (1.5, 0.35), (1.1, 0.6), (0.62, 1.4), (0.6, 3.2), (0.9, 3.7)], 8, phase=PI / 8)
p.tube([(0, 3.4, 0), (0, 4.1, 0)], [0.8, 0.95], 8)
p.tube([(-1.75, 14, 0), (-1.75, 10, 0), (-1.75, 6.2, 0), (-1.5, 5.0, 0), (-0.85, 4.3, 0), (0, 4.1, 0), (0.85, 4.3, 0), (1.5, 5.0, 0), (1.75, 6.2, 0), (1.75, 10, 0), (1.75, 14, 0)], [0.42, 0.46, 0.55, 0.62, 0.66, 0.68, 0.66, 0.62, 0.55, 0.46, 0.42], 8)
for s in SIDES:
    p.lathe([(0.4, 13.9), (0.6, 14.0), (0.6, 14.2), (0.0, 14.5)], 8, (s * 1.75, 0, 0))
p.finish('tuning_fork')


def limbs(q, a, base, reach, rise, r, n=7):
    c, s = math.cos(a), math.sin(a)
    q.tube([base, (base[0] + c * reach * 0.35, base[1] + rise * 0.5, base[2] + s * reach * 0.35), (base[0] + c * reach, base[1] + rise, base[2] + s * reach)], [r, r * 0.7, r * 0.3], n)


p = Part()  # great spirit tree
p.shell([(-1, 4.6, 4.4), (1.5, 3.4, 3.2), (5, 2.6, 2.5, 0.3, 0.1), (11, 2.1, 2.1, -0.3, 0.3), (17, 1.8, 1.8, 0.2, 0), (22, 1.7, 1.6, 0.4, -0.2), (26, 1.0, 1.0, 0.2, -0.3)], 11)
for i, a in spin(8):  # roots
    c, s = math.cos(a), math.sin(a)
    p.tube([(c * 1.8, 4.6, s * 1.8), (c * 3.6, 2.4, s * 3.6), (c * 6.0, 1.2, s * 6.0), (c * 8.4 - s, -0.4, s * 8.4 + c)], [1.0, 1.05, 0.75, 0.2], 7)
for i, a in spin(6, 0.3):
    limbs(p, a, (0.2, 15 + i * 1.3, 0), 7.5, 9, 0.95)
p.finish('spirit_trunk', 50)
p = Part()
for i, (x, y, z, s) in enumerate(((0, 31, 0, 9.5), (7.5, 26.5, 3, 6.6), (-7.5, 27, -2, 7), (2, 32, -6.5, 6), (-3, 25.5, 7.5, 6), (6, 30, -4, 5), (-6, 32, 4, 5.2))):
    p.ball((x, y, z), (s, s * 0.78, s), 2, rough=0.42, seed=i)
p.finish('spirit_crown', 1)
p = Part()  # ordinary tree: same height as the old one so it sways alike
p.shell([(-0.1, 0.42, 0.42), (0.35, 0.27, 0.27), (1.6, 0.22, 0.22, 0.05, 0.02), (3.0, 0.18, 0.18, -0.03, 0.03), (4.3, 0.07, 0.07)], 7)
for i, a in spin(4):
    c, s = math.cos(a), math.sin(a)
    p.tube([(c * 0.12, 0.55, s * 0.12), (c * 0.45, 0.1, s * 0.45), (c * 0.75, -0.15, s * 0.75)], [0.15, 0.13, 0.03], 4)
for a, y, reach, rise in ((0.2, 2.4, 1.1, 1.4), (2.4, 2.7, 1.0, 1.3), (4.3, 2.2, 0.9, 1.6)):
    limbs(p, a, (0, y, 0), reach, rise, 0.11, 5)
p.finish('tree_trunk', 50)
p = Part()
for i, (x, y, z, s) in enumerate(((0, 4.75, 0, 1.75), (1.25, 4.0, 0.35, 1.25), (-1.05, 4.15, -0.6, 1.25), (-0.3, 3.95, 1.15, 1.05))):
    p.ball((x, y, z), (s, s * 0.86, s), 2 if i == 0 else 1, rough=0.5, seed=i + 10)
p.finish('tree_crown', 1)
p = Part()  # one carved head of a totem, base at y 0
p.box((0, 0.65, 0), (1.05, 1.26, 1.05), 0.1)
p.box((0, 1.05, 0.5), (0.86, 0.16, 0.22), 0.03)
p.box((0, 0.72, 0.56), (0.2, 0.44, 0.26), 0.04, taper=(0.5, 0.4))
p.box((0, 0.3, 0.52), (0.66, 0.24, 0.14), 0.03)
for i in range(4):
    p.tube([(-0.24 + i * 0.16, 0.4, 0.6), (-0.24 + i * 0.16, 0.24, 0.62)], [0.055, 0.005], 4)
for s in SIDES:
    p.tube([(s * 0.5, 0.75, 0), (s * 0.8, 0.95, -0.02), (s * 1.05, 1.35, -0.08)], [0.2, 0.16, 0.01], 5, 0.5)
    p.tube([(s * 0.5, 0.5, 0), (s * 0.74, 0.55, -0.02), (s * 0.95, 0.8, -0.06)], [0.16, 0.12, 0.01], 5, 0.5)
p.finish('totem')
p = Part()
p.lathe([(0.25, -0.02), (0.92, -0.1), (1.0, 0.02), (0.92, 0.36), (0.66, 0.7), (0.3, 0.93), (0, 1.0)], 12)
for i, (a, t, r) in enumerate(((0.3, 0.6, 0.14), (1.7, 0.9, 0.12), (2.9, 0.5, 0.15), (4.2, 0.85, 0.13), (5.4, 0.55, 0.11))):
    p.ball((math.sin(a) * math.cos(t) * 0.98, math.sin(t) * 0.95, math.cos(a) * math.cos(t) * 0.98), r, 1)
p.finish('mushroom_cap', 50)
p = Part()  # shrine platform: two hexagonal steps, y -.6 to .2
p.lathe([(7.6, -0.6), (7.6, -0.18), (7.5, -0.12), (7.0, -0.12), (7.0, 0.14), (6.93, 0.2)], 6)
for i, a in spin(6):
    p.lathe([(0.75, -0.6), (0.75, 0.28), (0.62, 0.4)], 6, (math.sin(a) * 7.0, 0, math.cos(a) * 7.0))
p.finish('shrine_base')
p = Part()  # shrine pillar, unit; plain under its glowing cap (y above .85)
p.box((0, 0.5, 0), (0.92, 1.0, 0.92), 0.05)
p.box((0, 0.05, 0), (1.5, 0.1, 1.5), 0.02)
p.box((0, 0.13, 0), (1.22, 0.06, 1.22), 0.015)
for s in SIDES:
    p.box((s * 0.46, 0.48, 0), (0.1, 0.6, 0.4), 0.012)
    p.box((0, 0.48, s * 0.46), (0.4, 0.6, 0.1), 0.012)
p.box((0, 1.02, 0), (1.25, 0.05, 1.25), 0.01)
p.box((0, 1.08, 0), (0.9, 0.09, 0.9), 0, taper=(0.1, 0.1))
p.finish('shrine_pillar')
p = Part()  # portal ring, centred at y 4.2, in the xy plane
p.torus(3.6, 0.26, (0, 4.2, 0), nu=40, nv=8)
p.torus(3.92, 0.12, (0, 4.2, 0), nu=40, nv=4)
for i, a in spin(8, 0.5):
    p.box((math.cos(a) * 3.72, 4.2 + math.sin(a) * 3.72, 0), (0.95, 0.75, 0.8), 0.08, (0, 0, a), (0.85, 0.8))
    p.box((math.cos(a) * 4.25, 4.2 + math.sin(a) * 4.25, 0), (0.4, 0.32, 0.4), 0.05, (0, 0, a))
for s in SIDES:  # buttresses down to the platform
    p.tube([(s * 4.4, 0.3, 0), (s * 4.45, 2.4, 0), (s * 3.85, 4.2, 0)], [0.62, 0.42, 0.3], 6)
    p.tube([(s * 4.45, 2.2, 0), (s * 5.0, 3.6, 0), (s * 4.95, 5.2, 0)], [0.36, 0.24, 0.01], 5)
p.finish('gate_ring')
p = Part()  # its platform: y -.2 to .4
p.lathe([(5.0, -0.2), (5.0, 0.08), (4.92, 0.14), (4.6, 0.14), (4.6, 0.34), (4.52, 0.4)], 8, phase=PI / 8)
for i, a in spin(8):
    p.box((math.sin(a) * 4.45, 0.2, math.cos(a) * 4.45), (1.3, 0.5, 0.5), 0.05, (0, a, 0))
p.finish('gate_base')

# ============================================================== camps and lairs

p = Part()  # a hide tent, 3.6 wide, 4 deep, open toward +z
for s in SIDES:
    p.loft([[(s * 0.05, 2.55 - k * 0.12, z), (s * (1.0 - k * 0.04), 1.2 - k * 0.1, z), (s * 1.85, -0.05, z), (s * 1.78, -0.05, z), (s * (0.93 - k * 0.04), 1.17 - k * 0.1, z), (s * -0.02, 2.48 - k * 0.12, z)] for k, z in enumerate((-2.0, -0.9, 0.2, 1.2, 1.95))])
p.loft([[(-1.72, -0.05, z), (1.72, -0.05, z), (0.95, 1.12, z), (0, 2.45, z), (-0.95, 1.12, z)] for z in (-1.93, -1.87)])
for s in SIDES:  # the flap, tied back
    p.loft([[(s * 0.95, 1.1, 1.93), (s * 1.02, 1.1, 1.95), (s * 0.7, 1.25, 2.05)], [(s * 1.72, 0.0, 1.95), (s * 1.8, 0.0, 1.98), (s * 1.3, 0.0, 2.2)]])
p.finish('camp_tent', 40)
p = Part()  # its poles, crossed at the top
for z in (-1.98, 1.98):
    for s in SIDES:
        p.tube([(s * 1.95, -0.2, z), (s * -0.3, 2.95, z)], [0.055, 0.04], 6)
p.tube([(0, 2.55, -2.2), (0, 2.1, 2.2)], [0.05, 0.05], 6)
p.finish('camp_poles')
p = Part()  # four metres of palisade along x, points up
for i in range(11):
    x = -1.9 + i * 0.38
    h = 2.1 + (i * 53 % 7) * 0.09
    lean = ((i * 31 % 5) - 2) * 0.02
    p.lathe([(0.19, -0.6), (0.17, h - 0.4), (0.0, h)], 7, (x, 0, (i % 2) * 0.06), rot=(lean, 0, lean))
for y in (0.6, 1.4):
    p.tube([(-2.05, y, -0.2), (2.05, y + 0.05, -0.2)], [0.07, 0.06], 6)
p.finish('camp_palisade')
p = Part()  # an iron-bound chest, the lid up
p.box((0, 0.26, 0), (0.95, 0.52, 0.58), 0.02)
q = Part()
q.lathe([(0.29, -0.475), (0.3, -0.45), (0.3, 0.45), (0.29, 0.475)], 14, axis='x')
p.merge(q.bm, place((0, 0.66, -0.36), (-1.9, 0, 0), (1, 1, 0.9)))
for x in (-0.36, 0.36):
    p.box((x, 0.27, 0), (0.09, 0.56, 0.63), 0.01)
p.box((0, 0.42, 0.3), (0.16, 0.2, 0.05), 0.01)
p.finish('camp_chest')
p = Part()  # coins and cups heaped in it
p.ball((0, 0.5, 0), (0.42, 0.17, 0.24), 3, rough=0.25, seed=4)
for i in range(16):
    a = i * 2.399
    r = 0.09 + (i % 6) * 0.055
    p.lathe([(0.05, 0), (0.05, 0.014)], 8, (math.cos(a) * r * 1.3, 0.66 - r * 0.35, math.sin(a) * r * 0.75), rot=(a, i, 0.5))
p.lathe([(0.05, 0), (0.02, 0.03), (0.02, 0.1), (0.075, 0.2), (0.07, 0.21), (0.0, 0.12)], 10, (0.2, 0.6, 0.05), rot=(0.4, 0, -0.6))
p.finish('camp_gold')
p = Part()  # a pole with a crossbar for a banner, skulls on a string
p.tube([(0, -0.5, 0), (0, 4.6, 0)], [0.08, 0.055], 7)
p.tube([(-0.75, 4.1, 0.04), (0.75, 4.1, 0.04)], [0.045, 0.045], 6)
p.lathe([(0.0, 4.6), (0.1, 4.66), (0.06, 4.8), (0.0, 5.05)], 6)
for k, x in enumerate((-0.62, 0.62)):
    p.ball((x, 3.72, 0.06), (0.12, 0.14, 0.14), 2, rough=0.12, seed=k)
    p.box((x, 3.58, 0.12), (0.12, 0.08, 0.1), 0.02)
p.finish('camp_pole')
p = Part()  # a ragged banner, 1.3 by 2, from y 4.05
top, bottom = 4.05, 2.0
cols = 7
front = [[(-0.62 + 1.24 * i / (cols - 1), y, 0.1 + math.sin(i * 1.3 + y * 1.7) * 0.05) for i in range(cols)] for y in (top, 3.4, 2.75, 2.3)]
front.append([(-0.62 + 1.24 * i / (cols - 1), bottom + (0.32 if i % 2 else 0.0) + i * 0.02, 0.1 + math.sin(i * 1.3 + 3) * 0.05) for i in range(cols)])
p.loft([f + [(x, y, z - 0.015) for x, y, z in reversed(f)] for f in front])
p.finish('camp_banner', 60)
p = Part()  # a cage of lashed poles
for i, a in spin(12):
    p.tube([(math.cos(a) * 0.8, 0, math.sin(a) * 0.8), (math.cos(a) * 0.8, 1.7, math.sin(a) * 0.8), (math.cos(a) * 0.1, 2.15, math.sin(a) * 0.1)], [0.04, 0.035, 0.03], 5)
for y in (0.08, 0.95, 1.7):
    p.torus(0.8, 0.045, (0, y, 0), (PI / 2, 0, 0), 20, 5)
p.finish('camp_cage')
p = Part()  # an obelisk of Hollow glass, broken at the top, 5 tall
p.raw([(-0.8, -0.4, -0.7), (0.8, -0.4, -0.75), (0.75, -0.4, 0.8), (-0.85, -0.4, 0.7), (-0.45, 3.6, -0.35), (0.35, 4.3, -0.4), (0.5, 3.2, 0.4), (-0.35, 4.9, 0.3)], [(0, 1, 2, 3), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 7), (5, 6, 7)])
for i, a in spin(5, 0.3):
    c, s = math.cos(a), math.sin(a)
    p.tube([(c * 0.7, -0.3, s * 0.7), (c * 1.35, 0.7, s * 1.35), (c * 1.5, 1.5 + i % 3 * 0.5, s * 1.5)], [0.3, 0.18, 0.003], 4)
p.finish('hollow_obelisk', 1)
p = Part()  # two ribs of glass meeting overhead, 6 across
for s in SIDES:
    p.tube([(s * 2.7, -2.6, 0), (s * 3.0, -0.5, 0), (s * 3.3, 1.8, 0.1), (s * 2.3, 4.0, 0), (s * 0.35, 5.3, -0.1)], [0.55, 0.55, 0.45, 0.33, 0.004], 5)
    for k, (x, y) in enumerate(((3.35, 1.4), (3.0, 3.1), (1.7, 4.6))):
        p.tube([(s * x, y, 0), (s * (x + 0.7 - k * 0.15), y + 0.7, 0.1)], [0.22, 0.003], 4)
p.finish('hollow_arch', 1)
p = Part()  # a standing stone: a broad slab, split aslant at the top, 3.4 tall
RINGS = [[(-0.98, -0.8, -0.34), (0.9, -0.8, -0.42), (1.02, -0.8, 0.3), (-0.86, -0.8, 0.4)], [(-0.92, 1.1, -0.36), (0.98, 1.0, -0.33), (0.9, 1.15, 0.34), (-1.0, 1.0, 0.31)], [(-0.7, 2.35, -0.27), (0.84, 2.2, -0.3), (0.88, 2.0, 0.24), (-0.78, 2.45, 0.28)], [(-0.52, 3.4, -0.16), (0.7, 2.62, -0.2), (0.74, 2.5, 0.16), (-0.6, 3.2, 0.2)]]
p.raw([v for r in RINGS for v in r], [(0, 1, 2, 3), (12, 13, 14, 15)] + [(4 * r + k, 4 * r + (k + 1) % 4, 4 * r + 4 + (k + 1) % 4, 4 * r + 4 + k) for r in range(3) for k in range(4)])
p.raw([(0.62, -0.5, 0.1), (1.6, -0.5, 0.2), (1.35, -0.5, 0.85), (0.6, -0.5, 0.8), (0.8, 0.5, 0.25), (1.3, 0.24, 0.4), (0.9, 0.3, 0.7)], [(0, 1, 2, 3), (0, 1, 5, 4), (1, 2, 5), (2, 3, 6), (2, 6, 5), (3, 0, 4, 6), (4, 5, 6)])
p.finish('standing_stone', 1)

# =============================================================== the wide land
# Trees are drawn by the thousand and houses by the hundred, so these stay lean.
group = 'land'


def horse(q):
    q.ball((0, 1.18, -0.02), (0.27, 0.31, 0.62), 2)
    q.ball((0, 1.2, -0.5), (0.27, 0.32, 0.3), 2)
    q.ball((0, 1.17, 0.45), (0.24, 0.32, 0.28), 2)
    q.tube([(0, 1.28, 0.5), (0, 1.55, 0.76), (0, 1.82, 0.92)], [0.22, 0.155, 0.115], 8, 0.75)
    q.tube([(0, 1.88, 0.86), (0, 1.8, 1.06), (0, 1.62, 1.33)], [0.12, 0.125, 0.07], 8, 0.8)
    for s in SIDES:
        q.tube([(s * 0.06, 1.9, 0.85), (s * 0.075, 2.05, 0.84)], [0.045, 0.008], 5)
        q.ball((s * 0.15, 1.02, -0.55), (0.13, 0.27, 0.18), 1)
        q.ball((s * 0.14, 1.0, 0.48), (0.11, 0.24, 0.14), 1)


p = Part()
p.organic(horse, 0.055, 900)
p.finish('horse_body', 60)
p = Part()  # mane, tail and tack in one darker piece
for i in range(8):
    t = i / 7
    p.box((0, 1.5 + t * 0.44, 0.52 + t * 0.32), (0.05, 0.2, 0.13), 0, (0.9 - t * 0.3, 0, 0))
p.tube([(0, 1.36, -0.76), (0, 1.3, -0.95), (0, 0.98, -1.04), (0, 0.62, -1.0)], [0.05, 0.085, 0.1, 0.02], 6)
p.box((0, 1.52, -0.04), (0.44, 0.07, 0.52), 0.03)
p.box((0, 1.6, -0.27), (0.36, 0.14, 0.07), 0.03)
p.box((0, 1.59, 0.19), (0.12, 0.13, 0.08), 0.03)
for s in SIDES:
    p.box((s * 0.285, 1.26, -0.02), (0.03, 0.52, 0.44), 0.012, (0, 0, s * 0.12))
    p.tube([(s * 0.12, 1.68, 1.2), (s * 0.17, 1.62, 0.7), (s * 0.13, 1.62, 0.25)], 0.013, 4)
p.finish('horse_tack')
p = Part()  # one leg, hinged at y 0, hoof at -1.02
p.tube([(0, 0.06, 0), (0, -0.26, 0.02), (0, -0.48, -0.01), (0, -0.82, 0.0), (0, -0.92, 0.03)], [0.115, 0.085, 0.06, 0.042, 0.055], 6)
p.lathe([(0.062, -0.92), (0.085, -1.02), (0.0, -1.02)], 7, (0, 0, 0.035))
p.finish('horse_leg', 60)

p = Part()  # a coaster's hull, 9 m, waterline at y 0, bow at +z
rings = []
for z, w, keel, rail in ((-4.3, 0.75, 0.25, 1.75), (-3.6, 1.15, -0.3, 1.5), (-2, 1.5, -0.6, 1.1), (0, 1.6, -0.65, 0.98), (2, 1.4, -0.6, 1.1), (3.4, 0.85, -0.35, 1.4), (4.6, 0.08, 0.5, 1.95)):
    rings.append([(-w, rail, z), (-w * 0.92, rail * 0.35, z), (-w * 0.5, keel * 0.75, z), (0, keel, z), (w * 0.5, keel * 0.75, z), (w * 0.92, rail * 0.35, z), (w, rail, z), (w * 0.82, rail - 0.02, z), (w * 0.8, 0.5, z), (-w * 0.8, 0.5, z), (-w * 0.82, rail - 0.02, z)])
p.loft(rings)
p.finish('boat_hull', 40)
p = Part()  # deck, mast, spars, rudder
p.box((0, 0.55, -0.1), (2.3, 0.08, 6.4), 0.01)
p.tube([(0, 0.4, 0.5), (0, 7.4, 0.35)], [0.13, 0.06], 7)
p.tube([(-2.5, 6.0, 0.55), (0, 6.15, 0.55), (2.5, 6.0, 0.55)], [0.04, 0.075, 0.04], 6)
p.tube([(-2.2, 1.95, 0.6), (2.2, 1.95, 0.6)], 0.05, 6)
p.tube([(0, 1.6, 4.3), (0, 2.5, 6.1)], [0.08, 0.04], 6)
p.box((0, 0.3, -4.5), (0.08, 1.7, 0.5), 0.02)
for s in SIDES:
    p.tube([(s * 1.45, 1.1, -0.2), (0, 6.6, 0.38)], 0.02, 3)
    p.tube([(s * 1.4, 1.1, 0.9), (0, 6.6, 0.38)], 0.02, 3)
p.box((0, 0.95, -2.7), (1.5, 0.75, 1.5), 0.05)
p.finish('boat_rig')
p = Part()  # a square sail full of wind, and a jib
cols, rows = 6, 6
vs, fs = [], []
for j in range(rows + 1):
    for i in range(cols + 1):
        u, v = i / cols * 2 - 1, j / rows
        vs.append((u * (2.1 + 0.25 * v), 2.05 + v * 3.95, 0.62 + (1 - u * u) * math.sin(v * PI) * 0.95 + 0.1))
for j in range(rows):
    for i in range(cols):
        a = j * (cols + 1) + i
        fs.append((a, a + 1, a + cols + 2, a + cols + 1))
back = len(vs)
vs += [(x, y, z - 0.03) for x, y, z in vs]
fs += [tuple(back + k for k in reversed(f)) for f in fs]
p.raw(vs, fs)
p.extrude([(0.9, 1.9), (5.6, 2.4), (0.3, 6.3)], 0.03, Matrix.Rotation(-PI / 2, 4, 'Y'))
p.finish('boat_sail', 60)

p = Part()
p.lathe([(0.3, -0.6), (0.24, 0.6), (0.1, 6.5)], 5)
p.finish('pine_trunk')
p = Part()  # conifer, 9 m
for i, (y, r, h) in enumerate(((1.5, 2.1, 2.9), (3.5, 1.65, 2.6), (5.3, 1.15, 2.3), (6.9, 0.7, 2.1))):
    p.lathe([(r * 0.25, y + 0.35), (r, y), (r * 0.42, y + h * 0.5), (0.0, y + h)], 7, (0, 0, 0), phase=i * 0.7)
p.finish('pine_crown', 25)
p = Part()
p.tube([(0, -0.6, 0), (0.05, 1.4, 0), (-0.05, 3.2, 0.05)], [0.42, 0.27, 0.2], 6)
p.tube([(0, 2.0, 0), (0.9, 3.4, 0.3)], [0.15, 0.08], 4)
p.finish('oak_trunk')
p = Part()  # broadleaf, 7 m
for i, (x, y, z, r) in enumerate(((0, 4.7, 0, 1.95), (1.35, 4.1, 0.5, 1.35), (-1.25, 4.0, -0.55, 1.45), (0.1, 3.9, -1.25, 1.2))):
    p.ball((x, y, z), (r, r * 0.86, r), 1, rough=0.35, seed=i + 2)
p.finish('oak_crown', 25)
p = Part()
p.tube([(0, -0.5, 0), (0.25, 1.8, 0), (0.7, 3.8, 0.1), (1.35, 5.6, 0.1)], [0.26, 0.17, 0.14, 0.13], 6)
p.finish('palm_trunk')
p = Part()
for i, a in spin(8):
    c, s = math.cos(a), math.sin(a)
    pts = [(0, 5.6), (1.0, 6.15), (2.0, 5.95), (2.75, 5.1)]
    v = []
    for k, (r, y) in enumerate(pts):
        w = (0.1, 0.42, 0.36, 0.02)[k]
        v += [(1.35 + c * r - s * w, y - 0.12, 0.1 + s * r + c * w), (1.35 + c * r, y, 0.1 + s * r), (1.35 + c * r + s * w, y - 0.12, 0.1 + s * r - c * w)]
    f = []
    for k in range(3):
        o = k * 3
        f += [(o, o + 1, o + 4, o + 3), (o + 1, o + 2, o + 5, o + 4)]
    n = len(v)
    v += [(x, y - 0.02, z) for x, y, z in v]
    f += [tuple(n + q for q in reversed(g)) for g in f]
    p.raw(v, f)
p.finish('palm_crown', 25)
p = Part()  # a burnt or bare tree, one piece
p.tube([(0, -0.5, 0), (0.1, 1.6, 0), (-0.1, 3.2, 0.1), (0.2, 4.9, 0)], [0.34, 0.22, 0.13, 0.02], 6)
for a, y, l in ((0.4, 1.7, 1.7), (2.4, 2.3, 1.5), (4.3, 2.7, 1.25), (5.6, 3.3, 0.9)):
    x, z = math.cos(a), math.sin(a)
    p.tube([(0, y, 0), (x * l * 0.6, y + l * 0.45, z * l * 0.6), (x * l, y + l * 1.05, z * l)], [0.11, 0.07, 0.01], 4)
p.finish('dead_tree')

p = Part()  # lighthouse, 24 m; the lamp hangs in the open lantern at y 21
p.lathe([(4.2, -3), (4.2, 0.5), (3.9, 0.9), (3.1, 1.2), (2.05, 18), (2.9, 18.4), (2.9, 18.8), (1.8, 18.8), (0, 18.8)], 16)
p.lathe([(2.0, 22.4), (2.1, 22.6), (0.35, 24.2), (0.0, 25)], 12)
for i, a in spin(8):
    p.tube([(math.sin(a) * 1.7, 18.7, math.cos(a) * 1.7), (math.sin(a) * 1.7, 22.5, math.cos(a) * 1.7)], 0.07, 4)
    p.tube([(math.sin(a) * 2.75, 18.7, math.cos(a) * 2.75), (math.sin(a) * 2.75, 19.8, math.cos(a) * 2.75)], 0.05, 4)
p.torus(2.75, 0.05, (0, 19.8, 0), (PI / 2, 0, 0), 24, 4)
p.box((0, 1.4, 3.1), (1.3, 2.6, 0.7), 0.05)
p.finish('lighthouse')
p = Part()  # windmill tower, 12 m; the sails turn about z at (0, 9.6, 2.6)
p.lathe([(3.1, -1), (3.0, 0), (2.0, 8.6), (2.25, 8.8), (2.2, 9.0), (1.6, 10.9), (0.6, 11.9), (0, 12.1)], 10)
p.tube([(0, 9.6, 0), (0, 9.6, 2.7)], [0.3, 0.16], 7)
p.box((0, 1.0, 2.85), (1.1, 2.1, 0.5), 0.04)
p.finish('windmill')
p = Part()
for i, a in spin(4):
    c, s = math.cos(a), math.sin(a)
    m = Matrix.Rotation(a, 4, 'Z')
    q = Part()
    q.box((2.6, 0, 0), (5.2, 0.14, 0.12))
    for k in range(5):
        q.box((1.3 + k * 0.95, 0.42, 0.03), (0.08, 0.9, 0.06))
    q.box((3.2, 0.45, 0.0), (4.0, 0.8, 0.03))
    p.merge(q.bm, m)
p.finish('windmill_sails')
p = Part()  # one bay of a stone bridge: 12 along z, 6 wide, deck top at y 0
BW = 6.0
arch = [(-6, 0), (-6, -5.0), (-4.9, -5.0)] + [(math.cos(PI - t * PI / 8) * 4.9, -5.0 + math.sin(t * PI / 8) * 3.6) for t in range(1, 8)] + [(4.9, -5.0), (6, -5.0), (6, 0)]
p.extrude(arch, BW, Matrix.Rotation(PI / 2, 4, 'Y'))
for s in SIDES:
    p.box((s * (BW / 2 - 0.2), 0.45, 0), (0.4, 0.95, 12.02), 0.04)
    p.box((s * (BW / 2 - 0.2), 0.65, 6), (0.7, 1.5, 0.7), 0.05)
    p.box((s * (BW / 2 + 0.25), -2.6, 6), (0.8, 5.2, 1.5), 0.05, taper=(0.4, 0.7))
p.box((0, -9, 6), (BW * 0.92, 8.4, 1.9), 0)
p.finish('bridge_bay')
p = Part()  # one bay of a jetty: 6 along z, 3 wide, deck top at y 0
for i in range(10):
    p.box((0, -0.06, -2.7 + i * 0.6), (3.0, 0.1, 0.54), 0.0)
for s in SIDES:
    p.box((s * 1.2, -0.22, 0), (0.2, 0.2, 6))
    p.lathe([(0.17, -8), (0.17, 0.7), (0.0, 0.75)], 6, (s * 1.45, 0, 2.6))
p.finish('jetty_bay')
p = Part()  # milestone lantern beside the road, 2.6 m; its lamp sits at y 2.3
p.box((0, 0.2, 0), (0.6, 0.6, 0.6), 0.05, taper=(0.8, 0.8))
p.box((0, 1.2, 0), (0.26, 1.7, 0.26), 0.03, taper=(0.8, 0.8))
p.box((0, 2.02, 0), (0.46, 0.08, 0.46), 0.01)
for x in SIDES:
    for z in SIDES:
        p.box((x * 0.18, 2.28, z * 0.18), (0.05, 0.5, 0.05))
p.box((0, 2.62, 0), (0.6, 0.24, 0.6), 0, taper=(0.1, 0.1))
p.finish('waystone')

# =================================================================== export

os.makedirs(OUT, exist_ok=True)
for g, obs in GROUPS.items():
    if ONLY and g != ONLY:
        continue
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{g}.glb', export_format='GLB', use_selection=True, export_materials='NONE', export_texcoords=False, export_animations=False, export_yup=True)
    print(f'KIT {g}: {len(obs)} parts, {sum(len(o.data.polygons) for o in obs)} triangles')
    for o in obs:
        d = o.dimensions
        print(f'  {o.name:18} {len(o.data.polygons):5} tris  {d.x:.2f} x {d.z:.2f} x {d.y:.2f}')

if PREVIEW:  # a contact sheet per group: every part scaled to the same cell
    os.makedirs(PREVIEW, exist_ok=True)
    scn = bpy.context.scene
    scn.render.engine = 'BLENDER_WORKBENCH'
    scn.display.shading.light = 'STUDIO'
    scn.display.shading.show_cavity = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scn.collection.objects.link(cam)
    scn.camera = cam
    cam.data.type = 'ORTHO'
    for g, obs in GROUPS.items():
        if ONLY and g != ONLY:
            continue
        cols = 9
        rows = math.ceil(len(obs) / cols)
        for other in bpy.data.objects:
            other.hide_render = other not in obs
        turn = Euler((math.radians(-18), 0, math.radians(35))).to_matrix().to_4x4()
        for i, o in enumerate(obs):
            pts = [V(c) for c in o.bound_box]
            lo = V([min(q[k] for q in pts) for k in range(3)])
            hi = V([max(q[k] for q in pts) for k in range(3)])
            s = 1.55 / max((hi - lo).length, 1e-6)
            o.matrix_world = Matrix.Translation(((i % cols) * 1.5, 0, -(i // cols) * 1.5)) @ Euler((math.radians(18), 0, 0)).to_matrix().to_4x4() @ Euler((0, 0, math.radians(-35))).to_matrix().to_4x4() @ Matrix.Scale(s, 4) @ Matrix.Translation(-(lo + hi) / 2)
        cam.location = ((cols - 1) * 0.75, -40, -(rows - 1) * 0.75)
        cam.rotation_euler = (PI / 2, 0, 0)
        cam.data.ortho_scale = max(cols, rows) * 1.5
        scn.render.resolution_x, scn.render.resolution_y = cols * 170, rows * 170
        scn.render.filepath = f'{PREVIEW}/{g}.png'
        bpy.ops.render.render(write_still=True)
