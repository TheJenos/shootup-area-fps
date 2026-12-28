import * as THREE from 'three';
import { FLOOR_TILE, GROUND_TILE, SURFACE_TILE, edgeDistance, fbm, noise, rng, type BoxSurface, type FloorTexture, type GroundKind } from '../textures';

/*
 * The shape of every surface in textures.ts: how high each point stands (metres), how rough it is and
 * how much of it is bare metal. Turned into a normal map and one packed occlusion / roughness / metalness
 * map (the glTF layout), made the first time a surface is drawn above low quality and then kept.
 *
 * The patterns line up with the colour textures: u runs right and v runs DOWN, as on their canvases.
 */

export interface SurfaceMaps {
  normal: THREE.DataTexture;
  /** R: occlusion in the cracks, G: roughness, B: metalness */
  orm: THREE.DataTexture;
}

export type SurfaceKey = `box:${BoxSurface}` | `floor:${FloorTexture}` | `ground:${GroundKind}`;

interface Point {
  /** Height (m) */
  h: number;
  rough: number;
  metal: number;
}

interface Relief {
  size: number;
  /** Metres across one repeat */
  tile: number;
  at(u: number, v: number, i: number, out: Point): void;
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
/** 0 at `a`, 1 at `b`, eased */
const ease = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const S = 512;
/** Noise fields shared by several surfaces: each is worked out once for the whole texture */
const fields = new Map<string, Float32Array>();
function field(scale: number, octaves: number, scaleY = scale): Float32Array {
  const key = `${scale}:${octaves}:${scaleY}`;
  let f = fields.get(key);
  if (!f) {
    f = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) f[y * S + x] = fbm(x / S, y / S, scale, octaves, scaleY) - 0.5;
    fields.set(key, f);
  }
  return f;
}
function grain(period: number): Float32Array {
  const key = `grain:${period}`;
  let f = fields.get(key);
  if (!f) {
    f = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) f[y * S + x] = noise((x / S) * period, (y / S) * period, period) - 0.5;
    fields.set(key, f);
  }
  return f;
}

const make = (tile: number, build: () => Relief['at']): (() => Relief) => () => ({ size: S, tile, at: build() });

const RELIEFS: Record<Exclude<SurfaceKey, 'ground:hazard'>, () => Relief> = {
  'box:crate': make(1.6, () => {
    const wood = field(2, 3, 24);
    const frame = 0.085;
    return (u, v, i, o) => {
      const border = Math.min(u, 1 - u, v, 1 - v);
      const raised = Math.max(1 - ease(frame - 0.006, frame + 0.004, border), 1 - ease(0.055, 0.066, Math.abs(u - v)));
      const seam = ease(0.012, 0.035, edgeDistance((v - frame) / (1 - 2 * frame) + 1, 4));
      o.h = raised * 0.018 + (raised > 0.5 ? 0 : (seam - 1) * 0.01) + wood[i]! * 0.006;
      o.rough = 0.8 + wood[i]! * 0.3;
    };
  }),
  'box:concrete': make(SURFACE_TILE.concrete!, () => {
    const soft = field(6, 4);
    const fine = grain(128);
    return (u, v, i, o) => {
      let h = soft[i]! * 0.02 + fine[i]! * 0.002;
      h -= (1 - ease(0.004, 0.011, Math.min(edgeDistance(u, 2), edgeDistance(v, 2)))) * 0.012;
      const tie = Math.hypot(edgeDistance(u + 0.25, 2) / 2, edgeDistance(v + 0.25, 2) / 2);
      h -= (1 - ease(0.005, 0.009, tie)) * 0.014;
      o.h = h;
      o.rough = 0.82 + soft[i]! * 0.35;
    };
  }),
  'box:brick': make(SURFACE_TILE.brick!, () => {
    const rough = field(16, 3);
    const rand = rng(11);
    const out = Float32Array.from({ length: 32 }, () => rand());
    return (u, v, i, o) => {
      const row = Math.floor(v * 8);
      const bu = (u + (row % 2 ? 0.125 : 0)) % 1;
      const fu = (bu * 4) % 1;
      const fv = (v * 8) % 1;
      const edge = Math.min(Math.min(fu, 1 - fu) * 2, Math.min(fv, 1 - fv));
      const brick = ease(0.07, 0.17, edge);
      o.h = brick * (0.011 + out[row * 4 + Math.floor(bu * 4)]! * 0.005) + rough[i]! * 0.007;
      o.rough = 0.95 - brick * 0.17 + rough[i]! * 0.2;
    };
  }),
  'box:metal': make(SURFACE_TILE.metal!, () => {
    const streaks = field(16, 3, 2);
    return (u, v, i, o) => {
      const rust = clamp01((streaks[i]! - 0.05) * 5);
      const seam = Math.abs(v - 0.5);
      o.h = Math.sin(u * 10 * Math.PI * 2) * 0.012 - (1 - ease(0.004, 0.01, seam)) * 0.006 + streaks[i]! * 0.002;
      if (seam < 0.03 && seam > 0.012 && edgeDistance(u + 0.05, 10) < 0.06) o.h += 0.006;
      o.rough = 0.42 + rust * 0.42 + streaks[i]! * 0.15;
      o.metal = 0.45 * (1 - rust);
    };
  }),
  'box:perimeter': make(SURFACE_TILE.perimeter!, () => {
    const soft = field(5, 4);
    const fine = grain(160);
    return (u, v, i, o) => {
      o.h = soft[i]! * 0.025 + fine[i]! * 0.003
        - (1 - ease(0.003, 0.008, edgeDistance(u, 2))) * 0.02 - (1 - ease(0.003, 0.007, Math.abs(v - 0.06))) * 0.02;
      o.rough = 0.86 + soft[i]! * 0.3;
    };
  }),
  'box:planks': make(SURFACE_TILE.planks!, () => {
    const wood = field(3, 3, 32);
    const rand = rng(21);
    const shade = Float32Array.from({ length: 24 }, () => rand());
    return (u, v, i, o) => {
      const row = Math.floor(v * 8);
      const along = (u + shade[row]! * 0.7) % 1;
      const seam = Math.min(ease(0.015, 0.07, edgeDistance(v, 8)), ease(0.003, 0.012, edgeDistance(along, 2)));
      o.h = (seam - 1) * 0.01 + wood[i]! * 0.006 + shade[8 + row]! * 0.003;
      o.rough = 0.74 + wood[i]! * 0.35;
    };
  }),
  'box:container': make(SURFACE_TILE.container!, () => {
    const spots = field(10, 4);
    return (u, v, i, o) => {
      const t = (u * 6) % 1;
      const face = 1 - ease(0.35, 0.47, t) + ease(0.85, 0.97, t);
      const rail = ease(0.045, 0.06, Math.min(v, 1 - v));
      const rust = clamp01((spots[i]! - 0.08) * 6);
      o.h = (rail > 0 ? face * 0.03 * rail : 0) + (1 - rail) * 0.03 + spots[i]! * 0.003;
      o.rough = 0.45 + rust * 0.4 + spots[i]! * 0.2;
      o.metal = 0.35 * (1 - rust);
    };
  }),
  'box:rock': make(SURFACE_TILE.rock!, () => {
    const big = field(4, 5);
    const mid = field(16, 3);
    const crack = field(3, 4);
    return (_u, _v, i, o) => {
      // Ridges rather than round lumps, so it reads as broken stone.
      o.h = (0.5 - Math.abs(big[i]!)) * 0.1 + mid[i]! * 0.022 - (1 - ease(0.004, 0.02, Math.abs(crack[i]!))) * 0.01;
      o.rough = 0.88 + mid[i]! * 0.3;
    };
  }),
  'box:grass': make(SURFACE_TILE.grass!, () => turf(field(6, 4), blades(260, 90))),
  'box:plaster': make(SURFACE_TILE.plaster!, () => {
    const soft = field(16, 3);
    const fine = grain(128);
    return (_u, _v, i, o) => {
      o.h = soft[i]! * 0.006 + fine[i]! * 0.0015;
      o.rough = 0.88 + soft[i]! * 0.15;
    };
  }),
  'floor:tiles': make(FLOOR_TILE, () => {
    const soft = field(6, 4);
    const rand = rng(3);
    const shade = Float32Array.from({ length: 16 }, () => rand());
    return (u, v, i, o) => {
      const face = ease(0.018, 0.045, Math.min(edgeDistance(u, 4), edgeDistance(v, 4)));
      const t = shade[Math.floor(v * 4) * 4 + Math.floor(u * 4)]!;
      o.h = face * 0.008 + soft[i]! * 0.006;
      o.rough = 0.95 - face * (0.33 + t * 0.14) + soft[i]! * 0.4;
    };
  }),
  'floor:sand': make(FLOOR_TILE, () => {
    const soft = field(4, 3);
    const fine = grain(160);
    return (_u, v, i, o) => {
      // The same warp as the colour texture (its noise runs 0..1), so light and paint agree.
      o.h = Math.sin((v * 14 + (soft[i]! + 0.5) * 3) * Math.PI * 2) * 0.007 + fine[i]! * 0.004;
      o.rough = 0.93 + fine[i]! * 0.1;
    };
  }),
  'floor:snow': make(FLOOR_TILE, () => {
    const soft = field(5, 4);
    const fine = grain(128);
    return (_u, _v, i, o) => {
      o.h = soft[i]! * 0.07 + fine[i]! * 0.004;
      o.rough = 0.7 + fine[i]! * 0.35;
    };
  }),
  'floor:asphalt': make(FLOOR_TILE, () => asphalt(5)),
  'floor:plate': make(FLOOR_TILE, () => {
    const soft = field(6, 4);
    return (u, v, i, o) => {
      const ix = Math.floor(u * 12);
      const iy = Math.floor(v * 12);
      const fx = u * 12 - ix - 0.5;
      const fy = v * 12 - iy - 0.5;
      const flip = (ix + iy) % 2 === 0;
      const a = Math.abs(flip ? fx + fy : fx - fy);
      const b = Math.abs(flip ? fx - fy : fx + fy);
      const raised = (1 - ease(0.26, 0.38, a)) * (1 - ease(0.04, 0.11, b));
      const seam = ease(0.002, 0.008, Math.min(edgeDistance(u, 2), edgeDistance(v, 2)));
      o.h = raised * 0.007 + (seam - 1) * 0.008;
      // Worn shiny on the raised bits, dull with grime between them.
      o.rough = 0.62 - raised * 0.24 + soft[i]! * 0.5;
      o.metal = 0.35;
    };
  }),
  'floor:grass': make(FLOOR_TILE, () => turf(field(5, 4), blades(300, 110))),
  'ground:road': make(GROUND_TILE.road, () => asphalt(4)),
  'ground:sidewalk': make(GROUND_TILE.sidewalk, () => {
    const soft = field(6, 4);
    return (u, v, i, o) => {
      o.h = ease(0.008, 0.026, Math.min(edgeDistance(u, 2), edgeDistance(v, 2))) * 0.008 + soft[i]! * 0.006;
      o.rough = 0.8 + soft[i]! * 0.4;
    };
  }),
  'ground:grass': make(GROUND_TILE.grass, () => turf(field(5, 4), blades(300, 110))),
  'ground:dirt': make(GROUND_TILE.dirt, () => {
    const soft = field(6, 4);
    const mid = field(16, 3);
    const fine = grain(128);
    return (_u, _v, i, o) => {
      o.h = soft[i]! * 0.05 + mid[i]! * 0.018 + clamp01((fine[i]! - 0.3) * 5) * 0.008;
      o.rough = 0.9 + soft[i]! * 0.25;
    };
  }),
  'ground:concrete': make(GROUND_TILE.concrete, () => {
    const soft = field(6, 4);
    const fine = grain(128);
    return (u, v, i, o) => {
      o.h = soft[i]! * 0.016 + fine[i]! * 0.002 - (1 - ease(0.003, 0.009, Math.min(edgeDistance(u, 1), edgeDistance(v, 1)))) * 0.012;
      o.rough = 0.78 + soft[i]! * 0.5;
    };
  }),
};

function blades(x: number, y: number): Float32Array {
  const key = `blades:${x}:${y}`;
  let f = fields.get(key);
  if (!f) {
    f = new Float32Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) f[j * S + i] = noise((i / S) * x, (j / S) * y, x) - 0.5;
    fields.set(key, f);
  }
  return f;
}

function turf(soft: Float32Array, blade: Float32Array): Relief['at'] {
  return (_u, _v, i, o) => {
    o.h = soft[i]! * 0.06 + blade[i]! * 0.012;
    o.rough = 0.92 + blade[i]! * 0.12;
  };
}

function asphalt(crackScale: number): Relief['at'] {
  const crack = field(crackScale, 4);
  const patch = field(3, 3);
  const fine = grain(200);
  return (_u, _v, i, o) => {
    o.h = fine[i]! * 0.007 - (1 - ease(0.003, 0.014, Math.abs(crack[i]!))) * 0.012;
    // Tar patches are smoother than the stone round them.
    o.rough = 0.92 + fine[i]! * 0.12 - ease(0.1, 0.14, patch[i]!) * 0.35;
  };
}

/** How far around a point (texels) counts as its surroundings, for the occlusion in cracks */
const CAVITY = 6;

/** Mean over a (2r + 1)² square, wrapping round the edges */
function blur(h: Float32Array, size: number, r: number): Float32Array {
  const pass = (src: Float32Array, step: number, line: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < size; l++) {
      const at = (k: number) => src[l * line + (((k % size) + size) % size) * step]!;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += at(k);
      for (let k = 0; k < size; k++) {
        out[l * line + k * step] = sum / (2 * r + 1);
        sum += at(k + r + 1) - at(k - r);
      }
    }
    return out;
  };
  return pass(pass(h, 1, size), size, 1);
}

/** The raw bytes of both maps, bottom row first (as WebGL wants data textures) */
export function reliefBytes(key: Exclude<SurfaceKey, 'ground:hazard'>): { size: number; normal: Uint8Array<ArrayBuffer>; orm: Uint8Array<ArrayBuffer> } {
  const { size, tile, at } = RELIEFS[key]();
  const heights = new Float32Array(size * size);
  const orm = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const p: Point = { h: 0, rough: 1, metal: 0 };
  const row = (y: number) => (size - 1 - y) * size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      p.metal = 0;
      at(x / size, y / size, i, p);
      heights[i] = p.h;
      const o = (row(y) + x) * 4;
      orm[o + 1] = 255 * Math.min(1, Math.max(0.05, p.rough));
      orm[o + 2] = 255 * clamp01(p.metal);
      orm[o + 3] = 255;
    }
  }
  const around = blur(heights, size, CAVITY);
  const perMetre = size / tile / 2;
  for (let y = 0; y < size; y++) {
    const up = ((y + size - 1) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // Slopes in real metres; v runs down the canvas but up the texture, hence the signs.
      const nx = -(heights[y * size + ((x + 1) % size)]! - heights[y * size + ((x + size - 1) % size)]!) * perMetre;
      const ny = (heights[down + x]! - heights[up + x]!) * perMetre;
      const l = Math.hypot(nx, ny, 1);
      const o = (row(y) + x) * 4;
      normal[o] = 127.5 + (127.5 * nx) / l;
      normal[o + 1] = 127.5 + (127.5 * ny) / l;
      normal[o + 2] = 127.5 + 127.5 / l;
      normal[o + 3] = 255;
      // A point below its surroundings sees less of the sky; 1 cm down is about a third gone.
      orm[o] = 255 * Math.min(1, Math.max(0.35, 1 - Math.max(0, around[i]! - heights[i]!) * 32));
    }
  }
  return { size, normal, orm };
}

const cache = new Map<SurfaceKey, SurfaceMaps>();

/** The normal and roughness maps for a surface (null for paint, which is as flat as what it's on). */
export function surfaceMaps(key: SurfaceKey): SurfaceMaps | null {
  if (key === 'ground:hazard') return null;
  let maps = cache.get(key);
  if (!maps) {
    const { size, normal, orm } = reliefBytes(key);
    const tex = (data: Uint8Array<ArrayBuffer>) => {
      const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    maps = { normal: tex(normal), orm: tex(orm) };
    cache.set(key, maps);
  }
  return maps;
}
