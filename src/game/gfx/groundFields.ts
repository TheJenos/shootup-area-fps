import { groundGradient, groundHeight, insideOutline, type MapBox, type MapData } from '../mapgen';
import { fbm } from '../textures';
import type { Look } from './looks';

/*
 * What the shaders know about a map seen from above, worked out once when it's built: where the ground
 * is hemmed in (soft shade against walls and under roofs), where puddles lie, and how high the ground is.
 *
 * Looks only. It's made on each client from the finished map and is no part of its fingerprint
 * (mapgen/hash.ts): puddles are a film on the ground you already stand on, so nothing about moving,
 * shooting or the map everyone agrees on changes.
 */

/** Metres per texel */
export const FIELD_CELL = 0.5;
/** Terrain heights are stored as a fraction of this (m) */
export const FIELD_HEIGHT = 8;
/** Water lies this far above the ground under it (m) */
export const WATER_DEPTH = 0.035;

/** A round basin full of water (the fountain) */
export interface Basin {
  x: number;
  z: number;
  y: number;
  r: number;
}

export interface GroundFields {
  /** Texels per side */
  size: number;
  /** R: open sky (1) to hemmed in (0), G: puddles, B: near water, A: terrain height / FIELD_HEIGHT */
  data: Uint8Array<ArrayBuffer>;
  basins: Basin[];
  /** Whether there are any puddles at all */
  wet: boolean;
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const ease = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** How far a wall shades the ground in front of it (m) */
const SHADE_REACH = 1.8;
/** Puddles keep this clear of flags and spawns (m): their markings are painted on the ground */
const CLEAR_FLAG = 4.5;
const CLEAR_SPAWN = 2;

/** A wide, low, round box is a basin: it's filled to just under its brim */
const isBasin = (b: MapBox) => b.shape === 'cylinder' && b.visible !== false && b.w >= 4 && b.h <= 1.2;

export function buildGroundFields(map: MapData, look: Look): GroundFields {
  const { half, ground } = map;
  const size = Math.round((half * 2) / FIELD_CELL);
  const count = size * size;
  const at = (i: number) => (i + 0.5) * FIELD_CELL - half;
  const index = (m: number) => Math.min(size - 1, Math.max(0, Math.floor((m + half) / FIELD_CELL)));

  const height = new Float32Array(count);
  for (let k = 0; k < size; k++) for (let i = 0; i < size; i++) height[k * size + i] = groundHeight(ground, at(i), at(k));

  // Shade: every box near the ground takes some of the sky from what's beside it, more the taller it is.
  const open = new Float32Array(count).fill(1);
  const roofed = new Uint8Array(count);
  for (const b of map.boxes) {
    if (b.ramp || b.blocks === 'shots') continue;
    const x0 = b.x - b.w / 2;
    const x1 = b.x + b.w / 2;
    const z0 = b.z - b.d / 2;
    const z1 = b.z + b.d / 2;
    for (let k = index(z0 - SHADE_REACH); k <= index(z1 + SHADE_REACH); k++) {
      for (let i = index(x0 - SHADE_REACH); i <= index(x1 + SHADE_REACH); i++) {
        const c = k * size + i;
        const x = at(i);
        const z = at(k);
        const top = b.y + b.h - height[c]!;
        const gap = b.y - height[c]!;
        if (top <= 0.05) continue;
        const dist = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
        if (dist === 0 && gap > 0.5) roofed[c] = 1;
        const near = clamp01(1 - dist / SHADE_REACH);
        // Higher up off the ground, it shades less.
        const lift = clamp01(1 - gap / 4);
        open[c]! *= 1 - near * near * 0.5 * clamp01(top / 1.4) * lift;
      }
    }
  }

  const basins: Basin[] = map.boxes.filter(isBasin).map((b) => ({ x: b.x, z: b.z, y: b.y + b.h + 0.012, r: (b.w / 2) * 0.88 }));

  // Puddles: blotches of noise, only where the ground is nearly level and under open sky.
  const keepClear = [
    ...[map.flags.red, map.flags.blue].map(([x, , z]) => ({ x, z, r: CLEAR_FLAG })),
    ...map.spawns.map((s) => ({ x: s.x, z: s.z, r: CLEAR_SPAWN })),
  ];
  const ox = (map.hash % 97) / 97;
  const oz = (map.hash % 89) / 89;
  const level = 0.745 - look.puddles * 0.22;
  const water = new Float32Array(count);
  let wet = false;
  for (let k = 0; k < size; k++) {
    for (let i = 0; i < size; i++) {
      const c = k * size + i;
      if (roofed[c]) continue;
      const x = at(i);
      const z = at(k);
      if (!insideOutline(map.outline, half, x, z)) continue;
      const n = fbm(x / 256 + 0.5 + ox, z / 256 + 0.5 + oz, 36, 3);
      let w = ease(level - 0.05, level + 0.1, n);
      if (w <= 0) continue;
      const [gx, gz] = groundGradient(ground, x, z);
      w *= 1 - ease(0.03, 0.09, Math.hypot(gx, gz));
      for (const s of keepClear) w *= ease(s.r - 1, s.r + 1, Math.hypot(x - s.x, z - s.z));
      water[c] = w;
      if (w > 0.3) wet = true;
    }
  }

  const near = spread(water, size, 4);
  for (const b of basins) {
    for (let k = index(b.z - b.r - 3); k <= index(b.z + b.r + 3); k++) {
      for (let i = index(b.x - b.r - 3); i <= index(b.x + b.r + 3); i++) {
        const c = k * size + i;
        near[c] = Math.max(near[c]!, clamp01(1 - (Math.hypot(at(i) - b.x, at(k) - b.z) - b.r) / 3));
      }
    }
  }

  const data = new Uint8Array(count * 4);
  for (let c = 0; c < count; c++) {
    data[c * 4] = Math.round(255 * Math.max(0.25, open[c]!));
    data[c * 4 + 1] = Math.round(255 * water[c]!);
    data[c * 4 + 2] = Math.round(255 * clamp01(near[c]! * 1.6));
    data[c * 4 + 3] = Math.round(255 * clamp01(height[c]! / FIELD_HEIGHT));
  }
  return { size, data, basins, wet };
}

/** Blur: each cell becomes the mean of the (2r + 1)² cells round it */
function spread(src: Float32Array, size: number, r: number): Float32Array {
  const pass = (from: Float32Array, step: number, line: number) => {
    const out = new Float32Array(from.length);
    for (let l = 0; l < size; l++) {
      const at = (k: number) => (k < 0 || k >= size ? 0 : from[l * line + k * step]!);
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += at(k);
      for (let k = 0; k < size; k++) {
        out[l * line + k * step] = sum / (2 * r + 1);
        sum += at(k + r + 1) - at(k - r);
      }
    }
    return out;
  };
  return pass(pass(src, 1, size), size, 1);
}
