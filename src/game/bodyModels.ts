import * as THREE from 'three';
import { hasModel, modelParts, type ModelFile } from './modelFiles';
import type { ZombieKind } from '../types';

/*
 * Other bodies than the soldier's: the zombies', and those players can choose. Each is a mesh per material,
 * in metres, whose bone numbers are those of Soldier.glb's skeleton. They're hung on a player's own bones, so
 * whatever moves a player moves them, and hitboxes don't change.
 */

export interface BodyRef {
  file: Extract<ModelFile, 'zombies' | 'bodies'>;
  id: string;
}

/** The body a kind of zombie wears (null: Infection's), if it has been made: its own, else the walker's */
export function zombieBody(kind: ZombieKind | null): BodyRef | null {
  const id = [kind === 'runner' || !kind ? 'walker' : kind, 'walker'].find((b) => hasModel('zombies', b));
  return id ? { file: 'zombies', id } : null;
}

/** The body a player chose, or null for the soldier's */
export const playerBody = (id: string): BodyRef | null => (hasModel('bodies', id) ? { file: 'bodies', id } : null);

/** A loaded body's meshes, hung on the bones of `like`: one of the soldier's own meshes in `model`, a player's copy of it */
export function hangBody(body: BodyRef, like: THREE.SkinnedMesh, model: THREE.Object3D): THREE.SkinnedMesh[] {
  // The bones expect the soldier's own units: from metres to those.
  model.updateWorldMatrix(true, true);
  const fromMetres = like.matrixWorld.clone().invert().multiply(model.matrixWorld);
  return modelParts(body.file, body.id)!.map(({ geometry, material }) => {
    const mesh = new THREE.SkinnedMesh(geometry, material.clone());
    mesh.position.copy(like.position);
    mesh.quaternion.copy(like.quaternion);
    mesh.scale.copy(like.scale);
    mesh.bind(like.skeleton, fromMetres);
    mesh.castShadow = true;
    // Animated bounds don't match the bind pose, so never cull.
    mesh.frustumCulled = false;
    like.parent!.add(mesh);
    return mesh;
  });
}
