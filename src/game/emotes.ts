import type { EmoteKind } from '../types';

/*
 * Emotes: hold the key for a wheel of four, let go to do the one pointed at. Everyone else sees the
 * gesture (remotePlayer.ts); moving, shooting or getting hurt ends it early.
 */

export interface EmoteDef {
  kind: EmoteKind;
  label: string;
  icon: string;
  /** Seconds it takes */
  length: number;
}

/** Clockwise from the top of the wheel */
export const EMOTES: EmoteDef[] = [
  { kind: 'wave', label: 'Wave', icon: '👋', length: 2.2 },
  { kind: 'cheer', label: 'Cheer', icon: '🙌', length: 2.2 },
  { kind: 'point', label: 'Point', icon: '👉', length: 1.8 },
  { kind: 'salute', label: 'Salute', icon: '🫡', length: 1.8 },
];

export const emoteOf = (kind: unknown): EmoteDef | undefined => EMOTES.find((e) => e.kind === kind);

/** Between one emote and the next (ms) */
export const EMOTE_EVERY = 1_000;
/** Moving faster than this (m/s) ends one */
export const EMOTE_MAX_SPEED = 1.5;
/** The mouse has to go this far (px) from the wheel's middle to pick something */
const DEAD_ZONE = 24;
/** ...and going further than this doesn't make it harder to pick another */
const REACH = 90;

/** The wheel's pick for a pointer (x right, y down) from its middle: an index in EMOTES, or -1 in the middle */
export function pickAt(x: number, y: number): number {
  if (Math.hypot(x, y) < DEAD_ZONE) return -1;
  const turn = Math.atan2(x, -y) / (Math.PI * 2);
  return (Math.round(turn * EMOTES.length) + EMOTES.length) % EMOTES.length;
}

/** Where a hand goes, from the head's middle (m): along where they face, up, and out to the hand's side. Null: left alone */
export interface HandAt {
  forward: number;
  up: number;
  out: number;
  /** Where the fingers point and the palm faces, as directions the same way (missing: in line with the forearm) */
  fingers?: Direction;
  palm?: Direction;
}

type Direction = Pick<HandAt, 'forward' | 'up' | 'out'>;

/** Both hands, `t` seconds into an emote; `pitch` is how far up they're looking (radians) */
export function handsFor(kind: EmoteKind, t: number, pitch: number): { right: HandAt | null; left: HandAt | null } {
  switch (kind) {
    case 'wave':
      return { right: { forward: 0.15, up: 0.32, out: 0.38 + Math.sin(t * 11) * 0.14 }, left: null };
    case 'cheer': {
      const pump = Math.abs(Math.sin(t * 7)) * 0.16;
      return { right: { forward: 0.1, up: 0.28 + pump, out: 0.3 }, left: { forward: 0.1, up: 0.28 + pump, out: 0.3 } };
    }
    case 'point':
      return { right: { forward: 0.75 * Math.cos(pitch), up: -0.12 + 0.75 * Math.sin(pitch), out: 0.12 }, left: null };
    case 'salute':
      // (Fingertips at the brow, the palm down and out.)
      return {
        right: { forward: 0.12, up: 0.05, out: 0.27, fingers: { forward: 0.1, up: 0.45, out: -0.9 }, palm: { forward: 0.75, up: -0.6, out: -0.2 } },
        left: null,
      };
  }
}

/** The wheel while it's held open: the mouse turns into a pointer on it instead of looking around. */
export class EmoteWheel {
  private x = 0;
  private y = 0;
  isOpen = false;

  open(): void {
    this.x = this.y = 0;
    this.isOpen = true;
  }

  /** The mouse moved (px); returns what's picked now */
  move(dx: number, dy: number): number {
    this.x += dx;
    this.y += dy;
    const d = Math.hypot(this.x, this.y);
    if (d > REACH) {
      this.x *= REACH / d;
      this.y *= REACH / d;
    }
    return this.pick;
  }

  get pick(): number {
    return pickAt(this.x, this.y);
  }

  /** Let go: the emote picked, if any */
  close(): EmoteDef | null {
    const picked = this.isOpen ? EMOTES[this.pick] ?? null : null;
    this.isOpen = false;
    return picked;
  }
}
