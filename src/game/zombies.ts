import type { ZombieKind } from '../types';

/*
 * Zombies: how they look, move and fight, whoever plays them. Infection turns players into them; a horde
 * mode would bring them on as bots. Kept apart from either mode, so both share the same zombie.
 *
 * A zombie has no guns, grenades or pickups: only its claws, a quick swipe at arm's length that takes a
 * fresh survivor down in one hit. It's tougher and faster than a survivor to make up for it.
 */

/** A zombie's colour: its skin and uniform take it, and others recognise a zombie by it (replays included) */
export const ZOMBIE_COLOR = '#7fd650';

/** The most health a player record may hold (database.rules.json): zombies stay within it */
export const MAX_RECORD_HP = 200;
/** A zombie's health, as a multiple of the mode's; the first zombies of a round get more */
const ZOMBIE_HEALTH = 1.5;
const ALPHA_HEALTH = 2;

/** Full health for a zombie in a mode where players have `health` (`alpha`: one of the round's first) */
export function zombieHealth(health: number, alpha: boolean): number {
  return Math.min(MAX_RECORD_HP, Math.round(health * (alpha ? ALPHA_HEALTH : ZOMBIE_HEALTH)));
}

/** Zombies run this much faster than survivors */
export const ZOMBIE_SPEED = 1.12;

/** A swipe of the claws: damage (head or body), reach from the eyes (m) and seconds from one to the next */
export const CLAW_DAMAGE = 100;
export const CLAW_RANGE = 2.3;
export const CLAW_COOLDOWN = 0.55;

/**
 * Horde's kinds. `size`: against a person (the model and its hitboxes; they still walk where a person fits).
 * `speed`: against the mode's walking speed. `claw`: against the wave's usual swipe. `growl`: its voice's
 * pitch. `tint`: what its skin and rags lean
 * toward (null: a zombie's usual green), so each is known at a glance.
 */
export const ZOMBIE_KINDS: Record<ZombieKind, { size: number; speed: number; claw: number; growl: number; tint: number | null }> = {
  walker: { size: 1, speed: 0.75, claw: 1, growl: 1, tint: null },
  runner: { size: 1, speed: 0.9, claw: 1, growl: 1.25, tint: 0xa8481c },
  brute: { size: 1.25, speed: 0.65, claw: 1.6, growl: 0.75, tint: 0x4d4170 },
  spitter: { size: 1, speed: 0.8, claw: 0.7, growl: 1.5, tint: 0xc4e01e },
  boss: { size: 1.5, speed: 0.8, claw: 2, growl: 0.55, tint: 0xff1a10 },
};

/** A spitter's acid: it leaves a pool this wide (m, radius) for this long (s), which burns whoever stands in it every so often */
export const ACID_RADIUS = 1.9;
export const ACID_DURATION = 4;
export const ACID_DAMAGE = 6;

/** Zombies groan now and then: every this many seconds, give or take half */
export const GROWL_INTERVAL = 6;
