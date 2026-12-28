import type { RoundEnd } from '../types';

/*
 * Picking the next map: while the results are up everyone in the room can vote for one of two new maps or
 * the one just played. The leader so far is always `nextSeed` on the round's record, so whoever starts the
 * next round simply uses that, and a round ended by an older client (no choices) works as it always did.
 */

/** The maps on offer after a round on `current`: two new ones, then the same again */
export function mapChoices(current: string, fresh: () => string): string[] {
  const out: string[] = [];
  while (out.length < 2) {
    const seed = fresh();
    if (seed !== current && !out.includes(seed)) out.push(seed);
  }
  return [...out, current];
}

/** Votes for each choice */
export function tally(end: Pick<RoundEnd, 'choices' | 'votes'>): number[] {
  const counts = (end.choices ?? []).map(() => 0);
  for (const i of Object.values(end.votes ?? {})) if (counts[i] !== undefined) counts[i]++;
  return counts;
}

/** The choice with the most votes; level (or with none at all), the first of them */
export function leading(end: Pick<RoundEnd, 'choices' | 'votes'>): string | undefined {
  const counts = tally(end);
  return end.choices?.[counts.indexOf(Math.max(...counts))];
}

/** Put `voter`'s vote on choice `i` (moving it if they had voted). False if that changes nothing. */
export function castVote(end: RoundEnd, voter: string, i: number): boolean {
  if (!end.choices?.[i] || end.votes?.[voter] === i) return false;
  end.votes = { ...end.votes, [voter]: i };
  end.nextSeed = leading(end)!;
  return true;
}
