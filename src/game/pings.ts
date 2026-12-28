import type { PickupType, PingEvent, PingKind, Vec3Tuple } from '../types';

/*
 * Pings: marking a spot for your team (middle-click, a key, or a touch button). What you were aiming at
 * decides what it says: an enemy, something to pick up, or just "here". The rules only; pinger.ts sends
 * and shows them.
 */

/** Seconds a ping stays up */
export const PING_LIFE = 6;
/** How far away something can be pinged (m) */
export const PING_RANGE = 150;
/** At most this many pings from one player in PING_WINDOW seconds */
export const PING_MAX = 3;
export const PING_WINDOW = 5;
/** Aiming this close to something lying around pings it rather than what's behind (m) */
export const PING_ITEM_RADIUS = 0.8;

export const PING_KINDS: Record<PingKind, { icon: string; label: string; color: string }> = {
  go: { icon: '⌖', label: 'Here', color: '#f2f5fa' },
  enemy: { icon: '!', label: 'Enemy', color: '#ff6b5e' },
  item: { icon: '★', label: 'Item', color: '#ffd166' },
};

export interface Ping {
  from: string;
  kind: PingKind;
  p: Vec3Tuple;
  item?: PickupType;
  /** When it goes (ms, the caller's clock) */
  until: number;
}

/** Lets PING_MAX through every PING_WINDOW seconds, for each player. */
export class PingLimit {
  private readonly times = new Map<string, number[]>();

  /** Whether `from` may ping at `now` (ms); if so, it counts. */
  allow(from: string, now: number): boolean {
    const recent = (this.times.get(from) ?? []).filter((t) => now - t < PING_WINDOW * 1000);
    const ok = recent.length < PING_MAX;
    if (ok) recent.push(now);
    this.times.set(from, recent);
    return ok;
  }
}

/** The pings that are up: one per player, their latest. */
export class PingBoard {
  private readonly pings = new Map<string, Ping>();

  add(from: string, kind: PingKind, p: Vec3Tuple, now: number, item?: PickupType): void {
    this.pings.set(from, { from, kind, p, until: now + PING_LIFE * 1000, ...(item ? { item } : {}) });
  }

  /** What's up at `now`; anything older is dropped. */
  live(now: number): Ping[] {
    for (const [from, ping] of this.pings) if (now >= ping.until) this.pings.delete(from);
    return [...this.pings.values()];
  }

  remove(from: string): void {
    this.pings.delete(from);
  }

  clear(): void {
    this.pings.clear();
  }
}

/** Pings come from other clients: only show ones that make sense. */
export const validPing = (evt: PingEvent): boolean =>
  Object.hasOwn(PING_KINDS, evt.k) && Array.isArray(evt.p) && evt.p.length === 3 && evt.p.every((n) => Number.isFinite(n) && Math.abs(n) < 1000);

type Point = { x: number; y: number; z: number };

/** The thing on the floor being aimed at: the nearest to the line of sight within PING_ITEM_RADIUS of it, no further than `max` */
export function itemOnRay<T extends Point>(items: readonly T[], from: Point, dir: Point, max: number): T | null {
  let best: T | null = null;
  let bestOff = PING_ITEM_RADIUS;
  for (const i of items) {
    const [x, y, z] = [i.x - from.x, i.y - from.y, i.z - from.z];
    const along = x * dir.x + y * dir.y + z * dir.z;
    if (along <= 0 || along > max) continue;
    const off = Math.hypot(x - dir.x * along, y - dir.y * along, z - dir.z * along);
    if (off <= bestOff) {
      best = i;
      bestOff = off;
    }
  }
  return best;
}
