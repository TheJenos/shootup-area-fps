import { useEffect, useState } from 'react';
import { CHALLENGE_POINTS, challengesFor, dayOf, onDay, untilTomorrow } from '../game/progress';
import { BODIES, FINISHES, HELMETS, PATTERNS, lookKey, parseLook, type Look, type Unlock } from '../game/looks';
import { isConfigured } from '../net/firebase';
import { saveLook } from '../net/profile';
import { LookPreview } from './LookPreview';
import { friendlyError } from './errors';
import type { CareerView } from './useCareer';

const hoursLeft = (now: number) => {
  const min = Math.ceil(untilTomorrow(now) / 60_000);
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};

/** Level, today's challenges, and what you wear. `career`: null while loading. */
export function ProfilePanel({ profileId, name, career }: { profileId: string; name: string; career: CareerView | null }) {
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState('');
  /** The look just picked, until the database has it */
  const [picked, setPicked] = useState<Look | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!isConfigured) return <p className="empty">Not connected to Firebase</p>;
  if (!career) return <p className="empty"><span className="spinner" aria-hidden="true" />Loading…</p>;

  const { level } = career;
  const day = dayOf(now);
  const { got, done } = onDay(career.profile, day);
  const look = picked ?? parseLook(career.profile.look, level.level);

  const wear = (part: Partial<Look>) => {
    const next = { ...look, ...part };
    setPicked(next);
    setError('');
    saveLook(profileId, lookKey(next)).catch((err: unknown) => {
      console.error(err);
      setPicked(null);
      setError(friendlyError(err));
    });
  };

  const choices = <Id extends string>(label: string, list: (Unlock<Id> & { color?: number | null })[], key: keyof Look) => (
    <fieldset className="look-part">
      <legend>{label}</legend>
      <div className="look-choices">
        {list.map((u) => {
          const locked = u.level > level.level;
          const on = look[key] === u.id;
          return (
            <button key={u.id} type="button" className={on ? 'on' : undefined} aria-pressed={on} disabled={locked} onClick={() => wear({ [key]: u.id })}>
              {u.color !== undefined && <span className="swatch" aria-hidden="true" style={{ background: u.color === null ? '#26282b' : `#${u.color.toString(16).padStart(6, '0')}` }} />}
              <span>{u.name}</span>
              {locked && <small>Level {u.level}</small>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );

  return (
    <div className="profile-panel">
      <section className="profile-level">
        <strong>Level {level.level}</strong>
        <div className="level-bar" role="meter" aria-label="Progress to the next level" aria-valuemin={0} aria-valuemax={level.need || 1} aria-valuenow={level.need ? level.into : 1}>
          <i style={{ width: `${level.need ? (level.into / level.need) * 100 : 100}%` }} />
        </div>
        <span className="muted">{level.need ? `${(level.need - level.into).toLocaleString()} points to level ${level.level + 1}` : 'As high as it goes'}</span>
      </section>

      <section>
        <h3>Today's challenges <small className="muted">new ones in {hoursLeft(now)}</small></h3>
        <ul className="challenges">
          {challengesFor(day).map((c) => (
            <li key={c.id} className={done[c.id] ? 'done' : undefined}>
              <span className="text">{done[c.id] ? '✓ ' : ''}{c.text}</span>
              <span className="count">{(done[c.id] ? c.goal : got[c.id] ?? 0).toLocaleString()} / {c.goal.toLocaleString()}</span>
              <span className="worth">+{CHALLENGE_POINTS}</span>
            </li>
          ))}
        </ul>
        <p className="muted hint">Counted when a round finishes. Points: kills × 10, captures × 30, wins × 50, and each challenge.</p>
      </section>

      <section className="profile-look">
        <LookPreview look={lookKey(look)} name={name} />
        <div className="look-parts">
          <h3>Your look</h3>
          {BODIES.length > 1 && choices('Body', BODIES, 'body')}
          {choices('Uniform', PATTERNS, 'pattern')}
          {choices('Guns', FINISHES, 'finish')}
          {choices('Helmet', HELMETS, 'helmet')}
          <p className="muted hint">Your uniform keeps your team's colour. Looks change nothing but looks.</p>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </section>
    </div>
  );
}
