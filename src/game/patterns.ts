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

/** `metres`: a body of its own (bodyModels.ts), in metres and standing up, whose colours the pattern shades */
export function patterned(geometry: THREE.BufferGeometry, pattern: PatternId, metres = false): THREE.BufferGeometry {
  if (pattern === 'plain') return geometry;
  let copies = made.get(geometry);
  if (!copies) made.set(geometry, (copies = new Map()));
  let copy = copies.get(pattern);
  if (!copy) {
    copy = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    const at = copy.getAttribute('position');
    const own = copy.getAttribute('color');
    const colors = new Float32Array(at.count * 3);
    for (let i = 0; i + 2 < at.count; i += 3) {
      const mid = (get: 'getX' | 'getY' | 'getZ') => ((at[get](i) + at[get](i + 1) + at[get](i + 2)) / 3) * (metres ? 1 : TO_METRES);
      // (The soldier's own geometry lies on its back: its Z runs up the body.)
      const shade = metres ? shadeAt(pattern, mid('getX'), mid('getZ'), mid('getY')) : shadeAt(pattern, mid('getX'), mid('getY'), mid('getZ'));
      for (let k = 0; k < 9; k++) colors[i * 3 + k] = shade * (own ? own.getComponent(i + Math.floor(k / 3), k % 3) : 1);
    }
    copy.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    copies.set(pattern, copy);
  }
  return copy;
}
