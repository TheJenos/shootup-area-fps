import { MAX_RECORD_HP, ZOMBIE_KINDS } from './zombies';
import type { HordeRecord, ZombieKind } from '../types';

/*
 * Horde: everyone together (the survivors) against waves of zombie bots, each wave bigger and tougher
 * than the last. A short break comes before each wave. Whoever dies sits out the rest of the wave and is
 * back for the break after it, healed and restocked like everyone else; if everyone is down at once,
 * the horde wins. Clearing the mode's last wave wins it for the survivors.
 *
 * The round's record (game/horde) holds the wave, when it starts and how many of its zombies are left
 * to kill. The room's owner runs it: its client plays the zombies (BotHost brings them on a few at a
 * time and counts each kill off), and it starts each wave once the last is cleared, or calls the round.
 */

/** Seconds before the first wave, and between waves (time for the shop: see shop.ts) */
export const FIRST_BREAK = 10;
export const BREAK = 20;
/** Everyone ready: the wave starts in this many seconds instead */
export const READY_IN = 3;
/** The most zombies on the map at once, whatever the wave: each is a body every client draws and animates */
export const MAX_ALIVE = 14;
/** The most zombies one wave can have */
const MAX_WAVE = 150;
/** Zombies come on this far (m) from every survivor, at least, and preferably no further than the second */
export const SPAWN_MIN = 20;
const SPAWN_NEAR = 45;

/** break: the pause before a wave; live: it's on; cleared: its last zombie is down (the next is a moment away) */
export type HordePhase = 'break' | 'live' | 'cleared';

export function phaseOf(rec: HordeRecord | undefined, now: number): HordePhase {
  if (!rec || now < rec.at) return 'break';
  return rec.left > 0 ? 'live' : 'cleared';
}

/** Zombies in wave `wave` (from 1) against `players` survivors: more each wave, and more for more players */
export function waveSize(wave: number, players: number): number {
  const base = 6 + 3 * (Math.max(1, wave) - 1);
  return Math.min(MAX_WAVE, Math.round(base * (1 + 0.4 * (Math.max(1, players) - 1))));
}

/** How many of a wave's zombies may be on the map at once */
export const maxAlive = (players: number): number => Math.min(MAX_ALIVE, 4 + 2 * Math.max(1, players));

/** Seconds between zombies coming on in wave `wave` (they come faster later) */
export const spawnInterval = (wave: number): number => Math.max(0.6, 2.4 - 0.15 * (Math.max(1, wave) - 1));

/** A zombie's full health in wave `wave`: tougher each wave, within what a player record may hold */
export const zombieHp = (wave: number): number => Math.min(MAX_RECORD_HP, 50 + 10 * (Math.max(1, wave) - 1));

/** Seconds between a Horde zombie's swipes (at normal bot skill: see CLAW_PACE): slower than Infection's */
export const CLAW_COOLDOWN = 0.9;

/** When each special kind starts turning up, and how often from then on */
const BRUTES_FROM = 4;
const SPITTERS_FROM = 6;
/** The most spitters on the map at once: their acid closes ground off */
export const MAX_SPITTERS = 3;
/** Every this many waves ends with a boss in it */
export const BOSS_EVERY = 5;
/** It takes this many times over its health to kill a brute (its record can't hold more health than anyone's) */
const BRUTE_TOUGHNESS = 3.5;
/** Hardest any zombie's claws hit */
export const MAX_CLAW = 60;

export const isBossWave = (wave: number): boolean => wave > 0 && wave % BOSS_EVERY === 0;

/** How many times over its health it takes to kill wave `wave`'s boss: more for later ones, and for more players */
export const bossToughness = (wave: number, players: number): number =>
  Math.round((8 + Math.max(1, wave)) * (1 + 0.6 * (Math.max(1, players) - 1)));

/** One zombie of wave `wave`: its health, how many times over it takes to kill, how hard its claws hit, and whether it runs (the rest shamble) */
export interface HordeZombie {
  kind: ZombieKind;
  hp: number;
  toughness: number;
  claw: number;
  runner: boolean;
}

/** What's on the map as the next one is picked */
export interface Pack {
  /** Survivors playing */
  players: number;
  /** Spitters on their feet */
  spitters: number;
  /** The wave's boss still has to come */
  boss: boolean;
}

function pickKind(w: number, pack: Pack, rand: () => number): ZombieKind {
  if (pack.boss) return 'boss';
  const roll = rand();
  const brutes = w >= BRUTES_FROM ? Math.min(0.15, 0.05 + (w - BRUTES_FROM) * 0.015) : 0;
  const spitters = w >= SPITTERS_FROM && pack.spitters < MAX_SPITTERS ? 0.12 : 0;
  // No runners in the first two waves; more each wave after, up to half.
  const runners = Math.max(0, Math.min(0.5, (w - 2) * 0.08));
  if (roll < brutes) return 'brute';
  if (roll < brutes + spitters) return 'spitter';
  return roll < brutes + spitters + runners ? 'runner' : 'walker';
}

export function zombieFor(wave: number, rand: () => number = Math.random, pack: Pack = { players: 1, spitters: 0, boss: false }): HordeZombie {
  const w = Math.max(1, wave);
  const kind = pickKind(w, pack, rand);
  return {
    kind,
    hp: zombieHp(w),
    toughness: kind === 'boss' ? bossToughness(w, pack.players) : kind === 'brute' ? BRUTE_TOUGHNESS : 1,
    claw: Math.min(MAX_CLAW, Math.round(Math.min(45, 18 + 3 * (w - 1)) * ZOMBIE_KINDS[kind].claw)),
    runner: kind === 'runner',
  };
}

/** Wave `wave`, ready to be written: it starts after a break from `now` (server ms) */
export function newWave(wave: number, players: number, now: number): HordeRecord {
  return { wave, at: now + (wave <= 1 ? FIRST_BREAK : BREAK) * 1000, left: waveSize(wave, players) };
}

/** Whether every one of `people` (the players, not bots) is ready for the wave, with enough of the break left to be worth cutting */
export function breakCut(rec: HordeRecord | undefined, now: number, people: readonly string[]): boolean {
  return !!rec && people.length > 0 && rec.at - now > (READY_IN + 0.5) * 1000 && people.every((id) => rec.ready?.[id]);
}

/** Who's on the survivors' side: how many are playing, and how many of them are standing */
export interface Survivors {
  size: number;
  alive: number;
}

/**
 * What the referee should do now: set up the first wave, start the next one (the last is cleared), call
 * the round won (that was the mode's last wave) or lost (everyone is down mid-wave), or nothing.
 */
export function refereeCall(rec: HordeRecord | undefined, now: number, survivors: Survivors, waves: number):
  'first' | 'next' | 'won' | 'overrun' | null {
  if (!rec) return survivors.size > 0 ? 'first' : null;
  const phase = phaseOf(rec, now);
  if (phase === 'cleared') return rec.wave >= waves ? 'won' : 'next';
  if (phase === 'live' && survivors.size > 0 && survivors.alive === 0) return 'overrun';
  return null;
}

export interface Spot {
  x: number;
  z: number;
}

/**
 * Where the next zombie comes on (an index into `spots`): at least SPAWN_MIN from every survivor, and
 * among those preferably the nearer ones (it should arrive soon), at random. With nowhere that far, the
 * spot furthest from them. -1 with no spots at all.
 */
export function pickSpawn(spots: readonly Spot[], survivors: readonly Spot[], rand: () => number = Math.random): number {
  if (!spots.length) return -1;
  const away = spots.map((s, i) => ({
    i, d: survivors.length ? Math.min(...survivors.map((p) => Math.hypot(p.x - s.x, p.z - s.z))) : Infinity,
  }));
  const clear = away.filter((a) => a.d >= SPAWN_MIN);
  if (!clear.length) return away.reduce((best, a) => (a.d > best.d ? a : best)).i;
  const near = clear.filter((a) => a.d <= SPAWN_NEAR);
  const pool = near.length ? near : clear;
  return pool[Math.floor(rand() * pool.length)]!.i;
}

/** Zombies' names in the kill feed: walkers one of these, the rest by their kind */
const WALKERS = ['Walker', 'Shambler', 'Rotter', 'Biter', 'Groaner', 'Lurker', 'Crawler', 'Stumbler'];
const NAMES: Record<Exclude<ZombieKind, 'walker'>, string> = { runner: 'Runner', brute: 'Brute', spitter: 'Spitter', boss: 'Behemoth' };
export const zombieName = (kind: ZombieKind, rand: () => number = Math.random): string =>
  (kind === 'walker' ? WALKERS[Math.floor(rand() * WALKERS.length)]! : NAMES[kind]);
