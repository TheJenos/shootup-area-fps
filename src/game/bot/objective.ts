import { OBS_LAYOUT } from './observe';
import { MAX_TURN, type BotAction } from './policy';
import type { BodyView, CtfView, Walk } from './observe';
import type { GameMode } from '../../types';
import type { Team } from '../mapgen/types';

/*
 * The scripted half of a bot: where it should be going. The trained policy fights; this decides the
 * objective (CTF roles: carry the flag home, return ours, chase their carrier, escort ours, attack or
 * hold the base; elsewhere: patrol toward where enemies are likely to be) and, while the bot knows of no
 * enemy at all, walks it there along the map's paths. Once an enemy is seen, remembered or shooting at
 * it, the policy takes over, except in CTF: there the flags come first, so a bot keeps heading for its
 * objective and shoots on the way (see shouldPush), and only stops to fight someone right on top of it.
 */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** A bot's patrol target (FFA / TDM), kept between decisions */
export interface Patrol {
  target: Point | null;
  until: number;
  /** CTF attackers: when this one started waiting at the rally point, and whether it has pushed on */
  rallySince: number | null;
  rallied: boolean;
  /** CTF attackers: since when it's been clearing the guards off their flag before grabbing it */
  clearingSince: number | null;
  /** The jobs that go to whoever is nearest (defend, return, defuse...) this bot has: it keeps them a while (see holdsRole) */
  roles: Record<string, boolean>;
}

export const newPatrol = (): Patrol => ({ target: null, until: 0, rallySince: null, rallied: false, clearingSince: null, roles: {} });

/** Give up on a patrol point after this long (s), or once this close (m) */
const PATROL_TIME = 25;
const PATROL_REACHED = 4;
/** Go to a fight this close (m, scaled by aggression) */
const HELP_RANGE = 30;
/** Below this share of health (scaled by aggression), fall back to the team */
const RETREAT_HP = 0.35;
/** CTF: attackers gather this far along the way to the enemy base, wait up to this long for a second (s) */
const RALLY_SHARE = 0.4;
const RALLY_WAIT = 4;
const RALLY_BUDDY = 12;
/** CTF defenders hold a spot this far in front of their flag, toward the middle (m) */
const DEFEND_OFFSET = 6;
/** CTF defenders go for enemies this close to their flag (m) */
const GUARD_RANGE = 18;
/**
 * CTF attackers: an enemy known within GUARDED of their flag is guarding it. Grabbing it under their nose
 * gets the carrier killed on the spot, so from within CLEAR_FROM the attacker holds this far short of it
 * (STAGE) and fights until nobody's left there, or CLEAR_WAIT has passed (m, s).
 */
const GUARDED = 12;
const CLEAR_FROM = 25;
const STAGE = 10;
const CLEAR_WAIT = 8;

/** Search & Destroy, as a bot sees it */
export interface SndGoalView {
  attacking: boolean;
  sites: { a: Point; b: Point };
  /** The site the attackers go for this round (defenders don't know it) */
  target: 'a' | 'b';
  /** Where the bomb is: defenders only know once it's planted */
  bomb: { at: 'carried'; carrier: string } | { at: 'ground' | 'planted'; x: number; y: number; z: number } | null;
  /** Carrying the bomb */
  carrying: boolean;
}

/** Domination: the zones, as a bot sees them (everyone sees whose they are) */
export type DomGoalView = (Point & { id: string; owner: Team | null; by: Team | null })[];

export interface GoalInput {
  self: { id: string; team: Team | null; x: number; y: number; z: number; carrying: boolean };
  /** Everyone else in play (alive or not) */
  others: readonly BodyView[];
  mode: GameMode;
  ctf: CtfView | null;
  snd?: SndGoalView | null;
  dom?: DomGoalView | null;
  /** Places worth patrolling: spawns and pickup spots, with whose half they're in */
  patrolPoints: readonly (Point & { team: Team | null })[];
  patrol: Patrol;
  now: number;
  rand?: () => number;
  /** Share of health left (0..1) */
  hp?: number;
  /** Enemies this bot knows about (seen, called out or heard), where they were */
  known?: readonly Point[];
  /** 0.6 (cautious) .. 1.4 (reckless) */
  aggression?: number;
}

const flat = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Moving targets (carriers) are followed on a coarse grid: each new spot costs a path search over the
 * whole map, so a few bots chasing a runner on a large map would otherwise search several times a second.
 */
const FOLLOW_GRID = 5;
const follow = (p: Point): Point => ({ x: Math.round(p.x / FOLLOW_GRID) * FOLLOW_GRID, y: p.y, z: Math.round(p.z / FOLLOW_GRID) * FOLLOW_GRID });

/** Whether `self` is among the `n` living teammates (itself included) nearest to `target` */
function amongNearest(self: GoalInput['self'], mates: readonly BodyView[], target: Point, n: number, slack = 0): boolean {
  const mine = flat(self, target) - slack;
  let closer = 0;
  for (const m of mates) if (m.alive && flat(m, target) < mine) closer++;
  return closer < n;
}

/** A job held is only handed over to a teammate this much nearer (m) */
const ROLE_SLACK = 4;

/**
 * amongNearest for a job (`key`), with memory: once this bot has it, it keeps it until a teammate is
 * clearly nearer. Without it, two bots about as near swapped the job back and forth every decision, each
 * turning round on the spot between going there and going elsewhere (bots seen spinning at spawn).
 */
function holdsRole(input: GoalInput, key: string, mates: readonly BodyView[], target: Point, n: number): boolean {
  const roles = input.patrol.roles;
  const had = roles[key] ?? false;
  const has = n > 0 && amongNearest(input.self, mates, target, n, had ? ROLE_SLACK : 0);
  roles[key] = has;
  return has;
}

/** Hurt badly: back to the nearest living teammate (not if one is right here already). */
function retreat(input: GoalInput, mates: readonly BodyView[]): Point | null {
  const aggression = input.aggression ?? 1;
  if ((input.hp ?? 1) >= RETREAT_HP * (2 - aggression) || input.self.carrying) return null;
  const mate = mates.filter((m) => m.alive).sort((a, b) => flat(a, input.self) - flat(b, input.self))[0];
  return mate && flat(mate, input.self) > 5 ? follow(mate) : null;
}

/** An enemy we know of close enough to go and fight (where a teammate called them out, or we heard them). */
function fight(input: GoalInput, range: number): Point | null {
  const near = (input.known ?? []).filter((k) => flat(k, input.self) < range * (input.aggression ?? 1));
  return near.sort((a, b) => flat(a, input.self) - flat(b, input.self))[0] ?? null;
}

/** CTF defender: an enemy we know of closing in on our flag (the nearest to it). */
function intruder(input: GoalInput, flag: Point): Point | null {
  const near = (input.known ?? []).filter((k) => flat(k, flag) < GUARD_RANGE);
  return near.sort((a, b) => flat(a, flag) - flat(b, flag))[0] ?? null;
}

/** Horde: the teammate on the floor this bot goes to get up: the nearest that no other teammate standing is nearer to */
export function rescueFor(input: GoalInput): BodyView | null {
  const { self, others, patrol } = input;
  if (input.mode !== 'hrd' || !self.team) return null;
  const mates = others.filter((o) => o.team === self.team && o.alive);
  const up = mates.filter((o) => !o.down);
  const down = mates.filter((o) => o.down).sort((a, b) => flat(a, self) - flat(b, self));
  for (const key of Object.keys(patrol.roles)) if (key.startsWith('revive:') && !down.some((d) => key === `revive:${d.id}`)) delete patrol.roles[key];
  return down.find((d) => holdsRole(input, `revive:${d.id}`, up, d, 1)) ?? null;
}

/** Where this bot should be heading right now. */
export function goalFor(input: GoalInput): Point {
  const { self, others, mode, ctf } = input;
  const mates = self.team ? others.filter((o) => o.team === self.team && !o.down) : [];
  if (mode === 'ctf' && ctf && self.team) return ctfGoal(input, mates, others, ctf);
  if (mode === 'snd' && input.snd && self.team) return sndGoal(input, mates, input.snd);
  if (mode === 'dom' && input.dom && self.team) return domGoal(input, mates, input.dom);
  if (mates.length) {
    const back = retreat(input, mates);
    if (back) return back;
  }
  const target = fight(input, HELP_RANGE);
  if (target) return follow(target);
  return patrolGoal(input, mates);
}

/**
 * CTF: the flags, not kills. Every bot has a job with a flag in it (carry, return, chase the thief,
 * escort, guard, attack); fights are what happens on the way. Nobody wanders off to a fight away from
 * its job or falls back to heal: an attacker low on health still goes for the flag.
 */
function ctfGoal(input: GoalInput, mates: readonly BodyView[], everyone: readonly BodyView[], ctf: CtfView): Point {
  const { self, patrol, now } = input;
  // Carrying their flag: home (and wait there for ours if it's away).
  if (self.carrying) return ctf.ownBase;
  // Our flag lying somewhere: the nearest of us goes to send it home.
  if (ctf.own.at === 'ground' && holdsRole(input, 'return', mates, ctf.own, 1)) return ctf.own;
  // Someone has our flag: the two nearest chase them.
  if (ctf.own.at === 'carried') {
    const carrier = everyone.find((o) => o.id === (ctf.own as { carrier: string }).carrier);
    if (carrier && holdsRole(input, 'chase', mates, carrier, 2)) return follow(carrier);
  }
  // A teammate has theirs: walk them home.
  if (ctf.enemy.at === 'carried') {
    const carrier = mates.find((o) => o.id === (ctf.enemy as { carrier: string }).carrier);
    if (carrier) return follow(carrier);
  }
  // One in three holds a spot in front of our flag, covering the way in; it goes for anyone closing in on the flag.
  const defenders = Math.floor((mates.filter((m) => m.alive).length + 1) / 3);
  if (holdsRole(input, 'defend', mates, ctf.ownBase, defenders)) {
    const close = intruder(input, ctf.ownBase);
    if (close) return follow(close);
    const toMiddle = Math.hypot(ctf.ownBase.x, ctf.ownBase.z) || 1;
    return { x: ctf.ownBase.x * (1 - DEFEND_OFFSET / toMiddle), y: ctf.ownBase.y, z: ctf.ownBase.z * (1 - DEFEND_OFFSET / toMiddle) };
  }
  // Everyone else attacks: straight for their flag.
  const flag = ctf.enemy.at === 'ground' ? ctf.enemy : ctf.enemyBase;
  // Their flag lying loose: a race, no waiting for company.
  if (ctf.enemy.at === 'ground') return flag;
  // Close to it with someone guarding it: take them out first, then grab it.
  const clear = clearFirst(input, ctf);
  if (clear) return clear;
  // Attackers go in pairs: gather at a rally point, push once a second one arrives (or after a short wait).
  if (flat(self, ctf.ownBase) < 10) {
    patrol.rallied = false;
    patrol.rallySince = null;
  }
  if (!patrol.rallied && mates.some((m) => m.alive)) {
    const rally = {
      x: ctf.ownBase.x + (ctf.enemyBase.x - ctf.ownBase.x) * RALLY_SHARE, y: ctf.ownBase.y,
      z: ctf.ownBase.z + (ctf.enemyBase.z - ctf.ownBase.z) * RALLY_SHARE,
    };
    if (flat(self, rally) > 6) return rally;
    patrol.rallySince ??= now;
    const buddy = mates.some((m) => m.alive && flat(m, self) < RALLY_BUDDY && flat(m, ctf.ownBase) > 10);
    if (!buddy && now - patrol.rallySince < RALLY_WAIT / (input.aggression ?? 1)) return rally;
    patrol.rallied = true;
  }
  return flag;
}

/** Domination: bots sent to the same zone stand this far apart round its middle (m): all of them inside it */
const ZONE_RING = 2;
/** At most this many go for one zone, while there's another to go for */
const ZONE_TEAM = 2;

/**
 * Domination: stand in zones. Those that aren't ours (or that someone's taking off us) are shared out, the
 * nearest first and two bots to each. With two or more held, whoever of the team is nearest to one of them
 * stays to guard it, and with all three the rest spread over them.
 */
function domGoal(input: GoalInput, mates: readonly BodyView[], zones: DomGoalView): Point {
  const { self } = input;
  const alive = mates.filter((m) => m.alive);
  const byNear = (list: DomGoalView) => [...list].sort((a, b) => flat(a, self) - flat(b, self));
  const mine = byNear(zones.filter((z) => z.owner === self.team));
  const wanted = byNear(zones.filter((z) => z.owner !== self.team || (z.by && z.by !== self.team)));
  const at = (z: Point) => ringSpot(z, self.id, alive.filter((m) => flat(m, z) < 6).map((m) => m.id), ZONE_RING);
  if (mine.length >= 2 && wanted.length && alive.length) {
    const reach = (p: Point) => Math.min(...mine.map((z) => flat(p, z)));
    if (!alive.some((m) => reach(m) < reach(self) || (reach(m) === reach(self) && m.id < self.id))) return at(mine[0]!);
  }
  if (wanted.length) {
    // The shortest walk first, until everyone has a zone or they're all full. (Ours counts as a little nearer: no dithering.)
    const roles = input.patrol.roles;
    const walks = [self, ...alive].flatMap((b) => wanted.map((z) => ({ b, z, d: flat(b, z) - (b === self && roles[`zone:${z.id}`] ? ROLE_SLACK : 0) })))
      .sort((a, b) => a.d - b.d || (a.b.id < b.b.id ? -1 : 1));
    const placed = new Set<string>();
    const sent = new Map<string, number>();
    let target = wanted[0]!;
    for (const { b, z } of walks) {
      if (placed.has(b.id) || (sent.get(z.id) ?? 0) >= ZONE_TEAM) continue;
      placed.add(b.id);
      sent.set(z.id, (sent.get(z.id) ?? 0) + 1);
      if (b === self) target = z;
    }
    for (const z of zones) roles[`zone:${z.id}`] = z === target;
    return at(target);
  }
  // All ours: one or more on each.
  const all = [self.id, ...alive.map((m) => m.id)].sort();
  return at(zones[all.indexOf(self.id) % zones.length]!);
}

/**
 * A CTF attacker near their flag while someone's guarding it: hold a spot short of the flag (fight from
 * there) until the guards are gone or it's waited long enough. Null: go for the flag.
 */
/** S&D defenders hold this far out from their site's centre, toward the middle of the map (m) */
const SITE_HOLD = 5;
/** A defending person this close to a site is taken to be holding it (m) */
const HUMAN_HOLDS = 15;

/**
 * The site this defending bot holds. Both sites are always covered: the living defending bots, in id order,
 * alternate between the sites nobody's holding (a person standing on one holds it, and bots take the
 * other), so two bots split, a third doubles up, and when a guard dies the rest spread back over both.
 * The id order keeps it from flipping back and forth as everyone moves.
 */
export function defendedSite(self: GoalInput['self'], mates: readonly BodyView[], sites: SndGoalView['sites']): 'a' | 'b' {
  const near = (b: BodyView, id: 'a' | 'b') => flat(b, sites[id]) < HUMAN_HOLDS;
  const held = new Set<'a' | 'b'>();
  for (const m of mates) {
    if (!m.alive || !m.human) continue;
    for (const id of ['a', 'b'] as const) if (near(m, id)) held.add(id);
  }
  const open = (['a', 'b'] as const).filter((id) => !held.has(id));
  const bots = [self.id, ...mates.filter((m) => m.alive && !m.human).map((m) => m.id)].sort();
  const rank = bots.indexOf(self.id);
  // A lone bot with both sites open: whichever is closer (the other can't be covered either way).
  if (open.length === 2 && bots.length === 1) return flat(self, sites.a) <= flat(self, sites.b) ? 'a' : 'b';
  // The open sites first, then any more bots spread over both again.
  if (rank < open.length) return open[rank]!;
  return (['a', 'b'] as const)[(rank - open.length) % 2]!;
}

/**
 * S&D: the bomb. Attackers take it to this round's site (the carrier plants, the rest go with it,
 * the nearest fetches it when it's dropped) and hold the site once it's planted. Defenders hold their
 * site, go for enemies they know are on it, and all converge on a planted bomb to defuse it.
 */
function sndGoal(input: GoalInput, mates: readonly BodyView[], snd: SndGoalView): Point {
  const { self } = input;
  const bomb = snd.bomb;
  const alive = mates.filter((m) => m.alive);
  if (snd.attacking) {
    const site = snd.sites[snd.target];
    if (snd.carrying) return site;
    // Planted: guard it, each from its own side.
    if (bomb?.at === 'planted') return ringSpot(bomb, self.id, alive.map((m) => m.id), GUARD_RING);
    if (bomb?.at === 'ground' && holdsRole(input, 'fetch', mates, bomb, 1)) return bomb;
    const target = fight(input, HELP_RANGE * 0.6);
    if (target && flat(target, site) < flat(self, site)) return follow(target);
    // Escorts take up places round the site, leaving its middle to the carrier.
    const carrier = bomb?.at === 'carried' ? bomb.carrier : null;
    return ringSpot(site, self.id, alive.filter((m) => m.id !== carrier).map((m) => m.id), ESCORT_RING);
  }
  if (bomb?.at === 'planted') {
    // The nearest defuses; the rest cover them from round it.
    if (holdsRole(input, 'defuse', mates, bomb, 1)) return bomb;
    return ringSpot(bomb, self.id, alive.map((m) => m.id), GUARD_RING);
  }
  const siteId = defendedSite(self, mates, snd.sites);
  const mine = snd.sites[siteId];
  const close = intruder(input, mine);
  if (close) return follow(close);
  const toMiddle = Math.hypot(mine.x, mine.z) || 1;
  const k = Math.min(1, SITE_HOLD / toMiddle);
  const hold = { x: mine.x * (1 - k), y: mine.y, z: mine.z * (1 - k) };
  // Bots holding the same site stand apart (each works out the others' sites the same way).
  const sharing = alive.filter((m) => !m.human && defendedSite(m, mates.filter((o) => o.id !== m.id).concat(asBody(self)), snd.sites) === siteId);
  return sharing.length ? ringSpot(hold, self.id, sharing.map((m) => m.id), HOLD_RING) : hold;
}

/** S&D: how far round a shared point bots stand apart: escorts round the site, guards round the bomb, two holding one site (m) */
const ESCORT_RING = 4;
const GUARD_RING = 5;
const HOLD_RING = 2.5;

/**
 * `self`'s own place on a circle round `center`, among everyone in `ids` sent there (in id order, so each
 * works out the same places): several bots sent to one point stand apart instead of on top of each other,
 * shoving and turning on the spot. A place in a wall is fine: the path leads to the nearest spot short of it.
 */
export function ringSpot(center: Point, self: string, ids: readonly string[], radius: number): Point {
  const all = [...new Set([self, ...ids])].sort();
  if (all.length < 2) return center;
  const a = (all.indexOf(self) / all.length) * Math.PI * 2 + 0.6;
  return { x: center.x + Math.cos(a) * radius, y: center.y, z: center.z + Math.sin(a) * radius };
}

/** The bot itself as one of the bodies defendedSite counts */
const asBody = (self: GoalInput['self']): BodyView =>
  ({ id: self.id, x: self.x, y: self.y, z: self.z, stance: 'stand', alive: true, hp: 1, maxHp: 1, team: self.team, carrying: false });

function clearFirst(input: GoalInput, ctf: CtfView): Point | null {
  const { self, patrol, now } = input;
  const base = ctf.enemyBase;
  const toFlag = flat(self, base);
  const guarded = (input.known ?? []).some((k) => flat(k, base) < GUARDED);
  if (!guarded || toFlag > CLEAR_FROM) {
    if (toFlag > CLEAR_FROM) patrol.clearingSince = null;
    return null;
  }
  patrol.clearingSince ??= now;
  if (now - patrol.clearingSince > CLEAR_WAIT / (input.aggression ?? 1)) return null;
  // Where we are if already that close, else STAGE short of it on our side.
  if (toFlag <= STAGE) return { x: self.x, y: self.y, z: self.z };
  const k = STAGE / toFlag;
  return { x: base.x + (self.x - base.x) * k, y: base.y, z: base.z + (self.z - base.z) * k };
}

/**
 * FFA / TDM: walk between likely meeting places, toward the enemy's side in team modes, keeping near
 * the rest of the team there (a few candidates, the one closest to the team wins).
 */
function patrolGoal({ self, patrolPoints, patrol, now, rand = Math.random }: GoalInput, mates: readonly BodyView[]): Point {
  const reached = patrol.target && flat(self, patrol.target) < PATROL_REACHED;
  if (!patrol.target || reached || now > patrol.until) {
    // Team modes: the enemy's half and the middle; FFA: anywhere but right here.
    const options = patrolPoints.filter((p) => (self.team ? p.team !== self.team : true) && flat(self, p) > 15);
    const list = options.length ? options : patrolPoints;
    const alive = mates.filter((m) => m.alive);
    let pick = list[Math.floor(rand() * list.length)];
    if (alive.length && list.length > 1) {
      const cx = alive.reduce((s, m) => s + m.x, 0) / alive.length;
      const cz = alive.reduce((s, m) => s + m.z, 0) / alive.length;
      const draws = Array.from({ length: 3 }, () => list[Math.floor(rand() * list.length)]!);
      pick = draws.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
    }
    patrol.target = pick ? { x: pick.x, y: pick.y, z: pick.z } : { x: 0, y: 0, z: 0 };
    patrol.until = now + PATROL_TIME;
  }
  return patrol.target!;
}

// ---------------------------------------------------------------- travelling

const E = OBS_LAYOUT.enemies;

/** Whether the bot knows of an enemy (sees one, remembers one, or was just shot): the policy's turn. */
export function enemyKnown(obs: Float32Array): boolean {
  return obs[E]! > 0.5 || obs[E + 4]! > 0 || obs[OBS_LAYOUT.hurt]! > 0;
}

/** Carrying the enemy flag (guns stowed) */
const carrying = (obs: Float32Array) => obs[OBS_LAYOUT.mode + 3]! > 0.5;

/** A known enemy further than this (m), out of sight and not shooting at the bot, is no fight yet */
const FAR_KNOWN = 25;

/**
 * Whether the objective layer drives this decision: nobody to fight, or carrying the flag (a carrier's
 * only weapon is the flag itself, so it runs for home and swings at whoever gets in its way). Holding a
 * spot, someone only heard or remembered far off counts as nobody: handed to the policy, a bot turned
 * round and round looking for them (S&D / CTF bots spent 5-9% of their time spinning on their spot).
 */
export function shouldTravel(obs: Float32Array): boolean {
  if (carrying(obs) || !enemyKnown(obs)) return true;
  const seen = obs[E]! > 0.5;
  const hurt = obs[OBS_LAYOUT.hurt]! > 0;
  // Only while holding a spot (on the move, a heard enemy is the policy's to approach with care: given to
  // the route instead, bots sprinted into fights and lost them).
  const holding = obs[OBS_LAYOUT.attack + 2]! < 0.02;
  return holding && !seen && !hurt && obs[E + 4]! > FAR_KNOWN / 60;
}

/**
 * CTF / S&D: run and gun until this close to the goal; an enemy this close stops the bot to fight (m). At 5 m
 * bots ran past people shooting at them and died in the middle of the map; at 20 they lived longer with no
 * fewer objectives (16 matches against the scripted bot: CTF K/D 0.77 → 0.87, S&D 0.63 → 0.83).
 */
const PUSH_GOAL = 3;
const PUSH_ENEMY = 20;
/** Anyone this close stops a push, seen or not (m) */
const PUSH_CLOSE = 5;

/**
 * CTF / S&D: the objective comes first. Anywhere short of the goal, the bot keeps moving along the route
 * while the policy aims and shoots; it stands and fights someone close (PUSH_ENEMY), or once it's there
 * (a defender at its spot). Left to the policy everywhere, bots stop to trade shots and never score.
 */
export function shouldPush(obs: Float32Array): boolean {
  if (obs[OBS_LAYOUT.attack + 2]! <= PUSH_GOAL / 60) return false;
  // (No enemy in the list, e.g. only just shot from somewhere unseen: nobody close.)
  const nearest = obs[E + 4]! || 1;
  // Someone right here, seen or not: fight. Further off, only someone in sight is worth stopping for: on
  // maze maps someone heard or remembered behind a wall was nearly always that close, and attackers
  // stopped for them over and over, never reaching the flag.
  if (nearest < PUSH_CLOSE / 60) return false;
  return !(obs[E]! > 0.5 && nearest < PUSH_ENEMY / 60);
}

/** Pushing, sprint unless someone in view is closer than this (m): then walk, for a steadier aim */
const PUSH_WALK = 20;

/** The policy's aim and trigger, the route's feet: sprinting, unless someone in view is close enough to shoot it out with. */
export function pushAction(fight: BotAction, obs: Float32Array, way: Walk | null = null): BotAction {
  const walk = travelAction(obs, way);
  const close = obs[E]! > 0.5 && obs[E + 4]! < PUSH_WALK / 60;
  return { ...fight, move: walk.move, sprint: walk.sprint && !close, jump: walk.jump, crouch: false };
}

/**
 * Turn (as an aim action) to watch while holding a spot: toward an enemy it knows of (seen a moment ago,
 * heard), else the most open way round it by its wall probes, where anyone would come from. None once facing it.
 */
function watchTurn(obs: Float32Array): number {
  let turn: number;
  if (obs[E + 4]! > 0) {
    // The enemy's bearing (yaw error, as a fraction of π: positive is to the left, a positive turn).
    turn = obs[E + 5]! * Math.PI;
  } else {
    const P = OBS_LAYOUT.probes;
    const count = OBS_LAYOUT.attack - P;
    let best = 0;
    for (let p = 1; p < count; p++) if (obs[P + p]! > obs[P + best]! + 0.05) best = p;
    // Probe p looks p eighths of a turn clockwise (to the right) of straight ahead: turning right is negative.
    const a = -(best / count) * Math.PI * 2;
    turn = Math.atan2(Math.sin(a), Math.cos(a));
  }
  // Unhurried (about 1.5 rad/s): a look round, not a snap.
  return Math.abs(turn) < 0.4 ? 0 : Math.max(-1, Math.min(1, turn / MAX_TURN.yaw)) * 0.25;
}

/** The 8-way move closest to a direction (right, forward) in the bot's frame */
function moveToward(right: number, forward: number): number {
  if (Math.hypot(right, forward) < 1e-3) return 0;
  const i = Math.round(Math.atan2(right, forward) / (Math.PI / 4));
  return (((i % 8) + 8) % 8) + 1;
}

/**
 * Walk to the goal along the path: face where the path goes, sprint when it's straight ahead, hop when a
 * wall is right in front. Only fires (swings) as a flag carrier. `way` is which way to walk (the clear
 * straight way along the path: see Waypoint.walkX); without it, toward the observation's waypoint.
 */
export function travelAction(obs: Float32Array, way: Walk | null = null): BotAction {
  const nav = OBS_LAYOUT.attack;
  const right = way ? way[0] : obs[nav]!;
  const forward = way ? way[1] : obs[nav + 1]!;
  const dist = obs[nav + 2]!;
  // At the goal (holding a site, waiting at home): stand still and watch the most open way, where anyone
  // would come from (the brain's glances look about now and then). Turning on the spot for as long as it
  // waited looked like a bot doing nothing, and two sent to one spot spun round each other.
  if (dist < 0.02 || Math.hypot(right, forward) < 0.1) {
    return { move: 0, sprint: false, jump: false, crouch: false, fire: false, aimYaw: watchTurn(obs), aimPitch: -obs[OBS_LAYOUT.self + 7]! * 0.5 };
  }
  const angle = Math.atan2(right, forward);
  // A carrier clubs anyone right in front of it (the flag reaches 2.4 m; distances are in sixtieths).
  const swing = carrying(obs) && obs[E]! > 0.5 && obs[E + 4]! < 2.4 / 60 && Math.abs(obs[E + 5]! * Math.PI) < 0.5;
  return {
    move: moveToward(right, forward),
    sprint: Math.abs(angle) < 0.5,
    jump: obs[OBS_LAYOUT.probes]! < 0.04,
    crouch: false,
    fire: swing,
    // Turning right is a negative yaw change.
    aimYaw: Math.max(-1, Math.min(1, -angle / MAX_TURN.yaw)),
    aimPitch: -obs[OBS_LAYOUT.self + 7]! * 0.5,
  };
}

/** Asked to walk but this far or less over STUCK_TIME: stuck (m, s) */
const STUCK_DIST = 0.4;
const STUCK_TIME = 1;
const ESCAPE_TIME = 0.8;

/**
 * Getting unstuck while walking a route: the walk grid is a little more generous than the real
 * collision shapes, so a bot can wedge itself into a gap it can't fit through. When it's been trying to
 * move without getting anywhere, it sidesteps and hops (alternating sides) for a moment, then carries on.
 */
export class Unstuck {
  private anchor: { x: number; z: number; t: number } | null = null;
  private escapeUntil = -Infinity;
  private side = 1;

  /** `walk` as decided for a bot at (x, z) at time `now` (s); maybe replaced by an escape. */
  act(walk: BotAction, x: number, z: number, now: number): BotAction {
    if (now < this.escapeUntil) {
      return { ...walk, move: this.side > 0 ? 3 : 7, sprint: false, jump: true, aimYaw: this.side * 0.4 };
    }
    if (walk.move === 0) {
      this.anchor = null;
      return walk;
    }
    if (!this.anchor || Math.hypot(x - this.anchor.x, z - this.anchor.z) > STUCK_DIST) {
      this.anchor = { x, z, t: now };
      return walk;
    }
    if (now - this.anchor.t < STUCK_TIME) return walk;
    // Stuck: sidestep and hop the other way from last time.
    this.side = -this.side;
    this.escapeUntil = now + ESCAPE_TIME;
    this.anchor = null;
    return this.act(walk, x, z, now);
  }

  reset(): void {
    this.anchor = null;
    this.escapeUntil = -Infinity;
  }
}
