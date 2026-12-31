/*
 * The rock round quarry and highland maps. The masses (mapgen/edge.ts) are boxes on the outline's blocks,
 * butted together; here each is drawn as a rock face of columns with cracks between them, ledges and a
 * broken crest.
 *
 * A face is a row of ribs: lines running up it, joined to the next one by flat facets. Everything a rib
 * does follows from where it stands, so two masses that share an edge draw the same rib there and close up.
 * Where players can get at it the rock keeps to the box to within a few centimetres; above that it steps
 * back, further the higher it goes.
 */

import * as THREE from 'three';
import { groundHeight, groundRange, type MapBox, type MapData } from '../mapgen';
import type { Outline } from '../mapgen/layout';
import { SURFACE_TILE, type BoxSurface, type FloorTexture } from '../textures';
import type { Dressed, Dresser } from './types';

/** Up to this far above the ground beside it the rock keeps to the box (m) */
const REACH = 3.2;
/** How far the rock steps back from the box, at most: walls are 2 m thick, so both sides leave a ridge between them */
const MAX_DEPTH = 0.7;
/** How far a face may go on without a crack (m), and where ledges break it up higher up */
const PLAIN = 4.6;
const PLAIN_LEDGED = 5.6;
/** Columns broader than this get a ledge wherever one fits (m) */
const BROAD = 2.8;
/** Mean width of the columns of a face down to the ground, at most (m) */
const BROADEST = 5.2;
/** Height between the beds of the rock: ledges keep near them, so they line up from mass to mass */
const BED = 1.9;
/** Facets flatter than this (the normal's height) are ground: grass, snow, sand */
const FLAT = 0.5;

type Kind = 'rock' | 'dark' | 'cap';
interface Paint { surface: BoxSurface; color: number }

/** What the rock is drawn in: the faces, the cracks between them, and what lies on its ledges and tops */
const PAINTS: Record<FloorTexture, Record<Kind, Paint>> = (() => {
  const of = (rock: number, dark: number, surface: BoxSurface, cap: number) => ({
    rock: { surface: 'plaster' as const, color: rock }, dark: { surface: 'plaster' as const, color: dark }, cap: { surface, color: cap },
  });
  const grey = of(0xb3aa9a, 0x6f685c, 'plaster', 0xd8cfbc);
  return {
    tiles: grey, asphalt: grey, plate: grey,
    sand: of(0xc29a6c, 0x7c5b3e, 'plaster', 0xe6c791),
    snow: of(0x93a0ae, 0x566372, 'plaster', 0xf4f9fd),
    grass: of(0xa39d90, 0x5f5a50, 'grass', 0x7fae58),
  };
})();

/** A number in 0..1 from up to three whole numbers, the same on every machine */
function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x1e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b | 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35 | 0);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** How far apart two corners are (squared) */
const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z);

// ---------------------------------------------------------------- the masses and how they stand together

interface Mass {
  box: MapBox;
  x0: number; x1: number; z0: number; z1: number;
  top: number;
  /** Its first block and how many it covers; a tier on top of another mass covers none */
  i: number; k: number; nw: number; nd: number;
  tier: boolean;
}

/** Blocks with no mass on them: the play area, and whatever is out of sight behind the rock */
const INSIDE = -1;
const BARE = -2;

interface Plan {
  map: MapData;
  masses: Mass[];
  byBox: Map<MapBox, Mass>;
  /** Which mass stands on each block, or INSIDE or BARE */
  cells: Int32Array;
  banners: MapBox[];
  paints: Record<Kind, Paint>;
  /** Mean width of a column of rock (m) */
  column: number;
}

const plans = new WeakMap<MapData, Plan>();

function planOf(map: MapData): Plan | null {
  const o = map.outline;
  if (!o) return null;
  let plan = plans.get(map);
  if (plan) return plan;
  const cells = new Int32Array(o.n * o.n);
  for (let c = 0; c < cells.length; c++) cells[c] = o.inside[c] ? INSIDE : BARE;
  plan = { map, masses: [], byBox: new Map(), cells, banners: [], paints: PAINTS[map.theme.floorTexture], column: columnWidth(o) };
  for (const box of map.boxes) {
    if (box.part === 'banner' && facing(plan, box)) plan.banners.push(box);
    if (box.part !== 'cliff') continue;
    const x0 = box.x - box.w / 2;
    const z0 = box.z - box.d / 2;
    // A tier comes after the mass it stands on.
    const under = plan.masses[cellAt(plan, Math.floor((box.x + o.half) / o.cell), Math.floor((box.z + o.half) / o.cell))];
    const tier = under !== undefined && Math.abs(under.top - box.y) < 0.05;
    const mass: Mass = {
      box, x0, z0, x1: x0 + box.w, z1: z0 + box.d, top: box.y + box.h, tier,
      i: Math.round((x0 + o.half) / o.cell), k: Math.round((z0 + o.half) / o.cell),
      nw: tier ? 0 : Math.round(box.w / o.cell), nd: tier ? 0 : Math.round(box.d / o.cell),
    };
    for (let b = 0; b < mass.nd; b++) for (let a = 0; a < mass.nw; a++) cells[(mass.k + b) * o.n + mass.i + a] = plan.masses.length;
    plan.byBox.set(box, mass);
    plan.masses.push(mass);
  }
  plans.set(map, plan);
  return plan;
}

/** Maps with a lot of rock get broader columns, to keep the triangles down */
function columnWidth(o: Outline): number {
  let sides = 0;
  for (let c = 0; c < o.inside.length; c++) {
    if (!o.inside[c]) continue;
    for (const d of [1, -1, o.n, -o.n]) if (!o.inside[c + d]) sides++;
  }
  return 2.7 * Math.sqrt(clamp((sides * o.cell) / 1700, 1, 2.6));
}

function cellAt(p: Plan, i: number, k: number): number {
  const { n } = p.map.outline!;
  return i < 0 || k < 0 || i >= n || k >= n ? BARE : p.cells[k * n + i]!;
}

/** Which way along its thin side a banner looks into the play area, or 0 if other rock stands in front of all of it */
function facing(p: Plan, b: MapBox): number {
  const o = p.map.outline!;
  const acrossX = b.w > b.d;
  for (const sign of [1, -1]) for (const t of [0, -0.49, 0.49]) {
    const x = b.x + (acrossX ? t * b.w : sign * o.cell * 0.5);
    const z = b.z + (acrossX ? sign * o.cell * 0.5 : t * b.d);
    if (cellAt(p, Math.floor((x + o.half) / o.cell), Math.floor((z + o.half) / o.cell)) === INSIDE) return sign;
  }
  return 0;
}

/** Lowest and highest ground within `r` of a point */
const groundNear = (p: Plan, x: number, z: number, r: number) => groundRange(p.map.ground, x - r, x + r, z - r, z + r);

// ---------------------------------------------------------------- ribs

/** A corner of the rock: where it is, and where it's shaded as if it was (see `shaded`) */
interface Vert { x: number; y: number; z: number; sx: number; sz: number }

/** A line up a rock face, from the bottom to its crest */
interface Rib {
  verts: Vert[];
  /** Whether it's an outside corner of the rock at its foot, and at its crest */
  cornerLow: boolean;
  cornerTop: boolean;
}

/** Low on the rock there are only centimetres to work with: it's shaded as if they were four times that */
const shaded = (depth: number) => (depth < 0.1 ? depth * 4 : depth + 0.3);

/** Crest of a mass at a corner of the blocks, a little lower than between them. The same up and down for all masses there, so the higher one stays the higher one. */
const crestAt = (m: Mass, ni: number, nk: number) => m.top - 0.5 + hash(ni, nk, 3) * 0.5;

/** Blocks round a corner of the grid: [-x -z], [+x -z], [-x +z], [+x +z]; and their shared sides: which two, and along which axis they lie */
const SIDES = [[0, 1, 'x'], [2, 3, 'x'], [0, 2, 'z'], [1, 3, 'z']] as const;

/** Which way a corner moves back from its open sides, and whether it's an outside corner */
interface Way { dx: number; dz: number; corner: boolean }
const ways: Way[] = [];

/** `own` of the four blocks round a corner is the one it's drawn for; `solid` and `bare` are the ones with rock that high and with nothing to see (bits) */
function wayBack(own: number, solid: number, bare: number): Way {
  const key = own | (solid << 2) | (bare << 6);
  let way = ways[key];
  if (way) return way;
  // The rock that stands against it at that height
  let joined = 1 << own;
  for (let round = 0; round < 3; round++) {
    for (const [a, b] of SIDES) {
      const both = (1 << a) | (1 << b);
      if ((solid & both) === both && joined & both) joined |= both;
    }
  }
  let dx = 0;
  let dz = 0;
  for (const [a, b, axis] of SIDES) {
    const hasA = (joined >> a) & 1;
    if (hasA === ((joined >> b) & 1) || (bare >> (hasA ? b : a)) & 1) continue;
    if (axis === 'x') dx = hasA ? -1 : 1;
    else dz = hasA ? -1 : 1;
  }
  way = { dx, dz, corner: dx !== 0 && dz !== 0 && joined === 1 << own };
  ways[key] = way;
  return way;
}

/**
 * The rib at a corner of the blocks, as the mass on block `own` of the four round the corner draws it.
 * At any height it moves back from the sides that are open there, together with whatever rock stands
 * against it at that height: so masses side by side agree up to the crest of the lower one.
 */
function cornerRib(p: Plan, ni: number, nk: number, own: number): Rib {
  const o = p.map.outline!;
  const x = -o.half + ni * o.cell;
  const z = -o.half + nk * o.cell;
  const ids = [cellAt(p, ni - 1, nk - 1), cellAt(p, ni, nk - 1), cellAt(p, ni - 1, nk), cellAt(p, ni, nk)];
  const crests = ids.map((id) => (id >= 0 ? crestAt(p.masses[id]!, ni, nk) : -Infinity));
  const top = crests[own]!;
  const g = groundNear(p, x, z, 1.2);
  const h1 = hash(ni, nk, 11);
  const h2 = hash(ni, nk, 12);

  const bare = ids.reduce((bits, id, j) => bits | (id === BARE ? 1 << j : 0), 0);
  const back = (y: number) => wayBack(own, crests.reduce((bits, c, j) => bits | (c >= y - 1e-6 ? 1 << j : 0), 0), bare);

  // The crests of lower masses here are corners of the rib, so theirs ends exactly on it.
  const marks = [...new Set(crests)].filter((c) => c > g.lo && c <= top).sort((a, b) => a - b);
  const corner = back(top).corner;
  const low = g.hi + REACH;
  // An outside corner has a ledge of its own.
  const ledge = low + 0.4 + h2 * 1.6;
  const step = 0.2 + h1 * 0.25;
  // A crack goes straight back from where players can't reach, until it's deep enough.
  const ys = [Math.max(0, g.lo - 0.3), ...(back(low).corner ? [g.hi + 1.2 + h1 * 0.9] : [low, low + 1.5])];
  if (back(ledge).corner) ys.push(ledge, ledge + 0.32);
  if (corner && !marks.some((c) => c < top && c > top - 0.95)) ys.push(top - 0.5);
  const heights = [...ys.filter((y) => y < top && marks.every((c) => Math.abs(c - y) > 0.42)), ...marks].sort((a, b) => a - b);

  const vertAt = (y: number): { vert: Vert; depth: number } => {
    const b = back(y);
    const up = Math.max(0, y - low);
    let depth = b.corner
      ? (up > 0 ? 0.05 : (y > g.hi + 1 ? 0.01 : -0.03) + hash(ni, nk, Math.round(y * 10)) * 0.04) + Math.min(0.2, up * (0.02 + h1 * 0.05))
        + (y > ledge + 0.01 ? step : 0) + (y === top ? 0.2 : 0)
      : 0.07 + Math.min(1, up / 1.5) * (MAX_DEPTH - 0.1);
    // Where it comes free of lower rock it carries on from the crack between them.
    if (b.corner && y > Math.max(low, marks[0]!)) depth = Math.max(depth, 0.5);
    const s = shaded(depth);
    return { vert: { x: x + b.dx * depth, y, z: z + b.dz * depth, sx: x + b.dx * s, sz: z + b.dz * s }, depth };
  };
  const verts: Vert[] = [];
  heights.forEach((y, i) => {
    const { vert, depth } = vertAt(y);
    // It only starts to go back where players can't reach.
    if (depth > 0.1 && y > low && i > 0 && heights[i - 1]! < low - 0.1) verts.push(vertAt(low).vert);
    verts.push(vert);
  });
  return { verts, cornerLow: back(heights[0]!).corner, cornerTop: corner };
}

/** The corner of a tier, which stands on its own */
function tierRib(m: Mass, x: number, z: number, dx: number, dz: number): Rib {
  const a = Math.round(x * 100);
  const b = Math.round(z * 100);
  const top = m.top - 0.5 + hash(a, b, 3) * 0.5;
  const lean = 0.15 + hash(a, b, 4) * 0.3;
  const vert = (y: number, depth: number): Vert => ({ x: x + dx * depth, y, z: z + dz * depth, sx: x + dx * depth, sz: z + dz * depth });
  return {
    verts: [vert(m.box.y - 1.2, 0), vert(m.box.y + m.box.h * 0.4, lean * 0.5), vert(top - 0.5, lean), vert(top, lean + 0.25)],
    cornerLow: true, cornerTop: true,
  };
}

/** A rib from `y` up */
function from(rib: Vert[], y: number): Vert[] {
  let i = 0;
  while (i < rib.length && rib[i]!.y <= y) i++;
  if (i === 0 || i === rib.length) return rib.slice(Math.max(0, i - 1));
  const a = rib[i - 1]!;
  const b = rib[i]!;
  const t = (y - a.y) / (b.y - a.y);
  const mix = (u: number, v: number) => u + (v - u) * t;
  return [{ x: mix(a.x, b.x), y, z: mix(a.z, b.z), sx: mix(a.sx, b.sx), sz: mix(a.sz, b.sz) }, ...rib.slice(i)];
}

// ---------------------------------------------------------------- facets

/** Facets being gathered into one geometry, in arrays that are used again for the next one */
class Facets {
  private pos = new Float32Array(3 * 1024);
  private nor = new Float32Array(3 * 1024);
  private uv = new Float32Array(2 * 1024);
  private idx = new Uint16Array(3 * 1024);
  /** Corners and indices so far */
  corners = 0;
  indices = 0;

  corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): void {
    const i = this.corners++;
    if (i * 3 + 3 > this.pos.length) {
      const larger = (a: Float32Array) => {
        const b = new Float32Array(a.length * 2);
        b.set(a);
        return b;
      };
      this.pos = larger(this.pos);
      this.nor = larger(this.nor);
      this.uv = larger(this.uv);
    }
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.nor[i * 3] = nx; this.nor[i * 3 + 1] = ny; this.nor[i * 3 + 2] = nz;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.indices + 3 > this.idx.length) {
      const larger = new Uint16Array(this.idx.length * 2);
      larger.set(this.idx);
      this.idx = larger;
    }
    this.idx[this.indices++] = a;
    this.idx[this.indices++] = b;
    this.idx[this.indices++] = c;
  }

  /** What's been gathered, ready to start again; null if nothing */
  take(): THREE.BufferGeometry | null {
    if (!this.indices) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.corners * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, this.corners * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.corners * 2), 2));
    geo.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.indices), 1));
    this.corners = this.indices = 0;
    return geo;
  }
}
const KINDS = ['rock', 'dark', 'cap'] as const;
const FACETS: Record<Kind, Facets> = { rock: new Facets(), dark: new Facets(), cap: new Facets() };

/** Draws one mass: its facets by what they're painted in */
class Rock {
  /** Which way the texture runs across the facets now being drawn, and where it starts */
  private ax = 1;
  private az = 0;
  private u0 = 0;
  private v0 = 0;
  constructor(private readonly paints: Record<Kind, Paint>) {}

  done(): Dressed[] {
    const out: Dressed[] = [];
    for (const k of KINDS) {
      const geometry = FACETS[k].take();
      if (geometry) out.push({ ...this.paints[k], geometry });
    }
    return out;
  }

  /** Each column takes its own piece of the texture, so it doesn't repeat along the rock */
  grain(ax: number, az: number, seed: number): void {
    this.ax = ax;
    this.az = az;
    this.u0 = seed;
    this.v0 = seed * 7.3;
  }

  /** One flat facet of three or four corners, counter-clockwise from outside */
  facet(kind: Kind, a: Vert, b: Vert, c: Vert, d?: Vert): void {
    const e = d ?? a;
    // Across the diagonals: for a facet that isn't quite flat, the one normal in the middle.
    const px = c.x - a.x; const py = c.y - a.y; const pz = c.z - a.z;
    const qx = d ? d.x - b.x : a.x - b.x; const qy = e.y - b.y; const qz = d ? d.z - b.z : a.z - b.z;
    const gx = py * qz - pz * qy; const gy = pz * qx - px * qz; const gz = px * qy - py * qx;
    const area = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (area < 1e-5) return;
    const flat = gy / area > FLAT;
    // Shaded from the deeper relief, unless that turns it away from where it faces.
    const psx = c.sx - a.sx; const psz = c.sz - a.sz;
    const qsx = e.sx - b.sx; const qsz = e.sz - b.sz;
    let nx = py * qsz - psz * qy; let ny = psz * qsx - psx * qsz; let nz = psx * qy - py * qsx;
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (flat || l < 1e-5 || nx * gx + ny * gy + nz * gz < 0.5 * l * area) { nx = gx; ny = gy; nz = gz; l = area; }
    nx /= l; ny /= l; nz /= l;
    const to: Kind = flat ? 'cap' : kind;
    const out = FACETS[to];
    const tile = SURFACE_TILE[this.paints[to].surface] ?? 1;
    const first = out.corners;
    const put = (v: Vert) => (flat
      ? out.corner(v.x, v.y, v.z, nx, ny, nz, v.x / tile, -v.z / tile)
      : out.corner(v.x, v.y, v.z, nx, ny, nz, (v.x * this.ax + v.z * this.az) / tile + this.u0, v.y / tile + this.v0));
    put(a);
    put(b);
    put(c);
    out.triangle(first, first + 1, first + 2);
    if (!d) return;
    put(d);
    out.triangle(first, first + 2, first + 3);
  }

  /** The rock between two ribs, `a` on the left as you look at it. No facet goes from below `low` on one to above it on the other: it would cut in where players can reach. */
  between(kind: Kind, a: Vert[], b: Vert[], low = -Infinity): void {
    let i = 0;
    let j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
      const up = a[i + 1];
      const vp = b[j + 1];
      const ahead = a[i]!.y >= low;
      const level = ahead === b[j]!.y >= low;
      if (level && up && vp && Math.abs(up.y - vp.y) < 0.45) this.facet(kind, a[i++]!, b[j++]!, b[j]!, a[i]!);
      else if (up && (!vp || (level ? up.y < vp.y : !ahead))) this.facet(kind, a[i++]!, b[j]!, a[i]!);
      else this.facet(kind, a[i]!, b[j++]!, b[j]!);
    }
  }

  /** The top between its rim and the ridge line inside it, both running the same way */
  rim(a: Vert[], b: Vert[]): void {
    let i = 0;
    let j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
      const next = a[i + 1];
      const far = b[j + 1];
      if (next && (!far || apart(next, b[j]!) <= apart(a[i]!, far))) this.facet('rock', a[i++]!, a[i]!, b[j]!);
      else this.facet('rock', a[i]!, b[j + 1]!, b[j++]!);
    }
  }
}

// ---------------------------------------------------------------- faces

/** The four sides of a mass in turn: which way each faces (n), and which way it runs, left to right as you look at it (r) */
const FACES = [
  { nx: 0, nz: 1, rx: 1, rz: 0 },
  { nx: 1, nz: 0, rx: 0, rz: -1 },
  { nx: 0, nz: -1, rx: -1, rz: 0 },
  { nx: -1, nz: 0, rx: 0, rz: 1 },
] as const;
type FaceDir = (typeof FACES)[number];

/** A stretch of a mass's side with the same thing in front of it, starting at (x, z) */
interface Stretch {
  dir: FaceDir;
  x: number;
  z: number;
  length: number;
  a: Rib;
  b: Rib;
  /** Where the rock starts to show: null at the ground, else just under the top of the lower rock in front of it */
  above: number | null;
  /** Ground to keep to the box from, when it isn't the ground there (tiers) */
  foot?: number;
}

/** A corner of a column's profile: how high, and how far back at its left and right side */
interface Row { yl: number; yr: number; dl: number; dr: number }

/** How far back a profile is at a height, on one side of the column */
function depthAt(rows: Row[], y: number, right: boolean): number {
  for (let i = 1; i < rows.length; i++) {
    const hi = rows[i]!;
    const yh = right ? hi.yr : hi.yl;
    if (yh < y) continue;
    const lo = rows[i - 1]!;
    const yl = right ? lo.yr : lo.yl;
    const dl = right ? lo.dr : lo.dl;
    const dh = right ? hi.dr : hi.dl;
    return yh - yl < 1e-6 ? dh : dl + ((dh - dl) * clamp((y - yl) / (yh - yl), 0, 1));
  }
  const last = rows[rows.length - 1]!;
  return right ? last.dr : last.dl;
}

/** Draws a stretch of rock face and returns its crest, left to right */
function drawFace(p: Plan, rock: Rock, m: Mass, f: Stretch): Vert[] {
  const { dir, length: L, above } = f;
  const seedA = Math.round(f.x * 100);
  const seedB = Math.round(f.z * 100);
  const rnd = (n: number) => hash(seedA + dir.nx * 7, seedB + dir.nz * 7, n);
  const a = above === null ? f.a.verts : from(f.a.verts, above);
  const b = above === null ? f.b.verts : from(f.b.verts, above);

  /** How far a rib at the end of the face is at a height, from where the face starts and along (dx, dz) */
  const reach = (rib: Vert[], y: number, dx: number, dz: number) => {
    let i = 1;
    while (i < rib.length - 1 && rib[i]!.y < y) i++;
    const lo = rib[i - 1] ?? rib[0]!;
    const hi = rib[i] ?? lo;
    const t = hi.y - lo.y < 1e-6 ? 1 : clamp((y - lo.y) / (hi.y - lo.y), 0, 1);
    return (lo.x + (hi.x - lo.x) * t - f.x) * dx + (lo.z + (hi.z - lo.z) * t - f.z) * dz;
  };
  const along = (rib: Vert[], y: number) => reach(rib, y, dir.rx, dir.rz);
  // The ribs between keep in proportion to the two at the ends.
  const at = (s: number, y: number, depth: number): Vert => {
    const sa = along(a, y);
    const t = sa + (s / L) * (along(b, y) - sa);
    const x = f.x + dir.rx * t;
    const z = f.z + dir.rz * t;
    const d = shaded(depth);
    return { x: x - dir.nx * depth, y, z: z - dir.nz * depth, sx: x - dir.nx * d, sz: z - dir.nz * d };
  };

  /** The rib beside an end of the face: round an outside corner it can't go back much further than the corner does */
  const beside = (end: Vert[], gap: number, y: number, depth: number) => {
    const round = end === a ? along(a, y) > 0.02 : along(b, y) < L - 0.02;
    return at(end === a ? gap : L - gap, y, round ? Math.min(depth, reach(end, y, -dir.nx, -dir.nz) + gap * 0.8) : depth);
  };

  /** Banners on this stretch: [from, to, top]. The rock behind them stays flush. */
  const banners = above === null && f.foot === undefined
    ? p.banners.filter((c) => Math.abs((c.x - f.x) * dir.nx + (c.z - f.z) * dir.nz - 0.075) < 0.1).map((c) => {
      const mid = (c.x - f.x) * dir.rx + (c.z - f.z) * dir.rz;
      return [mid - 0.9, mid + 0.9, c.y + c.h] as const;
    }) : [];

  const count = Math.max(above === null ? Math.ceil(L / BROADEST) : 1, Math.round(L / (above === null ? p.column : p.column * 1.5) + (rnd(1) - 0.5) * 0.6));
  const edges = Array.from({ length: count + 1 }, (_, j) => (j === 0 ? 0 : j === count ? L : (L * (j + (rnd(20 + j) - 0.5) * 0.6)) / count));
  const crest: Vert[] = [a[a.length - 1]!];

  const profile = (j: number, s0: number, s1: number) => {
    const r = (n: number) => rnd(100 * (j + 1) + n);
    const mid = (s0 + s1) / 2;
    const g = f.foot !== undefined
      ? { lo: f.foot, hi: f.foot }
      : groundNear(p, f.x + dir.rx * mid, f.z + dir.rz * mid, Math.max(1, (s1 - s0) / 2));
    const flush = banners.reduce((y, [from, to, top]) => (from < s1 && to > s0 ? Math.max(y, top + 0.2) : y), 0);
    const low = g.hi + REACH;
    // Narrow columns get a calmer crest: a big step on a small top is a spike.
    const rough = clamp((s1 - s0 - 1) * 0.5, 0.25, 1.2);
    const top = Math.max(low + 0.5, flush + 0.4, m.top + (r(1) - (above === null ? 0.35 : 0.2)) * rough);
    const bottom = f.foot !== undefined ? m.box.y - 1.2 : above ?? Math.max(0, g.lo - 0.3);
    let dl = 0.01 + r(2) * 0.05;
    let dr = 0.01 + r(3) * 0.05;
    const tilt = (r(4) - 0.5) * 0.5;
    const rows: Row[] = [];
    if (above === null && f.foot === undefined) {
      // The foot spreads a little and turns about the same way as the face above it, with the edge between them askew: leaning out it would be a dark panel.
      const y = g.hi + 1.1 + r(5) * 0.9;
      const askew = (r(7) < 0.5 ? -1 : 1) * (0.3 + r(4) * 0.5);
      rows.push({ yl: bottom, yr: bottom, dl: dl - 0.015 - r(6) * 0.035, dr: dr - 0.015 - r(30) * 0.035 }, { yl: y - askew, yr: y + askew, dl, dr });
    } else rows.push({ yl: bottom, yr: bottom, dl, dr });
    /** How deep the next corner may be: the first above players' reach is still flush, and from there it goes back */
    const flushYet = () => (rows.length > 2 ? MAX_DEPTH : 0.075);
    const lowest = Math.max(low + 0.3, bottom + 0.5, flush);
    const highest = Math.min(top, m.top) - 1.3;
    const bedAt = (bed: number) => (bed + (hash(bed, 5) - 0.5) * 0.3 + (r(10 + bed) - 0.5) * 0.2) * BED;
    const ledges: [bed: number, y: number][] = [];
    for (let bed = Math.ceil(low / BED); bed * BED < top; bed++) {
      const y = bedAt(bed);
      if (y >= lowest && y <= highest && r(40 + bed) <= 0.62) ledges.push([bed, y]);
    }
    // A broad column isn't left plain where there's room for a ledge.
    if (!ledges.length && s1 - s0 > BROAD && lowest <= highest) {
      const bed = Math.round((lowest + highest) / 2 / BED);
      ledges.push([bed, clamp(bedAt(bed), lowest, highest)]);
    }
    for (const [bed, y] of ledges) {
      const lean = 0.02 + r(60 + bed) * 0.04;
      const step = 0.22 + r(80 + bed) * 0.28;
      const slope = tilt * 0.6;
      const most = flushYet();
      rows.push({ yl: y - slope, yr: y + slope, dl: Math.min(most, dl + lean), dr: Math.min(most, dr + lean) });
      dl = Math.min(MAX_DEPTH - 0.15, dl + lean + step * (0.7 + r(90 + bed) * 0.6));
      dr = Math.min(MAX_DEPTH - 0.15, dr + lean + step);
      const rise = 0.12 + step * 0.6;
      rows.push({ yl: y - slope + rise, yr: y + slope + rise, dl, dr });
    }
    const chop = 0.25 + r(8) * 0.35;
    const fall = (r(9) - 0.5) * rough * 0.5;
    // Beside an outside corner it comes down to the corner's own crest.
    let yl = j === 0 && f.a.cornerTop && !flush ? Math.min(top - fall, crest[0]!.y + 0.3) : top - fall;
    let yr = j === count - 1 && f.b.cornerTop && !flush ? Math.min(top + fall, b[b.length - 1]!.y + 0.3) : top + fall;
    // Not all on one side, or what's left is a spike.
    if (!flush) [yl, yr] = [Math.max(low + 0.5, Math.min(yl, yr + 0.8)), Math.max(low + 0.5, Math.min(yr, yl + 0.8))];
    rows.push({ yl: yl - chop, yr: yr - chop, dl: Math.min(flushYet(), dl + 0.03), dr: Math.min(flushYet(), dr + 0.03) });
    rows.push({ yl, yr, dl: Math.min(MAX_DEPTH, dl + chop * 0.6), dr: Math.min(MAX_DEPTH, dr + chop * 0.6) });
    return rows;
  };

  const startsAtCorner = above === null ? f.a.cornerLow : f.a.cornerTop;
  const endsAtCorner = above === null ? f.b.cornerLow : f.b.cornerTop;
  /** Up to where the rock keeps to the box, `s` along */
  const reached = (s: number) => (above === null && f.foot === undefined ? groundHeight(p.map.ground, f.x + dir.rx * s, f.z + dir.rz * s) + REACH - 0.15 : -Infinity);
  const gap = (j: number, n: number) => Math.min(0.15 + rnd(60 + j * 2 + n) * 0.3, L * 0.2);
  const columns = Array.from({ length: count }, (_, j) => profile(j, edges[j]!, edges[j + 1]!));
  const cracked = cracks();
  let left = a;
  for (let j = 0; j < count; j++) {
    const rows = columns[j]!;
    rock.grain(dir.rx, dir.rz, Math.floor(rnd(900 + j) * 97) / 13);
    const s0 = edges[j]! + gap(j, 0);
    const s1 = edges[j + 1]! - gap(j + 1, 1);
    const l = rows.map((w) => (j === 0 ? beside(a, s0, w.yl, w.dl) : at(s0, w.yl, w.dl)));
    rock.between(j === 0 ? (startsAtCorner ? 'rock' : 'dark') : cracked[j] ? 'dark' : 'rock', left, l, reached(edges[j]!));
    crest.push(l[l.length - 1]!);
    left = l;
    const r = rows.map((w) => (j === count - 1 ? beside(b, L - s1, w.yr, w.dr) : at(s1, w.yr, w.dr)));
    rock.between('rock', left, r, reached((s0 + s1) / 2));
    crest.push(r[r.length - 1]!);
    if (j === count - 1) {
      rock.between(endsAtCorner ? 'rock' : 'dark', r, b, reached(L));
      break;
    }
    if (cracked[j + 1]) {
      const c = crack(j + 1, rows, columns[j + 1]!);
      rock.between('dark', r, c, reached(edges[j + 1]!));
      crest.push(c[c.length - 1]!);
      left = c;
      if (above === null && f.foot === undefined && rnd(400 + j) < 0.4) drift(j + 1);
    } else left = r;
  }
  crest.push(b[b.length - 1]!);
  return crest;

  /** Which columns have a crack before them, and don't just step on from the last one: some by chance, and wherever the face would go on too long without */
  function cracks(): boolean[] {
    // Corners of a column with no ledge: its foot, if it has one, and its crest.
    const base = above === null && f.foot === undefined ? 4 : 3;
    const ledged = (j: number) => columns[j]!.length > base;
    let since = 0;
    return columns.map((_, j) => {
      const most = j > 0 && ledged(j - 1) && ledged(j) ? PLAIN_LEDGED : PLAIN;
      if (j === 0 || (rnd(300 + j) >= 0.5 && edges[j + 1]! - since <= most)) return false;
      since = edges[j]!;
      return true;
    });
  }

  /** A low bank of earth, sand or snow gathered at the foot of a crack */
  function drift(j: number): void {
    const r = (n: number) => rnd(420 + j * 9 + n);
    const w0 = 0.7 + r(0) * 0.7;
    const w1 = 0.7 + r(1) * 0.7;
    const high = 0.22 + r(2) * 0.2;
    // Shaded as if it stood well out from the rock: there's no room for it to.
    const spot = (t: number, up: number, out: number): Vert => {
      const s = clamp(edges[j]! + t, 0.05, L - 0.05);
      const x = f.x + dir.rx * s + dir.nx * out;
      const z = f.z + dir.rz * s + dir.nz * out;
      const y = groundHeight(p.map.ground, x + dir.nx * 0.1, z + dir.nz * 0.1) + up;
      return { x, y, z, sx: x + dir.nx * out * 6, sz: z + dir.nz * out * 6 };
    };
    const [l, a0, a1, e] = [spot(-w0, -0.06, 0.05), spot(-w0 * 0.5, -0.06, 0.075), spot(w1 * 0.5, -0.06, 0.075), spot(w1, -0.06, 0.05)];
    const [b0, b1] = [spot(-w0 * 0.4, high * (0.7 + r(3) * 0.3), 0.045), spot(w1 * 0.35, high * (0.7 + r(4) * 0.3), 0.045)];
    rock.facet('cap', l, a0, b0);
    rock.facet('cap', a0, a1, b1, b0);
    rock.facet('cap', a1, e, b1);
  }

  function crack(j: number, l: Row[], r: Row[]): Vert[] {
    const s = edges[j]!;
    const g = f.foot ?? groundNear(p, f.x + dir.rx * s, f.z + dir.rz * s, 1).hi;
    const top = Math.min(l[l.length - 1]!.yr, r[r.length - 1]!.yl) - 0.1 - rnd(320 + j) * 0.5;
    const low = g + REACH;
    const ys = [Math.min(l[0]!.yr, r[0]!.yl)];
    if (low > ys[0]! + 0.3 && low < top - 0.05) ys.push(low);
    for (let y = low + 1.6; y < top - 1; y += 3.2) if (y > ys[0]! + 0.3) ys.push(y);
    return [...ys, top].map((y, i) => {
      const depth = y <= low + 0.05 ? 0.075 : clamp(Math.max(depthAt(l, y, true), depthAt(r, y, false)) + 0.14, 0.075, MAX_DEPTH + 0.05);
      return at(s + (rnd(360 + j * 9 + i) - 0.5) * 0.2, y, depth);
    });
  }
}

/** The mass's top: from the rim of its faces up to a ridge, or a rough flat where it's wide */
function drawTop(rock: Rock, m: Mass, rims: Vert[][]): void {
  const { x0, x1, z0, z1 } = m;
  const w = x1 - x0;
  const d = z1 - z0;
  const alongX = w >= d;
  const inset = Math.min(Math.min(w, d) / 2, 1.3);
  const thin = Math.min(w, d) / 2 - inset < 0.2;
  const run = (alongX ? w : d) - inset * 2;
  const n = run < 0.5 ? 0 : Math.max(1, Math.round(run / 3));
  const seedA = Math.round(x0 * 100);
  const seedB = Math.round(z0 * 100);
  const spot = (i: number, row: 0 | 1): Vert => {
    const across = thin ? 0.5 : (row === 0 ? inset : (alongX ? d : w) - inset) / (alongX ? d : w);
    const jog = i === 0 || i === n ? 0 : (hash(seedA, seedB, 40 + i) - 0.5) * 0.5;
    const t = inset + (n ? (run * (i + jog)) / n : 0);
    const h = hash(seedA, seedB, (thin ? 0 : row * 50) + i);
    // Low at the ends: with the corners broken off round them a high one is a spike.
    const y = m.top + (!thin ? h * 0.6 : i === 0 || i === n ? 0.05 + h * 0.3 : 0.1 + h * h * 1.2);
    const x = alongX ? x0 + t : x0 + w * across;
    const z = alongX ? z1 - d * across : z0 + t;
    return { x, y, z, sx: x, sz: z };
  };
  const near = Array.from({ length: n + 1 }, (_, i) => spot(i, 0));
  const far = thin ? near : Array.from({ length: n + 1 }, (_, i) => spot(i, 1));
  const ends = (i: number, first: Vert[], second: Vert[]) => (thin ? [first[i]!] : [first[i]!, second[i]!]);
  // In the order of the faces, starting from the one that runs along `near`.
  const ridges = [near, ends(n, near, far), [...far].reverse(), ends(0, far, near)];
  rock.grain(1, 0, 0);
  for (let s = 0; s < 4; s++) {
    rock.rim(rims[s]!, ridges[alongX ? s : (s + 1) % 4]!);
  }
  if (!thin) for (let i = 0; i < n; i++) rock.facet('rock', near[i]!, near[i + 1]!, far[i + 1]!, far[i]!);
}

function drawMass(p: Plan, m: Mass): Dressed[] {
  const rock = new Rock(p.paints);
  const rims: Vert[][] = [];
  const starts = [[m.x0, m.z1], [m.x1, m.z1], [m.x1, m.z0], [m.x0, m.z0]] as const;
  if (m.tier) {
    const ribs = starts.map(([x, z], s) => {
      const f = FACES[s]!;
      return tierRib(m, x, z, f.rx - f.nx, f.rz - f.nz);
    });
    for (let s = 0; s < 4; s++) {
      const [x, z] = starts[s]!;
      const length = s % 2 === 0 ? m.x1 - m.x0 : m.z1 - m.z0;
      rims.push(drawFace(p, rock, m, { dir: FACES[s]!, x, z, length, a: ribs[s]!, b: ribs[(s + 1) % 4]!, above: null, foot: m.box.y - REACH + 0.2 }));
    }
    drawTop(rock, m, rims);
    return rock.done();
  }

  const { cell } = p.map.outline!;
  const corners = new Map<number, Rib>();
  for (let s = 0; s < 4; s++) {
    const dir = FACES[s]!;
    const [x, z] = starts[s]!;
    const blocks = s % 2 === 0 ? m.nw : m.nd;
    // The first corner of this side, on the grid.
    const ci = m.i + (s === 1 || s === 2 ? m.nw : 0);
    const ck = m.k + (s === 0 || s === 1 ? m.nd : 0);
    /** The rib `t` blocks along; `mine` is the block of this mass it's seen from */
    const ribAt = (t: number, mine: number): Rib => {
      const ni = ci + dir.rx * t;
      const nk = ck + dir.rz * t;
      const key = nk * 1000 + ni;
      let rib = corners.get(key);
      if (!rib) {
        // Which of the four blocks round the corner is ours: back from the face, and to the side of `mine`.
        const side = mine < t ? -1 : 1;
        const bx = dir.rx * side - dir.nx;
        const bz = dir.rz * side - dir.nz;
        rib = cornerRib(p, ni, nk, (bx > 0 ? 1 : 0) + (bz > 0 ? 2 : 0));
        corners.set(key, rib);
      }
      return rib;
    };
    /** What's in front of a block of this side: the lower mass there, INSIDE, BARE, or null under a higher one */
    const front = (t: number): number | null => {
      // The block just outside the face, from the corner's own numbers.
      const bi = ci + (dir.rx > 0 ? t : dir.rx < 0 ? -t - 1 : dir.nx > 0 ? 0 : -1);
      const bk = ck + (dir.rz > 0 ? t : dir.rz < 0 ? -t - 1 : dir.nz > 0 ? 0 : -1);
      const id = cellAt(p, bi, bk);
      return id >= 0 && p.masses[id]!.top >= m.top - 1e-6 ? null : id;
    };
    const rim: Vert[] = [];
    for (let t = 0; t < blocks;) {
      const what = front(t);
      const t0 = t;
      while (t < blocks && front(t) === what) t++;
      const a = ribAt(t0, t0);
      const b = ribAt(t, t - 1);
      const from = { x: x + dir.rx * t0 * cell, z: z + dir.rz * t0 * cell };
      const length = (t - t0) * cell;
      let crest: Vert[];
      if (what === null) {
        // Under higher rock: the top runs on into it, sinking, so there's no seam where that one steps back.
        const into = (s: number): Vert => {
          const px = from.x + dir.rx * s + dir.nx * 0.9;
          const pz = from.z + dir.rz * s + dir.nz * 0.9;
          return { x: px, y: m.top - 1, z: pz, sx: px, sz: pz };
        };
        // Well in from the ends, or it would stick out where the higher rock steps back.
        const middle = length < 2.6 ? [into(length / 2)] : [into(1.3), into(length - 1.3)];
        crest = [a.verts[a.verts.length - 1]!, ...middle, b.verts[b.verts.length - 1]!];
      } else if (what === BARE) {
        rock.grain(dir.rx, dir.rz, 0);
        rock.between('rock', a.verts, b.verts);
        crest = [a.verts[a.verts.length - 1]!, b.verts[b.verts.length - 1]!];
      } else {
        const above = what === INSIDE ? null : p.masses[what]!.top - 1.3;
        crest = drawFace(p, rock, m, { dir, ...from, length, a, b, above });
      }
      rim.push(...(rim.length ? crest.slice(1) : crest));
    }
    rims.push(rim);
  }
  drawTop(rock, m, rims);
  return rock.done();
}

// ---------------------------------------------------------------- banners

/** Cloth hanging from a pole in soft folds, its lower edge waving a little, all inside its box. Only its front: the rock is right behind it. */
function drawBanner(p: Plan | null, b: MapBox): Dressed[] {
  const acrossX = b.w > b.d;
  const width = acrossX ? b.w : b.d;
  const depth = acrossX ? b.d : b.w;
  // The rock is on the side away from the play area.
  const out = p ? facing(p, b) : 1;
  // Buried in other rock: its pole would stick out of it where that steps back.
  if (!out) return [];
  const f = acrossX ? { nx: 0, nz: out, rx: out, rz: 0 } : { nx: out, nz: 0, rx: 0, rz: -out };
  /** `s` across from the left, `e` out from the rock */
  const at = (s: number, y: number, e: number): Vert => {
    const x = b.x + f.rx * (s - width / 2) + f.nx * (e - depth / 2);
    const z = b.z + f.rz * (s - width / 2) + f.nz * (e - depth / 2);
    return { x, y, z, sx: x, sz: z };
  };
  const phase = hash(Math.round(b.x * 100), Math.round(b.z * 100)) * 6;
  const COLS = 7;
  const ROWS = 2;
  const top = b.y + b.h - 0.1;
  const cloth = FACETS.rock;
  const tile = SURFACE_TILE.plaster ?? 1;
  const inset = 0.05;
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
    const t = r / ROWS;
    const s = inset + ((width - inset * 2) * c) / COLS;
    const hem = b.y + 0.03 + (1 + Math.sin((s / width) * Math.PI * 3 + phase)) * 0.07;
    const loose = 0.012 + t * 0.03;
    const angle = (s / width) * Math.PI * 5 + phase + t * 0.8;
    const v = at(s, top + (hem - top) * t, depth * 0.6 + Math.sin(angle) * loose);
    const slope = (Math.cos(angle) * loose * Math.PI * 5) / width;
    const l = Math.sqrt(1 + slope * slope);
    cloth.corner(v.x, v.y, v.z, (f.nx - f.rx * slope) / l, 0, (f.nz - f.rz * slope) / l, s / tile, (v.y - b.y) / tile);
    if (r === ROWS || c === COLS) continue;
    const i = r * (COLS + 1) + c;
    const j = i + COLS + 1;
    cloth.triangle(i, j, i + 1);
    cloth.triangle(i + 1, j, j + 1);
  }
  const geometry = cloth.take()!;
  // The pole, in what the cracks are painted in: no material of its own.
  const paints = p?.paints ?? PAINTS.tiles;
  const pole = new Rock({ ...paints, cap: paints.dark });
  pole.grain(f.rx, f.rz, 0);
  const y0 = b.y + b.h - 0.12;
  const ring = [[0.03, 0.02], [0.03, 0.12], [0.1, 0.12], [0.1, 0.02]].map(([y, e]) => [at(0, y0 + y!, e!), at(width, y0 + y!, e!)] as const);
  for (let i = 0; i < 4; i++) {
    const [a, c] = ring[i]!;
    const [d, e] = ring[(i + 1) % 4]!;
    pole.facet('dark', a, c, e, d);
  }
  pole.facet('dark', ring[0]![0], ring[1]![0], ring[2]![0], ring[3]![0]);
  pole.facet('dark', ring[3]![1], ring[2]![1], ring[1]![1], ring[0]![1]);
  return [{ surface: b.surface, color: b.color, geometry }, ...pole.done()];
}

export const dressCliff: Dresser = (b, map) => {
  const plan = planOf(map);
  if (b.part === 'banner') return drawBanner(plan, b);
  const mass = plan?.byBox.get(b);
  if (!plan || !mass) return null;
  return drawMass(plan, mass);
};
