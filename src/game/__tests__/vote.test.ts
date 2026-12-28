import { describe, expect, it } from 'vitest';
import { castVote, leading, mapChoices, tally } from '../vote';
import type { RoundEnd } from '../../types';

const end = (): RoundEnd => ({ winner: 'draw', name: '', nextSeed: 'NEW1', choices: ['NEW1', 'NEW2', 'NOW'] });

describe('map vote', () => {
  it('offers two different new maps, then the same again', () => {
    const seeds = ['NOW', 'A', 'A', 'NOW', 'B', 'C'];
    expect(mapChoices('NOW', () => seeds.shift()!)).toEqual(['A', 'B', 'NOW']);
  });

  it('goes to the first new map if nobody votes', () => {
    expect(leading(end())).toBe('NEW1');
    expect(tally(end())).toEqual([0, 0, 0]);
  });

  it('keeps nextSeed on the leader as votes come in', () => {
    const e = end();
    expect(castVote(e, 'a', 2)).toBe(true);
    expect(e.nextSeed).toBe('NOW');
    castVote(e, 'b', 1);
    // Level: the earlier choice.
    expect(e.nextSeed).toBe('NEW2');
    castVote(e, 'c', 2);
    expect(e.nextSeed).toBe('NOW');
    expect(tally(e)).toEqual([0, 1, 2]);
  });

  it('moves a vote instead of adding another', () => {
    const e = end();
    castVote(e, 'a', 2);
    castVote(e, 'a', 1);
    expect(tally(e)).toEqual([0, 1, 0]);
    expect(castVote(e, 'a', 1)).toBe(false);
  });

  it('ignores a choice that is not there, and rounds without a vote', () => {
    expect(castVote(end(), 'a', 3)).toBe(false);
    expect(castVote({ winner: 'draw', name: '' }, 'a', 0)).toBe(false);
    expect(leading({})).toBeUndefined();
    expect(tally({ ...end(), votes: { a: 9 } })).toEqual([0, 0, 0]);
  });
});
