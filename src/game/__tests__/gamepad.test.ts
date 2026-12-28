import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEAD_ZONE, PAD, PadInput, inputName, lookOf, padState, pushOf, slowdown, type PadApi, type PadButton } from '../gamepad';
import { avatarKey, avatarUrl } from '../../discord/avatar';

describe('sticks', () => {
  it('a stick at rest is nothing, all the way is exactly 1, in any direction', () => {
    expect(pushOf(DEAD_ZONE * 0.9, 0)).toEqual({ x: 0, y: 0 });
    expect(pushOf(NaN, 0)).toEqual({ x: 0, y: 0 });
    expect(pushOf(1, 0).x).toBeCloseTo(1);
    const d = pushOf(0.8, -0.8);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(pushOf(DEAD_ZONE + 0.02, 0).x).toBeLessThan(0.05);
  });

  it('looking is finer near the middle', () => {
    const half = pushOf(0.55, 0).x;
    expect(lookOf(0.55, 0).x).toBeLessThan(half * 0.7);
    expect(lookOf(1, 0).x).toBeCloseTo(1);
  });

  it('turning slows on an enemy, and only near them', () => {
    expect(slowdown(0, 20)).toBe(0.5);
    expect(slowdown(0.5, 20)).toBe(1);
    const near = slowdown(0.06, 20);
    expect(near).toBeGreaterThan(0.5);
    expect(near).toBeLessThan(1);
    expect(slowdown(0, 200)).toBe(1);
  });
});

describe('playing with a controller', () => {
  let context: ReturnType<PadApi['context']>;
  let pad: { connected: boolean; mapping: string; id: string; axes: number[]; buttons: { pressed: boolean; value: number }[] } | null;
  let abort: AbortController;
  let api: { [K in keyof PadApi]: ReturnType<typeof vi.fn> };
  let input: PadInput;
  const hold = (...names: PadButton[]) => {
    pad!.buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: names.some((n) => PAD[n] === i), value: 0 }));
    input.update(1 / 60);
  };

  beforeEach(() => {
    context = 'play';
    abort = new AbortController();
    pad = { connected: true, mapping: 'standard', id: 'Xbox', axes: [0, 0, 0, 0], buttons: [] };
    vi.stubGlobal('navigator', { getGamepads: () => [null, pad] });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', { hasFocus: () => true });
    const fn = vi.fn;
    api = {
      context: fn(() => context), press: fn(), release: fn(), canInteract: fn(() => false), trigger: fn(), aim: fn(), jump: fn(), crouch: fn(),
      move: fn(), look: fn(), slowdown: fn(() => 1), menu: fn(), close: fn(), skip: fn(), watch: fn(), vote: fn(), found: fn(),
    };
    input = new PadInput(api as unknown as PadApi, abort.signal);
  });
  afterEach(() => {
    abort.abort();
    padState.set({ connected: false, using: false, playstation: false });
    vi.unstubAllGlobals();
  });

  it('a button does its action once, and ends it when let go', () => {
    hold('rt');
    hold('rt');
    expect(api.trigger.mock.calls).toEqual([[true]]);
    hold();
    expect(api.trigger.mock.calls).toEqual([[true], [false]]);
    hold('down');
    hold();
    expect(api.press).toHaveBeenCalledWith('emote');
    expect(api.release).toHaveBeenCalledWith('emote');
  });

  it('X reloads, or picks up what is there', () => {
    hold('x');
    expect(api.press).toHaveBeenLastCalledWith('reload');
    hold();
    api.canInteract.mockReturnValue(true);
    hold('x');
    expect(api.press).toHaveBeenLastCalledWith('interact');
  });

  it('moves and sprints until the stick comes back', () => {
    pad!.axes = [0, -1, 0, 0];
    hold('l3');
    expect(api.move.mock.lastCall![0].y).toBeCloseTo(1);
    expect(api.move.mock.lastCall![1]).toBe(true);
    hold();
    expect(api.move.mock.lastCall![1]).toBe(true);
    pad!.axes = [0, 0, 0, 0];
    hold();
    expect(api.move).toHaveBeenLastCalledWith(null, false);
    const calls = api.move.mock.calls.length;
    hold();
    expect(api.move).toHaveBeenCalledTimes(calls);
    pad!.axes = [0, -1, 0, 0];
    hold();
    expect(api.move.mock.lastCall![1]).toBe(false);
  });

  it('opening the menu lets go of everything, and the buttons do nothing there', () => {
    pad!.axes = [0, -1, 0, 0];
    hold('rt');
    context = 'menu';
    hold('rt');
    expect(api.trigger).toHaveBeenLastCalledWith(false);
    expect(api.move).toHaveBeenLastCalledWith(null, false);
    hold('a', 'x');
    expect(api.jump).not.toHaveBeenCalled();
    expect(api.press).not.toHaveBeenCalled();
    hold('menu');
    expect(api.menu).toHaveBeenCalledTimes(1);
  });

  it('votes between rounds, skips the kill cam, and follows others', () => {
    context = 'vote';
    hold('up');
    expect(api.vote).toHaveBeenCalledWith(1);
    context = 'killcam';
    hold('a');
    expect(api.skip).toHaveBeenCalled();
    context = 'watching';
    hold('lt');
    expect(api.watch).toHaveBeenCalledWith(-1);
  });

  it('prompts name its buttons until the keyboard is touched; unplugging lets go', () => {
    expect(inputName('reload')).toBe('R');
    hold('rt');
    expect(inputName('reload')).toBe('X');
    window.dispatchEvent(new Event('keydown'));
    expect(inputName('reload')).toBe('R');
    pad = null;
    input.update(1 / 60);
    expect(api.trigger).toHaveBeenLastCalledWith(false);
    expect(padState.get().connected).toBe(false);
  });

  it('a drifting stick does not take the prompts from the keyboard', () => {
    pad!.axes = [0.25, 0, 0, 0];
    hold();
    expect(padState.get()).toMatchObject({ connected: true, using: false });
    pad!.axes = [0.8, 0, 0, 0];
    hold();
    expect(padState.get().using).toBe(true);
  });

  it('a page that may not read controllers plays on without', () => {
    vi.stubGlobal('navigator', { getGamepads: () => { throw new Error('SecurityError'); } });
    expect(() => input.update(1 / 60)).not.toThrow();
  });
});

describe('Discord pictures', () => {
  const hash = 'a'.repeat(32);
  it('go in the record as id and picture, and only those become an address', () => {
    expect(avatarKey({ id: '123456789012345678', avatar: hash })).toBe(`123456789012345678/${hash}`);
    expect(avatarKey({ id: '123456789012345678', avatar: null })).toBeUndefined();
    expect(avatarUrl(`123456789012345678/a_${hash}`)).toBe(`https://cdn.discordapp.com/avatars/123456789012345678/a_${hash}.webp?size=64`);
    for (const bad of [null, undefined, 5, '', 'https://example.com/x.png', `../1/${hash}`, `123456/${hash}/../x`]) expect(avatarUrl(bad)).toBeNull();
  });
});
