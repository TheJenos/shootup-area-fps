import * as THREE from 'three';
import type { MapProp } from './mapgen';
import { hasModel, modelParts, whenModels } from './modelFiles';
import { propParts, whenPropsReady } from './props';

/*
 * Draws a map's props: rocks, trees, fences, street furniture. Each comes from scenery.glb (our own models, made to
 * the size of the prop's collision boxes) if it has one, and otherwise from props.glb, the older file it's replacing;
 * the same goes for all of them if scenery.glb can't be loaded.
 *
 * Ours take their colours from the map's theme. It's only looks, so it's no part of the map: worked out from the
 * theme and where the prop stands, the same for everyone.
 */

/** How the parts of a model are coloured: the names of scenery.glb's materials (models.config.mjs). Rest keeps its own colours. */
export type Tint = 'Rock' | 'Leaves' | 'Paint' | 'Rest';

/** Stone by theme: what the cliffs are drawn in there (dress/cliffs.ts), a little darker for having no texture */
const ROCK: Record<string, readonly number[]> = {
  'Training Yard': [0xa59c8c, 0x9b9384, 0xafa594],
  'Dust Bowl': [0xbd9668, 0xb08a5e, 0xc7a274],
  Frostbite: [0x8d9aa8, 0x828f9e, 0x99a5b1],
  'Dusk Yard': [0xa59c8c, 0x9b9384, 0xafa594],
  Greenwood: [0x979283, 0x8b8878, 0xa19b8b],
  'Toxic Works': [0x9f998a, 0x959082, 0xa9a292],
};

/** Leaves by theme: broad ones, and needles */
const LEAVES: Record<string, { broad: readonly number[]; pine: readonly number[] }> = {
  'Training Yard': { broad: [0x6a9a45, 0x7ba34a, 0x5c8c42], pine: [0x4a7a48, 0x55834a] },
  'Dust Bowl': { broad: [0x969c4c, 0xa2a656, 0x838d48], pine: [0x76824c, 0x828a50] },
  Frostbite: { broad: [0xc0d6c9, 0xd0e0d6, 0xb0cbbe], pine: [0x98bbb0, 0xadc8bf] },
  'Dusk Yard': { broad: [0x6f965a, 0x7d9a5e, 0x638b56], pine: [0x4f7e5e, 0x5a825e] },
  Greenwood: { broad: [0x6fa63c, 0x82b045, 0x5c953a], pine: [0x43803f, 0x4f8a42] },
  'Toxic Works': { broad: [0x86a03e, 0x95a848, 0x748f3c], pine: [0x64803e, 0x708a42] },
};

/** Paint, by what it's on. Nothing near red or orange, the red team's colours: at dusk, it would hide them. */
const PAINT: Record<string, readonly number[]> = {
  dumpster: [0x5f7a5c, 0x54708a, 0x8a8064],
  tank: [0xc8c2b0, 0x8fa08c, 0x8f9aa0],
};

/** A number from 0 up to 1 out of where something stands. `salt`: another one for the same place. */
function spread(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 100) | 0, 374761393) ^ Math.imul(Math.round(z * 100) | 0, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The colour a part of the prop standing at (x, z) is multiplied by, in a theme */
export function tintOf(id: string, part: Tint, theme: string, x: number, z: number): THREE.Color {
  const colors = part === 'Rock' ? ROCK[theme] ?? ROCK['Training Yard']
    : part === 'Leaves' ? (LEAVES[theme] ?? LEAVES['Training Yard'])?.[/pine|cone/.test(id) ? 'pine' : 'broad']
      : part === 'Paint' ? PAINT[id] : undefined;
  const picked = colors?.[Math.floor(spread(x, z, 1) * colors.length)] ?? 0xffffff;
  // No two quite as bright
  return new THREE.Color(picked).multiplyScalar(0.9 + spread(x, z, 2) * 0.18);
}

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Light shines through it */
  leafy: boolean;
  tint: Tint | null;
  matrix: THREE.Matrix4 | null;
}

/** Leaves in props.glb: there each prop is all one material */
const LEAFY = /^(tree|bush|planter)/;
const oldParts = (id: string): Part[] | null =>
  propParts(id)?.map(({ geometry, material }) => ({ geometry, material, leafy: LEAFY.test(id), tint: null, matrix: null })) ?? null;
const ownParts = (id: string): Part[] | null =>
  modelParts('scenery', id)?.map(({ name, geometry, material, matrix }) => ({ geometry, material, leafy: name === 'Leaves', tint: name as Tint, matrix })) ?? null;

/** Everything made of the same geometry drawn in one go, whichever props it's part of */
function meshesOf(props: readonly MapProp[], theme: string, partsOf: (id: string) => Part[] | null, materialOf: (base: THREE.Material, leafy: boolean) => THREE.Material): THREE.InstancedMesh[] {
  const batches = new Map<string, { part: Part; at: { prop: MapProp; part: Part }[] }>();
  for (const prop of props) {
    for (const part of partsOf(prop.id) ?? []) {
      const key = `${part.geometry.uuid}:${part.leafy}`;
      const batch = batches.get(key) ?? { part, at: [] };
      batch.at.push({ prop, part });
      batches.set(key, batch);
    }
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  return [...batches.values()].map(({ part: { geometry, material, leafy }, at }) => {
    const mesh = new THREE.InstancedMesh(geometry, materialOf(material, leafy), at.length);
    at.forEach(({ prop: p, part }, i) => {
      q.setFromAxisAngle(up, (p.rot * Math.PI) / 2);
      m.compose(pos.set(p.x, p.y, p.z), q, scale.setScalar(p.scale ?? 1));
      if (part.matrix) m.multiply(part.matrix);
      mesh.setMatrixAt(i, m);
      if (part.tint) mesh.setColorAt(i, tintOf(p.id, part.tint, theme, p.x, p.z));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}

/**
 * Makes the meshes for a map's props and hands them to `add`, as the files they're in load (right away if they have).
 * Their geometry is shared: only the instances are the caller's to dispose. Returns a way to stop waiting.
 */
export function drawScenery(props: readonly MapProp[], theme: string, materialOf: (base: THREE.Material, leafy: boolean) => THREE.Material, add: (meshes: THREE.InstancedMesh[]) => void): () => void {
  const waits: (() => void)[] = [];
  const old = (list: readonly MapProp[]) => {
    if (list.length) waits.push(whenPropsReady(() => add(meshesOf(list, theme, oldParts, materialOf))));
  };
  const own = props.filter((p) => hasModel('scenery', p.id));
  old(props.filter((p) => !hasModel('scenery', p.id)));
  if (own.length) {
    waits.push(whenModels('scenery', () => {
      add(meshesOf(own, theme, ownParts, materialOf));
      // (An older copy of the file, kept by the browser, may not have them all yet.)
      old(own.filter((p) => !modelParts('scenery', p.id)));
    }, () => old(own)));
  }
  return () => waits.forEach((stop) => stop());
}
