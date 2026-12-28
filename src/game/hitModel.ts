import type { Stance } from '../types';

/*
 * What a bullet does depending on where it lands: a hit below the hips hurts less. It goes by how high up
 * the body the hit is, so it needs no hitbox of its own, and the players' shots (game.ts) and the bots'
 * (hitscan.ts) agree on it.
 */

/** Share of a body shot's damage a leg shot does */
export const LEG_DAMAGE = 0.75;
/** How high the hips are above the feet (m). Sliding, the legs are out in front, about as low as anything gets. */
export const HIP_Y: Record<Stance, number> = { stand: 0.85, crouch: 0.45, slide: 0.2 };

/** Whether a hit at height `y` on someone standing at `feet` is on their legs. `size`: against a person's */
export const onLegs = (y: number, feet: number, stance: Stance, size = 1): boolean => y - feet < HIP_Y[stance] * size;
