import { shownColor } from '../game/palette';

// Colors come from other clients, so only allow plain hex values into styles.
// Team colours come out in the player's palette.
export const safeColor = (c: string | undefined): string => (c && /^#[0-9a-f]{6}$/i.test(c) ? shownColor(c) : '#888888');
