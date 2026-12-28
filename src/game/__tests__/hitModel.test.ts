import { describe, expect, it } from 'vitest';
import { hitPlayer } from '../bot/hitscan';
import { shotDamage } from '../gunStats';
import { LEG_DAMAGE, onLegs } from '../hitModel';

describe('leg shots', () => {
  const at = (y: number, stance: 'stand' | 'crouch' = 'stand', size?: number) =>
    hitPlayer({ ox: 0, oy: y, oz: 10, dx: 0, dy: 0, dz: -1 }, { id: 'x', x: 0, y: 0, z: 0, stance, ...(size ? { size } : {}) }, 50);

  it('are those below the hips, wherever the hips are', () => {
    expect(at(0.5)).toMatchObject({ head: false, legs: true });
    expect(at(1.1)).toMatchObject({ head: false, legs: false });
    expect(at(1.62)).toMatchObject({ head: true, legs: false });
    expect(at(0.6, 'crouch')).toMatchObject({ legs: false });
    expect(at(1.1, 'stand', 1.5)).toMatchObject({ legs: true });
    expect(onLegs(10.5, 10, 'stand')).toBe(true);
  });

  it('do less than a body shot; the head is the head', () => {
    const body = shotDamage('rifle', false, 5);
    expect(shotDamage('rifle', false, 5, true)).toBe(Math.round(body * LEG_DAMAGE));
    expect(shotDamage('rifle', true, 5, true)).toBe(shotDamage('rifle', true, 5));
  });
});
