import * as THREE from 'three';
import { fbm, rng } from '../textures';

/*
 * Two small tiling textures the shaders in this folder read instead of working noise out per pixel.
 * Made once and kept for the lifetime of the page, like the surface textures.
 */

function dataTexture(data: Uint8Array<ArrayBuffer>, size: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let noiseTex: THREE.DataTexture | null = null;
/** R: soft fractal noise, G: a second, finer one, BA: the slope of R along u and v (0.5 = flat), for ripples */
export function noiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const S = 256;
  const soft = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) soft[y * S + x] = fbm(x / S, y / S, 6, 4);
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = soft[y * S + ((x + 1) % S)]! - soft[y * S + ((x + S - 1) % S)]!;
      const dy = soft[((y + 1) % S) * S + x]! - soft[((y + S - 1) % S) * S + x]!;
      // Fractal noise bunches up round 0.5: stretched so the shaders get the whole range.
      data[i * 4] = 255 * Math.min(1, Math.max(0, (soft[i]! - 0.5) * 1.7 + 0.5));
      data[i * 4 + 1] = 255 * Math.min(1, Math.max(0, (fbm(x / S, y / S, 17, 3) - 0.5) * 1.6 + 0.5));
      data[i * 4 + 2] = 255 * Math.min(1, Math.max(0, dx * 6 + 0.5));
      data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, dy * 6 + 0.5));
    }
  }
  return (noiseTex = dataTexture(data, S));
}

let causticTex: THREE.DataTexture | null = null;
/** The net of bright lines sunlight makes through moving water: the edges between scattered cells (R) */
export function causticTexture(): THREE.DataTexture {
  if (causticTex) return causticTex;
  const S = 256;
  const cells = 7;
  const rand = rng(77);
  const px = Float32Array.from({ length: cells * cells }, () => rand());
  const py = Float32Array.from({ length: cells * cells }, () => rand());
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Bent a little, so the edges between cells curve instead of running straight.
      const u = x / S + (fbm(x / S, y / S, 5, 2) - 0.5) * 0.12;
      const v = y / S + (fbm(y / S, x / S, 5, 2) - 0.5) * 0.12;
      const cx = Math.floor(u * cells);
      const cy = Math.floor(v * cells);
      let near = 9;
      let next = 9;
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let i = cx - 1; i <= cx + 1; i++) {
          const k = (((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells);
          const d = Math.hypot(i + px[k]! - u * cells, j + py[k]! - v * cells);
          if (d < near) { next = near; near = d; } else if (d < next) next = d;
        }
      }
      const line = Math.pow(1 - Math.min(1, (next - near) * 1.5), 4);
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255 * line;
      data[i + 3] = 255;
    }
  }
  return (causticTex = dataTexture(data, S));
}
