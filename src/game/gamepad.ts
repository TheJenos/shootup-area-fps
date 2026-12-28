import { keyFor, keyLabel, settings, type Action } from './settings';

/*
 * Game controllers. Read once a frame and turned into the same actions the keyboard and the touch
 * controls use, through a narrow PadApi. It covers playing, watching, voting for a map and pausing; the
 * menus themselves stay with the mouse, touch or keyboard.
 */

// ---------------------------------------------------------------- sticks

/** Sticks rest a little off centre: this much is nothing at all */
export const DEAD_ZONE = 0.16;
/** Pushed this far, someone means it */
const REAL_PUSH = 0.4;
/** Pushing gently turns slowly: the push to this power */
const LOOK_CURVE = 1.9;
/** Turning at full push (rad/s), and up / down against that */
export const TURN_RATE = 4;
export const PITCH_SHARE = 0.65;

export interface Stick { x: number; y: number }

/** A stick's push without its dead zone: 0 at the edge of it, 1 at full, whichever way it points. */
export function pushOf(x: number, y: number): Stick {
  const m = Math.hypot(x, y);
  if (!(m > DEAD_ZONE)) return { x: 0, y: 0 };
  const k = Math.min(1, (m - DEAD_ZONE) / (1 - DEAD_ZONE - 0.04)) / m;
  return { x: x * k, y: y * k };
}

/** How fast to turn (share of the full rate) for a push of the look stick. */
export function lookOf(x: number, y: number): Stick {
  const p = pushOf(x, y);
  const m = Math.hypot(p.x, p.y);
  if (!m) return p;
  const k = m ** LOOK_CURVE / m;
  return { x: p.x * k, y: p.y * k };
}

/** Aim slowdown: turning speed with an enemy right under the crosshair, and how wide around them it fades in */
const SLOWEST = 0.5;
const BODY_RADIUS = 0.5;
const SLOW_MARGIN = 0.02;
export const SLOW_RANGE = 70;

/** How much of the turning speed is left with an enemy `angle` (rad) off the crosshair, `distance` m away. */
export function slowdown(angle: number, distance: number): number {
  if (distance > SLOW_RANGE) return 1;
  const edge = Math.atan2(BODY_RADIUS, distance) + SLOW_MARGIN;
  if (angle <= edge) return SLOWEST;
  return Math.min(1, SLOWEST + (1 - SLOWEST) * ((angle - edge) / edge));
}

// ---------------------------------------------------------------- buttons

/** Where the buttons are in the browsers' "standard" layout */
export const PAD = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15,
} as const;
export type PadButton = keyof typeof PAD;
const BUTTONS = Object.keys(PAD) as PadButton[];
/** Triggers count as pulled from here */
const PULLED = 0.35;

/** What each action is on a controller */
const PAD_ACTIONS: Record<Action, PadButton | 'ls'> = {
  forward: 'ls', back: 'ls', left: 'ls', right: 'ls',
  jump: 'a', sprint: 'l3', crouch: 'b', reload: 'x', swap: 'y', knife: 'r3', interact: 'x', ping: 'up', emote: 'down',
  ability1: 'lb', ability2: 'rb', ability3: 'left', inventory: 'right', shop: 'right', scoreboard: 'view',
};

const XBOX: Record<PadButton | 'ls' | 'rs', string> = {
  a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'View', menu: 'Menu', l3: 'L3', r3: 'R3',
  up: 'D-pad ↑', down: 'D-pad ↓', left: 'D-pad ←', right: 'D-pad →', ls: 'Left stick', rs: 'Right stick',
};
const PLAYSTATION: typeof XBOX = {
  ...XBOX, a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', view: 'Create', menu: 'Options',
};

/** Whether a controller's own name says it has PlayStation's symbols on it */
export const isPlayStation = (id: string): boolean => /playstation|dualshock|dualsense|054c/i.test(id);

// ---------------------------------------------------------------- what's plugged in, for the UI

export interface PadState {
  connected: boolean;
  /** The last thing the player touched was the controller: prompts name its buttons */
  using: boolean;
  playstation: boolean;
}

let state: PadState = { connected: false, using: false, playstation: false };
const listeners = new Set<() => void>();

export const padState = {
  get: (): PadState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set(patch: Partial<PadState>): void {
    if ((Object.keys(patch) as (keyof PadState)[]).every((k) => state[k] === patch[k])) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
};

export const buttonName = (b: PadButton | 'ls' | 'rs'): string => (state.playstation ? PLAYSTATION : XBOX)[b];

/** What to press for `action`: its button while a controller is in use, its key otherwise. */
export const inputName = (action: Action): string =>
  (state.using ? buttonName(PAD_ACTIONS[action]) : keyLabel(keyFor(action)));

/** What shoots: for prompts on anything but a touch screen */
export const fireName = (): string => (state.using ? buttonName('rt') : 'click');

/** The whole layout, for the Controls list */
export function padControls(): [button: string, does: string][] {
  const n = buttonName;
  return [
    [n('ls'), `move · press it (${n('l3')}) to sprint`],
    [n('rs'), 'look'],
    [n('rt'), 'shoot'],
    [n('lt'), 'aim down sights'],
    [n('a'), 'jump'],
    [n('b'), 'crouch · while sprinting: slide'],
    [n('x'), 'reload · or pick up, plant, defuse, revive, drop flag'],
    [n('y'), 'switch gun'],
    [n('r3'), 'knife'],
    [`${n('lb')} ${n('rb')} ${n('left')}`, 'abilities'],
    [n('up'), 'mark a spot for your team'],
    [`${n('down')} (hold)`, `emotes: pick with the ${n('rs').toLowerCase()}`],
    [n('right'), 'inventory · shop (Horde, between waves)'],
    [`${n('view')} (hold)`, 'match summary'],
    [n('menu'), 'pause, and back'],
  ];
}

/** Shake it, in ms (where it can, and unless vibration is off in the settings) */
export function rumble(ms: number): void {
  if (!state.using || !settings.get().vibration) return;
  current()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: 0.5, weakMagnitude: 0.7 }).catch(() => {});
}

/** The controller to read: the first with a layout we know. Null without one, or where the page may not look. */
function current(): Gamepad | null {
  try {
    return navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard') ?? null;
  } catch {
    return null; // an embedding page (Discord) can forbid it
  }
}

// ---------------------------------------------------------------- playing with it

export interface PadApi {
  /** What the buttons are for right now */
  context(): 'menu' | 'panel' | 'killcam' | 'watching' | 'vote' | 'play';
  /** An action's button went down, or up again */
  press(action: Action): void;
  release(action: Action): void;
  /** Something here to pick up, plant, defuse, revive or drop: the button does that instead of reloading */
  canInteract(): boolean;
  trigger(down: boolean): void;
  aim(down: boolean): void;
  jump(down: boolean): void;
  crouch(): void;
  /** Left stick, x right, y forward; null when let go */
  move(push: Stick | null, sprint: boolean): void;
  /** Turn by this much (rad): right and up are positive */
  look(right: number, up: number): void;
  /** 0..1: how much slower to turn, with an enemy near the crosshair */
  slowdown(): number;
  /** Start, resume or pause */
  menu(): void;
  /** Close the inventory or the shop */
  close(): void;
  skip(): void;
  watch(step: 1 | -1): void;
  vote(choice: number): void;
  found(): void;
}

export class PadInput {
  private held = new Set<PadButton>();
  /** What each held button started, to end it when let go */
  private readonly ends = new Map<PadButton, () => void>();
  private sprint = false;
  private moving = false;

  constructor(private readonly api: PadApi, signal: AbortSignal) {
    // The keyboard and mouse take the prompts back. (First, so the game's own handlers already see it.)
    const other = () => padState.set({ using: false });
    window.addEventListener('keydown', other, { signal, capture: true });
    window.addEventListener('mousedown', other, { signal, capture: true });
    signal.addEventListener('abort', () => this.letGo(), { once: true });
  }

  /** Once a frame, before the player moves. */
  update(dt: number): void {
    const pad = current();
    if (!pad) {
      if (padState.get().connected) {
        this.letGo();
        this.held.clear();
        padState.set({ connected: false, using: false });
      }
      return;
    }
    if (!padState.get().connected) {
      padState.set({ connected: true, playstation: isPlayStation(pad.id) });
      this.api.found();
    }
    // Another window is in front: it isn't meant for us.
    if (!document.hasFocus()) {
      this.letGo();
      return;
    }

    const down = new Set(BUTTONS.filter((b) => {
      const button = pad.buttons[PAD[b]];
      return !!button && (button.pressed || button.value > PULLED);
    }));
    const before = this.held;
    this.held = down;
    const move = pushOf(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    const look = lookOf(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    const pushed = !!(move.x || move.y);
    // (A real push: a worn stick drifting past its dead zone mustn't take the prompts from the keyboard.)
    const sticks = Math.max(Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0), Math.hypot(pad.axes[2] ?? 0, pad.axes[3] ?? 0));
    if (down.size || sticks > REAL_PUSH) padState.set({ using: true });

    for (const b of before) {
      if (down.has(b)) continue;
      this.ends.get(b)?.();
      this.ends.delete(b);
    }
    for (const b of down) if (!before.has(b)) this.pressed(b);

    const context = this.api.context();
    if (context !== 'play' && context !== 'vote') {
      this.letGo();
      return;
    }
    // Sprinting lasts until the stick comes back (or it's pressed again).
    if (!pushed || move.y > 0) this.sprint = false;
    if (pushed || this.moving) this.api.move(pushed ? { x: move.x, y: -move.y } : null, this.sprint);
    this.moving = pushed;
    if (look.x || look.y) {
      const { padSensitivity, padSlowdown, invertY } = settings.get();
      const turn = TURN_RATE * padSensitivity * dt * (padSlowdown ? this.api.slowdown() : 1);
      this.api.look(look.x * turn, look.y * turn * PITCH_SHARE * (invertY ? 1 : -1));
    }
  }

  private pressed(b: PadButton): void {
    const { api } = this;
    if (b === 'menu') {
      api.menu();
      return;
    }
    const context = api.context();
    if (b === 'view' && context !== 'panel') {
      this.act(b, 'scoreboard');
      return;
    }
    switch (context) {
      case 'menu':
        return;
      case 'panel':
        if (b === 'b' || b === 'right') api.close();
        return;
      case 'killcam':
        if (b === 'a' || b === 'rt') api.skip();
        return;
      case 'watching':
        if (b === 'rt' || b === 'rb' || b === 'a') api.watch(1);
        else if (b === 'lt' || b === 'lb') api.watch(-1);
        return;
      case 'vote':
        if (b === 'left' || b === 'up' || b === 'right') {
          api.vote(b === 'left' ? 0 : b === 'up' ? 1 : 2);
          return;
        }
    }
    switch (b) {
      case 'rt':
        api.trigger(true);
        this.ends.set(b, () => api.trigger(false));
        break;
      case 'lt':
        api.aim(true);
        this.ends.set(b, () => api.aim(false));
        break;
      case 'a':
        api.jump(true);
        this.ends.set(b, () => api.jump(false));
        break;
      case 'b': api.crouch(); break;
      case 'x': this.act(b, api.canInteract() ? 'interact' : 'reload'); break;
      case 'y': this.act(b, 'swap'); break;
      case 'lb': this.act(b, 'ability1'); break;
      case 'rb': this.act(b, 'ability2'); break;
      case 'left': this.act(b, 'ability3'); break;
      case 'l3': this.sprint = !this.sprint; break;
      case 'r3': this.act(b, 'knife'); break;
      case 'up': this.act(b, 'ping'); break;
      case 'down': this.act(b, 'emote'); break;
      case 'right': this.act(b, 'inventory'); break;
    }
  }

  private act(b: PadButton, action: Action): void {
    this.api.press(action);
    this.ends.set(b, () => this.api.release(action));
  }

  /** End whatever is being held (the scoreboard stays up while its button is down, in any context). */
  private letGo(): void {
    for (const [b, end] of this.ends) {
      if (b === 'view' && this.held.has(b)) continue;
      end();
      this.ends.delete(b);
    }
    this.sprint = false;
    if (this.moving) this.api.move(null, false);
    this.moving = false;
  }
}
