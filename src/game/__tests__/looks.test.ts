import { describe, expect, it } from 'vitest';
import { BODIES, FINISHES, HELMETS, PATTERNS, SHADE_MAX, SHADE_MIN, STANDARD_LOOK, lookKey, parseLook, shadeAt, unlockedBetween } from '../looks';
import { MAX_LEVEL } from '../progress';

describe('looks', () => {
  it('everything can be unlocked, and everyone has one of each from the start', () => {
    for (const list of [PATTERNS, FINISHES, HELMETS, BODIES]) {
      expect(list[0]!.level).toBe(1);
      expect(new Set(list.map((u) => u.id)).size).toBe(list.length);
      for (const u of list) expect(u.level).toBeLessThanOrEqual(MAX_LEVEL);
    }
  });
  it('go through their key and back, within the database’s 40 characters', () => {
    for (const p of PATTERNS) for (const f of FINISHES) for (const h of HELMETS) {
      const look = { pattern: p.id, finish: f.id, helmet: h.id, body: 'soldier' as const };
      expect(parseLook(lookKey(look))).toEqual(look);
      expect(lookKey(look).length).toBeLessThanOrEqual(40);
    }
  });
  it('fall back to standard for anything unknown, or not unlocked yet', () => {
    for (const bad of [undefined, null, 7, '', 'x', 'nope.nope.nope', {}]) expect(parseLook(bad)).toEqual(STANDARD_LOOK);
    expect(parseLook('tiger.gold.white', 9)).toEqual({ pattern: 'plain', finish: 'stock', helmet: 'white', body: 'soldier' });
  });
  it('say what a level brings', () => {
    expect(unlockedBetween(1, 2)).toEqual(['Desert gun finish']);
    expect(unlockedBetween(5, 5)).toEqual([]);
    expect(unlockedBetween(0, MAX_LEVEL)).toHaveLength(PATTERNS.length + FINISHES.length + HELMETS.length + BODIES.length);
  });
  it('patterns vary the uniform’s colour, and on the whole leave it as light as it was', () => {
    for (const { id } of PATTERNS) {
      const shades: number[] = [];
      for (let x = -0.3; x <= 0.3; x += 0.03) for (let y = -0.15; y <= 0.05; y += 0.04) for (let z = 0.2; z < 1.5; z += 0.03) shades.push(shadeAt(id, x, y, z));
      expect(Math.min(...shades)).toBeGreaterThanOrEqual(SHADE_MIN);
      expect(Math.max(...shades)).toBeLessThanOrEqual(SHADE_MAX);
      const mean = shades.reduce((a, b) => a + b, 0) / shades.length;
      expect(mean).toBeGreaterThan(0.75);
      expect(mean).toBeLessThan(1.15);
      expect(new Set(shades).size > 1).toBe(id !== 'plain');
    }
  });
});
