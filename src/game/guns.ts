import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { viewFx } from './gfx/surfaceFx';
import { heldScale } from './gunHold';
import { FINISHES, type FinishId } from './looks';
import type { GunKind } from '../types';

export * from './gunStats';

// ---------------------------------------------------------------- models

// Low-poly guns from Quaternius's Ultimate Gun Pack (CC0), converted into one file with a mesh per gun:
// metres, barrel along -Z, muzzle at GUN_LAYOUT's `muzzle`. See the README's Credits.
const GUNS_URL = `${import.meta.env.BASE_URL}models/guns.glb`;

export interface GunModel {
  group: THREE.Group;
  /** Muzzle position in model space */
  muzzle: THREE.Vector3;
  /** Height of the sight line in model space (centred on screen when aiming) */
  sightHeight: number;
  /** Where the model sits at the hip, and how far in front when aiming */
  hip: THREE.Vector3;
  adsZ: number;
  /** Size in first person (1 = life size); bulky guns are drawn smaller so they don't fill the view */
  fpScale: number;
  /** Points on the barrel axis your hands hold: the grip (right hand), the fore-end (left), and where the left
   *  hand goes mid-reload (the magazine / loading port). The wrists sit at fixed offsets from these (fpArms.ts). */
  grip: THREE.Vector3;
  support: THREE.Vector3;
  mag: THREE.Vector3;
}

interface Layout {
  /** Length of the model, metres (first person; others see it a bit smaller) */
  length: number;
  muzzle: [number, number, number];
  /** Just over the top of the model (so you look over the iron sights), or the scope's centre */
  sightHeight: number;
  hip: [number, number, number];
  adsZ: number;
  fpScale?: number;
  grip: [number, number, number];
  support: [number, number, number];
  mag: [number, number, number];
}

const GUN_LAYOUT: Record<GunKind, Layout> = {
  // At the hip the guns sit low and to the right so the centre of the screen stays clear, pitched up a
  // little (HIP_CANT in weapon.ts). fpScale draws the bulkier ones smaller in first person only.
  rifle: { length: 0.95, muzzle: [0, 0.02, -0.55], sightHeight: 0.072, hip: [0.13, -0.11, -0.24], adsZ: -0.3, fpScale: 0.85,
    grip: [0, 0.02, 0.125], support: [0, 0.02, -0.17], mag: [0, -0.1, -0.12] },
  // The shotgun's pump is wider than a rifle handguard, so the left hand holds its side, not its centre line.
  shotgun: { length: 1.1, muzzle: [0, 0.035, -0.77], sightHeight: 0.078, hip: [0.13, -0.12, -0.2], adsZ: -0.25, fpScale: 0.75,
    grip: [0, 0.035, 0.06], support: [-0.017, 0.02, -0.25], mag: [0, -0.03, -0.06] },
  sniper: { length: 1.3, muzzle: [0, 0.02, -0.96], sightHeight: 0.069, hip: [0.14, -0.13, -0.14], adsZ: -0.22, fpScale: 0.8,
    grip: [0, 0.02, 0.04], support: [0, 0.02, -0.3], mag: [0, -0.06, -0.03] },
  // The pistol is held in the right hand only (fpArms hides the left arm), so its support point is unused. Its
  // grip point is lower and further back than the rifle's so the hand sits below the slide, not in it.
  deagle: { length: 0.3, muzzle: [0, 0.02, -0.22], sightHeight: 0.058, hip: [0.11, -0.13, -0.3], adsZ: -0.3, fpScale: 0.7,
    grip: [0, -0.002, 0.05], support: [-0.026, -0.01, 0.04], mag: [0, -0.12, 0.03] },
};

const meshes = new Map<GunKind, THREE.Object3D>();
let pendingGuns: Promise<void> | null = null;
/** Groups built before the file arrived, filled in when it does */
const waiting: { kind: GunKind; group: THREE.Group; firstPerson: boolean; finish: FinishId }[] = [];
/**
 * The first-person gun's own copies of the materials. It's drawn in its own scene with its own lights,
 * and a material drawn under two different sets of lights has three.js look its shader up again at every
 * switch (twice a frame, for every material of every gun on show).
 */
const fpMaterials = new Map<THREE.Material, THREE.Material>();
const fpMaterial = (m: THREE.Material): THREE.Material => {
  let copy = fpMaterials.get(m);
  if (!copy) fpMaterials.set(m, (copy = viewFx.add((m as THREE.MeshStandardMaterial).clone(), { rim: 0.3 })));
  return copy;
};

/** How much of a finish's colour each material takes; the black parts and glass stay as they are */
const FINISHED: Record<string, number> = { Wood: 1, DarkWood: 0.7, Green: 1, Grey: 0.8, Metal: 0.45 };
/** A shiny finish covers the metal too */
const PLATED: Record<string, number> = { ...FINISHED, Metal: 1, DarkMetal: 0.75 };
/** The materials of each finish, shared by every gun that has it */
const finished = new Map<string, THREE.Material>();

function finishMaterial(m: THREE.Material, id: FinishId): THREE.Material {
  const finish = FINISHES.find((f) => f.id === id);
  const share = (finish?.metal ? PLATED : FINISHED)[m.name];
  if (!finish || finish.color === null || !share) return m;
  const key = `${m.uuid}:${id}`;
  let copy = finished.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!copy) {
    copy = (m as THREE.MeshStandardMaterial).clone();
    copy.color.setHex(finish.color).multiplyScalar(share);
    if (finish.metal) {
      // (No surroundings to reflect, so mostly a warm sheen: fully metallic would come out black.)
      copy.metalness = 0.35;
      copy.roughness = 0.32;
    }
    finished.set(key, copy);
  }
  return copy;
}

/** Loads the gun models once; later calls share the same promise. */
export function loadGunModels(): Promise<void> {
  pendingGuns ??= new GLTFLoader()
    .loadAsync(GUNS_URL)
    .then((gltf) => {
      for (const kind of Object.keys(GUN_LAYOUT) as GunKind[]) {
        const mesh = gltf.scene.getObjectByName(kind);
        if (!mesh) throw new Error(`Gun models are missing "${kind}"`);
        mesh.traverse((o) => { o.castShadow = true; });
        mesh.removeFromParent();
        mesh.position.set(0, 0, 0);
        meshes.set(kind, mesh);
      }
      for (const { kind, group, firstPerson, finish } of waiting.splice(0)) group.add(gunMesh(kind, firstPerson, finish));
    })
    .catch((err: unknown) => {
      pendingGuns = null; // allow a retry on the next join
      throw err;
    });
  return pendingGuns;
}

/** A copy of a gun's mesh (geometry and materials are shared, with the world's or with the other first-person copies). */
function gunMesh(kind: GunKind, firstPerson: boolean, finish: FinishId): THREE.Object3D {
  const mesh = meshes.get(kind)!.clone();
  if (firstPerson || finish !== 'stock') {
    const own = (m: THREE.Material) => (firstPerson ? fpMaterial(finishMaterial(m, finish)) : finishMaterial(m, finish));
    mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
    });
  }
  return mesh;
}

/**
 * The gun in first person (and on pickups): -Z forward, laid out per GUN_LAYOUT.
 * @param firstPerson for the first-person view's own scene (false: in the world, like a pickup)
 */
export function buildGunModel(kind: GunKind, firstPerson = true, finish: FinishId = 'stock'): GunModel {
  const layout = GUN_LAYOUT[kind];
  const group = new THREE.Group();
  if (meshes.has(kind)) group.add(gunMesh(kind, firstPerson, finish));
  else waiting.push({ kind, group, firstPerson, finish });
  return {
    group,
    muzzle: new THREE.Vector3(...layout.muzzle),
    sightHeight: layout.sightHeight,
    hip: new THREE.Vector3(...layout.hip),
    adsZ: layout.adsZ,
    fpScale: layout.fpScale ?? 1,
    grip: new THREE.Vector3(...layout.grip),
    support: new THREE.Vector3(...layout.support),
    mag: new THREE.Vector3(...layout.mag),
  };
}

/** The gun for another player's hands: in the model's own space (see gunHold.ts), at the size they hold it. */
export function buildRemoteGun(kind: GunKind, finish: FinishId = 'stock'): THREE.Group {
  const group = new THREE.Group();
  group.scale.setScalar(heldScale(kind));
  if (meshes.has(kind)) group.add(gunMesh(kind, false, finish));
  else waiting.push({ kind, group, firstPerson: false, finish });
  return group;
}
