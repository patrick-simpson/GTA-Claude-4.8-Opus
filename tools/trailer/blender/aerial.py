# Overhead stills (shots O1.., looks 'aerial*'): what a high aerial needs on top of look.py.
#
#   sea      the game's sea sheet becomes a slab of real water: a refracting surface over an absorbing volume, with a dark
#            sea bed under it, so the beach running under the waterline goes turquoise and then deep by itself;
#            wind patches (roughness) and a long swell on the surface; the slab runs out past the horizon.
#   shore    wet sand and a broken foam line at the waterline, on every big ground mesh that dips under the sea.
#   ground   broad patchiness on those meshes (a lawn or a beach is never one colour from 700 m up).
#   camera   far clip past the hills, no depth of field tricks.
#
# build_shot.py calls apply() when the look has aerial=True.

import bpy, json, math
from mathutils import Vector
import look
from look import NB, sock, principled, linked_from, world_pos


BED = ((0.012, 0.070, 0.125, 1), (0.026, 0.115, 0.16, 1))      # the deep sea bed, mottled between these two


def glow(L):
    if L.get('sea_glow') is not None:
        return L['sea_glow']
    return (0.3 + 2.6 * math.sin(math.radians(max(0.0, L['sun_elev'])))) * (1.0 - L.get('night', 0.0)) + 0.004


def sea_level():
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.get('cls') == 'water' and json.loads(ob.get('pcj', '{}')).get('path', '').split('/')[-1] == 'sea':
            return ob, max((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    return None, -0.8


def sea_material(L):
    m = bpy.data.materials.new('sea-slab'); m.use_nodes = True
    nt = m.node_tree; nb = NB(nt)
    for n in list(nt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    pos = world_pos(nb)
    # Wind: broad patches where the surface is ruffled (rough, glittering wide) or slick (smooth, mirror of the sky).
    wind = nb.maprange(nb.noise(pos, scale=0.0022, detail=5.0, rough=0.6), 0.32, 0.68, 0.0, 1.0, smooth=True)
    streak_map = nb.n('ShaderNodeMapping'); streak_map.inputs['Scale'].default_value = (0.004, 0.03, 0.01)
    streak_map.inputs['Rotation'].default_value = (0, 0, math.radians(L.get('wind_dir', 25.0)))
    nb.link(pos, streak_map.inputs['Vector'])
    streak = nb.maprange(nb.noise(streak_map.outputs[0], scale=1.0, detail=4.0, rough=0.55), 0.35, 0.65, 0.0, 1.0, smooth=True)
    ruffle = nb.math('MULTIPLY', nb.math('ADD', nb.math('MULTIPLY', wind, 0.7), nb.math('MULTIPLY', streak, 0.3)), 1.0)
    rough = nb.mixf(ruffle, L.get('sea_rough0', 0.035), L.get('sea_rough1', 0.16))
    # Waves: a long swell, wind waves and chop, as a bump (the chop is below a pixel from the air: it is the roughness).
    swm = nb.n('ShaderNodeMapping'); swm.inputs['Scale'].default_value = (1.0, 0.35, 1.0)
    swm.inputs['Rotation'].default_value = (0, 0, math.radians(L.get('wind_dir', 25.0) + 90.0))
    nb.link(pos, swm.inputs['Vector'])
    swell = nb.noise(swm.outputs[0], scale=0.035, detail=2.0, rough=0.5)
    waves = nb.noise(swm.outputs[0], scale=0.22, detail=4.0, rough=0.6)
    chop = nb.noise(pos, scale=1.6, detail=4.0, rough=0.6)
    h = nb.math('ADD', nb.math('ADD', nb.math('MULTIPLY', swell, 1.2), nb.math('MULTIPLY', waves, 0.35)), nb.math('MULTIPLY', nb.math('MULTIPLY', chop, 0.06), ruffle))
    bump = nb.n('ShaderNodeBump'); bump.inputs['Strength'].default_value = L.get('sea_bump', 0.55); bump.inputs['Distance'].default_value = 1.0
    nb.link(h, bump.inputs['Height'])
    gl = nb.n('ShaderNodeBsdfGlass'); gl.inputs['IOR'].default_value = 1.333
    gl.inputs['Color'].default_value = (1, 1, 1, 1)
    nb.link(rough, gl.inputs['Roughness']); nb.link(bump.outputs['Normal'], gl.inputs['Normal'])
    # Shadow rays pass straight through the surface (no caustics needed for the sun to reach the sea bed); the volume
    # still dims them with depth.
    lp = nb.n('ShaderNodeLightPath'); tr = nb.n('ShaderNodeBsdfTransparent')
    mix = nb.n('ShaderNodeMixShader'); nb.link(lp.outputs['Is Shadow Ray'], mix.inputs[0])
    nb.link(gl.outputs[0], mix.inputs[1]); nb.link(tr.outputs[0], mix.inputs[2])
    nb.link(mix.outputs[0], out.inputs['Surface'])
    ab = nb.n('ShaderNodeVolumeAbsorption')
    ab.inputs['Color'].default_value = (*L.get('sea_color', (0.03, 0.68, 0.86)), 1)
    ab.inputs['Density'].default_value = L.get('sea_density', 0.26)
    nb.link(ab.outputs[0], out.inputs['Volume'])
    return m


def build_sea(L, step):
    sea, z0 = sea_level()
    if sea is not None:
        sea.hide_render = True; sea.hide_viewport = True
    import bmesh
    depth = L.get('sea_bed', 4.6)      # above the foot of the game's beach skirt (6 m down), so its stepped edge is buried
    R = 2.0e6       # out past the horizon
    me = bpy.data.meshes.new('sea-slab'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('sea-slab', me); bpy.context.scene.collection.objects.link(ob)
    ob.scale = (R, R, depth + 1.0); ob.location = (0, 0, z0 - (depth + 1.0) * 0.5)
    me.materials.append(sea_material(L))
    ob['cls'] = 'water'
    # The sea bed: dark, a little mottled (weed and sand), just above the slab's floor.
    bedm = bpy.data.materials.new('sea-bed'); bedm.use_nodes = True
    P = principled(bedm.node_tree); nb = NB(bedm.node_tree)
    mott = nb.maprange(nb.noise(world_pos(nb), scale=0.012, detail=6.0, rough=0.65), 0.3, 0.7, 0.0, 1.0)
    P.inputs['Base Color'].default_value = (0, 0, 0, 1)
    P.inputs['Roughness'].default_value = 1.0
    # Deep water's colour is light scattered back by the water itself, not a lit floor: the bed only glows, so nothing
    # casts a shadow on the deep sea (shadows show in the clear shallows, where they belong).
    # Wind patches and long swell lines show from the air as lighter and darker water.
    wp = world_pos(nb)
    patch = nb.maprange(nb.noise(wp, scale=0.0035, detail=6.0, rough=0.62), 0.3, 0.7, 0.78, 1.16)
    swm = nb.n('ShaderNodeMapping'); swm.inputs['Scale'].default_value = (1.0, 0.22, 1.0)
    swm.inputs['Rotation'].default_value = (0, 0, math.radians(L.get('wind_dir', 25.0) + 90.0))
    nb.link(wp, swm.inputs['Vector'])
    lines = nb.maprange(nb.noise(swm.outputs[0], scale=0.06, detail=3.0, rough=0.55), 0.3, 0.7, 0.93, 1.07)
    kk = nb.math('MULTIPLY', patch, lines)
    kc = nb.n('ShaderNodeCombineXYZ'); [nb.link(kk, kc.inputs[i]) for i in range(3)]
    nb.link(nb.mixc(1.0, nb.mixc(mott, BED[0], BED[1]), kc.outputs[0], 'MULTIPLY'), P.inputs['Emission Color'])
    P.inputs['Emission Strength'].default_value = glow(L)
    bme = bpy.data.meshes.new('sea-bed'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=R * 0.5); bm.to_mesh(bme); bm.free()
    bed = bpy.data.objects.new('sea-bed', bme); bpy.context.scene.collection.objects.link(bed)
    bed.location = (0, 0, z0 - depth); bme.materials.append(bedm)
    step('aerial sea', level=round(z0, 2), depth=depth)
    return z0


def shore_and_patches(L, z0, step):
    mats = {}
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.get('cls') != 'surface' or ob.name.endswith('-inst'):
            continue
        bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        size = max(max(v.x for v in bb) - min(v.x for v in bb), max(v.y for v in bb) - min(v.y for v in bb))
        path = json.loads(ob.get('pcj', '{}')).get('path', '')
        dips = min(v.z for v in bb) < z0 - 0.3 and max(v.z for v in bb) < z0 + 60.0
        ground = 'ground' in path and max(v.z for v in bb) - min(v.z for v in bb) < 12.0
        if size > 150.0 and (dips or ground):
            for ms in ob.material_slots:
                if ms.material and ms.material.use_nodes:
                    mats.setdefault(ms.material.name, [ms.material, False])
                    mats[ms.material.name][1] |= dips
    n = 0
    for name, (m, dips) in mats.items():
        P = principled(m.node_tree)
        if P is None:
            continue
        nb = NB(m.node_tree, x=-2200)
        bi = P.inputs['Base Color']
        base = linked_from(bi)
        if base is None:
            rgb = nb.n('ShaderNodeRGB'); rgb.outputs[0].default_value = tuple(bi.default_value); base = rgb.outputs[0]
        pos = world_pos(nb)
        # Patchiness: two broad scales, a little hue with the value.
        p1 = nb.noise(pos, scale=0.011, detail=5.0, rough=0.62)
        p2 = nb.noise(pos, scale=0.09, detail=4.0, rough=0.6)
        k = nb.math('ADD', nb.maprange(p1, 0.3, 0.7, 0.80, 1.08), nb.maprange(p2, 0.3, 0.7, -0.09, 0.09))
        tint = nb.mixc(nb.maprange(p1, 0.35, 0.65, 0.0, 1.0), (1.0, 0.97, 0.90, 1), (0.96, 1.0, 0.98, 1))
        kc = nb.n('ShaderNodeCombineXYZ'); [nb.link(k, kc.inputs[i]) for i in range(3)]
        base = nb.mixc(1.0, nb.mixc(1.0, base, kc.outputs[0], 'MULTIPLY'), tint, 'MULTIPLY')
        if dips:
            sp = nb.n('ShaderNodeSeparateXYZ'); nb.link(pos, sp.inputs[0])
            wob = nb.math('MULTIPLY', nb.math('SUBTRACT', nb.noise(pos, scale=0.05, detail=3.0, rough=0.5), 0.5), L.get('shore_wobble', 0.5))
            z = nb.math('ADD', sp.outputs['Z'], wob)
            # Wet sand: dark and smooth just above the waterline, drying out over the next metre of height.
            wet = nb.maprange(z, z0 - 0.05, z0 + L.get('shore_wet', 0.9), 1.0, 0.0, smooth=True)
            dk = nb.maprange(wet, 0.0, 1.0, 1.0, 0.62)
            dc = nb.n('ShaderNodeCombineXYZ'); [nb.link(dk, dc.inputs[i]) for i in range(3)]
            base = nb.mixc(1.0, base, dc.outputs[0], 'MULTIPLY')
            rs = linked_from(P.inputs['Roughness'])
            rough = nb.mixf(wet, rs if rs is not None else P.inputs['Roughness'].default_value, 0.22)
            for l in list(P.inputs['Roughness'].links):
                m.node_tree.links.remove(l)
            nb.link(rough, P.inputs['Roughness'])
            # Foam: a broken white line where the sea meets the sand, and a fainter one a wave behind it.
            lace = nb.maprange(nb.noise(pos, scale=0.45, detail=5.0, rough=0.7), 0.38, 0.6, 0.0, 1.0, smooth=True)
            f1 = nb.math('MULTIPLY', nb.maprange(z, z0 - 0.42, z0 - 0.12, 0.0, 1.0, smooth=True), nb.maprange(z, z0 + 0.02, z0 + 0.22, 1.0, 0.0, smooth=True))
            f2 = nb.math('MULTIPLY', nb.maprange(z, z0 - 1.25, z0 - 1.0, 0.0, 1.0, smooth=True), nb.maprange(z, z0 - 0.9, z0 - 0.7, 1.0, 0.0, smooth=True))
            foam = nb.math('MULTIPLY', nb.math('ADD', f1, nb.math('MULTIPLY', f2, 0.5), clamp=True), nb.math('ADD', 0.35, nb.math('MULTIPLY', lace, 0.65)))
            foam = nb.math('MULTIPLY', foam, L.get('shore_foam', 1.0), clamp=True)
            base = nb.mixc(foam, base, (0.92, 0.94, 0.93, 1))
            # Under water the sand shelves away into the deep bed's colour, so the skirt's foot does not show as an edge.
            deep = nb.maprange(sp.outputs['Z'], z0 - 4.0, z0 - 0.35, 1.0, 0.0, smooth=True)
            mott = nb.maprange(nb.noise(pos, scale=0.012, detail=6.0, rough=0.65), 0.3, 0.7, 0.0, 1.0)
            bedc = nb.mixc(mott, BED[0], BED[1])
            base = nb.mixc(deep, base, (0, 0, 0, 1))
            if not P.inputs['Emission Color'].is_linked:
                nb.link(nb.mixc(deep, (0, 0, 0, 1), bedc), P.inputs['Emission Color'])
                P.inputs['Emission Strength'].default_value = glow(L)
        for l in list(bi.links):
            m.node_tree.links.remove(l)
        nb.link(base, bi)
        n += 1
    step('aerial shore', materials=n, dipping=sum(1 for v in mats.values() if v[1]))


def apply(L, shot_def, step):
    # Game-only markers that read as glowing props from the air.
    for ob in list(bpy.data.objects):
        path = json.loads(ob.get('pcj', '{}')).get('path', '') if ob.get('pcj') else ''
        if any(k in path for k in ('duck-home-ring', 'lighthouse-beams')):
            ob.hide_render = True
    # By day the stink lines' glow is not mirrored in the sea (a green smear off the beach); at night it is.
    so = bpy.data.objects.get('stink-lines')
    if so and L.get('night', 0.0) < 0.5:
        so.visible_glossy = False; so.visible_transmission = False
    g = L.get('lamp_gain')
    if g:
        for ld in bpy.data.lights:
            if ld.type == 'SPOT' and ld.name.startswith('lamp'):
                ld.energy *= g
    z0 = build_sea(L, step)
    shore_and_patches(L, z0, step)
    sc = bpy.context.scene
    cam = sc.camera
    if cam:
        cam.data.clip_end = 3.0e6; cam.data.clip_start = 1.0
        cam.data.dof.use_dof = False
    # Refraction into the sea and back out again, plus the facade glazing.
    try:
        sc.cycles.transmission_bounces = 8; sc.cycles.max_bounces = 10; sc.cycles.glossy_bounces = 4
    except Exception:
        pass
