import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION, generateMap, groundHeight, type BoxPart, type MapBox, type MapData } from '../../mapgen';
import { rng } from '../../textures';
import { dressBuilding } from '../buildings';

const PARTS: BoxPart[] = ['building', 'window', 'door', 'stripe', 'hut', 'hut-roof'];
/** Up to here over the ground players get at what's drawn, and there it may stand this far off its box (m) */
const REACH = 3;
const NEAR = 0.08 + 1e-4;
/** The most a map may spend on all of it */
const BUDGET = 70_000;

const mapOf = (seed: string): MapData => generateMap({ seed, size: 'm', gen: GENERATOR_VERSION });
// A town and a refinery each in two themes, and huts of planks and metal out in the open
const seeds = ['M0', 'M61', 'M16', 'M11', 'M5', 'M8'];
const maps = new Map(seeds.map((seed) => [seed, mapOf(seed)]));
const mine = (m: MapData) => m.boxes.filter((b) => b.part && PARTS.includes(b.part));

interface Drawn {
  box: MapBox;
  geometries: THREE.BufferGeometry[];
}
const drawn = new Map([...maps].map(([seed, m]) => [seed, mine(m).map((box): Drawn => ({ box, geometries: dressBuilding(box, m)!.map((d) => d.geometry) }))]));

/** How far a point is off a box to the side, and above or below it */
const aside = (b: MapBox, p: THREE.Vector3) => Math.max(Math.abs(p.x - b.x) - b.w / 2, Math.abs(p.z - b.z) - b.d / 2);
const above = (b: MapBox, p: THREE.Vector3) => Math.max(p.y - b.y - b.h, b.y - p.y);

function eachTriangle(g: THREE.BufferGeometry, visit: (t: THREE.Triangle) => void): void {
  const at = g.getAttribute('position') as THREE.BufferAttribute;
  const t = new THREE.Triangle();
  for (let i = 0; i < g.index!.count; i += 3) {
    t.setFromAttributeAndIndices(at, g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2));
    visit(t);
  }
}

const trianglesOf = (all: Drawn[]) => all.reduce((sum, d) => sum + d.geometries.reduce((n, g) => n + g.index!.count / 3, 0), 0);
const boxOf = (b: MapBox) => new THREE.Box3(new THREE.Vector3(b.x - b.w / 2, b.y, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, b.y + b.h, b.z + b.d / 2));

/** A side of a box: which way it faces, how far out it is, and from where to where it goes along the other axis */
interface Face {
  axis: 'x' | 'z';
  dir: 1 | -1;
  at: number;
  from: number;
  to: number;
}
const facesOf = (b: MapBox): Face[] => ([1, -1] as const).flatMap((dir): Face[] => [
  { axis: 'x', dir, at: b.x + (dir * b.w) / 2, from: b.z - b.d / 2, to: b.z + b.d / 2 },
  { axis: 'z', dir, at: b.z + (dir * b.d) / 2, from: b.x - b.w / 2, to: b.x + b.w / 2 },
]);
/** The point `out` in front of a wall, `a` along it */
const before = (f: Face, a: number, y: number, out: number) => (f.axis === 'x' ? new THREE.Vector3(f.at + f.dir * out, y, a) : new THREE.Vector3(a, y, f.at + f.dir * out));

/** What's drawn for some boxes as one mesh for each colour, to look at along rays */
function meshesOf(boxes: MapBox[], m: MapData): THREE.Mesh[] {
  const batches = new Map<string, THREE.BufferGeometry[]>();
  for (const d of boxes.flatMap((b) => dressBuilding(b, m)!)) {
    const paint = `${d.surface}:${d.color}`;
    batches.set(paint, [...(batches.get(paint) ?? []), d.geometry]);
  }
  return [...batches].map(([name, all]) => Object.assign(new THREE.Mesh(mergeGeometries(all), new THREE.MeshBasicMaterial()), { name }));
}

describe('dressBuilding', () => {
  it('leaves other parts, and the map itself, alone', () => {
    const m = mapOf('M0');
    const before = JSON.stringify(m.boxes);
    for (const b of m.boxes) {
      const out = dressBuilding(b, m);
      if (!b.part || !PARTS.includes(b.part)) expect(out).toBeNull();
      else expect(out).not.toBeNull();
    }
    expect(JSON.stringify(m.boxes)).toBe(before);
  });

  it.each(seeds)('%s: draws geometry that merges with plain boxes', (seed) => {
    const all = drawn.get(seed)!.flatMap((d) => d.geometries);
    expect(all.length).toBeGreaterThan(0);
    for (const g of all) {
      const names = Object.keys(g.attributes).sort().join();
      if (names !== 'normal,position,uv') expect(names).toBe('normal,position,uv');
      const count = g.index?.count ?? 0;
      if (!count || count % 3) expect.fail(`index of ${count}`);
      const verts = g.getAttribute('position').count;
      if (!(g.index!.array as Uint16Array).every((i) => i < verts)) expect.fail('index past its corners');
      for (const name of names.split(',')) if (!(g.getAttribute(name).array as Float32Array).every(Number.isFinite)) expect.fail(`${name} is not finite`);
    }
    expect(mergeGeometries([...all, new THREE.BoxGeometry(1, 1, 1)])).not.toBeNull();
  });

  it.each(['M0', 'M61'])('%s: draws the same for everyone', (seed) => {
    const again = mapOf(seed);
    const first = maps.get(seed)!;
    const [a, b] = [mine(first), mine(again)];
    expect(a.length).toBe(b.length);
    // Whatever order it's asked in
    const other = new Map([...b.keys()].reverse().map((i) => [i, dressBuilding(b[i]!, again)!]));
    a.forEach((box, i) => {
      const one = dressBuilding(box, first)!;
      const two = other.get(i)!;
      expect(two.map((d) => `${d.surface}:${d.color}`)).toEqual(one.map((d) => `${d.surface}:${d.color}`));
      one.forEach((d, k) => {
        for (const name of ['position', 'normal', 'uv']) {
          const [p, q] = [d.geometry, two[k]!.geometry].map((g) => g.getAttribute(name).array as Float32Array) as [Float32Array, Float32Array];
          if (p.length !== q.length || !p.every((v, j) => v === q[j])) expect.fail(`${box.part} ${i} differs in ${name}`);
        }
      });
    });
  });

  // (M36 and M118 are the ones with the most in them, of 120 seeds.)
  it.each(['M0', 'M61', 'M11', 'M36', 'M118'])('%s: stays within the budget', (seed) => {
    const m = maps.get(seed) ?? mapOf(seed);
    const triangles = trianglesOf(drawn.get(seed) ?? mine(m).map((box) => ({ box, geometries: dressBuilding(box, m)!.map((d) => d.geometry) })));
    expect(triangles).toBeGreaterThan(20_000);
    expect(triangles).toBeLessThan(BUDGET);
  });

  it.each(seeds)('%s: keeps to the box where players get at it', (seed) => {
    const m = maps.get(seed)!;
    const p = new THREE.Vector3();
    let worst = 0;
    let worstOver = 0;
    let highest = 0;
    const buildings = mine(m).filter((b) => b.part === 'building');
    for (const { box, geometries } of drawn.get(seed)!) {
      // The wall a window is on may be thicker under it too: that keeps to the wall.
      const walls = box.part === 'window' ? buildings.filter((b) => aside(b, new THREE.Vector3(box.x, 0, box.z)) < 0.2) : [];
      const over = (at: THREE.Vector3) => Math.min(above(box, at), ...walls.map((b) => Math.max(aside(b, at), above(b, at))));
      for (const g of geometries) {
        eachTriangle(g, (t) => {
          for (const [a, c] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as const) {
            if (Math.max(aside(box, a), aside(box, c), above(box, a), above(box, c)) <= NEAR) continue;
            for (let k = 0; k <= 8; k++) {
              p.lerpVectors(a, c, k / 8);
              const high = p.y - groundHeight(m.ground, p.x, p.z);
              const off = aside(box, p);
              if (high < 4) worstOver = Math.max(worstOver, off);
              if (high > REACH) continue;
              worst = Math.max(worst, off);
              if (box.part !== 'building') highest = Math.max(highest, over(p));
            }
          }
        });
      }
    }
    expect(worst).toBeLessThanOrEqual(NEAR);
    expect(highest).toBeLessThanOrEqual(NEAR);
    // Nothing hangs far out over the play area.
    expect(worstOver).toBeLessThanOrEqual(0.25);
  });

  it.each(seeds)('%s: leaves the holes in huts their full size', (seed) => {
    const all = drawn.get(seed)!.filter((d) => d.box.part === 'hut' || d.box.part === 'hut-roof');
    const walls = all.filter((d) => d.box.part === 'hut').map((d) => d.box);
    const roofs = all.filter((d) => d.box.part === 'hut-roof').map((d) => d.box);
    let holes = 0;
    for (const lintel of walls) {
      // The piece over a hole starts at its top; one under a window ends at its bottom.
      const floor = Math.min(...walls.filter((b) => Math.hypot(b.x - lintel.x, b.z - lintel.z) < 8).map((b) => b.y));
      if (lintel.y < floor + 0.5) continue;
      holes++;
      const under = walls.find((b) => b !== lintel && b.x === lintel.x && b.z === lintel.z);
      const alongX = lintel.w > lintel.d;
      // Through the wall and half a metre on; boxes are rounded to a centimetre, so they overlap by half of one
      const [dx, dz] = alongX ? [lintel.w / 2 - 0.006, 0.65] : [0.65, lintel.d / 2 - 0.006];
      const hole = new THREE.Box3(
        new THREE.Vector3(lintel.x - dx, (under ? under.y + under.h : lintel.y - 2.4) + 0.001, lintel.z - dz),
        new THREE.Vector3(lintel.x + dx, lintel.y - 0.001, lintel.z + dz),
      );
      expect(hole.max.y - hole.min.y).toBeGreaterThan(under ? 0.99 : 2.39);
      for (const { box, geometries } of all) {
        if (Math.hypot(box.x - lintel.x, box.z - lintel.z) > 8) continue;
        for (const g of geometries) eachTriangle(g, (t) => { if (hole.intersectsTriangle(t)) expect.fail(`${box.part} drawn in a hole at ${lintel.x}, ${lintel.z}`); });
      }
    }
    expect(holes).toBe(roofs.length * 4);
  });

  it.each(['M0', 'M61', 'M16', 'M11'])('%s: has no gaps to see through', (seed) => {
    const m = maps.get(seed)!;
    const o = m.outline!;
    const all = drawn.get(seed)!;
    const mesh = new THREE.Mesh(mergeGeometries(all.flatMap((d) => d.geometries)), new THREE.MeshBasicMaterial());
    const solids = all.filter((d) => d.box.part !== 'stripe').map((d) => boxOf(d.box));
    const inside = [...o.inside.keys()].filter((c) => o.inside[c]);
    const roll = rng(7);
    const ray = new THREE.Raycaster();
    const at = new THREE.Vector3();
    let looked = 0;
    for (let i = 0; i < 400; i++) {
      // From eye height somewhere in the play area, any way but down
      const c = inside[Math.floor(roll() * inside.length)]!;
      const x = ((c % o.n) + roll()) * o.cell - o.half;
      const z = (Math.floor(c / o.n) + roll()) * o.cell - o.half;
      const turn = roll() * Math.PI * 2;
      ray.set(new THREE.Vector3(x, groundHeight(m.ground, x, z) + 1.6, z), new THREE.Vector3(Math.sin(turn), roll() * 0.9 - 0.05, Math.cos(turn)).normalize());
      // The first box it goes into (well into: it may slip past an edge)
      let first = Infinity;
      for (const box of solids) {
        if (box.containsPoint(ray.ray.origin) || !ray.ray.intersectBox(box, at)) continue;
        const far = at.distanceTo(ray.ray.origin);
        if (far < first && box.containsPoint(ray.ray.at(far + 0.15, new THREE.Vector3()))) first = far;
      }
      if (first === Infinity) continue;
      looked++;
      // Glass is set back in its box a little: at a slant that's further.
      const seen = ray.intersectObject(mesh)[0]?.distance ?? Infinity;
      if (seen > first + 0.5) expect.fail(`sees into a box at ${ray.ray.at(first, at).toArray().map((v) => v.toFixed(2))} from ${ray.ray.origin.toArray().map((v) => v.toFixed(2))}, drawn at ${seen}`);
    }
    expect(looked).toBeGreaterThan(200);
  });

  it('shows no daylight between the pieces of a hut’s walls', () => {
    const roll = rng(11);
    const ray = new THREE.Raycaster();
    let joints = 0;
    // (Huts of planks, of metal and of concrete)
    for (const seed of ['M5', 'M8', 'M0', 'M61']) {
      const m = maps.get(seed)!;
      const pieces = mine(m).filter((b) => b.part === 'hut');
      for (const roof of mine(m).filter((b) => b.part === 'hut-roof').slice(0, 6)) {
        const own = pieces.filter((b) => aside(roof, new THREE.Vector3(b.x, 0, b.z)) < 0);
        const mesh = new THREE.Mesh(mergeGeometries([roof, ...own].flatMap((b) => dressBuilding(b, m)!.map((d) => d.geometry))), new THREE.MeshBasicMaterial());
        for (const a of own) {
          for (const f of facesOf(a)) {
            // The piece that goes on from the end of this one, in the same wall
            if (f.to - f.from < 0.35) continue;
            const next = own.find((b) => facesOf(b).some((g) => g.axis === f.axis && g.dir === f.dir && Math.abs(g.at - f.at) < 0.02 && Math.abs(g.from - f.to) < 0.02));
            if (!next) continue;
            joints++;
            const [y0, y1] = [Math.max(a.y, next.y), Math.min(a.y + a.h, next.y + next.h)];
            for (let i = 0; i < 60; i++) {
              const at = before(f, f.to + (roll() - 0.5) * 0.012, y0 + roll() * (y1 - y0), 0);
              const from = before(f, f.to + (roll() - 0.5) * 2, at.y + roll() * 0.3, 0.8 + roll());
              const far = from.distanceTo(at);
              ray.set(from, at.clone().sub(from).normalize());
              const seen = ray.intersectObject(mesh)[0]?.distance ?? Infinity;
              // It would be out on the other side a third of the way on.
              if (seen > far * 1.4) expect.fail(`${seed}: sees through the wall at ${at.toArray().map((v) => v.toFixed(3))} from ${from.toArray().map((v) => v.toFixed(2))}`);
            }
          }
        }
      }
    }
    expect(joints).toBeGreaterThan(100);
  });

  it.each(['M0', 'M16', 'M61', 'M13'])('%s: draws no two colours in one place where houses meet', (seed) => {
    const m = maps.get(seed) ?? mapOf(seed);
    const buildings = mine(m).filter((b) => b.part === 'building' && b.y < 3);
    const ray = new THREE.Raycaster();
    let joints = 0;
    for (const a of buildings) {
      for (const f of facesOf(a)) {
        const next = buildings.find((b) => b !== a && facesOf(b).some((g) => g.axis === f.axis && g.dir === f.dir && Math.abs(g.at - f.at) < 0.01 && Math.abs(g.from - f.to) < 0.01));
        if (!next) continue;
        joints++;
        const meshes = meshesOf([a, next], m);
        for (const y of [1.1, 2.3, 4.6, 5.9]) {
          for (const off of [-0.2, -0.11, -0.04, 0.04, 0.11, 0.2]) {
            ray.set(before(f, f.to + off, Math.max(a.y, next.y) + y, 0.6), before({ ...f, at: 0 }, 0, 0, -1));
            const [one, two] = ray.intersectObjects(meshes);
            if (one && two && one.object !== two.object && two.distance - one.distance < 0.002 && one.face!.normal.dot(two.face!.normal) > 0.999) expect.fail(`${one.object.name} and ${two.object.name} in one place at ${one.point.toArray().map((v) => v.toFixed(2))}`);
          }
        }
      }
    }
    expect(joints).toBeGreaterThan(seed === 'M61' ? 0 : 5);
  });

  it.each(['M0', 'M16', 'M61', 'M11'])('%s: draws whole doors only, as wide as there is room for', (seed) => {
    const m = maps.get(seed)!;
    const buildings = mine(m).filter((b) => b.part === 'building' && b.y < 3).map(boxOf);
    const ray = new THREE.Raycaster();
    const o = m.outline!;
    const inside = (p: THREE.Vector3) => o.inside[Math.floor((p.z + o.half) / o.cell) * o.n + Math.floor((p.x + o.half) / o.cell)];
    const counts = { full: 0, narrow: 0, none: 0 };
    for (const door of mine(m).filter((b) => b.part === 'door')) {
      const y = door.y + door.h - 1.4;
      // Where along it you can stand in front of it, with no other building there
      const open = (f: Face) => Array.from({ length: Math.round((f.to - f.from) / 0.02) }, (_, i) => f.from + 0.01 + i * 0.02).filter((a) => {
        const at = before(f, a, y, 0.3);
        return inside(at) && !buildings.some((b) => b.containsPoint(at));
      });
      const [f, free] = facesOf(door).filter((g) => g.to - g.from > 1).map((g) => [g, open(g)] as const).find(([, a]) => a.length) ?? [];
      if (!f || !free) continue;
      const [from, to] = [free[0]! - 0.01, free.at(-1)! + 0.01];
      if (to - from < 0.1) continue;
      const meshes = meshesOf([door], m);
      const look = (a: number) => {
        ray.set(before(f, a, y, 0.6), before({ ...f, at: 0 }, 0, 0, -1));
        return ray.intersectObjects(meshes)[0]?.object.name;
      };
      // A post at both ends and the door between them; or no door at all, and all the same
      const wide = to - from > 1.09;
      const [left, right] = wide ? [look(from + 0.1), look(to - 0.1)] : [look(from + 0.02), look(to - 0.02)];
      expect(left).toBeDefined();
      expect(right).toBe(left);
      if (wide) for (const a of [from + 0.2, to - 0.2]) expect(look(a)).not.toBe(left);
      else expect(look((from + to) / 2)).toBe(left);
      counts[!wide ? 'none' : to - from > f.to - f.from - 0.05 ? 'full' : 'narrow']++;
    }
    expect(Math.min(...Object.values(counts))).toBeGreaterThan(1);
  });

  it('keeps the stripes in the team’s colour', () => {
    for (const seed of ['M0', 'M61']) {
      const m = maps.get(seed)!;
      const stripes = m.boxes.filter((b) => b.part === 'stripe');
      const seen = stripes.map((b) => dressBuilding(b, m)!).filter((d) => d.length);
      expect(seen.length).toBeGreaterThan(stripes.length / 2);
      const teams = new Set(stripes.map((b) => b.color));
      for (const d of seen.flat()) expect(teams.has(d.color)).toBe(true);
      // Awnings are cloth: concrete has joints and bolt holes.
      if (m.biome === 'Old Town') expect(new Set(seen.flat().map((d) => d.surface))).toEqual(new Set(['plaster']));
    }
  });
});
