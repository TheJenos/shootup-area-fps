import { describe, expect, it } from 'vitest';
import { REVIVE_RANGE, bledOut, bleedLeft, goesDown, inReach, isDown, isUp } from '../downed';
import { refereeCall } from '../horde';

describe('going down', () => {
  it('only in a live Horde wave, with someone else still standing', () => {
    expect(goesDown('hrd', 'live', 1)).toBe(true);
    expect(goesDown('hrd', 'live', 0)).toBe(false);
    expect(goesDown('hrd', 'break', 2)).toBe(false);
    expect(goesDown('hrd', 'cleared', 2)).toBe(false);
    expect(goesDown('inf', 'live', 2)).toBe(false);
  });

  it('is neither standing nor dead', () => {
    expect([{ alive: true, down: 5 }, { alive: true }, { alive: false, down: 5 }].map((p) => [isUp(p), isDown(p)]))
      .toEqual([[false, true], [true, false], [false, false]]);
  });

  it('ends in death when time runs out, unless someone is on it', () => {
    expect(bledOut(1000, 999, false)).toBe(false);
    expect(bledOut(1000, 1000, false)).toBe(true);
    expect(bledOut(1000, 5000, true)).toBe(false);
    expect(bleedLeft(10_000, 9_100)).toBe(1);
    expect(bleedLeft(10_000, 12_000)).toBe(0);
  });

  it('is helped by whoever is close, on the same floor', () => {
    const me = { x: 0, y: 0, z: 0 };
    const near = { id: 'near', x: 1, y: 0, z: 0 };
    const far = { id: 'far', x: REVIVE_RANGE + 0.1, y: 0, z: 0 };
    const above = { id: 'above', x: 0, y: 3, z: 0 };
    expect(inReach(me, [far, above])).toBeNull();
    expect(inReach(me, [far, above, near])?.id).toBe('near');
  });

  it('still loses the round once nobody is standing', () => {
    // (The referee is given those on their feet as `alive`.)
    expect(refereeCall({ wave: 2, at: 0, left: 5 }, 10, { size: 3, alive: 0 }, 10)).toBe('overrun');
    expect(refereeCall({ wave: 2, at: 0, left: 5 }, 10, { size: 3, alive: 1 }, 10)).toBeNull();
  });
});
