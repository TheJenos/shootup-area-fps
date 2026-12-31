import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { rng } from '../../textures';
import { GENERATOR_VERSION, generateMap, type BoxPart, type MapBox, type MapData } from '../../mapgen';
import { dressStructure } from '../structures';

const PARTS: BoxPart[] = ['wall', 'low-wall', 'pillar', 'tower', 'tower-top', 'basin', 'column', 'bowl', 'tank', 'plinth', 'ruin'];
/** How far off the box anything a player can get at may be drawn (m), and a little for rounding */
const NEAR = 0.08 + 1e-6;
/** Up to here players get at it (m over its bottom) */
const REACHED = 3;

const mapOf = (seed: string): MapData => generateMap({ seed, size: 'm', gen: GENERATOR_VERSION });
// Between them: a tower, a fountain, tanks and ruins, and every theme's walls and pillars
const maps = ['M0', 'M13', 'M15', 'M16', 'M19', 'M46', 'M61', 'M62', 'M63', 'M1', 'M3', 'M42'].map(mapOf);
const lookout = { ...maps[0]!, biome: 'Quarry' };

/** Up to `most` boxes of a part from every map (and the lookout, which stands on towers outside towns) */
function boxes(part: BoxPart, most = 6): [MapBox, MapData][] {
  return [...maps, ...(part.startsWith('tower') ? [lookout] : [])].flatMap((m) => m.boxes.filter((b) => b.part === part).slice(0, most).map((b): [MapBox, MapData] => [b, m]));
}

const geometries = (b: MapBox, m: MapData) => dressStructure(b, m)!.map((d) => d.geometry);
const triangles = (b: MapBox, m: MapData) => geometries(b, m).reduce((n, g) => n + g.index!.count / 3, 0);

/** Its corners, from the middle of the box's bottom */
function corners(b: MapBox, m: MapData): THREE.Vector3[] {
  return geometries(b, m).flatMap((g) => {
    const at = g.getAttribute('position') as THREE.BufferAttribute;
    return Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i).sub(new THREE.Vector3(b.x, b.y, b.z)));
  });
}

/** Looks at what's drawn along a ray given from the middle of the box's bottom; how far it gets, only counting faces turned to it */
function looker(b: MapBox, m: MapData, all: MapBox[] = [b]) {
  const mesh = new THREE.Mesh(mergeGeometries(all.flatMap((o) => geometries(o, m))), new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  return (from: [number, number, number], to: [number, number, number]): number => {
    ray.set(new THREE.Vector3(from[0] + b.x, from[1] + b.y, from[2] + b.z), new THREE.Vector3(...to).normalize());
    return ray.intersectObject(mesh)[0]?.distance ?? Infinity;
  };
}

/** Evenly from `lo` to `hi`, off the round numbers where edges lie */
const spread = (lo: number, hi: number, n: number) => Array.from({ length: n }, (_, i) => lo + ((hi - lo) * (i + 0.47)) / n);

describe('dressStructure', () => {
  it.each(PARTS)('%s: draws geometry that merges with plain boxes', (part) => {
    const all = boxes(part, 2);
    expect(all.length).toBeGreaterThan(0);
    for (const [b, m] of all) {
      const before = JSON.stringify(b);
      for (const g of geometries(b, m)) {
        expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
        expect(g.index!.count).toBeGreaterThan(0);
        expect(g.index!.count % 3).toBe(0);
        for (const name of ['position', 'normal', 'uv']) expect((g.getAttribute(name).array as Float32Array).every(Number.isFinite)).toBe(true);
        expect(mergeGeometries([g, new THREE.BoxGeometry(1, 1, 1)])).not.toBeNull();
      }
      expect(JSON.stringify(b)).toBe(before);
    }
  });

  it.each(PARTS)('%s: the same box is drawn the same', (part) => {
    const [b, m] = boxes(part, 1)[0]!;
    const plain = (all: ReturnType<typeof dressStructure>) => all!.map((d) => [d.surface, d.color, [...d.geometry.getAttribute('position').array], [...d.geometry.index!.array]]);
    expect(plain(dressStructure({ ...b }, m))).toEqual(plain(dressStructure(b, m)));
  });

  it.each(PARTS)('%s: nothing within reach stands more than 8 cm out of the box', (part) => {
    for (const [b, m] of boxes(part)) {
      const stands = /^(tower|bowl)/.test(part) ? m.boxes.find((o) => o.part === 'tower' || o.part === 'basin')!.y : b.y;
      for (const p of corners(b, m)) {
        const out = b.shape ? Math.hypot(p.x, p.z) - b.w / 2 : Math.max(Math.abs(p.x) - b.w / 2, Math.abs(p.z) - b.d / 2);
        expect(p.y).toBeGreaterThan(-1e-6);
        // The fountain is round, and its parts keep to their circle. High up, the tower's bands stand out further.
        if (part === 'basin' || part === 'column' || part === 'bowl') expect(out).toBeLessThan(1e-6);
        else expect(out).toBeLessThan(p.y + b.y - stands < REACHED ? NEAR : 0.25);
      }
    }
  });

  it.each(['wall', 'low-wall', 'pillar', 'ruin', 'plinth', 'tower'] as const)('%s: stops the eye where the box stops you and bullets, from every side', (part) => {
    for (const [b, m] of boxes(part, 3)) {
      const look = looker(b, m);
      const [a, d] = [b.w / 2, b.d / 2];
      const heights = spread(0.02, Math.min(b.h - 0.09, REACHED), 9);
      for (const y of heights) {
        for (const s of [1, -1]) {
          for (const x of spread(-a + 0.09, a - 0.09, 9)) expect(Math.abs(look([x, y, s * (d + 1)], [0, 0, -s]) - 1)).toBeLessThan(NEAR);
          for (const z of spread(-d + 0.09, d - 0.09, 9)) expect(Math.abs(look([s * (a + 1), y, z], [-s, 0, 0]) - 1)).toBeLessThan(NEAR);
        }
      }
    }
  });

  it.each(['basin', 'column', 'bowl', 'tank'] as const)('%s: stops the eye at its round side', (part) => {
    for (const [b, m] of boxes(part, 1)) {
      const look = looker(b, m);
      // What's under the water in the basin doesn't show
      for (const y of spread(part === 'column' ? 0.72 : 0.02, Math.min(b.h - 0.02, REACHED), 9)) {
        for (const angle of spread(0, Math.PI * 2, 33)) {
          const [x, z] = [Math.sin(angle), Math.cos(angle)];
          expect(Math.abs(look([x * (b.w / 2 + 1), y, z * (b.w / 2 + 1)], [-x, 0, -z]) - 1)).toBeLessThan(NEAR);
        }
      }
    }
  });

  it.each(PARTS)('%s: has no gap to see into it through, from anywhere', (part) => {
    const rand = rng(7);
    for (const [b, m] of boxes(part, 2)) {
      // With what stands on it or under it: that's what covers its ends
      const all = m.boxes.filter((o) => o.part && PARTS.includes(o.part) && o.x === b.x && o.z === b.z);
      const mesh = new THREE.Mesh(mergeGeometries(all.flatMap((o) => geometries(o, m))), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const ground = Math.min(...all.map((o) => o.y)) - b.y;
      const wide = Math.max(...all.map((o) => Math.max(o.w, o.d)));
      const ray = new THREE.Raycaster();
      for (let i = 0; i < 2000; i++) {
        const angle = rand() * Math.PI * 2;
        const away = 0.7 + rand() * 4;
        const from = new THREE.Vector3(Math.sin(angle) * (wide * 0.75 + away), ground + 0.1 + rand() * (b.h - ground + 1.5), Math.cos(angle) * (wide * 0.75 + away));
        // Toward somewhere on the faces of the box, where the drawn ones meet
        const to = new THREE.Vector3((rand() * 1.1 - 0.55) * b.w, rand() * (b.h + 0.1), (rand() * 1.1 - 0.55) * b.d);
        if (rand() < 0.5) to.x = Math.sign(to.x) * (b.w / 2 - 0.05);
        else to.z = Math.sign(to.z) * (b.d / 2 - 0.05);
        const dir = to.clone().sub(from).normalize();
        ray.set(from.clone().add(new THREE.Vector3(b.x, b.y, b.z)), dir);
        const hit = ray.intersectObject(mesh)[0];
        // The back of a face is the inside of the thing: not drawn, so you'd look right through.
        if (hit && hit.face!.normal.dot(dir) > 1e-6) throw new Error(`${part} at ${b.x}, ${b.z}: a gap at ${hit.point.sub(new THREE.Vector3(b.x, b.y, b.z)).toArray()}, seen from ${from.toArray()}`);
      }
    }
  });

  it.each(['wall', 'low-wall', 'pillar', 'plinth', 'basin'] as const)('%s: as high as the box, within 8 cm', (part) => {
    for (const [b, m] of boxes(part, 3)) {
      const look = looker(b, m);
      const inset = b.shape ? b.w * 0.18 : 0.1;
      for (const x of spread(-b.w / 2 + inset, b.w / 2 - inset, 9)) {
        for (const z of spread(-b.d / 2 + inset, b.d / 2 - inset, 5)) expect(Math.abs(look([x, b.h + 2, z], [0, -1, 0]) - 2)).toBeLessThan(NEAR);
      }
    }
  });

  it('bowl: has only a thin knob over its box, where bullets go through', () => {
    for (const [b, m] of boxes('bowl')) {
      const over = corners(b, m).filter((p) => p.y > b.h + 0.06);
      expect(over.length).toBeGreaterThan(0);
      for (const p of over) {
        expect(Math.hypot(p.x, p.z)).toBeLessThan(0.13);
        expect(p.y).toBeLessThan(b.h + 0.6);
      }
    }
  });

  it('ruin: hides you as well as its box along nearly all of it, and no chip is deeper than 10 cm', () => {
    const ruins = boxes('ruin', 8);
    for (const [b, m] of ruins) {
      const look = looker(b, m);
      const along = b.w > b.d;
      const long = Math.max(b.w, b.d);
      // The highest it gets anywhere across, at 60 places along it
      const tops = spread(-long / 2 + 0.05, long / 2 - 0.05, 60).map((s) => Math.max(...spread(-0.3, 0.3, 5).map((o) => 2 - look(along ? [s, b.h + 2, o] : [o, b.h + 2, s], [0, -1, 0]))));
      expect(Math.min(...tops)).toBeGreaterThan(-0.1);
      expect(Math.max(...tops)).toBeLessThan(NEAR);
      expect(tops.filter((h) => h >= -0.01).length / tops.length).toBeGreaterThan(0.85);
    }
  });

  it('a whole medium map stays within 12,000 triangles', () => {
    // The ones with the most in them, of 160 seeds
    for (const m of [...maps, ...['M10', 'M73', 'M118', 'M130', 'M38', 'M89'].map(mapOf)]) {
      const total = m.boxes.filter((b) => b.part && PARTS.includes(b.part)).reduce((n, b) => n + triangles(b, m), 0);
      expect(total).toBeLessThanOrEqual(12_000);
    }
  });
});
