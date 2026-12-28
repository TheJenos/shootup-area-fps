import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINT, groundHeight, groundRange, outsideRects, type CoverLook, type Ground, type MapBox, type MapData, type StepSurface } from './mapgen';
import type { Quality } from './settings';
import { overRamp, rampHeightAt, wedgeGeometry, type Ramp } from './ramps';
import { SpatialGrid } from './spatialGrid';
import {
  FLOOR_TILE, GROUND_TILE, SURFACE_TILE, boxTexture, floorTexture, groundTexture, scaleBoxUVs, skyTexture, spawnMarkerTexture,
  type BoxSurface,
} from './textures';
import { hasModel, modelParts, whenModels } from './modelFiles';
import { propParts, whenPropsReady } from './props';
import { buildGroundFields } from './gfx/groundFields';
import { lookOf } from './gfx/looks';
import { surfaceMaps, type SurfaceKey } from './gfx/relief';
import { MIST_DENSITY, SurfaceFx, levelOf } from './gfx/surfaceFx';
import { buildWater } from './gfx/water';
import type { ShotShapes } from './physics';
import type { Team } from '../types';

/** The sky dome sits inside the camera's far plane (300 m) and follows the camera. */
const SKY_RADIUS = 250;

/** The lists a world fills in place, so everything holding them sees each new map. */
export interface WorldLists {
  /** Axis-aligned boxes the player collides with */
  colliders: THREE.Box3[];
  /**
   * Solid meshes: the floor and ramps, and barriers and turrets while they stand (deployables.ts).
   * Bullets don't raycast these: they're cast in the physics world (World.shots, PhysicsWorld.castRay).
   */
  solids: THREE.Mesh[];
  /** Sloped surfaces the player walks up */
  ramps: Ramp[];
  /** Everything that takes up floor space (boxes and ramps), for placing pickups */
  obstacles: THREE.Box3[];
}

export interface WorldOptions {
  /** Prop models the caller will simulate as loose physics bodies: they're left out of the static map */
  looseProps?: ReadonlySet<string>;
  /** The effects its materials share with whatever else is in the scene (its own if left out) */
  fx?: SurfaceFx;
  /** Mist over the ground; off for a map seen whole from outside. Default true. */
  mist?: boolean;
}

export interface SpawnPoint {
  pos: THREE.Vector3;
  /** Who spawns here in team modes (null: free-for-all only) */
  team: Team | null;
}

export interface World extends WorldLists {
  /** Half the map's width: the outer walls stand at ±half */
  half: number;
  /** The terrain (null on a flat map), for the physics engine */
  ground: Ground | null;
  /** What bullets stop at where that isn't `colliders` (cylinders, bullet-only boxes), for the physics engine */
  shots: ShotShapes;
  spawns: SpawnPoint[];
  /** Where the map's designer wants pickups (lanes, the middle, overlooks); none on the classic map */
  pickupSpots: MapData['pickupSpots'];
  /** Keep this centered on the camera so the horizon never gets closer */
  sky: THREE.Object3D;
  /** Everything the map added to the scene */
  root: THREE.Group;
  /** The props left out for the caller to simulate (see WorldOptions.looseProps) */
  looseProps: MapData['props'];
  /**
   * The top of whatever is under `p` (the ground, a box, a ramp) and what footsteps on it sound like
   * (null means the map's floor). Boxes count if their top is at most 5 cm above p, ramps 30 cm.
   */
  groundAt(p: THREE.Vector3): { y: number; surface: StepSurface | null };
  /** The terrain's height at (x, z), ignoring anything standing on it */
  terrainAt(x: number, z: number): number;
  /** Lowest and highest terrain under a footprint */
  terrainUnder(minX: number, maxX: number, minZ: number, maxZ: number): { lo: number; hi: number };
  /** Whether `box` overlaps any collider (the map's or one added since, like a deployed wall) */
  blockedBy(box: THREE.Box3, pad?: number): boolean;
  /** The sun, whose shadows the mist is lit through */
  sun: THREE.DirectionalLight;
  fx: SurfaceFx;
  /** Shadows, surface detail, light effects and reflections for the graphics quality setting (see gfx/surfaceFx.ts) */
  setQuality(quality: Quality): void;
  /** Move the water and mist on by `dt` seconds */
  animate(dt: number): void;
  /** High quality: draw what the puddles reflect, before the scene itself is drawn */
  drawMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** Remove the map from the scene and free its geometry and materials (textures and models are shared) */
  dispose(): void;
}

/**
 * A cylinder's collision: three boxes (half-sizes as fractions of its width and depth) whose union is
 * an eight-sided shape inside the circle. Each box's corners touch the circle (0.46² + 0.19² ≈ 0.5²).
 */
const CYLINDER_FIT = [[0.46, 0.19], [0.19, 0.46], [0.3535, 0.3535]] as const;

/** The invisible boundary around the map: how high it goes and how thick it is (m) */
const BOUNDARY_HEIGHT = 200;
const BOUNDARY_THICKNESS = 4;
/** The visible perimeter walls stand this high above the highest ground along the edge */
const PERIMETER_HEIGHT = 6;

const SHADOW_SIZE: Record<Quality, number> = { low: 512, medium: 2048, high: 3072 };

/** Models with leaves, which light shines through */
const LEAFY = /^(tree|bush|planter)/;

/** Footsteps on a box's top, from its texture unless the map says otherwise. */
const stepFor = (b: { surface: BoxSurface; step?: StepSurface }): StepSurface =>
  b.step ?? (b.surface === 'crate' || b.surface === 'planks' ? 'wood' : b.surface === 'grass' ? 'sand' : 'hard');

/** Ground patches that change the footstep sound */
const GROUND_STEP: Partial<Record<string, StepSurface>> = { grass: 'sand', dirt: 'sand' };

/**
 * Builds the map (see mapgen). Every client generates the same map from the room's map spec, so
 * they all see the same map.
 *
 * The terrain is drawn in chunks with the floor texture, blended toward the lane paint along the
 * lanes and tinted by slope and shade. Boxes are merged into one mesh per texture and colour (per
 * quarter of the map, so frustum culling still works). Models (map.props) are drawn as InstancedMeshes
 * once props.glb has loaded; their collision is the invisible boxes the generator placed with them.
 * Bullets hit the same boxes in the physics world, with `shots` for where they differ from movement.
 *
 * Fills `colliders` (Box3, for movement) and `solids` in place, so code holding on to those arrays
 * sees the new map when it's rebuilt for the next round.
 */
export function buildWorld(scene: THREE.Scene, map: MapData, lists: WorldLists, options: WorldOptions = {}): World {
  const { colliders, solids, ramps, obstacles } = lists;
  colliders.length = 0;
  solids.length = 0;
  ramps.length = 0;
  obstacles.length = 0;
  const { theme, half, ground } = map;
  const root = new THREE.Group();
  root.name = `map:${map.spec.seed}`;
  scene.add(root);

  // Flat color behind the sky dome, in case anything peeks past it.
  scene.background = new THREE.Color(theme.sky);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_RADIUS, 32, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(theme), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -1;
  root.add(sky);
  scene.fog = new THREE.Fog(theme.sky, 45, Math.max(130, half * 2.6));

  // Maps with a lot of roofs lean on the sky light: rooms only get the sun through windows.
  root.add(new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, map.indoor ? 1.45 : 1.1));
  const sun = new THREE.DirectionalLight(theme.sun, 2.2);
  // Over the side of the map (x), so neither team attacks into the sun.
  sun.position.set(42, 60, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const reach = half + 10;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 3 });
  sun.shadow.bias = -0.0005;
  root.add(sun);

  const look = lookOf(theme.name);
  const fields = buildGroundFields(map, look);
  const fieldTex = new THREE.DataTexture(fields.data, fields.size, fields.size, THREE.RGBAFormat, THREE.UnsignedByteType);
  fieldTex.minFilter = fieldTex.magFilter = THREE.LinearFilter;
  fieldTex.needsUpdate = true;
  const fx = options.fx ?? new SurfaceFx();
  setScene(fx, map, sun, fieldTex);
  fx.uniforms.fxMist.value = options.mist === false ? 0 : MIST_DENSITY * look.mist;
  const water = buildWater(map, fields, look, fx, sun);
  if (water) root.add(water.mesh);
  fx.uniforms.fxCausticAmount.value = water && !look.ice ? 1 : 0;

  /** Materials with a relief (gfx/relief.ts): its maps go on above low quality, in place of the one roughness */
  const surfaces: { mat: THREE.MeshStandardMaterial; key: SurfaceKey; roughness: number; metalness: number }[] = [];
  const relief = (mat: THREE.MeshStandardMaterial, key: SurfaceKey) => surfaces.push({ mat, key, roughness: mat.roughness, metalness: mat.metalness });

  const floorMat = fx.add(new THREE.MeshStandardMaterial({ map: floorTexture(theme.floorTexture, theme), roughness: 0.95, vertexColors: ground !== null }), {
    world: true,
    floor: true,
    ...(theme.floorTexture === 'snow' ? { subsurface: 'snow' as const } : {}),
    ...(ground ? { lanes: { map: groundTexture(map.path), maps: () => surfaceMaps(`ground:${map.path}`), scale: FLOOR_TILE / GROUND_TILE[map.path] } } : {}),
  });
  relief(floorMat, `floor:${theme.floorTexture}`);
  for (const geo of floorGeometries(ground, half)) {
    const floor = new THREE.Mesh(geo, floorMat);
    floor.receiveShadow = true;
    // Hills throw shadows across the low ground; flat floor has nothing to shadow.
    floor.castShadow = ground !== null;
    root.add(floor);
    solids.push(floor);
  }

  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (surface: BoxSurface, color: number) => {
    const key = `${surface}:${color}`;
    let mat = materials.get(key);
    if (!mat) {
      const shiny = surface === 'metal' || surface === 'container';
      mat = fx.add(new THREE.MeshStandardMaterial({
        color,
        map: boxTexture(surface),
        roughness: shiny ? 0.55 : 0.85,
        metalness: shiny ? 0.35 : 0,
      }), { world: true });
      materials.set(key, mat);
      relief(mat, `box:${surface}`);
    }
    return mat;
  };

  /** Where bullets and movement differ, for the physics world (bullets are cast there, not at meshes) */
  const shots = { passable: new Set<THREE.Box3>(), boxes: [] as THREE.Box3[], cylinders: [] as THREE.Box3[], floor: half } satisfies ShotShapes;

  /** Footsteps on each collider or ramp, for groundAt */
  const stepOf = new WeakMap<THREE.Box3, StepSurface>();
  /** The map's colliders and ramps by area, for groundAt and blockedBy */
  const grid = new SpatialGrid<THREE.Box3>(half + BOUNDARY_THICKNESS);
  const rampGrid = new SpatialGrid<Ramp>(half);

  // Visible boxes are gathered per material and quarter, then merged.
  const batches = new Map<string, { surface: BoxSurface; color: number; geos: THREE.BufferGeometry[]; look: CoverLook | null }>();
  /** Boxes with a model to be drawn as, by which and by quarter of the map */
  const modelled = new Map<string, { look: CoverLook; boxes: MapBox[] }>();
  const addVisual = (b: MapBox) => {
    const look = b.look && hasModel('cover', b.look) ? b.look : null;
    let geo: THREE.BufferGeometry;
    if (b.shape === 'cylinder') {
      geo = new THREE.CylinderGeometry(b.w / 2, b.w / 2, b.h, 18);
      geo.scale(1, 1, b.d / b.w);
    } else {
      const box = new THREE.BoxGeometry(b.w, b.h, b.d);
      const tile = SURFACE_TILE[b.surface];
      if (tile) scaleBoxUVs(box, b.w, b.h, b.d, tile);
      geo = box;
    }
    geo.translate(b.x, b.y + b.h / 2, b.z);
    const quarter = `${b.x >= 0 ? 1 : 0}${b.z >= 0 ? 1 : 0}`;
    if (look) {
      const same = modelled.get(look + quarter) ?? { look, boxes: [] };
      same.boxes.push(b);
      modelled.set(look + quarter, same);
    }
    const key = `${b.surface}:${b.color}:${quarter}:${look ?? ''}`;
    let batch = batches.get(key);
    if (!batch) {
      batch = { surface: b.surface, color: b.color, geos: [], look };
      batches.set(key, batch);
    }
    batch.geos.push(geo);
  };

  /** `shotsToo`: bullets stop at it as well (the boundary and `blocks: 'move'` boxes they fly through) */
  const addCollider = (box: THREE.Box3, step: StepSurface | null, floorSpace = true, shotsToo = true) => {
    colliders.push(box);
    if (!shotsToo) shots.passable.add(box);
    if (floorSpace) obstacles.push(box);
    if (step) stepOf.set(box, step);
    grid.insert(box.min.x, box.max.x, box.min.z, box.max.z, box);
  };

  const addBox = (b: MapBox) => {
    const blocks = b.blocks ?? 'all';
    if (b.visible !== false) addVisual(b);
    const round = b.shape === 'cylinder';
    if (blocks !== 'shots') {
      // Cylinders (tanks, barrels) collide as an eight-sided shape that stays inside them, not as
      // their box: no invisible corners to bump into. Bullets stop at the round side instead.
      const parts = round ? CYLINDER_FIT : [[0.5, 0.5] as const];
      for (const [fx, fz] of parts) {
        addCollider(new THREE.Box3(
          new THREE.Vector3(b.x - b.w * fx, b.y, b.z - b.d * fz),
          new THREE.Vector3(b.x + b.w * fx, b.y + b.h, b.z + b.d * fz),
        ), stepFor(b), true, blocks !== 'move' && !round);
      }
    }
    if (blocks !== 'move' && (round || blocks === 'shots')) {
      const bounds = new THREE.Box3(new THREE.Vector3(b.x - b.w / 2, b.y, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, b.y + b.h, b.z + b.d / 2));
      (round ? shots.cylinders : shots.boxes).push(bounds);
    }
  };

  const addRamp = (b: MapBox) => {
    const geo = wedgeGeometry(b.w, b.h, b.d, b.ramp!);
    const tile = SURFACE_TILE[b.surface];
    if (tile) {
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 2) / tile, (uv.getY(i) * 2) / tile);
    }
    const mesh = new THREE.Mesh(geo, material(b.surface, b.color));
    mesh.position.set(b.x, b.y, b.z);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.visible = b.visible !== false;
    root.add(mesh);
    mesh.updateMatrixWorld();
    const box = new THREE.Box3(
      new THREE.Vector3(b.x - b.w / 2, b.y, b.z - b.d / 2),
      new THREE.Vector3(b.x + b.w / 2, b.y + b.h, b.z + b.d / 2),
    );
    const ramp = { box, dir: b.ramp! };
    ramps.push(ramp);
    rampGrid.insert(box.min.x, box.max.x, box.min.z, box.max.z, ramp);
    obstacles.push(box);
    stepOf.set(box, stepFor(b));
    solids.push(mesh);
  };

  // Perimeter walls, standing clear of the highest ground along the edge. A shaped map has none:
  // buildings or cliffs (in map.boxes) stand all round it.
  const W = half;
  const wallH = PERIMETER_HEIGHT + map.edge.height;
  const wall = (x: number, z: number, w: number, d: number): MapBox => ({ x, z, w, h: wallH, d, y: 0, color: theme.wall, surface: 'perimeter' });
  if (!map.outline) for (const b of [wall(0, -W, W * 2 + 1, 1), wall(0, W, W * 2 + 1, 1), wall(-W, 0, 1, W * 2 + 1), wall(W, 0, 1, W * 2 + 1)]) addBox(b);

  // Invisible boundary: tall walls over the perimeter so nobody gets out of the map, however high
  // they get (a jump off a roof edge, a dash, a ragdoll, a grenade). Movement only: bullets still fly
  // out into the sky, and pickups don't treat them as floor space.
  const T = BOUNDARY_THICKNESS;
  for (const [x0, z0, x1, z1] of [
    [-W - T, -W - T, W + T, -W + 0.5], [-W - T, W - 0.5, W + T, W + T],
    [-W - T, -W - T, -W + 0.5, W + T], [W - 0.5, -W - T, W + T, W + T],
  ] as const) {
    addCollider(new THREE.Box3(new THREE.Vector3(x0, -10, z0), new THREE.Vector3(x1, BOUNDARY_HEIGHT, z1)), null, false, false);
  }
  // A shaped map: the same over everything outside its shape, so nobody gets onto the roofs or
  // cliff tops. Floor space, so pickups never land out there.
  if (map.outline) {
    for (const r of outsideRects(map.outline)) {
      addCollider(new THREE.Box3(new THREE.Vector3(r.minX, -10, r.minZ), new THREE.Vector3(r.maxX, BOUNDARY_HEIGHT, r.maxZ)), null, true, false);
    }
  }

  for (const b of map.boxes) {
    if (b.ramp) addRamp(b);
    else addBox(b);
  }
  /** Colliders after these were added while playing (deployed walls, turrets) */
  const staticColliders = colliders.length;

  /** The plain boxes standing in for models until those have loaded */
  const plainCover: THREE.Mesh[] = [];
  for (const batch of batches.values()) {
    const merged = mergeGeometries(batch.geos, false);
    batch.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material(batch.surface, batch.color));
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    if (batch.look) plainCover.push(mesh);
  }

  // Ground patches: flat overlays on flat pads (yards, plazas), merged per kind.
  const groundGeos = new Map<string, THREE.BufferGeometry[]>();
  for (const g of map.patches) {
    const geo = new THREE.PlaneGeometry(g.w, g.d).rotateX(-Math.PI / 2);
    const tile = GROUND_TILE[g.kind];
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    // Roads run along their long side: the texture's centre line follows it.
    const along = g.d >= g.w;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (g.kind === 'road') uv.setXY(i, along ? u : v * (g.d / tile), along ? v * (g.d / tile) : u);
      else uv.setXY(i, (u * g.w) / tile, (v * g.d) / tile);
    }
    geo.translate(g.x, g.y + 0.02, g.z);
    const list = groundGeos.get(g.kind) ?? [];
    list.push(geo);
    groundGeos.set(g.kind, list);
  }
  for (const [kind, geos] of groundGeos) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const patch = kind as MapData['patches'][number]['kind'];
    const mat = fx.add(new THREE.MeshStandardMaterial({
      map: groundTexture(patch), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }), { world: true, floor: true });
    relief(mat, `ground:${patch}`);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // Models, drawn once props.glb has loaded (their collision is already in place).
  const propsRoot = new THREE.Group();
  root.add(propsRoot);
  /** This map's own copies of the models' material: one for leaves, one for everything else */
  const propMaterials = new Map<string, THREE.Material>();
  const propMaterial = (base: THREE.Material, leafy: boolean) => {
    const key = `${base.uuid}:${leafy}`;
    let mat = propMaterials.get(key);
    if (!mat) {
      mat = fx.add((base as THREE.MeshStandardMaterial).clone(), { world: true, rim: 0.12, ...(leafy ? { subsurface: 'leaves' as const } : {}) });
      propMaterials.set(key, mat);
    }
    return mat;
  };
  let disposed = false;
  const addProps = () => {
    if (disposed) return;
    const byId = new Map<string, MapData['props']>();
    for (const p of map.props) {
      if (options.looseProps?.has(p.id)) continue;
      const list = byId.get(p.id) ?? [];
      list.push(p);
      byId.set(p.id, list);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (const [id, list] of byId) {
      const parts = propParts(id);
      if (!parts) continue;
      for (const part of parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, propMaterial(part.material, LEAFY.test(id)), list.length);
        mesh.userData.shared = true;
        list.forEach((p, i) => {
          q.setFromAxisAngle(up, (p.rot * Math.PI) / 2);
          m.compose(pos.set(p.x, p.y, p.z), q, scale.setScalar(p.scale ?? 1));
          mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = mesh.receiveShadow = true;
        propsRoot.add(mesh);
      }
    }
    freeze(propsRoot);
  };
  const unsubscribe = map.props.length ? whenPropsReady(addProps) : () => {};

  // Crates, barrels and the like: a model stretched to each box, tinted its colour, in place of the plain box.
  // (Made to fill a 1 m cube, long side along x.)
  const addCover = () => {
    if (disposed) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    for (const { look, boxes } of modelled.values()) {
      for (const part of modelParts('cover', look) ?? []) {
        const mesh = new THREE.InstancedMesh(part.geometry, propMaterial(part.material, false), boxes.length);
        mesh.userData.shared = true;
        boxes.forEach((b, i) => {
          const along = b.d > b.w;
          q.setFromAxisAngle(up, along ? Math.PI / 2 : 0);
          m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(along ? b.d : b.w, b.h, along ? b.w : b.d));
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, tint.set(b.color));
        });
        mesh.computeBoundingSphere();
        mesh.castShadow = mesh.receiveShadow = true;
        propsRoot.add(mesh);
      }
    }
    for (const mesh of plainCover) mesh.visible = false;
    freeze(propsRoot);
  };
  const unwaitCover = modelled.size ? whenModels('cover', addCover) : () => {};

  const terrainAt = (x: number, z: number) => groundHeight(ground, x, z);
  const spawns: SpawnPoint[] = map.spawns.map((s) => ({ pos: new THREE.Vector3(s.x, s.y, s.z), team: s.team }));

  // Painted markers on the floor at each spawn, pointing toward the middle of the map.
  // Decoration only: not colliders, not hit by bullets.
  const markerGeo = new THREE.PlaneGeometry(2.2, 2.2).rotateX(-Math.PI / 2);
  const markerMat = new THREE.MeshStandardMaterial({
    map: spawnMarkerTexture(),
    transparent: true,
    depthWrite: false,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (const { pos: p } of spawns) {
    const marker = new THREE.Mesh(markerGeo, markerMat);
    marker.position.set(p.x, p.y + 0.03, p.z);
    // The arrow points along the texture's top, which is -z before rotating; face the center.
    marker.rotation.y = Math.atan2(p.x, p.z);
    marker.receiveShadow = true;
    root.add(marker);
  }

  const groundAt = (p: THREE.Vector3): { y: number; surface: StepSurface | null } => {
    let y = terrainAt(p.x, p.z);
    let surface: StepSurface | null = null;
    const top = (c: THREE.Box3) => {
      if (p.x > c.min.x && p.x < c.max.x && p.z > c.min.z && p.z < c.max.z && c.max.y <= p.y + 0.05 && c.max.y > y) {
        y = c.max.y;
        surface = stepOf.get(c) ?? 'wood';
      }
    };
    for (const c of grid.at(p.x, p.z)) top(c);
    for (let i = staticColliders; i < colliders.length; i++) top(colliders[i]!);
    for (const r of rampGrid.at(p.x, p.z)) {
      if (!overRamp(r, p.x, p.z)) continue;
      const h = rampHeightAt(r, p.x, p.z);
      if (h <= p.y + 0.3 && h > y) {
        y = h;
        surface = stepOf.get(r.box) ?? 'hard';
      }
    }
    if (surface === null) {
      // On the floor: a lawn or a dirt patch changes the sound.
      for (const g of map.patches) {
        const s = GROUND_STEP[g.kind];
        if (s && Math.abs(p.x - g.x) < g.w / 2 && Math.abs(p.z - g.z) < g.d / 2) surface = s;
      }
    }
    return { y, surface };
  };

  const blockedBy = (box: THREE.Box3, pad = 0) => {
    const hit = (c: THREE.Box3) => box.min.x < c.max.x + pad && box.max.x > c.min.x - pad && box.min.z < c.max.z + pad
      && box.max.z > c.min.z - pad && box.min.y < c.max.y && box.max.y > c.min.y;
    if (grid.some(box.min.x - pad, box.max.x + pad, box.min.z - pad, box.max.z + pad, hit)) return true;
    for (let i = staticColliders; i < colliders.length; i++) if (hit(colliders[i]!)) return true;
    return false;
  };

  const terrainUnder = (minX: number, maxX: number, minZ: number, maxZ: number) => groundRange(ground, minX, maxX, minZ, maxZ);

  const setQuality = (quality: Quality) => {
    const size = SHADOW_SIZE[quality];
    const level = levelOf(quality);
    fx.setLevel(level);
    fx.uniforms.fxShadowScale.value.z = (reach * 2) / size;
    water?.setLevel(level);
    water?.setMirrored(quality === 'high');
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      // The map is allocated at the old size; drop it so it's rebuilt.
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    for (const { mat, key, roughness, metalness } of surfaces) {
      const maps = level > 0 ? surfaceMaps(key) : null;
      if ((mat.normalMap !== null) === (maps !== null)) continue;
      mat.normalMap = maps?.normal ?? null;
      mat.roughnessMap = mat.aoMap = maps?.orm ?? null;
      // Only metal reads the metalness: everything else has none.
      mat.metalnessMap = maps && metalness > 0 ? maps.orm : null;
      mat.roughness = maps ? 1 : roughness;
      mat.metalness = mat.metalnessMap ? 1 : metalness;
      mat.needsUpdate = true;
    }
  };

  // Nothing in the map moves (except the sky, which follows the camera): work out every matrix
  // once instead of every frame.
  freeze(root);
  sky.matrixAutoUpdate = true;

  const dispose = () => {
    disposed = true;
    unsubscribe();
    unwaitCover();
    scene.remove(root);
    const geometries = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    root.traverse((o) => {
      if (o instanceof THREE.InstancedMesh && o.userData.shared) {
        // The model's geometry belongs to props.ts; free only the instance data (and our materials, below).
        o.dispose();
        return;
      }
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      for (const m of [o.material].flat()) mats.add(m as THREE.Material);
    });
    geometries.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    propMaterials.forEach((m) => m.dispose());
    water?.dispose();
    fieldTex.dispose();
    sun.shadow.map?.dispose();
  };

  const looseProps = map.props.filter((p) => options.looseProps?.has(p.id));
  return {
    colliders, solids, ramps, obstacles, half, ground, shots, spawns, pickupSpots: map.pickupSpots, sky, root, looseProps,
    sun, fx, groundAt, terrainAt, terrainUnder, blockedBy, setQuality, dispose,
    animate: (dt) => { fx.uniforms.fxTime.value += dt; },
    drawMirror: (renderer, from, camera) => water?.drawMirror(renderer, from, camera),
  };
}

/** Tell the effects about a map: its sky, its light and what's on the ground. */
function setScene(fx: SurfaceFx, map: MapData, sun: THREE.DirectionalLight, fields: THREE.Texture): void {
  const { theme, half } = map;
  const u = fx.uniforms;
  u.fxGround.value = fields;
  u.fxGroundScale.value = 1 / (half * 2);
  // The same colours as the sky dome (skyTexture)
  u.fxSkySide.value.set(theme.sky);
  u.fxSkyUp.value.set(theme.sky).offsetHSL(0.02, 0.06, -0.13);
  u.fxSkyDown.value.set(theme.hemiGround);
  const mist = new THREE.Color(theme.sky).lerp(new THREE.Color(0xffffff), 0.12).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  u.fxMistColor.value.set(mist.r, mist.g, mist.b);
  const { camera } = sun.shadow;
  const toSun = u.fxSunDir.value.copy(sun.position).normalize();
  u.fxShadowRight.value.set(0, 1, 0).cross(toSun).normalize();
  u.fxShadowUp.value.crossVectors(toSun, u.fxShadowRight.value);
  u.fxShadowScale.value.x = 1 / (camera.right - camera.left);
  u.fxShadowScale.value.y = 1 / (camera.far - camera.near);
}

/** Floor chunks per side: separate meshes so culling skips most of the hills */
const FLOOR_CHUNK = 16;

/** Vertex tint for each kind of ground paint */
const TINT: Record<number, [number, number, number]> = {
  [PAINT.floor]: [1, 1, 1],
  [PAINT.path]: [1, 1, 1],
  [PAINT.rough]: [0.92, 0.9, 0.84],
  [PAINT.rock]: [0.78, 0.76, 0.74],
};

/**
 * The floor: the terrain's triangles (the same split as groundHeight and the physics heightfield),
 * or one flat square on a flat map. Textured in world units, so the tiling is seamless across chunks.
 * Hollows are shaded a little darker and crests a little lighter, so the land reads at a glance.
 */
function floorGeometries(g: Ground | null, half: number): THREE.BufferGeometry[] {
  if (!g) {
    const geo = new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / FLOOR_TILE, -pos.getZ(i) / FLOOR_TILE);
    return [geo];
  }
  const side = g.n + 1;
  const h = (ix: number, iz: number) => g.heights[Math.min(g.n, Math.max(0, iz)) * side + Math.min(g.n, Math.max(0, ix))]!;
  const out: THREE.BufferGeometry[] = [];
  for (let c0 = 0; c0 < g.n; c0 += FLOOR_CHUNK) {
    for (let r0 = 0; r0 < g.n; r0 += FLOOR_CHUNK) {
      const c1 = Math.min(g.n, c0 + FLOOR_CHUNK);
      const r1 = Math.min(g.n, r0 + FLOOR_CHUNK);
      const x = (i: number) => -g.half + i * g.cell;
      const cols = c1 - c0 + 1;
      const positions: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const normals: number[] = [];
      const mix: number[] = [];
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const here = h(c, r);
          positions.push(x(c), here, x(r));
          // From the heights either side (not per chunk), so the lighting has no seams between chunks.
          const nx = -(h(c + 1, r) - h(c - 1, r)) / (2 * g.cell);
          const nz = -(h(c, r + 1) - h(c, r - 1)) / (2 * g.cell);
          const nl = Math.sqrt(nx * nx + 1 + nz * nz);
          normals.push(nx / nl, 1 / nl, nz / nl);
          uvs.push(x(c) / FLOOR_TILE, -x(r) / FLOOR_TILE);
          const paint = g.paint[r * side + c]!;
          // Shade: hollows darker, crests lighter (against the average two cells around).
          const around = (h(c - 2, r) + h(c + 2, r) + h(c, r - 2) + h(c, r + 2)) / 4;
          const shade = Math.min(1.06, Math.max(0.78, 1 + (here - around) * 0.12));
          const [tr, tg, tb] = TINT[paint] ?? TINT[PAINT.floor]!;
          colors.push(tr * shade, tg * shade, tb * shade);
          // Lane paint fades out over a couple of metres rather than stepping cell by cell.
          let path = 0;
          let weight = 0;
          for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
            const w = 3 - Math.max(Math.abs(dx), Math.abs(dz));
            const rr = Math.min(g.n, Math.max(0, r + dz));
            const cc = Math.min(g.n, Math.max(0, c + dx));
            if (g.paint[rr * side + cc] === PAINT.path) path += w;
            weight += w;
          }
          mix.push(path / weight);
        }
      }
      const index: number[] = [];
      for (let r = 0; r < r1 - r0; r++) {
        for (let c = 0; c < c1 - c0; c++) {
          const a = r * cols + c; // (x0, z0)
          const b = a + 1; // (x1, z0)
          const d = a + cols; // (x0, z1)
          const e = d + 1; // (x1, z1)
          // Split along b–d like groundHeight and the physics heightfield, counter-clockwise seen from above.
          index.push(a, d, b, b, d, e);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('pathMix', new THREE.Float32BufferAttribute(mix, 1));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setIndex(index);
      out.push(geo);
    }
  }
  return out;
}

/** Compute `root`'s matrices now and stop three.js recomputing them each frame (for things that never move). */
function freeze(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });
}
