import * as THREE from 'three';
import * as sfx from './audio';
import { ZONE_IDS, ZONE_NAME, mapZones, newDom, payOut, progressOf, stepZone, zoneAt, type Point, type Standing } from './domination';
import { gridOf } from './bot/senses';
import { TEAM_INFO, otherTeam } from './modes';
import { shownColor } from './palette';
import { ZoneField, type ZoneLook } from './zoneField';
import type { ZoneView } from './hudStore';
import type { MapData } from './mapgen';
import type { MinimapMarker } from './minimap';
import type { Objective } from './objectiveMarkers';
import type { DomRecord, GameState, Team, ZoneId } from '../types';

/** What Domination's zones need from the game */
export interface ZoneApi {
  readonly scene: THREE.Scene;
  now(): number;
  map(): MapData | null;
  game(): GameState;
  /** Our team (null: spectating) */
  team(): Team | null;
  /** The round is being played: not over, and we're in it */
  live(): boolean;
  /** We referee it: the room owner, settled in */
  referee(): boolean;
  /** Everyone on their feet (us too) */
  bodies(): (Point & { id: string; team: Team | null })[];
  readonly selfId: string;
  mutate(change: (g: GameState) => boolean): Promise<boolean>;
  /** Points for both teams, inside a mutate: ends the round when someone's there */
  score(g: GameState, red: number, blue: number): void;
  info(text: string): void;
  announce(title: string, sub: string): void;
}

/** The referee looks at the zones this often (ms) */
const LOOK_EVERY = 100;
/** Markers float this high over a zone (m): clear of whoever's standing in it */
const MARKER_HEIGHT = 2.6;
const NEUTRAL = '#e8e8e8';

/** Domination: where the zones are, who's in them (the room owner referees), and showing them. */
export class Zones {
  private readonly field: ZoneField;
  private spots: Record<ZoneId, Point> | null = null;
  private spotsOf: MapData | null = null;
  private lookAt = 0;
  private busy = false;

  constructor(private readonly api: ZoneApi) {
    this.field = new ZoneField(api.scene);
  }

  /** Where they are on this map (worked out once per map) */
  places(): Record<ZoneId, Point> | null {
    const map = this.api.map();
    if (map !== this.spotsOf) {
      this.spotsOf = map;
      this.spots = map ? mapZones(map, gridOf(map)) : null;
      this.field.place(this.spots);
    }
    return this.spots;
  }

  /** Every frame. */
  update(): void {
    const zones = this.places();
    if (!zones) return;
    const looks = {} as Record<ZoneId, ZoneLook>;
    for (const v of this.view()) {
      looks[v.id] = {
        color: v.owner ? shownColor(TEAM_INFO[v.owner].color) : NEUTRAL,
        takingColor: v.by ? shownColor(TEAM_INFO[v.by].color) : null,
        progress: v.progress,
        contested: v.contested,
      };
    }
    this.field.draw(looks, performance.now() / 1000, !this.api.team());
    this.referee(zones);
  }

  private standing(zones: Record<ZoneId, Point>): Record<ZoneId, Standing> {
    const here = { a: { red: 0, blue: 0 }, b: { red: 0, blue: 0 }, c: { red: 0, blue: 0 } };
    for (const body of this.api.bodies()) {
      const id = body.team && zoneAt(zones, body);
      if (id) here[id][body.team!]++;
    }
    return here;
  }

  private referee(zones: Record<ZoneId, Point>): void {
    const { api } = this;
    const t = performance.now();
    if (this.busy || t < this.lookAt || !api.live() || !api.referee()) return;
    this.lookAt = t + LOOK_EVERY;
    const { round } = api.game();
    const here = this.standing(zones);
    /** Bring `g` up to date; false if there's nothing to change */
    const step = (g: GameState): boolean => {
      if (g.round !== round || g.ended) return false;
      const now = api.now();
      if (!g.dom) {
        g.dom = newDom(now);
        return true;
      }
      const dom: DomRecord = { ...g.dom, zones: { ...g.dom.zones } };
      const held = () => ZONE_IDS.some((id) => dom.zones[id].owner);
      const before = held();
      let changed = false;
      const pay = before ? payOut(dom, now) : null;
      if (pay) {
        dom.paid = pay.paid;
        changed = true;
      }
      for (const id of ZONE_IDS) {
        const next = stepZone(dom.zones[id], here[id], now);
        if (!next) continue;
        dom.zones[id] = next;
        changed = true;
      }
      // The first zone anyone holds starts the pay clock.
      if (!before && held()) dom.paid = now;
      if (!changed) return false;
      g.dom = dom;
      // (Nothing counts in a warm-up.)
      if (pay && !g.warm) api.score(g, pay.red, pay.blue);
      return true;
    };
    // Most looks change nothing: find out on a copy before asking the database.
    const g = api.game();
    if (!step({ ...g, score: { ...g.score } })) return;
    this.busy = true;
    api.mutate(step)
      .catch((err: unknown) => console.warn('Could not update the zones', err))
      .finally(() => { this.busy = false; });
  }

  /** The round's record changed: tell whoever it matters to. */
  changed(prev: DomRecord | undefined, next: DomRecord | undefined): void {
    if (!prev || !next) return;
    const team = this.api.team();
    for (const id of ZONE_IDS) {
      const was = prev.zones[id];
      const is = next.zones[id];
      if (is.owner && is.owner !== was.owner) {
        this.api.info(`${TEAM_INFO[is.owner].name} took zone ${ZONE_NAME[id]}`);
        if (is.owner === team) sfx.playBombDefused();
        else if (was.owner === team && team) {
          sfx.playDenied();
          this.api.announce(`ZONE ${ZONE_NAME[id]} LOST`, 'Take it back');
        }
      } else if (team && is.owner === team && is.by && !was.by) {
        this.api.info(`Zone ${ZONE_NAME[id]} is under attack`);
      }
    }
  }

  /** For the HUD, the bots and the markers */
  view(): ZoneView[] {
    const dom = this.api.game().dom;
    const zones = this.places();
    const now = this.api.now();
    const here = zones ? this.standing(zones) : null;
    const me = this.api.bodies().find((b) => b.id === this.api.selfId);
    const inside = zones && me ? zoneAt(zones, me) : null;
    return ZONE_IDS.map((id) => {
      const z = dom?.zones[id];
      return {
        id, name: ZONE_NAME[id], owner: z?.owner ?? null, by: z?.by ?? null,
        progress: z?.by ? progressOf(z, now) : 0,
        contested: !!here && here[id].red > 0 && here[id].blue > 0,
        here: id === inside,
      };
    });
  }

  /** On the radar, and as markers on screen for `team` */
  draw(team: Team | null, objectives: Objective[], markers: MinimapMarker[]): void {
    const zones = this.places();
    if (!zones) return;
    for (const v of this.view()) {
      const { x, y, z } = zones[v.id];
      const color = v.owner ? shownColor(TEAM_INFO[v.owner].color) : NEUTRAL;
      const attacked = v.owner === team && v.by === (team && otherTeam(team));
      markers.push({ x, z, kind: 'site', color, label: v.name, live: !!v.by });
      if (!team || v.here) continue;
      objectives.push({
        id: `zone-${v.id}`, icon: v.name, label: attacked ? 'Defend' : v.owner === team ? '' : 'Capture', color,
        pos: new THREE.Vector3(x, y + MARKER_HEIGHT, z), live: attacked,
      });
    }
  }

  dispose(): void {
    this.field.dispose();
  }
}
