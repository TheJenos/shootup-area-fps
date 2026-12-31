import { describe, expect, it } from 'vitest';
import { generateMap, GENERATOR_VERSION, groundHeight, type MapBox, type MapData } from '../../mapgen';
import { dressCliff } from '../cliffs';
import type { Dressed } from '../types';

/** Highlands and quarry, in every colour of rock */
const SEEDS = ['M4', 'M8', 'M1', 'M3'];

/** How far off its box the rock may be where players get at it (m), and a little for rounding */
const NEAR = 0.08 + 1e-4;
/** How far down from the top of its box a crest may be broken (m) */
const CREST = 1.35;

interface Piece { box: MapBox; dressed: Dressed[] }
const make = (seed: string): MapData => generateMap({ seed, size: 'm', gen: GENERATOR_VERSION });
const dress = (map: MapData): Piece[] => map.boxes
  .filter((b) => b.part === 'cliff' || b.part === 'banner')
  .map((box) => ({ box, dressed: dressCliff(box, map) ?? [] }));
const triangles = (pieces: Piece[]) =>
  pieces.reduce((n, p) => n + p.dressed.reduce((m, d) => m + d.geometry.getIndex()!.count / 3, 0), 0);

/** How far a point is outside a box, across the ground */
const outside = (b: MapBox, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(z - b.z) - b.d / 2));

/** Whether a point is in the play area */
function open(map: MapData, x: number, z: number): boolean {
  const o = map.outline!;
  const i = Math.floor((x + o.half) / o.cell);
  const k = Math.floor((z + o.half) / o.cell);
  return i >= 0 && k >= 0 && i < o.n && k < o.n && o.inside[k * o.n + i] === 1;
}

type Point = [x: number, y: number, z: number];

/** Every triangle of a piece: its corners, the way it's shaded, and whether it's in the colour of the cracks */
function* facets({ dressed }: Piece): Generator<{ corners: Point[]; ny: number; crack: boolean }> {
  for (const { geometry, color } of dressed) {
    const [pos, nor, idx] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getIndex()!];
    const crack = ((color >> 8) & 255) < 0x70;
    for (let t = 0; t < idx.count; t += 3) {
      const v = [0, 1, 2].map((c) => idx.getX(t + c));
      yield { corners: v.map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]), ny: nor.getY(v[0]!), crack };
    }
  }
}

/** Everything drawn for the cliffs, sorted into 1 m squares for looking up */
class Drawn {
  private tris: number[] = [];
  private squares = new Map<number, number[]>();
  private key = (i: number, k: number) => (i + 1000) * 4000 + k + 1000;

  constructor(pieces: Piece[]) {
    for (const { box, dressed } of pieces) {
      if (box.part !== 'cliff') continue;
      for (const { geometry } of dressed) {
        const pos = geometry.getAttribute('position');
        const idx = geometry.getIndex()!;
        for (let t = 0; t < idx.count; t += 3) {
          const v = [0, 1, 2].map((c) => idx.getX(t + c)).map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)] as const);
          const id = this.tris.length;
          for (const p of v) this.tris.push(...p);
          const xs = v.map((p) => p[0]);
          const zs = v.map((p) => p[2]);
          for (let i = Math.floor(Math.min(...xs)); i <= Math.floor(Math.max(...xs)); i++) {
            for (let k = Math.floor(Math.min(...zs)); k <= Math.floor(Math.max(...zs)); k++) {
              const at = this.key(i, k);
              const list = this.squares.get(at);
              if (list) list.push(id); else this.squares.set(at, [id]);
            }
          }
        }
      }
    }
  }

  /** How far a level ray along (dx, 0, dz) gets before it hits the front of a facet */
  hit(x: number, y: number, z: number, dx: number, dz: number, far: number): number {
    let best = Infinity;
    const T = this.tris;
    const seen = new Set<number>();
    for (let step = 0; step <= far + 0.1; step += 0.1) {
      for (const i of this.squares.get(this.key(Math.floor(x + dx * step), Math.floor(z + dz * step))) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        // Seen along the ray: `s` runs to the right, `h` up, `t` away.
        const s = (c: number) => (T[i + c * 3]! - x) * -dz + (T[i + c * 3 + 2]! - z) * dx;
        const h = (c: number) => T[i + c * 3 + 1]! - y;
        const t = (c: number) => (T[i + c * 3]! - x) * dx + (T[i + c * 3 + 2]! - z) * dz;
        const [s0, s1, s2, h0, h1, h2] = [s(0), s(1), s(2), h(0), h(1), h(2)];
        const [w0, w1, w2] = [s1 * h2 - s2 * h1, s2 * h0 - s0 * h2, s0 * h1 - s1 * h0];
        // All above zero: the ray goes through it, and it's the front.
        const area = w0 + w1 + w2;
        if (area <= 0 || w0 < 0 || w1 < 0 || w2 < 0) continue;
        const along = (w0 * t(0) + w1 * t(1) + w2 * t(2)) / area;
        if (along >= 0) best = Math.min(best, along);
      }
    }
    return best;
  }
}

/** Points on the sides of the cliffs that face the play area, above the ground there: with the way in, and the top of the rock */
function* faces(map: MapData, across: number, up: number) {
  for (const b of map.boxes) {
    if (b.part !== 'cliff') continue;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const w = nx ? b.d : b.w;
      for (let s = across / 2; s < w; s += across) {
        const x = b.x + (nx ? (nx * b.w) / 2 : s - w / 2);
        const z = b.z + (nz ? (nz * b.d) / 2 : s - w / 2);
        // In front of it, and clear of rock standing square to it
        if (![-0.1, 0, 0.1].every((r) => open(map, x + nx * 0.5 + nz * r, z + nz * 0.5 + nx * r))) continue;
        const ground = groundHeight(map.ground, x + nx * 0.1, z + nz * 0.1);
        for (let y = Math.max(b.y, ground) + 0.03; y < b.y + b.h - CREST; y += up) yield { b, x, y, z, nx, nz, ground };
      }
    }
  }
}

describe.each(SEEDS)('cliffs of %s', (seed) => {
  const map = make(seed);
  const pieces = dress(map);
  const drawn = new Drawn(pieces);

  it('has rock and banners', () => {
    expect(pieces.filter((p) => p.box.part === 'cliff').length).toBeGreaterThan(10);
    expect(pieces.filter((p) => p.box.part === 'banner').length).toBeGreaterThan(1);
    // Nothing for a banner that has other rock in front of all of it.
    const seen = ({ x, z, w, d }: MapBox) => [-0.49, 0, 0.49].some((t) => [1, -1].some((s) => (w > d ? open(map, x + t * w, z + s) : open(map, x + s, z + t * d))));
    for (const p of pieces) expect(p.dressed.length > 0).toBe(p.box.part === 'cliff' || seen(p.box));
  });

  it('is indexed, with position, normal and uv, all of them numbers', () => {
    for (const { dressed } of pieces) for (const { geometry } of dressed) {
      expect(Object.keys(geometry.attributes).sort()).toEqual(['normal', 'position', 'uv']);
      const count = geometry.getAttribute('position').count;
      expect(geometry.getAttribute('normal').count).toBe(count);
      expect(geometry.getAttribute('uv').count).toBe(count);
      const idx = geometry.getIndex()!;
      expect(idx.count % 3).toBe(0);
      expect(idx.count).toBeGreaterThan(0);
      expect(Math.max(...idx.array)).toBeLessThan(count);
      for (const name of ['position', 'normal', 'uv']) expect(geometry.getAttribute(name).array.every(Number.isFinite)).toBe(true);
      const n = geometry.getAttribute('normal');
      for (let i = 0; i < count; i++) expect(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1)).toBeLessThan(1e-3);
    }
  });

  it('keeps to the boxes where players can reach', () => {
    const cliffs = map.boxes.filter((b) => b.part === 'cliff');
    let low = 0;
    let high = 0;
    let above = 0;
    for (const { box, dressed } of pieces) for (const { geometry } of dressed) {
      const pos = geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        above = Math.max(above, y - box.y - box.h);
        const own = outside(box, x, z);
        // Out of sight in the mass next to it, or over the top of it, isn't over the play area.
        const any = own < 0.08 || box.part !== 'cliff' ? own : Math.min(...cliffs.map((c) => outside(c, x, z)));
        if (y < groundHeight(map.ground, x, z) + 3) low = Math.max(low, any);
        else high = Math.max(high, any);
      }
    }
    expect(low).toBeLessThanOrEqual(NEAR);
    expect(high).toBeLessThanOrEqual(0.25);
    expect(above).toBeLessThanOrEqual(1.5);
  });

  // Low down what's drawn has to be where bullets stop; higher up it may step back.
  it('has no holes, and stands where the boxes do', () => {
    const cliffs = map.boxes.filter((b) => b.part === 'cliff');
    const { cell } = map.outline!;
    /** Whether there's rock at a point, clear of its broken crest */
    const solid = (x: number, y: number, z: number) => cliffs.some((c) => outside(c, x, z) === 0 && y < c.y + c.h - CREST);
    const missed: string[] = [];
    let rays = 0;
    let nearest = Infinity;
    for (const { x, y, z, nx, nz, ground } of faces(map, 0.37, 0.43)) {
      rays++;
      const low = y < ground + 3;
      // Straight at the face
      const d = drawn.hit(x + nx * 0.5, y, z + nz * 0.5, -nx, -nz, 2) - 0.5;
      nearest = Math.min(nearest, d);
      if (d <= (low ? NEAR : 1.1)) continue;
      // An outside corner steps back from both its sides, so the ray may pass it by: it's the rock behind the corner that has to be covered.
      let aside = 0;
      let gap = Infinity;
      for (const way of [1, -1]) {
        const [rx, rz] = nz ? [way, 0] : [0, way];
        if (solid(x - nx * 0.1 + rx * 0.9, y, z - nz * 0.1 + rz * 0.9)) continue;
        const at = (nz ? x : z) * way;
        const end = Math.ceil(at / cell) * cell - at;
        gap = Math.min(gap, end);
        aside -= Math.max(0, 0.9 - end) * way;
      }
      const [tx, tz] = [(nz ? aside : 0) - nx * 0.9, (nx ? aside : 0) - nz * 0.9];
      const l = Math.hypot(tx, tz);
      const slanted = drawn.hit(x - (tx / l) * 0.5, y, z - (tz / l) * 0.5, tx / l, tz / l, l + 0.5) - 0.5;
      if (low ? gap < NEAR && slanted <= NEAR * 1.5 : aside !== 0 && slanted <= l) continue;
      missed.push(`${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}: ${d.toFixed(2)}, ${gap.toFixed(2)} from a corner, slanted ${slanted.toFixed(2)}`);
    }
    expect(rays).toBeGreaterThan(5000);
    expect(missed).toEqual([]);
    expect(nearest).toBeGreaterThanOrEqual(-NEAR);
  });

  it('has a crack or a ledge every few metres of wall', () => {
    let longest = 0;
    for (const piece of pieces) {
      const b = piece.box;
      if (b.part !== 'cliff') continue;
      const all = [...facets(piece)];
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const width = nx ? b.d : b.w;
        const along = ([x, , z]: Point) => (nx ? z - b.z : x - b.x) + width / 2;
        const deep = ([x, , z]: Point) => (nx ? b.w : b.d) / 2 - (x - b.x) * nx - (z - b.z) * nz;
        const at = (s: number): [number, number] => (nx ? [b.x + nx * (b.w / 2 + 0.5), b.z - width / 2 + s] : [b.x - width / 2 + s, b.z + nz * (b.d / 2 + 0.5)]);
        // From where to where along this side each one goes
        const breaks: [number, number][] = [];
        for (const { corners, ny, crack } of all) {
          if (corners.some((p) => deep(p) > 0.85 || deep(p) < -0.1)) continue;
          const y = Math.min(...corners.map((p) => p[1]));
          const s = corners.map(along);
          if (crack || (ny > 0.35 && y > groundHeight(map.ground, ...at((s[0]! + s[1]!) / 2)) + 2.5 && y < b.y + b.h - CREST)) breaks.push([Math.min(...s), Math.max(...s)]);
        }
        for (const { box } of pieces) {
          if (box.part !== 'banner' || Math.abs(deep([box.x, 0, box.z])) > 0.1) continue;
          breaks.push([along([box.x, 0, box.z]) - 0.7, along([box.x, 0, box.z]) + 0.7]);
        }
        let plain = 0;
        for (let s = 0.05; s < width; s += 0.1) {
          plain = open(map, ...at(s)) && !breaks.some(([from, to]) => from <= s && s <= to) ? plain + 0.1 : 0;
          longest = Math.max(longest, plain);
        }
      }
    }
    expect(longest).toBeGreaterThan(1);
    expect(longest).toBeLessThanOrEqual(5);
  });

  // Turned to the ground it's so much darker than the rock above it that it looks painted on.
  it('never leans out at its foot', () => {
    let count = 0;
    let lowest = 1;
    for (const piece of pieces) {
      if (piece.box.part !== 'cliff') continue;
      for (const { corners, ny, crack } of facets(piece)) {
        if (crack || corners.some(([x, y, z]) => y > groundHeight(map.ground, x, z) + 2.9)) continue;
        count++;
        lowest = Math.min(lowest, ny);
      }
    }
    expect(count).toBeGreaterThan(400);
    expect(lowest).toBeGreaterThan(-0.08);
  });

  it('is the same every time', () => {
    const again = dress(make(seed));
    expect(again.length).toBe(pieces.length);
    again.forEach(({ dressed }, i) => {
      const first = pieces[i]!.dressed;
      expect(dressed.map((d) => [d.surface, d.color])).toEqual(first.map((d) => [d.surface, d.color]));
      dressed.forEach(({ geometry }, j) => {
        for (const name of ['position', 'normal', 'uv']) {
          expect(Buffer.from(geometry.getAttribute(name).array.buffer).equals(Buffer.from(first[j]!.geometry.getAttribute(name).array.buffer))).toBe(true);
        }
        expect(geometry.getIndex()!.array).toEqual(first[j]!.geometry.getIndex()!.array);
      });
    });
  });

  it('stays within its budget', () => {
    expect(triangles(pieces)).toBeLessThanOrEqual(60_000);
    // Every surface and colour is a draw call more: three for the rock.
    const paints = new Set(pieces.filter((p) => p.box.part === 'cliff').flatMap((p) => p.dressed.map((d) => `${d.surface} ${d.color}`)));
    expect(paints.size).toBeLessThanOrEqual(3);
  });

  it('hangs its banners in their own colour, inside their boxes', () => {
    for (const { box, dressed } of pieces) {
      if (box.part !== 'banner' || !dressed.length) continue;
      expect(dressed[0]).toMatchObject({ surface: box.surface, color: box.color });
      for (const { geometry } of dressed) {
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        expect(Math.min(min.x - box.x + box.w / 2, min.y - box.y, min.z - box.z + box.d / 2)).toBeGreaterThan(-0.01);
        expect(Math.min(box.x + box.w / 2 - max.x, box.y + box.h - max.y, box.z + box.d / 2 - max.z)).toBeGreaterThan(-0.01);
      }
    }
  });
});

it('leaves everything else alone', () => {
  // A mass that isn't on the map's plan has nothing to go by: it stays a box.
  const map = make('M8');
  const box = map.boxes.find((b) => b.part === 'cliff')!;
  expect(dressCliff({ ...box }, map)).toBeNull();
});
