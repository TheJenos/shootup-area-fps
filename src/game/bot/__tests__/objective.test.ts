import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics } from '../../physics';
import { Arena } from '../sim/arena';
import { OBS_SIZE } from '../observe';
import { defendedSite, goalFor, newPatrol, rescueFor } from '../objective';
import type { BodyView, CtfView } from '../observe';
import type { BotAction } from '../policy';

beforeAll(async () => {
  await loadPhysics();
});

const body = (id: string, team: 'red' | 'blue', x: number, z: number, alive = true): BodyView =>
  ({ id, x, y: 0, z, stance: 'stand', alive, hp: 100, maxHp: 100, team, carrying: false });
const bases = { ownBase: { x: 0, y: 0, z: 30 }, enemyBase: { x: 0, y: 0, z: -30 } };

function goal(self: { id: string; x: number; z: number; carrying?: boolean }, others: BodyView[], ctf: CtfView) {
  return goalFor({
    self: { id: self.id, team: 'red', x: self.x, y: 0, z: self.z, carrying: !!self.carrying },
    others, mode: 'ctf', ctf, patrolPoints: [], patrol: newPatrol(), now: 0,
  });
}

describe('the objective layer (CTF)', () => {
  const home: CtfView = { ...bases, own: { at: 'base' }, enemy: { at: 'base' } };

  it('sends the carrier home', () => {
    expect(goal({ id: 'r1', x: 0, z: -20, carrying: true }, [], { ...home, enemy: { at: 'carried', carrier: 'r1' } })).toEqual(bases.ownBase);
  });

  it('sends only the nearest to return our dropped flag', () => {
    const ctf: CtfView = { ...home, own: { at: 'ground', x: 0, y: 0, z: 10 } };
    const mates = [body('r2', 'red', 0, 25)];
    expect(goal({ id: 'r1', x: 0, z: 12 }, mates, ctf)).toEqual(ctf.own);
    expect(goal({ id: 'r1', x: 0, z: -25 }, mates, ctf)).not.toEqual(ctf.own);
  });

  it('chases whoever has our flag (the two nearest of us)', () => {
    const thief = body('b1', 'blue', 5, 0);
    const ctf: CtfView = { ...home, own: { at: 'carried', carrier: 'b1' } };
    const others = [thief, body('r2', 'red', 6, 2), body('r3', 'red', 0, 28)];
    // (Followed on a 5 m grid.)
    expect(goal({ id: 'r1', x: 4, z: 4 }, others, ctf)).toMatchObject({ x: 5, z: 0 });
  });

  it('keeps one of three in front of the flag, and sends the rest for theirs', () => {
    const others = [body('r2', 'red', 0, 29), body('r3', 'red', 2, 10)];
    // r1 is at the rally point with r3 beside it: they push on together.
    expect(goal({ id: 'r1', x: 0, z: 5 }, others, home)).toEqual(bases.enemyBase);
    // r2 is nearest home: it holds a spot 6 m in front of the flag, toward the middle.
    expect(goal({ id: 'r2', x: 0, z: 29 }, [body('r1', 'red', 0, 5), body('r3', 'red', 2, 10)], home)).toMatchObject({ x: 0, z: 24 });
  });

  it('gathers attackers at a rally point, and pushes once a second one arrives or it has waited long enough', () => {
    const patrol = newPatrol();
    const g = (x: number, z: number, others: BodyView[], now: number) => goalFor({
      self: { id: 'r1', team: 'red', x, y: 0, z, carrying: false }, others, mode: 'ctf', ctf: home, patrolPoints: [], patrol, now,
    });
    // Three of us: r3 holds home, r1 and r2 attack. r1 leaves first: to the rally point (40% of the way).
    const defender = body('r3', 'red', 0, 29);
    const rally = g(0, 20, [defender, body('r2', 'red', 0, 28)], 0);
    expect(rally).toMatchObject({ x: 0, z: 6 });
    // There, alone: it waits.
    expect(g(0, 6, [defender, body('r2', 'red', 0, 28)], 1)).toMatchObject({ x: 0, z: 6 });
    // r2 arrives: both go.
    expect(g(0, 6, [defender, body('r2', 'red', 2, 8)], 2)).toEqual(bases.enemyBase);
    // Waiting alone for too long also ends it.
    const patrol2 = newPatrol();
    const h = (now: number) => goalFor({
      self: { id: 'r1', team: 'red', x: 0, y: 0, z: 6, carrying: false }, others: [defender, body('r2', 'red', 0, 28)], mode: 'ctf', ctf: home,
      patrolPoints: [], patrol: patrol2, now,
    });
    expect(h(0)).toMatchObject({ z: 6 });
    expect(h(5)).toEqual(bases.enemyBase);
  });

  it('races for their dropped flag without waiting for company', () => {
    const ctf: CtfView = { ...home, enemy: { at: 'ground', x: 3, y: 0, z: -12 } };
    expect(goal({ id: 'r1', x: 0, z: 20 }, [body('r2', 'red', 0, 29), body('r3', 'red', 0, 28)], ctf)).toEqual(ctf.enemy);
  });

  it('plays for the flags, not for kills: attackers ignore fights off their route and keep going when hurt', () => {
    const g = (known: { x: number; y: number; z: number }[], hp = 1) => goalFor({
      self: { id: 'r1', team: 'red', x: 0, y: 0, z: -10, carrying: false },
      others: [body('r2', 'red', 0, 25), body('r3', 'red', 9, 26), body('r4', 'red', 2, -8)], mode: 'ctf', ctf: home,
      patrolPoints: [], patrol: { ...newPatrol(), rallied: true }, now: 0, hp, known,
    });
    // An enemy called out 10 m to the side: still the flag.
    expect(g([{ x: 10, y: 0, z: -10 }])).toEqual(bases.enemyBase);
    // Badly hurt: still the flag (no falling back to heal).
    expect(g([], 0.2)).toEqual(bases.enemyBase);
  });

  it('clears the guards off their flag before grabbing it, but not forever', () => {
    const patrol = { ...newPatrol(), rallied: true };
    const g = (z: number, known: { x: number; y: number; z: number }[], now: number) => goalFor({
      self: { id: 'r1', team: 'red', x: 0, y: 0, z, carrying: false },
      others: [body('r2', 'red', 0, 25), body('r3', 'red', 9, 26), body('r4', 'red', 2, -8)], mode: 'ctf', ctf: home,
      patrolPoints: [], patrol, now, known,
    });
    const guard = [{ x: 3, y: 0, z: -33 }];
    // 20 m out with someone at their flag: hold 10 m short of it and fight.
    expect(g(-10, guard, 0)).toMatchObject({ x: 0, z: -20 });
    // Nobody there any more: go and take it.
    expect(g(-20, [], 1)).toEqual(bases.enemyBase);
    // Still guarded after a long wait: go anyway.
    expect(g(-20, guard, 2)).toMatchObject({ z: -20 });
    expect(g(-20, guard, 30)).toEqual(bases.enemyBase);
  });

  it('has defenders go for enemies closing in on the flag, but not for fights elsewhere', () => {
    const g = (known: { x: number; y: number; z: number }[]) => goalFor({
      self: { id: 'r2', team: 'red', x: 0, y: 0, z: 24, carrying: false }, others: [body('r1', 'red', 0, 0), body('r3', 'red', 2, 0)],
      mode: 'ctf', ctf: home, patrolPoints: [], patrol: newPatrol(), now: 0, known,
    });
    // Someone 8 m from our flag: go get them.
    expect(g([{ x: 6, y: 0, z: 25 }])).toMatchObject({ x: 5, z: 25 });
    // A fight 12 m from the defender but 25 m from the flag: hold the spot.
    expect(g([{ x: 0, y: 0, z: 12 }])).toMatchObject({ x: 0, z: 24 });
  });
});

describe('the objective layer (FFA / TDM)', () => {
  const points = [{ x: 30, y: 0, z: -30, team: 'blue' as const }, { x: -30, y: 0, z: -30, team: 'blue' as const }, { x: 0, y: 0, z: 30, team: 'red' as const }];

  it('goes to a fight a teammate called out, if it\'s close enough', () => {
    const input = (known: { x: number; y: number; z: number }[]) => goalFor({
      self: { id: 'r1', team: 'red', x: 0, y: 0, z: 0, carrying: false }, others: [body('r2', 'red', 5, 5)], mode: 'tdm', ctf: null,
      patrolPoints: points, patrol: newPatrol(), now: 0, known,
    });
    expect(input([{ x: 12, y: 0, z: 0 }])).toMatchObject({ x: 10, z: 0 });
    // Too far: keep patrolling (toward the enemy's half).
    expect(input([{ x: 80, y: 0, z: 0 }]).z).toBe(-30);
  });
});

describe('travelling', () => {
  it('walks a bot to the enemy flag and home with it on its own', () => {
    // One red bot walking by the objective layer alone; blue stands still in its base area.
    // Seeded, so the run is the same every time.
    let r = 12345;
    const rand = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const arena = new Arena({ seed: 'TRAVEL1', size: 's', mode: 'ctf', players: 1, seconds: 240 }, rand);
    const obs = new Float32Array(OBS_SIZE);
    const still: BotAction = { move: 0, sprint: false, jump: false, crouch: false, fire: false, aimYaw: 0, aimPitch: 0 };
    const red = arena.agents.find((a) => a.team === 'red')!;
    const blue = arena.agents.find((a) => a.team === 'blue')!;
    // Keep blue out of the way (it never fights back here).
    blue.mover.position.set(arena.map.half - 3, blue.mover.position.y, arena.map.half - 3);
    while (!arena.done && red.captures === 0) {
      arena.step(arena.agents.map((a) => (a === red ? arena.travel(a, arena.observe(a, obs)) : still)));
    }
    expect(red.captures).toBeGreaterThan(0);
    arena.dispose();
  });
});

describe('pushing (CTF / S&D)', () => {
  it('keeps heading for the objective past enemies further off, and stands to fight one close by', async () => {
    const { OBS_LAYOUT } = await import('../observe');
    const { shouldPush, pushAction } = await import('../objective');
    const obs = new Float32Array(OBS_SIZE);
    const E = OBS_LAYOUT.enemies;
    obs[OBS_LAYOUT.attack + 1] = 1; // the route goes straight ahead
    obs[OBS_LAYOUT.attack + 2] = 40 / 60; // 40 m to go
    obs[OBS_LAYOUT.attack + 3] = 1;
    obs[E] = 1; // an enemy in view...
    obs[E + 4] = 30 / 60; // ...30 m away
    expect(shouldPush(obs)).toBe(true);
    const fight = { move: 3, sprint: true, jump: false, crouch: false, fire: true, aimYaw: 0.2, aimPitch: 0 } as unknown as BotAction;
    const a = pushAction(fight, obs);
    // Walks the route (forward), shooting as it goes.
    expect(a.move).toBe(1);
    expect(a.fire).toBe(true);
    // 10 m away: stand and fight (running past people shooting at it got bots killed).
    obs[E + 4] = 10 / 60;
    expect(shouldPush(obs)).toBe(false);
    // Only remembered, far off: sprint on.
    obs[E] = 0;
    obs[E + 4] = 30 / 60;
    expect(pushAction(fight, obs).sprint).toBe(true);
    // At the goal (a defender at its spot): the policy fights.
    obs[OBS_LAYOUT.attack + 2] = 2 / 60;
    expect(shouldPush(obs)).toBe(false);
  });

  it('only stops for someone in sight, or someone right on top of it', async () => {
    const { OBS_LAYOUT } = await import('../observe');
    const { shouldPush } = await import('../objective');
    const obs = new Float32Array(OBS_SIZE);
    const E = OBS_LAYOUT.enemies;
    obs[OBS_LAYOUT.attack + 1] = 1;
    obs[OBS_LAYOUT.attack + 2] = 40 / 60;
    obs[OBS_LAYOUT.attack + 3] = 1;
    // Heard or remembered 10 m off behind a wall: keep going (stopping for them, attackers never got there).
    obs[E] = 0;
    obs[E + 4] = 10 / 60;
    expect(shouldPush(obs)).toBe(true);
    // In sight at 10 m: fight.
    obs[E] = 1;
    expect(shouldPush(obs)).toBe(false);
    // Unseen but 4 m away: fight too.
    obs[E] = 0;
    obs[E + 4] = 4 / 60;
    expect(shouldPush(obs)).toBe(false);
  });
});

describe('the objective layer (S&D defenders)', () => {
  const sites = { a: { x: -30, y: 0, z: 30 }, b: { x: 30, y: 0, z: 30 } };
  const self = (id: string, x = 0, z = 10) => ({ id, team: 'red' as const, x, y: 0, z, carrying: false });
  const bot = (id: string, x = 0, z = 10, alive = true) => body(id, 'red', x, z, alive);
  const person = (id: string, x: number, z: number) => ({ ...body(id, 'red', x, z), human: true });

  it('splits two bots over both sites', () => {
    expect(defendedSite(self('b1'), [bot('b2')], sites)).not.toBe(defendedSite(self('b2'), [bot('b1')], sites));
  });

  it('covers both sites with three, and spreads back when a guard dies', () => {
    const team = ['b1', 'b2', 'b3'];
    const picks = team.map((id) => defendedSite(self(id), team.filter((m) => m !== id).map((m) => bot(m)), sites));
    expect(new Set(picks)).toEqual(new Set(['a', 'b']));
    // b1 (on A) is down: the other two take one site each.
    const left = ['b2', 'b3'].map((id) => defendedSite(self(id), [bot('b1', 0, 10, false), bot(id === 'b2' ? 'b3' : 'b2')], sites));
    expect(new Set(left)).toEqual(new Set(['a', 'b']));
  });

  it('takes the site a person is not holding', () => {
    expect(defendedSite(self('b1'), [person('p1', -28, 30)], sites)).toBe('b');
    // A second bot helps the person on A.
    expect(defendedSite(self('b2'), [person('p1', -28, 30), bot('b1')], sites)).toBe('a');
  });

  it('a lone bot holds the closer site', () => {
    expect(defendedSite(self('b1', 25, 20), [], sites)).toBe('b');
  });
});

describe('not spinning on the spot', () => {
  it('spreads bots sent to one point round it', async () => {
    const { ringSpot } = await import('../objective');
    const c = { x: 0, y: 0, z: 0 };
    const ids = ['b1', 'b2', 'b3'];
    const spots = ids.map((id) => ringSpot(c, id, ids, 4));
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.z - spots[j]!.z)).toBeGreaterThan(3);
    }
    // Alone: the point itself.
    expect(ringSpot(c, 'b1', [], 4)).toEqual(c);
  });

  it('keeps a nearest-bot job instead of swapping it every decision', () => {
    // Two red bots about as near their base: whichever defends keeps doing so as they shuffle about.
    const patrol = newPatrol();
    const home: CtfView = { ...bases, own: { at: 'base' }, enemy: { at: 'base' } };
    const defends = (selfZ: number, mateZ: number) => {
      const g = goalFor({
        self: { id: 'r1', team: 'red', x: 0, y: 0, z: selfZ, carrying: false },
        others: [body('r2', 'red', 1, mateZ), body('r3', 'red', 0, 0)], mode: 'ctf', ctf: home, patrolPoints: [], patrol, now: 0,
      });
      return g.z > 15;
    };
    expect(defends(24, 23)).toBe(true);
    // r2 now a metre nearer than r1: r1 keeps the job (it isn't clearly further).
    expect(defends(23, 24)).toBe(true);
    // r2 well nearer: handed over.
    expect(defends(10, 25)).toBe(false);
  });

  it('leaves a far, unseen enemy to the objective layer, and faces them while holding', async () => {
    const { OBS_LAYOUT } = await import('../observe');
    const { shouldTravel, travelAction } = await import('../objective');
    const obs = new Float32Array(OBS_SIZE);
    const E = OBS_LAYOUT.enemies;
    obs[E + 4] = 40 / 60; // heard 40 m off...
    obs[E + 5] = 0.5; // ...a quarter turn to the left
    expect(shouldTravel(obs)).toBe(true);
    // At the goal: turn toward them (left is positive), then stop once facing them.
    expect(travelAction(obs).aimYaw).toBeGreaterThan(0);
    obs[E + 5] = 0.05;
    expect(travelAction(obs).aimYaw).toBe(0);
    // Near, or in view, or shooting: a fight, the policy's.
    obs[E + 4] = 15 / 60;
    expect(shouldTravel(obs)).toBe(false);
  });
});

describe('getting teammates up (Horde)', () => {
  const at = (id: string, x: number, others: BodyView[], patrol = newPatrol()) => rescueFor({
    self: { id, team: 'blue', x, y: 0, z: 0, carrying: false }, others, mode: 'hrd', ctf: null, patrolPoints: [], patrol, now: 0,
  })?.id ?? null;
  const down = (id: string, x: number): BodyView => ({ ...body(id, 'blue', x, 0), down: true });

  it('sends the nearest one standing, and only them', () => {
    expect(at('b1', 0, [body('b2', 'blue', 20, 0), down('d', 5)])).toBe('d');
    expect(at('b2', 20, [body('b1', 'blue', 0, 0), down('d', 5)])).toBeNull();
  });

  it('sends them to different teammates', () => {
    const fallen = [down('left', -5), down('right', 25)];
    expect(at('b1', 0, [body('b2', 'blue', 20, 0), ...fallen])).toBe('left');
    expect(at('b2', 20, [body('b1', 'blue', 0, 0), ...fallen])).toBe('right');
  });

  it("doesn't count on the dead, or on others who are down", () => {
    expect(at('b1', 0, [body('dead', 'blue', 6, 0, false), down('d', 5), down('e', 40)])).toBe('d');
    expect(at('b1', 0, [body('z', 'red', 5, 0)])).toBeNull();
  });
});

describe('zones (Domination)', () => {
  const zones = (a: 'red' | 'blue' | null, b: 'red' | 'blue' | null, c: 'red' | 'blue' | null, by: Partial<Record<'a' | 'b' | 'c', 'red' | 'blue'>> = {}) => [
    { id: 'a', x: 0, y: 0, z: 30, owner: a, by: by.a ?? null }, { id: 'b', x: 0, y: 0, z: 0, owner: b, by: by.b ?? null }, { id: 'c', x: 0, y: 0, z: -30, owner: c, by: by.c ?? null },
  ];
  const go = (self: { id: string; z: number }, mates: BodyView[], dom: ReturnType<typeof zones>) => goalFor({
    self: { id: self.id, team: 'red', x: 0, y: 0, z: self.z, carrying: false }, others: mates, mode: 'dom', ctf: null, dom, patrolPoints: [], patrol: newPatrol(), now: 0,
  });
  const nearest = (p: { x: number; z: number }) => ['a', 'b', 'c'].find((_, i) => Math.hypot(p.x, p.z - [30, 0, -30][i]!) < 4);

  it('go to the nearest that is not theirs, two to each', () => {
    expect(nearest(go({ id: 'r1', z: 35 }, [], zones(null, null, null)))).toBe('a');
    const mates = [body('r2', 'red', 0, 31), body('r3', 'red', 0, 32)];
    expect(nearest(go({ id: 'r1', z: 35 }, mates, zones(null, null, null)))).toBe('b');
    expect(nearest(go({ id: 'r1', z: 31 }, [], zones('red', null, null)))).toBe('b');
  });

  it('go back to one being taken off them', () => {
    expect(nearest(go({ id: 'r1', z: 20 }, [], zones('red', 'blue', 'blue', { a: 'blue' })))).toBe('a');
  });

  it('leave one on guard when ahead, and spread out with all three', () => {
    const near = [body('r2', 'red', 0, 12)];
    expect(nearest(go({ id: 'r1', z: 28 }, near, zones('red', 'red', 'blue')))).toBe('a');
    expect(nearest(go({ id: 'r2', z: 12 }, [body('r1', 'red', 0, 28)], zones('red', 'red', 'blue')))).toBe('c');
    const all = zones('red', 'red', 'red');
    const three = ['r1', 'r2', 'r3'].map((id) => nearest(go({ id, z: 0 }, ['r1', 'r2', 'r3'].filter((o) => o !== id).map((o) => body(o, 'red', 0, 0)), all)));
    expect(new Set(three).size).toBe(3);
  });
});
