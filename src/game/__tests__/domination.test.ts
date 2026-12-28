import { describe, expect, it } from 'vitest';
import { CAPTURE_TIME, PAY_EVERY, ZONE_IDS, newDom, payOut, progressOf, stepZone, zoneAt, zoneSpots } from '../domination';
import type { DomZone } from '../../types';

const S = 1000;
const none = { red: 0, blue: 0 };
const red = (n = 1) => ({ red: n, blue: 0 });
const blue = (n = 1) => ({ red: 0, blue: n });

describe('domination zones', () => {
  it('are taken by standing in them, faster together', () => {
    const start = stepZone({ t: 0 }, red(), 0)!;
    expect(start).toEqual({ by: 'red', p: 0, rate: 1, t: 0 });
    expect(stepZone(start, red(), 2 * S)).toBeNull();
    expect(progressOf(start, 2.5 * S)).toBeCloseTo(2.5 / CAPTURE_TIME);
    expect(stepZone(start, red(), CAPTURE_TIME * S)).toEqual({ owner: 'red', t: CAPTURE_TIME * S });
    const pair = stepZone({ t: 0 }, red(2), 0)!;
    expect(progressOf(pair, 2 * S)).toBeGreaterThan(progressOf(start, 2 * S));
    expect(stepZone({ t: 0 }, red(9), 0)!.rate).toBe(2);
  });

  it('wait while both teams are in them, and carry on from there', () => {
    const start = stepZone({ t: 0 }, red(), 0)!;
    const held = stepZone(start, { red: 1, blue: 1 }, 2 * S)!;
    expect(held.rate).toBeUndefined();
    expect(progressOf(held, 60 * S)).toBeCloseTo(2 / CAPTURE_TIME);
    const on = stepZone(held, red(), 60 * S)!;
    expect(stepZone(on, red(), 63 * S)).toMatchObject({ owner: 'red' });
  });

  it('run down when left, then belong to whoever had them', () => {
    const owned: DomZone = { owner: 'blue', t: 0 };
    expect(stepZone(owned, blue(), 5 * S)).toBeNull();
    const start = stepZone(owned, red(), 0)!;
    const left = stepZone(start, none, 2 * S)!;
    expect(left).toMatchObject({ owner: 'blue', by: 'red', rate: -1 });
    expect(stepZone(left, none, 4 * S)).toEqual({ owner: 'blue', t: 4 * S });
  });

  it("have the other side's capture undone before their own", () => {
    const start = stepZone({ t: 0 }, red(), 0)!;
    const turned = stepZone(start, blue(), 3 * S)!;
    expect(turned).toMatchObject({ by: 'red', rate: -1 });
    expect(stepZone(turned, blue(), 6 * S)).toEqual({ by: 'blue', p: 0, rate: 1, t: 6 * S });
  });
});

describe('domination points', () => {
  it('come in whole intervals, once', () => {
    const dom = newDom(0);
    dom.zones.a = { owner: 'red', t: 0 };
    dom.zones.b = { owner: 'red', t: 0 };
    dom.zones.c = { owner: 'blue', t: 0 };
    expect(payOut(dom, PAY_EVERY * S - 1)).toBeNull();
    const paid = payOut(dom, PAY_EVERY * S + 700)!;
    expect(paid).toEqual({ red: 2, blue: 1, paid: PAY_EVERY * S });
    expect(payOut({ ...dom, paid: paid.paid }, PAY_EVERY * S + 800)).toBeNull();
    // Nobody refereeing for a minute isn't paid for in full.
    expect(payOut(dom, 60 * S)).toEqual({ red: 6, blue: 3, paid: 60 * S });
  });
});

describe('domination spots', () => {
  const flags = { red: [0, 0, 40], blue: [0, 0, -40] } as never;
  const floor = () => ({ y: 0, room: 1 });

  it('sit evenly between the flags, A nearest red', () => {
    const z = zoneSpots({ flags, layout: undefined } as never, floor);
    expect([z.a.z, z.b.z, z.c.z]).toEqual([20, 0, -20]);
    expect(zoneAt(z, { x: 2, y: 0, z: 1 })).toBe('b');
    expect(zoneAt(z, { x: 2, y: 6, z: 1 })).toBeNull();
    expect(zoneAt(z, { x: 0, y: 0, z: 10 })).toBeNull();
  });

  it('follow the main route, whichever way its halves run, and keep off what is in the way', () => {
    const routes = [
      { role: 'main', points: [[0, 0], [20, 0], [20, 40], [0, 40]] },
      { role: 'main', points: [[0, 0], [-20, 0], [-20, -40], [0, -40]] },
    ];
    const z = zoneSpots({ flags, layout: { routes } } as never, (x, zz) => (Math.hypot(x - 20, zz - 20) < 3 ? null : floor()));
    expect(z.a.x).toBeGreaterThan(10);
    expect(Math.hypot(z.a.x - 20, z.a.z - 20)).toBeGreaterThanOrEqual(3);
    expect(z.c.x).toBeLessThan(-10);
    expect(ZONE_IDS.every((id) => Number.isFinite(z[id].x))).toBe(true);
  });
});
