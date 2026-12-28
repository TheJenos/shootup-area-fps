import { describe, expect, it } from 'vitest';
import { WARM_AFTER, WARM_START, WarmUp } from '../warmup';

const s = { warm: false, mode: 'ffa' as const, players: 1, scored: false, now: 0 };

describe('warm-up', () => {
  it('begins once someone has been alone for a while', () => {
    const w = new WarmUp();
    expect(w.decide(s)).toBeNull();
    expect(w.decide({ ...s, now: WARM_AFTER - 0.1 })).toBeNull();
    expect(w.decide({ ...s, now: WARM_AFTER })).toBe('warm');
  });

  it('counts the time alone from the last time there was company', () => {
    const w = new WarmUp();
    w.decide(s);
    w.decide({ ...s, players: 2, now: 5 });
    expect(w.decide({ ...s, now: 8 })).toBeNull();
    expect(w.decide({ ...s, now: 8 + WARM_AFTER })).toBe('warm');
  });

  it('leaves a round with points in it alone, and Horde', () => {
    const w = new WarmUp();
    w.decide({ ...s, scored: true });
    expect(w.decide({ ...s, scored: true, now: 60 })).toBeNull();
    expect(w.decide({ ...s, mode: 'hrd', now: 60 })).toBeNull();
  });

  it('starts the match shortly after a second player joins', () => {
    const w = new WarmUp();
    const warm = { ...s, warm: true };
    expect(w.decide({ ...warm, now: 100 })).toBeNull();
    expect(w.decide({ ...warm, players: 2, now: 101 })).toBeNull();
    // They left again before it began.
    expect(w.decide({ ...warm, now: 102 })).toBeNull();
    expect(w.decide({ ...warm, players: 2, now: 110 })).toBeNull();
    expect(w.decide({ ...warm, players: 2, now: 110 + WARM_START })).toBe('start');
  });
});
