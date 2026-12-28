import { describe, expect, it } from 'vitest';
import { TEAM_INFO } from '../modes';
import { FRIENDLY_COLORS, shownColor } from '../palette';
import { ACTIONS, DEFAULT_BINDINGS, fillBindings, settings } from '../settings';
import { ZOMBIE_COLOR } from '../zombies';

describe('team colours', () => {
  const friendly = { ...settings.get(), teamColors: 'friendly' as const };
  it('are swapped only where they are drawn, and only the teams\'', () => {
    expect(shownColor(TEAM_INFO.red.color, friendly)).toBe(FRIENDLY_COLORS.red);
    expect(shownColor(TEAM_INFO.blue.color.toUpperCase(), friendly)).toBe(FRIENDLY_COLORS.blue);
    expect(shownColor(ZOMBIE_COLOR, friendly)).toBe(ZOMBIE_COLOR);
    expect(shownColor('#123456', friendly)).toBe('#123456');
    expect(shownColor(TEAM_INFO.red.color)).toBe(TEAM_INFO.red.color);
  });
});

describe('keys for actions added since the player last saved theirs', () => {
  const { ping: _, ...before } = DEFAULT_BINDINGS;
  it('are the defaults when free', () => {
    expect(fillBindings(before)).toEqual(DEFAULT_BINDINGS);
    expect(fillBindings({})).toEqual(DEFAULT_BINDINGS);
  });
  it('are a spare key when the player uses the default for something else', () => {
    const out = fillBindings({ ...before, knife: 'KeyG' });
    expect(out.knife).toBe('KeyG');
    expect(out.ping).not.toBe('KeyG');
    expect(new Set(ACTIONS.map((a) => out[a.action])).size).toBe(ACTIONS.length);
  });
});
