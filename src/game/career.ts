import type { Unsubscribe } from 'firebase/database';
import { GLOBAL_BOARD, watchEntry } from '../net/leaderboard';
import { recordProgress, watchProfile } from '../net/profile';
import { CHALLENGE_POINTS, EMPTY_PROFILE, dayOf, levelOf, type Level, type Profile, type RoundFacts } from './progress';
import { lookKey, parseLook, unlockedBetween, type Look } from './looks';

/** What a finished round did for our level, for the results screen */
export interface Gains {
  /** Points earned, challenges included */
  points: number;
  /** The level before, and where we are now */
  from: number;
  to: Level;
  /** Challenges it finished, and looks it unlocked */
  finished: string[];
  unlocked: string[];
}

export interface CareerApi {
  /** Server time, ms */
  now(): number;
  /** Our level or look is known, or changed: tell the others */
  changed(level: number, look: Look): void;
}

/** What only the round itself knows, counted here as it happens */
type Counted = Pick<RoundFacts, 'multikills' | 'revives' | 'wave'>;
const NOTHING: Counted = { multikills: 0, revives: 0, wave: 0 };

/** Our level, challenges and look during a match: read from the database, and added to at the end of each round. */
export class Career {
  private score = 0;
  private profile: Profile = EMPTY_PROFILE;
  private readonly loaded = { score: false, profile: false };
  private counted: Counted = { ...NOTHING };
  private told = '';
  private readonly unsubs: Unsubscribe[] = [];

  constructor(private readonly profileId: string, private readonly api: CareerApi) {}

  start(): void {
    this.unsubs.push(
      watchEntry(GLOBAL_BOARD, this.profileId, (entry) => {
        this.score = entry?.score ?? 0;
        this.loaded.score = true;
        this.tell();
      }),
      watchProfile(this.profileId, (profile) => {
        this.profile = profile;
        this.loaded.profile = true;
        this.tell();
      }),
    );
  }

  dispose(): void {
    this.unsubs.splice(0).forEach((stop) => stop());
  }

  private get points(): number {
    return this.score + this.profile.bonus;
  }

  /** Our level; null until it's known */
  get level(): number | null {
    return this.loaded.score && this.loaded.profile ? levelOf(this.points).level : null;
  }

  /** What we wear, of what we've unlocked */
  get look(): Look {
    return parseLook(this.profile.look, this.level ?? 1);
  }

  private tell(): void {
    const { level, look } = this;
    const key = `${level}:${lookKey(look)}`;
    if (level === null || key === this.told) return;
    this.told = key;
    this.api.changed(level, look);
  }

  resetRound(): void {
    this.counted = { ...NOTHING };
  }

  noteMultikill(): void {
    this.counted.multikills++;
  }

  noteRevive(): void {
    this.counted.revives++;
  }

  noteWave(wave: number): void {
    this.counted.wave = Math.max(this.counted.wave, wave);
  }

  /** The round is over. `score`: what it adds on the leaderboard (recorded separately). */
  async finishRound(facts: Omit<RoundFacts, keyof Counted>, score: number): Promise<Gains> {
    const before = this.points;
    const done = await recordProgress(this.profileId, dayOf(this.api.now()), { ...facts, ...this.counted }).catch((err: unknown) => {
      // (Say, a database whose rules don't know profiles yet: the level still follows the leaderboard.)
      console.warn('Could not update the challenges', err);
      return [];
    });
    const points = score + done.length * CHALLENGE_POINTS;
    const from = levelOf(before).level;
    const to = levelOf(before + points);
    return { points, from, to, finished: done.map((c) => c.text), unlocked: unlockedBetween(from, to.level) };
  }
}
