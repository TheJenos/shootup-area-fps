import { describe, expect, it } from 'vitest';
import { EMOTES, EmoteWheel, emoteOf, handsFor, pickAt } from '../emotes';

describe('the emote wheel', () => {
  it('picks by direction, clockwise from the top, and nothing in the middle', () => {
    expect(pickAt(3, -4)).toBe(-1);
    expect([pickAt(0, -60), pickAt(60, 0), pickAt(0, 60), pickAt(-60, 0)]).toEqual([0, 1, 2, 3]);
    expect(pickAt(-10, -60)).toBe(0);
  });

  it('does what is pointed at when let go, however far the mouse went', () => {
    const wheel = new EmoteWheel();
    wheel.open();
    expect(wheel.close()).toBeNull();
    wheel.open();
    wheel.move(4000, 0);
    wheel.move(-160, 0);
    expect(wheel.close()?.kind).toBe(EMOTES[3]!.kind);
    expect(wheel.close()).toBeNull();
  });

  it('knows its own, and keeps every hand within an arm of the head', () => {
    expect(emoteOf('wave')?.label).toBe('Wave');
    expect(emoteOf('dab')).toBeUndefined();
    for (const e of EMOTES) {
      for (let t = 0; t < e.length; t += 0.1) {
        const { right, left } = handsFor(e.kind, t, 0.4);
        for (const h of [right, left]) if (h) expect(Math.hypot(h.forward, h.up, h.out)).toBeLessThan(0.85);
      }
    }
  });
});
