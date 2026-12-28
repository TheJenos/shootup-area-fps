/*
 * Looks: a pattern for the uniform, a finish for the guns, a colour for the helmet and a body, unlocked by level
 * and nothing but cosmetic. Teams have to stay readable, so a pattern only lightens and darkens the
 * uniform's own (team) colour, and zombies wear none. A player's choice travels on their record as
 * "pattern.finish.helmet", and ".body" for those who aren't the soldier; anything unknown in it is drawn as
 * standard. Every body has the same hitbox.
 */

import { hasModel } from './modelFiles';

export type PatternId = 'plain' | 'stripes' | 'camo' | 'digital' | 'tiger';
export type FinishId = 'stock' | 'desert' | 'arctic' | 'crimson' | 'gold';
export type HelmetId = 'black' | 'sand' | 'olive' | 'white' | 'chrome';
export type BodyId = 'soldier' | 'scout' | 'heavy';

export interface Look {
  pattern: PatternId;
  finish: FinishId;
  helmet: HelmetId;
  body: BodyId;
}

export interface Unlock<Id extends string> {
  id: Id;
  name: string;
  level: number;
}

export const PATTERNS: Unlock<PatternId>[] = [
  { id: 'plain', name: 'Plain', level: 1 },
  { id: 'stripes', name: 'Stripes', level: 3 },
  { id: 'camo', name: 'Camo', level: 6 },
  { id: 'digital', name: 'Digital', level: 11 },
  { id: 'tiger', name: 'Tiger', level: 18 },
];

/** `color`: what the wood, plastic and bright metal turn (the black parts stay); null leaves the gun as made */
export const FINISHES: (Unlock<FinishId> & { color: number | null; metal?: boolean })[] = [
  { id: 'stock', name: 'Standard', level: 1, color: null },
  { id: 'desert', name: 'Desert', level: 2, color: 0xb08d57 },
  { id: 'arctic', name: 'Arctic', level: 7, color: 0xc9d6df },
  { id: 'crimson', name: 'Crimson', level: 13, color: 0x8e1b22 },
  { id: 'gold', name: 'Gold', level: 20, color: 0xd9a520, metal: true },
];

export const HELMETS: (Unlock<HelmetId> & { color: number | null })[] = [
  { id: 'black', name: 'Black', level: 1, color: null },
  { id: 'sand', name: 'Sand', level: 4, color: 0x9c8560 },
  { id: 'olive', name: 'Olive', level: 5, color: 0x4d5534 },
  { id: 'white', name: 'White', level: 9, color: 0xc4c8cc },
  { id: 'chrome', name: 'Steel', level: 15, color: 0x7f8c99 },
];

const ALL_BODIES: Unlock<BodyId>[] = [
  { id: 'soldier', name: 'Soldier', level: 1 },
  { id: 'scout', name: 'Scout', level: 9 },
  { id: 'heavy', name: 'Heavy', level: 16 },
];
/** The bodies there are to choose from: those whose model has been made */
export const BODIES = ALL_BODIES.filter((b) => b.id === 'soldier' || hasModel('bodies', b.id));

export const STANDARD_LOOK: Look = { pattern: 'plain', finish: 'stock', helmet: 'black', body: 'soldier' };

export const lookKey = (l: Look): string => `${l.pattern}.${l.finish}.${l.helmet}${l.body === 'soldier' ? '' : `.${l.body}`}`;

const known = <Id extends string>(list: Unlock<Id>[], id: string | undefined, level: number, fallback: Id): Id =>
  list.find((u) => u.id === id && u.level <= level)?.id ?? fallback;

/** A look from its key. `level`: what the player has unlocked (others' records are taken at their word). */
export function parseLook(key: unknown, level = Infinity): Look {
  const [pattern, finish, helmet, body] = typeof key === 'string' ? key.split('.') : [];
  return {
    pattern: known(PATTERNS, pattern, level, STANDARD_LOOK.pattern),
    finish: known(FINISHES, finish, level, STANDARD_LOOK.finish),
    helmet: known(HELMETS, helmet, level, STANDARD_LOOK.helmet),
    body: known(BODIES, body, level, STANDARD_LOOK.body),
  };
}

/** What reaching `to` from `from` unlocks, by name */
export const unlockedBetween = (from: number, to: number): string[] =>
  [...PATTERNS.map((u) => ({ ...u, name: `${u.name} uniform` })), ...FINISHES.map((u) => ({ ...u, name: `${u.name} gun finish` })), ...HELMETS.map((u) => ({ ...u, name: `${u.name} helmet` })), ...BODIES.map((u) => ({ ...u, name: `${u.name} body` }))]
    .filter((u) => u.level > from && u.level <= to).map((u) => u.name);

const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Smooth-ish blobs: noise between whole-number points */
function blobs(x: number, y: number, z: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [fx, fy, fz] = [ease(x - ix), ease(y - iy), ease(z - iz)];
  let sum = 0;
  for (const [dx, dy, dz] of CORNERS) {
    sum += hash(ix + dx, iy + dy, iz + dz) * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
  }
  return sum;
}
const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const;

/** Darkest and lightest a pattern makes the uniform: enough to see, never enough to hide the team's colour */
export const SHADE_MIN = 0.55;
export const SHADE_MAX = 1.35;

/** How light `pattern` makes the uniform at a point of the body (m: x across, y front to back, z up) */
export function shadeAt(pattern: PatternId, x: number, y: number, z: number): number {
  switch (pattern) {
    case 'plain':
      return 1;
    case 'stripes':
      return Math.floor(z / 0.09) % 2 ? 0.6 : 1.1;
    case 'camo': {
      const n = blobs(x * 9 + 40, y * 9 + 40, z * 9);
      return n < 0.42 ? 0.58 : n < 0.58 ? 1 : 1.35;
    }
    case 'digital': {
      const n = hash(Math.floor(x / 0.05), Math.floor(y / 0.05), Math.floor(z / 0.05));
      return n < 0.35 ? 0.58 : n < 0.75 ? 1 : 1.3;
    }
    case 'tiger':
      return Math.sin(z * 55 + Math.sin(Math.abs(x) * 26 + y * 14) * 2.2) > 0.25 ? 0.55 : 1.2;
  }
}
