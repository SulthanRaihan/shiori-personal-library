# Aset 3D gaya clay untuk Shiori (warna dari ikon: putih, pink, periwinkle, kuning mentega).
# Jalankan:  blender -b -P scripts/clay/build-assets.py -- <folder-output-png> [nama-aset ...]
# Lalu ubah ke WebP:  scripts/clay/to-webp.sh <folder-output-png>
import bpy, bmesh, math, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/clay'
ONLY = set(argv[1:])

C = {
    'white': '#fbf7f2', 'cream': '#fff3df', 'pink': '#f39bbb', 'pink_soft': '#f8bfd2', 'peri': '#8592ec',
    'peri_soft': '#aeb6f5', 'yellow': '#f6cf6a', 'mint': '#9fdcc0', 'green': '#7cc596', 'green_dk': '#5fae7d',
    'ink': '#2b2a3a', 'soil': '#8a6a55', 'coffee': '#a0765a', 'wood': '#f0c99a', 'lilac': '#c4b2f2', 'peach': '#f9bf98',
}


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


MATS = {}


def mat(name, emit=0.0):
    key = (name, emit)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(f'{name}{emit}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb(C[name])
    b.inputs['Roughness'].default_value = 0.62
    for k in ('Subsurface Weight', 'Subsurface'):
        if k in b.inputs:
            b.inputs[k].default_value = 0.08
            break
    if 'Sheen Weight' in b.inputs:
        b.inputs['Sheen Weight'].default_value = 0.25
    if emit:
        b.inputs['Emission Color'].default_value = srgb(C[name])
        b.inputs['Emission Strength'].default_value = emit
    MATS[key] = m
    return m


def finish(o, m, bevel=0.0, sub=2, smooth=True):
    o.data.materials.append(mat(m) if isinstance(m, str) else m)
    if bevel:
        bm = o.modifiers.new('bevel', 'BEVEL')
        bm.width = bevel
        bm.segments = 4
        bm.limit_method = 'ANGLE'
    if sub:
        o.modifiers.new('sub', 'SUBSURF').levels = sub
        o.modifiers['sub'].render_levels = sub
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def sphere(loc, scale, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = scale
    return finish(o, m, sub=1)


def cyl(loc, r, depth, m, rot=(0, 0, 0), bevel=0.04, verts=48, r2=None, sub=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    return finish(bpy.context.object, m, bevel=bevel, sub=(0 if verts < 12 else 1) if sub is None else sub)


def box(loc, size, m, rot=(0, 0, 0), bevel=0.05):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bevel=bevel, sub=1)


def open_cup(loc, r, h, m, r_top=None, wall=0.07):
    """Gelas/pot terbuka: kerucut tanpa tutup atas + ketebalan."""
    bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=r, radius2=r_top or r, depth=h, location=(loc[0], loc[1], loc[2] + h / 2))
    o = bpy.context.object
    bm = bmesh.new()
    bm.from_mesh(o.data)
    top = max(bm.faces, key=lambda f: f.calc_center_median().z)
    bmesh.ops.delete(bm, geom=[top], context='FACES_ONLY')
    bm.to_mesh(o.data)
    bm.free()
    s = o.modifiers.new('solid', 'SOLIDIFY')
    s.thickness = wall
    s.offset = -1
    return finish(o, m, bevel=0.02, sub=1)


def torus(loc, R, r, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=48, minor_segments=16)
    return finish(bpy.context.object, m, sub=1)


def curve_tube(points, r, m):
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('tube', cu)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat(m))
    return o


# ───────────── objek ─────────────
def cat(ox=0, oy=0, oz=0, s=1.0):
    P = lambda x, y, z: (ox + x * s, oy + y * s, oz + z * s)
    S = lambda a, b, c: (a * s, b * s, c * s)
    sphere(P(0, 0, 0.72), S(0.78, 0.66, 0.72), 'white')  # badan
    sphere(P(0, -0.08, 1.62), S(0.92, 0.78, 0.7), 'white')  # kepala lebar seperti ikon
    for side in (-1, 1):
        cyl(P(side * 0.5, -0.02, 2.22), 0.3 * s, 0.55 * s, 'white', rot=(0, side * 0.42, 0), r2=0.04 * s, bevel=0.0, verts=32)
        cyl(P(side * 0.5, -0.15, 2.18), 0.17 * s, 0.36 * s, 'pink_soft', rot=(0.15, side * 0.42, 0), r2=0.02 * s, bevel=0.0, verts=32)
        sphere(P(side * 0.32, -0.8, 1.66), S(0.085, 0.05, 0.12), 'ink')  # mata
        sphere(P(side * 0.55, -0.7, 1.46), S(0.13, 0.04, 0.08), 'pink_soft')  # pipi
        sphere(P(side * 0.3, -0.58, 0.16), S(0.22, 0.26, 0.15), 'white')  # kaki depan
    sphere(P(0, -0.83, 1.5), S(0.06, 0.035, 0.045), 'pink')  # hidung
    # ekor melengkung naik di sisi kanan, ujungnya bulat
    curve_tube([P(0.35, 0.5, 0.2), P(0.85, 0.35, 0.3), P(1.05, 0.05, 0.7), P(0.92, -0.12, 1.08)], 0.12 * s, 'white')
    sphere(P(0.92, -0.12, 1.08), S(0.12, 0.12, 0.12), 'white')


def plant(ox=0, oy=0, oz=0):
    open_cup((ox, oy, oz), 0.48, 0.85, 'pink', r_top=0.6)
    torus((ox, oy, oz + 0.85), 0.6, 0.07, 'pink')
    cyl((ox, oy, oz + 0.72), 0.55, 0.06, 'soil', bevel=0.0)
    import random
    random.seed(4)
    for i in range(9):
        a = i / 9 * math.tau + random.uniform(-0.2, 0.2)
        tilt = random.uniform(0.35, 0.75)
        L = random.uniform(0.55, 0.85)
        x, y = math.cos(a) * 0.18, math.sin(a) * 0.18
        z = oz + 0.8 + L * math.cos(tilt) * 0.9
        sphere(
            (ox + x + math.cos(a) * L * math.sin(tilt) * 0.9, oy + y + math.sin(a) * L * math.sin(tilt) * 0.9, z),
            (0.17, 0.07, L),
            'green' if i % 2 else 'green_dk',
            rot=(0, tilt, a),
        )


def mug(ox=0, oy=0, oz=0):
    open_cup((ox, oy, oz), 0.48, 0.92, 'peri', wall=0.08)
    cyl((ox, oy, oz + 0.72), 0.385, 0.06, 'coffee', bevel=0.02, sub=0)
    torus((ox + 0.55, oy, oz + 0.47), 0.24, 0.075, 'peri', rot=(math.pi / 2, 0, 0))
    torus((ox, oy, oz + 0.2), 0.485, 0.035, 'pink_soft')  # garis hiasan
    torus((ox, oy, oz + 0.3), 0.485, 0.035, 'cream')


def lamp(ox=0, oy=0, oz=0):
    cyl((ox, oy, oz + 0.07), 0.5, 0.14, 'cream', bevel=0.05)
    cyl((ox, oy, oz + 0.75), 0.055, 1.3, 'cream', bevel=0.01, verts=32, sub=0)
    sphere((ox, oy, oz + 1.28), (0.16, 0.16, 0.16), mat('yellow', emit=4.0))
    open_cup((ox, oy, oz + 1.18), 0.62, 0.55, 'yellow', r_top=0.28, wall=0.05)
    cyl((ox, oy, oz + 1.73), 0.3, 0.04, 'yellow', bevel=0.015, sub=0)  # tutup atas kap


def book(loc, w, d, h, cover, rot_z=0.0, ribbon=None):
    """Buku tidur: papan atas, bawah & punggung berwarna, blok halaman krem sedikit masuk."""
    x, y, z = loc
    t = 0.06  # tebal papan sampul
    parts = [
        box((0, 0, h - t / 2), (w, d, t), cover, bevel=0.025),
        box((0, 0, t / 2), (w, d, t), cover, bevel=0.025),
        box((-w / 2 + t / 2, 0, h / 2), (t, d, h), cover, bevel=0.025),  # punggung di kiri
        box((0.02, -0.0, h / 2), (w - t - 0.06, d - 0.07, h - 2 * t + 0.01), 'cream', bevel=0.01),
    ]
    if ribbon:
        parts.append(box((w * 0.18, -d / 2 - 0.01, h * 0.25), (0.12, 0.03, h * 1.1), ribbon, bevel=0.01))
    e = bpy.data.objects.new('book', None)
    bpy.context.collection.objects.link(e)
    for o in parts:
        o.parent = e
    e.location = (x, y, z)
    e.rotation_euler = (0, 0, rot_z)


def books(ox=0, oy=0, oz=0):
    book((ox, oy, oz), 1.9, 1.3, 0.32, 'pink', rot_z=0.04)
    book((ox + 0.05, oy - 0.03, oz + 0.33), 1.75, 1.2, 0.3, 'peri', rot_z=-0.07, ribbon='lilac')
    book((ox - 0.05, oy + 0.02, oz + 0.64), 1.55, 1.08, 0.26, 'yellow', rot_z=0.1)


def pencils(ox=0, oy=0, oz=0):
    open_cup((ox, oy, oz), 0.42, 0.85, 'mint', wall=0.06)
    for i, (c, a, t) in enumerate([('peri', 0.4, 0.2), ('pink', 2.4, 0.24), ('yellow', 4.3, 0.14)]):
        L = 1.3 + i * 0.12
        e = bpy.data.objects.new('pencil', None)
        bpy.context.collection.objects.link(e)
        body = cyl((0, 0, L / 2), 0.075, L, c, bevel=0.01, verts=6)
        tip = cyl((0, 0, L + 0.11), 0.075, 0.22, 'wood', bevel=0.0, verts=6, r2=0.015)
        for o in (body, tip):
            o.parent = e
        e.location = (ox + math.cos(a) * 0.14, oy + math.sin(a) * 0.14, oz + 0.12)
        e.rotation_euler = (math.sin(a) * -t, math.cos(a) * t, 0)


def hero(ox=0, oy=0, oz=0):
    books(ox, oy, oz)
    cat(ox - 0.05, oy - 0.02, oz + 0.9, s=0.62)


ASSETS = {
    'cat': (lambda: cat(), 1.0),
    'plant': (lambda: plant(), 1.0),
    'mug': (lambda: mug(), 1.0),
    'lamp': (lambda: lamp(), 1.0),
    'books': (lambda: books(), 1.0),
    'pencils': (lambda: pencils(), 1.0),
    'hero': (lambda: hero(), 1.0),
}


# ───────────── panggung & render ─────────────
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = 'GPU'
    except Exception:
        pass
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 640
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = srgb('#fff6ea')
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.62


def light(name, loc, energy, size, color='#fff6ea'):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy = energy
    d.size = size
    d.color = srgb(color)[:3]
    o = bpy.data.objects.new(name, d)
    o.location = loc
    bpy.context.collection.objects.link(o)
    o.rotation_euler = (Vector((0, 0, 0.8)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def stage_and_render(name):
    bpy.context.view_layer.update()
    objs = [o for o in bpy.context.scene.objects if o.type in ('MESH', 'CURVE')]
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objs:
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        pts += [e.matrix_world @ v.co for v in me.vertices]
        e.to_mesh_clear()
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    mid = (lo + hi) / 2
    # lantai penangkap bayangan (transparan, hanya bayangannya yang terlihat)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(mid.x, mid.y, lo.z))
    bpy.context.object.is_shadow_catcher = True
    light('key', (mid.x - 2.5, mid.y - 3, hi.z + 7), 380, 3)
    light('fill', (mid.x + 6, mid.y - 5, mid.z + 1), 70, 8, '#eef0ff')
    light('rim', (mid.x + 2, mid.y + 6, hi.z + 3), 110, 4, '#ffe9f1')
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    span = max(hi.x - lo.x, (hi.z - lo.z) * math.cos(math.radians(16)) + (hi.y - lo.y) * math.sin(math.radians(16)))
    cam.ortho_scale = span * 1.12
    co = bpy.data.objects.new('cam', cam)
    bpy.context.collection.objects.link(co)
    elev = math.radians(16)
    co.location = (mid.x, mid.y - 20 * math.cos(elev), mid.z + 20 * math.sin(elev))
    co.rotation_euler = (math.pi / 2 - elev, 0, 0)
    bpy.context.scene.camera = co
    bpy.context.scene.render.filepath = f'{OUT}/{name}.png'
    bpy.ops.render.render(write_still=True)


for name, (build, _) in ASSETS.items():
    if ONLY and name not in ONLY:
        continue
    reset()
    build()
    stage_and_render(name)
    print('rendered', name)
