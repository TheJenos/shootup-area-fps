import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { hasModel, loadModels } from './modelFiles';
import type { PropId } from './propManifest';

/*
 * Map prop models: Kenney CC0 buildings, street furniture, industrial pieces and nature, converted
 * by scripts/build-props.mjs into one file with a node per prop (named by its id), all sharing
 * one vertex-coloured material. The map generator only uses their footprints (propManifest.ts).
 * Most have since been replaced by models of our own (scenery.ts), so this file is only fetched for a
 * map with something in it that those don't cover, or when they can't be loaded.
 */

const PROPS_URL = `${import.meta.env.BASE_URL}models/props.glb`;

/** One drawable part of a prop: shared geometry and material (never disposed by a world). */
export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

const parts = new Map<string, PropPart[]>();
let pending: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();

/** Everything the map generator places (scenery.test.ts checks it against maps) */
export const PLACED: readonly PropId[] = [
  'barrier', 'dumpster', 'planter', 'tree-street', 'tank', 'fence-wood', 'log', 'log-stack', 'stump', 'bush', 'bush-small',
  'rock-a', 'rock-b', 'rock-c', 'rock-d', 'rock-e', 'rock-f', 'rock-tall-c', 'rock-tall-e',
  'tree-oak', 'tree-default', 'tree-detailed', 'tree-fat', 'tree-tall', 'tree-pine-tall-a', 'tree-pine-round-c', 'tree-cone',
];

/** Fetches ahead of time what maps are drawn with: our own models, and these too while there's any map prop only they have. */
export async function loadPropModels(): Promise<void> {
  await Promise.all([loadModels('scenery'), ...(PLACED.every((id) => hasModel('scenery', id)) ? [] : [loadProps()])]);
}

/** Loads props.glb once; later calls share the same promise. */
function loadProps(): Promise<void> {
  pending ??= new GLTFLoader()
    .loadAsync(PROPS_URL)
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      for (const node of gltf.scene.children) {
        const list: PropPart[] = [];
        node.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          // Bake the node's transform: quantized models keep their dequantizing scale and offset there.
          const geometry = mesh.geometry.clone();
          geometry.applyMatrix4(mesh.matrixWorld);
          geometry.computeBoundingSphere();
          list.push({ geometry, material: mesh.material as THREE.Material });
        });
        if (list.length) parts.set(node.name, list);
      }
      loaded = true;
      for (const cb of [...listeners]) cb();
      listeners.clear();
    })
    .catch((err: unknown) => {
      pending = null; // allow a retry on the next join
      throw err;
    });
  return pending;
}

/** The parts of a prop, or null until the models have loaded (or if the id is unknown). */
export function propParts(id: string): readonly PropPart[] | null {
  return parts.get(id) ?? null;
}

/** Fetches the models and calls back once they have loaded (right away if they already have). Returns an unsubscribe. */
export function whenPropsReady(cb: () => void): () => void {
  if (loaded) {
    cb();
    return () => {};
  }
  listeners.add(cb);
  loadProps().catch((err: unknown) => console.warn('Could not load props.glb', err));
  return () => listeners.delete(cb);
}
