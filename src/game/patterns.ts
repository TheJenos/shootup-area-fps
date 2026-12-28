import * as THREE from 'three';
import { shadeAt, type PatternId } from './looks';

/*
 * Uniform patterns, as vertex colours: the model has no texture coordinates, and one shade per facet suits
 * a low-poly body anyway. The shade multiplies the uniform's colour, whatever team that is. Each patterned
 * copy of a piece of the body is made once and shared by everyone wearing it.
 */

/** The model's geometry is a hundredth of life size: its nodes scale it up by this */
const TO_METRES = 100;

const made = new WeakMap<THREE.BufferGeometry, Map<PatternId, THREE.BufferGeometry>>();

export function patterned(geometry: THREE.BufferGeometry, pattern: PatternId): THREE.BufferGeometry {
  if (pattern === 'plain') return geometry;
  let copies = made.get(geometry);
  if (!copies) made.set(geometry, (copies = new Map()));
  let copy = copies.get(pattern);
  if (!copy) {
    copy = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    const at = copy.getAttribute('position');
    const colors = new Float32Array(at.count * 3);
    for (let i = 0; i + 2 < at.count; i += 3) {
      const mid = (get: 'getX' | 'getY' | 'getZ') => ((at[get](i) + at[get](i + 1) + at[get](i + 2)) / 3) * TO_METRES;
      colors.fill(shadeAt(pattern, mid('getX'), mid('getY'), mid('getZ')), i * 3, i * 3 + 9);
    }
    copy.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    copies.set(pattern, copy);
  }
  return copy;
}
