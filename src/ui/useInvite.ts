import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/game';
import { canInvite, openInvite } from '../discord/discord';

/** Bring friends in: Discord's invite window inside Discord, the phone's share sheet, or a copied link. */
export function useInvite(game: Game, roomCode: string): { invite(): void; label: string; short: string } {
  const [copied, setCopied] = useState(false);
  const [discord, setDiscord] = useState(canInvite);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const share = game.touch && typeof navigator.share === 'function';
  const invite = () => {
    if (discord) {
      void openInvite().then((opened) => {
        if (opened) return;
        setDiscord(false);
        game.hud.toast(`Discord didn't open its invite window. The room code is ${roomCode}`);
      });
      return;
    }
    const url = `${location.origin}${location.pathname}?room=${roomCode}`;
    if (share) {
      navigator.share({ title: 'Arena FPS', text: `Join my match, room ${roomCode}`, url }).catch(() => {});
      return;
    }
    // No clipboard (not a secure context, or inside Discord): the code is on screen next to the button.
    if (!navigator.clipboard) {
      game.hud.toast(`Copy the room code: ${roomCode}`);
      return;
    }
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    }).catch(() => game.hud.toast(`Couldn't copy — the room code is ${roomCode}`));
  };
  if (discord) return { invite, label: 'Invite friends', short: 'Invite' };
  if (copied) return { invite, label: 'Copied!', short: 'Copied!' };
  return game.touch ? { invite, label: 'Share invite', short: 'Share' } : { invite, label: 'Copy invite link', short: 'Copy invite' };
}
