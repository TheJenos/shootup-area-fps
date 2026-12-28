import type { HordePhase } from './horde';
import type { GameMode, PlayerState } from '../types';

/*
 * Going down (Horde): at zero health mid-wave you fall instead of dying, as long as someone else is still
 * on their feet. You can crawl and look around, but not fight, and you bleed out unless a teammate holds
 * the interact key over you. Each client keeps its own player's state (the owner's, its bots'), and shares
 * it as `down` on the player's record: when they bleed out, server time.
 */

/** Seconds on the floor before you die */
export const BLEED_OUT = 25;
/** Seconds a teammate has to hold the key over you, from how close (m), and the share of full health it gives */
export const REVIVE_TIME = 3;
export const REVIVE_RANGE = 2.2;
export const REVIVE_HEALTH = 0.4;
/** Crawling, against walking crouched */
export const CRAWL_SPEED = 0.35;
/** Bots reach a little further: this close to where they're going, the policy has the feet and may not close the gap (m) */
export const BOT_REVIVE_RANGE = 3.2;
/** Bots don't kneel down with a zombie this close (m) */
export const REVIVE_CLEAR = 4;

type Body = Partial<Pick<PlayerState, 'alive' | 'down'>>;

/** On the floor, waiting for help (not dead) */
export const isDown = (p: Body): boolean => p.alive !== false && typeof p.down === 'number';

/** On their feet */
export const isUp = (p: Body): boolean => p.alive !== false && typeof p.down !== 'number';

/** Whether losing the last of their health puts someone down, rather than killing them. `othersUp`: teammates on their feet */
export const goesDown = (mode: GameMode, phase: HordePhase, othersUp: number): boolean =>
  mode === 'hrd' && phase === 'live' && othersUp > 0;

/** Out of time, unless someone is on it right now (they get to finish) */
export const bledOut = (until: number, now: number, helped: boolean): boolean => now >= until && !helped;

export const bleedLeft = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / 1000));

interface Spot {
  x: number;
  y: number;
  z: number;
}

/** The nearest of `down` close enough to `me` to help */
export function inReach<T extends Spot>(me: Spot, down: readonly T[], range = REVIVE_RANGE): T | null {
  let best: T | null = null;
  let bestD = range;
  for (const p of down) {
    const d = Math.hypot(p.x - me.x, p.z - me.z);
    if (d > bestD || Math.abs(p.y - me.y) > 1.8) continue;
    best = p;
    bestD = d;
  }
  return best;
}
