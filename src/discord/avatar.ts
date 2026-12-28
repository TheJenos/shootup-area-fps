/*
 * Discord pictures. A player's record in a room carries "their Discord id/picture id", which is all it
 * takes to show it from Discord's own image server (its Activity frame lets those through).
 */

const KEY = /^(\d{5,25})\/((?:a_)?[0-9a-f]{32})$/;

/** What goes in the player's record; nothing for accounts without a picture */
export function avatarKey(user: { id: string; avatar?: string | null }): string | undefined {
  const key = `${user.id}/${user.avatar ?? ''}`;
  return KEY.test(key) ? key : undefined;
}

/** The picture's address, or null for anything that isn't one of our keys (other players' records are their own to write). */
export function avatarUrl(key: unknown): string | null {
  const m = typeof key === 'string' ? KEY.exec(key) : null;
  return m ? `https://cdn.discordapp.com/avatars/${m[1]}/${m[2]}.webp?size=64` : null;
}
