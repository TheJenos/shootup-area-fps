/*
 * The freestanding pieces of mapgen/objects.ts drawn as what they are: walls, barriers, pillars, and the
 * middle plaza's tower, fountain, tanks and ruin.
 *
 * All of them are cover, so up to where players get to, what's drawn stays within REACH of the box: base
 * and coping stand a little proud of it, panels lie a little behind it. Higher up they're freer.
 */

import * as THREE from 'three';
import { SURFACE_TILE, type BoxSurface } from '../textures';
import type { MapBox, MapData } from '../mapgen';
import type { Dressed, Dresser } from './types';

/** How far off the box anything a player can get at may be drawn (m) */
const REACH = 0.08;

/*
 * Colours that are on most maps already (the barriers' own, and what buildings.ts and cliffs.ts paint
 * with), so that pieces in them join a batch that's there and cost no draw call.
 */
interface Paint { surface: BoxSurface; color: number }
/** Bases and copings */
const STONE: Paint = { surface: 'concrete', color: 0xb9b6ad };
/** Openings, ladders and vents */
const DARK: Paint = { surface: 'metal', color: 0x2a3440 };
const YELLOW: Paint = { surface: 'metal', color: 0xc99a2e };
const WOOD: Paint = { surface: 'planks', color: 0x5a4330 };
const CREAM: Paint = { surface: 'plaster', color: 0xd8cdb8 };
/** Where render has come off a wall */
const BRICK: Paint = { surface: 'brick', color: 0xc9b79a };
/** Tower roofs, as on the buildings of that theme; slate where those are white, or it's lost against the pale sky */
const ROOFS: Record<string, Paint> = {
  'Dust Bowl': { surface: 'planks', color: 0xa8704a },
  'Dusk Yard': { surface: 'planks', color: 0x5f5878 },
  Frostbite: { surface: 'planks', color: 0x4f6172 },
};
const ROOF: Paint = { surface: 'planks', color: 0x9a6a50 };
/** Snow on the tops of things, as on the roofs in town and on the cliffs elsewhere; null where there's none */
const snow = (map: MapData): Paint | null =>
  (map.theme.surface !== 'snow' ? null : { surface: 'plaster', color: isTown(map) ? 0xf0f6fa : 0xf4f9fd });

const isTown = (map: MapData) => map.biome === 'Old Town';

type P3 = readonly [x: number, y: number, z: number];

/** A number 0..1 that depends only on where the box is and `n` */
function pick(b: MapBox, n: number): number {
  let h = Math.imul(Math.round(b.x * 100) + 0x2f1b, 0x9e3779b1) ^ Math.imul(Math.round(b.z * 100) + 0x6d2b, 0x85ebca6b) ^ Math.imul(n + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- building shapes

/** Where a kit's faces go: its box's middle, on its bottom, turned `turn` quarter turns */
interface Place { x: number; y: number; z: number; turn: number }

/** Flat faces in one texture and colour. x and z from the box's middle, y from its bottom. */
class Shape {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];
  private readonly tile: number;
  /** Moves the texture along by this much (m), to put its joints elsewhere */
  shift = 0;

  constructor(private readonly place: Place, readonly surface: BoxSurface, readonly color: number) {
    this.tile = SURFACE_TILE[surface] ?? 1;
  }

  /** A face, corners counter-clockwise seen from outside; `uv` in metres, or laid flat on it like on a box */
  face(p: readonly P3[], uv?: readonly (readonly [number, number])[]): void {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length]!;
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    });
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    nx /= len;
    ny /= len;
    nz /= len;
    // Along the ground, and up the face
    const flat = Math.hypot(nx, nz);
    const [tx, tz] = flat > 0.01 ? [nz / flat, -nx / flat] : [1, 0];
    const [bx, by, bz] = flat > 0.01 ? [ny * tz, nz * tx - nx * tz, -ny * tx] : [0, 0, -Math.sign(ny)];
    const { x, y, z, turn } = this.place;
    const cos = [1, 0, -1, 0][turn & 3]!;
    const sin = [0, 1, 0, -1][turn & 3]!;
    const first = this.pos.length / 3;
    const at = uv ?? p.map((a) => [a[0] * tx + a[2] * tz + this.shift, a[0] * bx + a[1] * by + a[2] * bz] as const);
    // Sheet metal is corrugated, but bars and edges aren't: they get a single stripe of the texture.
    const span = (n: 0 | 1) => Math.max(...at.map((c) => c[n])) - Math.min(...at.map((c) => c[n]));
    const plain = this.surface === 'metal' && !uv && Math.min(span(0), span(1)) < 0.3 ? 0.02 : 1;
    p.forEach((a, i) => {
      this.pos.push(x + a[0] * cos + a[2] * sin, y + a[1], z - a[0] * sin + a[2] * cos);
      this.nor.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      this.uv.push((at[i]![0] * plain) / this.tile, at[i]![1] / this.tile);
      if (i > 1) this.idx.push(first, first + i - 1, first + i);
    });
  }

  /** Rings of as many corners each, one above the other, joined by faces; `top` and `bottom` close it */
  loft(rings: readonly (readonly P3[])[], { top = true, bottom = false } = {}): void {
    for (let r = 1; r < rings.length; r++) {
      const lo = rings[r - 1]!;
      const hi = rings[r]!;
      lo.forEach((a, i) => {
        const j = (i + 1) % lo.length;
        this.face([a, lo[j]!, hi[j]!, hi[i]!]);
      });
    }
    if (top) this.face(rings[rings.length - 1]!);
    if (bottom) this.face([...rings[0]!].reverse());
  }

  /** The same for something round: [height, radius] from the bottom up, `sides` flat sides with one facing +z */
  round(profile: readonly (readonly [y: number, r: number])[], sides: number, { top = true, bottom = false, x = 0, z = 0 } = {}): void {
    const ring = ([y, r]: readonly [number, number]) => Array.from({ length: sides }, (_, i): P3 => {
      const a = ((i + 0.5) / sides) * Math.PI * 2;
      return [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
    });
    // The texture goes round a whole number of times, so it meets itself.
    const widest = Math.max(...profile.map((p) => p[1]));
    const around = Math.max(1, Math.round((widest * Math.PI * 2) / this.tile)) * this.tile;
    let up = profile[0]![0];
    for (let r = 1; r < profile.length; r++) {
      const [p, q] = [profile[r - 1]!, profile[r]!];
      const lo = ring(p);
      const hi = ring(q);
      const next = up + Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const [u0, u1] = [(i / sides) * around, ((i + 1) / sides) * around];
        this.face([lo[i]!, lo[j]!, hi[j]!, hi[i]!], [[u0, up], [u1, up], [u1, next], [u0, next]]);
      }
      up = next;
    }
    if (top) this.face(ring(profile[profile.length - 1]!));
    if (bottom) this.face(ring(profile[0]!).reverse());
  }

  /** A plain bar, without the faces named in `skip`: l(eft) r(ight) b(ottom) t(op) f(ront, +z) k (back) */
  bar(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skip = 'k'): void {
    const on = (side: string) => !skip.includes(side);
    if (on('f')) this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    if (on('k')) this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    if (on('r')) this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    if (on('l')) this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    if (on('t')) this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    if (on('b')) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  }

  /** A slat of a louvre facing +z: its foot at `z`, its top leaning `back` into the wall */
  slat(x0: number, x1: number, y0: number, y1: number, z: number, back: number): void {
    this.face([[x0, y0, z], [x1, y0, z], [x1, y1, z - back], [x0, y1, z - back]]);
    this.face([[x0, y0, z - back], [x1, y0, z - back], [x1, y0, z], [x0, y0, z]]);
    this.face([[x0, y0, z - back], [x0, y0, z], [x0, y1, z - back]]);
    this.face([[x1, y0, z], [x1, y0, z - back], [x1, y1, z - back]]);
  }

  /**
   * A wall facing +z at `z` with an opening in it, `depth` deep: an arch `rise` high over straight sides
   * (0: square), its back in `back`.
   */
  opening(
    [x0, x1, y0, y1]: readonly [number, number, number, number], z: number,
    { x = 0, width, sill, spring, rise = 0, depth }: { x?: number; width: number; sill: number; spring: number; rise?: number; depth: number },
    back: Shape,
  ): void {
    const [l, r] = [x - width / 2, x + width / 2];
    const steps = rise > 0 ? 6 : 1;
    const arch = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
      const a = Math.PI * (1 - i / steps);
      return [x + (Math.cos(a) * width) / 2, spring + Math.sin(a) * rise];
    });
    const quad = (ax: number, bx: number, lo: number, hi: number) => { if (bx - ax > 1e-4 && hi - lo > 1e-4) this.face([[ax, lo, z], [bx, lo, z], [bx, hi, z], [ax, hi, z]]); };
    quad(x0, l, y0, y1);
    quad(r, x1, y0, y1);
    quad(l, r, y0, sill);
    const edge: [number, number][] = [[l, sill], [r, sill], ...arch.slice(1).reverse(), [l, spring]];
    for (let i = 0; i < steps; i++) {
      const [a, b] = [arch[i]!, arch[i + 1]!];
      this.face([[a[0], a[1], z], [b[0], b[1], z], [b[0], y1, z], [a[0], y1, z]]);
    }
    edge.forEach((a, i) => {
      const b = edge[(i + 1) % edge.length]!;
      this.face([[a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], z - depth], [a[0], a[1], z - depth]]);
    });
    back.face(edge.map(([ex, ey]): P3 => [ex, ey, z - depth]));
  }

  build(): Dressed | null {
    if (!this.idx.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.idx);
    return { surface: this.surface, color: this.color, geometry };
  }
}

/** A box being dressed: one shape per texture and colour, all in the box's place */
class Kit {
  readonly place: Place;
  private readonly shapes = new Map<string, Shape>();

  constructor(b: MapBox) {
    this.place = { x: b.x, y: b.y, z: b.z, turn: 0 };
  }

  on({ surface, color }: Paint): Shape {
    const key = `${surface}:${color}`;
    let s = this.shapes.get(key);
    if (!s) this.shapes.set(key, (s = new Shape(this.place, surface, color)));
    return s;
  }

  /** Do something on several sides, each in turn facing +z */
  sides(turns: readonly number[], draw: (turn: number) => void): void {
    const from = this.place.turn;
    for (const t of turns) {
      this.place.turn = from + t;
      draw(t);
    }
    this.place.turn = from;
  }

  done(): Dressed[] {
    return [...this.shapes.values()].flatMap((s) => s.build() ?? []);
  }
}

const ALL = [0, 1, 2, 3];
const FRONT_BACK = [0, 2];

/** A rectangle's corners at height y, `a` and `b` its half-sizes along x and z, corners cut off by `cut` */
function rect(y: number, a: number, b: number, cut = 0): P3[] {
  if (!cut) return [[a, y, b], [a, y, -b], [-a, y, -b], [-a, y, b]];
  return [[a, y, b - cut], [a, y, -b + cut], [a - cut, y, -b], [-a + cut, y, -b], [-a, y, -b + cut], [-a, y, b - cut], [-a + cut, y, b], [a - cut, y, b]];
}

/** Half its length and half its thickness, with the kit turned so that it runs along x */
function runAlong(k: Kit, b: MapBox): [a: number, t: number] {
  if (b.d > b.w) k.place.turn = 1;
  return [Math.max(b.w, b.d) / 2, Math.min(b.w, b.d) / 2];
}

// ---------------------------------------------------------------- cover

/** Jersey barrier: a wide foot, sides that lean in, and slots for the forklift */
function lowWall(k: Kit, b: MapBox, map: MapData): void {
  const [a, t] = runAlong(k, b);
  const edge = rect(b.h - 0.06, a - 0.03, t - 0.05, 0.06);
  const top = rect(b.h, a - 0.07, t - 0.08, 0.05);
  const white = snow(map);
  k.on(b).loft([
    rect(0, a + 0.02, t + 0.06, 0.06),
    rect(0.16, a + 0.02, t + 0.06, 0.06),
    rect(0.4, a - 0.01, t - 0.03, 0.06),
    edge, ...(white ? [] : [top]),
  ], { top: !white });
  if (white) k.on(white).loft([edge, rect(b.h, a - 0.03, t - 0.05, 0.08), rect(b.h + 0.05, a - 0.1, t - 0.13, 0.08)]);
  const slot = k.on(DARK);
  k.sides(FRONT_BACK, () => {
    for (const x of [-a * 0.5, a * 0.5]) slot.bar(x - 0.17, x + 0.17, 0, 0.11, 0, t + 0.064, 'klrtb');
  });
}

/** Garden or yard wall: stone foot, piers and coping. Brick, or render with bricks showing where it's come off. */
function wall(k: Kit, b: MapBox, map: MapData): void {
  const [a, t] = runAlong(k, b);
  const rendered = b.surface === 'concrete';
  const body = k.on({ surface: rendered ? 'plaster' : b.surface, color: b.color });
  const stone = k.on(STONE);
  const wide = 0.5;
  const [deep, proud] = [t - 0.06, t + 0.03];
  const under = b.h - 0.17;
  stone.loft([rect(0, a + 0.06, t + 0.06), rect(0.24, a + 0.06, t + 0.06), rect(0.32, a - 0.02, deep - 0.02)], { top: false });
  const edge = rect(b.h - 0.05, a + 0.07, t + 0.07);
  const ridge = rect(b.h + 0.06, a - 0.08, 0.1);
  const white = snow(map);
  stone.loft([rect(under, a - 0.02, deep - 0.02), rect(under, a + 0.07, t + 0.07), edge, ...(white ? [] : [ridge])], { top: !white });
  if (white) k.on(white).loft([edge, ridge]);
  // Between the piers, some have a blind arch
  const arch = pick(b, 1) < 0.4 && b.h > 2.2;
  k.sides(FRONT_BACK, (turn) => {
    const panel = [-a, a, 0.3, under] as const;
    if (arch) body.opening(panel, t - 0.01, { width: 1.5, sill: 0.55, spring: under - 0.62, rise: 0.42, depth: 0.06 }, k.on(rendered ? BRICK : CREAM));
    else body.bar(...panel, 0, deep, 'klrtb');
    for (const x of a > 2.15 && !arch ? [-a + wide / 2, 0, a - wide / 2] : [-a + wide / 2, a - wide / 2]) {
      const outer = x < 0 ? 'l' : x > 0 ? 'r' : '';
      // Between the joints and holes of the texture
      stone.shift = 0.5 - x;
      stone.bar(x - wide / 2 - (x < 0 ? 0.02 : 0), x + wide / 2 + (x > 0 ? 0.02 : 0), 0.28, under, 0, proud, `ktb${outer}`);
    }
    if (!rendered || arch || pick(b, 2 + turn) > 0.7) return;
    // Bricks in the corner beside a pier, fewer the higher up
    const side = pick(b, 5 + turn) < 0.5 ? 1 : -1;
    const from = a - wide;
    for (let row = 0, long = 0.7 + pick(b, 7 + turn) * 0.5; long > 0.2; row++, long -= 0.18 + pick(b, 10 + row) * 0.35) {
      const [x0, x1] = side > 0 ? [from - long, from] : [-from, -from + long];
      k.on(BRICK).bar(x0, x1, 0.3 + row * 0.25, 0.55 + row * 0.25, 0, deep + 0.02, 'kb');
    }
  });
  stone.shift = 0.5;
  k.sides([1, 3], () => stone.bar(-proud, proud, 0.28, under, 0, a + 0.02, 'kblrt'));
}

/** A steel cabinet: concrete footing, corner posts, louvres and a door */
function cabinet(k: Kit, b: MapBox, map: MapData): void {
  const s = b.w / 2;
  const body = k.on(b);
  const dark = k.on(DARK);
  k.on(STONE).loft([rect(0, s + 0.06, s + 0.06), rect(0.2, s + 0.06, s + 0.06), rect(0.26, s - 0.07, s - 0.07)], { top: false });
  const edge = rect(b.h - 0.06, s + 0.07, s + 0.07);
  dark.loft([rect(b.h - 0.2, s - 0.07, s - 0.07), rect(b.h - 0.2, s + 0.07, s + 0.07), edge], { top: false });
  k.on(snow(map) ?? DARK).loft([edge, rect(b.h + 0.03, s - 0.05, s - 0.05)]);
  k.sides(ALL, (turn) => {
    body.bar(-s, s, 0.24, b.h - 0.2, 0, s - 0.05, 'klrtb');
    // Half of each corner post
    dark.bar(-s - 0.02, -s + 0.14, 0.22, b.h - 0.2, 0, s + 0.02, 'klbt');
    dark.bar(s - 0.14, s + 0.02, 0.22, b.h - 0.2, 0, s + 0.02, 'krbt');
    if (turn % 2) {
      const [w, lo, hi] = [s * 0.55, 1.5, 2.4];
      for (let i = 0; i < 4; i++) {
        const y = lo + ((hi - lo) * i) / 4;
        dark.slat(-w, w, y, y + 0.2, s + 0.03, 0.08);
      }
    } else {
      const w = s * 0.5;
      dark.bar(-w - 0.06, w + 0.06, 0.24, 2.36, 0, s - 0.02, 'kb');
      body.bar(-w, w, 0.32, 2.3, 0, s + 0.03, 'k');
      dark.bar(w - 0.2, w - 0.13, 1.1, 1.4, 0, s + 0.06, 'k');
      k.on(YELLOW).bar(-0.2, 0.2, 1.55, 1.95, 0, s + 0.045, 'k');
      dark.face([[-0.13, 1.61, s + 0.05], [0.13, 1.61, s + 0.05], [0, 1.88, s + 0.05]]);
    }
  });
}

/** A stone pier: stepped foot, sunk panels, cut corners and a capital */
function pier(k: Kit, b: MapBox, map: MapData): void {
  const s = b.w / 2;
  const body = k.on(b);
  const stone = k.on(STONE);
  // Joints at the corners rather than down the middle of the panels
  body.shift = 1;
  const top = b.h - 0.34;
  stone.loft([rect(0, s + 0.07, s + 0.07), rect(0.3, s + 0.07, s + 0.07), rect(0.38, s - 0.1, s - 0.1)], { top: false });
  stone.loft([
    rect(top, s - 0.1, s - 0.1), rect(top, s + 0.02, s + 0.02), rect(top + 0.1, s + 0.03, s + 0.03), rect(top + 0.14, s + 0.07, s + 0.07),
    rect(b.h - 0.05, s + 0.07, s + 0.07),
  ], { top: false });
  k.on(snow(map) ?? STONE).loft([rect(b.h - 0.05, s + 0.07, s + 0.07), rect(b.h + 0.02, s - 0.04, s - 0.04)]);
  const c = 0.08;
  k.sides(ALL, () => {
    body.opening([-s + c, s - c, 0.36, top], s, { width: s * 1.15, sill: 0.75, spring: top - 0.4, depth: 0.07 }, body);
    body.face([[s - c, 0.36, s], [s, 0.36, s - c], [s, top, s - c], [s - c, top, s]]);
  });
}

// ---------------------------------------------------------------- the middle's centrepieces

/** A clock and bell tower: door and slits, corner stones, clocks, and a belfry under the cap */
function bellTower(k: Kit, b: MapBox): void {
  const s = b.w / 2;
  const body = k.on({ surface: 'brick', color: b.color });
  const stone = k.on(STONE);
  const dark = k.on(DARK);
  const brass = k.on(YELLOW);
  const dial = k.on(CREAM);
  stone.loft([rect(0, s + 0.07, s + 0.07), rect(0.2, s + 0.07, s + 0.07), rect(0.26, s - 0.02, s - 0.02)], { top: false });
  // Bands between the storeys
  stone.loft([rect(3.86, s - 0.02, s - 0.02), rect(3.96, s + 0.16, s + 0.16), rect(4.12, s + 0.16, s + 0.16), rect(4.2, s - 0.02, s - 0.02)], { top: false });
  stone.loft([rect(5.72, s - 0.02, s - 0.02), rect(5.8, s + 0.12, s + 0.12), rect(5.94, s + 0.12, s + 0.12), rect(6, s - 0.02, s - 0.02)], { top: false });
  const hour = pick(b, 1) * Math.PI * 2;
  k.sides(ALL, (turn) => {
    // Ground floor: a door on two sides, a slit on the others
    const ground = [-s, s, 0.24, 3.9] as const;
    if (turn % 2) body.opening(ground, s, { width: 0.5, sill: 1.5, spring: 2.6, rise: 0.25, depth: REACH }, dark);
    else body.opening(ground, s, { width: 1.2, sill: 0.26, spring: 1.8, rise: 0.6, depth: REACH }, k.on(WOOD));
    // Clock
    body.bar(-s, s, 4.1, 5.8, 0, s, 'klrtb');
    const cy = 4.96;
    const disc = (r: number, n: number) => Array.from({ length: n }, (_, i): [number, number] => {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      return [Math.cos(a) * r, cy + Math.sin(a) * r];
    });
    const [rim, inner] = [disc(0.66, 12), disc(0.54, 12)];
    rim.forEach((p, i) => {
      const q = rim[(i + 1) % 12]!;
      const [c, d] = [inner[i]!, inner[(i + 1) % 12]!];
      stone.face([[p[0], p[1], s + 0.1], [q[0], q[1], s + 0.1], [d[0], d[1], s + 0.1], [c[0], c[1], s + 0.1]]);
      stone.face([[p[0], p[1], s], [q[0], q[1], s], [q[0], q[1], s + 0.1], [p[0], p[1], s + 0.1]]);
      stone.face([[d[0], d[1], s + 0.06], [c[0], c[1], s + 0.06], [c[0], c[1], s + 0.1], [d[0], d[1], s + 0.1]]);
    });
    dial.face(inner.map(([x, y]): P3 => [x, y, s + 0.06]));
    const hand = (angle: number, from: number, to: number, half: number) => {
      const [dx, dy] = [Math.sin(angle), Math.cos(angle)];
      const at = (along: number, side: number): P3 => [dx * along + dy * side, cy + dy * along - dx * side, s + 0.075];
      dark.face([at(from, half), at(to, half), at(to, -half), at(from, -half)]);
    };
    hand(hour, -0.08, 0.3, 0.035);
    hand(hour * 12, -0.08, 0.45, 0.025);
    for (const q of ALL) hand((q * Math.PI) / 2, 0.4, 0.5, 0.025);
    // Belfry
    body.opening([-s, s, 5.9, b.h], s, { width: 1.7, sill: 6.15, spring: 6.75, rise: 0.8, depth: 0.5 }, dark);
    stone.bar(-1, 1, 6.03, 6.17, s - 0.5, s + 0.1);
    stone.bar(-0.14, 0.14, 7.48, 7.84, s - 0.1, s + 0.08);
    // Half the bell, in front of the dark
    const bell: [number, number][] = [[6.42, 0.46], [6.5, 0.42], [6.7, 0.32], [7, 0.26], [7.12, 0.14]];
    const point = ([y, r]: [number, number], i: number): P3 => [-Math.cos((i / 6) * Math.PI) * r, y, s - 0.5 + Math.sin((i / 6) * Math.PI) * r];
    for (let j = 1; j < bell.length; j++) {
      for (let i = 0; i < 6; i++) brass.face([point(bell[j - 1]!, i), point(bell[j - 1]!, i + 1), point(bell[j]!, i + 1), point(bell[j]!, i)]);
    }
    dark.face(Array.from({ length: 7 }, (_, i) => point(bell[0]!, 6 - i)));
    dark.bar(-0.75, 0.75, 7.12, 7.22, s - 0.5, s - 0.36, 'klr');
    // Corner stones, long and short by turns: this side's half of each
    for (const [from, count] of [[0.26, 8], [4.2, 3]] as const) {
      for (let i = 0; i < count; i++) {
        const [long, short] = i % 2 ? [0.32, 0.56] : [0.56, 0.32];
        const [y0, y1] = [from + i * 0.45, from + (i + 1) * 0.45 - 0.03];
        stone.bar(-s - 0.05, -s + long, y0, y1, s, s + 0.05, 'kl');
        stone.bar(s - short, s + 0.05, y0, y1, s, s + 0.05, 'kr');
      }
    }
  });
}

/** Its cap: a cornice, corner posts and a steep roof */
function bellTowerTop(k: Kit, b: MapBox, map: MapData): void {
  const s = b.w / 2;
  const cap = k.on(b);
  cap.loft([rect(0, s - 0.35, s - 0.35), rect(0, s - 0.14, s - 0.14), rect(0.2, s - 0.1, s - 0.1), rect(0.28, s + 0.02, s + 0.02), rect(0.5, s + 0.02, s + 0.02), rect(b.h, s - 0.08, s - 0.08)]);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const at = (y: number, r: number): P3[] => rect(y, r, r).map((p): P3 => [p[0] + x * (s - 0.26), p[1], p[2] + z * (s - 0.26)]);
      cap.loft([at(b.h, 0.16), at(b.h + 0.42, 0.16), at(b.h + 0.42, 0.21), at(b.h + 0.5, 0.21), at(b.h + 0.85, 0.01)], { top: false });
    }
  }
  roof(k, b.h, s - 0.12, 2.9, map);
}

/** A roof with eaves over a square, in shingles, and a ball on its tip */
function roof(k: Kit, y: number, s: number, h: number, map: MapData): void {
  const tiles = k.on(ROOFS[map.theme.name] ?? ROOF);
  const [eaves, bend] = [rect(y + 0.2, s, s), rect(y + 0.75, s * 0.66, s * 0.66)];
  tiles.loft([rect(y, s - 0.5, s - 0.5), rect(y + 0.12, s, s), eaves], { top: false, bottom: true });
  // Snow stays where it's less steep.
  k.on(snow(map) ?? tiles).loft([eaves, bend], { top: false });
  tiles.loft([bend, rect(y + h, 0.05, 0.05)], { top: false });
  const brass = k.on(YELLOW);
  brass.round([[y + h - 0.12, 0.04], [y + h + 0.02, 0.14], [y + h + 0.16, 0.14], [y + h + 0.3, 0.04], [y + h + 0.85, 0.015]], 6);
}

/** A timber lookout: posts and braces round a clad core, a lookout under the cap */
function lookout(k: Kit, b: MapBox): void {
  const s = b.w / 2;
  const body = k.on(b);
  const wood = k.on(WOOD);
  const dark = k.on(DARK);
  k.on(STONE).loft([rect(0, s + 0.07, s + 0.07), rect(0.24, s + 0.07, s + 0.07), rect(0.3, s - 0.07, s - 0.07)], { top: false });
  k.sides(ALL, () => {
    body.bar(-s, s, 0.28, 5.7, 0, s - 0.05, 'klrtb');
    body.opening([-s, s, 5.7, b.h], s - 0.05, { width: 2, sill: 6.2, spring: 7.3, depth: 0.5 }, dark);
    wood.bar(-s - 0.05, -s + 0.25, 0.26, b.h, s - 0.1, s + 0.05, 'kltb');
    wood.bar(s - 0.25, s + 0.05, 0.26, b.h, s - 0.1, s + 0.05, 'krtb');
    for (const y of [2.9, 5.6]) wood.bar(-s + 0.2, s - 0.2, y, y + 0.22, 0, s + 0.02, 'klr');
    wood.bar(-1.15, 1.15, 6.1, 6.22, s - 0.3, s + 0.12);
    const [w, half] = [s - 0.25, 0.09];
    for (const [lo, hi] of [[0.4, 2.9], [3.12, 5.6]] as const) {
      for (const d of [-1, 1]) {
        const p: P3[] = [[-w * d, lo, s - 0.01], [-w * d + half * 2, lo, s - 0.01], [w * d, hi, s - 0.01], [w * d - half * 2, hi, s - 0.01]];
        wood.face(d > 0 ? p : [[w, lo, s - 0.015], [-w, hi, s - 0.015], [-w - half * 2, hi, s - 0.015], [w - half * 2, lo, s - 0.015]]);
      }
    }
  });
}

/** Its cap: a deck with a rail, and a tent roof on four posts */
function lookoutTop(k: Kit, b: MapBox, map: MapData): void {
  const s = b.w / 2;
  const wood = k.on(WOOD);
  k.on(b).loft([rect(0, s - 0.4, s - 0.4), rect(0, s - 0.1, s - 0.1), rect(0.2, s, s), rect(b.h, s, s)]);
  k.sides(ALL, () => {
    wood.bar(s - 0.22, s - 0.08, b.h, b.h + 1.9, s - 0.22, s - 0.08, 'tb');
    for (const y of [0.45, 0.9]) wood.bar(-s + 0.2, s - 0.2, b.h + y, b.h + y + 0.1, s - 0.19, s - 0.11, 'lr');
  });
  roof(k, b.h + 1.8, s + 0.1, 1.5, map);
}

/** The fountain's basin. The water's surface is gfx/water.ts's, just above the box's top: the rim holds it in. */
function basin(k: Kit, b: MapBox): void {
  const r = b.w / 2;
  const s = k.on(b);
  s.round([[0, r], [0.14, r], [0.2, r - 0.04], [b.h - 0.16, r - 0.04], [b.h - 0.13, r], [b.h + 0.02, r], [b.h + 0.06, r - 0.05], [b.h + 0.06, r * 0.86], [b.h - REACH, r * 0.84]], 20);
}

/** Up from the basin to the bowl */
function column(k: Kit, b: MapBox): void {
  const r = b.w / 2;
  k.on(b).round([
    [0.6, r], [0.94, r], [1, r - 0.05], [b.h - 0.44, r - 0.05], [b.h - 0.4, r], [b.h - 0.3, r], [b.h - 0.26, r - 0.05], [b.h - 0.12, r - 0.05], [b.h, r],
  ], 12, { top: false });
}

/** The bowl, water in it, and a knob on a thin neck. (Bullets stop at the box: under it the bowl is as wide as that, and over it there's little.) */
function bowl(k: Kit, b: MapBox): void {
  const r = b.w / 2;
  const s = k.on(b);
  s.round([[0, 0.5], [0, r - 0.05], [0.16, r - 0.05], [0.2, r], [b.h, r], [b.h + 0.03, r - 0.06], [b.h + 0.03, r - 0.16], [b.h - 0.08, r - 0.2]], 16, { top: false });
  const water = Array.from({ length: 16 }, (_, i): P3 => [Math.sin((i / 8) * Math.PI) * (r - 0.17), b.h - 0.05, Math.cos((i / 8) * Math.PI) * (r - 0.17)]);
  k.on(DARK).face(water, water.map((p) => [0, p[2]]));
  s.round([[b.h - 0.06, 0.24], [b.h + 0.05, 0.24], [b.h + 0.08, 0.07], [b.h + 0.24, 0.06], [b.h + 0.32, 0.12], [b.h + 0.42, 0.1], [b.h + 0.55, 0.02]], 8);
}

/** A storage tank: hoops, a ladder up to the hatch on its dome, a valve */
function tank(k: Kit, b: MapBox): void {
  const r = b.w / 2;
  const body = k.on(b);
  const dark = k.on(DARK);
  const paint = k.on(YELLOW);
  k.place.turn = Math.floor(pick(b, 1) * 4);
  k.on(STONE).round([[0, r], [0.22, r], [0.28, r - 0.05]], 16, { top: false });
  const hoop = (y: number): [number, number][] => [[y, r - 0.05], [y + 0.03, r], [y + 0.13, r], [y + 0.16, r - 0.05]];
  body.round([[0.26, r - 0.05], ...hoop(1.3), ...hoop(2.85)], 16, { top: false });
  paint.round([[3.01, r - 0.05], [3.7, r - 0.05]], 16, { top: false });
  body.round([
    [3.7, r - 0.05], [b.h - 0.16, r - 0.05], [b.h - 0.13, r], [b.h, r], [b.h + 0.02, r - 0.08], [b.h + 0.26, r * 0.72], [b.h + 0.42, r * 0.34], [b.h + 0.42, 0.34], [b.h + 0.56, 0.34],
  ], 16);
  // Ladder
  const [lo, hi] = [0.4, b.h + 0.5];
  for (const x of [-0.25, 0.2]) {
    dark.bar(x, x + 0.05, lo, hi, r + 0.005, r + 0.055, 'b');
    dark.bar(x, x + 0.05, hi - 0.05, hi, r * 0.7, r + 0.01, 'kf');
  }
  for (let y = lo + 0.2; y < hi; y += 0.36) dark.bar(-0.2, 0.2, y, y + 0.05, r + 0.005, r + 0.045, 'lr');
  // Outlet with its wheel, round the side
  k.sides([1], () => {
    dark.round([[0.5, 0.2], [0.98, 0.2]], 6, { z: r - 0.15 });
    const ring = (at: number, z: number) => Array.from({ length: 8 }, (_, i): P3 => [Math.cos((i / 4) * Math.PI) * at, 1.02 + Math.sin((i / 4) * Math.PI) * at, z]);
    // Round the wheel's rim: out along the front, back along the outside, in and out again
    const loops = [ring(0.17, r + 0.055), ring(0.24, r + 0.055), ring(0.24, r + 0.015), ring(0.17, r + 0.015)];
    loops.forEach((from, n) => {
      const to = loops[(n + 1) % 4]!;
      from.forEach((p, i) => paint.face([p, to[i]!, to[(i + 1) % 8]!, from[(i + 1) % 8]!]));
    });
    paint.bar(-0.165, 0.165, 1, 1.04, r + 0.02, r + 0.05, 'lr');
    paint.bar(-0.02, 0.02, 0.855, 1.185, r + 0.021, r + 0.051, 'tb');
  });
}

/** The pump between the tanks: louvres on two sides, gauges and a switch box on the others, a flange on top */
function pump(k: Kit, b: MapBox): void {
  const s = b.w / 2;
  const body = k.on(b);
  const dark = k.on(DARK);
  const stone = k.on(STONE);
  stone.loft([rect(0, s + 0.06, s + 0.06), rect(0.14, s + 0.06, s + 0.06), rect(0.18, s - 0.2, s - 0.2)], { top: false });
  const lid = b.h - 0.12;
  body.loft([rect(0.16, s - 0.04, s - 0.04, 0.08), rect(lid, s - 0.04, s - 0.04, 0.08)], { top: false });
  body.loft([rect(lid, s - 0.04, s - 0.04, 0.08), rect(lid, s + 0.04, s + 0.04, 0.08), rect(b.h - 0.04, s + 0.04, s + 0.04, 0.08), rect(b.h, s - 0.02, s - 0.02, 0.08)]);
  dark.round([[b.h - 0.01, 0.55], [b.h + 0.03, 0.55], [b.h + 0.03, 0.36], [b.h + 0.07, 0.36]], 10);
  k.sides(ALL, (turn) => {
    for (const x of [-s + 0.16, s - 0.16]) dark.bar(x - 0.05, x + 0.05, 0.16, lid, 0, s, 'ktb');
    if (turn % 2) {
      for (let y = 0.28; y < 0.8; y += 0.13) dark.slat(-0.75, 0.75, y, y + 0.12, s + 0.03, 0.07);
      return;
    }
    dark.bar(-0.78, 0.2, 0.42, 0.86, 0, s + 0.02, 'k');
    for (const x of [-0.6, -0.29, 0.02]) {
      const dial = (r: number, z: number) => Array.from({ length: 8 }, (_, i): P3 => [x + Math.cos((i / 4) * Math.PI) * r, 0.65 + Math.sin((i / 4) * Math.PI) * r, z]);
      stone.face(dial(0.11, s + 0.03));
      dark.face([[x - 0.015, 0.64, s + 0.035], [x + 0.015, 0.64, s + 0.035], [x + 0.06, 0.72, s + 0.035]]);
    }
    k.on(YELLOW).bar(0.42, 0.74, 0.4, 0.86, 0, s + 0.06, 'k');
    dark.bar(0.55, 0.61, 0.56, 0.72, 0, s + 0.075, 'k');
  });
}

// ---------------------------------------------------------------- ruin

/** The cliffs' own stone (cliffs.ts), and what grows or settles on top */
const MASONRY = ((): Record<MapData['theme']['surface'] | 'grass', { stone: Paint; dark: Paint; cap: Paint }> => {
  const of = (stone: number, dark: number, surface: BoxSurface, cap: number) => ({
    stone: { surface: 'plaster' as const, color: stone }, dark: { surface: 'plaster' as const, color: dark }, cap: { surface, color: cap },
  });
  return {
    hard: of(0xb3aa9a, 0x6f685c, 'plaster', 0xd8cfbc),
    sand: of(0xc29a6c, 0x7c5b3e, 'plaster', 0xe6c791),
    snow: of(0x93a0ae, 0x566372, 'plaster', 0xf4f9fd),
    grass: of(0xa39d90, 0x5f5a50, 'grass', 0x7fae58),
  };
})();

/** A corner of a course seen from above, and where it goes at the joints over and under it */
interface Corner { x: number; z: number; jx: number; jz: number; up: number; stone: Shape | null; end?: true }

/**
 * Broken masonry: courses of rough stones, each right through the wall. The stones of the top course stand
 * a little above the box, with corners knocked off: narrow ones, so it hides you as well as the box says.
 */
function ruin(k: Kit, b: MapBox, map: MapData): void {
  const [a, t] = runAlong(k, b);
  const look = MASONRY[map.theme.floorTexture === 'grass' ? 'grass' : map.theme.surface];
  const rows = 5;
  const tall = b.h / rows;
  const cut = 0.045;
  // The joints lie as deep behind the box's faces as anything may.
  const [ja, jt] = [a - REACH, t - REACH];
  for (let row = 0; row < rows; row++) {
    const v = (n: number) => pick(b, 100 + row * 40 + n);
    const last = row === rows - 1;
    const [y0, y1] = [row * tall, (row + 1) * tall];
    const joints = (row % 2 ? [-0.42, 0.42] : [0]).map((at, i) => at * a + (v(i) - 0.5) * 0.4);
    const ends = [-a + 0.03 - v(2) * 0.08, ...joints, a - 0.03 + v(3) * 0.08];
    const front: Corner[] = [];
    const back: Corner[] = [];
    for (let i = 1; i < ends.length; i++) {
      const stone = k.on(v(i + 4) < 0.22 ? look.dark : look.stone);
      const [from, to] = [ends[i - 1]! + cut, ends[i]! - cut];
      const up = last ? 0.02 + v(i + 8) * 0.05 : 0;
      const across: [x: number, up: number][] = [[from, up], [to, up]];
      if (last && v(i + 12) < 0.6) {
        if (v(i + 16) < 0.5) across.splice(0, 1, [from, -0.08], [from + 0.14, up]);
        else across.splice(1, 1, [to - 0.14, up], [to, -0.08]);
      }
      const [df, db] = [t - 0.03 + v(i + 20) * 0.09, t - 0.03 + v(i + 24) * 0.09];
      for (const [x, h] of across) {
        const jx = Math.max(-ja, Math.min(ja, x));
        front.push({ x, z: df, jx, jz: jt, up: h, stone });
        back.push({ x, z: -db, jx, jz: -jt, up: h, stone });
      }
      if (i === ends.length - 1) continue;
      const joint = { x: ends[i]!, jx: ends[i]!, up: last ? -0.06 : 0, stone: null };
      front.push({ ...joint, z: jt, jz: jt });
      back.push({ ...joint, z: -jt, jz: -jt });
    }
    const n = front.length;
    // Moss, sand or snow over the edge of some of them
    const grown = map.theme.surface === 'snow' || v(30) < 0.6;
    // Round the course as rect() goes, with the corners at its ends cut off
    const corner = (p: Corner, e: 1 | -1): Corner => ({ ...p, x: p.x + e * cut, z: p.z - Math.sign(p.z) * cut, jx: e * ja, end: true });
    const outline = [corner(front[n - 1]!, 1), corner(back[n - 1]!, 1), ...[...back].reverse(), corner(back[0]!, -1), corner(front[0]!, -1), ...front];
    const joint = (y: number) => (p: Corner): P3 => [p.jx, y, p.jz];
    const face = (y: number) => (p: Corner): P3 => [p.x, y, p.z];
    const lid = (p: Corner): P3 => [p.end ? p.x - Math.sign(p.x) * cut : p.x, y1 + p.up, p.end || !p.stone ? p.z : p.z - Math.sign(p.z) * cut];
    const rings = [joint(y0), face(y0 + cut), ...(last ? [face(y1 - 0.1), lid] : [face(y1 - cut), joint(y1)])];
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const stone = (p.stone ?? q.stone)!;
      for (let r = 1; r < rings.length; r++) {
        const over = last && r === rings.length - 1 && grown;
        (over ? k.on(look.cap) : stone).face([rings[r - 1]!(p), rings[r - 1]!(q), rings[r]!(q), rings[r]!(p)]);
      }
    });
    // Closed over in strips from front to back, as its height changes from stone to stone
    if (last) for (let i = 1; i < n; i++) k.on(look.cap).face([lid(front[i - 1]!), lid(front[i]!), lid(back[i]!), lid(back[i - 1]!)]);
  }
}

// ----------------------------------------------------------------

export const dressStructure: Dresser = (b, map) => {
  const k = new Kit(b);
  switch (b.part) {
    case 'low-wall': lowWall(k, b, map); break;
    case 'wall': wall(k, b, map); break;
    case 'pillar': (b.surface === 'metal' ? cabinet : pier)(k, b, map); break;
    case 'tower': if (isTown(map)) bellTower(k, b); else lookout(k, b); break;
    case 'tower-top': (isTown(map) ? bellTowerTop : lookoutTop)(k, b, map); break;
    case 'basin': basin(k, b); break;
    case 'column': column(k, b); break;
    case 'bowl': bowl(k, b); break;
    case 'tank': tank(k, b); break;
    case 'plinth': pump(k, b); break;
    case 'ruin': ruin(k, b, map); break;
    default: return null;
  }
  return k.done();
};
