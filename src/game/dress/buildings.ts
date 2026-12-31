/*
 * The buildings that wall in Old Town and Refinery maps, what's on their faces, and the huts.
 *
 * A mass is drawn as a row of houses (town) or halls (refinery), each with its own roof; its window
 * strips as shop fronts and windows, its team stripe as an awning or a girder. Only what the play area
 * can see is drawn, and all of it out of flat quads, few to a piece: a map has some 2,000 windows.
 */

import * as THREE from 'three';
import { groundRange, type MapBox, type MapData } from '../mapgen';
import { SURFACE_TILE, type BoxSurface } from '../textures';
import type { Dressed, Dresser } from './types';

// ---------------------------------------------------------------- colours

interface Paint {
  surface: BoxSurface;
  color: number;
  /** The texture held at one calm spot, this far across it: for smooth things (glass, pipes) out of the corrugated sheet */
  even?: number;
}

const inks = new Map<string, Paint>();
/** The one Paint there is of a texture and colour (what's drawn is gathered by it) */
function ink(surface: BoxSurface, color: number, even?: number): Paint {
  const key = `${surface}:${color}:${even ?? ''}`;
  let paint = inks.get(key);
  if (!paint) inks.set(key, (paint = { surface, color, ...(even !== undefined ? { even } : {}) }));
  return paint;
}

/** Even spots across the corrugated sheet: the crest of a rib and the trough beside it, which is darker; no rust near either */
const CREST = 0.025;
const TROUGH = 0.075;
/** How far up the texture they are, and how much of it they take in */
const SPOT = { v: 0.8, size: 0.002 };

// Most of these are on the map anyway (walls, doors, low walls): only the roofs, the shutters, the
// refinery's yellow and the lit windows cost draw calls of their own.
const STONE = ink('concrete', 0xb9b6ad);
const CREAM = ink('plaster', 0xd8cdb8);
const WOOD = ink('planks', 0x5a4330);
const BRICK = ink('brick', 0xc9b79a);
/** Glass, and dark steel; shop windows are a shade darker, with a streak of light across them */
const DARK = ink('metal', 0x2a3440, CREST);
const SHADE = ink('metal', 0x2a3440, TROUGH);
const SHEET = ink('metal', 0x2a3440);
const STEEL = ink('metal', 0x7d8597, CREST);
const CURB = ink('concrete', 0x8a8a86);
const YELLOW = ink('metal', 0xc99a2e, CREST);
const LIT = ink('plaster', 0xffd48a);
/** Posts, frames and eaves of wooden huts: their walls are dark, in the shade nearly black */
const PALE = ink('planks', 0xd9c7a0);
/** On huts out in the hills, as on the cliffs there */
const SNOW = ink('plaster', 0xf4f9fd);

/** Roof tiles (boards laid along the eaves read as courses of them) and shutters, by theme */
const TOWN_COLORS: Record<string, { roof: Paint; shutter: Paint }> = {
  'Training Yard': { roof: ink('planks', 0x9a6a50), shutter: ink('planks', 0x4f7a6a) },
  'Dust Bowl': { roof: ink('planks', 0xa8704a), shutter: ink('planks', 0x4f8a80) },
  'Dusk Yard': { roof: ink('planks', 0x5f5878), shutter: ink('planks', 0x5a8078) },
  // Snow lies on the roofs.
  Frostbite: { roof: ink('plaster', 0xf0f6fa), shutter: ink('planks', 0x8a6a45) },
};

// ---------------------------------------------------------------- drawing

/** A wall looked at from outside: u runs right along it, y up, o out of it toward you */
interface Frame {
  /** The axis it faces along, where it stands on that, and which way it faces */
  axis: 'x' | 'z';
  at: number;
  out: 1 | -1;
  /** u is the map's other axis (1), or runs against it (-1) */
  dir: 1 | -1;
}

const facing = (axis: 'x' | 'z', at: number, out: 1 | -1): Frame => ({ axis, at, out, dir: (axis === 'z') === (out === 1) ? 1 : -1 });
/** From a span along the map's axis to one in u, left end first */
const toU = (f: Frame, from: number, to: number): [number, number] => (f.dir === 1 ? [from, to] : [-to, -from]);

const FRONT = 1;
const LEFT = 2;
const RIGHT = 4;
const BOTTOM = 8;
const TOP = 16;
const BACK = 32;
const SIDES = LEFT | RIGHT;

/**
 * How a moulding ends: cut square, mitred round the building's corner (`closed`: with nothing on the next
 * wall to meet it), or left open where it runs into something
 */
type End = 'cut' | 'corner' | 'closed' | 'open';

/** Triangles of one paint, in arrays that are kept and filled again for every box */
class Batch {
  verts = 0;
  count = 0;
  position = new Float32Array(3 * 256);
  normal = new Float32Array(3 * 256);
  uv = new Float32Array(2 * 256);
  index = new Uint16Array(3 * 256);

  constructor(readonly paint: Paint) {}

  /** Make room for one more quad */
  reserve(): void {
    if ((this.verts + 4) * 3 <= this.position.length && this.count + 6 <= this.index.length) return;
    const grow = <T extends Float32Array | Uint16Array>(from: T, to: T): T => { to.set(from); return to; };
    this.position = grow(this.position, new Float32Array(this.position.length * 2));
    this.normal = grow(this.normal, new Float32Array(this.normal.length * 2));
    this.uv = grow(this.uv, new Float32Array(this.uv.length * 2));
    this.index = grow(this.index, new Uint16Array(this.index.length * 2));
  }

  vertex(f: Frame, u: number, y: number, o: number, nu: number, ny: number, no: number, s: number, t: number): void {
    const { position, normal, uv } = this;
    const i = this.verts * 3;
    const across = f.at + f.out * o;
    if (f.axis === 'z') {
      position[i] = f.dir * u;
      position[i + 2] = across;
      normal[i] = f.dir * nu;
      normal[i + 2] = f.out * no;
    } else {
      position[i] = across;
      position[i + 2] = f.dir * u;
      normal[i] = f.out * no;
      normal[i + 2] = f.dir * nu;
    }
    position[i + 1] = y;
    normal[i + 1] = ny;
    uv[this.verts * 2] = s;
    uv[this.verts * 2 + 1] = t;
    this.verts++;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position.slice(0, this.verts * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.normal.slice(0, this.verts * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.verts * 2), 2));
    g.setIndex(new THREE.BufferAttribute(this.index.slice(0, this.count), 1));
    return g;
  }
}

/** What's being drawn for one box */
class Sketch {
  private readonly batches = new Map<Paint, Batch>();
  /** Moves the texture along by this much (m), to put its joints elsewhere */
  shift = 0;

  /** What was drawn since the last call */
  finish(): Dressed[] {
    const out: Dressed[] = [];
    for (const batch of this.batches.values()) {
      if (!batch.count) continue;
      out.push({ surface: batch.paint.surface, color: batch.paint.color, geometry: batch.geometry() });
      batch.verts = batch.count = 0;
    }
    return out;
  }

  /**
   * Four corners (u, y, o), anticlockwise from the bottom left as you look at it; the last two the same
   * for a triangle. The texture lies along its bottom edge, or up it with `turn`.
   */
  quad(
    paint: Paint, f: Frame,
    u0: number, y0: number, o0: number, u1: number, y1: number, o1: number,
    u2: number, y2: number, o2: number, u3: number, y3: number, o3: number, turn = false,
  ): void {
    let b = this.batches.get(paint);
    if (!b) this.batches.set(paint, (b = new Batch(paint)));
    b.reserve();
    // Its normal, from its diagonals
    const au = u2 - u0, ay = y2 - y0, ao = o2 - o0;
    const bu = u3 - u1, by = y3 - y1, bo = o3 - o1;
    let nu = ay * bo - ao * by;
    let ny = ao * bu - au * bo;
    let no = au * by - ay * bu;
    const len = Math.sqrt(nu * nu + ny * ny + no * no) || 1;
    nu /= len; ny /= len; no /= len;
    const first = b.verts;
    const four = u2 !== u3 || y2 !== y3 || o2 !== o3;
    if (paint.even !== undefined) {
      // (Never all on one spot: relief needs to know which way the texture runs.)
      const s1 = paint.even + SPOT.size, t1 = SPOT.v + SPOT.size;
      b.vertex(f, u0, y0, o0, nu, ny, no, paint.even, SPOT.v);
      b.vertex(f, u1, y1, o1, nu, ny, no, s1, SPOT.v);
      b.vertex(f, u2, y2, o2, nu, ny, no, s1, t1);
      if (four) b.vertex(f, u3, y3, o3, nu, ny, no, paint.even, t1);
    } else {
      // The texture's own axes on it: right along its bottom edge, and up at right angles to that
      let ru = u1 - u0, ry = y1 - y0, ro = o1 - o0;
      const tile = SURFACE_TILE[paint.surface] ?? 1;
      const k = 1 / ((Math.sqrt(ru * ru + ry * ry + ro * ro) || 1) * tile);
      ru *= k; ry *= k; ro *= k;
      const by = this.shift / tile;
      const tu = ny * ro - no * ry, ty = no * ru - nu * ro, to = nu * ry - ny * ru;
      const s0 = u0 * ru + y0 * ry + o0 * ro + by, t0 = u0 * tu + y0 * ty + o0 * to;
      const s1 = u1 * ru + y1 * ry + o1 * ro + by, t1 = u1 * tu + y1 * ty + o1 * to;
      const s2 = u2 * ru + y2 * ry + o2 * ro + by, t2 = u2 * tu + y2 * ty + o2 * to;
      b.vertex(f, u0, y0, o0, nu, ny, no, turn ? t0 : s0, turn ? s0 : t0);
      b.vertex(f, u1, y1, o1, nu, ny, no, turn ? t1 : s1, turn ? s1 : t1);
      b.vertex(f, u2, y2, o2, nu, ny, no, turn ? t2 : s2, turn ? s2 : t2);
      if (four) {
        const s3 = u3 * ru + y3 * ry + o3 * ro + by, t3 = u3 * tu + y3 * ty + o3 * to;
        b.vertex(f, u3, y3, o3, nu, ny, no, turn ? t3 : s3, turn ? s3 : t3);
      }
    }
    const { index } = b;
    index[b.count++] = first;
    index[b.count++] = first + 1;
    index[b.count++] = first + 2;
    if (four) {
      index[b.count++] = first;
      index[b.count++] = first + 2;
      index[b.count++] = first + 3;
    }
  }

  tri(paint: Paint, f: Frame, u0: number, y0: number, o0: number, u1: number, y1: number, o1: number, u2: number, y2: number, o2: number): void {
    this.quad(paint, f, u0, y0, o0, u1, y1, o1, u2, y2, o2, u2, y2, o2);
  }

  /** A box along the wall, from o0 to o1 out of it: only the `faces` asked for */
  slab(paint: Paint, f: Frame, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, faces: number, turn = false): void {
    if (faces & FRONT) this.quad(paint, f, u0, y0, o1, u1, y0, o1, u1, y1, o1, u0, y1, o1, turn);
    if (faces & LEFT) this.quad(paint, f, u0, y0, o0, u0, y0, o1, u0, y1, o1, u0, y1, o0, turn);
    if (faces & RIGHT) this.quad(paint, f, u1, y0, o1, u1, y0, o0, u1, y1, o0, u1, y1, o1, turn);
    if (faces & BOTTOM) this.quad(paint, f, u0, y0, o0, u1, y0, o0, u1, y0, o1, u0, y0, o1, turn);
    if (faces & TOP) this.quad(paint, f, u0, y1, o1, u1, y1, o1, u1, y1, o0, u0, y1, o0, turn);
    if (faces & BACK) this.quad(paint, f, u1, y0, o0, u0, y0, o0, u0, y1, o0, u1, y1, o0, turn);
  }

  /**
   * A moulding along the wall from u0 to u1. `profile` is its outline as (o, y) pairs, from the bottom
   * outward and up.
   */
  moulding(paint: Paint, f: Frame, u0: number, u1: number, profile: readonly number[], left: End, right: End): void {
    const ml = left === 'corner' || left === 'closed' ? -1 : 0;
    const mr = right === 'corner' || right === 'closed' ? 1 : 0;
    const n = profile.length;
    for (let i = 0; i + 3 < n; i += 2) {
      const oa = profile[i]!, ya = profile[i + 1]!, ob = profile[i + 2]!, yb = profile[i + 3]!;
      this.quad(paint, f, u0 + ml * oa, ya, oa, u1 + mr * oa, ya, oa, u1 + mr * ob, yb, ob, u0 + ml * ob, yb, ob);
    }
    for (let i = 2; i + 3 < n; i += 2) {
      const oa = profile[i]!, ya = profile[i + 1]!, ob = profile[i + 2]!, yb = profile[i + 3]!;
      const [o, y] = [profile[0]!, profile[1]!];
      if (left === 'cut' || left === 'closed') this.tri(paint, f, u0 + ml * o, y, o, u0 + ml * oa, ya, oa, u0 + ml * ob, yb, ob);
      if (right === 'cut' || right === 'closed') this.tri(paint, f, u1 + mr * o, y, o, u1 + mr * ob, yb, ob, u1 + mr * oa, ya, oa);
    }
  }

  /** An upright round thing at (x, z), its sides flat; `lid` closes the top */
  round(paint: Paint, x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, lid = false): void {
    const f = facing('z', z, 1);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const b = ((i + 1) / sides) * Math.PI * 2;
      const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
      if (r1 > 0) this.quad(paint, f, x + sa * r0, y0, ca * r0, x + sb * r0, y0, cb * r0, x + sb * r1, y1, cb * r1, x + sa * r1, y1, ca * r1);
      else this.tri(paint, f, x + sa * r0, y0, ca * r0, x + sb * r0, y0, cb * r0, x, y1, 0);
      if (lid) this.tri(paint, f, x + sa * r1, y1, ca * r1, x + sb * r1, y1, cb * r1, x, y1, 0);
    }
  }
}

const sketch = new Sketch();

/** 0..1 from a position: the same for everyone */
function chance(a: number, b: number, salt: number): number {
  let h = Math.imul(Math.round(a * 100), 73856093) ^ Math.imul(Math.round(b * 100), 19349663) ^ Math.imul(salt + 1, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- what stands where

/** `ridge`: a pitched roof along the row; `gable`: across it, with its gable on the street; `saw`: a factory's */
type Roof = 'flat' | 'ridge' | 'gable' | 'saw';

interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const within = (r: Rect, x: number, z: number) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;

/** One house of a mass: a slice across its long side */
interface House extends Rect {
  /** Where its walls start, end, and its roof begins; `wallTop` is over the parapet of a flat one */
  y: number;
  top: number;
  wallTop: number;
  wall: Paint;
  trim: Paint;
  /** Shop front and door panels */
  joinery: Paint;
  shutters: boolean;
  /** Stone up its corners */
  quoins: boolean;
  roof: Roof;
  /** Its middle, which is also what its dice are rolled with: chance(x, z, salt) */
  x: number;
  z: number;
}

interface Hut extends Rect {
  /** Its floor, and the underside of its roof */
  y: number;
  roof: MapBox;
  walls: MapBox[];
  trim: Paint;
  frames: Paint;
}

interface Plan {
  town: boolean;
  dusk: boolean;
  /** 1, or more on a map with a lot of buildings: there everything on them is that much further apart */
  spread: number;
  /** The map's blocks (mapgen/layout.ts Outline) */
  n: number;
  cell: number;
  half: number;
  inside: Uint8Array;
  /** Per block: how high the building on it goes (0 = none), and its houses */
  tops: Float32Array;
  houses: (House[] | undefined)[];
  /** Each mass's houses */
  byMass: Map<MapBox, House[]>;
  /** Doors and team stripes on each wall (see wallKey), as spans along it */
  doors: Map<string, [number, number][]>;
  stripes: Map<string, [number, number][]>;
  huts: Map<MapBox, Hut>;
  roof: Paint;
  shutter: Paint;
}

const plans = new WeakMap<MapData, Plan>();
/** How high over the ground the stone foot of a building goes */
const footOf = (p: Plan) => (p.town ? 0.42 : 0.55);
const wallKey = (f: Frame) => `${f.axis}${f.at.toFixed(2)}:${f.out}`;

/** A mass that starts higher than this is the tier on top of another: no ground gets there */
const TIER = 4;
/** How long a house or a hall of a row is, roughly (m) */
const HOUSE = 5;
const HALL = 10;
/** More window strips than this and the map is thrifty with them (see Plan.spread) */
const PLENTY = 1130;

function planOf(map: MapData): Plan {
  const known = plans.get(map);
  if (known) return known;
  const o = map.outline;
  const n = o?.n ?? 0;
  const colors = TOWN_COLORS[map.theme.name] ?? TOWN_COLORS['Training Yard']!;
  const p: Plan = {
    town: map.biome !== 'Refinery', dusk: map.theme.name === 'Dusk Yard', spread: 1,
    n, cell: o?.cell ?? 1, half: o?.half ?? map.half, inside: o?.inside ?? new Uint8Array(0),
    tops: new Float32Array(n * n), houses: new Array<House[] | undefined>(n * n), byMass: new Map(), doors: new Map(), stripes: new Map(), huts: new Map(),
    roof: colors.roof, shutter: colors.shutter,
  };
  plans.set(map, p);
  p.spread = Math.max(1, map.boxes.reduce((sum, b) => sum + (b.part === 'window' ? 1 : 0), 0) / PLENTY);

  const masses = map.boxes.filter((b) => b.part === 'building');
  const walls = [...new Set(masses.map((b) => ink(b.surface, b.color)))];
  const tiers = masses.filter((b) => b.y > TIER);
  const block = (v: number) => Math.min(n - 1, Math.max(0, Math.floor((v + p.half) / p.cell)));
  for (const b of masses) {
    const tier = b.y > TIER;
    const crowned = !tier && tiers.some((t) => Math.abs(t.x - b.x) < b.w / 2 && Math.abs(t.z - b.z) < b.d / 2);
    const houses = split(b, p, ink(b.surface, b.color), walls, tier || crowned);
    p.byMass.set(b, houses);
    if (tier) continue;
    for (let k = block(b.z - b.d / 2 + 0.01); k <= block(b.z + b.d / 2 - 0.01); k++) {
      for (let i = block(b.x - b.w / 2 + 0.01); i <= block(b.x + b.w / 2 - 0.01); i++) {
        const [x, z] = [(i + 0.5) * p.cell - p.half, (k + 0.5) * p.cell - p.half];
        p.tops[k * n + i] = houses.find((h) => within(h, x, z))?.top ?? b.y + b.h;
        p.houses[k * n + i] = houses;
      }
    }
  }
  for (const b of map.boxes) {
    if (b.part === 'door' || b.part === 'stripe') {
      const f = wallOf(b, p);
      const on = b.part === 'door' ? p.doors : p.stripes;
      const list = on.get(wallKey(f));
      if (list) list.push(spanOf(b, f));
      else on.set(wallKey(f), [spanOf(b, f)]);
    } else if (b.part === 'hut-roof') {
      addHut(b, map, p);
    }
  }
  return p;
}

/** A mass as a row of houses along its long side, in whole blocks; `whole`: it has a tier on it, or is one */
function split(b: MapBox, p: Plan, own: Paint, walls: Paint[], whole: boolean): House[] {
  const alongX = b.w >= b.d;
  const long = alongX ? b.w : b.d;
  const deep = alongX ? b.d : b.w;
  const blocks = Math.round(long / p.cell);
  const count = whole ? 1 : Math.max(1, Math.min(blocks, Math.round(long / (p.town ? HOUSE : HALL))));
  const from = (alongX ? b.x : b.z) - long / 2;
  const houses: House[] = [];
  for (let i = 0; i < count; i++) {
    const a0 = from + (count === 1 ? 0 : Math.round((blocks * i) / count) * p.cell);
    const a1 = i === count - 1 ? from + long : from + Math.round((blocks * (i + 1)) / count) * p.cell;
    const x = alongX ? (a0 + a1) / 2 : b.x;
    const z = alongX ? b.z : (a0 + a1) / 2;
    const roll = (salt: number) => chance(x, z, salt);
    const wall = p.town && i > 0 ? walls[Math.floor(roll(1) * walls.length)]! : own;
    let roof: Roof = 'flat';
    if (!whole && deep <= 6) {
      const r = roll(2);
      if (p.town) roof = r < 0.4 && a1 - a0 <= 6.5 ? 'gable' : r < 0.72 ? 'ridge' : 'flat';
      else if (r < 0.5 && a1 - a0 >= 4) roof = 'saw';
    }
    // Some a little taller than the box, so a row's roofs step up and down.
    const top = b.y + b.h + (p.town && !whole ? Math.floor(roll(3) * 3) * 0.45 : 0);
    const pale = wall.color === CREAM.color ? STONE : CREAM;
    const wood = roll(5);
    houses.push({
      minX: alongX ? a0 : b.x - b.w / 2, maxX: alongX ? a1 : b.x + b.w / 2,
      minZ: alongX ? b.z - b.d / 2 : a0, maxZ: alongX ? b.z + b.d / 2 : a1,
      y: b.y, top, wallTop: top + (p.town && roof === 'flat' ? 0.3 + 0.5 * roll(4) : 0),
      wall, trim: p.town ? (roll(6) < 0.6 ? pale : STONE) : STEEL,
      joinery: p.town ? (wood < 0.4 ? p.shutter : wood < 0.7 ? pale : WOOD) : STEEL,
      shutters: p.town && roll(7) < 0.5 / p.spread, quoins: roll(8) < 0.5 / p.spread, roof, x, z,
    });
  }
  return houses;
}

/** The wall a thin box hangs on: its back is on a block's edge */
function wallOf(b: MapBox, p: Plan): Frame {
  const axis = b.w < b.d ? 'x' : 'z';
  const mid = axis === 'x' ? b.x : b.z;
  const deep = Math.min(b.w, b.d);
  const off = (v: number) => {
    const t = (v + p.half) / p.cell;
    return Math.abs(t - Math.round(t));
  };
  const out = off(mid - deep / 2) <= off(mid + deep / 2) ? 1 : -1;
  return facing(axis, Math.round((mid - (out * deep) / 2 + p.half) / p.cell) * p.cell - p.half, out);
}

/** A box along the wall it hangs on */
const spanOf = (b: MapBox, f: Frame): [number, number] => (f.axis === 'x' ? [b.z - b.d / 2, b.z + b.d / 2] : [b.x - b.w / 2, b.x + b.w / 2]);

/** The block at `a` along the wall, `off` in front of it (behind it, below 0); -1 off the grid */
function blockAt(p: Plan, f: Frame, a: number, off: number): number {
  const across = Math.floor((f.at + f.out * off + p.half) / p.cell);
  const along = Math.floor((a + p.half) / p.cell);
  if (across < 0 || along < 0 || across >= p.n || along >= p.n) return -1;
  return f.axis === 'x' ? along * p.n + across : across * p.n + along;
}

/** What's on a block, as seen from y up: open to the play area, over a lower roof, or behind a building (or nothing at all) */
function sight(p: Plan, c: number, y: number): 'open' | 'over' | 'hidden' | 'void' {
  if (c < 0) return 'void';
  if (p.inside[c]) return 'open';
  const top = p.tops[c]!;
  return top === 0 ? 'void' : top < y ? 'over' : 'hidden';
}

/** The stretches of a wall from `from` to `to` that can be seen at height y (0: from the play area only) */
function stretches(p: Plan, f: Frame, from: number, to: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  const last = Math.ceil((to + p.half) / p.cell - 1e-4);
  for (let i = Math.floor((from + p.half) / p.cell + 1e-4); i < last; i++) {
    const a = i * p.cell - p.half;
    const s = sight(p, blockAt(p, f, a + p.cell / 2, 0.5), y);
    if (s !== 'open' && s !== 'over') continue;
    const prev = out[out.length - 1];
    if (prev && prev[1] >= a - 1e-6) prev[1] = Math.min(to, a + p.cell);
    else out.push([Math.max(from, a), Math.min(to, a + p.cell)]);
  }
  return out;
}

/** The houses behind a stretch of wall, with the part of it each has */
function housesBehind(p: Plan, f: Frame, from: number, to: number): { house: House; from: number; to: number }[] {
  const c = blockAt(p, f, (from + to) / 2, -0.5);
  const list: { house: House; from: number; to: number }[] = [];
  for (const house of (c >= 0 && p.houses[c]) || []) {
    // At the end of a row there's only the last house.
    const behind = f.at - f.out * 0.5;
    if (f.axis === 'x' ? behind < house.minX || behind > house.maxX : behind < house.minZ || behind > house.maxZ) continue;
    const a0 = Math.max(from, f.axis === 'x' ? house.minZ : house.minX);
    const a1 = Math.min(to, f.axis === 'x' ? house.maxZ : house.maxX);
    if (a1 - a0 > 0.05) list.push({ house, from: a0, to: a1 });
  }
  return list;
}

/** The house on the block at `a` along a wall, `off` in front of it (behind it, below 0) */
function houseAt(p: Plan, f: Frame, a: number, off: number): House | undefined {
  const c = blockAt(p, f, a, off);
  const across = f.at + f.out * off;
  return c < 0 ? undefined : p.houses[c]?.find((h) => (f.axis === 'x' ? within(h, across, a) : within(h, a, across)));
}

/** What's left of a stretch without some spans of it, each `margin` wider on both sides */
function without(spans: readonly [number, number][], from: number, to: number, margin: number): [number, number][] {
  let out: [number, number][] = [[from, to]];
  for (const [a, b] of spans) {
    if (b + margin <= from || a - margin >= to) continue;
    out = out.flatMap(([x0, x1]): [number, number][] => (b + margin <= x0 || a - margin >= x1 ? [[x0, x1]] : [[x0, a - margin], [b + margin, x1]]));
  }
  return out.filter(([x0, x1]) => x1 - x0 > 0.02);
}

// ---------------------------------------------------------------- windows

/** Glass stands this far out of the wall: deep in the window box, but less than 8 cm */
const PANE = 0.045;
/** Pilasters, corner stones and steel posts stand this far out: over the wall in front of a window strip */
const POST = PANE + 0.01;
/** Shop front frames stand this far out: a centimetre over the box */
const FRAME = 0.13;

function drawWindow(b: MapBox, p: Plan, s: Sketch): void {
  const f = wallOf(b, p);
  const [from, to] = spanOf(b, f);
  // Storeys are 3.4 m apart, the first strip 1.3 m up; the ground never rises a whole storey here.
  const storey = Math.floor((b.y - 1.3) / 3.4 + 0.01);
  if (storey === 0) {
    const doors = p.doors.get(wallKey(f)) ?? [];
    for (const [a0, a1] of stretches(p, f, from, to, 0)) {
      for (const h of housesBehind(p, f, a0, a1)) {
        // Houses of a row keep a pier between their shop fronts.
        const x0 = h.from + (h.from > a0 + 0.01 ? 0.3 : 0);
        const x1 = h.to - (h.to < a1 - 0.01 ? 0.3 : 0);
        const fronts = without(doors, x0, x1, 0.14).filter(([q0, q1]) => q1 - q0 > 0.75);
        for (const [q0, q1] of fronts) {
          const [u0, u1] = toU(f, q0, q1);
          shopFront(s, p, f, u0, u1, b.y, b.y + b.h, h.house);
        }
        // The strip is solid all along: where it has no window, the wall stands out over it. One sill runs
        // under all of it from door to door. (They go on a little under the slanted frames.)
        for (const [q0, q1] of without(doors, h.from, h.to, -0.04)) {
          // Only where the strip ends can you see them from the side.
          const ends = [q0 < from + 0.01, q1 > to - 0.01] as const;
          const [l, r] = f.dir === 1 ? ends : [ends[1], ends[0]];
          const [v0, v1] = toU(f, q0, q1);
          const top = b.y + b.h;
          if ((l || r) && !fronts.some(([a, c]) => a < q1 && c > q0)) {
            // What's left over between a door and the end: a flat pier, down to the foot of the wall
            const foot = b.y - 1.3 + footOf(p);
            s.moulding(h.house.wall, f, v0, v1, [PANE, foot, PANE, top - 0.02, 0, top + 0.05], 'open', 'open');
            s.slab(h.house.wall, f, v0, v1, foot, top, 0, PANE, (l ? LEFT : 0) | (r ? RIGHT : 0));
            continue;
          }
          s.moulding(p.town ? h.house.trim : CURB, f, v0 - (l ? 0.03 : 0), v1 + (r ? 0.03 : 0), [0, b.y - 0.08, 0.19, b.y - 0.02, PANE, b.y + 0.03], l ? 'cut' : 'open', r ? 'cut' : 'open');
          for (const [r0, r1] of without(fronts, q0, q1, -0.015)) {
            const [u0, u1] = toU(f, r0, r1);
            // With a shoulder at the top, but by a door its hood is in front of that
            if (r1 - r0 > 0.25) s.moulding(h.house.wall, f, u0, u1, [PANE, b.y, PANE, top - 0.02, 0, top + 0.05], 'open', 'open');
            else s.slab(h.house.wall, f, u0, u1, b.y, top, 0, PANE, FRONT);
            const faces = (l && u0 < v0 + 0.01 ? LEFT : 0) | (r && u1 > v1 - 0.01 ? RIGHT : 0);
            if (faces) s.slab(h.house.wall, f, u0, u1, b.y, top, 0, PANE, faces);
          }
        }
      }
    }
    return;
  }
  for (const [a0, a1] of stretches(p, f, from, to, b.y - 0.3)) {
    for (const h of housesBehind(p, f, a0, a1)) {
      if (p.town) townWindows(s, p, f, h.from, h.to, b, h.house, storey);
      else ribbon(s, p, f, h.from + 0.02, h.to - 0.02, b, storey);
    }
  }
}

/** Ground floor: glass set back in a bevelled frame, a bar between panes */
function shopFront(s: Sketch, p: Plan, f: Frame, u0: number, u1: number, y0: number, y1: number, house: House): void {
  const paint = house.joinery;
  if (p.town && u1 - u0 < 1 && chance(f.at, u0, 10) < 0.4 * p.spread ** 2) {
    // A small one, shuttered
    s.slab(p.shutter, f, u0, u1, y0, y1, 0, 0.1, FRONT | SIDES | TOP, true);
    return;
  }
  // The frame: bevelled outside, square inside
  const head = y1 - 0.1;
  const top = y1 + 0.05;
  const B = 0.05;
  s.quad(paint, f, u0 + B, head, FRAME, u1 - B, head, FRAME, u1, top, 0, u0, top, 0);
  s.quad(paint, f, u0 + B, head - 0.02, PANE, u1 - B, head - 0.02, PANE, u1 - B, head, FRAME, u0 + B, head, FRAME);
  s.quad(paint, f, u0, y0, 0, u0 + B, y0, FRAME, u0 + B, head, FRAME, u0, top, 0, true);
  s.quad(paint, f, u0 + B, y0, FRAME, u0 + 0.09, y0, PANE, u0 + 0.09, head, PANE, u0 + B, head, FRAME, true);
  s.quad(paint, f, u1 - 0.09, y0, PANE, u1 - B, y0, FRAME, u1 - B, head, FRAME, u1 - 0.09, head, PANE, true);
  s.quad(paint, f, u1 - B, y0, FRAME, u1, y0, 0, u1, top, 0, u1 - B, head, FRAME, true);
  const panes = Math.max(1, Math.round((u1 - u0) / 2.2));
  const w = (u1 - u0) / panes;
  // One sheet of glass behind it all, but where a light is on
  if (!p.dusk) s.slab(SHADE, f, u0 + 0.05, u1 - 0.05, y0, head, 0, PANE, FRONT);
  for (let i = 0; i < panes; i++) {
    const a = u0 + w * i;
    const lit = p.dusk && chance(f.at + i * 3.1, u0, 11) < 0.35;
    if (p.dusk) s.slab(lit ? LIT : SHADE, f, Math.max(u0 + 0.05, a), Math.min(u1 - 0.05, a + w), y0, head, 0, PANE, FRONT);
    const at = chance(a, f.at, 15);
    if (!lit && w > 1.2 && at < 0.6 / p.spread) {
      const m = a + w * (0.25 + 0.4 * at * p.spread);
      s.quad(DARK, f, m, y0 + 0.02, PANE + 0.008, m + 0.22, y0 + 0.02, PANE + 0.008, m + 0.62, head, PANE + 0.008, m + 0.4, head, PANE + 0.008);
    }
    if (i === 0) continue;
    // A bar between this pane and the last
    s.quad(paint, f, a - 0.05, y0, PANE, a, y0, 0.11, a, head, 0.11, a - 0.05, head, PANE, true);
    s.quad(paint, f, a, y0, 0.11, a + 0.05, y0, PANE, a + 0.05, head, PANE, a, head, 0.11, true);
  }
}

/** Upstairs in town: windows of their own, some with shutters. Out of reach, so taller than the strip they stand for. */
function townWindows(s: Sketch, p: Plan, f: Frame, from: number, to: number, b: MapBox, house: House, storey: number): void {
  const n = Math.max(1, Math.round((to - from + 0.5) / (2.7 * p.spread)));
  const step = (to - from) / n;
  const w = Math.min(1.15, step);
  const y0 = b.y - 0.2;
  const y1 = b.y + b.h + 0.3;
  // Two panes and a sill, on the storey nearest the street
  const twin = storey === 1 && chance(house.x, house.z, 9) < 1 / p.spread;
  for (let i = 0; i < n; i++) {
    const [u0, u1] = toU(f, from + step * (i + 0.5) - w / 2, from + step * (i + 0.5) + w / 2);
    if (house.shutters) {
      // One board behind the window, showing on both sides of it
      s.slab(p.shutter, f, u0 - 0.36, u1 + 0.36, y0, y1 - 0.04, 0, 0.035, FRONT, true);
    }
    s.slab(house.trim, f, u0, u1, y0, y1, 0, 0.07, FRONT);
    if (twin) s.moulding(house.trim, f, u0 - 0.08, u1 + 0.08, [0, y0 - 0.17, 0.11, y0 + 0.01], 'open', 'open');
    const glass = p.dusk && chance(u0, f.at + storey, 12) < 0.3 ? LIT : DARK;
    if (twin) {
      const mid = (u0 + u1) / 2;
      s.slab(glass, f, u0 + 0.1, mid - 0.035, y0 + 0.1, y1 - 0.12, 0, 0.095, FRONT);
      s.slab(glass, f, mid + 0.035, u1 - 0.1, y0 + 0.1, y1 - 0.12, 0, 0.095, FRONT);
    } else {
      s.slab(glass, f, u0 + 0.1, u1 - 0.1, y0 + 0.1, y1 - 0.12, 0, 0.1, FRONT);
    }
  }
}

/** Upstairs in the refinery: a strip of panes in a steel frame, a louvre here and there */
function ribbon(s: Sketch, p: Plan, f: Frame, from: number, to: number, b: MapBox, storey: number): void {
  const [u0, u1] = toU(f, from, to);
  const y0 = b.y;
  const y1 = b.y + b.h;
  s.slab(STEEL, f, u0, u1, y0, y1, 0, 0.07, FRONT);
  // A sill, on the storey nearest the street
  if (storey === 1 && chance(f.at, f.dir, 14) < 1.3 / p.spread) s.moulding(STEEL, f, u0 - 0.05, u1 + 0.05, [0, y0 - 0.17, 0.11, y0 + 0.01], 'open', 'open');
  const n = Math.max(1, Math.round((u1 - u0) / (2 * p.spread)));
  const w = (u1 - u0 - 0.07) / n;
  for (let i = 0; i < n; i++) {
    const r = chance(u0 + i, f.at + storey, 13);
    const paint = p.dusk && r < 0.25 ? LIT : r > 0.86 ? SHEET : DARK;
    s.slab(paint, f, u0 + 0.07 + w * i, u0 + w * (i + 1), y0 + 0.08, y1 - 0.08, 0, 0.095, FRONT, paint === SHEET);
  }
}

// ---------------------------------------------------------------- doors and stripes

/** What's narrower than this between the walls beside it isn't a door */
const DOORWAY = 1.1;

function drawDoor(b: MapBox, p: Plan, s: Sketch): void {
  const f = wallOf(b, p);
  const [from, to] = spanOf(b, f);
  // Buildings can stand in front of part of it: the door is as wide as what's left, if that will do.
  for (const [a0, a1] of stretches(p, f, from, to, 0)) {
    // (What's in front of that wall hides a sliver.)
    if (a1 - a0 < 0.08) continue;
    const [u0, u1] = toU(f, a0, a1);
    const house = housesBehind(p, f, a0, a1)[0]?.house;
    if (a1 - a0 >= DOORWAY) doorway(s, p, f, u0, u1, b, house);
    else pier(s, p, f, u0, u1, b, house, f.dir === 1 ? [a0 < from + 0.01, a1 > to - 0.01] : [a1 > to - 0.01, a0 < from + 0.01]);
  }
}

function doorway(s: Sketch, p: Plan, f: Frame, u0: number, u1: number, b: MapBox, house: House | undefined): void {
  const deep = Math.min(b.w, b.d);
  const y1 = b.y + b.h;
  // The ground in front of it comes up to 2.4 m below its top (mapgen/edge.ts).
  const step = y1 - 2.4;
  const leaf = deep - 0.075;
  const face = deep + 0.02;
  const frame = p.town ? (house?.trim ?? STONE) : YELLOW;
  // Posts, slanted outside and square inside, a hood over them and a step under
  const head = y1 - 0.12;
  s.quad(frame, f, u0 - 0.02, b.y, 0, u0 + 0.05, b.y, face, u0 + 0.05, head, face, u0 - 0.02, head, 0);
  s.quad(frame, f, u1 - 0.05, b.y, face, u1 + 0.02, b.y, 0, u1 + 0.02, head, 0, u1 - 0.05, head, face);
  s.slab(frame, f, u0 + 0.05, u0 + 0.16, b.y, head, leaf, face, FRONT | RIGHT);
  s.slab(frame, f, u1 - 0.16, u1 - 0.05, b.y, head, leaf, face, FRONT | LEFT);
  s.moulding(frame, f, u0 - 0.07, u1 + 0.07, [0, y1 - 0.18, deep + 0.07, y1 - 0.1, 0, y1 + 0.07], 'cut', 'cut');
  s.moulding(p.town ? STONE : CURB, f, u0 - 0.05, u1 + 0.05, [deep + 0.07, b.y, deep + 0.07, step + 0.08, leaf, step + 0.1], 'open', 'open');
  if (p.town) {
    s.slab(WOOD, f, u0 + 0.16, u1 - 0.16, step, y1 - 0.12, 0, leaf, FRONT, true);
    // Two leaves (one in a narrow door): a panel below and glass above on each
    const mid = (u0 + u1) / 2;
    const panel = house && house.joinery !== WOOD ? house.joinery : p.shutter;
    const glass = p.dusk && chance(f.at, u0, 14) < 0.4 ? LIT : DARK;
    const leaves = u1 - u0 > 1.35 ? [[u0 + 0.24, mid - 0.04], [mid + 0.04, u1 - 0.24]] as const : [[u0 + 0.24, u1 - 0.24]] as const;
    for (const [a, c] of leaves) {
      s.slab(panel, f, a, c, step + 0.24, step + 1.08, leaf, leaf + 0.03, FRONT, true);
      s.slab(glass, f, a, c, step + 1.2, y1 - 0.32, leaf, leaf + 0.025, FRONT);
    }
  } else {
    // A roller shutter: the corrugated sheet on its side, with a bar to pull it up by
    s.slab(SHEET, f, u0 + 0.16, u1 - 0.16, step, y1 - 0.12, 0, leaf, FRONT, true);
    s.slab(YELLOW, f, u0 + 0.16, u1 - 0.16, step + 0.1, step + 0.24, leaf, leaf + 0.04, FRONT | TOP);
  }
}

/** Too little of a door to be one, in the corner by another building: the wall is thicker there, with a sloping top */
function pier(s: Sketch, p: Plan, f: Frame, u0: number, u1: number, b: MapBox, house: House | undefined, [l, r]: [boolean, boolean]): void {
  const out = Math.min(b.w, b.d) - 0.02;
  const y1 = b.y + b.h;
  const foot = y1 - 2.4 + footOf(p);
  const [left, right]: [End, End] = [l ? 'cut' : 'open', r ? 'cut' : 'open'];
  const stone = p.town ? STONE : CURB;
  s.slab(p.town ? house?.wall ?? stone : STEEL, f, u0, u1, b.y, y1 - 0.08, 0, out, FRONT | (l ? LEFT : 0) | (r ? RIGHT : 0));
  s.moulding(stone, f, u0 - (l ? 0.05 : 0), u1 + (r ? 0.05 : 0), [0, b.y, out + 0.06, b.y, out + 0.06, foot, out, foot + 0.07], left, right);
  s.moulding(stone, f, u0 - (l ? 0.05 : 0), u1 + (r ? 0.05 : 0), [0, y1 - 0.1, out + 0.05, y1 - 0.1, out + 0.05, y1 - 0.02, 0, y1 + 0.07], left, right);
}

/** The team's colour: an awning in town, a steel channel in the refinery */
function drawStripe(b: MapBox, p: Plan, s: Sketch): void {
  const f = wallOf(b, p);
  const [from, to] = spanOf(b, f);
  // (Concrete has joints and bolt holes: nothing for cloth.)
  const paint = ink(p.town ? 'plaster' : b.surface, b.color);
  const deep = Math.min(b.w, b.d) + 0.07;
  const y0 = b.y;
  const y1 = b.y + b.h;
  for (const [a0, a1] of stretches(p, f, from, to, 0)) {
    const [u0, u1] = toU(f, a0, a1);
    // Where another building is in front of the rest of it, its end needs no closing off.
    const ends = [a0 < from + 0.01, a1 > to - 0.01] as const;
    const [l, r] = f.dir === 1 ? ends : [ends[1], ends[0]];
    if (p.town) {
      s.moulding(paint, f, u0, u1, [0, y0 + 0.02, deep, y0 + 0.02, 0.06, y1 + 0.06], l ? 'cut' : 'open', r ? 'cut' : 'open');
      const n = Math.max(2, Math.round((u1 - u0) / (0.8 * p.spread ** 2)));
      const w = (u1 - u0) / n;
      for (let i = 0; i < n; i++) s.tri(paint, f, u0 + w * (i + 0.5), y0 - 0.08, deep, u0 + w * (i + 1), y0 + 0.02, deep, u0 + w * i, y0 + 0.02, deep);
    } else {
      s.moulding(paint, f, u0, u1, [0, y0 - 0.02, deep, y0 - 0.02, deep, y0 + 0.11, 0.12, y0 + 0.17, deep, y1 + 0.03], 'open', 'open');
      s.slab(paint, f, u0, u1, y0 - 0.02, y1 + 0.03, 0, deep, (l ? LEFT : 0) | (r ? RIGHT : 0));
    }
  }
}

// ---------------------------------------------------------------- masses

/** A wall and its span along the map's axis */
interface Side {
  f: Frame;
  from: number;
  to: number;
}

const sidesOf = (r: Rect): Side[] => [
  { f: facing('z', r.maxZ, 1), from: r.minX, to: r.maxX },
  { f: facing('x', r.maxX, 1), from: r.minZ, to: r.maxZ },
  { f: facing('z', r.minZ, -1), from: r.minX, to: r.maxX },
  { f: facing('x', r.minX, -1), from: r.minZ, to: r.maxZ },
];
const rectOf = (b: MapBox): Rect => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2 });

/**
 * How a moulding along part of a wall ends at height y (0: down in the street), left and right: round the
 * corner if the next wall is seen too, square where another house's wall goes on from it.
 */
function endsOf(p: Plan, side: Side, a0: number, a1: number, y: number): [End, End] {
  const { f, from, to } = side;
  const end = (a: number, sign: 1 | -1, last: boolean): End => {
    if (sight(p, blockAt(p, f, a + sign * 0.5, 0.5), y) === 'hidden') return 'open';
    if (!last) return 'cut';
    const c = blockAt(p, f, a + sign * 0.5, -0.5);
    const round = sight(p, c, y);
    // (There are no mouldings on the walls between the houses of a row.)
    const row = c >= 0 && p.houses[c] === p.houses[blockAt(p, f, a - sign * 0.5, -0.5)];
    return round === 'open' || (round === 'over' && !row) ? 'corner' : 'cut';
  };
  const lo = end(a0, -1, a0 <= from + 0.01);
  const hi = end(a1, 1, a1 >= to - 0.01);
  return f.dir === 1 ? [lo, hi] : [hi, lo];
}

/**
 * What goes up both ends of the part of a house's wall that's seen from the street: stone (or a steel post)
 * round a corner, half a pilaster on this side of the joint with the next house, or a drainpipe over it.
 */
function uprights(s: Sketch, p: Plan, h: House, f: Frame, x0: number, x1: number, foot: number): void {
  // (Concrete has a joint every 2 m, which is where houses meet.)
  s.shift = 0.5;
  for (const sign of [-1, 1] as const) {
    const a = sign < 0 ? x0 : x1;
    // Nothing in an inside corner
    if (sight(p, blockAt(p, f, a + sign * 0.5, 0.5), 0) !== 'open') continue;
    const u = a * f.dir;
    const right = sign === f.dir;
    const post = (paint: Paint, wide: number, over: number, faces: number) =>
      s.slab(paint, f, right ? u - wide : u - over, right ? u + over : u + wide, foot, h.top - 0.2, 0, POST, FRONT | (right ? LEFT : RIGHT) | faces);
    const next = houseAt(p, f, a + sign * 0.5, -0.5);
    if (!next) {
      if (h.quoins && sight(p, blockAt(p, f, a + sign * 0.5, -0.5), 0) === 'open') post(h.trim, p.town ? 0.3 : 0.22, POST, 0);
      continue;
    }
    // Two of the same walls in different colours need something between them, or the bricks run straight on.
    if (!h.quoins && !next.quoins && (h.wall === next.wall || h.wall.surface !== next.wall.surface)) continue;
    // Both houses draw their half, up to their own roofs, in the colour of one of them.
    const first = h.x < next.x || (h.x === next.x && h.z < next.z);
    const mine = h.quoins === next.quoins ? first : h.quoins;
    if (p.town && !h.quoins && !next.quoins && h.wall.surface === 'plaster') {
      if (!mine) continue;
      const top = Math.min(h.top, next.top) - 0.2;
      s.quad(DARK, f, u - 0.07, foot, 0, u - 0.035, foot, 0.07, u - 0.035, top, 0.07, u - 0.07, top, 0);
      s.quad(DARK, f, u - 0.035, foot, 0.07, u + 0.035, foot, 0.07, u + 0.035, top, 0.07, u - 0.035, top, 0.07);
      s.quad(DARK, f, u + 0.035, foot, 0.07, u + 0.07, foot, 0, u + 0.07, top, 0, u + 0.035, top, 0.07);
    } else {
      post((mine ? h : next).trim, p.town ? 0.17 : 0.12, 0, h.top > next.top + 0.01 ? (right ? RIGHT : LEFT) : 0);
    }
  }
  s.shift = 0;
}

function drawBuilding(b: MapBox, map: MapData, p: Plan, s: Sketch): void {
  const houses = p.byMass.get(b);
  if (!houses) return;
  const tier = b.y > TIER;
  const high = Math.max(...houses.map((h) => h.wallTop));
  const sides = sidesOf(rectOf(b));
  // The ground each wall stands on, as the generator had it for what hangs on it (mapgen/edge.ts)
  const grounds = sides.map(({ f, from, to }) => (tier ? 0 : (f.axis === 'x'
    ? groundRange(map.ground, f.at - 0.5, f.at + 0.5, from, to)
    : groundRange(map.ground, from, to, f.at - 0.5, f.at + 0.5)).hi));
  // In town a line runs over the ground floor, unless there's an awning.
  const lines = sides.map(({ f, from, to }) => p.town && !p.stripes.get(wallKey(f))?.some(([x0, x1]) => x0 < to && x1 > from));
  sides.forEach((side, i) => {
    const { f, from, to } = side;
    // A wall with buildings as high in front of all of it is never seen (nor does it shade anything).
    let bare = tier;
    for (let a = from + p.cell / 2; a < to && !bare; a += p.cell) bare = sight(p, blockAt(p, f, a, 0.5), high) !== 'hidden';
    if (!bare) return;
    const open = tier ? [] : stretches(p, f, from, to, 0);
    const ground = grounds[i]!;
    const plinth = ground + footOf(p);
    for (const [a0, a1] of open) {
      const [u0, u1] = toU(f, a0, a1);
      const [l, r] = endsOf(p, side, a0, a1, 0);
      // (sidesOf() goes round to the right.) Does a moulding go on round the corner, as high as this one?
      const meets = (end: End, j: number, there = true): End => (end !== 'corner' || (there && Math.abs(grounds[j]! - ground) < 0.005) ? end : 'closed');
      const [lj, rj] = [(i + 3) % 4, (i + 1) % 4];
      s.moulding(p.town ? STONE : CURB, f, u0, u1, [0.06, b.y, 0.06, plinth, 0, plinth + 0.07], meets(l, lj), meets(r, rj));
      if (lines[i]) s.moulding(STONE, f, u0, u1, [0, ground + 3.3, 0.1, ground + 3.4, 0, ground + 3.52], meets(l, lj, lines[lj]), meets(r, rj, lines[rj]));
      if (!p.town && a1 - a0 >= 6) pipes(s, p, f, u0, u1, ground, houses[0]!, l, r);
    }
    for (const h of houses) {
      const along = f.axis === 'x' ? [h.minZ, h.maxZ] as const : [h.minX, h.maxX] as const;
      if (f.at < (f.axis === 'x' ? h.minX : h.minZ) - 0.01 || f.at > (f.axis === 'x' ? h.maxX : h.maxZ) + 0.01) continue;
      // (Not the walls between the houses of a row.)
      const own = sidesOf(h)[i]!;
      if (Math.abs(own.f.at - f.at) > 0.01) continue;
      const [u0, u1] = toU(f, along[0], along[1]);
      s.slab(h.wall, f, u0, u1, h.y, h.wallTop, 0, 0, FRONT);
      for (const [a0, a1] of open) {
        const x0 = Math.max(a0, along[0]);
        const x1 = Math.min(a1, along[1]);
        if (x1 - x0 > 0.05) uprights(s, p, h, f, x0, x1, plinth);
      }
      if (h.roof !== 'flat') continue;
      for (const [a0, a1] of tier ? [along] : stretches(p, f, along[0], along[1], h.top - 0.5)) {
        const [l, r]: [End, End] = tier ? ['corner', 'corner'] : endsOf(p, own, a0, a1, h.top - 0.5);
        const [v0, v1] = toU(f, a0, a1);
        if (p.town) {
          s.moulding(h.trim, f, v0, v1, [0, h.top - 0.42, 0.22, h.top - 0.12, 0.22, h.top + 0.04], l, r);
          s.moulding(h.trim, f, v0, v1, [0, h.wallTop - 0.14, 0.1, h.wallTop + 0.08], l, r);
        } else {
          s.moulding(DARK, f, v0, v1, [0, h.top - 0.44, 0.13, h.top - 0.34, 0.13, h.top + 0.12], l, r);
        }
      }
    }
  });
  // Where a house of a row is higher than the next, its wall shows over that one's roof.
  for (let i = 1; i < houses.length; i++) {
    const [a, c] = [houses[i - 1]!, houses[i]!];
    if (Math.abs(a.wallTop - c.wallTop) < 0.01) continue;
    const [low, tall] = a.wallTop < c.wallTop ? [a, c] : [c, a];
    const { f, from, to } = sidesOf(tall)[(c.minX > a.minX + 0.01 ? 1 : 0) + (tall === a ? 0 : 2)]!;
    const [u0, u1] = toU(f, from, to);
    s.slab(tall.wall, f, u0, u1, low.wallTop - 0.05, tall.wallTop, 0, 0, FRONT);
  }
  for (const h of houses) cover(s, p, h, tier);
}

/** A pipe along a refinery wall over the ground floor, a fatter one higher up, and where one goes up at the end */
function pipes(s: Sketch, p: Plan, f: Frame, u0: number, u1: number, ground: number, h: House, l: End, r: End): void {
  const roll = chance(f.at + u0, f.out * u1, 40);
  if (roll > 0.6) return;
  const run = (paint: Paint, y: number, o: number, rad: number, a: number, b: number) => {
    const k = rad * 0.5;
    s.moulding(paint, f, a, b, [o - k, y - rad, o + k, y - rad, o + rad, y, o + k, y + rad, o - k, y + rad], 'cut', 'cut');
    const n = Math.max(2, Math.round((b - a) / (5.5 * p.spread)));
    for (let i = 0; i < n; i++) {
      const u = a + 0.5 + ((b - a - 1) * i) / (n - 1);
      s.slab(DARK, f, u - 0.05, u + 0.05, y - rad - 0.05, y + rad + 0.03, 0, o + rad + 0.015, FRONT | SIDES);
    }
  };
  const a = u0 + (l === 'corner' ? 0.3 : 0.05);
  const b = u1 - (r === 'corner' ? 0.3 : 0.05);
  const paint = roll < 0.35 ? YELLOW : STEEL;
  run(paint, ground + 3.8, 0.13, 0.1, a, b);
  if (h.top > ground + 9 && roll < 0.45) run(roll < 0.2 ? STEEL : paint, ground + 7.1, 0.28, 0.2, a, b);
}

/** The roof and what stands on it */
function cover(s: Sketch, p: Plan, h: House, tier: boolean): void {
  const roll = (salt: number) => chance(h.x, h.z, salt);
  const w = h.maxX - h.minX;
  const d = h.maxZ - h.minZ;
  if (h.roof === 'flat') {
    s.slab(p.town ? STONE : CURB, facing('z', h.z, 1), h.minX, h.maxX, h.wallTop, h.wallTop, -d / 2, d / 2, TOP);
    if (tier) return;
    const r = roll(30);
    if (p.town) {
      if (r < 0.14 / p.spread) waterTower(s, h.x, h.z, h.wallTop);
      else if (r > 1 - 0.3 / p.spread ** 2) chimney(s, h.x + (w / 2 - 0.7) * (roll(31) * 2 - 1), h.z + (d / 2 - 0.7) * (roll(32) * 2 - 1), h.wallTop, 1.1 + roll(33));
    } else if (r < 0.2) stack(s, h.x, h.z, h.top, 3 + roll(31) * 4);
    else if (r < 0.38) vat(s, h.x, h.z, h.top);
    return;
  }
  const alongX = h.roof === 'gable' ? w < d : w >= d;
  if (h.roof === 'saw') saw(s, h, alongX);
  else pitched(s, p, h, alongX);
}

/** Two slopes up to a ridge along x (or z), hanging over the walls that can be seen, and the gable walls under it */
function pitched(s: Sketch, p: Plan, h: House, alongX: boolean): void {
  const roll = (salt: number) => chance(h.x, h.z, salt);
  const { top } = h;
  const sides = sidesOf(h);
  const half = (alongX ? h.maxZ - h.minZ : h.maxX - h.minX) / 2;
  const rise = Math.min(2.6, half * (h.roof === 'gable' ? 0.95 : 1.05));
  /** Thickness of the roof */
  const T = 0.16;
  const free = (side: Side) => stretches(p, side.f, side.from, side.to, top - 0.6).length > 0;
  const eaves = alongX ? [sides[0]!, sides[2]!] : [sides[1]!, sides[3]!];
  const gables = (alongX ? [sides[1]!, sides[3]!] : [sides[0]!, sides[2]!]).map((side) => ({ side, verge: free(side) ? 0.18 : 0 }));
  for (const side of eaves) {
    const { f, from, to } = side;
    const [u0, u1] = toU(f, from, to);
    const E = free(side) ? 0.24 : 0;
    const low = top - (E * rise) / half + T;
    const [v0, v1] = [u0, u1].map((u) => gables.find((g) => Math.abs(g.side.f.at - u * f.dir) < 0.01)?.verge ?? 0) as [number, number];
    s.quad(p.roof, f, u0 - v0, low, E, u1 + v1, low, E, u1 + v1, top + rise + T, -half, u0 - v0, top + rise + T, -half);
    // Its edges lean in to the wall below them, so there's no seeing in under them.
    const foot = top - (E ? 0.32 : 0.12);
    const peak = top + rise - 0.12;
    if (E) s.quad(p.roof, f, u0, foot, 0, u1, foot, 0, u1 + v1, low, E, u0 - v0, low, E);
    else if ((houseAt(p, f, (from + to) / 2, 0.5)?.wallTop ?? 0) < low) s.slab(p.roof, f, u0, u1, top, low, 0, 0, FRONT);
    if (v0) s.quad(p.roof, f, u0, peak, -half, u0, foot, 0, u0 - v0, low, E, u0 - v0, top + rise + T, -half);
    if (v1) s.quad(p.roof, f, u1, foot, 0, u1, peak, -half, u1 + v1, top + rise + T, -half, u1 + v1, low, E);
  }
  for (const { side, verge } of gables) {
    const { f, from, to } = side;
    // Behind a wall as high as the ridge, or the same roof going on
    const next = verge ? undefined : houseAt(p, f, (from + to) / 2, 0.5);
    if (next && (next.top >= top + rise || (next.roof === h.roof && next.top >= top && next.minX === h.minX === !alongX))) continue;
    const [u0, u1] = toU(f, from, to);
    const m = (u0 + u1) / 2;
    // (Its foot is a little wider than the wall, inside the eaves, and laps over it: no crack between them.)
    const [up, lap] = [T - 0.002, 0.03];
    const wide = ((up + lap) * half) / rise;
    s.tri(h.wall, f, u0 - wide, top - lap, 0.004, u1 + wide, top - lap, 0.004, m, top + rise + up, 0.004);
    // A little window up in a street gable
    if (half >= 2 && verge) {
      s.slab(h.trim, f, m - 0.36, m + 0.36, top + 0.2, top + 1, 0, 0.06, FRONT);
      s.slab(p.dusk && roll(34) < 0.4 ? LIT : DARK, f, m - 0.26, m + 0.26, top + 0.3, top + 0.9, 0, 0.09, FRONT);
    }
  }
  if (roll(35) < 0.3 / p.spread ** 2) {
    const long = alongX ? [h.minX, h.maxX] as const : [h.minZ, h.maxZ] as const;
    const a = long[0] + 0.6 + (long[1] - long[0] - 1.2) * roll(36);
    chimney(s, alongX ? a : h.x, alongX ? h.z : a, top + rise * 0.5, rise * 0.5 + 0.75);
  }
}

/** A factory's saw-tooth roof: glass up one side of each tooth */
function saw(s: Sketch, h: House, alongX: boolean): void {
  const f = alongX ? facing('z', h.maxZ, 1) : facing('x', h.maxX, 1);
  const back = alongX ? facing('z', h.minZ, -1) : facing('x', h.minX, -1);
  const deep = alongX ? h.maxZ - h.minZ : h.maxX - h.minX;
  const [u0, u1] = alongX ? toU(f, h.minX, h.maxX) : toU(f, h.minZ, h.maxZ);
  const n = Math.max(1, Math.round((u1 - u0) / 2.6));
  const w = (u1 - u0) / n;
  const { top } = h;
  const up = top + 1.5;
  for (let i = 0; i < n; i++) {
    const a = u0 + w * i;
    const b = a + w;
    s.tri(h.wall, f, a, top, 0, b, top, 0, a, up, 0);
    s.tri(h.wall, back, -b, top, 0, -a, top, 0, -a, up, 0);
    // The slope hangs over a little; its edge shows dark along each tooth, and leans in to the wall.
    s.quad(CURB, f, a, up + 0.1, 0.1, b, top + 0.1, 0.1, b, top + 0.1, -deep - 0.1, a, up + 0.1, -deep - 0.1);
    s.quad(DARK, f, a, up - 0.12, 0, b, top - 0.12, 0, b, top + 0.1, 0.1, a, up + 0.1, 0.1);
    s.quad(DARK, back, -b, top - 0.12, 0, -a, up - 0.12, 0, -a, up + 0.1, 0.1, -b, top + 0.1, 0.1);
    s.quad(DARK, f, a, top, -deep, a, top, 0, a, up + 0.1, 0, a, up + 0.1, -deep);
  }
}

function chimney(s: Sketch, x: number, z: number, y: number, tall: number): void {
  for (const { f, from, to } of sidesOf({ minX: x - 0.32, maxX: x + 0.32, minZ: z - 0.32, maxZ: z + 0.32 })) {
    const [u0, u1] = toU(f, from, to);
    s.slab(BRICK, f, u0, u1, y, y + tall, 0, 0, FRONT);
    s.moulding(STONE, f, u0, u1, [0, y + tall - 0.04, 0.1, y + tall + 0.16], 'corner', 'corner');
  }
}

/** A wooden water tank on legs */
function waterTower(s: Sketch, x: number, z: number, y: number): void {
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) s.round(DARK, x + sx, z + sz, y, y + 1.1, 0.08, 0.08, 3);
  s.round(DARK, x, z, y + 1.02, y + 1.15, 0.3, 0.92, 8);
  s.round(WOOD, x, z, y + 1.15, y + 2.5, 0.84, 0.78, 8);
  s.round(STONE, x, z, y + 2.5, y + 3.1, 0.94, 0, 8);
}

/** A smokestack with a band round it */
function stack(s: Sketch, x: number, z: number, y: number, tall: number): void {
  s.round(STEEL, x, z, y, y + tall, 0.6, 0.4, 7);
  s.round(YELLOW, x, z, y + tall * 0.72, y + tall * 0.84, 0.5, 0.48, 7);
  s.round(DARK, x, z, y + tall - 0.12, y + tall + 0.15, 0.48, 0.48, 7);
}

/** A storage tank with a domed lid */
function vat(s: Sketch, x: number, z: number, y: number): void {
  s.round(STEEL, x, z, y, y + 2, 0.88, 0.88, 8);
  s.round(STEEL, x, z, y + 2, y + 2.4, 0.88, 0, 8);
  s.round(YELLOW, x, z, y + 1.2, y + 1.4, 0.92, 0.92, 8);
}

// ---------------------------------------------------------------- huts

/** Thickness of a hut's walls (mapgen/objects.ts) */
const HUT_WALL = 0.3;

function addHut(roof: MapBox, map: MapData, p: Plan): void {
  const r = rectOf(roof);
  const walls = map.boxes.filter((b) => b.part === 'hut' && b.x > r.minX && b.x < r.maxX && b.z > r.minZ && b.z < r.maxZ && Math.abs(roof.y - b.y) < 4);
  const wood = roof.surface === 'planks';
  const plaster = p.town && walls[0]?.surface === 'plaster';
  const hut: Hut = {
    ...r, y: Math.min(...walls.map((b) => b.y)), roof, walls,
    trim: wood ? PALE : plaster ? STONE : CURB,
    frames: wood ? PALE : plaster ? (walls[0]!.color === CREAM.color ? STONE : CREAM) : map.biome === 'Refinery' ? YELLOW : STEEL,
  };
  p.huts.set(roof, hut);
  for (const b of walls) p.huts.set(b, hut);
}

/** A piece of a hut's wall: beside its door or window, over it or under it. All its trimmings stay off the hole. */
function drawHutWall(b: MapBox, p: Plan, s: Sketch): void {
  const hut = p.huts.get(b);
  if (!hut) return;
  const r = rectOf(b);
  const touches = (a: number, c: number) => Math.abs(a - c) < 0.02;
  // Two walls run the whole length along x; the others fit between them.
  const alongX = touches(r.minZ, hut.minZ) || touches(r.maxZ, hut.maxZ);
  const f = alongX
    ? (touches(r.maxZ, hut.maxZ) ? facing('z', r.maxZ, 1) : facing('z', r.minZ, -1))
    : (touches(r.maxX, hut.maxX) ? facing('x', r.maxX, 1) : facing('x', r.minX, -1));
  /** The same wall from indoors: u runs the other way */
  const g = facing(f.axis, f.at - f.out * HUT_WALL, f.out === 1 ? -1 : 1);
  // (Between boxes rounded to a centimetre there can be a crack: in the corner those two go on into it, and
  // so do the pieces over and under a hole into the ones beside them, and all of them into the roof.)
  const [u0, u1] = alongX
    ? toU(f, r.minX, r.maxX)
    : toU(f, r.minZ - (touches(r.minZ, hut.minZ + HUT_WALL) ? 0.02 : 0), r.maxZ + (touches(r.maxZ, hut.maxZ - HUT_WALL) ? 0.02 : 0));
  const J = 0.012;
  const y1 = b.y + b.h;
  const wall = ink(b.surface, b.color);
  const { trim, frames } = hut;
  if (b.y > hut.y + 0.5) {
    // Over a hole: its frame's head on both sides (a little further back than the posts), and a hood outside
    s.slab(wall, f, u0 - J, u1 + J, b.y, y1 + J, -HUT_WALL, 0, FRONT | BACK | BOTTOM);
    s.slab(frames, f, u0 - J, u1 + J, b.y, b.y + 0.14, 0, 0.045, FRONT | BOTTOM | TOP);
    s.slab(frames, g, -u1 - J, -u0 + J, b.y, b.y + 0.14, 0, 0.045, FRONT | BOTTOM | TOP);
    s.moulding(trim, f, u0 - 0.07, u1 + 0.07, [0, b.y + 0.14, 0.08, b.y + 0.18, 0.08, b.y + 0.25, 0, b.y + 0.32], 'cut', 'cut');
    return;
  }
  const skirt = hut.y + 0.26;
  const sill = y1 < hut.roof.y - 0.5;
  const E = sill ? J : 0;
  s.slab(trim, f, u0 - E, u1 + E, b.y, skirt, 0, 0.04, FRONT | TOP);
  if (sill) {
    // Under a window: a sill on both sides
    s.slab(wall, f, u0 - J, u1 + J, b.y, y1, -HUT_WALL, 0, FRONT | BACK | TOP);
    s.slab(trim, f, u0 - 0.05, u1 + 0.05, y1 - 0.1, y1, 0, 0.075, FRONT | SIDES | BOTTOM | TOP);
    s.slab(frames, g, -u1 - J, -u0 + J, y1 - 0.12, y1, 0, 0.045, FRONT | BOTTOM | TOP);
    return;
  }
  s.slab(wall, f, u0, u1, b.y, y1 + J, -HUT_WALL, 0, FRONT | BACK | (alongX ? SIDES : 0));
  // Boards on end; the other huts' steel and stone look the same both ways.
  const upright = frames.surface === 'planks';
  for (const left of [true, false]) {
    const u = left ? u0 : u1;
    const a = u * f.dir;
    const beside = hut.walls.filter((o) => o !== b && (alongX
      ? touches(o.z, b.z) && (touches(o.x - o.w / 2, a) || touches(o.x + o.w / 2, a))
      : touches(o.x, b.x) && (touches(o.z - o.d / 2, a) || touches(o.z + o.d / 2, a))));
    const over = beside.find((o) => o.y > hut.y + 0.5);
    if (over) {
      // A hole on this side: the end of the wall shows in it, and its frame stands beside it.
      const under = beside.find((o) => o.y + o.h < hut.roof.y - 0.5);
      const from = under ? under.y + under.h - 0.12 : b.y;
      const side = left ? LEFT : RIGHT;
      if (!alongX) s.slab(wall, f, u, u, b.y, y1, -HUT_WALL, 0, side);
      const [a0, a1] = left ? [u, u + 0.13] : [u - 0.13, u];
      s.slab(frames, f, a0, a1, from, over.y + 0.14, 0, 0.05, FRONT | SIDES, upright);
      s.slab(frames, g, -a1, -a0, from, over.y + 0.14, 0, 0.05, FRONT | SIDES, upright);
    } else if (alongX) {
      // The hut's corner: a post round it, over the end of the other wall, but clear of a door's frame
      const deep = HUT_WALL - 0.01;
      const wide = Math.min(deep, u1 - u0 - 0.14);
      s.slab(trim, f, left ? u - 0.05 : u - wide, left ? u + wide : u + 0.05, b.y, y1, -deep, 0.05, FRONT | SIDES | BACK, upright);
    }
  }
}

/** A hut's roof: a deck with a rim that hangs over the walls, and beams under it */
function drawHutRoof(b: MapBox, map: MapData, p: Plan, s: Sketch): void {
  const hut = p.huts.get(b);
  if (!hut) return;
  const deck = map.theme.surface === 'snow' ? (p.town ? p.roof : SNOW) : ink(b.surface, b.color);
  const y1 = b.y + b.h;
  // Its rim hangs well over, but not where players can get at it: near the wall it stays below that (`lift`),
  // and on a side where the ground comes up to it, all of it stays near the wall.
  const NEAR = 0.08;
  const sides = sidesOf(hut);
  const lifts = sides.map(({ f, from, to }) => {
    const [a0, a1] = f.out === 1 ? [f.at, f.at + 0.4] : [f.at - 0.4, f.at];
    const { hi } = f.axis === 'x' ? groundRange(map.ground, a0, a1, from - 0.3, to + 0.3) : groundRange(map.ground, from - 0.3, to + 0.3, a0, a1);
    return hi + 3.02 - b.y;
  });
  const outs = lifts.map((lift) => (lift < 0.18 ? 0.2 : NEAR));
  const lift = Math.max(0, ...lifts.filter((v) => v < 0.18));
  sides.forEach(({ f, from, to }, i) => {
    const [u0, u1] = toU(f, from, to);
    // Each corner is mitred to as far as the side round it goes. (sidesOf() goes round to the right.)
    const [l, o, r] = [outs[(i + 3) % 4]!, outs[i]!, outs[(i + 1) % 4]!];
    const y0 = b.y + lift;
    const top = y1 + 0.07;
    // Outward and up: how far it is at the left corner, here, and at the right corner
    const rim = [[0, 0, 0, b.y], [NEAR, NEAR, NEAR, b.y], [NEAR, NEAR, NEAR, y0], [l, o, r, y0], [l, o, r, top], [0.04, 0.04, 0.04, top], [0.04, 0.04, 0.04, y1]] as const;
    for (let k = 1; k < rim.length; k++) {
      const [[la, oa, ra, ya], [lb, ob, rb, yb]] = [rim[k - 1]!, rim[k]!];
      if (oa !== ob || ya !== yb) s.quad(hut.trim, f, u0 - la, ya, oa, u1 + ra, ya, oa, u1 + rb, yb, ob, u0 - lb, yb, ob);
    }
  });
  const f = facing('z', b.z, 1);
  s.slab(deck, f, hut.minX - 0.05, hut.maxX + 0.05, y1, y1, -b.d / 2 - 0.05, b.d / 2 + 0.05, TOP);
  s.slab(ink(b.surface, b.color), f, hut.minX, hut.maxX, b.y, b.y, -b.d / 2, b.d / 2, BOTTOM);
  // Beams across the short way
  const alongX = b.w >= b.d;
  const g = alongX ? facing('x', b.x, 1) : f;
  const half = (alongX ? b.d : b.w) / 2 - HUT_WALL;
  for (const k of [-0.25, 0, 0.25]) {
    const o = k * (alongX ? b.w : b.d);
    const c = alongX ? -b.z : b.x;
    s.slab(hut.trim, g, c - half, c + half, b.y - 0.08, b.y, o - 0.07, o + 0.07, FRONT | BACK | BOTTOM);
  }
}

// ---------------------------------------------------------------- dressing a box

export const dressBuilding: Dresser = (b, map) => {
  const p = planOf(map);
  switch (b.part) {
    case 'window': drawWindow(b, p, sketch); break;
    case 'door': drawDoor(b, p, sketch); break;
    case 'stripe': drawStripe(b, p, sketch); break;
    case 'building': drawBuilding(b, map, p, sketch); break;
    case 'hut': drawHutWall(b, p, sketch); break;
    case 'hut-roof': drawHutRoof(b, map, p, sketch); break;
    default: return null;
  }
  return sketch.finish();
};
