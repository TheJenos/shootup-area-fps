import { onValue, ref, runTransaction, set, type Unsubscribe } from 'firebase/database';
import { db } from './firebase';
import { EMPTY_PROFILE, addRound, type Challenge, type Profile, type RoundFacts } from '../game/progress';

/*
 * A player's levels-and-looks record, at profiles/{profileId}: bonus points from challenges, how far
 * today's have got, and the look they wear. Kept apart from the leaderboard, whose entries take no other
 * fields. The same ids as there; the database rules cap how much one write can add.
 */

const path = (profileId: string) => `profiles/${profileId}`;

function parse(value: unknown): Profile {
  const v = (value ?? {}) as Partial<Profile>;
  return {
    bonus: typeof v.bonus === 'number' && v.bonus > 0 ? Math.floor(v.bonus) : 0,
    day: typeof v.day === 'string' ? v.day : '',
    got: v.got ?? {},
    done: v.done ?? {},
    look: typeof v.look === 'string' ? v.look : '',
  };
}

/** A player's profile, live (an empty one until they have one, or when it can't be read) */
export function watchProfile(profileId: string, callback: (profile: Profile) => void): Unsubscribe {
  return onValue(ref(db(), path(profileId)), (snap) => callback(parse(snap.val())), () => callback(EMPTY_PROFILE));
}

export const saveLook = (profileId: string, look: string): Promise<void> => set(ref(db(), `${path(profileId)}/look`), look);

/** Count a finished round towards `day`'s challenges. Returns those it finished. */
export async function recordProgress(profileId: string, day: string, facts: RoundFacts): Promise<Challenge[]> {
  let finished: Challenge[] = [];
  const { committed } = await runTransaction(ref(db(), path(profileId)), (current: unknown) => {
    const next = addRound(parse(current), day, facts);
    finished = next.finished;
    const { bonus, got, done, look } = next.profile;
    return { bonus, day, got, done, ...(look ? { look } : {}) };
  });
  return committed ? finished : [];
}
