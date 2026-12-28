import { describe, expect, it } from 'vitest';
import { CHALLENGE_POINTS, CHALLENGES_A_DAY, EMPTY_PROFILE, MAX_LEVEL, addRound, challengesFor, dayOf, levelCost, levelOf, onDay, untilTomorrow, type RoundFacts } from '../progress';

const facts = (over: Partial<RoundFacts> = {}): RoundFacts =>
  ({ kills: 0, headshots: 0, damage: 0, streak: 0, multikills: 0, won: false, captures: 0, bombs: 0, revives: 0, wave: 0, ...over });
const ALL = facts({ kills: 99, headshots: 99, damage: 9999, streak: 99, multikills: 99, won: true, captures: 9, bombs: 9, revives: 9, wave: 20 });

describe('levels', () => {
  it('start at 1 and only go up, each taking more than the last', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: levelCost(1) });
    expect(levelOf(levelCost(1) - 1).level).toBe(1);
    expect(levelOf(levelCost(1))).toEqual({ level: 2, into: 0, need: levelCost(2) });
    let last = 1;
    for (let p = 0; p < 80_000; p += 97) {
      const { level } = levelOf(p);
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
  });
  it('stop at the top, and shrug off nonsense', () => {
    expect(levelOf(1e9)).toEqual({ level: MAX_LEVEL, into: 0, need: 0 });
    expect(levelOf(-5).level).toBe(1);
    expect(levelOf(NaN).level).toBe(1);
  });
});

describe('the day’s challenges', () => {
  it('are three different ones, the same whoever asks, and change by the day', () => {
    const seen = new Set<string>();
    for (let d = 0; d < 60; d++) {
      const day = dayOf(Date.UTC(2026, 11, 1 + d));
      const ids = challengesFor(day).map((c) => c.id);
      expect(new Set(ids).size).toBe(CHALLENGES_A_DAY);
      expect(challengesFor(day).map((c) => c.id)).toEqual(ids);
      expect(challengesFor(dayOf(Date.UTC(2026, 11, 2 + d))).map((c) => c.id)).not.toEqual(ids);
      ids.forEach((id) => seen.add(id));
    }
    // Every one comes up sooner or later.
    expect(seen.size).toBe(11);
  });
  it('turn over at midnight UTC', () => {
    const late = Date.UTC(2026, 11, 28, 23, 59, 59);
    expect(dayOf(late)).toBe('2026-12-28');
    expect(dayOf(late + 1000)).toBe('2026-12-29');
    expect(untilTomorrow(late)).toBe(1000);
  });
});

describe('counting a round', () => {
  // A day with "Get 20 kills" on it.
  const day = Array.from({ length: 12 }, (_, i) => dayOf(Date.UTC(2026, 0, 1 + i))).find((d) => challengesFor(d).some((c) => c.id === 'kills'))!;
  it('adds up over rounds, finishes once, and pays once', () => {
    let { profile, finished } = addRound(EMPTY_PROFILE, day, facts({ kills: 12 }));
    expect(finished).toEqual([]);
    expect(profile.got.kills).toBe(12);
    ({ profile, finished } = addRound(profile, day, facts({ kills: 12 })));
    expect(finished.map((c) => c.id)).toContain('kills');
    const paid = profile.bonus;
    expect(paid).toBe(finished.length * CHALLENGE_POINTS);
    ({ profile, finished } = addRound(profile, day, facts({ kills: 50 })));
    expect(finished.map((c) => c.id)).not.toContain('kills');
  });
  it('never pays more than the database rules let one write add', () => {
    for (let d = 0; d < 12; d++) {
      const { profile, finished } = addRound(EMPTY_PROFILE, dayOf(Date.UTC(2026, 0, 1 + d)), ALL);
      expect(finished.length).toBeGreaterThanOrEqual(2);
      expect(profile.bonus).toBeLessThanOrEqual(300);
    }
  });
  it('a new day starts the counts over and keeps the points and the look', () => {
    const { profile } = addRound({ ...EMPTY_PROFILE, look: 'camo.gold.sand' }, day, ALL);
    const next = onDay(profile, '2030-01-01');
    expect(next).toEqual({ bonus: profile.bonus, look: 'camo.gold.sand', day: '2030-01-01', got: {}, done: {} });
    expect(onDay(profile, day)).toBe(profile);
  });
  it('some only count the best round', () => {
    const waves = Array.from({ length: 12 }, (_, i) => dayOf(Date.UTC(2026, 0, 1 + i))).find((d) => challengesFor(d).some((c) => c.id === 'waves'))!;
    let { profile } = addRound(EMPTY_PROFILE, waves, facts({ wave: 3 }));
    ({ profile } = addRound(profile, waves, facts({ wave: 3 })));
    expect(profile.got.waves).toBe(3);
    expect(profile.done.waves).toBeUndefined();
  });
});
