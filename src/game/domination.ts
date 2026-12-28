import { groundHeight, type MapData } from './mapgen';
import { NavGrid } from './mapgen/navgrid';
import type { DomRecord, DomZone, Team, ZoneId } from '../types';

/*
 * Domination: two teams fight over three zones, A, B and C, spread along the way between the bases.
 * Standing in one takes it, and every zone held pays its team a point each time PAY_EVERY comes round.
 *
 * The zones live at game/dom and change only through transactions. The room owner referees, and writes only
 * when something changes (who's capturing, how fast, who owns it); in between everyone works out the
 * progress from the last change.
 */

export const ZONE_IDS: ZoneId[] = ['a', 'b', 'c'];
export const ZONE_NAME: Record<ZoneId, string> = { a: 'A', b: 'B', c: 'C' };
/** How close to its centre you have to be to count as in it (m), and how far above or below */
export const ZONE_RADIUS = 4.5;
export const ZONE_HEIGHT = 2.5;
/** Seconds for one player to take a zone; every extra one speeds it up by this share, up to MAX_RATE */
export const CAPTURE_TIME = 5;
const EXTRA_RATE = 0.5;
export const MAX_RATE = 2;
/** Every this many seconds each zone pays its owner a point */
export const PAY_EVERY = 5;

export interface Point {
  x: number;
  y: number;
  z: number;
}

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** `share` (0..1) of the way along a line of points, by length */
function along(points: readonly [number, number][], share: number): { x: number; z: number } {
  const lengths = points.slice(1).map(([x, z], i) => Math.hypot(x - points[i]![0], z - points[i]![1]));
  let left = lengths.reduce((s, l) => s + l, 0) * share;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! && lengths[i]! > 0) {
      const k = left / lengths[i]!;
      const [ax, az] = points[i]!;
      const [bx, bz] = points[i + 1]!;
      return { x: ax + (bx - ax) * k, z: az + (bz - az) * k };
    }
    left -= lengths[i]!;
  }
  const [x, z] = points[points.length - 1]!;
  return { x, z };
}

/** The way from red's flag to blue's: the map's main route (halves designed apart come as two), or a straight line */
function mainWay(map: Pick<MapData, 'flags' | 'layout'>): [number, number][] {
  const red: [number, number] = [map.flags.red[0], map.flags.red[2]];
  const blue: [number, number] = [map.flags.blue[0], map.flags.blue[2]];
  const near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const mains = (map.layout?.routes ?? []).filter((r) => r.role === 'main' && r.points.length > 1).map((r) => r.points);
  if (!mains.length) return [red, blue];
  const facing = (pts: [number, number][], from: [number, number]) =>
    (near(pts[0]!, from) <= near(pts[pts.length - 1]!, from) ? pts : [...pts].reverse());
  if (mains.length === 1) return facing(mains[0]!, red);
  const first = mains.reduce((best, m) => (Math.min(near(m[0]!, red), near(m[m.length - 1]!, red)) < Math.min(near(best[0]!, red), near(best[best.length - 1]!, red)) ? m : best));
  const last = mains.filter((m) => m !== first).reduce((best, m) => (Math.min(near(m[0]!, blue), near(m[m.length - 1]!, blue)) < Math.min(near(best[0]!, blue), near(best[best.length - 1]!, blue)) ? m : best));
  return [...facing(first, red), ...facing(last, blue).reverse()];
}

/**
 * Where a map's zones are: A nearest red, B in the middle, C nearest blue. `open` says how good a spot
 * for one is (null: can't stand there): the best one near the ideal point is used, so nobody has to
 * fight over the inside of a crate.
 */
export function zoneSpots(map: Pick<MapData, 'flags' | 'layout'>, open: (x: number, z: number) => { y: number; room: number } | null): Record<ZoneId, Point> {
  const way = mainWay(map);
  const spot = (share: number): Point => {
    const at = along(way, share);
    let best: (Point & { score: number }) | null = null;
    for (let dx = -8; dx <= 8; dx++) {
      for (let dz = -8; dz <= 8; dz++) {
        const x = at.x + dx;
        const z = at.z + dz;
        const here = open(x, z);
        if (!here) continue;
        // Room to stand in it matters most, then being near where it should be.
        const score = here.room - Math.hypot(dx, dz) * 0.05;
        if (!best || score > best.score + 1e-9) best = { x, y: here.y, z, score };
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : { x: at.x, y: 0, z: at.z };
  };
  return { a: spot(0.25), b: spot(0.5), c: spot(0.75) };
}

/**
 * zoneSpots on a real map: on its floor, where people can get to, with as much of the zone's circle as
 * possible open to stand in.
 */
export function mapZones(map: MapData, grid: NavGrid = new NavGrid(map.ground, map.half, map.boxes)): Record<ZoneId, Point> {
  const [fx, fy, fz] = map.flags.red;
  const walked = grid.walk(grid.surface(fx, fz, fy));
  const floor = (x: number, z: number): number | null => {
    if (Math.abs(x) > grid.half || Math.abs(z) > grid.half) return null;
    const s = grid.surface(x, z, groundHeight(map.ground, x, z));
    if (s < 0 || !Number.isFinite(walked[s]!)) return null;
    const y = grid.heights[s]!;
    return Math.abs(y - groundHeight(map.ground, x, z)) < 0.3 ? y : null;
  };
  return zoneSpots(map, (x, z) => {
    const y = floor(x, z);
    if (y === null) return null;
    let all = 0;
    let free = 0;
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        if (Math.hypot(dx, dz) > ZONE_RADIUS) continue;
        all++;
        const here = floor(x + dx, z + dz);
        if (here !== null && Math.abs(here - y) < ZONE_HEIGHT / 2) free++;
      }
    }
    return { y, room: free / all };
  });
}

export const zoneAt = (zones: Record<ZoneId, Point>, p: Point): ZoneId | null =>
  ZONE_IDS.find((id) => flat(zones[id], p) <= ZONE_RADIUS && Math.abs(zones[id].y - p.y) < ZONE_HEIGHT) ?? null;

/** A round's zones: nobody's, and the first pay one interval in */
export const newDom = (now: number): DomRecord => ({ zones: { a: { t: now }, b: { t: now }, c: { t: now } }, paid: now });

/** How far a capture has got (0..1) at `now` */
export const progressOf = (z: DomZone, now: number): number =>
  Math.max(0, Math.min(1, (z.p ?? 0) + ((z.rate ?? 0) * Math.max(0, now - z.t)) / (CAPTURE_TIME * 1000)));

export type Standing = Record<Team, number>;

const rateFor = (n: number) => Math.min(MAX_RATE, 1 + (n - 1) * EXTRA_RATE);

/**
 * A zone with `here` standing in it, at `now`: its next record, or null if nothing about it changes.
 * One side alone takes it (from the other, or from nobody); both at once hold it where it is; left alone,
 * or with its owners back in it, a capture runs down again.
 */
export function stepZone(z: DomZone, here: Standing, now: number): DomZone | null {
  let p = progressOf(z, now);
  let { by } = z;
  let owner = z.owner;
  const side: Team | null = here.red && !here.blue ? 'red' : here.blue && !here.red ? 'blue' : null;
  const contested = here.red > 0 && here.blue > 0;
  // Taken.
  if (by && p >= 1 && (z.rate ?? 0) > 0) {
    owner = by;
    by = undefined;
    p = 0;
  }
  if (by && p <= 0) by = undefined;
  let rate = 0;
  if (contested) rate = 0;
  else if (side && side !== owner) {
    if (by && by !== side) rate = -rateFor(here[side]);
    else {
      by = side;
      rate = rateFor(here[side]);
    }
  } else if (by) rate = side ? -rateFor(here[side]) : -1;
  if (owner === z.owner && by === z.by && rate === (z.rate ?? 0)) return null;
  // (Firebase refuses undefined.)
  return { ...(owner ? { owner } : {}), ...(by ? { by, p } : {}), ...(rate ? { rate } : {}), t: now };
}

/** Points due at `now`, and when the last one paid out was: whole intervals only, so an owner change never pays twice */
export function payOut(dom: DomRecord, now: number): { red: number; blue: number; paid: number } | null {
  // (More than a few due means nobody was refereeing: those aren't made up for.)
  const due = Math.min(3, Math.floor((now - dom.paid) / (PAY_EVERY * 1000)));
  if (due < 1) return null;
  const held = (team: Team) => ZONE_IDS.filter((id) => dom.zones[id].owner === team).length * due;
  return { red: held('red'), blue: held('blue'), paid: dom.paid + Math.floor((now - dom.paid) / (PAY_EVERY * 1000)) * PAY_EVERY * 1000 };
}
