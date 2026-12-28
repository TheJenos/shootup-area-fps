import * as THREE from 'three';
import * as sfx from './audio';
import { ABILITIES } from './abilities';
import { GUNS } from './gunStats';
import type { MinimapMarker } from './minimap';
import type { Objective } from './objectiveMarkers';
import { PING_KINDS, PingBoard, PingLimit, validPing, type Ping } from './pings';
import type { GameEvent, PickupType, PingEvent } from '../types';

/** What pings need from the game */
export interface PingerApi {
  readonly selfId: string;
  /** Playing, alive, and on a team (there's nobody to mark things for otherwise) */
  canPing(): boolean;
  isAlly(id: string): boolean;
  nameOf(id: string): string;
  /** What the player is aiming at, or null (the sky) */
  target(): Pick<PingEvent, 'p' | 'k' | 'item' | 'who'> | null;
  send(evt: PingEvent): void;
  soundAt(p: THREE.Vector3): sfx.Where;
  /** `name` just marked something for us: the moment to say how it's done */
  taught(name: string): void;
}

const itemName = (type: PickupType): string =>
  (type === 'ammo' ? 'Ammo' : type in GUNS ? GUNS[type as keyof typeof GUNS].name : ABILITIES[type as keyof typeof ABILITIES]?.name ?? PING_KINDS.item.label);

/** Sends our pings, and keeps our team's: a marker in the world and on the radar, with a sound from there. */
export class Pinger {
  private readonly board = new PingBoard();
  private readonly limit = new PingLimit();

  constructor(private readonly api: PingerApi) {}

  /** Mark what we're aiming at. False if we can't right now (or there's nothing there). */
  ping(): boolean {
    const { api } = this;
    if (!api.canPing()) return false;
    const target = api.target();
    if (!target) return false;
    if (!this.limit.allow(api.selfId, performance.now())) {
      sfx.playDenied();
      return false;
    }
    const evt: PingEvent = { type: 'ping', ...target };
    api.send(evt);
    this.show(api.selfId, evt);
    return true;
  }

  /** A ping arrived: ours are up already, the enemy's are none of our business. */
  onEvent(evt: Extract<GameEvent, { type: 'ping' }>): void {
    if (!this.api.isAlly(evt.from) || !validPing(evt) || !this.limit.allow(evt.from, performance.now())) return;
    this.show(evt.from, evt);
    this.api.taught(this.api.nameOf(evt.from));
  }

  private show(from: string, evt: PingEvent): void {
    this.board.add(from, evt.k, evt.p, performance.now(), evt.item);
    sfx.playPing(evt.k === 'enemy', from === this.api.selfId ? undefined : this.api.soundAt(new THREE.Vector3(...evt.p)));
  }

  /** The pings that are up, for this frame's objective markers and radar */
  draw(objectives: Objective[], markers: MinimapMarker[]): void {
    for (const ping of this.board.live(performance.now())) {
      const { icon, color } = PING_KINDS[ping.kind];
      const [x, y, z] = ping.p;
      objectives.push({ id: `ping-${ping.from}`, icon, label: this.label(ping), color, pos: new THREE.Vector3(x, y, z), live: ping.kind === 'enemy', lift: 58 });
      markers.push({ x, z, kind: 'ping', color, live: true });
    }
  }

  private label(ping: Ping): string {
    const what = ping.kind === 'item' && ping.item ? itemName(ping.item) : PING_KINDS[ping.kind].label;
    return ping.from === this.api.selfId ? what : `${what} · ${this.api.nameOf(ping.from)}`;
  }

  /** What's up right now (the e2e tests read it) */
  list(): Ping[] {
    return this.board.live(performance.now());
  }

  /** Someone left */
  forget(id: string): void {
    this.board.remove(id);
  }

  clear(): void {
    this.board.clear();
  }
}
