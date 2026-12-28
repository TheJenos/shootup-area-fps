import type { ModeRules } from './game/rules';
import type { MapSize, MapSpec } from './game/mapgen/spec';

/** A player's record at rooms/{code}/players/{id}. */
export interface PlayerState {
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  /** Shield ability active (shown as a bubble to others) */
  shield?: boolean;
  /** Cloak ability active: others see only a faint shimmer (teammates a ghost) */
  cloak?: boolean;
  /** Crouching or sliding; missing means standing */
  stance?: Stance;
  /** The gun in hand (others see it); missing means the rifle */
  gun?: GunKind;
  /** Aiming down sights (others see the gun raised to the eye) */
  aim?: boolean;
  /** Reloading (others see the hand go to the magazine) */
  rl?: boolean;
  /** Counts up on every throw, so others play the throw animation */
  th?: number;
  /**
   * When this pose was taken (server ms), sent with every change of it. Others draw the player a
   * little behind this clock, between the poses either side of that moment (see game/poseBuffer.ts).
   */
  t?: number;
  /** Just respawned and not yet shooting: can't be hurt (others see a shimmer) */
  inv?: boolean;
  /**
   * The ability slots, for whoever is watching through our eyes: "type:usesLeft" per slot, empty for an
   * empty slot, joined with commas (e.g. "medkit:2,,shield:1"). Sent when they change.
   */
  ab?: string;
  /** The held gun's rounds, "magazine/reserve" ("23/90"; "23/" when the reserve is endless), for whoever watches */
  am?: string;
  /** Horde: on the floor, and dead at this time (server ms) unless a teammate gets us up (see game/downed.ts) */
  down?: number;
  /** Horde: who we're getting back on their feet right now */
  rev?: string;
  /** Watching rather than playing: no body, no hitboxes, not in the standings */
  spec?: boolean;
  /** A bot, played by the room owner's client */
  bot?: boolean;
  /** One of Horde's zombies: a bot the game brings on, not a player (left out of the standings and the lobby) */
  npc?: boolean;
  /** Horde's zombies: which kind, and how many times over its health it takes to kill (missing: once) */
  kind?: ZombieKind;
  tough?: number;
  /** Their level, and what they wear ("pattern.finish.helmet": see game/looks.ts); bots have neither */
  lv?: number;
  /** Their Discord picture, when playing from Discord (discord/avatar.ts) */
  av?: string;
  look?: string;
  /** Team in TDM / CTF; absent in free-for-all */
  team?: Team;
  /** Match stats, reported by each player about themselves */
  damage?: number;
  shots?: number;
  hits?: number;
  headshots?: number;
  streak?: number;
  best?: number;
  /** Flags captured (CTF), or bombs planted and defused (Search & Destroy) */
  captures?: number;
  /** Round trip to the Firebase server in ms, measured by this player */
  ping?: number;
  /** This player's best highlight of the round, used to pick the MVP; null clears it */
  moment?: Moment | null;
}

/** A highlight, e.g. a triple kill. Times are server ms. */
export interface Moment {
  score: number;
  title: string;
  start: number;
  end: number;
}

/** The round's MVP, decided by whoever ended the round so everyone shows the same one. */
export interface MvpInfo {
  id: string;
  name: string;
  color: string;
  team?: Team;
  title: string;
  /** The highlight to replay (server ms); 0 when there's nothing to replay */
  start: number;
  end: number;
  kills: number;
  deaths: number;
  captures: number;
  damage: number;
}

export interface RoundEnd {
  /** A player id (FFA), a team, or 'draw' */
  winner: string;
  name: string;
  /** Missing on rounds ended before time limits existed */
  reason?: 'time' | 'score';
  /** When the round ended (server ms) */
  at?: number;
  /** The map for the next round (same size and generator version as this one) */
  nextSeed?: string;
  /** The maps to vote between, and who voted for which (an index); `nextSeed` is the leader (see game/vote.ts) */
  choices?: string[];
  votes?: Record<string, number>;
  mvp?: MvpInfo;
}

export type PlayerStats = Required<Pick<PlayerState, 'damage' | 'shots' | 'hits' | 'headshots' | 'streak' | 'best' | 'captures'>>;

export type Stance = 'stand' | 'crouch' | 'slide';

export type Pose = Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'stance' | 'aim' | 'rl' | 'th' | 'am'>;

export type Vec3Tuple = [number, number, number];

export interface ShotEvent {
  type: 'shot';
  /** Muzzle position */
  o: Vec3Tuple;
  /** Where the bullet stopped (the first pellet, for shotguns) */
  e: Vec3Tuple;
  /** Id of the player that was hit, if any */
  hit?: string | null;
  dmg?: number;
  head?: boolean;
  /** Gun that fired; missing means the rifle */
  w?: GunKind;
  /** Shotgun: where the other pellets stopped (for tracers) */
  ends?: Vec3Tuple[];
  /** Shotgun: total damage dealt to each player hit, replacing hit/dmg */
  hits?: Record<string, number>;
  /** Fired by the sender's turret with this id (the turret aims at `e`; damage counts as the turret's) */
  tur?: string;
  /** Damage done to barriers and turrets, by their id */
  dep?: Record<string, number>;
}

/** Guns a player can hold. The rifle is always carried; the others are picked up on the map. */
export type GunKind = 'rifle' | 'shotgun' | 'sniper' | 'deagle';

/**
 * What can kill: a gun, the knife, a grenade, the enemy flag swung as a club (CTF carriers), the bomb going off (S&D)
 * or a zombie's claws (Infection)
 */
export type WeaponKind = GunKind | 'knife' | 'grenade' | 'flag' | 'molotov' | 'turret' | 'mine' | 'bomb' | 'claw' | 'acid';

/** Horde's zombies (see game/zombies.ts for how they differ) */
export type ZombieKind = 'walker' | 'runner' | 'brute' | 'spitter' | 'boss';

export interface KillEvent {
  type: 'kill';
  killer: string;
  victim: string;
  head: boolean;
  weapon?: WeaponKind;
}

/** A grenade was thrown; every client simulates the same arc from `o` and `v`. */
export interface GrenadeEvent {
  type: 'grenade';
  id: string;
  o: Vec3Tuple;
  v: Vec3Tuple;
}

/** A flag carrier swung the flag, someone slashed with the knife or a zombie clawed (`w`); `hit` took `dmg` (melee range only). */
export interface MeleeEvent {
  type: 'melee';
  /** Set for the knife and for claws (missing: the flag) */
  w?: 'knife' | 'claw';
  /** Where the swing came from (the swinger's eyes) */
  o: Vec3Tuple;
  hit: string | null;
  dmg: number;
  head: boolean;
}

/** A smoke canister was thrown; it bursts where the same arc lands. */
export interface SmokeEvent {
  type: 'smoke';
  id: string;
  o: Vec3Tuple;
  v: Vec3Tuple;
}

/** A barrier was deployed at (x, y, z), spanning `axis`, until server ms `until`. */
/**
 * A deployed barrier, at rooms/{code}/deployables/{id}: a record rather than an event, so someone who
 * joins while it stands sees it too. Its owner's client removes it when it expires or breaks.
 */
export interface DeployableRecord {
  kind: 'wall';
  owner: string;
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  /** When it comes down (server ms) */
  until: number;
  /** Owner's colour */
  c: string;
}

/** The thrower's grenade exploded at `p`, dealing `hits[playerId]` damage. */
export interface BlastEvent {
  type: 'blast';
  id: string;
  p: Vec3Tuple;
  hits?: Record<string, number>;
  /** Set when a land mine (with this id) went off instead of a grenade */
  mine?: boolean;
  /** Damage done to barriers and turrets, by their id */
  dep?: Record<string, number>;
}

/** A molotov or flashbang was thrown (or a zombie spat); every client simulates the arc and sets it off where it lands. */
export interface ThrownEvent {
  type: 'molotov' | 'flash' | 'spit';
  id: string;
  o: Vec3Tuple;
  v: Vec3Tuple;
}

/** A turret was deployed at (x, y, z) until server ms `until`. Its owner's client aims and fires it. */
export interface TurretEvent {
  type: 'turret';
  id: string;
  x: number;
  y: number;
  z: number;
  /** Which way it starts facing */
  yaw: number;
  until: number;
  /** Owner's colour */
  c: string;
}

/** A land mine was put down at (x, y, z); it's live until server ms `until`. Its owner's client sets it off. */
export interface MineEvent {
  type: 'mine';
  id: string;
  x: number;
  y: number;
  z: number;
  until: number;
}

/** A scan pulse went out from `p` with radius `r`: enemies inside it are shown through walls. */
export interface ScanEvent {
  type: 'scan';
  p: Vec3Tuple;
  r: number;
}

/** What a ping points at: a spot, an enemy or something to pick up */
export type PingKind = 'go' | 'enemy' | 'item';

/** Someone marked `p` for their team (everyone gets it; only teammates show it). */
export interface PingEvent {
  type: 'ping';
  p: Vec3Tuple;
  k: PingKind;
  /** What's lying there (`item`) */
  item?: PickupType;
  /** Who it is (`enemy`): teammate bots go looking for them */
  who?: string;
}

/** A gesture everyone sees (see game/emotes.ts) */
export type EmoteKind = 'wave' | 'cheer' | 'point' | 'salute';
export interface EmoteEvent {
  type: 'emote';
  k: EmoteKind;
}

/** Horde: a teammate on the floor was helped up (their own client puts them back on their feet) */
export interface ReviveEvent {
  type: 'revive';
  who: string;
}

export type OutgoingEvent =
  | PingEvent | EmoteEvent | ReviveEvent | ShotEvent | KillEvent | GrenadeEvent | BlastEvent | SmokeEvent | MeleeEvent | ThrownEvent | TurretEvent | ScanEvent | MineEvent;

/** An event as stored in the database, stamped by the sender. */
export type GameEvent = OutgoingEvent & { from: string; t: number };

/** A room as shown in the lobby list. */
export interface RoomSummary {
  code: string;
  name: string;
  mode: GameMode;
  /** The room's mode rules (prebuilt or custom) */
  rules: ModeRules;
  /** The map (see game/mapgen) */
  map: MapSpec;
  host: string;
  players: string[];
}

export interface LobbyRecord {
  name: string;
  /** Base mode. Older rooms may hold a legacy name ('sniper', 'gungame', …) mapped to a preset. */
  mode?: string;
  /** The mode's rules (see game/rules.ts); missing on rooms made before custom modes */
  rules?: ModeRules;
  /** Map seed; missing on rooms made before seeds existed, which use the classic map */
  seed?: string;
  /** Map size; missing on rooms made before sizes existed (medium) */
  size?: MapSize;
  /** Map generator version (GENERATOR_VERSION); missing on rooms made before versions existed (1) */
  gen?: number;
  /** The map's halves are designed separately (every mode but CTF; see MapSpec.asym); missing: symmetric */
  asym?: boolean;
  host: string;
  /** The room owner's player id; missing on rooms made before owners existed */
  hostId?: string;
  createdAt: number;
  members?: Record<string, string>;
  /** The room's bots, kept by its owner (see game/bot/roster.ts) */
  bots?: Record<string, { base: string; skill: 'easy' | 'normal' | 'hard' | 'expert'; team?: Team | null; at: number }>;
}

/** Base mode types; prebuilt and custom modes are rule sets on top (see game/rules.ts). */
export type GameMode = 'ffa' | 'tdm' | 'ctf' | 'snd' | 'inf' | 'hrd' | 'dom';

/** Domination: the zones, and each one's record (see game/domination.ts) */
export type ZoneId = 'a' | 'b' | 'c';
export interface DomZone {
  /** Whose it is (missing: nobody's yet) */
  owner?: Team;
  /** Who's taking it, how far they'd got at `t` (0..1), and how fast it goes from there (1: one player's pace; below 0: running down) */
  by?: Team;
  p?: number;
  rate?: number;
  /** Server ms of the last change */
  t: number;
}
export interface DomRecord {
  zones: Record<ZoneId, DomZone>;
  /** Server ms the zones were last paid for */
  paid: number;
}

export type Team = 'red' | 'blue';

/**
 * A team's flag at rooms/{code}/game/flags/{team}. Absent means it's at its base;
 * `by` means someone is carrying it; `x`/`z` means it's lying where its carrier died.
 */
export interface FlagRecord {
  by?: string;
  x?: number;
  y?: number;
  z?: number;
  /** When it was dropped (server ms), so it's sent home on time whoever referees */
  at?: number;
}

/** A bomb site in Search & Destroy */
export type SiteId = 'a' | 'b';

/**
 * The bomb (Search & Destroy). `by`: someone is carrying it; `site` + `plantedAt`: it's ticking there;
 * otherwise `x`/`y`/`z` is where it lies.
 */
export interface BombRecord {
  by?: string;
  x?: number;
  y?: number;
  z?: number;
  site?: SiteId;
  /** When it was planted (server ms), and by whom */
  plantedAt?: number;
  planter?: string;
}

/**
 * Search & Destroy: one match is a series of short rounds without respawns. The attackers win a round by
 * blowing up a bomb site (or wiping out the defenders); the defenders by stopping that. At game/snd.
 */
export interface SndRecord {
  /** This round's number in the match, from 0 */
  n: number;
  /** The attacking team this round */
  atk: Team;
  /** When the fighting starts (server ms); before that everyone is held at their spawn */
  at: number;
  bomb: BombRecord;
  /** Set once the round is decided; the next starts a few seconds later */
  over?: { winner: Team; why: 'elim' | 'bomb' | 'defuse' | 'time'; at: number; x?: number; y?: number; z?: number };
}

/**
 * Infection: who was picked to turn first this round (`alpha`, by id) and when (server ms). Missing until the
 * head start is over. Who's a zombie after that is each player's own record (team), as teams always are.
 * At game/inf.
 */
export interface InfRecord {
  alpha: Record<string, true>;
  t: number;
}

/**
 * Horde: the wave being fought (from 1), when it starts (server ms: the break before it until then) and how
 * many of its zombies are still to be killed (spawned or not). At game/horde; missing before wave 1 is set up.
 */
export interface HordeRecord {
  wave: number;
  at: number;
  left: number;
  /** This wave's boss is dead (waves without one never say) */
  boss?: boolean;
  /** Who's ready for the wave to start early (during the break) */
  ready?: Record<string, true>;
}

/** Round state at rooms/{code}/game, changed only through transactions. */
export interface GameRecord {
  /** Increments every time a new round starts */
  round: number;
  /** This round's map; changes every round */
  seed?: string;
  /** Map size and generator version, fixed for the room (see LobbyRecord) */
  size?: MapSize;
  gen?: number;
  /** This round's map is asymmetric (it follows the mode: see MapSpec.asym) */
  asym?: boolean;
  /** Fingerprint of this round's map as the first client built it, to catch clients that differ */
  mapHash?: number;
  /** When this round started (server ms), for the time limit */
  startedAt?: number;
  /** Set at the time or score limit; results, the MVP replay, then the next round follow */
  ended?: RoundEnd;
  /** Tied when the clock ran out: the round goes on until this (server ms), and the next point wins */
  overtime?: number;
  /** Team modes: kills (TDM), captures (CTF) or rounds won (S&D) */
  score?: Partial<Record<Team, number>>;
  flags?: Partial<Record<Team, FlagRecord>>;
  /** Search & Destroy's round; missing until the first one is set up */
  snd?: SndRecord;
  /** Infection: the first zombies; missing until they're picked */
  inf?: InfRecord;
  /** Horde: the waves; missing until the first is set up */
  horde?: HordeRecord;
  /** Domination: the zones; missing until the referee sets them up */
  dom?: DomRecord;
  /** Horde: the furthest wave this room has reached, kept from round to round */
  hordeBest?: number;
  /**
   * Someone is alone in the room: the round doesn't count until they have company (see game/warmup.ts).
   * `false` switches warm-ups off for the room.
   */
  warm?: boolean;
  /** The mode rules, once the owner has changed them mid-room; missing means the lobby's */
  rules?: ModeRules;
}

/** A GameRecord with the parts Firebase may leave out filled in. */
export type GameState = GameRecord & Required<Pick<GameRecord, 'score' | 'flags'>>;

export type AbilityType =
  | 'medkit' | 'shield' | 'speed' | 'dash' | 'grenade' | 'smoke' | 'wall' | 'cloak'
  | 'scan' | 'molotov' | 'flash' | 'turret' | 'lifesteal' | 'mine';

/** Things lying on the map: abilities, guns and ammo boxes */
export type PickupType = AbilityType | Exclude<GunKind, 'rifle'> | 'ammo';

/** An ability, a gun or an ammo box lying on the map at rooms/{code}/pickups/{id}. */
export interface PickupRecord {
  type: PickupType;
  x: number;
  z: number;
  /**
   * What's left in a dropped item: uses for abilities, rounds for guns. Fresh pickups have the
   * full amount.
   */
  uses?: number;
}
