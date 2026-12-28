import { describe, expect, it } from 'vitest';
import { GROUND_TILE, SURFACE_TILE } from '../../textures';
import { reliefBytes, type SurfaceKey } from '../relief';

const keys = [
  ...Object.keys(SURFACE_TILE).map((k) => `box:${k}`),
  ...['tiles', 'sand', 'snow', 'asphalt', 'plate', 'grass'].map((k) => `floor:${k}`),
  ...Object.keys(GROUND_TILE).filter((k) => k !== 'hazard').map((k) => `ground:${k}`),
] as Exclude<SurfaceKey, 'ground:hazard'>[];

describe('surface relief', () => {
  it.each(keys)('%s: level overall, not flat, and never mirror-smooth', (key) => {
    const { size, normal, orm } = reliefBytes(key);
    let x = 0;
    let y = 0;
    let bumpy = 0;
    let smoothest = 255;
    for (let i = 0; i < size * size; i++) {
      const nx = normal[i * 4]! - 127.5;
      const ny = normal[i * 4 + 1]! - 127.5;
      x += nx;
      y += ny;
      bumpy += Math.hypot(nx, ny);
      smoothest = Math.min(smoothest, orm[i * 4 + 1]!);
    }
    const n = size * size;
    // It tiles, so what goes up comes down: no overall lean.
    expect(Math.abs(x / n)).toBeLessThan(3);
    expect(Math.abs(y / n)).toBeLessThan(3);
    expect(bumpy / n).toBeGreaterThan(1);
    expect(smoothest).toBeGreaterThan(50);
  });
});
