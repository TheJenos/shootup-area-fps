import { useEffect, useState } from 'react';
import { isConfigured } from '../net/firebase';
import { GLOBAL_BOARD, watchEntry } from '../net/leaderboard';
import { watchProfile } from '../net/profile';
import { levelOf, type Level, type Profile } from '../game/progress';

export interface CareerView {
  level: Level;
  profile: Profile;
}

/** A player's level, challenges and look, live; null until they're known */
export function useCareer(profileId: string | null): CareerView | null {
  const [score, setScore] = useState<number | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    if (!isConfigured || !profileId) return;
    const stops = [watchEntry(GLOBAL_BOARD, profileId, (e) => setScore(e?.score ?? 0)), watchProfile(profileId, setProfile)];
    return () => stops.forEach((stop) => stop());
  }, [profileId]);
  return score !== null && profile ? { level: levelOf(score + profile.bonus), profile } : null;
}
