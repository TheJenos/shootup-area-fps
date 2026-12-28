import { TEAM_INFO } from './modes';
import { settings, type Settings } from './settings';
import type { Team } from '../types';

/*
 * The team colours as this player sees them. Player records always carry the standard red and blue (the
 * other clients tell teams, and zombies, by them), so the colour-blind friendly pair is only swapped in
 * where something is drawn. The teams keep their names: friends playing with either setting still mean
 * the same side by "red".
 */

/** Orange and sky blue: far apart in hue and brightness for every common kind of colour blindness */
export const FRIENDLY_COLORS: Record<Team, string> = { red: '#ff9a1f', blue: '#56c1ff' };

const SWAPS = new Map((Object.keys(FRIENDLY_COLORS) as Team[]).map((t) => [TEAM_INFO[t].color.toLowerCase(), FRIENDLY_COLORS[t]]));

/** `color` as it should be drawn: a team's in the chosen palette, anything else as it is */
export const shownColor = (color: string, s: Settings = settings.get()): string =>
  (s.teamColors === 'friendly' ? SWAPS.get(color.toLowerCase()) ?? color : color);

/** Keep `html.friendly-teams` in step with the setting, for the team colours the CSS draws. */
export function watchTeamColors(): void {
  const apply = () => document.documentElement.classList.toggle('friendly-teams', settings.get().teamColors === 'friendly');
  apply();
  settings.subscribe(apply);
}
