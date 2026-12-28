import * as THREE from 'three';
import { modelParts } from './modelFiles';

/*
 * Items and gadgets drawn as models (items.glb): what lies on the map, what's thrown and what's put down.
 * Every function gives null while there's no such model, and the caller draws its plain shapes.
 */

export type ThrownKind = 'grenade' | 'smoke' | 'flash' | 'molotov' | 'spit';

/** A thing's size and where its middle is, from its geometry (metres) */
function box(geometry: THREE.BufferGeometry): THREE.Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

/**
 * An item as one mesh. `size`: its longest side (m), if not as made. `centred`: turning about its middle
 * rather than standing on its base. `material`: instead of the shared one. The geometry is shared: don't
 * dispose of it.
 */
export function itemMesh(id: string, { size, centred = false, material }: { size?: number; centred?: boolean; material?: THREE.Material } = {}): THREE.Object3D | null {
  const part = modelParts('items', id)?.[0];
  if (!part) return null;
  const b = box(part.geometry);
  const mesh = new THREE.Mesh(part.geometry, material ?? part.material);
  mesh.userData.shared = true;
  if (!size && !centred) return mesh;
  const s = b.getSize(new THREE.Vector3());
  mesh.scale.setScalar(size ? size / Math.max(s.x, s.y, s.z) : 1);
  if (!centred) return mesh;
  mesh.position.copy(b.getCenter(new THREE.Vector3())).multiplyScalar(-mesh.scale.x);
  return new THREE.Group().add(mesh);
}

/** The material of an item lying on the map: its own colours, with a little of the pickup's glow */
export function itemGlow(id: string, color: number): THREE.MeshStandardMaterial | null {
  const part = modelParts('items', id)?.[0];
  if (!part) return null;
  const mat = part.material.clone();
  mat.emissive.set(color);
  mat.emissiveIntensity = 0.04;
  return mat;
}

/** Where a gun's muzzle is on a model that faces -Z: the middle of its foremost end */
export function muzzleOf(id: string): THREE.Vector3 | null {
  const part = modelParts('items', id)?.[0];
  if (!part) return null;
  const at = part.geometry.getAttribute('position');
  const front = box(part.geometry).min.z;
  const tip = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) if (p.fromBufferAttribute(at, i).z < front + 0.03) tip.expandByPoint(p);
  return tip.getCenter(new THREE.Vector3()).setZ(front);
}
