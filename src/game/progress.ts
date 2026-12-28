/*
 * Levels and daily challenges. A level comes from the leaderboard's score (so everyone starts where their
 * past rounds put them) plus bonus points from challenges. Three challenges a day, the same for everyone,
 * picked by the UTC date and counted from finished rounds. All client-reported, like the leaderboard: fine
 * among friends, not cheat-proof. What's here is only the rules; net/profile.ts stores it.
 */

export const MAX_LEVEL = 50;
/** Points a finished challenge is worth, on top of what the round earned */
export const CHALLENGE_POINTS = 100;
export const CHALLENGES_A_DAY = 3;

/** Points to get from level `level` to the next */
export const levelCost = (level: number): number => 100 + 50 * (level - 1);

export interface Level {
  level: number;
  /** Points into this level, and how many it takes (0 at the top level) */
  into: number;
  need: number;
}

export function levelOf(points: number): Level {
  let left = Math.max(0, Math.floor(points) || 0);
  let level = 1;
  while (level < MAX_LEVEL && left >= levelCost(level)) left -= levelCost(level++);
  return level < MAX_LEVEL ? { level, into: left, need: levelCost(level) } : { level, into: 0, need: 0 };
}

/** What a finished round adds up to, as challenges count it */
export interface RoundFacts {
  kills: number;
  headshots: number;
  damage: number;
  /** Longest streak without dying */
  streak: number;
  /** Two or more kills within moments of each other */
  multikills: number;
  won: boolean;
  /** Flags captured; bombs planted and defused */
  captures: number;
  bombs: number;
  revives: number;
  /** Furthest Horde wave cleared */
  wave: number;
}

export interface Challenge {
  id: string;
  text: string;
  goal: number;
  /** How far one round gets it. `best`: the best single round counts, rather than all of them together */
  count(f: RoundFacts): number;
  best?: boolean;
}

/** One from each group a day: something for a gunfight, something to play for, something a mode is about */
const POOL: Challenge[][] = [
  [
    { id: 'heads', text: 'Land 5 headshots', goal: 5, count: (f) => f.headshots },
    { id: 'kills', text: 'Get 20 kills', goal: 20, count: (f) => f.kills },
    { id: 'damage', text: 'Deal 2,000 damage', goal: 2000, count: (f) => f.damage },
    { id: 'multi', text: 'Get 3 double kills or better', goal: 3, count: (f) => f.multikills },
  ],
  [
    { id: 'rounds', text: 'Finish 3 rounds', goal: 3, count: () => 1 },
    { id: 'wins', text: 'Win a round', goal: 1, count: (f) => (f.won ? 1 : 0) },
    { id: 'streak', text: 'Get 5 kills without dying', goal: 5, count: (f) => f.streak, best: true },
  ],
  [
    { id: 'flags', text: 'Capture 2 flags (Capture the Flag)', goal: 2, count: (f) => f.captures },
    { id: 'bombs', text: 'Plant or defuse 2 bombs (Search & Destroy)', goal: 2, count: (f) => f.bombs },
    { id: 'revives', text: 'Get 2 teammates back up (Horde)', goal: 2, count: (f) => f.revives },
    { id: 'waves', text: 'Clear wave 5 (Horde)', goal: 5, count: (f) => f.wave, best: true },
  ],
];

/** The day `ms` (server time) falls on, UTC: "2026-12-28" */
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
/** Milliseconds until the next day's challenges */
export const untilTomorrow = (ms: number): number => 86_400_000 - (ms % 86_400_000);

export function challengesFor(day: string): Challenge[] {
  // Days in order step through each group; the groups' lengths differ, so the threes keep changing.
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) || 0;
  return POOL.map((group, i) => group[(n * (i === 2 ? 3 : 1) + i) % group.length]!);
}

/** A player's stored progress (profiles/{profileId}) */
export interface Profile {
  /** Points from challenges, ever */
  bonus: number;
  /** The day `got` and `done` are about */
  day: string;
  got: Record<string, number>;
  done: Record<string, true>;
  look: string;
}

export const EMPTY_PROFILE: Profile = { bonus: 0, day: '', got: {}, done: {}, look: '' };

/** `p` as it stands on `day`: yesterday's counts are gone, the points and the look stay */
export const onDay = (p: Profile, day: string): Profile => (p.day === day ? p : { ...p, day, got: {}, done: {} });

/** Add a finished round. Returns the new profile and the challenges it finished. */
export function addRound(profile: Profile, day: string, facts: RoundFacts): { profile: Profile; finished: Challenge[] } {
  const p = onDay(profile, day);
  const got = { ...p.got };
  const done = { ...p.done };
  const finished: Challenge[] = [];
  for (const c of challengesFor(day)) {
    if (done[c.id]) continue;
    const now = Math.max(0, Math.floor(c.count(facts)) || 0);
    const total = Math.min(c.goal, c.best ? Math.max(got[c.id] ?? 0, now) : (got[c.id] ?? 0) + now);
    if (total > 0) got[c.id] = total;
    if (total < c.goal) continue;
    done[c.id] = true;
    finished.push(c);
  }
  return { profile: { ...p, got, done, bonus: p.bonus + finished.length * CHALLENGE_POINTS }, finished };
}
