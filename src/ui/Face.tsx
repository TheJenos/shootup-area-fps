import { useState } from 'react';
import { avatarUrl } from '../discord/avatar';
import { safeColor } from './colors';

/** Pictures that wouldn't load, so they aren't asked for again */
const missing = new Set<string>();

/** A player's Discord picture, ringed in their colour; without one, `bare` gives nothing and otherwise their colour's dot. */
export function Face({ avatar, color, bare = false }: { avatar?: string | null; color: string; bare?: boolean }) {
  const url = avatarUrl(avatar);
  const [failed, setFailed] = useState(false);
  if (url && !failed && !missing.has(url)) {
    return (
      <img
        className="face"
        src={url}
        alt=""
        width={22}
        height={22}
        referrerPolicy="no-referrer"
        style={{ borderColor: safeColor(color) }}
        onError={() => { missing.add(url); setFailed(true); }}
      />
    );
  }
  return bare ? null : <span className="dot" style={{ background: safeColor(color) }} />;
}
