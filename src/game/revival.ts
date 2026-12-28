import * as THREE from 'three';
import * as sfx from './audio';
import { BLEED_OUT, bledOut, bleedLeft, inReach } from './downed';
import type { DownView } from './hudStore';
import type { MinimapMarker } from './minimap';
import type { Objective } from './objectiveMarkers';
import type { WeaponKind } from '../types';

/** Whatever put us down: who gets the kill if nobody comes */
export interface FinalBlow {
  killer: string;
  head: boolean;
  weapon: WeaponKind;
}

/** A teammate, as reviving needs them */
export interface Friend {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  /** When they bleed out (server ms), if they're down */
  down: number | null;
  /** Who they're reviving */
  reviving: string | null;
}

/** What going down and reviving need from the game */
export interface RevivalApi {
  readonly selfId: string;
  /** Server time, ms */
  now(): number;
  /** Able to help someone up: in a Horde round, on our feet and not busy with a menu */
  canHelp(): boolean;
  /** The interact key is held (on touch: a tap starts it, another stops it) */
  holding(): boolean;
  /** Seconds it takes us to get someone up */
  reviveTime(): number;
  readonly touch: boolean;
  position(): THREE.Vector3;
  onGround(): boolean;
  /** Our team's players, those playing and not dead (without us) */
  friends(): Friend[];
  /** Tell everyone who we're reviving (null: nobody) */
  share(reviving: string | null): void;
  /** Someone's back on their feet, thanks to us */
  revived(id: string): void;
  /** Nobody came in time */
  bleedOut(blow: FinalBlow): void;
  /** `name` just went down */
  friendDown(name: string): void;
}

/** Moving this far (m) from where we knelt stops a revive */
const SLIP = 0.6;

/** Our own time on the floor, and getting teammates off it. */
export class Revival {
  private self: { until: number; blow: FinalBlow } | null = null;
  private helping: { id: string; name: string; from: THREE.Vector3; since: number; t: number } | null = null;
  /** Teammates down last frame, to hear about new ones */
  private down = new Set<string>();

  constructor(private readonly api: RevivalApi) {}

  /** We're on the floor */
  get isDown(): boolean {
    return !!this.self;
  }

  /** When we bleed out (server ms), for our record */
  get until(): number | null {
    return this.self?.until ?? null;
  }

  /** Holding the key over someone: we stay put */
  get busy(): boolean {
    return !!this.helping;
  }

  /** Zero health: onto the floor. Returns when we bleed out. */
  fall(blow: FinalBlow): number {
    this.stopHelping();
    const until = Math.round(this.api.now() + BLEED_OUT * 1000);
    this.self = { until, blow };
    return until;
  }

  /** Up again, dead, or a new round: nothing of it left. True if we were down. */
  clear(): boolean {
    this.stopHelping();
    const was = !!this.self;
    this.self = null;
    return was;
  }

  private stopHelping(): void {
    if (!this.helping) return;
    this.helping = null;
    this.api.share(null);
  }

  private fallen(): (Friend & { down: number })[] {
    return this.api.friends().filter((f): f is Friend & { down: number } => f.down !== null);
  }

  /** The interact key: start helping whoever is in reach (on touch, a second tap stops). True if it was used. */
  interact(): boolean {
    if (this.helping) {
      if (this.api.touch) this.stopHelping();
      return true;
    }
    const { api } = this;
    if (!api.canHelp()) return false;
    const friend = inReach(api.position(), this.fallen());
    if (!friend) return false;
    if (!api.onGround()) return true;
    this.helping = { id: friend.id, name: friend.name, from: api.position().clone(), since: performance.now(), t: 0 };
    api.share(friend.id);
    return true;
  }

  /** Every frame in Horde */
  update(): void {
    const { api } = this;
    const fallen = this.fallen();
    for (const f of fallen) if (!this.down.has(f.id)) api.friendDown(f.name);
    this.down = new Set(fallen.map((f) => f.id));
    if (this.self) {
      if (bledOut(this.self.until, api.now(), !!this.helper())) api.bleedOut(this.self.blow);
      return;
    }
    // (Holding the key as we walk up to them starts it once we're close enough.)
    if (!this.helping && !api.touch && api.holding()) this.interact();
    const h = this.helping;
    if (!h) return;
    const friend = inReach(api.position(), fallen.filter((f) => f.id === h.id));
    if (!friend || !api.canHelp() || !(api.touch || api.holding()) || api.position().distanceTo(h.from) > SLIP) {
      this.stopHelping();
      return;
    }
    const before = h.t;
    h.t = (performance.now() - h.since) / 1000;
    if (Math.floor(h.t * 2) !== Math.floor(before * 2)) sfx.playChannelTick();
    if (h.t < api.reviveTime()) return;
    this.stopHelping();
    api.revived(h.id);
  }

  /** Whoever is getting us up right now */
  private helper(): Friend | null {
    return this.api.friends().find((f) => f.reviving === this.api.selfId && f.down === null) ?? null;
  }

  /** A marker over each teammate on the floor, with the time they have left */
  draw(objectives: Objective[], markers: MinimapMarker[]): void {
    const now = this.api.now();
    for (const f of this.fallen()) {
      objectives.push({
        id: `down-${f.id}`, icon: '✚', label: `${f.name} is down · ${bleedLeft(f.down, now)}s`, color: DOWN_COLOR,
        pos: new THREE.Vector3(f.x, f.y + 0.4, f.z), live: true,
      });
      markers.push({ x: f.x, z: f.z, kind: 'ping', color: DOWN_COLOR, live: true });
    }
  }

  /** What the HUD shows, if anything */
  view(): DownView | null {
    const { api } = this;
    if (this.self) return { state: 'down', left: bleedLeft(this.self.until, api.now()), of: BLEED_OUT, helper: this.helper()?.name ?? null };
    if (this.helping) return { state: 'helping', name: this.helping.name, progress: Math.min(1, this.helping.t / api.reviveTime()) };
    const friend = api.canHelp() ? inReach(api.position(), this.fallen()) : null;
    return friend ? { state: 'reach', prompt: `${api.touch ? 'Tap' : 'Hold'} to revive ${friend.name}` } : null;
  }
}

const DOWN_COLOR = '#ff6b6b';
