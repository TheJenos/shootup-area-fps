import type { GameMode } from '../types';

/*
 * Warm-up: alone in a room (no bots either) the round doesn't count. The clock stands still and nothing
 * ends it, so there's a match left to play when a friend turns up: a few seconds after they do, it starts
 * over from zero on the same map. A round where someone has already scored is left alone, so a friend
 * dropping out for a moment, or refreshing, never wipes the score.
 */

/** Alone for this long before it's a warm-up (s): a room's bots, or a refreshed tab, take a moment to join */
export const WARM_AFTER = 6;
/** Seconds between the second player joining and the match starting */
export const WARM_START = 3;

/** Horde is played alone as happily as together */
export const canWarmUp = (mode: GameMode): boolean => mode !== 'hrd';

export class WarmUp {
  private aloneSince: number | null = null;
  private togetherSince: number | null = null;

  /**
   * Call every so often with who's playing (people and bots) at `now` (s). What the referee should do:
   * make this round a warm-up, start the match, or nothing.
   */
  decide(s: { warm: boolean; mode: GameMode; players: number; scored: boolean; now: number }): 'warm' | 'start' | null {
    this.aloneSince = s.players === 1 ? this.aloneSince ?? s.now : null;
    this.togetherSince = s.players > 1 ? this.togetherSince ?? s.now : null;
    if (s.warm) {
      if (!canWarmUp(s.mode)) return 'start';
      return this.togetherSince !== null && s.now - this.togetherSince >= WARM_START ? 'start' : null;
    }
    if (!canWarmUp(s.mode) || s.scored) return null;
    return this.aloneSince !== null && s.now - this.aloneSince >= WARM_AFTER ? 'warm' : null;
  }
}
