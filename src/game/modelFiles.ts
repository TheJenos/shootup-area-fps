import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODELS } from './modelManifest';

/*
 * The generated models (scripts/build-models.mjs): items, cover, map props (scenery), zombies and player bodies, a
 * file of each.
 * They're only looks. Each file loads when it's first wanted, and nothing waits for one: until it's here (or
 * if it never comes, or a model isn't made yet), whoever draws the thing uses the plain shapes it always had.
 */

export type ModelFile = keyof typeof MODELS;

/** One drawable part of a model: geometry in metres and a material, both shared (never disposed, never changed) */
export interface ModelPart {
  /** The material's name; for a body, which of the soldier's it stands for (Uniform, Gear, Skin, Visor) or the Helmet; for scenery, what it's tinted as */
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** How its node places it. Only scenery has any: props made from the same geometry, each stretched to its own size. */
  matrix: THREE.Matrix4;
}

const files = new Map<ModelFile, { pending: Promise<void> | null; parts: Map<string, ModelPart[]> | null; waiting: Set<() => void> }>();
function fileOf(file: ModelFile) {
  let state = files.get(file);
  if (!state) files.set(file, (state = { pending: null, parts: null, waiting: new Set() }));
  return state;
}

/** Whether a model has been made (not whether it's loaded) */
export const hasModel = (file: ModelFile, id: string): boolean => (MODELS[file] as readonly string[]).includes(id);

/** Loads a file of models once; later calls share the same promise. Done at once while the file has none. */
export function loadModels(file: ModelFile): Promise<void> {
  if (!MODELS[file].length) return Promise.resolve();
  const state = fileOf(file);
  state.pending ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`)
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      state.parts = new Map(gltf.scene.children.map((node) => {
        const parts: ModelPart[] = [];
        node.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const material = mesh.material as THREE.MeshStandardMaterial;
          parts.push({ name: material.name, geometry: mesh.geometry, material, matrix: mesh.matrixWorld.clone() });
        });
        return [node.name, parts];
      }));
      for (const cb of [...state.waiting]) cb();
      state.waiting.clear();
    })
    .catch((err: unknown) => {
      state.pending = null; // allow a retry on the next join
      throw err;
    });
  return state.pending;
}

/** The parts of a model, or null while its file isn't loaded (or has no such model) */
export function modelParts(file: ModelFile, id: string): readonly ModelPart[] | null {
  return files.get(file)?.parts?.get(id) ?? null;
}

/**
 * Fetches a file and calls back once, when it has loaded (right away if it has). Returns an unsubscribe.
 * `failed` is called instead if it can't be loaded; without one, `cb` waits for a later try to work.
 */
export function whenModels(file: ModelFile, cb: () => void, failed?: () => void): () => void {
  if (!MODELS[file].length) return () => {};
  const state = fileOf(file);
  if (state.parts) {
    cb();
    return () => {};
  }
  state.waiting.add(cb);
  loadModels(file).catch((err: unknown) => {
    console.warn(`Could not load the ${file} models`, err);
    if (failed && state.waiting.delete(cb)) failed();
  });
  return () => state.waiting.delete(cb);
}
