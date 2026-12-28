import * as THREE from 'three';
import { buildWorld, type World } from './world';
import type { Ramp } from './ramps';
import { loadPhysics, PhysicsWorld, setActivePhysics } from './physics';
import { DebrisField, LOOSE_PROPS } from './debris';
import { asymFor, generateMap, specForMode, isPlayableSpec, mapName, normalizeSeed, randomSeed, sameMap, CLASSIC_SEED, GENERATOR_VERSION, type MapData, type MapSpec } from './mapgen';
import { prefetchMap } from './mapgen/client';
import { roomMap } from '../net/network';
import { LocalPlayer } from './player';
import { EYE_HEIGHT } from './playerDims';
import { RemotePlayer, setHeadSize, type HitboxData } from './remotePlayer';
import { loadCharacter, type CharacterAsset } from './character';
import { Weapon, Effects } from './weapon';
import {
  HudStore, type DamageIndicator, type HudState, type MapVoteView, type MatchEnd, type MyMatch, type ScoreRow, type WatchedView,
} from './hudStore';
import {
  ABILITIES, ABILITY_TYPES, Inventory, CLOAK_DURATION, DASH_SPEED, FIRE_DAMAGE, FIRE_TICK, FLASH_MAX,
  FLASH_RANGE, GRENADE_DAMAGE, GRENADE_RADIUS, LIFESTEAL_DURATION, LIFESTEAL_FRACTION, MEDKIT_HEAL, SCAN_DURATION,
  MINE_DAMAGE, MINE_DURATION, MINE_MAX, MINE_RADIUS, MINE_TRIGGER, SCAN_RADIUS, SHIELD_AMOUNT, SHIELD_DURATION, SPEED_DURATION, SPEED_MULTIPLIER, TURRET_DAMAGE, TURRET_DURATION,
  TURRET_INTERVAL, TURRET_RANGE,
} from './abilities';
import { FireField, MineField, ScanPulses, TurretField, type Mine, type Turret } from './fieldfx';
import { MAX_AMMO_PICKUPS, MAX_GUN_PICKUPS, MAX_PICKUPS, PickupField, kindOf, type PickupKind } from './pickups';
import { SmokeField, WALL_DISTANCE, WALL_DURATION, WallField, type WallAxis } from './deployables';
import { GUNS, PICKUP_GUNS, isPickupGun, loadGunModels, maxShotDamage, shotDamage } from './guns';
import { loadFpArms } from './fpArms';
import { loadPropModels } from './props';
import { loadModels } from './modelFiles';
import { GrenadeFx, setThrowGravity, simulateGrenade, THROW_LIFT, THROW_SPEED } from './grenades';
import { HordeShop } from './hordeShop';
import type { ShopItemId } from './shop';
import { clearSession, rememberSession, resumeSession, type SessionRecord } from './session';
import { Minimap, type MinimapMarker } from './minimap';
import { ObjectiveMarkers, type Objective } from './objectiveMarkers';
import { shownColor } from './palette';
import { BUZZ, buzz, keepScreenOn } from './phone';
import { PadInput, buttonName, fireName, inputName, padState, slowdown } from './gamepad';
import { Pinger } from './pinger';
import { REVIVE_HEALTH, goesDown, isDown, isUp } from './downed';
import { Zones, type ZoneApi } from './zones';
import { EMOTES, EMOTE_EVERY, EMOTE_MAX_SPEED, EmoteWheel, emoteOf } from './emotes';
import { Revival, type FinalBlow, type Friend } from './revival';
import { PING_RANGE, itemOnRay } from './pings';
import { castVote, leading, mapChoices, tally } from './vote';
import { WARM_START, WarmUp, canWarmUp } from './warmup';
import { FlagField, placementOf, type FlagPlacement } from './flags';
import { BombField } from './bombsites';
import {
  BOMB_BLAST_RADIUS, BOMB_PICKUP_RADIUS, CHANNEL_SLIP, DEFUSE_RADIUS, DEFUSE_TIME, PLANT_TIME, ROUND_END_TIME, SITE_NAME,
  attackersFor, bombHome, canJoin, bombPlacement, bombSites, decide, newRound as newSndRound, phaseOf, pickCarrier, secondsLeft, sidesSwapped, siteAt,
  SITE_IDS, BOMB_TIME, type Headcount, type Point,
} from './snd';
import {
  CLOCK_WARNING, FLAG_BASES, setFlagBases, FLAG_RADIUS, FLAG_RETURN_TIME, GUN_GAME_LADDER, KNIFE_COOLDOWN, KNIFE_DAMAGE, KNIFE_RANGE,
  MELEE_COOLDOWN, MELEE_DAMAGE, MELEE_HEAD_DAMAGE,
  MELEE_RANGE, MODES, MVP_TIME, RESULTS_TIME, TEAMS, TEAM_INFO, gunGameGun, otherTeam, teamInfo, teamSpawns, zombieMode,
} from './modes';
import {
  BREAK, READY_IN, breakCut, newWave, phaseOf as hordePhaseOf, refereeCall as hordeRefereeCall, zombieHp, type Survivors,
} from './horde';
import {
  SURVIVORS, ZOMBIES, alphaCount, deathInfects, infectAt, isAlpha, phaseOf as infPhaseOf, pickAlphas, refereeCall, timeUpWinner, type InfCount,
} from './infection';
import { CLAW_COOLDOWN, CLAW_DAMAGE, CLAW_RANGE, GROWL_INTERVAL, ZOMBIE_COLOR, ZOMBIE_SPEED, zombieHealth, ACID_DAMAGE, ZOMBIE_KINDS } from './zombies';
import { MomentTracker } from './moments';
import { pickRespawn, roundSpawn, spawnSalt } from './spawnPlan';
import { ReplayDirector, ReplayRecorder, StandIns } from './replay';
import { RoomConnection, isBotId, randomId } from '../net/network';
import { BotHost, type BotThrow } from './bot/botHost';
import { MAX_BOTS, botName, newSlotId, pickBase, rosterEntries, type BotRoster, type BotSlot } from './bot/roster';
import type { BotSkill } from './bot/brain';
import { RemoteBodies, type BodyPose } from './bodies';
import { hitPlayer, scatter } from './bot/hitscan';
import { recordRound, scoreOf } from '../net/leaderboard';
import { Career } from './career';
import { lookKey } from './looks';
import { baseRules, goalOf, loadoutGuns, normalizeRules, rouletteGun, sameRules, type ModeRules } from './rules';
import * as sfx from './audio';
import { actionFor, settings, type Action, type Quality } from './settings';
import { IN_DISCORD } from '../discord/patch';
import { enterFullscreen, keyboardLock, keysToLock } from './fullscreen';
import { setDiscordActivity } from '../discord/discord';
import { TOUCH } from './device';
import { StepTracker, type StepEvent } from './footsteps';
import { hints, type HintId } from './hints';
import { PERF_DEBUG, perfStats } from './perfStats';
import { PostPipeline, gameFx, levelOf, viewFx } from './gfx';
import { DynamicResolution } from './dynamicResolution';
import type {
  AbilityType, BombRecord, DeployableRecord, GameEvent, GameMode, GameState, GunKind, HordeRecord, InfRecord, MvpInfo, PickupRecord, PingEvent, PlayerState, PlayerStats,
  Pose, SiteId, SndRecord, Team, Vec3Tuple, WeaponKind, EmoteKind } from '../types';

const SEND_INTERVAL = 1 / 15;
/** How often the frame loop rebuilds the score bar's view (ms) */
const SCORE_REFRESH_MS = 100;
/** An empty list to hand out instead of making one */
const NONE: readonly never[] = [];
/** Even when nothing changed, the whole pose is resent this often (s) */
const HEARTBEAT = 5;
/** Events older than this (server ms) are ignored on arrival and swept up at round start */
const STALE_EVENT_MS = 10_000;
/** Stats change on every shot; they're sent at most this often (s), and right away once the round is over */
const STATS_INTERVAL = 1;
/** Most damage one hit of each kind can deal; anything above that from another client is clamped. */
const maxDamage = (weapon: WeaponKind) =>
  (weapon === 'bomb' ? 1000 : weapon === 'grenade' ? GRENADE_DAMAGE : weapon === 'mine' ? MINE_DAMAGE : weapon === 'flag' ? MELEE_HEAD_DAMAGE : weapon === 'knife' ? KNIFE_DAMAGE : weapon === 'molotov' ? FIRE_DAMAGE
    : weapon === 'turret' ? TURRET_DAMAGE : weapon === 'claw' ? CLAW_DAMAGE : weapon === 'acid' ? ACID_DAMAGE : maxShotDamage(weapon));
/** One entry of the room's bot list, as the owner's panel shows it */
export interface BotRow {
  slot: string;
  /** "Kai [Hard]", and its parts */
  name: string;
  base: string;
  skill: BotSkill;
  /** The team it's set to (null: whichever side needs it) */
  team: Team | null;
  /** In the game right now, on this team, with this score */
  playing: boolean;
  actualTeam: Team | null;
  kills: number;
  deaths: number;
}

/** Who places or throws something: us, or a bot we play (whose events go out under its id) */
interface Actor {
  id: string;
  pos: THREE.Vector3;
  yaw: number;
  onGround: boolean;
  color: string;
}

/** Someone a turret, mine or grenade of `owner` can hurt */
interface Target {
  id: string;
  /** Their model, or null for ourselves (we have no hitboxes) */
  remote: RemotePlayer | null;
  pos: THREE.Vector3;
  chestY: number;
  cloaked: boolean;
}

/** A spawn point counts as taken while someone stands this close to it (m) */
const SPAWN_CLEARANCE = 1.2;
/** Dropped items land this far in front of the player */
const DROP_DISTANCE = 1.6;
/** A turret or barrier can't go where the ground under it rises and falls more than this (m) */
const DEPLOY_MAX_SLOPE = 0.6;
const ABILITY_ACTIONS: Action[] = ['ability1', 'ability2', 'ability3'];
const UNKNOWN_PLAYER = { name: '?', color: '#888888' };
/** Kill cam: how much before the kill it shows, and after (ms) */
const KILLCAM_BEFORE = 3_500;
/** Replay stand-ins made up front, so the first kill cam doesn't clone a character per player */
const STAND_INS = 4;
const KILLCAM_AFTER = 1_000;
const EMPTY_STATS: PlayerStats = { damage: 0, shots: 0, hits: 0, headshots: 0, streak: 0, best: 0, captures: 0 };
const EMPTY_MY_MATCH: MyMatch = { pickups: 0, abilitiesUsed: 0, dropped: 0 };
/** Before trusting that a flag carrier has left, give the player list time to load */
const REFEREE_GRACE_MS = 3_000;
/** Walls between us and a sound are looked for this far above where it is (m): not the floor it's on */
const SOUND_LIFT = 0.6;
/** Other players' footsteps can't be heard further away than this (m) */
const STEP_HEARING_RANGE = 35;
/** How often we measure our ping (s). Each measurement is a write every other player receives. */
const PING_INTERVAL = 5;
/** How long a damage direction arc stays fully visible, then how long it takes to fade (s) */
const INDICATOR_HOLD = 0.6;
const INDICATOR_FADE = 1;
/** How often we record our own pose for the MVP replay (s) */
const RECORD_INTERVAL = 0.1;
/** Fraction of full health a kill gives back */
const KILL_HEAL = 0.5;
/** How long after spawning we can't be hurt, unless we attack first (ms) */
const SPAWN_PROTECT_MS = 1_500;
/** Scratch for an objective's position */
const _objective = new THREE.Vector3();
/**
 * Where an automatic's kick goes sideways, shot by shot through a burst (as a share of the kick up):
 * a slow sway right then left, so a long burst can be learned and pulled against.
 */
const RECOIL_PATTERN = [0, 0.3, 0.6, 0.8, 0.6, 0.3, 0, -0.3, -0.6, -0.8, -0.6, -0.3];
/** No shooting this long into a slide (s) */
const SLIDE_FIRE_DELAY = 0.2;
/** A round level at the buzzer goes on this much longer, next point wins (ms) */
const OVERTIME_MS = 2 * 60_000;
/** A spawn an enemy can see counts this much (m) nearer to them; beyond this range nobody is looking */
const SPAWN_SEEN_PENALTY = 30;
const SPAWN_SEEN_RANGE = 70;
const _sightA = new THREE.Vector3();
const _sightB = new THREE.Vector3();
const _spawnEye = new THREE.Vector3();
const _spawnTarget = new THREE.Vector3();

/** "magazine/reserve" from a player record (see `am` on PlayerState); unknown when it was never sent */
function parseAmmo(am: string | undefined): { ammo: number | null; reserve: number | null } {
  if (typeof am !== 'string') return { ammo: null, reserve: null };
  const [mag, reserve] = am.split('/');
  const n = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);
  return { ammo: n(mag), reserve: n(reserve) };
}
/** How hard a killing hit shoves the body, per weapon (m/s at the chest) */
const KNOCKBACK: Partial<Record<WeaponKind, number>> = { rifle: 3, deagle: 4, shotgun: 6, sniper: 6, grenade: 7, mine: 8, flag: 4.5, bomb: 12, claw: 5 };

/** Fraction of full health at or below which the screen darkens at the edges and the heart pounds */
export const LOW_HEALTH = 0.3;
/**
 * Resolution cap per graphics quality setting (device pixel ratio). High stops at 1.5: on a 2x
 * screen, full resolution plus MSAA is four times the pixels for little visible difference.
 */
const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: 1.5, high: 1.5 };
/** Touch screens drop below the quality setting's pixel ratio while frames are slow, down to this */
const MIN_PIXEL_RATIO = 0.6;
/** So do computers on high quality, whose effects cost by the pixel, but not this far */
const MIN_DESKTOP_RATIO = 0.8;
/** How often to check whether teammates are hidden behind cover (s) */
const ALLY_SIGHT_INTERVAL = 0.1;
/** Radians of turn per pixel of finger drag, at sensitivity 1 */
const TOUCH_LOOK = 0.0045;

export function colorFor(id: string): string {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const hue = ((h >>> 8) * 0.618033988749895) % 1;
  return `#${new THREE.Color().setHSL(hue, 0.75, 0.55).getHexString()}`;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const toArr = (v: THREE.Vector3): Vec3Tuple => [r2(v.x), r2(v.y), r2(v.z)];
/** A throw's start and velocity from the eyes along `dir`, rounded as they're sent (everyone simulates the same arc) */
function throwVectors(eye: THREE.Vector3, dir: readonly [number, number, number]): { o: Vec3Tuple; v: Vec3Tuple } {
  const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  return { o: toArr(eye.clone().addScaledVector(d, 0.6)), v: toArr(d.multiplyScalar(THROW_SPEED).add(new THREE.Vector3(0, THROW_LIFT, 0))) };
}
/** How each thrown thing flies: grenades and smoke bounce, molotovs and flashbangs go off where they land */
const arcKind = (kind: BotThrow) => (kind === 'grenade' ? 'grenade' : kind === 'smoke' ? 'smoke' : 'impact') as 'grenade' | 'smoke' | 'impact';
const fromArr = (a: Vec3Tuple) => new THREE.Vector3(a[0], a[1], a[2]);
const _padEye = new THREE.Vector3();
const _padDir = new THREE.Vector3();
const _padTo = new THREE.Vector3();


export interface GameOptions {
  /** Element the WebGL canvas is mounted into */
  host: HTMLElement;
  roomCode: string;
  playerId: string;
  name: string;
  /** The room's map; every client generates the same map from it */
  map: MapSpec;
  /** Leaderboard identity (finished rounds are added to it) */
  profileId: string;
  /** The Discord server we're playing in, if any: rounds also count on its leaderboard */
  guildId?: string | null;
  /** Our Discord picture, for the others to see (discord/avatar.ts) */
  avatar?: string;
}

export class Game {
  readonly roomCode: string;
  readonly playerId: string;
  readonly name: string;
  readonly hud = new HudStore();
  /** Phone / tablet: on-screen controls instead of mouse and keyboard */
  readonly touch = TOUCH;
  /** Our tint: unique per player in FFA, the team color otherwise */
  private color: string;
  joined = false;

  private readonly abort = new AbortController();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Traffic cones and rubble the physics throws around (local only) */
  private readonly debris = new DebrisField(this.scene);
  private readonly camera: THREE.PerspectiveCamera;
  /** The current map; rebuilt every round. The two arrays are filled in place. */
  private world!: World;
  /** Rapier: the map's collision, our body, ragdolls, loose props. Null until it has loaded. */
  private physics: PhysicsWorld | null = null;
  /** The map being played */
  private mapSpec: MapSpec = { seed: CLASSIC_SEED, size: 'm', gen: GENERATOR_VERSION };
  private map: MapData | null = null;
  /** Warned once per map that ours differs from the room's */
  private hashWarned = '';
  private readonly colliders: THREE.Box3[] = [];
  private readonly solids: THREE.Mesh[] = [];
  private readonly ramps: Ramp[] = [];
  private readonly obstacles: THREE.Box3[] = [];
  private readonly player: LocalPlayer;
  private readonly weapon: Weapon;
  private readonly effects: Effects;
  private readonly net: RoomConnection;
  /** Bots this client plays when it owns the room (bot/botHost.ts) */
  private readonly bots: BotHost;
  private readonly raycaster = new THREE.Raycaster();
  private readonly botRay = new THREE.Raycaster();
  /** The room's bot list (lobby/{code}/bots): the owner plays these, and edits it from the pause menu */
  private botRoster: BotRoster = {};
  /** Other players' bodies in our physics world, so nobody walks through anybody */
  private readonly remoteBodies = new RemoteBodies();
  private readonly bodyPoseList: BodyPose[] = [];
  private readonly timer = new THREE.Timer();

  private readonly remotes = new Map<string, RemotePlayer>();
  private readonly players: Record<string, PlayerState> = {};
  private hp = 100;
  /** Our full health: the mode's, or a zombie's (see zombieHealth) */
  private maxHp = 100;
  /** The room's mode rules (base type plus loadout, pickups, health, speed…) */
  private rules: ModeRules = baseRules('ffa');
  private alive = true;
  private kills = 0;
  private deaths = 0;
  private respawnTimer = 0;
  private triggerHeld = false;
  /** Right mouse button: aim down sights (held, or toggled in settings) */
  private aimHeld = false;
  private allySightTimer = 0;
  private locked = false;
  private joinedAt = 0;
  private sendTimer = 0;
  private heartbeat = 0;
  /** The pose as last sent: only fields that differ from it go out */
  private lastPose: Pose | null = null;
  private statsTimer = 0;
  private scoreTimer = 0;
  private disposed = false;
  /** The join in progress (see start) */
  private joining: Promise<void> | null = null;
  /** The session this tab is coming back to, until the first round record says whether it still applies */
  private resume: SessionRecord | null = null;
  /** Who owns the room (runs the shared chores and the bots); null until the lobby record says */
  private ownerId: string | null = null;
  /** Spawn protection lasts until this time (performance.now ms; 0 when off) */
  private protectedUntil = 0;
  /** S&D: when the planted bomb next beeps (performance.now ms) */
  private nextBeepAt = 0;
  /** Our ability slots as last sent (see `ab` on PlayerState) */
  private lastAb = '';
  /** Of this round's kills, how many were bots (they count a quarter on the leaderboard) */
  private botKills = 0;
  /** Barriers this client put up (ours and our bots'): their records are ours to take down */
  private readonly myWalls = new Set<string>();
  private lastWatchedKey = '';
  /** The radar and the objective markers: DOM of their own, mounted by the HUD */
  readonly minimap = new Minimap();
  readonly markers = new ObjectiveMarkers();
  /** Spots marked for the team */
  private readonly pinger: Pinger;
  /** Our level, challenges and look */
  private readonly career: Career;
  /** Horde: our points, and what they buy */
  private readonly shop: HordeShop;
  /** Horde: being down, and getting teammates back up */
  private readonly revival: Revival;
  private readonly emotes = new EmoteWheel();
  private emotedAt = -Infinity;
  /** Shots fired when we did (another one ends it) */
  private emotedShots = 0;
  /** Domination's zones, while that's the mode */
  private zones: Zones | null = null;
  private readonly zoneApi: ZoneApi;
  private appliedPalette = settings.get().teamColors;
  /** When each other player last fired (performance.now ms): gunfire gives them away on the radar */
  private readonly lastShotAt = new Map<string, number>();
  private character: CharacterAsset | null = null;
  private standIns: StandIns | null = null;

  // Abilities
  private readonly inventory = new Inventory();
  private readonly pickups: PickupField;
  private readonly grenades: GrenadeFx;
  private readonly smoke: SmokeField;
  private readonly pad: PadInput;
  private readonly walls: WallField;
  /** Smoke canisters in the air (ours), waiting to land */
  private pendingSmokes: { id: string; at: number; p: THREE.Vector3 }[] = [];
  /** Molotovs and flashbangs in the air: they go off where they land (everyone simulates the same arc) */
  private pendingThrown: { id: string; kind: 'molotov' | 'flash' | 'spit'; owner: string; at: number; p: THREE.Vector3 }[] = [];
  private readonly fires: FireField;
  private readonly turrets: TurretField;
  private readonly mines: MineField;
  private readonly scanFx: ScanPulses;
  /** Our scan pulse: when it ends (0 when off) and where it went out from */
  private scanUntil = 0;
  private readonly scanOrigin = new THREE.Vector3();
  /** Lifesteal rounds run until this time (0 when off) */
  private lifestealUntil = 0;
  /** Seconds until standing in enemy fire hurts again */
  private fireTick = 0;
  private dryToastAt = 0;
  /** How many things we've thrown this session (others animate the throw when it changes) */
  private throws = 0;
  /** Where we put the enemy flag down with E: not picked back up until we step away */
  private flagLeftAt: { x: number; z: number } | null = null;
  /** For the spatial audio: scratch vectors for whether a wall is between a sound and the camera */
  private readonly soundFrom = new THREE.Vector3();
  private readonly soundTo = new THREE.Vector3();
  private readonly soundUp = new THREE.Vector3();
  private readonly soundQuat = new THREE.Quaternion();
  private claimingPickup: string | null = null;
  private fullToastFor: string | null = null;
  private spawnTimer = 1;
  private shieldHp = 0;
  private shieldUntil = 0;
  /** When our cloak wears off (0 when not cloaked) */
  private cloakUntil = 0;
  private speedUntil = 0;
  private pendingBlasts: { id: string; at: number; p: THREE.Vector3; owner: string }[] = [];
  private lastSlotsKey = '';
  /** A pickup we just dropped; ignored until we've moved away from where it landed */
  private ignorePickup: { id: string; x: number; z: number } | null = null;
  private inventoryOpen = false;

  // Match stats (synced so everyone's scoreboard can show them)
  private stats: PlayerStats = { ...EMPTY_STATS };
  private lastStatsKey = '';
  private myMatch: MyMatch = { ...EMPTY_MY_MATCH };

  // Game mode, teams and rounds
  private mode: GameMode = 'ffa';
  private team: Team | null = null;
  private game: GameState = { round: 0, score: {}, flags: {} };
  private gameLoaded = false;
  /** When the current round ended (server ms) */
  private endedAt = 0;
  private nextRoundRequested = -1;
  private readonly warmUp = new WarmUp();
  private warmBusy = false;
  private warmStarting = false;
  private timeUpRequested = -1;
  private clockFixRequested = -1;
  private lastScoreKey = '';
  /** When the frame loop next refreshes the score bar (performance.now() ms) */
  private scoreRefreshAt = 0;
  // Capture the flag
  private flagField: FlagField | null = null;
  private flagBusy = false;
  private refereeBusy = false;
  private flagHomeToast = false;
  /** When each flag lying on the ground was dropped (server ms), so it can be sent home after a while */
  private flagDroppedAt: Partial<Record<Team, number>> = {};
  // Search & Destroy
  private bombField: BombField | null = null;
  private bombBusy = false;
  private sndRefereeBusy = false;
  /** The S&D round we last set up for ("match round:round in it"), so each is set up once */
  private sndKey = '';
  /** The defenders' sites this round, and which map and side they were worked out for */
  private sites: Record<SiteId, Point> | null = null;
  private sitesKey = '';
  /**
   * Planting or defusing: what, where it started (moving away stops it) and how far along (s). Timed on
   * the wall clock, like the fuse, so a slow frame rate doesn't make it take longer.
   */
  private channel: { kind: 'plant' | 'defuse'; site: SiteId; from: THREE.Vector3; since: number; t: number } | null = null;
  /** The interact key is held (planting and defusing need it held the whole time; on touch, a tap starts it) */
  private interactHeld = false;
  // Infection
  private infRefereeBusy = false;
  /** We died as a survivor once the zombies were out: we come back as one of them */
  private infected = false;
  /** Banners already shown this round (so each shows once): the outbreak, the last survivor */
  private infAnnounced = { outbreak: false, last: '' };
  /** When each zombie we can hear next groans (performance.now ms) */
  private readonly growlAt = new Map<string, number>();
  /** The last whole second of the head start (Infection) or of a break (Horde) we ticked for */
  private lastTick = -1;
  // Horde
  private hordeRefereeBusy = false;
  /** The wave's boss was up last frame */
  private bossUp = false;
  /** The wave we last announced the start of ("round:wave"), so each is announced once */
  private waveAnnounced = '';

  // MVP: our own highlights, everything we saw this round, and the replay when it's on
  private readonly moments = new MomentTracker();
  // (It keeps everyone's best highlight past its last minute: any of them may become the MVP replay.)
  private readonly recorder = new ReplayRecorder(() => [this.moments.get(), ...Object.values(this.players).map((p) => p.moment)]);
  private replay: ReplayDirector | null = null;
  /** After being killed: the last moments through the killer's eyes, while we wait to respawn */
  private killcam: ReplayDirector | null = null;
  private replayRound = -1;
  private recordTimer = 0;
  /** When we took the enemy flag, and kills since (for flag-run highlights) */
  private carry: { since: number; kills: number } | null = null;
  /** Who last dropped each team's flag, so killing the carrier still counts if the drop lands first */
  private lastDrop: Partial<Record<Team, { id: string; at: number }>> = {};

  // Footsteps
  private floorSurface: sfx.Surface = 'hard';
  private readonly steps = new StepTracker();
  private readonly remoteSteps = new Map<string, StepTracker>();

  /** Where recent hits came from, keyed by attacker */
  private readonly hitSources = new Map<string, { at: THREE.Vector3; time: number; damage: number }>();
  private lastIndicatorKey = '';

  /** Whose eyes we're watching through (spectating or the MVP replay), and their gun in our view */
  private pov: RemotePlayer | null = null;
  private readonly povWeapon: Weapon;

  // Spectating: following one player through their eyes, or flying free when there's nobody
  private spectating = false;
  private specTarget: string | null = null;
  private specFree = false;
  private readonly specPos = new THREE.Vector3();
  private specKey = '';
  /** Who we were watching when they died (and when), so their kill can hand us to the killer */
  private specLost: { id: string; at: number } | null = null;

  /** Discord rich presence: what we last showed and when */
  private presenceKey = '';
  private presenceTimer = 0;

  /** Free-for-all: who's in the outright lead (null = nobody yet, or a tie), and whether we've looked yet */
  private ffaLeader: string | null = null;
  private leadKnown = false;

  /** Onboarding: the mode banner on the first click to play, and how long we've been sprinting (slide tip) */
  private introDone = false;
  private sprintFor = 0;
  private deniedAt = 0;
  private offline = false;

  /** Camera shake left from recent hits (0..1) and the low-health heartbeat timer */
  private shake = 0;
  private heartbeatTimer = 0;
  private roundBedOn = false;

  /** Our smoothed round trip to the server in ms */
  private ping: number | null = null;
  private pingTimer = 0;
  private pingInFlight = false;

  private readonly profileId: string;
  private readonly guildId: string | null;
  private readonly avatar: string | undefined;
  /** The last round we added to the leaderboard, so a round is never counted twice */
  private rankedRound = -1;

  constructor({ host, roomCode, playerId, name, map, profileId, guildId, avatar }: GameOptions) {
    this.profileId = profileId;
    this.guildId = guildId ?? null;
    this.avatar = avatar;
    this.roomCode = roomCode;
    this.playerId = playerId;
    this.name = name;
    this.color = colorFor(playerId);
    const signal = this.abort.signal;

    // MSAA only on high. It can't be switched on an existing renderer, so a quality change during
    // a game takes effect for it on the next game.
    this.renderer = new THREE.WebGLRenderer({ antialias: settings.get().quality === 'high' });
    this.renderer.setSize(host.clientWidth, host.clientHeight);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    host.appendChild(this.renderer.domElement);
    // The GPU can take the context away (a driver reset, a phone going to the background). three.js
    // carries on drawing once it's back; until then the picture is frozen, so say what's going on.
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // lets the browser restore it
      this.hud.pushInfo('Graphics interrupted — waiting for the display to come back…');
    }, { signal });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.hud.pushInfo('Display is back'), { signal });

    const aspect = host.clientWidth / host.clientHeight;
    this.camera = new THREE.PerspectiveCamera(settings.get().fov, aspect, 0.05, 300);
    this.scene.add(this.camera);
    // The scene root never moves. Left on, it would force every object's world matrix to be
    // recomputed each frame, including the map's, which never changes (see buildWorld).
    this.scene.matrixAutoUpdate = false;

    this.loadMap(map);
    this.applyQuality();
    signal.addEventListener('abort', settings.subscribe(() => this.applyQuality()), { once: true });
    signal.addEventListener('abort', settings.subscribe(() => this.applyPalette()), { once: true });
    keepScreenOn(signal);
    this.pad = this.bindPad(signal);
    this.player = new LocalPlayer(this.camera, signal);
    this.player.setTerrain(this.world.terrainAt);
    this.weapon = new Weapon(aspect);
    this.povWeapon = new Weapon(aspect);
    this.effects = new Effects(this.scene);
    this.pickups = new PickupField(this.scene, this.obstacles, () => this.world);
    this.grenades = new GrenadeFx(this.scene);
    this.smoke = new SmokeField(this.scene);
    this.walls = new WallField(this.scene, this.colliders, this.solids);
    this.fires = new FireField(this.scene);
    this.turrets = new TurretField(this.scene, this.colliders, this.solids);
    this.mines = new MineField(this.scene);
    this.scanFx = new ScanPulses(this.scene);
    this.hud.update({ ammo: this.weapon.ammo, magSize: this.weapon.magSize });

    this.net = new RoomConnection(roomCode, playerId, {
      onPlayerAdded: (id, data) => this.onPlayerAdded(id, data),
      onPlayerChanged: (id, data) => this.onPlayerChanged(id, data),
      onPlayerRemoved: (id) => this.onPlayerRemoved(id),
      onEvent: (evt) => this.onEvent(evt),
      onPickupAdded: (id, pickup) => this.pickups.add(id, pickup),
      onPickupRemoved: (id) => this.pickups.remove(id),
      onGame: (game) => this.onGame(game),
      onOwner: (id, ownerName) => {
        this.ownerId = id;
        this.hud.update({ owner: { name: ownerName, me: id === playerId } });
        this.bots.setOwner(id === playerId);
      },
      onConnection: (connected) => this.onConnection(connected),
      onBotRoster: (roster) => {
        this.botRoster = roster;
        this.bots.rosterChanged();
      },
      onDeployableAdded: (id, rec) => this.onDeployableAdded(id, rec),
      onDeployableRemoved: (id) => this.walls.remove(id),
    });
    this.bots = this.createBotHost();
    this.pinger = new Pinger({
      selfId: playerId,
      canPing: () => this.joined && this.alive && !!this.team && !this.roundOver && !this.inventoryOpen && !this.playback,
      isAlly: (id) => this.isAlly(id),
      nameOf: (id) => this.players[id]?.name ?? 'Teammate',
      target: () => this.pingTarget(),
      send: (evt) => this.net.sendEvent(evt),
      soundAt: (p) => this.soundAt(p),
      taught: (name) => this.hint('ping', () => `${name} marked a spot — ${this.touch ? 'tap ⌖' : (padState.get().using ? inputName('ping') : `middle-click or ${inputName('ping')}`)} to mark one for your team`),
    });

    this.player.mouseTaken = (dx, dy) => {
      if (!this.emotes.isOpen) return false;
      this.hud.update({ emotePick: this.emotes.move(dx, dy) });
      return true;
    };

    this.zoneApi = {
      scene: this.scene,
      selfId: playerId,
      now: () => this.net.serverNow(),
      map: () => this.map,
      game: () => this.game,
      team: () => (this.spectating ? null : this.team),
      live: () => this.joined && !this.roundOver && this.mode === 'dom',
      referee: () => this.isLeader() && performance.now() - this.joinedAt >= REFEREE_GRACE_MS,
      bodies: () => this.zoneBodies(),
      mutate: (change) => this.net.mutateGame(change),
      score: (g, red, blue) => this.payTeams(g, red, blue),
      info: (text) => this.hud.pushInfo(text),
      announce: (title, sub) => this.hud.announce(title, sub),
    };

    this.career = new Career(profileId, {
      now: () => this.net.serverNow(),
      changed: (level, look) => {
        this.weapon.setFinish(look.finish);
        if (this.joined || this.joining) void this.net.sendState({ lv: level, look: lookKey(look) });
      },
    });

    this.shop = new HordeShop({
      damage: () => this.stats.damage,
      buyer: () => ({
        open: this.shopOpens(),
        gun: this.weapon.special,
        abilitySlotFree: this.inventory.hasRoom,
        guns: this.rules.guns && this.rules.loadout === 'standard',
        abilities: this.rules.abilities,
      }),
      give: ({ id }) => {
        if (id === 'armour' || id === 'kit') return;
        if (isPickupGun(id)) {
          this.dropGun();
          this.takeGun(id, undefined);
        } else this.inventory.add(id);
      },
      changed: () => this.saveSession(),
      ready: () => {
        const ready = this.game.horde?.ready ?? {};
        const people = this.people();
        return { me: !!ready[playerId], count: people.filter((id) => ready[id]).length, of: people.length };
      },
    });

    this.revival = new Revival({
      selfId: playerId,
      now: () => this.net.serverNow(),
      canHelp: () => this.mode === 'hrd' && this.joined && this.standing && !this.roundOver && !this.inventoryOpen && (this.locked || this.touch),
      holding: () => this.interactHeld && this.locked,
      reviveTime: () => this.shop.reviveTime,
      touch: this.touch,
      position: () => this.player.position,
      onGround: () => this.player.onGround,
      friends: () => this.friends(),
      share: (reviving) => void this.net.sendState({ rev: reviving }),
      revived: (id) => {
        this.net.sendEvent({ type: 'revive', who: id });
        this.hud.toast(`+${this.shop.onRevive()} points`);
        this.career.noteRevive();
        sfx.playKill();
      },
      bleedOut: (blow) => this.die(blow.killer, blow.head, blow.weapon),
      friendDown: (name) => {
        this.hud.toast(`${name} is down — get them up!`);
        sfx.playLeadLost();
        this.hint('revive', () => `${this.touch ? 'Tap ✋' : `Hold ${inputName('interact')}`} next to a teammate who's down to get them back up`);
      },
    });

    this.bindInput(signal);
  }

  /** Alive and on our feet: able to fight, pick things up, and so on (down in Horde, we aren't) */
  private get standing(): boolean {
    return this.alive && !this.revival.isDown;
  }

  /** Teammates playing and not dead, for the revives */
  private friends(): Friend[] {
    if (this.mode !== 'hrd') return [];
    const out: Friend[] = [];
    for (const [id, r] of this.remotes) {
      const p = this.players[id];
      if (!p || !r.alive || p.spec || p.npc || !this.isAlly(id)) continue;
      out.push({ id, name: p.name, x: r.position.x, y: r.position.y, z: r.position.z, down: isDown(p) ? p.down! : null, reviving: p.rev ?? null });
    }
    return out;
  }

  /** Horde: out of health, but someone's still standing who could get us up: onto the floor. */
  private fallDown(blow: FinalBlow): void {
    this.hp = 0;
    this.endCloak();
    this.endShield();
    this.setGunPrompt(null);
    this.triggerHeld = false;
    this.aimHeld = false;
    this.weapon.releaseTrigger();
    this.weapon.setStowed(true);
    this.player.crawling = true;
    this.hud.update({ hp: 0 });
    this.hud.announce("YOU'RE DOWN", 'Crawl to your team — someone can still get you up', 3500);
    void this.net.sendState({ hp: 0, shield: false, down: this.revival.fall(blow) });
  }

  /** Off the floor, however it ended. `share`: tell everyone (not needed when the whole record goes out next). */
  private endDown(): void {
    this.player.crawling = false;
    this.weapon.setStowed(false);
    if (this.revival.clear()) void this.net.sendState({ down: null });
  }

  /** Back on our feet with `share` of our health. */
  private getUp(share: number): void {
    if (!this.revival.isDown) return;
    this.endDown();
    this.hp = Math.max(1, Math.round(this.maxHp * share));
    this.hitSources.clear();
    this.protectedUntil = performance.now() + SPAWN_PROTECT_MS;
    this.hud.update({ hp: this.hp });
    void this.net.sendState({ hp: this.hp, inv: true });
  }

  /** The team colours changed in the settings: repaint what's already built in them. */
  private applyPalette(): void {
    const { teamColors } = settings.get();
    if (teamColors === this.appliedPalette) return;
    this.appliedPalette = teamColors;
    for (const r of this.remotes.values()) r.repaint();
    this.flagField?.repaint();
  }

  /** What we're aiming at, for a ping: an enemy in plain sight, something lying around, or a spot on the map */
  private pingTarget(): Pick<PingEvent, 'p' | 'k' | 'item' | 'who'> | null {
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const wall = this.physics?.castRay(eye, dir, PING_RANGE) ?? null;
    const reach = wall?.toi ?? PING_RANGE;
    const hitboxes: THREE.Object3D[] = [];
    // (A cloaked enemy isn't given away: the ping lands on whatever is behind them.)
    for (const [id, r] of this.remotes) if (!this.isAlly(id) && !r.cloaked && !this.players[id]?.spec) hitboxes.push(...r.hitboxes);
    this.raycaster.set(eye, dir);
    this.raycaster.far = reach;
    const hit = this.raycaster.intersectObjects(hitboxes, false)[0];
    const who = (hit?.object.userData as Partial<HitboxData> | undefined)?.playerId;
    const enemy = who ? this.remotes.get(who) : undefined;
    // Nor one hidden by smoke.
    if (hit && who && enemy && !this.smoke.blocksLine(eye, hit.point)) {
      return { k: 'enemy', who, p: toArr(enemy.position.clone().setY(enemy.position.y + 1)) };
    }
    const item = itemOnRay(this.pickups.list(), eye, dir, reach);
    if (item) return { k: 'item', item: item.type, p: toArr(new THREE.Vector3(item.x, item.y, item.z)) };
    return wall ? { k: 'go', p: toArr(eye.addScaledVector(dir, wall.toi)) } : null;
  }

  /** Mark what we're aiming at for the team (the ping key, a middle-click, or the touch button) */
  markSpot(): void {
    this.pinger.ping();
  }

  /** Hold the emote wheel open (touch: its button opens and closes it) */
  openEmotes(): void {
    if (!this.standing || this.roundOver || this.spectating || this.killcam || !(this.locked || this.touch)) return;
    this.emotes.open();
    this.hud.update({ emotePick: -1 });
  }

  /** Let go of the wheel: do what's picked, if anything */
  closeEmotes(act: boolean): void {
    if (!this.emotes.isOpen) return;
    const picked = this.emotes.close();
    this.hud.update({ emotePick: null });
    if (act && picked) this.emote(picked.kind);
  }

  /** Wave, salute...: everyone sees it (we get its icon) */
  emote(kind: EmoteKind): void {
    this.closeEmotes(false);
    const def = emoteOf(kind);
    if (!def || !this.standing || this.roundOver || this.carryingFlag() || performance.now() - this.emotedAt < EMOTE_EVERY) return;
    this.emotedAt = performance.now();
    this.endCloak();
    this.net.sendEvent({ type: 'emote', k: kind });
    this.emotedShots = this.stats.shots;
    this.hud.update({ emoting: def.icon });
    setTimeout(() => { if (performance.now() - this.emotedAt >= def.length * 1000 - 50) this.hud.update({ emoting: null }); }, def.length * 1000);
  }

  /** Build the map for `spec`, replacing the current one. */
  private loadMap(spec: MapSpec): void {
    if (!isPlayableSpec(spec)) {
      // Another version of the game made this room's map: we'd be playing on a different one.
      this.hud.update({ mapError: spec.gen > GENERATOR_VERSION ? 'This room uses a newer version of the game. Reload to update.' : 'This room was made with an older version of the game. Start a new room to play.' });
      return;
    }
    const map = generateMap(spec);
    this.world?.dispose();
    this.walls?.clear();
    // Fires, turrets, mines and smoke belong to the old map (the collider list is rebuilt for the new
    // one), and so does anything still in the air: it would go off on the new map otherwise.
    this.fires?.clear();
    this.turrets?.clear();
    this.mines?.clear();
    this.smoke?.clear();
    this.pendingThrown = [];
    this.pendingSmokes = [];
    this.pendingBlasts = [];
    this.world = buildWorld(this.scene, map, {
      colliders: this.colliders, solids: this.solids, ramps: this.ramps, obstacles: this.obstacles,
    }, { looseProps: LOOSE_PROPS, fx: gameFx });
    if (this.appliedQuality) this.setWorldQuality(this.appliedQuality);
    this.physics?.setMap(this.colliders, this.ramps, this.world.ground, this.world.shots);
    this.player?.setTerrain(this.world.terrainAt);
    this.debris.setProps(this.world.looseProps);
    setFlagBases(map.flags);
    this.flagField?.moveBases();
    this.mapSpec = map.spec;
    this.map = map;
    this.minimap.setMap(map);
    this.floorSurface = map.theme.surface;
    this.hud.update({ map: { name: map.name, seed: map.spec.seed, size: map.spec.size, spec: map.spec }, mapError: null });
    this.checkMapHash();
  }

  /**
   * Every client builds the map itself, so make sure we built the same one: the first to load a
   * round's map records its fingerprint, and anyone who gets a different one is told.
   */
  private checkMapHash(): void {
    const map = this.map;
    const g = this.game;
    if (!map || !this.gameLoaded || !sameMap(this.roomSpec(g), map.spec)) return;
    if (g.mapHash === undefined) {
      const seed = map.spec.seed;
      this.net.mutateGame((next) => {
        if (next.mapHash !== undefined || (normalizeSeed(next.seed ?? '') || CLASSIC_SEED) !== seed) return false;
        next.mapHash = map.hash;
        return true;
      }).catch((err: unknown) => console.warn('Could not record the map fingerprint', err));
    } else if (g.mapHash !== map.hash && this.hashWarned !== map.spec.seed) {
      this.hashWarned = map.spec.seed;
      console.warn(`Map ${map.spec.seed} differs from the room's (${map.hash} vs ${g.mapHash})`);
      this.hud.toast('Your map differs from the other players\'. Please report this.');
    }
  }

  /** The map the room's game record says this round is on */
  private roomSpec(g: GameState): MapSpec {
    return roomMap({ seed: g.seed, size: g.size ?? this.mapSpec.size, gen: g.gen ?? this.mapSpec.gen, asym: g.asym });
  }

  /** The physics engine has loaded: build the map in it and give us (and dead bodies) a body. */
  private startPhysics(): void {
    const physics = new PhysicsWorld();
    this.physics = physics;
    physics.setMap(this.colliders, this.ramps, this.world.ground, this.world.shots);
    // Deployed walls and turrets block movement too.
    const mirror = (box: THREE.Box3, added: boolean) => (added ? physics.addBox(box, box) : physics.removeBox(box));
    this.walls.onCollider = mirror;
    this.turrets.onCollider = mirror;
    this.player.attachPhysics(physics);
    this.debris.setPhysics(physics);
    this.debris.setProps(this.world.looseProps);
    // Dead bodies and grenade arcs use it too.
    setActivePhysics(physics);
  }

  /** Resolution and shadows from the quality setting; applied live when it changes. */
  private appliedQuality: Quality | null = null;
  /** Touch screens and high quality: scales the pixel ratio below the quality setting's while frames are slow */
  private dynamicResolution: DynamicResolution | null = null;
  /** High quality only: occlusion, lit mist and reflections (gfx/post.ts) */
  private post: PostPipeline | null = null;
  private applyQuality(): void {
    const quality = settings.get().quality;
    if (quality === this.appliedQuality) return;
    this.appliedQuality = quality;
    const ratio = Math.min(window.devicePixelRatio, PIXEL_RATIO[quality]);
    this.renderer.setPixelRatio(ratio);
    this.dynamicResolution = this.touch ? new DynamicResolution({ max: ratio, min: MIN_PIXEL_RATIO })
      : quality === 'high' ? new DynamicResolution({ max: ratio, min: MIN_DESKTOP_RATIO }) : null;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.needsUpdate = true;
    this.setWorldQuality(quality);
    viewFx.setLevel(levelOf(quality));
    if (quality === 'high') this.post ??= new PostPipeline(this.renderer);
    else {
      this.post?.dispose();
      this.post = null;
    }
  }

  private setWorldQuality(quality: Quality): void {
    // Turning the light's shadows off, not just the renderer's, has three.js recompile everything it falls
    // on. Shaders left looking for a shadow map that isn't there draw nothing at all: players, guns and
    // props vanished on switching to low.
    this.world.sun.castShadow = quality !== 'low';
    this.world.setQuality(quality);
  }

  /** Capture the mouse (and go fullscreen) to start playing. Must be called from a user gesture. */
  requestPointerLock(): void {
    // Fullscreen first: it needs the click, and pointer lock doesn't once we're fullscreen.
    // Not inside Discord, which manages its own window.
    if (padState.get().using && !this.touch) {
      // A controller's buttons don't count as a click, which the browser wants for both.
      this.enterFreeMouse();
      return;
    }
    if (!document.fullscreenElement) this.enterFullscreen();
    if (this.touch) this.startTouchPlay();
    else this.lockPointer();
  }

  // ---------------------------------------------------------------- touch controls

  /** Touch devices have no pointer lock: "tap to play" just starts taking input. */
  private startTouchPlay(): void {
    if (!this.joined) return;
    this.locked = true;
    this.player.setEnabled(true);
    this.hud.update({ paused: false });
  }

  /** The on-screen menu button: back to the pause menu. */
  pauseTouchPlay(): void {
    this.locked = false;
    this.triggerHeld = false;
    this.aimHeld = false;
    this.weapon.releaseTrigger();
    this.player.setEnabled(false);
    this.hud.update({ paused: this.joined, scoreboardOpen: false });
  }

  /** Finger drag on the look area (or the fire button), in screen pixels. */
  touchLook(dx: number, dy: number): void {
    if (!this.locked) return;
    const { sensitivity, invertY } = settings.get();
    const scale = TOUCH_LOOK * sensitivity * this.player.lookScale;
    this.player.look(-dx * scale, -dy * scale * (invertY ? -1 : 1));
  }

  /** Move stick: x right, y forward, each -1..1; null when released. Pushed all the way forward sprints. */
  setTouchMove(move: { x: number; y: number } | null): void {
    this.player.touchMove = move;
    this.player.touchSprint = !!move && move.y > 0.75 && Math.hypot(move.x, move.y) > 0.92;
  }

  setTouchFire(down: boolean): void {
    if (down && this.locked && this.standing) {
      this.triggerHeld = true;
    } else {
      this.triggerHeld = false;
      this.weapon.releaseTrigger();
    }
  }

  toggleTouchAim(): void {
    if (this.locked) this.aimHeld = !this.aimHeld;
  }

  setTouchJump(down: boolean): void {
    this.player.touchJump = down;
  }

  /**
   * Crouch toggles. Tapped while sprinting it slides instead, and you're back on your feet
   * when the slide ends (like letting go of the crouch key).
   */
  tapTouchCrouch(): void {
    if (!this.locked) return;
    if (this.player.sprintHeld && this.player.stance === 'stand') {
      this.player.touchCrouch = true;
      setTimeout(() => { this.player.touchCrouch = false; }, 80);
      return;
    }
    this.player.touchCrouch = !this.player.touchCrouch;
  }

  get touchCrouched(): boolean {
    return this.player.touchCrouch;
  }

  touchReload(): void {
    if (this.standing && this.locked) this.weapon.reload();
  }

  touchAbility(slot: number): void {
    if (this.standing && this.locked) this.useAbility(slot);
  }

  setTouchScoreboard(open: boolean): void {
    this.hud.update({ scoreboardOpen: open, ...(open ? { scoreboard: this.scoreRows() } : {}) });
  }

  // ---------------------------------------------------------------- end-to-end tests

  /**
   * Handles for the Playwright tests (e2e/), reached through `window.game.test`, which is only set in dev
   * and `--mode e2e` builds. Headless browsers can't be relied on for pointer lock or mouse movement, so
   * these stand in for them; everything else (keys, menus, the network) still goes through the real paths.
   */
  get test() {
    return {
      /** Start taking input, as a click into the game would. */
      play: () => {
        if (!this.joined) return false;
        this.locked = true;
        this.player.setEnabled(true);
        this.hud.update({ paused: false });
        return true;
      },
      /** Stand at (x, y, z) facing `yaw`, and tell everyone straight away. */
      teleport: (x: number, y: number, z: number, yaw = this.player.yaw) => {
        this.player.teleport(new THREE.Vector3(x, y, z), yaw);
        this.lastPose = null;
        this.sendTimer = SEND_INTERVAL;
      },
      /** Look at a remote player's body or head. False if they aren't in sight (not joined, or dead). */
      aimAt: (id: string, part: 'body' | 'head' = 'body') => {
        const r = this.remotes.get(id);
        const box = r?.hitboxes[part === 'head' ? 1 : 0];
        if (!r || !box) return false;
        const at = box.getWorldPosition(new THREE.Vector3());
        // The chest: the middle of the body's box is at the top of the legs, where a hit does less.
        if (part === 'body') at.y += (at.y - r.position.y) / 3;
        this.aimAtPoint(at);
        return true;
      },
      /** The emote a remote player's model is doing, if any */
      remoteEmote: (id: string) => this.remotes.get(id)?.emoting ?? null,
      aimAtPoint: (x: number, y: number, z: number) => this.aimAtPoint(new THREE.Vector3(x, y, z)),
      /** One pull of the trigger (or one flag swing). False if the gun couldn't fire (cooling down, reloading, empty). */
      fire: () => {
        if (!this.standing || !this.joined || this.roundOver) return false;
        let fired = false;
        if (this.carryingFlag()) {
          fired = this.weapon.trySwing(MELEE_COOLDOWN);
          if (fired) this.swingFlag();
        } else if (this.zombie) {
          fired = this.weapon.tryClaw(CLAW_COOLDOWN);
          if (fired) this.claw();
        } else {
          fired = this.weapon.tryFire();
          if (fired) this.shoot();
        }
        this.weapon.releaseTrigger();
        return fired;
      },
      /** Put an ability in the first free slot, as picking one up would. */
      give: (type: AbilityType) => {
        const slot = this.inventory.add(type);
        this.lastSlotsKey = '';
        return slot;
      },
      /** Pretend we joined long ago (the leaderboard skips rounds a player only just joined). */
      backdateJoin: (ms: number) => { this.joinedAt -= ms; },
      remoteIds: () => [...this.remotes.keys()],
      /** Spectating: the next player, as a click would */
      nextSpectate: () => this.spectating && this.cycleSpectate(1),
      /** Ids of the bots this client plays */
      botIds: () => this.bots.ids(),
      /** Where we draw a remote player, or null if they aren't in the room */
      remotePos: (id: string) => this.remotes.get(id)?.position.toArray() ?? null,
      /** Whether a remote player's model has caught up with their last reported position. */
      remoteSettled: (id: string) => {
        const r = this.remotes.get(id);
        return !!r && r.position.distanceTo(r.target) < 0.05;
      },
      state: () => ({
        id: this.playerId,
        hp: this.hp,
        alive: this.alive,
        down: this.revival.isDown,
        kills: this.kills,
        deaths: this.deaths,
        team: this.team,
        locked: this.locked,
        spectating: this.spectating,
        killcam: !!this.killcam,
        leader: this.isLeader(),
        pos: this.player.position.toArray(),
        yaw: this.player.yaw,
        onGround: this.player.onGround,
        speed: this.player.horizontalSpeed,
        stance: this.player.stance,
        gun: this.weapon.gun,
        special: this.weapon.special,
        ammo: this.weapon.ammo,
        reserve: this.weapon.reserve,
        carryingFlag: this.carryingFlag(),
        carryingBomb: this.carryingBomb(),
        channel: this.channel ? { kind: this.channel.kind, t: this.channel.t } : null,
        sites: this.siteSpots(),
        zones: this.zones?.places() ?? null,
        shield: this.shieldHp,
        maxHp: this.maxHp,
        claws: this.weapon.clawsMode,
        pings: this.pinger.list(),
        slots: this.inventory.view(performance.now()).map((s) => s?.type ?? null),
        mapSeed: this.mapSpec.seed,
        mapSize: this.mapSpec.size,
        mapGen: this.mapSpec.gen,
        mapHash: this.map?.hash ?? null,
        game: this.game,
        rules: this.rules,
      }),
    };
  }

  private aimAtPoint(p: THREE.Vector3): void {
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const d = p.sub(eye);
    this.player.yaw = Math.atan2(-d.x, -d.z);
    this.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    // shoot() reads the camera, which otherwise only follows on the next frame.
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0);
    this.camera.updateMatrixWorld();
  }

  /**
   * Discord's iframe may refuse pointer lock, and a controller can't ask for it. Then aim with the free
   * cursor instead (hidden over the game; look follows mouse movement, though it stops at the edge of the
   * window). Esc pauses.
   */
  private freeMouse = false;
  /** When the mouse was last released (Esc), so the same press doesn't also close the menu */
  private unlockedAt = 0;
  private enterFreeMouse(): void {
    if (this.freeMouse || this.locked || !this.joined) return;
    this.freeMouse = true;
    this.locked = true;
    this.player.setEnabled(true);
    this.renderer.domElement.style.cursor = 'none';
    this.hud.update({ paused: false });
  }
  private exitFreeMouse(): void {
    if (!this.freeMouse) return;
    this.freeMouse = false;
    this.locked = false;
    this.triggerHeld = false;
    this.aimHeld = false;
    this.player.setEnabled(false);
    this.renderer.domElement.style.cursor = '';
    this.hud.update({ paused: this.joined && !this.inventoryOpen });
  }

  private lockPointer(): void {
    if (document.pointerLockElement === this.renderer.domElement) return;
    // Browsers throttle re-locking right after Esc; older ones return void instead of a promise.
    const result = this.renderer.domElement.requestPointerLock() as Promise<void> | undefined;
    // Browsers refuse a lock for about a second after Esc; the click looks like it did nothing otherwise.
    result?.catch(() => { if (!IN_DISCORD) this.hud.toast('Click again to resume'); });
  }

  /**
   * Fullscreen, then ask the browser to hand us our keys even with Ctrl / Cmd held, so crouching
   * (Ctrl) plus W, 1, Tab... can't close or switch the tab mid-game. Keyboard Lock only works in
   * fullscreen and only in Chrome / Edge; elsewhere the "leave site?" prompt is the safety net.
   */
  private enterFullscreen(): void {
    enterFullscreen()
      .then(() => {
        if (!document.fullscreenElement) return;
        if (this.touch) {
          // Phones: hold the screen in landscape (Android; iOS can't, so the HUD asks to rotate).
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          return orientation.lock?.('landscape').catch(() => {});
        }
        // Entering fullscreen can cancel a pointer lock that was requested in the same click.
        this.lockPointer();
        this.syncKeyboardLock();
      })
      .catch(() => { /* refused or unsupported: play windowed */ });
  }

  /** Re-take the keys for fullscreen (see keysToLock). */
  private syncKeyboardLock(): void {
    if (!document.fullscreenElement) return;
    keyboardLock()?.lock(keysToLock()).catch(() => {});
  }

  private bindInput(signal: AbortSignal): void {
    const canvas = this.renderer.domElement;

    window.addEventListener('resize', () => this.resize(), { signal });
    // Fullscreen may have started in the lobby (or come back): take our keys for it.
    document.addEventListener('fullscreenchange', () => this.syncKeyboardLock(), { signal });

    document.addEventListener('pointerlockerror', () => {
      if (IN_DISCORD) this.enterFreeMouse();
      else if (!this.touch) this.hud.toast('Click again to resume');
    }, { signal });
    document.addEventListener('pointerlockchange', () => {
      if (this.freeMouse) {
        if (document.pointerLockElement !== canvas) return;
        // Playing by controller, then clicked in with the mouse: it's captured after all.
        this.freeMouse = false;
        canvas.style.cursor = '';
      }
      this.locked = document.pointerLockElement === canvas;
      this.player.setEnabled(this.locked);
      if (!this.locked) {
        this.triggerHeld = false;
        this.aimHeld = false;
      }
      if (this.locked && this.inventoryOpen) this.closeInventory(false);
      if (!this.locked) this.unlockedAt = performance.now();
      this.hud.update({ paused: !this.locked && this.joined && !this.inventoryOpen });
      this.syncKeyboardLock();
    }, { signal });
    canvas.addEventListener('click', () => {
      if (!this.locked) this.requestPointerLock();
      else if (this.freeMouse && !IN_DISCORD) this.lockPointer();
    }, { signal });

    // On a Mac, some browsers report Ctrl+click as a right-click; crouching (Ctrl) and shooting must
    // still shoot. A real right-click while crouched must still aim, though: tell them apart by the
    // button physically held (`buttons`: 1 is the left button, 2 the right).
    const isFire = (e: MouseEvent) => e.button === 0 || (e.button === 2 && e.ctrlKey && (e.buttons & 3) === 1);
    /** Whether the right-button press being held is a Ctrl+click shot (released by its mouseup) */
    let rightFires = false;
    window.addEventListener('mousedown', (e) => {
      if (e.button === 2) rightFires = isFire(e);
      if (this.killcam) {
        if (this.locked && e.button === 0) this.skipKillcam();
        return;
      }
      // (Middle-click would start the browser's autoscroll.)
      if (e.button === 1 && this.locked) {
        e.preventDefault();
        this.markSpot();
        return;
      }
      if (this.spectating || this.watchingTeam) {
        if (this.locked && (e.button === 0 || e.button === 2)) this.cycleSpectate(e.button === 0 ? 1 : -1);
        return;
      }
      if (isFire(e) && this.locked) this.triggerHeld = true;
      else if (e.button === 2 && this.locked) this.aimHeld = settings.get().aimToggle ? !this.aimHeld : true;
    }, { signal });
    window.addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); }, { signal });
    // Mouse wheel switches guns too (one switch per flick).
    let lastWheel = 0;
    window.addEventListener('wheel', (e) => {
      if (!this.locked || Math.abs(e.deltaY) < 1) return;
      const now = performance.now();
      if (now - lastWheel > 250) this.switchGun();
      lastWheel = now;
    }, { signal, passive: true });
    // Rebinding keys mid-game: lock the new set.
    signal.addEventListener('abort', settings.subscribe(() => this.syncKeyboardLock()), { once: true });
    window.addEventListener('mouseup', (e) => {
      // Ends whatever its mousedown started: Ctrl may have been pressed or let go in between.
      const fire = e.button === 0 || (e.button === 2 && rightFires);
      if (e.button === 2 && !rightFires && !settings.get().aimToggle) this.aimHeld = false;
      if (fire) {
        this.triggerHeld = false;
        this.weapon.releaseTrigger();
      }
    }, { signal });

    window.addEventListener('keydown', (e) => {
      // Ctrl+W / Cmd+W would close the tab. This only reaches us while the key is locked (see enterFullscreen).
      if (e.code === 'KeyW' && (e.ctrlKey || e.metaKey)) e.preventDefault();
      // While playing, Ctrl means crouch: stop Ctrl+S (save), Ctrl+D (bookmark), Ctrl+A, Ctrl+R...
      if (this.locked && e.ctrlKey && !e.metaKey) e.preventDefault();
      const action = actionFor(e.code);
      // Keep bound keys (Tab, Space, ...) from also moving focus or scrolling the page.
      if (action && this.locked) e.preventDefault();
      if (action === 'scoreboard') e.preventDefault();
      // Between rounds the number keys vote for the next map.
      const choice = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (choice >= 0 && this.emotes.isOpen) {
        if (!e.repeat) this.emote(EMOTES[choice]!.kind);
        return;
      }
      if (choice >= 0 && this.game.ended?.choices && this.locked) {
        if (!e.repeat) this.voteMap(choice);
        return;
      }
      if (action && !e.repeat) this.press(action);
      if (e.code === 'Escape' && this.inventoryOpen) this.closeInventory(false);
      else if (e.code === 'Escape' && this.freeMouse) this.exitFreeMouse();
      else if (e.code === 'Escape' && this.locked) {
        // Fullscreen keeps Esc for the game (see keysToLock), so the browser doesn't release the
        // mouse itself: pause here, and stay fullscreen.
        if (!e.repeat) document.exitPointerLock();
      }
      else if (e.code === 'Escape' && !e.repeat && !this.locked && this.joined && performance.now() - this.unlockedAt > 400) {
        // Esc in the menu goes back to the game (not straight after the Esc that opened it).
        this.requestPointerLock();
      }
    }, { signal });
    window.addEventListener('keyup', (e) => {
      const action = actionFor(e.code);
      if (action) this.release(action);
    }, { signal });

    // Closing or reloading the tab mid-game (e.g. a stray Ctrl+W) asks first. Leaving through
    // the menu doesn't, because the game is disposed (and this listener removed) before that.
    window.addEventListener('beforeunload', (e) => {
      // Inside Discord, closing the Activity must never be held up by a prompt.
      if (!this.joined || IN_DISCORD) return;
      e.preventDefault();
      e.returnValue = '';
    }, { signal });
  }

  /** An action's key (or controller button) went down. Moving, jumping and crouching are read while held instead. */
  private press(action: Action): void {
    const playing = this.locked;
    switch (action) {
      case 'scoreboard': this.hud.update({ scoreboardOpen: true, scoreboard: this.scoreRows() }); break;
      case 'jump': if (this.killcam) this.skipKillcam(); break;
      case 'reload': if (playing && this.standing) this.weapon.reload(); break;
      case 'swap': if (playing) this.switchGun(); break;
      case 'knife': if (playing) this.knife(); break;
      case 'ping': if (playing) this.markSpot(); break;
      case 'emote': if (playing) this.openEmotes(); break;
      case 'interact':
        if (!playing) break;
        this.interactHeld = true;
        this.interact();
        break;
      case 'inventory':
      case 'shop':
        if (this.inventoryOpen) this.closeInventory(true);
        else if (action === 'shop') this.openShop();
        else this.openInventory();
        break;
      default: {
        const slot = ABILITY_ACTIONS.indexOf(action);
        if (slot >= 0 && playing && this.standing) this.useAbility(slot);
      }
    }
  }

  private release(action: Action): void {
    if (action === 'scoreboard') this.hud.update({ scoreboardOpen: false });
    if (action === 'interact') this.interactHeld = false;
    if (action === 'emote') this.closeEmotes(true);
  }

  /** The controller, playing through the same actions (gamepad.ts) */
  private bindPad(signal: AbortSignal): PadInput {
    return new PadInput({
      context: () => (!this.joined ? 'menu' : this.inventoryOpen ? 'panel' : !this.locked ? 'menu' : this.killcam ? 'killcam'
        : this.game.ended?.choices ? 'vote' : this.spectating || this.watchingTeam ? 'watching' : 'play'),
      press: (action) => {
        // One button for both: the shop while it's open.
        this.press(action === 'inventory' && this.shopOpens() ? 'shop' : action);
      },
      release: (action) => this.release(action),
      canInteract: () => {
        const { gunPrompt, snd, horde } = this.hud.get();
        return !!gunPrompt || !!snd?.prompt || !!snd?.channel || horde?.down?.state === 'reach';
      },
      trigger: (down) => {
        this.triggerHeld = down && this.locked;
        if (!down) this.weapon.releaseTrigger();
      },
      aim: (down) => { this.aimHeld = down && this.locked; },
      jump: (down) => this.setTouchJump(down),
      crouch: () => this.tapTouchCrouch(),
      move: (push, sprint) => {
        this.player.touchMove = push;
        this.player.touchSprint = sprint;
      },
      look: (right, up) => {
        // (The emote wheel reads it like the mouse, in pixels.)
        if (this.player.mouseTaken?.(right * 300, -up * 300)) return;
        this.player.look(-right * this.player.lookScale, up * this.player.lookScale);
      },
      slowdown: () => this.aimSlowdown(),
      menu: () => {
        if (this.inventoryOpen) this.closeInventory(true);
        else if (!this.locked) this.requestPointerLock();
        else if (this.freeMouse) this.exitFreeMouse();
        else if (document.pointerLockElement) document.exitPointerLock();
        else this.pauseTouchPlay();
      },
      close: () => this.closeInventory(true),
      skip: () => this.skipKillcam(),
      watch: (step) => this.cycleSpectate(step),
      vote: (choice) => this.voteMap(choice),
      found: () => this.hud.toast(`Controller connected — ${buttonName('menu')} starts and pauses`),
    }, signal);
  }

  /** How much slower a controller turns: with an enemy we can see near the crosshair. */
  private aimSlowdown(): number {
    if (!this.standing || this.roundOver) return 1;
    const eye = this.camera.getWorldPosition(_padEye);
    const dir = this.camera.getWorldDirection(_padDir);
    let least = 1;
    for (const [id, r] of this.remotes) {
      // (Nothing is given away about those behind a wall, in smoke or cloaked.)
      if (!r.alive || r.cloaked || this.players[id]?.spec || this.isAlly(id)) continue;
      const to = _padTo.copy(r.position).setY(r.position.y + 1.1).sub(eye);
      const distance = to.length();
      const s = slowdown(dir.angleTo(to), distance);
      if (s >= least) continue;
      const wall = this.physics?.castRay(eye, to.divideScalar(distance), distance - 0.4);
      if (!wall && !this.smoke.blocksLine(eye, r.position.clone().setY(r.position.y + 1.1))) least = s;
    }
    return least;
  }

  async start(): Promise<void> {
    this.hud.update({ connecting: true, paused: false });
    this.renderer.setAnimationLoop(() => this.frame());

    // Remote players are built as soon as we join, so the models have to be ready first.
    const [character, info, , arms] = await Promise.all([
      loadCharacter(),
      this.net.roomInfo().catch((err: unknown) => {
        console.warn('Could not load room info', err);
        return null;
      }),
      loadGunModels(),
      loadFpArms(),
      // Map models are only looks (their collision is already built), so don't hold up joining for them.
      loadPropModels().catch((err: unknown) => console.warn('Could not load map models', err)),
      loadPhysics(),
    ]);
    if (this.disposed) return;
    this.startPhysics();
    this.character = character;
    this.standIns = new StandIns(this.scene, character);
    this.standIns.warm(STAND_INS);
    this.weapon.setArms(arms);
    this.povWeapon.setArms(arms);
    if (this.disposed) return;
    this.rules = info?.rules ?? baseRules('ffa');
    this.mode = this.rules.base;
    this.applyRules();
    this.fetchZombies();
    this.applyLoadout();
    // A refreshed tab goes back to its team; its score comes back with the round (see onGame).
    const resume = resumeSession(this.roomCode);
    this.resume = resume?.playerId === this.playerId ? resume : null;
    if (MODES[this.mode].teams) this.setTeam(this.resume?.team ?? await this.pickTeam());
    if (this.mode === 'ctf') this.flagField = new FlagField(this.scene);
    if (this.mode === 'snd') this.bombField = new BombField(this.scene);
    if (this.mode === 'dom') this.zones = new Zones(this.zoneApi);
    if (info) this.hud.update({ match: { roomName: info.name, startedAt: info.createdAt } });
    this.hud.update({ mode: this.mode, rules: this.rules });
    if (this.disposed) return;

    const spawn = this.pickSpawn();
    this.player.teleport(spawn, Math.atan2(spawn.x, spawn.z));
    // Kept so dispose() can wait for it: leaving halfway through joining would leave listeners behind.
    this.joining = this.net.join(() => this.fullState());
    await this.joining;
    if (this.disposed) return;

    this.joined = true;
    this.joinedAt = performance.now();
    this.career.start();
    this.hud.update({ connecting: false, paused: !this.locked });
    this.saveSession();
  }

  /** Join whichever team is smaller (Infection: the survivors; the round's record may turn us once it's here). */
  private async pickTeam(): Promise<Team> {
    if (zombieMode(this.mode)) return SURVIVORS;
    const players = Object.values(await this.net.players().catch(() => ({})));
    const count = (t: Team) => players.filter((p) => p.team === t).length;
    const red = count('red');
    const blue = count('blue');
    if (red === blue) return Math.random() < 0.5 ? 'red' : 'blue';
    return red < blue ? 'red' : 'blue';
  }

  private setTeam(team: Team): void {
    if (team !== this.team) this.pinger.clear();
    this.team = team;
    this.color = teamInfo(team, this.mode).color;
    this.hud.update({ team });
    this.applyTraits();
    this.saveSession();
  }

  /** Change team and tell everyone (our record's colour goes with it) */
  private changeTeam(team: Team): void {
    this.setTeam(team);
    // (Still joining: our record is there already once the round's record can arrive and ask for this.)
    if (this.joined || this.joining) void this.net.sendState({ team, color: this.color });
  }

  /** Whether `id` (us, or anyone else) is a zombie (Infection) */
  private isZombie(id: string): boolean {
    return this.mode === 'inf' && (id === this.playerId ? this.team : this.players[id]?.team) === ZOMBIES;
  }

  private get zombie(): boolean {
    return this.isZombie(this.playerId);
  }

  /** Full health for `id`: the mode's, or a zombie's (more again for the round's first zombies) */
  private maxHealthOf(id: string): number {
    if (this.players[id]?.npc) return zombieHp(this.game.horde?.wave ?? 1);
    return this.isZombie(id) ? zombieHealth(this.rules.health, isAlpha(this.game.inf, id)) : this.rules.health;
  }

  /** What our side gives us: a zombie's speed, claws and health, or everyone's usual. Health itself is set on (re)spawning. */
  private applyTraits(): void {
    const zombie = this.zombie;
    this.player.speedScale = this.rules.speed * (zombie ? ZOMBIE_SPEED : 1);
    this.weapon.setClaws(zombie, ZOMBIE_COLOR);
    if (zombie) this.aimHeld = false;
    this.maxHp = this.maxHealthOf(this.playerId);
    this.hud.update({ maxHp: this.maxHp, claws: zombie });
  }

  /** Infection: the side someone joining the fight now plays on (once the zombies are out, theirs) */
  private infSideNow(): Team {
    return infPhaseOf(this.game.inf, this.game.startedAt, this.net.serverNow()) === 'live' ? ZOMBIES : SURVIVORS;
  }

  // ---------------------------------------------------------------- spectating

  get isSpectating(): boolean {
    return this.spectating;
  }

  /** Step out of the match and watch: no body, no hitboxes, not in the standings. */
  startSpectating(): void {
    if (this.spectating || !this.joined) return;
    this.spectating = true;
    this.endDown();
    this.specFree = false;
    this.specTarget = null;
    void this.dropFlag();
    void this.dropBomb();
    this.clearAbilities();
    this.weapon.releaseTrigger();
    this.triggerHeld = false;
    this.aimHeld = false;
    this.alive = false;
    this.hp = 0;
    this.respawnTimer = 0;
    this.hitSources.clear();
    this.specPos.copy(this.camera.position);
    this.hud.update({ death: null, hp: 0 });
    void this.net.sendState({ alive: false, hp: 0, spec: true, shield: false });
    this.cycleSpectate(1);
    this.hud.toast(this.touch ? 'Spectating · tap: next player' : 'Spectating · click: next player · right-click: previous');
  }

  /** Back into the fight: respawn as usual. */
  stopSpectating(): void {
    if (!this.spectating) return;
    this.spectating = false;
    this.specTarget = null;
    this.specKey = '';
    this.specLost = null;
    this.pov?.setFirstPerson(false);
    this.pov = null;
    this.hud.update({ spectate: null });
    void this.net.sendState({ spec: false });
    // Infection: back in as a zombie once they're out (a survivor can't hide in the stands).
    if (this.mode === 'inf' && this.team !== this.infSideNow()) this.changeTeam(this.infSideNow());
    // Search & Destroy: back in at the start of the next round (straight away early in this one). Horde: in a
    // break straight away, mid-wave once it's cleared (or the stands would be a way back from the dead).
    const snd = this.snd;
    if (snd && !canJoin(snd, this.net.serverNow())) this.sitOut();
    else if (this.mode === 'hrd' && hordePhaseOf(this.game.horde, this.net.serverNow()) === 'live') this.sitOut();
    else this.respawn();
  }

  /** The players we can follow: everyone alive who isn't spectating themselves. */
  private spectatable(): string[] {
    return [...this.remotes.entries()]
      .filter(([id, r]) => r.alive && !this.players[id]?.spec && !this.players[id]?.npc && (!this.watchingTeam || this.isAlly(id)))
      .map(([id]) => id)
      .sort();
  }

  /**
   * Follow the next (or previous) player. If whoever we were watching just dropped out of the list
   * (died, left, started spectating), that's the next one after where they were, not the first.
   */
  private cycleSpectate(step: 1 | -1): void {
    this.specLost = null;
    const ids = this.spectatable();
    if (!ids.length) {
      this.specTarget = null;
      this.specFree = true;
      return;
    }
    this.specFree = false;
    const current = this.specTarget;
    const i = current ? ids.indexOf(current) : -1;
    if (i >= 0) {
      this.specTarget = ids[(i + step + ids.length) % ids.length] ?? null;
    } else if (current) {
      // Where they'd sit in the (sorted) list: the next one after, or the one before.
      const after = ids.findIndex((id) => id > current);
      const next = step > 0 ? (after < 0 ? 0 : after) : (after < 0 ? ids.length : after) - 1;
      this.specTarget = ids[(next + ids.length) % ids.length] ?? null;
    } else {
      this.specTarget = ids[step > 0 ? 0 : ids.length - 1] ?? null;
    }
  }

  /**
   * Someone was killed: if it's who we're watching (or were, a moment ago: their death can arrive
   * before or after the kill), follow whoever killed them.
   */
  private followKiller(victim: string, killer: string): void {
    if (!this.spectating || this.replay || killer === victim) return;
    const lost = this.specLost;
    const watching = this.specTarget === victim || (lost?.id === victim && performance.now() - lost.at < 2_000);
    if (!watching || !this.spectatable().includes(killer)) return;
    this.specLost = null;
    this.specFree = false;
    this.specTarget = killer;
  }

  /**
   * Watch through the eyes of whoever we're following (see applyPov); with nobody to follow,
   * fly free on the movement keys.
   */
  private updateSpectator(dt: number): void {
    const target = this.specTarget ? this.remotes.get(this.specTarget) : null;
    if (this.specTarget && (!target || !target.alive || this.players[this.specTarget]?.spec)) {
      const lost = { id: this.specTarget, at: performance.now() };
      this.cycleSpectate(1);
      this.specLost = lost;
      return;
    }
    // Someone to watch again after flying around alone: go back to their eyes.
    if (this.specFree && this.spectatable().length) this.cycleSpectate(1);
    const cam = this.camera;
    if (target && !this.specFree) {
      this.specPos.copy(target.eyePosition());
    } else {
      // Free camera: look with the mouse, fly with the movement keys (sprint for speed).
      const k = this.player.keys;
      const held = (a: Action) => (k.has(settings.get().bindings[a]) ? 1 : 0);
      const forward = held('forward') - held('back');
      const strafe = held('right') - held('left');
      // E / jump climbs, crouch descends.
      const rise = (k.has('KeyE') || held('jump') ? 1 : 0) - held('crouch');
      const speed = (held('sprint') ? 24 : 11) * dt;
      const dir = cam.getWorldDirection(new THREE.Vector3());
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      this.specPos.addScaledVector(dir, forward * speed).addScaledVector(right, strafe * speed);
      this.specPos.y = THREE.MathUtils.clamp(this.specPos.y + rise * speed, 0.5, 60);
      this.specPos.x = THREE.MathUtils.clamp(this.specPos.x, -this.world.half, this.world.half);
      this.specPos.z = THREE.MathUtils.clamp(this.specPos.z, -this.world.half, this.world.half);
      cam.position.copy(this.specPos);
      cam.rotation.set(this.player.pitch, this.player.yaw, 0);
    }
    const view = { target: target && !this.specFree ? target.name : null, count: this.spectatable().length };
    const key = JSON.stringify(view);
    if (key !== this.specKey) {
      this.specKey = key;
      this.hud.update({ spectate: view });
    }
  }

  /** Move to the other team (pause menu). Respawns at the new team's side. */
  switchTeam(): void {
    if (!this.team || !this.joined || !MODES[this.mode].chooseTeams) return;
    // Never onto the bigger side: that's how teams get stacked. (Equal sides may be switched between: in a
    // game of two or three, being able to swap at all matters more than a one-player difference.)
    const other = otherTeam(this.team);
    // Everyone else on each side; we're the +1 on ours.
    const size = (t: Team) => Object.entries(this.players).filter(([id, p]) => p.team === t && !p.spec && id !== this.playerId).length;
    if (size(other) > size(this.team) + 1) {
      this.hud.toast(`${TEAM_INFO[other].name} team already has more players — teams stay even`);
      sfx.playDenied();
      return;
    }
    void this.dropFlag();
    void this.dropBomb();
    this.changeTeam(otherTeam(this.team));
    this.hud.toast(`Joined ${TEAM_INFO[this.team].name} team`);
    // Search & Destroy: mid-round, the new team's next round is the first one to play.
    const snd = this.snd;
    if (snd && this.alive && !canJoin(snd, this.net.serverNow())) this.sitOut();
    else if (this.alive) this.respawn();
  }

  /** A teammate (never ourselves). Teammates can't hurt each other. */
  private isAlly(id: string): boolean {
    return !!this.team && id !== this.playerId && this.players[id]?.team === this.team;
  }

  /** The player with the lowest id runs shared chores (pickups, flag returns). */
  private isLeader(): boolean {
    // The room's owner (lobby/{code}/hostId), which everyone reads from the same record. Working it
    // out from each client's own view of the players, two could lead at once for a moment.
    return this.ownerId === this.playerId;
  }

  /** The bot host's view of the game */
  private createBotHost(): BotHost {
    return new BotHost({
      selfId: this.playerId,
      net: this.net,
      joined: () => this.joined,
      physics: () => this.physics,
      map: () => this.map,
      rules: () => this.rules,
      game: () => this.game,
      roundOver: () => this.roundOver,
      players: () => this.players,
      bodyOf: (id) => {
        if (id === this.playerId) {
          const p = this.player.position;
          return { x: p.x, y: p.y, z: p.z, stance: this.player.stance, alive: this.alive && !this.spectating };
        }
        const r = this.remotes.get(id);
        const data = this.players[id];
        if (!r || !data || data.spec) return null;
        return { x: r.position.x, y: r.position.y, z: r.position.z, stance: data.stance ?? 'stand', alive: r.alive };
      },
      wallDistance: (ox, oy, oz, dx, dy, dz, max) => this.physics?.castRay({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, max)?.toi ?? max,
      groundBelow: (x, y, z) => this.groundBelow(new THREE.Vector3(x, y, z)),
      terrainAt: (x, z) => this.world.terrainAt(x, z),
      spawns: () => this.world.spawns,
      colorFor,
      creditKill: (killerId, victimTeam) => this.creditKiller(killerId, victimTeam),
      finishRound: (g, winner, name, reason) => this.finishRound(g, winner, name, reason),
      sites: () => this.siteSpots(),
      zones: () => {
        const at = this.zones?.places();
        return at ? this.zones!.view().map((z) => ({ ...z, ...at[z.id] })) : null;
      },
      roundSpawn: (id, team) => this.roundSpawnFor(id, team),
      endSndRound: (g, winner, why) => this.endSndRound(g, winner, why),
      headcount: () => this.headcount(),
      maxDamage,
      pickups: () => this.pickups.list(),
      scatterAround: (x, z, n) => this.pickups.scatterAround(x, z, n),
      place: (kind, actor) => (kind === 'turret' ? this.placeTurret(actor) : kind === 'wall' ? this.placeWall(actor) : this.placeMine(actor)) === true,
      throwFor: (botId, kind, eye, dir) => this.throwAs(botId, kind, eye, dir),
      landing: (kind, eye, dir) => {
        const { o, v } = throwVectors(eye, dir);
        const t = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, arcKind(kind), this.world.terrainAt);
        return { end: t.end, duration: t.duration };
      },
      arcOf: (kind, o, v) => {
        const t = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, arcKind(kind), this.world.terrainAt);
        return { end: t.end, duration: t.duration };
      },
      botRoster: () => this.botRoster,
      firesAt: (x, y, z) => this.fires.burning(new THREE.Vector3(x, y, z)).map((f) => ({ owner: f.owner, center: f.center, damage: f.damage, kind: f.kind })),
      notify: (text) => this.hud.toast(text),
      barriers: () => this.walls.list(),
      sightBlocked: (ax, ay, az, bx, by, bz) => {
        const a = _sightA.set(ax, ay, az);
        const b = _sightB.set(bx, by, bz);
        // Smoke: any cloud whose middle comes near the line between them.
        if (this.smoke.blocksLine(a, b)) return true;
        // Barriers: the only solids the map's occlusion grid doesn't know about.
        if (!this.walls.list().length) return false;
        const dir = b.clone().sub(a);
        const len = dir.length();
        this.botRay.set(a, dir.normalize());
        this.botRay.far = len;
        return this.botRay.intersectObjects(this.walls.meshes(), false).length > 0;
      },
    });
  }

  /**
   * A bot we play throws something. It goes out as the bot's event, which comes back to us and is drawn
   * like anyone's; a grenade's blast is ours to time and send for it.
   */
  private throwAs(botId: string, kind: BotThrow, eye: THREE.Vector3, dir: readonly [number, number, number]): void {
    const { o, v } = throwVectors(eye, dir);
    const id = randomId(8);
    this.net.sendEventAs(botId, { type: kind, id, o, v });
    if (kind === 'grenade') {
      const t = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, 'grenade', this.world.terrainAt);
      this.pendingBlasts.push({ id, at: performance.now() + t.duration * 1000, p: t.end, owner: botId });
    }
  }

  /** Fighting is paused while the round-over screen is up. */
  private get roundOver(): boolean {
    return !!this.game.ended;
  }

  private fullState(): PlayerState {
    return {
      name: this.name,
      color: this.color,
      ...(this.avatar ? { av: this.avatar } : {}),
      ...(this.team ? { team: this.team } : {}),
      gun: this.weapon.gun,
      ...(this.career.level !== null ? { lv: this.career.level, look: lookKey(this.career.look) } : {}),
      ...this.poseState(),
      hp: Math.max(0, this.hp),
      alive: this.alive,
      ...(this.revival.until !== null ? { down: this.revival.until } : {}),
      kills: this.kills,
      deaths: this.deaths,
      ...this.stats,
    };
  }

  private poseState(): Pose {
    const p = this.player.position;
    return {
      x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r3(this.player.yaw), pitch: r3(this.player.pitch), stance: this.player.stance,
      aim: this.player.aiming, rl: this.weapon.reloading, th: this.throws,
      am: `${this.weapon.ammo}/${this.weapon.reserve ?? ''}`,
    };
  }

  // ---------------------------------------------------------------- network

  private onPlayerAdded(id: string, data: PlayerState): void {
    this.players[id] = data;
    if (id === this.playerId) return;
    if (!this.character) return;
    this.remotes.get(id)?.dispose();
    const remote = new RemotePlayer(id, data, this.scene, this.character);
    remote.setVisible(!data.spec && !this.playback);
    remote.setNpc(!!data.npc);
    this.remotes.set(id, remote);
    if (this.joined && performance.now() - this.joinedAt > 1000 && !data.npc) this.hud.pushInfo(`${data.name} joined`);
  }

  private onPlayerChanged(id: string, data: PlayerState): void {
    this.players[id] = data;
    // One of our bots: keep its record whole on our side, for putting back after a reconnect.
    if (isBotId(id)) this.net.syncBotState(id, data);
    if (id === this.playerId) {
      // Kills are incremented by our victims, so take them from the server copy.
      const kills = data.kills || 0;
      if (kills > this.kills) {
        this.stats.streak += kills - this.kills;
        this.stats.best = Math.max(this.stats.best, this.stats.streak);
      }
      const changed = kills !== this.kills;
      // Gun Game: the gun follows the level up — and down, after a knifing.
      if (changed && this.rules.loadout === 'gungame') this.gunGameLevelUp(kills);
      this.kills = kills;
      // A refresh right after a kill should bring the kill back too.
      if (changed) this.saveSession();
      return;
    }
    const remote = this.remotes.get(id);
    remote?.setData(data);
    if (remote && !this.playback) remote.setVisible(!data.spec);
    // Recorded at the time the pose was taken, where known, so a replay isn't skewed by the trip here.
    if (!data.spec) this.recorder.pose(id, data, typeof data.t === 'number' ? data.t : this.net.serverNow());
  }

  private onPlayerRemoved(id: string): void {
    if (id === this.playerId) {
      // Offline: presence is re-registered when the connection recovers. Still connected, the server
      // took our record for another reason (a refreshed tab's old socket closing after the new one
      // had joined): put it back, or we'd play on invisible.
      if (this.joined && !this.offline && !this.disposed) this.net.reRegister().catch((err: unknown) => console.warn('Could not re-register', err));
      return;
    }
    const remote = this.remotes.get(id);
    // Their turrets and mines go with them.
    this.turrets.removeOwnedBy(id);
    this.mines.removeOwnedBy(id);
    if (remote) {
      if (!this.players[id]?.npc) this.hud.pushInfo(`${this.players[id]?.name || 'Someone'} left`);
      remote.dispose();
      this.remotes.delete(id);
    }
    this.remoteSteps.delete(id);
    this.pinger.forget(id);
    delete this.players[id];
  }

  private onEvent(evt: GameEvent): void {
    // Left behind by a sender whose tab closed before its own clean-up ran: long past mattering.
    if (typeof evt.t === 'number' && this.net.serverNow() - evt.t > STALE_EVENT_MS) return;
    // Hits on the bots we play are ours to apply.
    this.bots.onEvent(evt);
    // Server timestamp of the event, for the replay recording.
    const t = typeof evt.t === 'number' ? evt.t : this.net.serverNow();
    if (evt.type === 'shot' && evt.from !== this.playerId && evt.o && evt.e) {
      this.recorder.event({
        t, kind: 'shot', o: evt.o, e: evt.e, hit: !!(evt.hit || evt.hits), from: evt.from,
        ...(evt.w ? { w: evt.w } : {}), ...(evt.ends ? { ends: evt.ends } : {}),
      });
    } else if (evt.type === 'grenade' && evt.from !== this.playerId) {
      this.recorder.event({ t, kind: 'grenade', id: evt.id, o: evt.o, v: evt.v });
    } else if (evt.type === 'blast' && evt.from !== this.playerId) {
      this.recorder.event({ t, kind: 'blast', id: evt.id, p: evt.p });
    } else if (evt.type === 'smoke' && evt.from !== this.playerId) {
      this.recorder.event({ t, kind: 'smoke', id: evt.id, o: evt.o, v: evt.v });
    } else if (evt.type === 'kill') {
      this.recorder.event({ t, kind: 'kill', killer: evt.killer, victim: evt.victim, head: evt.head });
      this.followKiller(evt.victim, evt.killer);
    }

    if (evt.type === 'shot') {
      if (evt.from === this.playerId || !evt.o || !evt.e) return;
      // A turret's shot swings its head; a player's raises their gun.
      const turret = evt.tur ? this.turrets.get(evt.tur) : undefined;
      if (turret) {
        this.turrets.aimAt(turret, fromArr(evt.e));
        this.turrets.fired(turret);
      } else if (!evt.tur) {
        const shooter = this.remotes.get(evt.from);
        shooter?.showGun(evt.w && evt.w in GUNS ? evt.w : 'rifle');
        shooter?.noteShot();
        this.lastShotAt.set(evt.from, performance.now());
      }
      const origin = fromArr(evt.o);
      const gun = evt.w && evt.w in GUNS ? evt.w : 'rifle';
      const weapon: WeaponKind = evt.tur ? 'turret' : gun;
      for (const e of [evt.e, ...(evt.ends ?? [])]) {
        const end = fromArr(e);
        // (Watching the kill cam, the shots on screen are the replay's.)
        if (!this.killcam) {
          this.effects.tracer(origin, end, 0xffa27a);
          this.effects.impact(end, evt.hit || evt.hits ? 0xff3b3b : 0xffc35c);
        }
        this.debris.shot(origin, end);
      }
      // Watching through their eyes: their gun sounds like ours (centred), not like one fired beside our head.
      if (!this.killcam) {
        if (!evt.tur && this.seenThrough(evt.from)) sfx.playShot(0.7, gun);
        else sfx.playShot(1, gun, this.soundAt(origin));
      }
      // Turret shots never carry this; a player's can (at most a full shotgun blast per barrier or turret).
      if (evt.dep && !evt.tur) this.damageDeployables(evt.dep, evt.from, maxShotDamage(gun) * GUNS[gun].pellets);
      // Shotguns send damage per player hit; everything else a single hit. A shot from further
      // than its gun carries (with room for where we've moved since) can't have been at us.
      const pellets = evt.hits?.[this.playerId];
      const inRange = evt.tur || origin.distanceTo(this.player.position) <= GUNS[gun].range + 10;
      if (!inRange) { /* nothing to take */ }
      else if (pellets) this.takeDamage(pellets, evt.from, false, weapon, origin);
      else if (evt.hit === this.playerId) this.takeDamage(evt.dmg, evt.from, !!evt.head, weapon, origin);
    } else if (evt.type === 'grenade') {
      if (evt.from === this.playerId) return;
      this.grenades.launch(evt.id, simulateGrenade(fromArr(evt.o), fromArr(evt.v), this.world.colliders, 'grenade', this.world.terrainAt));
    } else if (evt.type === 'melee') {
      if (evt.from === this.playerId || !evt.o) return;
      const origin = fromArr(evt.o);
      // A zombie's claws are a slash too, as far as the body and the replays go.
      const claw = evt.w === 'claw';
      const knife = evt.w === 'knife' || claw;
      const heard = this.seenThrough(evt.from) ? { volume: 0.6, at: undefined } : this.heardFrom(origin);
      if (heard && knife) sfx.playKnife(heard.volume * 1.6, 0, heard.at);
      else if (heard) sfx.playSwing(heard.volume * 1.6, 0, heard.at);
      if (knife) {
        this.remotes.get(evt.from)?.noteKnife();
        this.recorder.event({ t, kind: 'knife', from: evt.from });
      }
      if (evt.hit === this.playerId) {
        if (claw) sfx.playMeleeHit(1);
        else if (knife) sfx.playKnifeHit(0.9);
        else sfx.playMeleeHit(0.9);
        this.takeDamage(evt.dmg, evt.from, !!evt.head, claw ? 'claw' : knife ? 'knife' : 'flag', origin);
      }
    } else if (evt.type === 'smoke') {
      if (evt.from === this.playerId) return;
      const arc = simulateGrenade(fromArr(evt.o), fromArr(evt.v), this.world.colliders, 'smoke', this.world.terrainAt);
      this.grenades.launch(evt.id, arc, 'smoke');
      this.pendingSmokes.push({ id: evt.id, at: performance.now() + arc.duration * 1000, p: arc.end });
    } else if (evt.type === 'molotov' || evt.type === 'flash' || evt.type === 'spit') {
      if (evt.from === this.playerId || !evt.o || !evt.v) return;
      const arc = simulateGrenade(fromArr(evt.o), fromArr(evt.v), this.world.colliders, 'impact', this.world.terrainAt);
      this.grenades.launch(evt.id, arc, evt.type);
      this.pendingThrown.push({ id: evt.id, kind: evt.type, owner: evt.from, at: performance.now() + arc.duration * 1000, p: arc.end });
    } else if (evt.type === 'turret') {
      if (evt.from === this.playerId) return;
      const color = new THREE.Color(shownColor(this.players[evt.from]?.color ?? evt.c ?? '#9aa6b8')).getHex();
      this.turrets.place(evt.id, evt.from, evt.x, evt.y, evt.z, evt.yaw, evt.until, color);
      sfx.playAbility(this.soundAt(new THREE.Vector3(evt.x, evt.y, evt.z)));
    } else if (evt.type === 'mine') {
      // Quietly: enemies only find out by seeing it.
      if (evt.from === this.playerId) return;
      this.addMine(evt.id, evt.from, evt.x, evt.y, evt.z, evt.until);
    } else if (evt.type === 'revive') {
      if (!this.isAlly(evt.from) && evt.from !== this.playerId) return;
      const who = (id: string) => (id === this.playerId ? 'You' : this.players[id]?.name ?? 'Someone');
      if (evt.who === this.playerId && this.revival.isDown) {
        this.getUp(REVIVE_HEALTH);
        this.hud.toast(`${who(evt.from)} got you up`);
      } else {
        this.hud.pushInfo(`${who(evt.from)} got ${who(evt.who)} back up`);
      }
    } else if (evt.type === 'ping') {
      this.pinger.onEvent(evt);
    } else if (evt.type === 'emote') {
      const def = emoteOf(evt.k);
      const r = this.remotes.get(evt.from);
      if (!def || !r) return;
      r.playEmote(def.kind);
      if (this.standing && r.position.distanceTo(this.player.position) < 25) {
        this.hint('emote', () => `${this.players[evt.from]?.name ?? 'Someone'} says hi — ${this.touch ? 'tap ☺' : `hold ${inputName('emote')}`} for emotes`);
      }
    } else if (evt.type === 'scan') {
      if (evt.from === this.playerId || !evt.p) return;
      const at = fromArr(evt.p);
      this.scanFx.emit(at, evt.r);
      if (this.alive && !this.isAlly(evt.from) && this.player.position.distanceTo(at) <= evt.r) {
        this.hud.toast("You've been scanned — they can see you through walls");
        sfx.playDenied();
      }
    } else if (evt.type === 'blast') {
      if (evt.from === this.playerId) return;
      const at = fromArr(evt.p);
      if (evt.mine) this.mines.remove(evt.id);
      if (evt.dep) this.damageDeployables(evt.dep, evt.from, evt.mine ? MINE_DAMAGE : GRENADE_DAMAGE);
      this.grenades.explode(evt.id, at, GRENADE_RADIUS);
      this.liftBodies(at);
      sfx.playExplosion(1, this.soundAt(at));
      const dmg = evt.hits?.[this.playerId];
      if (dmg) this.takeDamage(dmg, evt.from, false, evt.mine ? 'mine' : 'grenade', at);
    } else if (evt.type === 'kill') {
      this.shoveBody(evt.victim, evt.killer, evt.head, evt.weapon ?? 'rifle');
      const victim = this.players[evt.victim] ?? UNKNOWN_PLAYER;
      // No killer means they took themselves out (their own grenade): name them on both sides.
      const killer = evt.killer ? this.players[evt.killer] ?? UNKNOWN_PLAYER : victim;
      const mine = evt.killer === this.playerId || evt.victim === this.playerId;
      const teamOf = (id: string) => (id === this.playerId ? this.team : this.players[id]?.team) ?? null;
      // Horde's zombies go down by the dozen: only ours make the feed.
      if (!this.players[evt.victim]?.npc || mine) this.hud.pushKill(killer, victim, evt.head, mine, evt.weapon ?? 'rifle', {
        killerTeam: teamOf(evt.killer),
        victimTeam: teamOf(evt.victim),
        me: evt.victim === this.playerId ? 'victim' : evt.killer === this.playerId ? 'killer' : null,
      });
      if (evt.killer === this.playerId && evt.victim !== this.playerId) {
        sfx.playKill();
        this.hud.killConfirm(victim.name, !!evt.head);
        buzz(BUZZ.kill);
        // (Horde heals at the end of each wave instead: a kill a second would make everyone unkillable.)
        if (this.mode !== 'hrd') this.healForKill();
        this.onOwnKill(evt.victim, evt.head, t);
      }
      // Gun Game: knifed, you go down a level (your kills are your level). Our record, so we do it.
      if (this.rules.loadout === 'gungame' && evt.victim === this.playerId && evt.weapon === 'knife' && evt.killer !== this.playerId && this.kills > 0) {
        this.hud.toast('Knifed — down a level');
        this.net.demoteKill(this.playerId).catch((err: unknown) => console.warn('Could not take the level', err));
      }
    }
  }

  /**
   * Modes that decide what you hold: the Gun Game ladder starts on its first gun, Sniper Only is snipers,
   * a two-gun loadout puts its second a switch away, and Roulette spins for a gun (again each life).
   */
  private applyLoadout(): void {
    const { loadout } = this.rules;
    const [first, second] = loadoutGuns(loadout);
    if (loadout === 'gungame') this.weapon.setForcedGun(gunGameGun(0));
    else if (loadout === 'random') this.weapon.setForcedGun(rouletteGun());
    else if (first) this.weapon.setForcedGun(first, second ?? null);
  }

  /** The mode's movement, gravity and health (custom mode rules). */
  private applyRules(): void {
    this.player.gravityScale = this.rules.gravity;
    setThrowGravity(this.rules.gravity);
    // Everyone else's head, as big as the mode makes it (each remote player picks it up on its next frame).
    setHeadSize(this.rules.headSize);
    this.applyTraits();
    this.hp = this.maxHp;
    this.hud.update({ hp: this.hp });
  }

  /** Zombies' bodies, before the first one turns up (they'd be fetched then anyway) */
  private fetchZombies(): void {
    if (zombieMode(this.mode)) loadModels('zombies').catch((err: unknown) => console.warn('Could not load the zombies', err));
  }

  /** Roulette: a new life, a new gun (said out loud when it's a change). */
  private spinRoulette(): void {
    const before = this.weapon.gun;
    this.weapon.setForcedGun(rouletteGun());
    if (this.weapon.gun !== before) this.hud.toast(`Roulette: ${GUNS[this.weapon.gun].name}`);
  }

  /** Gun Game: a kill hands us the next gun on the ladder. */
  private gunGameLevelUp(kills: number): void {
    const gun = gunGameGun(kills);
    if (gun === this.weapon.gun && kills < GUN_GAME_LADDER.length) return;
    if (kills >= GUN_GAME_LADDER.length) return;
    this.weapon.setForcedGun(gun);
    this.aimHeld = false;
    const left = GUN_GAME_LADDER.length - kills;
    this.hud.toast(`Level ${kills + 1}: ${GUNS[gun].name} · ${left} to go`);
    sfx.playSwitch();
  }

  /** A grenade went off: bodies lying close by get thrown (the living ones are handled by damage). */
  private liftBodies(at: THREE.Vector3): void {
    this.debris.blast(at, GRENADE_RADIUS);
    for (const r of this.remotes.values()) {
      if (!r.alive && r.position.distanceTo(at) < GRENADE_RADIUS * 1.2) r.knockback(at, 9, false, true);
    }
  }

  /** A kill: push the victim's body away from the killer, harder for heavy guns (ragdoll). */
  private shoveBody(victimId: string, killerId: string, head: boolean, weapon: WeaponKind): void {
    const body = this.remotes.get(victimId);
    if (!body) return;
    const from = killerId === this.playerId ? this.player.position : this.remotes.get(killerId)?.position;
    if (!from || killerId === victimId) return;
    body.knockback(from, KNOCKBACK[weapon] ?? 3, head, weapon === 'grenade' || weapon === 'mine');
  }

  /** Connection dropped or came back: tell the player, and hold pose updates while offline. */
  private onConnection(connected: boolean): void {
    if (!this.joined || this.offline === !connected) return;
    this.offline = !connected;
    // Resend the whole pose once we're back.
    if (connected) this.lastPose = null;
    this.hud.update({ offline: this.offline });
    this.hud.pushInfo(connected ? 'Back online' : 'Connection lost');
  }

  /** Show a tip once per browser. */
  private hint(id: HintId, text: () => string): void {
    if (hints.once(id)) this.hud.toast(text());
  }

  /** Every kill gives back half of full health (never above full), as a reward for winning the fight. */
  /** Heal up to full health, with the green "+N" on the HUD. */
  private heal(amount: number): void {
    if (!this.standing || this.roundOver) return;
    const gain = Math.min(amount, this.maxHp - this.hp);
    if (gain <= 0) return;
    this.hp += gain;
    this.hud.update({ hp: this.hp, heal: { n: (this.hud.get().heal?.n ?? 0) + 1, amount: gain } });
    void this.net.sendState({ hp: this.hp });
  }

  private healForKill(): void {
    if (!this.alive || this.roundOver) return;
    const max = this.maxHp;
    const amount = Math.min(Math.round(max * KILL_HEAL), max - this.hp);
    if (amount <= 0) return;
    this.hp += amount;
    this.hud.update({ hp: this.hp, heal: { n: (this.hud.get().heal?.n ?? 0) + 1, amount } });
    void this.net.sendState({ hp: this.hp });
  }

  /** Feed our kills into the highlight tracker. */
  private onOwnKill(victim: string, head: boolean, t: number): void {
    if (this.roundOver) return;
    if (isBotId(victim)) this.botKills++;
    if (this.mode === 'hrd') this.shop.onKill(this.players[victim]?.kind);
    let stoppedCarrier = false;
    if (this.team) {
      const drop = this.lastDrop[this.team];
      stoppedCarrier = this.game.flags[this.team]?.by === victim
        || (drop?.id === victim && performance.now() - drop.at < 2_000);
    }
    if (this.carry) this.carry.kills++;
    const { chain, streak } = this.moments.onKill(t, { head, stoppedCarrier });
    if (chain === 2) this.career.noteMultikill();
    this.announceKill(chain, streak);
  }

  /** Multi-kill and streak call-outs: a banner (minor, so it never covers an objective one) and a stinger. */
  private announceKill(chain: number, streak: number): void {
    const names: Record<number, string> = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUAD KILL' };
    if (chain >= 2) {
      this.hud.announceMinor(names[chain] ?? 'RAMPAGE', chain >= 5 ? `${chain} kills` : '');
      sfx.playMultiKill(chain);
    } else if (streak >= 5 && streak % 5 === 0) {
      this.hud.announceMinor(`${streak} KILL STREAK`, streak >= 10 ? 'Unstoppable' : 'On fire');
      sfx.playStreak();
    }
  }

  // ---------------------------------------------------------------- rounds

  /**
   * Back after a refresh, in the same round we left: pick the score up where it was. (The room
   * saw our old record go and this one arrive; to it we're the same player a moment later.)
   */
  /** @returns whether we came back to the round we left */
  private restoreSession(round: number): boolean {
    const s = this.resume;
    this.resume = null;
    if (!s || s.round !== round) return false;
    this.kills = s.kills;
    this.deaths = s.deaths;
    this.stats = { ...EMPTY_STATS, ...s.stats };
    this.shop.restore(s.shop);
    this.lastStatsKey = '';
    this.hud.update({ myMatch: this.myMatch });
    this.net.sendState({ kills: this.kills, deaths: this.deaths, ...this.stats })
      .catch((err: unknown) => console.warn('Could not restore our score', err));
    return true;
  }

  /** What a refresh of this tab should come back to (see game/session.ts) */
  private saveSession(): void {
    if (!this.joined) return;
    rememberSession({
      roomCode: this.roomCode, playerId: this.playerId, team: this.team, round: this.game.round,
      kills: this.kills, deaths: this.deaths, stats: { ...this.stats },
      ...(this.mode === 'hrd' ? { shop: this.shop.save() } : {}),
    });
  }

  private onGame(next: GameState): void {
    const prev = this.game;
    this.game = next;
    const first = !this.gameLoaded;
    this.gameLoaded = true;
    const newRound = !first && next.round > prev.round;
    const resumed = first && this.restoreSession(next.round);

    // Every round has its own map. A late joiner may also find the room has moved on from the lobby's seed.
    if (next.seed) {
      const spec = this.roomSpec(next);
      if (!sameMap(spec, this.mapSpec) || !this.map) this.loadMap(spec);
      else if (first || next.mapHash !== prev.mapHash) this.checkMapHash();
    }
    // The owner changed the mode: switch before the new round respawns us.
    if (next.rules) {
      const rules = normalizeRules(next.rules, next.rules.base);
      if (!sameRules(rules, this.rules)) this.setRules(rules, !first);
    }
    // Build the next round's map while the results are up.
    if (next.ended?.nextSeed) prefetchMap(this.specFor(next.ended.nextSeed));

    if (next.ended && (first || !prev.ended || newRound)) {
      this.endedAt = next.ended.at ?? this.net.serverNow();
      this.triggerHeld = false;
      if (!first) {
        this.announceWinner();
        this.recordRanking();
      }
    }
    if (next.overtime && !prev.overtime && !first && !next.ended) {
      this.hud.announce('OVERTIME', 'Level at the buzzer — the next point wins', 3500);
      sfx.playLeadGained();
    }
    if (newRound) this.startRound(!!prev.warm);

    if (this.mode === 'ctf') {
      const now = performance.now();
      const t = this.net.serverNow();
      for (const team of TEAMS) {
        const was = placementOf(prev.flags[team]);
        const is = placementOf(next.flags[team]);
        if (!this.playback) this.flagField?.set(team, is);
        // When it was dropped, on the server's clock: the record says (so a new referee doesn't restart
        // the countdown); a record from before that field has it from when we saw it land.
        if (is.at !== 'ground') delete this.flagDroppedAt[team];
        else if (first || !samePlacement(was, is)) this.flagDroppedAt[team] = next.flags[team]?.at ?? t;
        if (!samePlacement(was, is)) this.recorder.event({ t, kind: 'flag', team, placement: is });
        if (was.at === 'carried' && is.at !== 'carried') this.lastDrop[team] = { id: was.carrier, at: now };
        // Our flag run starts when we pick up their flag.
        if (team !== this.team && is.at === 'carried' && is.carrier === this.playerId && was.at !== 'carried') {
          this.carry = { since: t, kills: 0 };
        } else if (team !== this.team && is.at !== 'carried' && was.at === 'carried' && was.carrier === this.playerId) {
          if (is.at === 'ground') this.carry = null;
        }
        if (!first && !newRound) this.announceFlag(team, was, is);
      }
    }
    if (this.mode === 'snd') this.onSnd(prev.snd, next.snd, first);
    if (this.mode === 'inf' && first) this.joinInfection(resumed);
    if (this.mode === 'hrd') this.onHorde(prev.horde, next.horde, first);
    if (!first && !newRound) this.zones?.changed(prev.dom, next.dom);
    this.refreshScore();
  }

  /**
   * The round just ended: add our part of it to the global leaderboard (and our Discord server's). Only rounds we were
   * playing in (not spectating, not joined during the results) count, once each.
   */
  private recordRanking(): void {
    const ended = this.game.ended;
    if (!ended || this.spectating || this.rankedRound === this.game.round) return;
    if (this.kills + this.deaths + this.stats.captures === 0 && performance.now() - this.joinedAt < 60_000) return;
    this.rankedRound = this.game.round;
    // Bots can't be farmed for rank: a kill on one counts a quarter, and only a round played against
    // another person can be won.
    const people = Object.entries(this.players).some(([id, p]) => id !== this.playerId && !isBotId(id) && !p.spec);
    const won = people && ended.winner !== 'draw' && (this.team ? ended.winner === this.team : ended.winner === this.playerId);
    const kills = this.kills - this.botKills + Math.floor(this.botKills / 4);
    // The database rules cap what one round can add (see leaderboard.ts); over the cap the whole round would be refused.
    const result = { kills: Math.max(0, Math.min(100, kills)), deaths: Math.min(100, this.deaths), captures: Math.min(10, this.stats.captures), won };
    this.finishCareer(ended.winner, scoreOf({ ...result, wins: won ? 1 : 0 }));
    recordRound(this.profileId, this.name, result, this.guildId)
      .catch((err: unknown) => console.warn('Could not update the leaderboard', err));
  }

  /** The round's part in our challenges and level, shown with the results. `score`: what it adds to the leaderboard. */
  private finishCareer(winner: string, score: number): void {
    const { round } = this.game;
    const won = winner === (this.team ?? this.playerId);
    if (won && this.mode === 'hrd') this.career.noteWave(this.game.horde?.wave ?? 0);
    const { headshots, damage, best, captures } = this.stats;
    this.career.finishRound({
      kills: this.kills, headshots, damage: Math.round(damage), streak: best, won,
      captures: this.mode === 'ctf' ? captures : 0, bombs: this.mode === 'snd' ? captures : 0,
    }, score).then((gains) => {
      if (this.game.round === round) this.hud.update({ gains });
    }).catch((err: unknown) => console.warn('Could not count the round', err));
  }

  private announceWinner(): void {
    const ended = this.game.ended;
    if (!ended) return;
    this.stopRoundBed();
    if (ended.winner === 'draw') {
      this.hud.pushInfo('The round is a draw');
      sfx.playRoundEnd('draw');
      return;
    }
    const won = this.team ? ended.winner === this.team : ended.winner === this.playerId;
    sfx.playRoundEnd(won ? 'won' : 'lost');
    this.hud.pushInfo(this.mode === 'hrd' ? (ended.winner === SURVIVORS ? 'The horde is beaten!' : `Overrun on wave ${this.game.horde?.wave ?? 0}`)
      : this.mode === 'inf' ? `The ${ended.name.toLowerCase()} win the round` : this.team ? `${ended.name} team wins the round` : `${ended.name} wins the round`);
  }

  /** Feed messages for flags changing hands. */
  private announceFlag(team: Team, was: FlagPlacement, is: FlagPlacement): void {
    if (samePlacement(was, is)) return;
    const flag = `${TEAM_INFO[team].name} flag`;
    const who = (id: string) => (id === this.playerId ? 'You' : this.players[id]?.name || 'Someone');
    const ours = team === this.team;
    if (is.at === 'carried') {
      this.hud.pushInfo(`${who(is.carrier)} took the ${flag}`);
      if (is.carrier === this.playerId) {
        sfx.playPickup();
        this.hud.announce('FLAG TAKEN', `Guns stowed — swing the flag to fight · run it home · ${this.touch ? '✋' : inputName('interact')} to drop it`);
      } else if (ours) {
        sfx.playDenied();
        this.hud.announce('YOUR FLAG IS GONE', `${who(is.carrier)} has it`);
      }
    } else if (was.at === 'carried' && is.at === 'ground') {
      this.hud.pushInfo(`${who(was.carrier)} dropped the ${flag}`);
    } else if (was.at === 'carried' && is.at === 'base') {
      this.hud.pushInfo(`${who(was.carrier)} captured the ${flag}!`);
      if (!ours) {
        sfx.playKill();
        this.hud.announce('CAPTURED', `${who(was.carrier)} scored`);
      } else {
        this.hud.announce('ENEMY SCORED', '');
      }
    } else if (is.at === 'base') {
      this.hud.pushInfo(`The ${flag} was returned`);
      if (ours) this.hud.announce('FLAG RETURNED', '');
    }
  }

  /** A new round began (on a new map): everyone resets their own score and respawns. */
  /** @param warmedUp the last was a warm-up: this is the match itself, starting */
  private startRound(warmedUp = false): void {
    this.stopReplay();
    this.hud.clearToasts();
    this.pinger.clear();
    this.kills = 0;
    this.botKills = 0;
    this.applyLoadout();
    this.deaths = 0;
    this.stats = { ...EMPTY_STATS };
    this.shop.reset();
    this.career.resetRound();
    this.hud.update({ gains: null });
    this.myMatch = { ...EMPTY_MY_MATCH };
    this.flagHomeToast = false;
    this.moments.reset();
    this.recorder.reset();
    this.carry = null;
    this.lastDrop = {};
    // Everyone's back on zero: nobody leads until someone scores.
    this.ffaLeader = null;
    this.leadKnown = false;
    this.clearAbilities();
    this.hud.update({ myMatch: this.myMatch });
    // Infection: everyone starts the round a survivor.
    this.infected = false;
    this.infAnnounced = { outbreak: false, last: '' };
    this.lastTick = -1;
    this.waveAnnounced = '';
    if (zombieMode(this.mode) && this.team !== SURVIVORS) this.changeTeam(SURVIVORS);
    this.respawn(this.roundSpawnFor(this.playerId, this.team));
    this.bots.startRound();
    // Pickups were placed for the old walls. The leader clears them before its spawner (same client,
    // writes in order) restocks the new map; it's also the client that spawns them, so nobody else's are lost.
    // It also sweeps up events left behind by senders whose tabs closed before their own clean-up ran.
    if (this.isLeader()) {
      this.net.clearPickups().catch((err: unknown) => console.warn('Could not clear the old pickups', err));
      this.net.clearDeployables().catch((err: unknown) => console.warn('Could not clear the old barriers', err));
      this.net.sweepEvents(STALE_EVENT_MS).catch((err: unknown) => console.warn('Could not sweep old events', err));
    }
    this.myWalls.clear();
    this.cloakUntil = 0;
    this.hud.update({ cloaked: false });
    void this.net.sendState({ kills: 0, deaths: 0, shield: false, cloak: false, moment: null, ...this.stats });
    const map = this.hud.get().map;
    this.hud.toast(warmedUp ? `The match is on — ${zombieMode(this.mode) ? 'find a spot to hold' : 'fight!'}`
      : `Round ${this.game.round + 1}${map ? ` · ${map.name}` : ''} — ${zombieMode(this.mode) ? 'find a spot to hold' : 'fight!'}`);
    sfx.playRoundStart();
  }

  /**
   * Play by new rules (the owner restarted the match with another mode). Teams and the flags come
   * and go with the mode; our stats and spawn are reset by the new round that comes with it.
   * @param announce say so (not when we find a room already on other rules as we join)
   */
  private setRules(rules: ModeRules, announce: boolean): void {
    const wasCtf = this.mode === 'ctf';
    /** Sides the mode decided (Infection, Horde): never even, so they're shared out afresh for another team mode */
    const wasFixed = MODES[this.mode].teams && !MODES[this.mode].chooseTeams;
    const wasSame = this.mode === rules.base;
    // Bots rejoin under the new rules (teams may have come or gone, the skill may differ).
    if (this.joined) this.bots.rulesChanged();
    this.rules = rules;
    this.mode = rules.base;
    this.infected = false;
    this.applyRules();
    this.fetchZombies();
    if (zombieMode(this.mode)) {
      // Everyone starts as a survivor.
      if (this.team !== SURVIVORS || !wasSame) this.changeTeam(SURVIVORS);
    } else if (MODES[this.mode].teams && (!this.team || wasFixed)) {
      // Everyone picks at the same moment, so split by sorted id rather than by who's on which team now.
      const ids = Object.keys({ ...this.players, [this.playerId]: true }).sort();
      this.setTeam(ids.indexOf(this.playerId) % 2 === 0 ? 'red' : 'blue');
      void this.net.sendState({ team: this.team!, color: this.color });
    } else if (!MODES[this.mode].teams && this.team) {
      this.team = null;
      this.color = colorFor(this.playerId);
      this.hud.update({ team: null });
      void this.net.sendState({ team: null, color: this.color });
    }
    if (this.mode === 'ctf' && !this.flagField) this.flagField = new FlagField(this.scene);
    else if (this.mode !== 'ctf' && wasCtf) {
      this.flagField?.dispose();
      this.flagField = null;
    }
    if (this.mode === 'snd' && !this.bombField) this.bombField = new BombField(this.scene);
    else if (this.mode !== 'snd' && this.bombField) {
      this.bombField.dispose();
      this.bombField = null;
    }
    if (this.mode === 'dom') this.zones ??= new Zones(this.zoneApi);
    else {
      this.zones?.dispose();
      this.zones = null;
    }
    this.sitesKey = '';
    this.sndKey = '';
    this.channel = null;
    this.hud.update({ mode: this.mode, rules });
    if (announce) this.hud.announce(rules.name.toUpperCase(), goalOf(rules));
  }

  // ---------------------------------------------------------------- bots (room owner)

  /** The room's bots for the owner's panel: each entry, and how its bot is doing */
  botRows(): BotRow[] {
    return rosterEntries(this.botRoster).map(([slot, s]) => {
      const id = this.bots.playerOf(slot);
      const p = id ? this.players[id] : undefined;
      return {
        slot, name: botName(s), base: s.base, skill: s.skill, team: s.team ?? null,
        playing: !!p, actualTeam: p?.team ?? null, kills: p?.kills ?? 0, deaths: p?.deaths ?? 0,
      };
    });
  }

  private get ownsRoom(): boolean {
    return !!this.hud.get().owner?.me;
  }

  /** Owner: one more bot at `skill` (on `team`, or whichever side needs it). Joins mid-game. */
  async addBot(skill: BotSkill, team: Team | null = null): Promise<void> {
    if (!this.ownsRoom || Object.keys(this.botRoster).length >= MAX_BOTS) return;
    const taken = [...Object.values(this.botRoster).map((s) => s.base), ...Object.values(this.players).map((p) => p.name)];
    const slot: BotSlot = { base: pickBase(taken), skill, at: Date.now(), ...(team ? { team } : {}) };
    await this.net.setBotSlot(newSlotId(), slot);
  }

  /** Owner: change a bot's level (its name follows) or team */
  async editBot(slotId: string, change: { skill?: BotSkill; team?: Team | null }): Promise<void> {
    const slot = this.botRoster[slotId];
    if (!this.ownsRoom || !slot) return;
    const next: BotSlot = { ...slot, ...(change.skill ? { skill: change.skill } : {}) };
    if (change.team !== undefined) {
      if (change.team) next.team = change.team;
      else delete next.team;
    }
    await this.net.setBotSlot(slotId, next);
  }

  async removeBot(slotId: string): Promise<void> {
    if (!this.ownsRoom) return;
    await this.net.removeBotSlot(slotId);
  }

  async removeAllBots(): Promise<void> {
    if (!this.ownsRoom) return;
    await this.net.clearBotSlots();
  }

  /** Room owner only (the pause menu offers it): end this round now and start over with `rules` on `map`. */
  async restartMatch(rules: ModeRules, map: MapSpec): Promise<void> {
    if (!this.hud.get().owner?.me) return;
    await this.net.restartMatch(rules, map, this.net.serverNow());
  }

  /** The last-30-seconds music: on while the clock is in the red, faster as it runs out. */
  private updateRoundBed(): void {
    const clock = this.hud.get().clock;
    const on = !!clock && clock.urgent && !this.roundOver && this.joined;
    if (on) {
      if (!this.roundBedOn) sfx.startRoundBed();
      this.roundBedOn = true;
      sfx.setRoundBedUrgency(1 - clock.left / CLOCK_WARNING);
    } else if (this.roundBedOn) {
      this.stopRoundBed();
    }
  }

  private stopRoundBed(): void {
    if (!this.roundBedOn) return;
    this.roundBedOn = false;
    sfx.stopRoundBed();
  }

  /** How long the round-over screens last: results, then the MVP replay if there is an MVP. */
  private intermissionMs(): number {
    return (RESULTS_TIME + (this.game.ended?.mvp ? MVP_TIME : 0)) * 1000;
  }

  /**
   * The map of a later round here, on `seed`. The size and version are the room's: the classic map's own
   * spec has version 0, which no build can make another map with.
   */
  private specFor(seed: string): MapSpec {
    const { size = this.mapSpec.size, gen = this.mapSpec.gen || GENERATOR_VERSION } = this.game;
    return specForMode({ seed: normalizeSeed(seed) || CLASSIC_SEED, size, gen }, this.rules.base);
  }

  /** The next round, from zero, on map `seed` (inside a transaction). */
  private beginRound(g: GameState, seed: string): void {
    g.round += 1;
    g.seed = seed;
    g.size ??= this.mapSpec.size;
    g.gen ??= this.mapSpec.gen || GENERATOR_VERSION;
    // The next map follows the mode: asymmetric, unless it's Capture the Flag.
    if (asymFor(this.rules.base) && seed !== CLASSIC_SEED) g.asym = true;
    else delete g.asym;
    delete g.mapHash;
    g.startedAt = this.net.serverNow();
    delete g.ended;
    delete g.overtime;
    if (g.warm) delete g.warm;
    g.score = {};
    g.flags = {};
    delete g.snd;
    delete g.inf;
    delete g.horde;
    delete g.dom;
  }

  /** Vote for the next map (`i`: which of the choices), while the results are up. */
  voteMap(i: number): void {
    const { round, ended } = this.game;
    if (!ended?.choices?.[i] || ended.votes?.[this.playerId] === i) return;
    sfx.playChannelTick();
    this.net.mutateGame((g) => g.round === round && !!g.ended && castVote(g.ended, this.playerId, i))
      .catch((err: unknown) => console.warn('Could not vote for a map', err));
  }

  /** Alone in the room, the round is a warm-up; with company, the match starts (see warmup.ts). */
  private updateWarmUp(): void {
    const { warm, round, ended } = this.game;
    if (warm === false || ended || !this.gameLoaded || !this.joined || this.offline) return;
    const players = Object.entries(this.players).filter(([id, p]) => !p.npc && !(id === this.playerId ? this.spectating : p.spec)).length;
    // Say so as they arrive.
    const starting = !!warm && players > 1;
    if (starting && !this.warmStarting) this.hud.toast(`Match starts in ${WARM_START} seconds`);
    this.warmStarting = starting;
    const call = this.warmUp.decide({ warm: !!warm, mode: this.mode, players, scored: this.hasPoints(this.game), now: performance.now() / 1000 });
    if (!call || this.warmBusy || !this.isLeader() || performance.now() - this.joinedAt < REFEREE_GRACE_MS) return;
    this.warmBusy = true;
    this.net.mutateGame((g) => {
      if (g.round !== round || g.ended || g.warm === false || !!g.warm !== (call === 'start')) return false;
      if (call === 'warm') g.warm = true;
      else this.beginRound(g, g.seed ?? this.mapSpec.seed);
      return true;
    })
      .catch((err: unknown) => console.warn('Could not update the warm-up', err))
      .finally(() => { this.warmBusy = false; });
  }

  /** Whoever's intermission runs out first starts the next round, on the map picked when the last one ended. */
  private requestNextRound(): void {
    const round = this.game.round;
    if (this.nextRoundRequested === round) return;
    this.nextRoundRequested = round;
    let seed = '';
    this.net.mutateGame((g) => {
      if (g.round !== round || !g.ended) return false;
      seed = g.ended.nextSeed || randomSeed();
      this.beginRound(g, seed);
      return true;
    })
      .then((committed) => {
        if (!committed) return;
        // The lobby should list the new map. (The old map's pickups are cleared by the leader when it
        // starts the round, so they can't be swept away after its spawner has restocked the new map.)
        this.net.setLobbyMap(this.specFor(seed))
          .catch((err: unknown) => console.warn('Could not update the lobby map', err));
      })
      .catch((err: unknown) => console.warn('Could not start the next round', err));
  }

  /**
   * Mark the round as over (inside a transaction). Also picks the maps to vote on and the MVP here,
   * so every client shows the same ones.
   */
  private finishRound(g: GameState, winner: string, name: string, reason: 'time' | 'score'): void {
    // Nothing counts in a warm-up.
    if (g.warm) return;
    const choices = mapChoices(g.seed ?? this.mapSpec.seed, randomSeed);
    const mvp = this.pickMvp();
    g.ended = { winner, name, reason, at: this.net.serverNow(), choices, nextSeed: leading({ choices })!, ...(mvp ? { mvp } : {}) };
  }

  /** End the round if `winner` (a player id in FFA, a team otherwise) is still in this one. */
  private endRound(round: number, winner: string, name: string): void {
    this.net.mutateGame((g) => {
      if (g.round !== round || g.ended) return false;
      this.finishRound(g, winner, name, 'score');
      return true;
    }).catch((err: unknown) => console.warn('Could not end the round', err));
  }

  /** One point for `team`; the point that reaches the limit ends the round. */
  private addTeamScore(team: Team): void {
    const round = this.game.round;
    const limit = this.rules.limit;
    this.net.mutateGame((g) => {
      if (g.round !== round || g.ended) return false;
      const score = (g.score[team] ?? 0) + 1;
      g.score[team] = score;
      // The limit, or the first point of overtime, wins it.
      if (score >= limit || g.overtime) this.finishRound(g, team, TEAM_INFO[team].name, g.overtime ? 'time' : 'score');
      return true;
    }).catch((err: unknown) => console.warn('Could not add score', err));
  }

  /** Domination's points (inside a transaction): first to the limit wins, or ahead in overtime; level there, it goes on. */
  private payTeams(g: GameState, red: number, blue: number): void {
    const score = { red: (g.score.red ?? 0) + red, blue: (g.score.blue ?? 0) + blue };
    Object.assign(g.score, score);
    if (score.red === score.blue || (!g.overtime && Math.max(score.red, score.blue) < this.rules.limit)) return;
    const team: Team = score.red > score.blue ? 'red' : 'blue';
    this.finishRound(g, team, TEAM_INFO[team].name, g.overtime ? 'time' : 'score');
  }

  /** Everyone on their feet, for Domination's zones */
  private zoneBodies(): { id: string; team: Team | null; x: number; y: number; z: number }[] {
    const out = Object.entries(this.players)
      .filter(([id, p]) => id !== this.playerId && !p.spec && isUp(p))
      .map(([id, p]) => ({ id, team: p.team ?? null, x: p.x, y: p.y, z: p.z }));
    if (this.joined && !this.spectating && this.standing) {
      const { x, y, z } = this.player.position;
      out.push({ id: this.playerId, team: this.team, x, y, z });
    }
    return out;
  }

  /** Who's ahead right now: a team, a player id, or 'draw'. */
  private standings(g: GameState): [winner: string, name: string] {
    if (this.mode === 'inf') {
      // Anyone still standing at the buzzer makes it the survivors' round.
      const team = timeUpWinner(this.infCount());
      return [team, teamInfo(team, 'inf').name];
    }
    if (this.team) {
      const red = g.score.red ?? 0;
      const blue = g.score.blue ?? 0;
      if (red === blue) return ['draw', 'Nobody'];
      return red > blue ? ['red', TEAM_INFO.red.name] : ['blue', TEAM_INFO.blue.name];
    }
    const kills = Object.entries(this.players)
      .filter(([, p]) => !p.spec)
      .map(([id, p]) => ({ id, name: p.name, kills: id === this.playerId ? this.kills : p.kills || 0 }))
      .sort((a, b) => b.kills - a.kills);
    const [top, second] = kills;
    if (!top || top.kills === 0 || (second && second.kills === top.kills)) return ['draw', 'Nobody'];
    return [top.id, top.name];
  }

  /** The round's time is up: the best score wins. Any client can do this; the transaction keeps it to one. */
  private checkTimeLimit(): void {
    const g = this.game;
    // Horde has no clock: the waves end it.
    if (this.mode === 'hrd' || g.warm) return;
    if (this.roundOver || !g.startedAt || this.timeUpRequested === g.round) return;
    if (!this.timeIsUp()) return;
    // S&D rounds are one life each: the one being fought is played out, and the match ends after it.
    if (this.mode === 'snd' && g.snd && !g.snd.over) return;
    this.timeUpRequested = g.round;
    const round = g.round;
    this.net.mutateGame((next) => {
      if (next.round !== round || next.ended) return false;
      const [winner, name] = this.standings(next);
      // Level at the buzzer: overtime, once (the next point wins); still level after that, a draw.
      if (winner === 'draw' && !next.overtime && this.mode !== 'snd' && this.mode !== 'inf' && this.hasPoints(next)) {
        next.overtime = this.net.serverNow() + OVERTIME_MS;
        return true;
      }
      this.finishRound(next, winner, name, 'time');
      return true;
    }).catch((err: unknown) => console.warn('Could not end the round on time', err));
  }

  /** Anyone has scored at all (an empty scoreboard isn't worth extending) */
  private hasPoints(g: GameState): boolean {
    if (this.team) return (g.score.red ?? 0) + (g.score.blue ?? 0) > 0;
    return Object.values(this.players).some((p) => (p.kills || 0) > 0) || this.kills > 0;
  }

  /** When the round's clock runs out (server ms): the time limit, or the end of overtime once there is one */
  private deadline(g: GameState = this.game): number {
    return g.overtime ?? (g.startedAt ?? 0) + this.rules.minutes * 60_000;
  }

  /** The round's time limit (or its overtime) has passed, by the server's clock. */
  private timeIsUp(): boolean {
    return !!this.game.startedAt && this.net.serverNow() >= this.deadline();
  }

  /** Rooms made before time limits (or before this round had a clock) get one now. */
  private ensureRoundClock(): void {
    const g = this.game;
    if (g.startedAt || this.roundOver || !this.isLeader() || this.clockFixRequested === g.round) return;
    this.clockFixRequested = g.round;
    const round = g.round;
    const spec = this.mapSpec;
    this.net.mutateGame((next) => {
      if (next.round !== round || next.startedAt) return false;
      next.startedAt = this.net.serverNow();
      next.seed ??= spec.seed;
      next.size ??= spec.size;
      next.gen ??= spec.gen;
      return true;
    }).catch((err: unknown) => console.warn('Could not start the round clock', err));
  }

  /**
   * The round's MVP: the best highlight, with overall performance as a smaller factor.
   * Players who didn't kill or capture anything can't be MVP.
   */
  private pickMvp(): MvpInfo | null {
    const candidates = Object.entries(this.players).filter(([, p]) => !p.spec && !p.npc).map(([id, p]) => {
      const me = id === this.playerId;
      const kills = me ? this.kills : p.kills || 0;
      const captures = me ? this.stats.captures : p.captures || 0;
      const damage = Math.round(me ? this.stats.damage : p.damage || 0);
      const moment = me ? this.moments.get() : p.moment ?? null;
      const performance = kills * 4 + captures * 25 + damage / 40;
      return { id, p, kills, captures, damage, deaths: me ? this.deaths : p.deaths || 0, moment,
        rating: (moment?.score ?? 0) + 0.3 * performance };
    }).filter((c) => c.kills > 0 || c.captures > 0);
    candidates.sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1));
    const best = candidates[0];
    if (!best) return null;
    const team = best.id === this.playerId ? this.team : best.p.team;
    return {
      id: best.id,
      name: best.p.name,
      color: best.id === this.playerId ? this.color : best.p.color,
      ...(team ? { team } : {}),
      title: best.moment?.title ?? 'Top fragger',
      start: best.moment?.start ?? 0,
      end: best.moment?.end ?? 0,
      kills: best.kills,
      deaths: best.deaths,
      captures: best.captures,
      damage: best.damage,
    };
  }

  /** Which round-over screen we're on, or null while playing. */
  private intermissionPhase(): 'results' | 'mvp' | null {
    const ended = this.game.ended;
    if (!ended) return null;
    const since = this.net.serverNow() - this.endedAt;
    return ended.mvp && since >= RESULTS_TIME * 1000 ? 'mvp' : 'results';
  }

  /** Start the MVP replay when its screen comes up, and stop it when the next round starts. */
  private updateReplay(dt: number): void {
    const mvp = this.game.ended?.mvp;
    const phase = this.intermissionPhase();
    if (phase === 'mvp' && mvp && !this.replay && this.replayRound !== this.game.round && this.character) {
      this.replayRound = this.game.round;
      this.stopKillcam();
      this.replay = new ReplayDirector({
        ...this.replayScene(this.character),
        mvp,
        onKill: (killer, victim, head) => {
          const k = this.players[killer] ?? this.recorder.tracks.get(killer) ?? UNKNOWN_PLAYER;
          const v = this.players[victim] ?? this.recorder.tracks.get(victim) ?? UNKNOWN_PLAYER;
          this.hud.pushKill(k, v, head, killer === mvp.id);
        },
      });
      for (const r of this.remotes.values()) r.setVisible(false);
      this.hud.update({ scoreboardOpen: false });
    }
    if (phase !== 'mvp' && this.replay) this.stopReplay();
    this.replay?.update(dt);
  }

  /** What any replay (the MVP's, the kill cam) plays in */
  private replayScene(character: CharacterAsset) {
    return {
      recorder: this.recorder, scene: this.scene, camera: this.camera, character, standIns: this.standIns ?? undefined, effects: this.effects, grenades: this.grenades,
      colliders: this.colliders, terrainAt: this.world.terrainAt, solids: this.solids, flagField: this.flagField, smoke: this.smoke,
    };
  }

  /** Whichever replay is on screen: the MVP's, or our kill cam */
  private get playback(): ReplayDirector | null {
    return this.replay ?? this.killcam;
  }

  /**
   * Just killed: replay the last few seconds through the killer's eyes, while the respawn timer runs
   * (we respawn once both are done; skipping ends it early). Not for our own doing, turrets (nobody's
   * eyes to look through), or when there's no recording of the killer (they just joined), or it's off
   * in the settings.
   */
  private startKillcam(killerId: string, weapon: WeaponKind, head: boolean): void {
    if (!settings.get().killcam || !this.character || this.replay || this.roundOver || this.spectating) return;
    if (!killerId || killerId === this.playerId || weapon === 'turret' || !this.remotes.has(killerId)) return;
    this.stopKillcam();
    const now = this.net.serverNow();
    // From when we have them on record, if that's later (no eyes to look through before that).
    const first = this.recorder.tracks.get(killerId)?.samples[0]?.t ?? now;
    const director = new ReplayDirector({
      ...this.replayScene(this.character),
      mvp: { id: killerId, start: Math.max(now - KILLCAM_BEFORE, first), end: now },
      leadIn: 0,
      leadOut: KILLCAM_AFTER,
      // Real time: the end of it is still being recorded as it plays.
      maxLength: Infinity,
      // The kill feed already has these.
      onKill: () => {},
    });
    if (!director.hasFootage) {
      director.dispose();
      return;
    }
    this.killcam = director;
    for (const r of this.remotes.values()) r.setVisible(false);
    const killer = this.players[killerId];
    this.hud.update({ killcam: { killerName: killer?.name || 'someone', color: killer?.color ?? '#ffffff', weapon, head } });
  }

  /** Skip the kill cam (Space, a click or the Skip button): back to the death screen, or straight in if it's time. */
  skipKillcam(): void {
    this.stopKillcam();
  }

  private updateKillcam(dt: number): void {
    if (!this.killcam) return;
    if (this.alive || this.roundOver || this.spectating || !this.joined) {
      this.stopKillcam();
      return;
    }
    this.killcam.update(dt);
    if (this.killcam.finished) this.stopKillcam();
  }

  private stopKillcam(): void {
    if (!this.killcam) return;
    // (Our eyes were the killer's stand-in, which goes with it.)
    this.pov = null;
    this.killcam.dispose();
    this.killcam = null;
    if (!this.replay) {
      for (const [id, r] of this.remotes) r.setVisible(!this.players[id]?.spec);
      for (const team of TEAMS) this.flagField?.set(team, placementOf(this.game.flags[team]));
    }
    this.hud.update({ killcam: null });
    // Back to our own eyes (the respawn puts the camera right, but until then: where we fell).
    this.camera.fov = settings.get().fov;
    this.camera.updateProjectionMatrix();
  }

  private stopReplay(): void {
    if (!this.replay) return;
    if (this.pov && this.pov === this.replay.pov) this.pov = null;
    this.replay.dispose();
    this.replay = null;
    for (const [id, r] of this.remotes) r.setVisible(!this.players[id]?.spec);
    // Put the flags back where they really are.
    for (const team of TEAMS) this.flagField?.set(team, placementOf(this.game.flags[team]));
  }

  /** Push the score bar / clock / flags / round-over state to the HUD when it changes. */
  /**
   * Free-for-all modes: tell players when the outright lead changes hands. Taking it gets a big
   * banner; losing it says who took it; anyone else's change is a line in the feed. A tie at the
   * top isn't a lead, so the call comes when someone pulls clear.
   */
  private updateLead(): void {
    if (this.team || !this.joined || this.roundOver) return;
    let top = 0;
    let holders: string[] = [];
    for (const [id, p] of Object.entries(this.players)) {
      if (p.spec) continue;
      const kills = id === this.playerId ? this.kills : p.kills || 0;
      if (kills > top) {
        top = kills;
        holders = [id];
      } else if (kills === top && kills > 0) {
        holders.push(id);
      }
    }
    // Nobody has scored yet (a fresh round, or we joined before the first kill): the first lead is news.
    if (top === 0) this.leadKnown = true;
    const leader = top > 0 && holders.length === 1 ? holders[0]! : null;
    // Ties and nobody-scored keep the last leader until someone is clearly ahead.
    if (!leader || leader === this.ffaLeader) return;
    const previous = this.ffaLeader;
    this.ffaLeader = leader;
    // Joining a match already under way: the first look just learns who's ahead.
    if (!this.leadKnown) {
      this.leadKnown = true;
      return;
    }
    const name = (id: string) => this.players[id]?.name || 'Someone';
    const unit = this.rules.loadout === 'gungame' ? `level ${top + 1}` : `${top} kill${top === 1 ? '' : 's'}`;
    if (leader === this.playerId) {
      this.hud.announce('YOU TOOK THE LEAD', previous ? `Ahead of ${name(previous)} · ${unit}` : unit);
      sfx.playLeadGained();
    } else if (previous === this.playerId) {
      this.hud.announce('LEAD LOST', `${name(leader)} took the lead · ${unit}`);
      sfx.playLeadLost();
    } else {
      this.hud.pushInfo(`👑 ${name(leader)} took the lead (${unit})`);
    }
  }

  private refreshScore(): void {
    this.updateLead();
    let leader: { name: string; kills: number } | null = null;
    for (const [id, p] of Object.entries(this.players)) {
      if (id === this.playerId) continue;
      const kills = p.kills || 0;
      if (!leader || kills > leader.kills) leader = { name: p.name, kills };
    }
    const g = this.game;
    const now = this.net.serverNow();
    // Infection and Horde keep no team score: the bar shows who's left on each side.
    const inf = this.infView(now);
    const horde = this.hordeView(now);
    const score = inf ? { red: inf.zombies, blue: inf.survivors, mine: this.kills, leader }
      : horde ? { red: horde.left, blue: horde.standing, mine: this.kills, leader }
        : { red: g.score.red ?? 0, blue: g.score.blue ?? 0, mine: this.kills, leader };

    const flags = this.mode === 'ctf'
      ? Object.fromEntries(TEAMS.map((team) => {
        const at = placementOf(g.flags[team]);
        if (at.at === 'carried') {
          const carrier = at.carrier === this.playerId ? 'You' : this.players[at.carrier]?.name || 'Someone';
          return [team, { state: 'carried', carrier, mine: at.carrier === this.playerId }];
        }
        if (at.at !== 'ground') return [team, { state: 'home' }];
        const droppedAt = this.flagDroppedAt[team];
        const returnIn = droppedAt === undefined
          ? FLAG_RETURN_TIME
          : Math.max(0, Math.ceil(FLAG_RETURN_TIME - (now - droppedAt) / 1000));
        return [team, { state: 'dropped', returnIn }];
      })) as HudState['flags']
      : null;

    let clock: HudState['clock'] = null;
    const snd = this.sndView(now);
    if (g.warm && canWarmUp(this.mode)) {
      clock = { left: this.rules.minutes * 60, urgent: false, warm: true };
    } else if (horde) {
      // Horde has no round clock: only the break before each wave counts down.
      if (!g.ended && horde.phase === 'break') clock = { left: horde.startsIn, urgent: horde.startsIn <= 3 };
    } else if (snd && !g.ended) {
      // S&D shows the round's own clock (the freeze, the attackers' time or the fuse); the match limit still applies.
      const live = snd.phase === 'live' || snd.phase === 'planted';
      clock = { left: snd.left, urgent: live && snd.left <= (snd.phase === 'planted' ? CLOCK_WARNING : 15) };
    } else if (g.startedAt) {
      const left = g.ended ? 0 : Math.max(0, Math.ceil((this.deadline(g) - now) / 1000));
      clock = { left, urgent: !g.ended && left <= CLOCK_WARNING, ...(g.overtime ? { overtime: true } : {}) };
    }

    const matchEnd = this.matchEndView(now);
    const playerCount = Object.values(this.players).filter((p) => !p.spec && !p.npc).length;
    // (In steps: the bar glides between them.)
    const zones = this.zones?.view().map((z) => ({ ...z, progress: Math.round(z.progress * 20) / 20 })) ?? null;
    const key = JSON.stringify([score, flags, clock, matchEnd, playerCount, snd, inf, horde, zones]);
    if (key === this.lastScoreKey) return;
    this.lastScoreKey = key;
    this.hud.update({ score, flags, clock, matchEnd, playerCount, snd, inf, horde, zones });
  }

  private matchEndView(now: number): MatchEnd | null {
    const ended = this.game.ended;
    const phase = this.intermissionPhase();
    if (!ended || !phase) return null;
    const draw = ended.winner === 'draw';
    const won = !draw && (this.team ? ended.winner === this.team : ended.winner === this.playerId);
    const wave = this.game.horde?.wave ?? 0;
    const title = draw
      ? "It's a draw!"
      : this.mode === 'hrd' ? (ended.winner === SURVIVORS ? `All ${this.rules.limit} waves survived!` : `Overrun on wave ${wave}`)
      : this.mode === 'inf' ? (ended.winner === SURVIVORS ? 'The survivors held out!' : 'Everyone was infected!')
        : this.team ? `${ended.name} team wins!` : won ? 'You win!' : `${ended.name} wins!`;
    const ctf = this.mode === 'ctf';
    const top = this.scoreRows().slice(0, 3).map((r) => ({
      name: r.name,
      color: r.color,
      avatar: r.avatar,
      score: ctf ? `${r.captures} cap · ${r.kills} K` : this.mode === 'snd' ? `${r.kills} K · ${r.captures} obj` : `${r.kills} K / ${r.deaths} D`,
    }));
    const mvp = ended.mvp
      ? {
        name: ended.mvp.name,
        color: ended.mvp.color,
        title: ended.mvp.title,
        kills: ended.mvp.kills,
        deaths: ended.mvp.deaths,
        captures: ended.mvp.captures,
        damage: ended.mvp.damage,
        me: ended.mvp.id === this.playerId,
      }
      : null;
    const phaseEnds = this.endedAt + (phase === 'results' ? RESULTS_TIME * 1000 : this.intermissionMs());
    const next = ended.nextSeed ? this.mapInfo(ended.nextSeed) : null;
    const best = this.game.hordeBest ?? 0;
    return {
      phase,
      title,
      won,
      draw,
      reason: ended.reason ?? 'score',
      ...(this.mode === 'hrd' ? { headline: ended.winner === SURVIVORS ? 'The horde is beaten' : `This room's best: wave ${best}` } : {}),
      top,
      mvp,
      nextIn: Math.max(0, Math.ceil((phaseEnds - now) / 1000)),
      nextMapIn: Math.max(0, Math.ceil((this.endedAt + this.intermissionMs() - now) / 1000)),
      nextMap: next,
      vote: ended.choices ? this.voteView(ended.choices) : null,
    };
  }

  private voteView(choices: string[]): MapVoteView {
    const ended = this.game.ended!;
    const votes = tally(ended);
    const next = leading(ended);
    const current = this.game.seed ?? this.mapSpec.seed;
    return {
      options: choices.map((raw, i) => {
        const { name, seed } = this.mapInfo(raw);
        return { seed, name, spec: this.specFor(raw), same: raw === current, votes: votes[i] ?? 0, next: raw === next };
      }),
      mine: ended.votes?.[this.playerId] ?? null,
    };
  }

  private readonly mapNames = new Map<string, string>();
  /** Theme name for a seed; generated once, since the HUD asks every frame. */
  private mapInfo(seed: string): { name: string; seed: string } {
    let name = this.mapNames.get(seed);
    if (name === undefined) this.mapNames.set(seed, name = mapName(seed));
    return { name, seed: normalizeSeed(seed) || CLASSIC_SEED };
  }

  // ---------------------------------------------------------------- capture the flag

  /** Where a flag can be touched, or null while someone carries it. */
  private flagSpot(team: Team): { x: number; y: number; z: number } | null {
    const at = placementOf(this.game.flags[team]);
    if (at.at === 'carried') return null;
    return at.at === 'base' ? FLAG_BASES[team] : at;
  }

  private carryingFlag(): boolean {
    return !!this.team && this.game.flags[otherTeam(this.team)]?.by === this.playerId;
  }

  /** Take the enemy flag, return our own, or score by bringing theirs to our base. */
  private updateFlags(): void {
    const team = this.team;
    if (!team || this.flagBusy || this.roundOver) return;
    const enemy = otherTeam(team);
    const me = this.player.position;
    const near = (p: { x: number; y: number; z: number }) =>
      Math.hypot(p.x - me.x, p.z - me.z) < FLAG_RADIUS && Math.abs(p.y - me.y) < 1.5;
    const round = this.game.round;
    const guard = (g: GameState) => g.round === round && !g.ended;

    const theirs = this.flagSpot(enemy);
    // The flag we just put down with E stays down until we step away from it.
    const left = this.flagLeftAt;
    if (left && (!theirs || Math.hypot(me.x - left.x, me.z - left.z) > FLAG_RADIUS + 0.5)) this.flagLeftAt = null;
    if (theirs && near(theirs) && !this.flagLeftAt) {
      this.flagTransaction((g) => {
        if (!guard(g) || g.flags[enemy]?.by) return false;
        g.flags[enemy] = { by: this.playerId };
        return true;
      });
      return;
    }

    const ours = placementOf(this.game.flags[team]);
    if (ours.at === 'ground' && near(ours)) {
      this.flagTransaction((g) => {
        if (!guard(g) || placementOf(g.flags[team]).at !== 'ground') return false;
        delete g.flags[team];
        return true;
      });
      return;
    }

    if (!this.carryingFlag() || !near(FLAG_BASES[team])) {
      this.flagHomeToast = false;
      return;
    }
    if (ours.at !== 'base') {
      if (!this.flagHomeToast) this.hud.toast('Your flag must be at your base to score');
      this.flagHomeToast = true;
      return;
    }
    const limit = this.rules.limit;
    this.flagTransaction((g) => {
      if (!guard(g) || g.flags[enemy]?.by !== this.playerId || placementOf(g.flags[team]).at !== 'base') return false;
      delete g.flags[enemy];
      const score = (g.score[team] ?? 0) + 1;
      g.score[team] = score;
      if (score >= limit) this.finishRound(g, team, TEAM_INFO[team].name, 'score');
      return true;
    }, () => {
      this.stats.captures++;
      const carry = this.carry;
      this.carry = null;
      const t = this.net.serverNow();
      this.moments.onCapture(t, carry?.since ?? t, carry?.kills ?? 0);
    });
  }

  private flagTransaction(change: (g: GameState) => boolean, onCommit?: () => void): void {
    this.flagBusy = true;
    this.net.mutateGame(change)
      .then((committed) => { if (committed) onCommit?.(); })
      .catch((err: unknown) => console.warn('Flag update failed', err))
      .finally(() => { this.flagBusy = false; });
  }

  /** Drop the enemy flag where we stand (on death, switching team or leaving). */
  private dropFlag(): Promise<unknown> {
    if (!this.team || !this.carryingFlag()) return Promise.resolve();
    const enemy = otherTeam(this.team);
    const p = this.player.position;
    const spot = { x: r2(p.x), y: r2(this.groundBelow(p)), z: r2(p.z), at: this.net.serverNow() };
    return this.net.mutateGame((g) => {
      if (g.flags[enemy]?.by !== this.playerId) return false;
      g.flags[enemy] = spot;
      return true;
    }).catch((err: unknown) => console.warn('Could not drop the flag', err));
  }

  /**
   * E while carrying: set the flag down just in front of us (at our feet when facing a wall).
   * We don't pick it straight back up; a teammate can, or we can once we've stepped away.
   */
  private putFlagDown(): void {
    if (!this.team || this.flagBusy || !this.carryingFlag()) return;
    const enemy = otherTeam(this.team);
    const { x, z } = this.dropSpot();
    const spot = { x, y: r2(this.groundBelow(new THREE.Vector3(x, this.player.position.y + 0.1, z))), z, at: this.net.serverNow() };
    this.flagLeftAt = { x, z };
    this.flagTransaction((g) => {
      if (g.flags[enemy]?.by !== this.playerId) return false;
      g.flags[enemy] = spot;
      return true;
    }, () => {
      this.carry = null;
      this.setGunPrompt(null);
    });
  }

  /** Height of whatever is under `p`, so a flag dropped mid-jump lands on the floor or a crate. */
  private groundBelow(p: THREE.Vector3): number {
    return this.world.groundAt(p).y;
  }

  /** Leader only: send flags home when left lying around too long or their carrier disappeared. */
  private refereeFlags(): void {
    if (this.refereeBusy || this.roundOver || !this.isLeader()) return;
    if (performance.now() - this.joinedAt < REFEREE_GRACE_MS) return;
    const now = this.net.serverNow();
    for (const team of TEAMS) {
      const flag = this.game.flags[team];
      const at = placementOf(flag);
      const droppedAt = this.flagDroppedAt[team];
      const expired = at.at === 'ground' && droppedAt !== undefined && now - droppedAt > FLAG_RETURN_TIME * 1000;
      const orphaned = at.at === 'carried' && !this.players[at.carrier];
      if (!expired && !orphaned) continue;
      const snapshot = JSON.stringify(flag);
      this.refereeBusy = true;
      this.net.mutateGame((g) => {
        // Only if nobody touched it in the meantime.
        if (JSON.stringify(g.flags[team]) !== snapshot) return false;
        delete g.flags[team];
        return true;
      })
        .catch((err: unknown) => console.warn('Could not return the flag', err))
        .finally(() => { this.refereeBusy = false; });
      return;
    }
  }

  // ---------------------------------------------------------------- search & destroy

  /** This S&D round (null in other modes, or before the first round is set up) */
  private get snd(): SndRecord | null {
    return this.mode === 'snd' ? this.game.snd ?? null : null;
  }

  /** Held where we stand: S&D's freeze before a round, or while planting or defusing */
  private get frozen(): boolean {
    const snd = this.snd;
    return !!this.channel || this.revival.busy || (!!snd && phaseOf(snd, this.net.serverNow()) === 'freeze');
  }

  /** S&D: out of this round (dead, not spectating), so we watch a teammate until the next one */
  private get watchingTeam(): boolean {
    return (this.mode === 'snd' || this.mode === 'hrd') && this.joined && !this.alive && !this.spectating;
  }

  /** The defenders' two sites this round; worked out again when the map or the sides change */
  private siteSpots(): Record<SiteId, Point> | null {
    const snd = this.snd;
    const map = this.map;
    if (!snd || !map) return null;
    const key = `${map.spec.seed}:${map.hash}:${snd.atk}`;
    if (key !== this.sitesKey || !this.sites) {
      this.sitesKey = key;
      this.sites = bombSites(map, otherTeam(snd.atk));
      this.bombField?.setSites(this.sites);
    }
    return this.sites;
  }

  private carryingBomb(): boolean {
    return this.snd?.bomb.by === this.playerId;
  }

  /** The S&D record changed: set up a new round, or tell everyone what happened to the bomb and the round. */
  private onSnd(prev: SndRecord | undefined, next: SndRecord | undefined, first: boolean): void {
    this.bombField?.setBomb(bombPlacement(next?.bomb));
    if (!next) return;
    this.siteSpots();
    const key = `${this.game.round}:${next.n}`;
    if (key !== this.sndKey) {
      this.sndKey = key;
      this.channel = null;
      // Joining in the middle of a round: we play from the next one (early on, straight away).
      if (first) {
        if (!canJoin(next, this.net.serverNow())) this.sitOut();
      } else {
        this.startSndRound(next);
      }
      return;
    }
    if (first || !prev) return;
    this.announceBomb(next, prev.bomb, next.bomb);
    if (next.over && !prev.over) this.sndRoundOver(next);
  }

  /** A new S&D round: everyone back at their spawn, full health, held there until the fight starts. */
  private startSndRound(s: SndRecord): void {
    this.bots.startSndRound();
    if (this.spectating) return;
    this.stopKillcam();
    if (this.alive) {
      // Survivors keep their guns and abilities.
      const spawn = this.roundSpawnFor(this.playerId, this.team) ?? this.pickSpawn();
      this.player.teleport(spawn, Math.atan2(spawn.x, spawn.z));
      this.hp = this.maxHp;
      this.hitSources.clear();
      this.hud.update({ hp: this.hp });
      void this.net.sendState({ ...this.poseState(), hp: this.hp });
    } else {
      this.respawn(this.roundSpawnFor(this.playerId, this.team));
    }
    const attacking = this.team === s.atk;
    const title = sidesSwapped(s.n, this.rules.limit) ? 'SIDES SWITCHED' : `ROUND ${s.n + 1}`;
    const sub = !attacking ? 'Defend sites A and B'
      : s.bomb.by === this.playerId ? `You have the bomb — plant it at A or B (hold ${this.touch ? '✋' : inputName('interact')})`
        : 'Attack — get the bomb to site A or B';
    this.hud.announce(title, sub, 3200);
    sfx.playRoundStart();
  }

  /** Out of the current round without dying (joined or switched team mid-round): back in the next one. */
  private sitOut(): void {
    if (this.spectating || !this.alive) return;
    this.endDown();
    this.alive = false;
    this.hp = 0;
    this.respawnTimer = Infinity;
    this.channel = null;
    this.triggerHeld = false;
    this.aimHeld = false;
    void this.dropBomb();
    void this.net.sendState({ alive: false, hp: 0, shield: false });
    this.hud.update({
      hp: 0,
      death: { killerName: '', self: false, weapon: 'rifle', head: false, dropped: false, respawnIn: -1, late: true, ...(this.mode === 'hrd' ? { untilWave: true } : {}) },
    });
  }

  /** Back to our own eyes after watching a teammate. */
  private stopWatching(): void {
    if (this.spectating) return;
    this.specTarget = null;
    this.specFree = false;
    this.specKey = '';
    this.specLost = null;
    if (this.pov && !this.playback) {
      this.pov.setFirstPerson(false);
      this.pov = null;
      this.camera.fov = settings.get().fov;
      this.camera.updateProjectionMatrix();
    }
    if (this.hud.get().spectate) this.hud.update({ spectate: null });
  }

  /** Feed lines and banners for the bomb changing hands. Defenders only hear about it once it's planted. */
  private announceBomb(s: SndRecord, was: BombRecord, is: BombRecord): void {
    const a = bombPlacement(was);
    const b = bombPlacement(is);
    if (!b || JSON.stringify(a) === JSON.stringify(b)) return;
    const who = (id: string | null) => (id === this.playerId ? 'You' : (id && this.players[id]?.name) || 'Someone');
    const attacking = this.team === s.atk;
    if (b.at === 'carried') {
      if (b.carrier === this.playerId) {
        sfx.playPickup();
        this.hud.announce('YOU HAVE THE BOMB', `Plant it at A or B — hold ${this.touch ? '✋' : inputName('interact')} on the site`);
      } else if (attacking && a?.at === 'ground') {
        this.hud.pushInfo(`${who(b.carrier)} picked up the bomb`);
      }
    } else if (b.at === 'ground' && a?.at === 'carried') {
      if (attacking) this.hud.pushInfo(`${who(a.carrier)} dropped the bomb`);
    } else if (b.at === 'planted') {
      this.hud.pushInfo(`${who(b.planter)} planted the bomb at ${SITE_NAME[b.site]}`);
      this.hud.announce('BOMB PLANTED', attacking ? `Site ${SITE_NAME[b.site]} — hold it until it blows` : `Site ${SITE_NAME[b.site]} — defuse it!`);
      sfx.playBombPlanted();
      this.nextBeepAt = 0;
    }
  }

  /** The round was decided: the bomb goes off if that's how, and everyone hears who took it. */
  private sndRoundOver(s: SndRecord): void {
    const over = s.over;
    if (!over) return;
    this.channel = null;
    if (over.why === 'bomb') this.explodeBomb(s);
    else if (over.why === 'defuse') sfx.playBombDefused();
    // The last round: the match result says it all.
    if (this.game.ended) return;
    const won = this.team === over.winner;
    const how = { elim: 'Team eliminated', bomb: 'The bomb went off', defuse: 'The bomb was defused', time: 'Time ran out' }[over.why];
    const score = `${TEAM_INFO.red.name} ${this.game.score.red ?? 0} – ${this.game.score.blue ?? 0} ${TEAM_INFO.blue.name}`;
    this.hud.announce(this.team ? (won ? 'ROUND WON' : 'ROUND LOST') : `${TEAM_INFO[over.winner].name.toUpperCase()} WINS THE ROUND`, `${how} · ${score}`, 3500);
    this.hud.pushInfo(`${TEAM_INFO[over.winner].name} team wins round ${s.n + 1} (${how.toLowerCase()})`);
    if (this.team) sfx.playRoundEnd(won ? 'won' : 'lost');
  }

  /** The fuse ran out: a big blast that takes everyone close by with it. */
  private explodeBomb(s: SndRecord): void {
    const b = bombPlacement(s.bomb);
    if (b?.at !== 'planted') return;
    const at = new THREE.Vector3(b.x, b.y + 0.4, b.z);
    this.grenades.explode(`bomb-${this.game.round}-${s.n}`, at, BOMB_BLAST_RADIUS, 0xff7020);
    this.debris.blast(at, BOMB_BLAST_RADIUS);
    for (const r of this.remotes.values()) {
      if (!r.alive && r.position.distanceTo(at) < BOMB_BLAST_RADIUS * 1.2) r.knockback(at, 14, false, true);
    }
    // The bomb carries much further than a grenade.
    sfx.playExplosion(1.5, this.soundAt(at), 25);
    this.shake = Math.min(1, this.shake + 1.2 - Math.min(1, at.distanceTo(this.camera.position) / 60));
    this.bots.bombBlast(at, BOMB_BLAST_RADIUS, b.planter);
    if (this.alive && !this.roundOver && this.player.position.distanceTo(at) < BOMB_BLAST_RADIUS) this.die(b.planter ?? '', false, 'bomb');
  }

  /** Who's on each team, and how many of them are still alive */
  private headcount(): Headcount {
    const heads: Headcount = { red: { size: 0, alive: 0 }, blue: { size: 0, alive: 0 } };
    for (const [id, p] of Object.entries(this.players)) {
      const me = id === this.playerId;
      if (me ? this.spectating : p.spec || p.npc) continue;
      const team = me ? this.team : p.team;
      if (!team) continue;
      heads[team].size++;
      if (me ? this.standing : isUp(p)) heads[team].alive++;
    }
    return heads;
  }

  /** S&D round `n`, ready to be written: the attackers' bomb goes to one of them. */
  private freshSnd(n: number): SndRecord {
    const limit = this.rules.limit;
    const atk = attackersFor(n, limit);
    return newSndRound(n, limit, this.net.serverNow(), pickCarrier(this.teamIds(atk), n), this.map ? bombHome(this.map, atk) : { x: 0, y: 0, z: 0 });
  }

  /** Everyone playing on `team` (bots included) */
  private teamIds(team: Team): string[] {
    return Object.entries(this.players)
      .filter(([id, p]) => (id === this.playerId ? !this.spectating && this.team === team : !p.spec && p.team === team))
      .map(([id]) => id);
  }

  /** Mark the S&D round won by `winner` (inside a transaction); the round that reaches the limit ends the match. */
  private endSndRound(g: GameState, winner: Team, why: NonNullable<SndRecord['over']>['why']): void {
    if (!g.snd) return;
    g.snd.over = { winner, why, at: this.net.serverNow() };
    const score = (g.score[winner] ?? 0) + 1;
    g.score[winner] = score;
    if (score >= this.rules.limit) this.finishRound(g, winner, TEAM_INFO[winner].name, 'score');
  }

  /**
   * Leader only: set the first round up, decide rounds (fuse, clock, eliminations), start the next one
   * after a pause, and bring a bomb back when its carrier left.
   */
  private refereeSnd(): void {
    if (this.sndRefereeBusy || this.roundOver || !this.isLeader() || !this.map) return;
    if (performance.now() - this.joinedAt < REFEREE_GRACE_MS) return;
    const g = this.game;
    const s = g.snd;
    const round = g.round;
    const now = this.net.serverNow();
    const live = (next: GameState) => next.round === round && !next.ended;
    let change: ((next: GameState) => boolean) | null = null;
    if (!s) {
      change = (next) => {
        if (!live(next) || next.snd) return false;
        next.snd = this.freshSnd(0);
        return true;
      };
    } else if (s.over) {
      if (now < s.over.at + ROUND_END_TIME * 1000) return;
      // Out of match time: checkTimeLimit ends the match here instead of a round starting.
      if (this.timeIsUp()) return;
      change = (next) => {
        if (!live(next) || next.snd?.n !== s.n || !next.snd.over) return false;
        next.snd = this.freshSnd(s.n + 1);
        return true;
      };
    } else if (!s.bomb.by && s.bomb.plantedAt === undefined && phaseOf(s, now) === 'freeze' && this.teamIds(s.atk).length) {
      // Nobody on the attacking side was known when the round was set up: hand it to one of them now.
      const carrier = pickCarrier(this.teamIds(s.atk), s.n);
      change = (next) => {
        if (!live(next) || next.snd?.n !== s.n || next.snd.bomb.by || next.snd.bomb.plantedAt !== undefined) return false;
        next.snd.bomb = { by: carrier! };
        return true;
      };
    } else if (s.bomb.by && !this.players[s.bomb.by]) {
      const carrier = s.bomb.by;
      const home = bombHome(this.map, s.atk);
      change = (next) => {
        if (!live(next) || next.snd?.n !== s.n || next.snd.bomb.by !== carrier) return false;
        next.snd.bomb = { x: home.x, y: home.y, z: home.z };
        return true;
      };
    } else {
      const heads = this.headcount();
      if (!decide(s, now, heads)) return;
      change = (next) => {
        const ns = next.snd;
        if (!live(next) || ns?.n !== s.n) return false;
        const result = decide(ns, this.net.serverNow(), heads);
        if (!result) return false;
        this.endSndRound(next, result.winner, result.why);
        return true;
      };
    }
    this.sndRefereeBusy = true;
    this.net.mutateGame(change)
      .catch((err: unknown) => console.warn('Could not update the S&D round', err))
      .finally(() => { this.sndRefereeBusy = false; });
  }

  /** What the interact key does here: plant (carrying the bomb, on a site) or defuse (defending, at the planted bomb) */
  private sndAction(): { kind: 'plant' | 'defuse'; site: SiteId } | null {
    const s = this.snd;
    if (!s || !this.alive || !this.team || this.roundOver) return null;
    const phase = phaseOf(s, this.net.serverNow());
    const me = this.player.position;
    if (this.team === s.atk) {
      if (phase !== 'live' || !this.carryingBomb()) return null;
      const sites = this.siteSpots();
      const site = sites && siteAt(sites, me);
      return site ? { kind: 'plant', site } : null;
    }
    const b = bombPlacement(s.bomb);
    if (phase !== 'planted' || b?.at !== 'planted') return null;
    return Math.hypot(b.x - me.x, b.z - me.z) < DEFUSE_RADIUS && Math.abs(b.y - me.y) < 1.8 ? { kind: 'defuse', site: b.site } : null;
  }

  /** The interact key in S&D: start planting or defusing (on touch, a second tap stops). True if it was used. */
  private sndInteract(): boolean {
    if (this.channel) {
      if (this.touch) this.channel = null;
      return true;
    }
    const action = this.sndAction();
    if (!action) return false;
    if (!this.player.onGround) return true;
    this.channel = { kind: action.kind, site: action.site, from: this.player.position.clone(), since: performance.now(), t: 0 };
    this.triggerHeld = false;
    this.aimHeld = false;
    this.weapon.releaseTrigger();
    return true;
  }

  /** Every frame in S&D: pick up a dropped bomb (attackers), and keep a plant or defuse going until it's done. */
  private updateBomb(): void {
    const s = this.snd;
    const team = this.team;
    if (!s || !team || !this.alive || this.roundOver) {
      this.channel = null;
      return;
    }
    const phase = phaseOf(s, this.net.serverNow());
    const me = this.player.position;
    const b = bombPlacement(s.bomb);
    const round = this.game.round;
    const n = s.n;
    const same = (next: GameState) => next.round === round && !next.ended && next.snd?.n === n && !next.snd.over;
    // The planted bomb beeps, faster as its time runs down, quieter the further away it is.
    if (phase === 'planted' && b?.at === 'planted') {
      const now = performance.now();
      if (now >= this.nextBeepAt) {
        const left = Math.max(0, secondsLeft(s, this.net.serverNow()));
        sfx.playBombBeep(1, this.soundAt(new THREE.Vector3(b.x, b.y, b.z)));
        this.nextBeepAt = now + (120 + 880 * (left / BOMB_TIME));
      }
    }
    if (team === s.atk && b?.at === 'ground' && phase !== 'over' && !this.bombBusy
      && Math.hypot(b.x - me.x, b.z - me.z) < BOMB_PICKUP_RADIUS && Math.abs(b.y - me.y) < 1.8) {
      this.bombTransaction((next) => {
        if (!same(next) || next.snd!.bomb.by || next.snd!.bomb.plantedAt !== undefined) return false;
        next.snd!.bomb = { by: this.playerId };
        return true;
      });
    }
    // Holding the key from before we could (still landing, not yet on the site) starts it as soon as we can.
    if (!this.channel && this.interactHeld && !this.touch && this.locked) this.sndInteract();
    const ch = this.channel;
    if (!ch) return;
    const action = this.sndAction();
    const holding = this.touch || this.interactHeld;
    if (!holding || !this.locked || action?.kind !== ch.kind || me.distanceTo(ch.from) > CHANNEL_SLIP) {
      this.channel = null;
      return;
    }
    const before = ch.t;
    ch.t = (performance.now() - ch.since) / 1000;
    // A tick every half second of holding the key, so the progress can be heard
    if (Math.floor(ch.t * 2) !== Math.floor(before * 2)) sfx.playChannelTick();
    if (ch.t < (ch.kind === 'plant' ? PLANT_TIME : DEFUSE_TIME) || this.bombBusy) return;
    this.channel = null;
    if (ch.kind === 'plant') this.plantBomb(ch.site, same);
    else this.defuseBomb(same);
  }

  private plantBomb(site: SiteId, same: (g: GameState) => boolean): void {
    const p = this.player.position;
    const spot = { x: r2(p.x), y: r2(this.groundBelow(p)), z: r2(p.z) };
    this.bombTransaction((next) => {
      if (!same(next) || next.snd!.bomb.by !== this.playerId || phaseOf(next.snd!, this.net.serverNow()) !== 'live') return false;
      next.snd!.bomb = { ...spot, site, plantedAt: this.net.serverNow(), planter: this.playerId };
      return true;
    }, () => {
      this.stats.captures++;
    });
  }

  private defuseBomb(same: (g: GameState) => boolean): void {
    const team = this.team;
    if (!team) return;
    this.bombTransaction((next) => {
      // Too late once the fuse is out: the referee's blast wins.
      if (!same(next) || phaseOf(next.snd!, this.net.serverNow()) !== 'planted') return false;
      if (decide(next.snd!, this.net.serverNow(), this.headcount())?.why === 'bomb') return false;
      this.endSndRound(next, team, 'defuse');
      return true;
    }, () => {
      this.stats.captures++;
      sfx.playKill();
    });
  }

  private bombTransaction(change: (g: GameState) => boolean, onCommit?: () => void): void {
    this.bombBusy = true;
    this.net.mutateGame(change)
      .then((committed) => { if (committed) onCommit?.(); })
      .catch((err: unknown) => console.warn('Bomb update failed', err))
      .finally(() => { this.bombBusy = false; });
  }

  /** Drop the bomb where we stand (on death, switching team, spectating or leaving). */
  private dropBomb(): Promise<unknown> {
    if (!this.carryingBomb()) return Promise.resolve();
    const p = this.player.position;
    const spot = { x: r2(p.x), y: r2(this.groundBelow(p)), z: r2(p.z) };
    return this.net.mutateGame((g) => {
      if (g.snd?.bomb.by !== this.playerId) return false;
      g.snd.bomb = spot;
      return true;
    }).catch((err: unknown) => console.warn('Could not drop the bomb', err));
  }

  /** What the HUD shows for the S&D round */
  private sndView(now: number): HudState['snd'] {
    const s = this.snd;
    if (!s) return null;
    const phase = phaseOf(s, now);
    const b = bombPlacement(s.bomb);
    const attacking = this.team === s.atk;
    let bomb: NonNullable<HudState['snd']>['bomb'] = 'hidden';
    if (b?.at === 'planted') bomb = 'planted';
    else if (attacking || !this.team) bomb = b?.at === 'carried' ? (b.carrier === this.playerId ? 'mine' : 'carried') : b ? 'ground' : 'hidden';
    const carrier = b?.at === 'carried' && bomb === 'carried' ? this.players[b.carrier]?.name || 'Someone' : null;
    const action = this.sndAction();
    const ch = this.channel;
    const key = this.touch ? '✋' : inputName('interact');
    return {
      round: s.n + 1,
      attackers: s.atk,
      attacking,
      phase,
      left: secondsLeft(s, now),
      bomb,
      carrier,
      site: b?.at === 'planted' ? SITE_NAME[b.site] : null,
      alive: this.headcount(),
      channel: ch ? { kind: ch.kind, progress: Math.min(1, ch.t / (ch.kind === 'plant' ? PLANT_TIME : DEFUSE_TIME)) } : null,
      prompt: ch || !action ? null : action.kind === 'plant'
        ? `${this.touch ? 'Tap' : 'Hold'} ${key} to plant the bomb at ${SITE_NAME[action.site]}`
        : `${this.touch ? 'Tap' : 'Hold'} ${key} to defuse the bomb`,
      over: s.over ? { winner: s.over.winner, why: s.over.why } : null,
      watching: this.watchingTeam,
    };
  }

  // ---------------------------------------------------------------- infection

  /**
   * Joining a round in progress (not coming back to it after a refresh): once the zombies are out we
   * join them, and their outbreak is old news.
   */
  private joinInfection(resumed: boolean): void {
    this.infAnnounced.outbreak = infPhaseOf(this.game.inf, this.game.startedAt, this.net.serverNow()) === 'live';
    if (resumed || this.spectating) return;
    const side = this.infSideNow();
    if (side === ZOMBIES && this.team !== ZOMBIES) this.turn('late');
    else if (side === SURVIVORS && this.team !== SURVIVORS) this.changeTeam(SURVIVORS);
  }

  /**
   * Turn into a zombie. 'alpha': picked to start the outbreak, turning where we stand (whatever we picked
   * up falls to the floor); 'infected': back from the dead as one; 'late': joining once they're out.
   */
  private turn(how: 'alpha' | 'infected' | 'late'): void {
    if (this.team === ZOMBIES) return;
    const inPlace = how === 'alpha' && this.alive;
    if (inPlace) {
      this.dropLoot();
      this.clearAbilities();
      this.endCloak();
      this.setGunPrompt(null);
      this.triggerHeld = false;
    }
    this.changeTeam(ZOMBIES);
    // Back from the dead, respawn fills it up; otherwise it's a zombie's health from here.
    if (how !== 'infected' && this.alive) {
      this.hp = this.maxHp;
      this.hud.update({ hp: this.hp });
      void this.net.sendState({ hp: this.hp });
    }
    if (how === 'late') {
      this.hud.toast('The infection is out — you join the zombies');
      return;
    }
    const swipe = this.touch ? 'tap ●' : fireName();
    this.hud.announce(how === 'alpha' ? 'YOU ARE PATIENT ZERO' : "YOU'VE TURNED", `Claws only — ${swipe} to swipe · infect every survivor`, 3500);
    sfx.playGrowl(1.2);
  }

  /** Who's still in it: survivors standing (the dead ones are turning) and zombies, alive or not */
  private infCount(): InfCount {
    const heads = this.headcount();
    return { survivors: heads[SURVIVORS].alive, zombies: heads[ZOMBIES].size };
  }

  /** Survivors still standing (bots included), by id */
  private survivorIds(): string[] {
    return Object.entries(this.players)
      .filter(([id, p]) => (id === this.playerId
        ? !this.spectating && this.alive && this.team === SURVIVORS
        : !p.spec && p.alive !== false && p.team === SURVIVORS))
      .map(([id]) => id);
  }

  /** Every frame in Infection: turn if we were picked, tick the head start down, banners, and the referee's calls. */
  private updateInfection(): void {
    const g = this.game;
    const now = this.net.serverNow();
    const phase = infPhaseOf(g.inf, g.startedAt, now);
    if (phase === 'live' && !this.roundOver && !this.spectating && this.team === SURVIVORS && isAlpha(g.inf, this.playerId)) {
      // Picked to start it: turn where we stand (or, dead just now, on the way back).
      if (this.alive) this.turn('alpha');
      else this.infected = true;
    }
    if (phase === 'countdown' && g.startedAt && !this.roundOver) {
      const left = Math.ceil((infectAt(g.startedAt) - now) / 1000);
      if (left !== this.lastTick && left > 0 && left <= 3) sfx.playChannelTick();
      this.lastTick = left;
    }
    if (!this.roundOver) this.announceInfection(phase);
    this.refereeInf();
  }

  /** The outbreak, and the last survivor: a banner each, once. */
  private announceInfection(phase: ReturnType<typeof infPhaseOf>): void {
    if (phase !== 'live') return;
    const name = (id: string) => (id === this.playerId ? 'You' : this.players[id]?.name || 'Someone');
    if (!this.infAnnounced.outbreak) {
      this.infAnnounced.outbreak = true;
      // (The first zombies have their own, from turn().)
      if (!isAlpha(this.game.inf, this.playerId)) {
        const first = Object.keys(this.game.inf?.alpha ?? {}).map(name);
        const who = first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first[first.length - 1]}` : first[0] ?? 'Someone';
        this.hud.announce('OUTBREAK', this.zombie ? 'Infect every survivor' : `${who} turned — keep your distance`, 3500);
        sfx.playGrowl(0.8);
      }
    }
    const survivors = this.survivorIds();
    const last = survivors.length === 1 && this.infCount().zombies > 0 ? survivors[0]! : null;
    if (!last || last === this.infAnnounced.last) return;
    this.infAnnounced.last = last;
    if (last === this.playerId) {
      this.hud.announce('LAST SURVIVOR', 'Everyone is coming for you — hold out until the clock runs out', 3500);
      sfx.playLeadLost();
    } else if (this.zombie) {
      this.hud.announce('ONE LEFT', `${name(last)} is the last survivor — they're on your radar`, 3000);
      sfx.playLeadGained();
    } else {
      this.hud.pushInfo(`${name(last)} is the last survivor`);
    }
  }

  /**
   * Room owner only: pick the first zombies once the head start is over (again, if they all left before
   * turning), and end the round when the last survivor falls. The clock running out is checkTimeLimit's.
   */
  private refereeInf(): void {
    if (this.infRefereeBusy || this.roundOver || !this.isLeader()) return;
    if (performance.now() - this.joinedAt < REFEREE_GRACE_MS) return;
    const g = this.game;
    const call = refereeCall(g.inf, g.startedAt, this.net.serverNow(), this.infCount());
    if (!call) return;
    const round = g.round;
    let change: (next: GameState) => boolean;
    if (call === 'pick') {
      const ids = this.survivorIds();
      const picks = pickAlphas(ids, alphaCount(this.rules.limit, ids.length));
      if (!picks.length) return;
      const before = g.inf?.t ?? null;
      change = (next) => {
        // Only if nobody picked in the meantime.
        if (next.round !== round || next.ended || (next.inf?.t ?? null) !== before) return false;
        next.inf = { alpha: Object.fromEntries(picks.map((id) => [id, true as const])), t: this.net.serverNow() } satisfies InfRecord;
        return true;
      };
    } else {
      change = (next) => {
        if (next.round !== round || next.ended) return false;
        this.finishRound(next, ZOMBIES, teamInfo(ZOMBIES, 'inf').name, 'score');
        return true;
      };
    }
    this.infRefereeBusy = true;
    this.net.mutateGame(change)
      .catch((err: unknown) => console.warn('Could not update the infection', err))
      .finally(() => { this.infRefereeBusy = false; });
  }

  /** What the HUD shows for the infection */
  private infView(now: number): HudState['inf'] {
    if (this.mode !== 'inf') return null;
    const g = this.game;
    const phase = infPhaseOf(g.inf, g.startedAt, now);
    const count = this.infCount();
    const survivors = this.survivorIds();
    const last = phase === 'live' && survivors.length === 1 && count.zombies > 0 ? survivors[0]! : null;
    return {
      phase,
      turnIn: phase === 'countdown' && g.startedAt ? Math.max(0, Math.ceil((infectAt(g.startedAt) - now) / 1000)) : 0,
      survivors: count.survivors,
      zombies: count.zombies,
      zombie: this.zombie,
      last: last === null ? null : last === this.playerId ? 'You' : this.players[last]?.name || 'Someone',
    };
  }

  /** A zombie's swipe: whoever is in reach takes CLAW_DAMAGE (a fresh survivor goes down in one). */
  private claw(): void {
    this.endProtection();
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const best = this.meleeTarget(origin, CLAW_RANGE);
    sfx.playKnife(1.3);
    this.stats.shots++;
    const dmg = best ? CLAW_DAMAGE : 0;
    if (best) {
      this.stats.hits++;
      const target = this.remotes.get(best.id);
      if (target) {
        this.stats.damage += Math.min(dmg, target.displayedHp);
        target.reveal(dmg);
      }
      this.hud.hitmarker(false);
      sfx.playMeleeHit();
    }
    this.net.sendEvent({ type: 'melee', w: 'claw', o: toArr(origin), hit: best?.id ?? null, dmg, head: !!best?.head });
    this.recorder.event({ t: this.net.serverNow(), kind: 'knife', from: this.playerId });
  }

  /** Zombies we can hear groan now and then, from where they are. */
  private updateGrowls(): void {
    if (!zombieMode(this.mode) || !this.joined) {
      if (this.growlAt.size) this.growlAt.clear();
      return;
    }
    const now = performance.now();
    const interval = GROWL_INTERVAL * 1000 * (this.mode === 'hrd' ? 2.5 : 1);
    for (const [id, r] of this.remotes) {
      if (!r.alive || !r.isZombie || this.playback) {
        this.growlAt.delete(id);
        continue;
      }
      const due = this.growlAt.get(id);
      if (due === undefined) {
        this.growlAt.set(id, now + interval * (0.3 + Math.random()));
      } else if (now >= due) {
        this.growlAt.set(id, now + interval * (0.5 + Math.random()));
        const heard = this.seenThrough(id) ? { volume: 0.6, at: undefined } : this.heardFrom(r.position);
        const kind = r.zombieKind;
        if (heard) sfx.playGrowl(heard.volume * (kind === 'boss' ? 1.6 : 1), heard.at, kind ? ZOMBIE_KINDS[kind].growl : 1);
      }
    }
  }

  // ---------------------------------------------------------------- horde

  /** Survivors playing (bots included, not the zombies), and how many of them are standing */
  private hordeSurvivors(): Survivors {
    return this.headcount()[SURVIVORS];
  }

  /** The waves record changed: the next wave set up means the last was cleared */
  private onHorde(prev: HordeRecord | undefined, next: HordeRecord | undefined, first: boolean): void {
    if (first || !prev || !next || next.wave !== prev.wave + 1) return;
    this.waveCleared(prev.wave, next);
  }

  /** A wave cleared: everyone who fell is back, and everyone standing is healed and restocked, for the break. */
  private waveCleared(wave: number, next: HordeRecord): void {
    if (this.roundOver) return;
    this.hud.announce(`WAVE ${wave} CLEARED`, `Wave ${next.wave} in ${BREAK} s — everyone's back, healed and restocked`, 3500);
    sfx.playLeadGained();
    this.bots.hordeBreak();
    if (this.spectating || !this.joined) return;
    this.hud.toast(`+${this.shop.onWave(wave)} points`);
    this.career.noteWave(wave);
    this.hint('shop', () => `Spend your points between waves: ${this.touch ? 'tap them' : inputName('shop')}`);
    if (!this.alive) {
      this.respawn();
      return;
    }
    if (this.revival.isDown) this.getUp(1);
    this.heal(this.maxHp);
    this.weapon.takeAmmo();
  }

  /** Every frame in Horde: the start of each wave, the break's last seconds, and the referee's calls. */
  private updateHorde(): void {
    const rec = this.game.horde;
    const now = this.net.serverNow();
    if (rec && !this.roundOver) {
      const key = `${this.game.round}:${rec.wave}`;
      if (now >= rec.at && this.waveAnnounced !== key) {
        this.waveAnnounced = key;
        const last = rec.wave >= this.rules.limit;
        this.hud.announce(last ? 'FINAL WAVE' : `WAVE ${rec.wave}`, `${rec.left} zombies${last ? ' — hold on!' : ''}`, 3000);
        sfx.playRoundStart();
        sfx.playGrowl(1);
        // Shop's closed: back to it.
        if (this.hud.get().shopOpen) this.closeInventory(true);
      } else if (now < rec.at) {
        const left = Math.ceil((rec.at - now) / 1000);
        if (left !== this.lastTick && left > 0 && left <= 3) sfx.playChannelTick();
        this.lastTick = left;
      }
    }
    const boss = this.roundOver ? null : this.boss();
    if (boss && !this.bossUp) {
      this.hud.announce(boss.name.toUpperCase(), 'Bring it down together', 3500);
      sfx.playGrowl(1.6, undefined, ZOMBIE_KINDS.boss.growl);
    }
    this.bossUp = !!boss;
    if (!this.roundOver) this.revival.update();
    this.refereeHorde();
  }

  /**
   * Room owner only: set up the first wave, start the next once the last is cleared, and call the round:
   * won with the mode's last wave cleared, lost with everyone down mid-wave. (The owner's bot host brings
   * the zombies on and counts them off.)
   */
  private refereeHorde(): void {
    if (this.hordeRefereeBusy || this.roundOver || !this.isLeader()) return;
    if (performance.now() - this.joinedAt < REFEREE_GRACE_MS) return;
    const g = this.game;
    const survivors = this.hordeSurvivors();
    const call = hordeRefereeCall(g.horde, this.net.serverNow(), survivors, this.rules.limit)
      ?? (breakCut(g.horde, this.net.serverNow(), this.people()) ? 'ready' : null);
    if (!call) return;
    const round = g.round;
    const wave = g.horde?.wave ?? 0;
    const same = (next: GameState) => next.round === round && !next.ended && (next.horde?.wave ?? 0) === wave;
    const best = (next: GameState, reached: number) => { next.hordeBest = Math.max(next.hordeBest ?? 0, reached); };
    let change: (next: GameState) => boolean;
    if (call === 'first') {
      change = (next) => {
        if (!same(next) || next.horde) return false;
        next.horde = newWave(1, survivors.size, this.net.serverNow());
        return true;
      };
    } else if (call === 'next') {
      change = (next) => {
        if (!same(next) || !next.horde || next.horde.left > 0) return false;
        best(next, wave);
        next.horde = newWave(wave + 1, survivors.size, this.net.serverNow());
        return true;
      };
    } else if (call === 'ready') {
      change = (next) => {
        if (!same(next) || !next.horde || next.horde.at - this.net.serverNow() <= READY_IN * 1000) return false;
        next.horde.at = Math.round(this.net.serverNow() + READY_IN * 1000);
        return true;
      };
    } else if (call === 'won') {
      change = (next) => {
        if (!same(next) || !next.horde || next.horde.left > 0) return false;
        best(next, wave);
        this.finishRound(next, SURVIVORS, teamInfo(SURVIVORS, 'hrd').name, 'score');
        return true;
      };
    } else {
      change = (next) => {
        if (!same(next) || !next.horde || next.horde.left <= 0) return false;
        best(next, wave);
        this.finishRound(next, ZOMBIES, teamInfo(ZOMBIES, 'hrd').name, 'score');
        return true;
      };
    }
    this.hordeRefereeBusy = true;
    this.net.mutateGame(change)
      .catch((err: unknown) => console.warn('Could not update the horde', err))
      .finally(() => { this.hordeRefereeBusy = false; });
  }

  /** Whoever's playing for real: no bots, zombies or spectators */
  private people(): string[] {
    return Object.entries(this.players).filter(([id, p]) => !p.bot && !p.npc && !(id === this.playerId ? this.spectating : p.spec)).map(([id]) => id);
  }

  /** The shop is for the breaks */
  private shopOpens(): boolean {
    return this.mode === 'hrd' && this.joined && this.standing && !this.roundOver
      && !!this.game.horde && hordePhaseOf(this.game.horde, this.net.serverNow()) === 'break';
  }

  openShop(): void {
    if (this.mode !== 'hrd' || this.roundOver || this.inventoryOpen) return;
    if (!this.shopOpens()) {
      if (this.locked && this.standing) this.hud.toast('The shop opens between waves');
      return;
    }
    if (this.touch) this.touchInventory();
    else this.openInventory();
    this.hud.update({ shopOpen: this.inventoryOpen });
  }

  buy(id: ShopItemId): void {
    if (this.shop.buy(id)) sfx.playPickup();
    else sfx.playDenied();
  }

  /** Ready for the wave to start early, or not after all */
  toggleReady(): void {
    const { round } = this.game;
    const wave = this.game.horde?.wave;
    const ready = !this.game.horde?.ready?.[this.playerId];
    this.net.mutateGame((next) => {
      if (next.round !== round || !next.horde || next.horde.wave !== wave || this.net.serverNow() >= next.horde.at) return false;
      const all = { ...next.horde.ready };
      if (ready) all[this.playerId] = true;
      else delete all[this.playerId];
      next.horde.ready = all;
      return true;
    }).catch((err: unknown) => console.warn('Could not say we are ready', err));
  }

  /** The wave's boss, while it's up: its name and the share of its health left */
  private boss(): { name: string; health: number } | null {
    const p = Object.values(this.players).find((o) => o.npc && o.kind === 'boss' && o.alive);
    return p ? { name: p.name, health: Math.max(0, Math.min(1, p.hp / zombieHp(this.game.horde?.wave ?? 1))) } : null;
  }

  /** What the HUD shows for the waves */
  private hordeView(now: number): HudState['horde'] {
    if (this.mode !== 'hrd') return null;
    const rec = this.game.horde;
    const survivors = this.hordeSurvivors();
    return {
      wave: rec?.wave ?? 1,
      waves: this.rules.limit,
      phase: hordePhaseOf(rec, now),
      startsIn: rec ? Math.max(0, Math.ceil((rec.at - now) / 1000)) : 0,
      left: rec?.left ?? 0,
      standing: survivors.alive,
      players: survivors.size,
      best: this.game.hordeBest ?? 0,
      boss: this.boss(),
      fallen: this.friends().filter((f) => f.down !== null).length,
      out: this.watchingTeam,
      down: this.revival.view(),
      shop: this.shop.view(),
    };
  }

  // ---------------------------------------------------------------- combat

  /** @param source where the hit came from (the shooter's muzzle, or the grenade blast) */
  private takeDamage(
    dmg: number | undefined, fromId: string, head: boolean, weapon: WeaponKind, source: THREE.Vector3,
  ): void {
    if (!this.standing || this.roundOver || this.isAlly(fromId)) return;
    // Just respawned: nothing gets through until we've had a moment (or shot first).
    if (performance.now() < this.protectedUntil) return;
    // Headshots-only modes: body hits and blasts don't count (the flag club and the knife still do).
    if (this.rules.headshotsOnly && !head && weapon !== 'flag' && weapon !== 'knife' && weapon !== 'claw') return;
    // Never trust the number another client sent beyond what the game allows.
    let amount = Math.min(Math.max(Number(dmg) || 0, 0), maxDamage(weapon));
    // Show where it came from even when the shield soaks it up.
    this.hitSources.set(fromId, { at: source, time: performance.now(), damage: amount });
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, amount);
      this.shieldHp -= absorbed;
      amount -= absorbed;
      if (this.shieldHp <= 0) this.endShield();
    }
    amount = this.shop.absorb(amount);
    this.hp -= amount;
    this.hud.update({ hp: Math.max(0, this.hp) });
    this.hud.flashDamage();
    this.shake = Math.min(1, this.shake + 0.25 + amount / 80);
    sfx.playHurt(this.hurtFrom(source));
    buzz(this.hp > 0 ? BUZZ.hurt : BUZZ.death);
    if (this.hp <= 0) {
      const othersUp = this.hordeSurvivors().alive - 1;
      if (goesDown(this.mode, hordePhaseOf(this.game.horde, this.net.serverNow()), othersUp)) this.fallDown({ killer: fromId, head, weapon });
      else this.die(fromId, head, weapon);
    }
    else if (amount > 0) void this.net.sendState({ hp: this.hp });
  }

  private die(killerId: string, head: boolean, weapon: WeaponKind): void {
    // (Bled out: the kill cam would show a moment long gone.)
    const bled = this.revival.isDown;
    this.endDown();
    this.endCloak();
    this.setGunPrompt(null);
    this.alive = false;
    this.hp = 0;
    this.deaths++;
    this.shop.onDeath();
    this.saveSession();
    // Search & Destroy: no respawns, the next round brings everyone back. Horde: the end of the wave does.
    const waiting = this.mode === 'snd' || this.mode === 'hrd';
    this.respawnTimer = waiting ? Infinity : this.rules.respawn;
    // Infection: a survivor who dies once the zombies are out comes back as one of them (see respawn).
    this.infected = this.mode === 'inf' && this.team === SURVIVORS && deathInfects(this.game.inf, this.game.startedAt, this.net.serverNow());
    this.channel = null;
    this.triggerHeld = false;
    this.aimHeld = false;
    // Our picked-up gun and abilities fall around the body for anyone to grab; their effects end.
    const dropped = this.dropLoot();
    this.clearAbilities();
    this.stats.streak = 0;
    this.moments.onDeath();
    this.carry = null;
    void this.dropFlag();
    void this.dropBomb();
    void this.net.sendState({ alive: false, hp: 0, deaths: this.deaths, shield: false });
    this.net.sendEvent({ type: 'kill', killer: killerId, victim: this.playerId, head, weapon });
    if (killerId && killerId !== this.playerId) this.creditKiller(killerId);
    const self = !killerId || killerId === this.playerId;
    this.hud.update({
      hp: 0,
      death: {
        killerName: self ? '' : this.players[killerId]?.name || 'someone', self, weapon, head, dropped, respawnIn: waiting ? -1 : this.rules.respawn,
        ...(this.infected ? { infected: true } : {}),
        ...(this.mode === 'hrd' ? { untilWave: true } : {}),
      },
    });
    if (!self && !bled && weapon !== 'bomb') this.startKillcam(killerId, weapon, head);
  }

  /** Scatter the picked-up gun and abilities (with their ammo / uses left) on the floor around where we died. */
  private dropLoot(): boolean {
    if (!this.rules.guns && !this.rules.abilities && !this.rules.ammo) return false;
    const gun = this.weapon.takeSpecial();
    const items: PickupRecord[] = [
      ...(gun && gun.rounds > 0 && isPickupGun(gun.kind) ? [{ type: gun.kind, uses: gun.rounds, x: 0, z: 0 }] : []),
      ...this.inventory.takeAll().map((a) => ({ type: a.type, uses: a.usesLeft, x: 0, z: 0 })),
    ];
    if (!items.length) return false;
    const p = this.player.position;
    const spots = this.pickups.scatterAround(p.x, p.z, items.length);
    items.forEach((item, i) => void this.net.spawnPickup({ ...item, ...spots[i]! }));
    return true;
  }

  /** Give the kill to `killerId`, and the point to their team in TDM. `victimTeam`: ours, or a bot's we play. */
  private creditKiller(killerId: string, victimTeam: Team | null = this.team): void {
    const round = this.game.round;
    const killer = this.players[killerId];
    // Team deathmatch modes score a point per kill (CTF scores captures, S&D rounds).
    if (this.mode === 'tdm' && killer?.team && killer.team !== victimTeam) this.addTeamScore(killer.team);
    this.net.creditKill(killerId)
      .then((kills) => {
        if (MODES[this.mode].teams || kills === null) return;
        // The limit, or, in overtime, pulling clear at the top, wins it.
        const ahead = !!this.game.overtime && Object.entries(this.players)
          .every(([id, p]) => id === killerId || p.spec || (id === this.playerId ? this.kills : p.kills || 0) < kills);
        if (kills >= this.rules.limit || ahead) this.endRound(round, killerId, killer?.name || 'Someone');
      })
      .catch((err: unknown) => console.warn('Could not credit the kill', err));
  }

  private clearAbilities(): void {
    this.inventory.clear();
    if (this.inventoryOpen) this.closeInventory(false);
    this.shieldHp = 0;
    this.speedUntil = 0;
    this.lifestealUntil = 0;
    this.endScan();
    this.player.speedMultiplier = 1;
  }

  /** @param at where to come back (a round start's planned spot); otherwise picked here */
  private respawn(at: THREE.Vector3 | null = null): void {
    this.stopWatching();
    if (this.infected) {
      this.infected = false;
      if (this.mode === 'inf' && this.team === SURVIVORS && !this.roundOver) this.turn('infected');
    }
    this.endDown();
    const spawn = at ?? this.pickSpawn();
    this.player.teleport(spawn, Math.atan2(spawn.x, spawn.z));
    this.hp = this.maxHp;
    this.alive = true;
    this.weapon.reset();
    if (this.rules.loadout === 'random') this.spinRoulette();
    this.hitSources.clear();
    const wasDead = !!this.hud.get().death;
    this.hud.update({ hp: this.hp, death: null });
    if (wasDead) this.hud.update({ respawnFlash: this.hud.get().respawnFlash + 1 });
    // A moment's grace against being shot the instant we're back; the first shot we fire ends it.
    this.protectedUntil = performance.now() + SPAWN_PROTECT_MS;
    this.hint('spawn-protect', () => 'Protected for a moment after spawning — firing ends it');
    void this.net.sendState({ ...this.poseState(), hp: this.hp, alive: true, inv: true });
  }

  /** Spawn protection is over: time's up, or we attacked. */
  private endProtection(): void {
    if (!this.protectedUntil) return;
    this.protectedUntil = 0;
    if (this.joined) void this.net.sendState({ inv: null });
  }

  /**
   * Where everyone else's body is (the bots we play have real ones already: their movement's). Filled in
   * every frame, so the list and its entries are reused.
   */
  private bodyPoses(): BodyPose[] {
    const list = this.bodyPoseList;
    let n = 0;
    for (const [id, r] of this.remotes) {
      if (this.bots.has(id)) continue;
      const data = this.players[id];
      const p = r.position;
      const pose = (list[n++] ??= { id, x: 0, y: 0, z: 0, stance: 'stand', solid: false });
      pose.id = id;
      pose.x = p.x;
      pose.y = p.y;
      pose.z = p.z;
      pose.stance = data?.stance ?? 'stand';
      pose.solid = r.alive && !data?.spec && !(data && isDown(data)) && !this.playback;
    }
    list.length = n;
    return list;
  }

  /**
   * Where `id` (us or a bot we play) starts a round, so that everyone starting at once spreads over the map
   * (FFA) or their team's spawns, the same on every client (see spawnPlan.ts). Null if there are no spawns.
   */
  private roundSpawnFor(id: string, team: Team | null): THREE.Vector3 | null {
    // Free-for-all: the map's spawns sit mostly around the two team bases, so the pickup spots (reachable,
    // clear, all over the map) are starting places too. Team modes start at their own base; Infection,
    // where everyone starts a survivor, all over the map like free-for-all.
    const spread = !team || this.mode === 'inf';
    const points = !spread
      ? this.world.spawns.filter((s) => s.team === team)
      : [...this.world.spawns, ...this.world.pickupSpots.map((p) => ({ pos: new THREE.Vector3(p.x, p.y, p.z), team: null }))];
    const teamOf = (pid: string, p: PlayerState) => (pid === this.playerId ? this.team : p.team ?? null);
    const ids = Object.entries(this.players)
      .filter(([pid, p]) => (pid === this.playerId ? !this.spectating : !p.spec) && (spread || teamOf(pid, p) === team))
      .map(([pid]) => pid);
    if (!ids.includes(id)) ids.push(id);
    const salt = spawnSalt(`${this.game.round}:${this.game.snd?.n ?? 0}:${this.mapSpec.seed}`);
    const plan = roundSpawn(points.map((s) => ({ x: s.pos.x, z: s.pos.z })), ids, id, salt);
    if (!plan) return null;
    const at = points[plan.index]!.pos.clone();
    at.x += plan.dx;
    at.z += plan.dz;
    return at;
  }

  /** Prefer spawn points far away from living enemies, and never one someone is standing on. */
  private pickSpawn(): THREE.Vector3 {
    const enemies = [...this.remotes]
      .filter(([id, r]) => r.alive && !this.isAlly(id))
      .map(([, r]) => r.target);
    const standing = [...this.remotes.values()].filter((r) => r.alive).map((r) => r.target);
    // Free-for-all: the map's spawns sit mostly around the two team bases, so the pickup spots (reachable,
    // clear, all over the map) are places to come back at too. Team modes come back at their own base;
    // Infection's zombies anywhere out of the survivors' way, as in free-for-all.
    const spread = !this.team || this.mode === 'inf';
    const all = !spread
      ? teamSpawns(this.world.spawns, this.team!)
      : [...this.world.spawns.map((s) => s.pos), ...this.world.pickupSpots.map((p) => new THREE.Vector3(p.x, p.y, p.z))];
    const free = all.filter((p) => standing.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > SPAWN_CLEARANCE));
    const points = free.length ? free : all;
    // Far from enemies, and out of their sight: a spot an enemy can see counts as much nearer than it is.
    const safety = (p: THREE.Vector3) => (enemies.length
      ? Math.min(...enemies.map((e) => e.distanceTo(p))) - (this.enemySees(p, enemies) ? SPAWN_SEEN_PENALTY : 0)
      : Infinity);
    if (spread) {
      // Free-for-all: anywhere safe, at random (see pickRespawn).
      const i = pickRespawn(points.length, (k) => safety(points[k]!));
      return (points[i] ?? new THREE.Vector3()).clone();
    }
    const scored = points.map((p) => ({ p, d: enemies.length ? safety(p) : Math.random() * 100 }));
    scored.sort((a, b) => b.d - a.d);
    const choice = scored[Math.floor(Math.random() * Math.min(3, scored.length))];
    return (choice?.p ?? new THREE.Vector3()).clone();
  }

  /** Any of `enemies` (feet positions) has a clear line to someone standing at `p` */
  private enemySees(p: THREE.Vector3, enemies: THREE.Vector3[]): boolean {
    const from = _spawnEye.set(p.x, p.y + EYE_HEIGHT, p.z);
    for (const e of enemies) {
      const to = _spawnTarget.set(e.x, e.y + EYE_HEIGHT, e.z);
      if (to.distanceTo(from) > SPAWN_SEEN_RANGE) continue;
      if (this.clearLine(from, to)) return true;
    }
    return false;
  }

  /** Nothing a bullet stops at (the map, barriers, turrets) between `a` and `b` */
  private clearLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    return this.physics?.clearLine(a, b) ?? true;
  }

  private shoot(): void {
    this.endCloak();
    this.endProtection();
    const gun = this.weapon.gun;
    const def = GUNS[gun];
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const forward = this.camera.getWorldDirection(new THREE.Vector3());

    const moving = this.player.horizontalSpeed > 1;
    // Crouching steadies your aim (sliding doesn't); aiming down sights tightens it far more.
    const steady = (this.player.stance === 'crouch' ? 0.6 : 1) * THREE.MathUtils.lerp(1, def.adsSpread, this.weapon.aim);
    const spread = (def.spread
      + (moving ? def.movingSpread : 0)
      + (this.player.onGround ? 0 : def.airSpread)
      + (def.auto ? Math.min(this.weapon.shotsInBurst, 10) * 0.0015 : 0)) * steady;

    const hitboxes: THREE.Object3D[] = [];
    // Bullets pass through teammates.
    for (const [id, r] of this.remotes) if (!this.isAlly(id)) hitboxes.push(...r.hitboxes);

    // One ray per pellet (the shotgun fires nine); damage adds up per player hit.
    const ends: THREE.Vector3[] = [];
    const damageTo = new Map<string, number>();
    /** Damage to enemy barriers and turrets, by id */
    const depDamage = new Map<string, number>();
    let anyHead = false;
    for (let p = 0; p < def.pellets; p++) {
      // The same scatter as the bots' (even over the cone, not crowded at its edge).
      const dir = fromArr(scatter([forward.x, forward.y, forward.z], spread));
      // The map, barriers and turrets are cast in the physics world; players' hitboxes only up to
      // the wall (the same idea as the bots' shots in training).
      const wall = this.physics?.castRay(origin, dir, def.range) ?? null;
      this.raycaster.set(origin, dir);
      this.raycaster.far = wall?.toi ?? def.range;
      const hit = this.raycaster.intersectObjects(hitboxes, false)[0];
      const end = hit ? hit.point : origin.clone().addScaledVector(dir, wall?.toi ?? def.range);
      ends.push(end);
      const hitbox = hit?.object.userData as Partial<HitboxData> | undefined;
      const id = hitbox?.playerId;
      if (hit || wall) this.effects.impact(end, id ? 0xff3b3b : 0xffc35c);
      this.debris.shot(origin, end);
      const dep = !hit && wall ? this.deployableOf(wall.key) : null;
      if (dep && this.canBreak(dep.owner, this.playerId)) {
        depDamage.set(dep.id, (depDamage.get(dep.id) ?? 0) + shotDamage(gun, false, wall!.toi));
      }
      if (!id || !hit) continue;
      const head = !!hitbox?.head;
      // Headhunter rules: a body shot does nothing.
      if (this.rules.headshotsOnly && !head) continue;
      anyHead ||= head;
      const legs = !head && !!this.remotes.get(id)?.hitOnLegs(hit.point.y);
      damageTo.set(id, (damageTo.get(id) ?? 0) + shotDamage(gun, head, hit.distance, legs));
    }

    this.stats.shots++;
    if (damageTo.size) {
      this.stats.hits++;
      if (anyHead) this.stats.headshots++;
      let dealt = 0;
      for (const [id, dmg] of damageTo) {
        const target = this.remotes.get(id);
        if (target) {
          const real = Math.min(dmg, target.displayedHp);
          this.stats.damage += real;
          dealt += real;
          target.reveal(dmg);
        }
      }
      if (this.lifestealUntil > performance.now()) this.heal(Math.round(dealt * LIFESTEAL_FRACTION));
      this.hud.hitmarker(anyHead);
      sfx.playHit(anyHead);
    } else if (depDamage.size) {
      this.hud.hitmarker(false);
    }
    const dep = Object.fromEntries([...depDamage].map(([id, d]) => [id, Math.round(d)]));
    if (depDamage.size) this.damageDeployables(dep, this.playerId, Infinity);

    const muzzle = this.camera.localToWorld(this.weapon.muzzleOffset());
    for (const end of ends) this.effects.tracer(muzzle, end);
    sfx.playShot(0.7, gun);
    // The kick: up, and sideways along the gun's pattern (automatics; a single shot just wanders a
    // little), as hard as the mode says. It settles back on its own once the firing stops (see LocalPlayer.kick).
    const recoil = def.recoil * (1 - 0.45 * this.weapon.aim) * this.rules.recoil;
    const pattern = def.auto ? RECOIL_PATTERN[(this.weapon.shotsInBurst - 1) % RECOIL_PATTERN.length]! * 0.6 : 0;
    this.player.kick((pattern + (Math.random() - 0.5) * (def.auto ? 0.3 : 0.5)) * recoil, recoil);

    const [first, ...rest] = ends.map(toArr);
    const shot = { o: toArr(muzzle), e: first ?? toArr(origin) };
    const extra = { ...(gun !== 'rifle' ? { w: gun } : {}), ...(rest.length ? { ends: rest } : {}), ...(depDamage.size ? { dep } : {}) };
    if (def.pellets > 1) {
      // Firebase rejects undefined, so hits only goes in when something was hit.
      const hits = Object.fromEntries([...damageTo].map(([id, d]) => [id, Math.round(d)]));
      this.net.sendEvent({ type: 'shot', ...shot, ...extra, ...(damageTo.size ? { hits } : {}) });
    } else {
      const [hitId, dmg] = [...damageTo][0] ?? [null, 0];
      // A miss leaves out who was hit and for how much: most shots miss, and every client receives each one.
      this.net.sendEvent({ type: 'shot', ...shot, ...extra, ...(hitId ? { hit: hitId, dmg, head: anyHead } : {}) });
    }
    this.recorder.event({ t: this.net.serverNow(), kind: 'shot', ...shot, ...extra, hit: damageTo.size > 0, from: this.playerId });
  }

  /**
   * Swing the carried flag: short rays fanned across the view (a club is forgiving to aim)
   * find the nearest enemy within reach. Walls in the way block it. Shown to others as a throw.
   */
  private swingFlag(): void {
    this.endCloak();
    this.endProtection();
    this.throws++;
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const best = this.meleeTarget(origin, MELEE_RANGE);
    sfx.playSwing(0.8);
    this.stats.shots++;
    const dmg = best ? (best.head ? MELEE_HEAD_DAMAGE : MELEE_DAMAGE) : 0;
    if (best) {
      this.stats.hits++;
      if (best.head) this.stats.headshots++;
      const target = this.remotes.get(best.id);
      if (target) {
        this.stats.damage += Math.min(dmg, target.displayedHp);
        target.reveal(dmg);
      }
      this.hud.hitmarker(best.head);
      sfx.playMeleeHit();
    }
    this.net.sendEvent({ type: 'melee', o: toArr(origin), hit: best?.id ?? null, dmg, head: !!best?.head });
  }

  /**
   * The nearest enemy a close-range strike from `origin` (our eyes) reaches: short rays fanned across
   * the view (forgiving to aim); walls in the way block it.
   */
  private meleeTarget(origin: THREE.Vector3, range: number): { id: string; head: boolean; distance: number } | null {
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const hitboxes: THREE.Object3D[] = [];
    for (const [id, r] of this.remotes) if (!this.isAlly(id)) hitboxes.push(...r.hitboxes);
    let best: { id: string; head: boolean; distance: number } | null = null;
    for (const yaw of [0, -0.22, 0.22, -0.42, 0.42]) {
      for (const pitch of [0, -0.18]) {
        const dir = forward.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        dir.y += pitch;
        this.raycaster.set(origin, dir.normalize());
        this.raycaster.far = this.physics?.castRay(origin, dir, range)?.toi ?? range;
        const hit = this.raycaster.intersectObjects(hitboxes, false)[0];
        const box = hit?.object.userData as Partial<HitboxData> | undefined;
        if (!hit || !box?.playerId) continue;
        if (!best || hit.distance < best.distance) best = { id: box.playerId, head: !!box.head, distance: hit.distance };
      }
    }
    return best;
  }

  /**
   * V (or the touch knife button): a quick knife slash, 50 damage to the nearest enemy within reach,
   * head or body. The gun drops for a moment. Carrying the flag, the flag is swung instead.
   */
  knife(): void {
    if (!this.standing || !this.joined || this.roundOver || this.inventoryOpen) return;
    this.endProtection();
    // A zombie has only its claws.
    if (this.zombie) {
      if (this.weapon.tryClaw(CLAW_COOLDOWN)) this.claw();
      return;
    }
    if (this.carryingFlag()) {
      if (this.weapon.trySwing(MELEE_COOLDOWN)) this.swingFlag();
      return;
    }
    if (!this.weapon.startKnife(KNIFE_COOLDOWN)) return;
    this.endCloak();
    this.aimHeld = false;
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const best = this.meleeTarget(origin, KNIFE_RANGE);
    sfx.playKnife();
    this.stats.shots++;
    const dmg = best ? KNIFE_DAMAGE : 0;
    if (best) {
      this.stats.hits++;
      const target = this.remotes.get(best.id);
      if (target) {
        this.stats.damage += Math.min(dmg, target.displayedHp);
        target.reveal(dmg);
      }
      this.hud.hitmarker(false);
      sfx.playKnifeHit();
    }
    this.net.sendEvent({ type: 'melee', w: 'knife', o: toArr(origin), hit: best?.id ?? null, dmg, head: !!best?.head });
    this.recorder.event({ t: this.net.serverNow(), kind: 'knife', from: this.playerId });
  }

  /** Q / mouse wheel / the touch swap button: rifle <-> picked-up gun. */
  switchGun(): void {
    if (!this.standing || this.roundOver || this.weapon.meleeMode) return;
    if (this.weapon.switchGun()) {
      this.aimHeld = false;
      sfx.playSwitch();
    }
  }


  // ---------------------------------------------------------------- abilities

  private useAbility(slot: number): void {
    if (this.roundOver) return;
    const now = performance.now();
    const check = this.inventory.check(slot, now);
    if (!check.ok) {
      if (now - this.deniedAt < 700) return;
      this.deniedAt = now;
      const view = this.inventory.view(now)[slot];
      if (check.reason === 'empty' || !view) {
        this.hud.toast('Empty slot — pick up an ability');
      } else {
        this.hud.toast(`${ABILITIES[view.type].name} ready in ${(Math.max(0, view.readyAt - now) / 1000).toFixed(1)} s`);
        this.hud.update({ slotDenied: { n: (this.hud.get().slotDenied?.n ?? 0) + 1, slot } });
      }
      sfx.playDenied();
      return;
    }
    const type = check.type;
    // Refuse instead of wasting a use
    if (type === 'medkit' && this.hp >= this.maxHp) {
      this.hud.toast('Already at full health');
      sfx.playDenied();
      return;
    }
    // Attacking ends spawn protection; patching yourself up or hiding doesn't.
    if (type === 'grenade' || type === 'molotov' || type === 'flash' || type === 'turret' || type === 'mine') this.endProtection();

    switch (type) {
      case 'medkit':
        this.hp = Math.min(this.maxHp, this.hp + MEDKIT_HEAL);
        this.hud.update({ hp: this.hp });
        void this.net.sendState({ hp: this.hp });
        break;
      case 'shield':
        this.shieldHp = SHIELD_AMOUNT;
        this.shieldUntil = now + SHIELD_DURATION * 1000;
        void this.net.sendState({ shield: true });
        break;
      case 'speed':
        this.speedUntil = now + SPEED_DURATION * 1000;
        this.player.speedMultiplier = SPEED_MULTIPLIER;
        break;
      case 'dash':
        this.player.dash(DASH_SPEED);
        break;
      case 'scan':
        this.startScan(now);
        break;
      case 'molotov':
      case 'flash':
        if (this.weapon.meleeMode) {
          this.hud.toast("Hands full — you can't throw while carrying the flag");
          sfx.playDenied();
          return;
        }
        this.throwThrown(type);
        break;
      case 'turret':
        const turret = this.placeTurret();
        if (turret !== true) {
          this.hud.toast(turret === 'steep' ? 'Too steep for a turret here' : 'No room for a turret here');
          sfx.playDenied();
          return;
        }
        break;
      case 'mine':
        if (!this.placeMine()) {
          this.hud.toast("Can't put a mine down here");
          sfx.playDenied();
          return;
        }
        break;
      case 'lifesteal':
        this.lifestealUntil = now + LIFESTEAL_DURATION * 1000;
        break;
      case 'cloak':
        this.cloakUntil = now + CLOAK_DURATION * 1000;
        this.hud.update({ cloaked: true });
        void this.net.sendState({ cloak: true });
        break;
      case 'grenade':
        if (this.weapon.meleeMode) {
          this.hud.toast("Hands full — you can't throw while carrying the flag");
          sfx.playDenied();
          return;
        }
        this.throwGrenade();
        break;
      case 'smoke':
        this.throwSmoke();
        break;
      case 'wall':
        const wall = this.placeWall();
        if (wall !== true) {
          this.hud.toast(wall === 'steep' ? 'Too steep for a barrier here' : 'No room for a barrier here');
          sfx.playDenied();
          return;
        }
        break;
    }

    sfx.playAbility();
    this.bumpMyMatch('abilitiesUsed');
    if (this.inventory.consume(slot, now)) this.hud.toast(`${ABILITIES[type].name} used up`);
  }

  // ---------------------------------------------------------------- inventory

  private openInventory(): void {
    if (!this.standing || !this.joined) return;
    this.inventoryOpen = true;
    this.triggerHeld = false;
    // Free the mouse so the panel's buttons can be clicked.
    if (document.pointerLockElement) document.exitPointerLock();
    this.exitFreeMouse();
    this.hud.update({ inventoryOpen: true, paused: false });
  }

  /** @param resume grab the mouse again (only works from a key press or click) */
  closeInventory(resume: boolean): void {
    if (!this.inventoryOpen) return;
    this.inventoryOpen = false;
    this.hud.update({ inventoryOpen: false, shopOpen: false, paused: !this.locked && !resume });
    if (resume && !this.locked) this.requestPointerLock();
  }

  /** Put the ability in `slot` on the floor in front of us, with its remaining uses. */
  dropAbility(slot: number): void {
    if (!this.alive || !this.joined) return;
    const item = this.inventory.remove(slot);
    if (!item) return;
    const spot = this.itemDropSpot();
    const id = this.net.spawnPickup({ type: item.type, uses: item.usesLeft, ...spot });
    if (id) this.ignorePickup = { id, ...spot };
    this.bumpMyMatch('dropped');
    this.hud.toast(`Dropped ${ABILITIES[item.type].name}`);
    sfx.playAbility();
  }

  /** Put our picked-up gun on the floor in front of us, with its rounds left (back to the rifle). */
  dropGun(): void {
    if (!this.alive || !this.joined) return;
    const gun = this.weapon.takeSpecial();
    if (!gun || !isPickupGun(gun.kind)) return;
    if (gun.rounds > 0) {
      const spot = this.itemDropSpot();
      const id = this.net.spawnPickup({ type: gun.kind, uses: gun.rounds, ...spot });
      if (id) this.ignorePickup = { id, ...spot };
    }
    this.hud.toast(`Dropped ${GUNS[gun.kind].name}`);
    sfx.playSwitch();
  }

  /** The on-screen bag button: open the inventory (touch devices have no keyboard). */
  touchInventory(): void {
    // The on-screen controls hide behind the panel, so let go of anything they were holding.
    this.setTouchMove(null);
    this.setTouchFire(false);
    this.openInventory();
  }

  /** Where an item we drop lands: in front of us, or beside whatever already lies there (never stacked). */
  private itemDropSpot(): { x: number; z: number } {
    const { x, z } = this.dropSpot();
    return this.pickups.spotNear(x, z);
  }

  private dropSpot(): { x: number; z: number } {
    const p = this.player.position;
    const ahead = { x: p.x - Math.sin(this.player.yaw) * DROP_DISTANCE, z: p.z - Math.cos(this.player.yaw) * DROP_DISTANCE };
    const inside = (x: number, z: number) => this.world.blockedBy(new THREE.Box3(new THREE.Vector3(x, p.y + 0.2, z), new THREE.Vector3(x, p.y + 50, z)), 0.3);
    // Facing a wall: drop it at our feet instead (we'll ignore it until we step away).
    const spot = inside(ahead.x, ahead.z) ? { x: p.x, z: p.z } : ahead;
    return { x: Math.round(spot.x * 100) / 100, z: Math.round(spot.z * 100) / 100 };
  }

  private bumpMyMatch(key: keyof MyMatch): void {
    this.myMatch = { ...this.myMatch, [key]: this.myMatch[key] + 1 };
    this.hud.update({ myMatch: this.myMatch });
  }

  /** Drop the cloak (it ran out, we attacked, died, or the round ended). */
  private endCloak(): void {
    if (!this.cloakUntil) return;
    this.cloakUntil = 0;
    this.hud.update({ cloaked: false });
    void this.net.sendState({ cloak: false });
  }

  private endShield(): void {
    this.shieldHp = 0;
    void this.net.sendState({ shield: false });
  }

  private throwGrenade(): void {
    this.endCloak();
    this.throws++;
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const start = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.6);
    const velocity = dir.multiplyScalar(THROW_SPEED).add(new THREE.Vector3(0, THROW_LIFT, 0));
    // Simulate from the rounded values we send, so every client computes the identical arc.
    const o = toArr(start);
    const v = toArr(velocity);
    const trajectory = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, 'grenade', this.world.terrainAt);
    const id = randomId(8);
    this.grenades.launch(id, trajectory);
    this.net.sendEvent({ type: 'grenade', id, o, v });
    this.recorder.event({ t: this.net.serverNow(), kind: 'grenade', id, o, v });
    this.pendingBlasts.push({ id, at: performance.now() + trajectory.duration * 1000, p: trajectory.end, owner: this.playerId });
  }

  /** A smoke canister flies like a grenade and bursts where it lands. */
  private throwSmoke(): void {
    this.endCloak();
    this.throws++;
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const start = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.6);
    const velocity = dir.multiplyScalar(THROW_SPEED).add(new THREE.Vector3(0, THROW_LIFT, 0));
    const o = toArr(start);
    const v = toArr(velocity);
    const arc = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, 'smoke', this.world.terrainAt);
    const id = randomId(8);
    this.grenades.launch(id, arc, 'smoke');
    this.net.sendEvent({ type: 'smoke', id, o, v });
    this.recorder.event({ t: this.net.serverNow(), kind: 'smoke', id, o, v });
    this.pendingSmokes.push({ id, at: performance.now() + arc.duration * 1000, p: arc.end });
  }

  /** A molotov or flashbang: thrown like a grenade, it goes off where it lands. */
  private throwThrown(kind: 'molotov' | 'flash'): void {
    this.endCloak();
    this.throws++;
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const start = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.6);
    const velocity = dir.multiplyScalar(THROW_SPEED).add(new THREE.Vector3(0, THROW_LIFT, 0));
    const o = toArr(start);
    const v = toArr(velocity);
    const arc = simulateGrenade(fromArr(o), fromArr(v), this.world.colliders, 'impact', this.world.terrainAt);
    const id = randomId(8);
    this.grenades.launch(id, arc, kind);
    this.net.sendEvent({ type: kind, id, o, v });
    this.pendingThrown.push({ id, kind, owner: this.playerId, at: performance.now() + arc.duration * 1000, p: arc.end });
  }

  /** A molotov landed: fire for a few seconds. A flashbang: everyone looking at it is blinded. */
  private setOff(b: { id: string; kind: 'molotov' | 'flash' | 'spit'; owner: string; p: THREE.Vector3 }): void {
    this.grenades.land(b.id);
    const heard = this.soundAt(b.p);
    if (b.kind === 'molotov' || b.kind === 'spit') {
      this.fires.ignite(b.id, b.owner, b.p, this.net.serverNow(), b.kind === 'spit' ? 'acid' : 'molotov');
      sfx.playMolotov(b.kind === 'spit' ? 0.5 : 1, heard);
      return;
    }
    this.grenades.explode(b.id, b.p, 2.5, 0xffffff);
    sfx.playFlashbang(1, heard);
    // Everyone works out their own blindness: distance, line of sight and which way they face.
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const dist = eye.distanceTo(b.p);
    if (dist > FLASH_RANGE) return;
    const from = b.p.clone().setY(b.p.y + 0.25);
    if (this.physics?.castRay(from, eye.clone().sub(from).normalize(), Math.max(0.01, from.distanceTo(eye) - 0.3))) return;
    const facing = this.camera.getWorldDirection(new THREE.Vector3()).dot(b.p.clone().sub(eye).normalize());
    const near = Math.pow(1 - dist / FLASH_RANGE, 0.6);
    const strength = near * (facing > 0.2 ? 0.55 + 0.45 * facing : 0.25);
    if (strength < 0.1) return;
    this.hud.update({ flash: { n: (this.hud.get().flash?.n ?? 0) + 1, strength: Math.min(1, 0.45 + strength), soft: settings.get().softFlash, seconds: 0.5 + FLASH_MAX * strength } });
  }

  /** Scan pulse: enemies near us show through walls for a few seconds, and they're warned. */
  private startScan(now: number): void {
    this.scanUntil = now + SCAN_DURATION * 1000;
    this.scanOrigin.copy(this.player.position);
    this.scanFx.emit(this.scanOrigin, SCAN_RADIUS);
    this.net.sendEvent({ type: 'scan', p: toArr(this.scanOrigin), r: SCAN_RADIUS });
  }

  private endScan(): void {
    this.scanUntil = 0;
    for (const r of this.remotes.values()) r.setScanned(false);
  }

  /** Put a turret down in front of us. Refused when there's no room ('steep': the ground's too steep). */
  /** Us, as something that places and throws things */
  private get me(): Actor {
    return { id: this.playerId, pos: this.player.position, yaw: this.player.yaw, onGround: this.player.onGround, color: this.color };
  }

  /** Whether anyone living stands where `box` would go */
  private occupied(box: THREE.Box3, pad: number): boolean {
    const padded = box.clone().expandByScalar(pad);
    for (const r of this.remotes.values()) {
      if (r.alive && padded.containsPoint(r.position.clone().setY(r.position.y + 0.5))) return true;
    }
    const p = this.player.position;
    return this.alive && padded.containsPoint(p.clone().setY(p.y + 0.5));
  }

  /** Put a turret down in front of `actor` (us, or a bot we play: then it goes out as the bot's). */
  private placeTurret(actor: Actor = this.me): boolean | 'steep' {
    const p = actor.pos;
    const yaw = actor.yaw;
    const x = r2(p.x - Math.sin(yaw) * 1.6);
    const z = r2(p.z - Math.cos(yaw) * 1.6);
    const y = this.deployHeight(x, z, p.y, (h) => TurretField.boxFor(x, h, z));
    if (y === 'steep') return y;
    const box = TurretField.boxFor(x, y, z);
    const limit = this.world.half - 0.8;
    if (Math.abs(x) > limit || Math.abs(z) > limit) return false;
    if (this.world.blockedBy(box)) return false;
    if (this.occupied(box, 0.3) || box.clone().expandByScalar(0.3).containsPoint(p.clone().setY(p.y + 0.5))) return false;
    const id = randomId(8);
    const until = this.net.serverNow() + TURRET_DURATION * 1000;
    const event = { type: 'turret' as const, id, x, y, z, yaw: r2(yaw), until, c: actor.color };
    if (actor.id !== this.playerId) {
      this.net.sendEventAs(actor.id, event);
      return true;
    }
    this.turrets.place(id, this.playerId, x, y, z, yaw, until, new THREE.Color(shownColor(this.color)).getHex());
    this.net.sendEvent(event);
    return true;
  }

  /** The barrier or turret a bullet hit, from castRay's key (the physics world mirrors them by their box) */
  private deployableOf(key: unknown): { id: string; owner: string } | null {
    if (!key) return null;
    const wall = this.walls.list().find((w) => w.box === key);
    if (wall) return { id: wall.id, owner: wall.owner };
    const turret = this.turrets.list().find((t) => t.box === key);
    return turret ? { id: turret.id, owner: turret.owner } : null;
  }

  /** Can `attacker` damage `owner`'s barrier or turret? Not their own, nor (in team modes) a teammate's. */
  private canBreak(owner: string, attacker: string): boolean {
    if (owner === attacker) return false;
    if (!this.team) return true;
    const teamOf = (id: string) => (id === this.playerId ? this.team : this.players[id]?.team);
    return teamOf(owner) !== teamOf(attacker);
  }

  /**
   * `from` damaged barriers and turrets (every client applies the same damage, so they break for
   * everyone at once). Each amount is capped at `max`, what one shot or blast could really do.
   */
  private damageDeployables(dep: Record<string, number>, from: string, max: number): void {
    for (const [id, raw] of Object.entries(dep)) {
      const amount = Math.min(max, Math.max(0, Number(raw) || 0));
      const owner = this.walls.ownerOf(id) ?? this.turrets.get(id)?.owner;
      if (!amount || !owner || !this.canBreak(owner, from)) continue;
      const turret = !this.walls.ownerOf(id);
      const hit = turret ? this.turrets.damage(id, amount) : this.walls.damage(id, amount);
      if (!hit?.destroyed) continue;
      const where = this.soundAt(hit.at);
      if (turret) {
        // A small pop, without the grenade's damage.
        this.grenades.explode(`${id}:boom`, hit.at, 1.6);
        sfx.playExplosion(0.6, where);
      } else {
        for (let i = 0; i < 8; i++) {
          this.effects.impact(hit.at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.6)));
        }
        sfx.playBreak(1, where);
      }
      if (owner === this.playerId) this.hud.toast(turret ? 'Your turret was destroyed' : 'Your barrier was destroyed');
      else if (from === this.playerId) this.hud.toast(turret ? 'Turret destroyed' : 'Barrier destroyed');
    }
  }

  /**
   * How high to stand a deployable at (x, z): on whatever is under it (a roof, a box), or on a
   * hillside set into the slope at its lowest point, so it never floats. 'steep' if the ground under
   * it rises and falls too much.
   */
  private deployHeight(x: number, z: number, fromY: number, boxAt: (y: number) => THREE.Box3): number | 'steep' {
    const y = r2(this.groundBelow(new THREE.Vector3(x, fromY + 0.1, z)));
    if (Math.abs(y - this.world.terrainAt(x, z)) > 0.05) return y;
    const box = boxAt(y);
    const under = this.world.terrainUnder(box.min.x, box.max.x, box.min.z, box.max.z);
    if (under.hi - under.lo > DEPLOY_MAX_SLOPE) return 'steep';
    return r2(under.lo);
  }

  /** Put a land mine down at our feet. Refused (false) in mid-air or at the arena edge. */
  private placeMine(actor: Actor = this.me): boolean {
    const p = actor.pos;
    if (!actor.onGround) return false;
    const limit = this.world.half - 0.6;
    if (Math.abs(p.x) > limit || Math.abs(p.z) > limit) return false;
    const x = r2(p.x);
    const z = r2(p.z);
    const y = r2(this.groundBelow(new THREE.Vector3(x, p.y + 0.1, z)));
    const id = randomId(8);
    const until = this.net.serverNow() + MINE_DURATION * 1000;
    if (actor.id !== this.playerId) {
      this.net.sendEventAs(actor.id, { type: 'mine', id, x, y, z, until });
      return true;
    }
    this.addMine(id, this.playerId, x, y, z, until);
    this.net.sendEvent({ type: 'mine', id, x, y, z, until });
    return true;
  }

  /** Place a mine; an owner's oldest goes once they have more than MINE_MAX (every client does the same). */
  private addMine(id: string, owner: string, x: number, y: number, z: number, until: number): void {
    this.mines.place(id, owner, x, y, z, until);
    const owned = this.mines.ownedBy(owner);
    for (const old of owned.slice(0, Math.max(0, owned.length - MINE_MAX))) this.mines.remove(old.id);
  }

  /** Our armed mines go off when an enemy comes within MINE_TRIGGER (cloaked or not). */
  private runMine(m: Mine, serverNow: number): void {
    if (serverNow < m.armedAt) return;
    for (const t of this.targetsOf(m.owner)) {
      const dy = t.pos.y - m.at.y;
      if (dy < -0.5 || dy > 1.2) continue;
      if (Math.hypot(t.pos.x - m.at.x, t.pos.z - m.at.z) > MINE_TRIGGER) continue;
      this.mines.remove(m.id);
      this.detonate({ id: m.id, p: m.at.clone().setY(m.at.y + 0.15) }, true, m.owner);
      return;
    }
  }

  /** Our turrets pick the nearest enemy they can see (not cloaked) and fire at them. */
  /** Our turret, or a bot's we play: find the nearest enemy in sight, turn and fire (sent as its owner's). */
  private runTurret(t: Turret, dt: number): void {
    const ours = t.owner === this.playerId;
    t.cooldown -= dt;
    const head = t.head.getWorldPosition(new THREE.Vector3());
    let best: { target: Target; chest: THREE.Vector3; dist: number } | null = null;
    for (const target of this.targetsOf(t.owner)) {
      if (target.cloaked) continue;
      const chest = target.pos.clone().setY(target.chestY);
      const dist = chest.distanceTo(head);
      if (dist > TURRET_RANGE || (best && dist >= best.dist)) continue;
      // Start the sight line just outside the turret's own box.
      const dir = chest.clone().sub(head).normalize();
      const from = head.clone().addScaledVector(dir, 0.6);
      if (!this.clearLine(from, chest)) continue;
      best = { target, chest, dist };
    }
    if (!best) {
      // Nobody in sight: slowly sweep.
      t.targetYaw += dt * 0.7;
      t.targetPitch = 0;
      return;
    }
    this.turrets.aimAt(t, best.chest);
    let off = t.targetYaw - t.yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    if (t.cooldown > 0 || Math.abs(off) > 0.25) return;
    t.cooldown = TURRET_INTERVAL;
    const muzzle = t.muzzle.getWorldPosition(new THREE.Vector3());
    const dir = best.chest.clone().sub(muzzle).normalize().add(new THREE.Vector3().randomDirection().multiplyScalar(0.035)).normalize();
    const enemies = this.targetsOf(t.owner);
    const hitboxes: THREE.Object3D[] = [];
    for (const e of enemies) if (e.remote) hitboxes.push(...e.remote.hitboxes);
    // Never its own box (the physics world has it by its box).
    const wall = this.physics?.castRay(muzzle, dir, TURRET_RANGE + 4, t.box) ?? null;
    this.raycaster.set(muzzle, dir);
    this.raycaster.far = wall?.toi ?? TURRET_RANGE + 4;
    const body = this.raycaster.intersectObjects(hitboxes, false)[0];
    let reach = body?.distance ?? wall?.toi ?? TURRET_RANGE;
    let hitId = (body?.object.userData as Partial<HitboxData> | undefined)?.playerId ?? null;
    // We have no hitboxes: a bot's turret checks us by shape.
    const me = enemies.find((e) => !e.remote);
    if (me) {
      const h = hitPlayer({ ox: muzzle.x, oy: muzzle.y, oz: muzzle.z, dx: dir.x, dy: dir.y, dz: dir.z },
        { id: me.id, x: me.pos.x, y: me.pos.y, z: me.pos.z, stance: this.player.stance }, reach);
      if (h) {
        reach = h.dist;
        hitId = me.id;
      }
    }
    const end = muzzle.clone().addScaledVector(dir, reach);
    const event = { type: 'shot' as const, o: toArr(muzzle), e: toArr(end), ...(hitId ? { hit: hitId, dmg: TURRET_DAMAGE } : {}), tur: t.id };
    // A bot's shot comes back to us as an event, which draws it (and hurts us if it hit).
    if (!ours) {
      this.net.sendEventAs(t.owner, event);
      return;
    }
    this.effects.tracer(muzzle, end, 0xffd27a);
    if (hitId) this.effects.impact(end, 0xff3b3b);
    else if (body || wall) this.effects.impact(end, 0xffc35c);
    this.debris.shot(muzzle, end);
    this.turrets.fired(t);
    sfx.playShot(0.5, 'rifle', this.soundAt(muzzle));
    if (hitId) {
      const target = this.remotes.get(hitId);
      if (target) this.stats.damage += Math.min(TURRET_DAMAGE, target.displayedHp);
    }
    this.net.sendEvent(event);
  }

  /** Per frame: thrown things landing, standing in fire, our turrets, the scan pulse. */
  private updateNewAbilities(dt: number, now: number): void {
    const due = this.pendingThrown.filter((b) => now >= b.at);
    if (due.length) {
      this.pendingThrown = this.pendingThrown.filter((b) => now < b.at);
      due.forEach((b) => this.setOff(b));
    }
    // Enemy fire under us hurts every FIRE_TICK seconds (our own and our team's doesn't).
    this.fireTick = Math.max(0, this.fireTick - dt);
    if (this.alive && !this.roundOver && this.fireTick === 0) {
      const fire = this.fires.burning(this.player.position).find((f) => f.owner !== this.playerId && !this.isAlly(f.owner));
      if (fire) {
        this.fireTick = FIRE_TICK;
        this.takeDamage(fire.damage, fire.owner, false, fire.kind, fire.center);
      }
    }
    // Ours, and those of the bots we play (not once their owner has turned: a zombie has no use for them).
    const mine = (owner: string) => (owner === this.playerId || this.bots.has(owner)) && !this.isZombie(owner);
    for (const t of this.turrets.list()) if (mine(t.owner)) this.runTurret(t, dt);
    if (!this.roundOver) {
      for (const m of this.mines.list()) if (mine(m.owner)) this.runMine(m, this.net.serverNow());
    }
    if (this.scanUntil) {
      if (now >= this.scanUntil) this.endScan();
      else for (const [id, r] of this.remotes) r.setScanned(!this.isAlly(id) && r.position.distanceTo(this.scanOrigin) <= SCAN_RADIUS);
    }
  }

  /**
   * Put a barrier down in front of us, square to whichever axis we're facing most. Refused
   * (false) when it would cut into cover, another player or the arena edge ('steep': the ground's too steep).
   */
  private placeWall(actor: Actor = this.me): boolean | 'steep' {
    const p = actor.pos;
    const yaw = actor.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // Facing along z means the wall runs across x.
    const axis: WallAxis = Math.abs(fz) >= Math.abs(fx) ? 'x' : 'z';
    const x = r2(p.x + fx * WALL_DISTANCE);
    const z = r2(p.z + fz * WALL_DISTANCE);
    const y = this.deployHeight(x, z, p.y, (h) => WallField.boxFor(x, h, z, axis));
    if (y === 'steep') return y;
    const box = WallField.boxFor(x, y, z, axis);
    const limit = this.world.half - 0.8;
    if (Math.abs(box.min.x) > limit || Math.abs(box.max.x) > limit || Math.abs(box.min.z) > limit || Math.abs(box.max.z) > limit) return false;
    if (this.world.blockedBy(box)) return false;
    if (this.occupied(box, 0.4) || box.clone().expandByScalar(0.4).containsPoint(p.clone().setY(p.y + 0.5))) return false;
    const id = randomId(8);
    const until = this.net.serverNow() + WALL_DURATION * 1000;
    // A record, not an event: everyone places it from the record (ours comes straight back to us), and
    // so does anyone who joins while it stands. We take it down again when it expires or breaks.
    this.net.placeDeployable(id, { kind: 'wall', owner: actor.id, x, y, z, axis, until, c: actor.color })
      .catch((err: unknown) => console.warn('Could not place the barrier', err));
    return true;
  }

  /** A barrier's record arrived: put it up, unless its time has already passed (we joined late). */
  private onDeployableAdded(id: string, rec: DeployableRecord): void {
    if (rec.kind !== 'wall' || rec.until <= this.net.serverNow()) return;
    const color = new THREE.Color(shownColor(this.players[rec.owner]?.color ?? rec.c ?? '#6fa8ff')).getHex();
    this.walls.place(id, rec.owner, rec.x, rec.y, rec.z, rec.axis, rec.until, color);
    // Ours (or our bots'): ours to take down when it's gone. Tracked from here, once it stands, not when
    // asked for: before the record is back it isn't standing yet, and the sweep would delete it at once.
    if (rec.owner === this.playerId || this.bots.has(rec.owner)) this.myWalls.add(id);
    if (rec.owner !== this.playerId && !this.bots.has(rec.owner)) sfx.playAbility(this.soundAt(new THREE.Vector3(rec.x, rec.y, rec.z)));
  }

  /** Ours (and our bots') that have come down: take their records with them. */
  private sweepMyWalls(): void {
    for (const id of this.myWalls) {
      if (this.walls.ownerOf(id) !== undefined) continue;
      this.myWalls.delete(id);
      this.net.removeDeployable(id).catch((err: unknown) => console.warn('Could not take the barrier down', err));
    }
  }

  /** Our grenade went off: work out who it hurt (walls block it) and tell everyone. */
  /** Everyone `owner`'s turrets, mines and grenades can hurt: in play, not them, not their team. */
  private targetsOf(owner: string): Target[] {
    const team = owner === this.playerId ? this.team : this.players[owner]?.team ?? null;
    const out: Target[] = [];
    for (const [id, r] of this.remotes) {
      const data = this.players[id];
      if (id === owner || !r.alive || data?.spec || (team && data?.team === team)) continue;
      out.push({ id, remote: r, pos: r.position, chestY: r.position.y + r.chestHeight, cloaked: r.cloaked });
    }
    // A bot's things can hurt us too (we're not among our own remotes).
    if (owner !== this.playerId && this.joined && this.alive && !this.spectating && !(team && this.team === team)) {
      const p = this.player.position;
      const chest = this.player.stance === 'slide' ? 0.45 : this.player.stance === 'crouch' ? 0.65 : 1;
      out.push({ id: this.playerId, remote: null, pos: p, chestY: p.y + chest, cloaked: this.cloakUntil > performance.now() });
    }
    return out;
  }

  /** A grenade or mine of `owner`'s goes off (ours, or a bot's we play: then it's sent as the bot's). */
  private detonate(blast: { id: string; p: THREE.Vector3 }, mine = false, owner = this.playerId): void {
    const ours = owner === this.playerId;
    const hits: Record<string, number> = {};
    // Enemy barriers and turrets in range take damage too (measured to their nearest side).
    const dep: Record<string, number> = {};
    const blastRadius = mine ? MINE_RADIUS : GRENADE_RADIUS;
    for (const d of [...this.walls.list(), ...this.turrets.list()]) {
      if (!this.canBreak(d.owner, owner)) continue;
      const dist = d.box.distanceToPoint(blast.p);
      const dmg = Math.round((mine ? MINE_DAMAGE : GRENADE_DAMAGE) * (1 - dist / blastRadius));
      if (dmg >= 5) dep[d.id] = dmg;
    }
    // (A bot's blast comes back to us as an event, which applies all of this; ours doesn't.)
    if (ours && Object.keys(dep).length) this.damageDeployables(dep, this.playerId, Infinity);
    // A mine goes off under you: measured to the middle of the body, not the chest.
    const radius = mine ? MINE_RADIUS : GRENADE_RADIUS;
    for (const t of this.targetsOf(owner)) {
      const chest = t.pos.clone().setY(mine ? t.pos.y + 0.6 : t.chestY);
      const dist = chest.distanceTo(blast.p);
      if (dist > radius) continue;
      const from = blast.p.clone().setY(blast.p.y + 0.2);
      if (!this.clearLine(from, chest)) continue;
      const dmg = Math.round((mine ? MINE_DAMAGE : GRENADE_DAMAGE) * (1 - dist / radius));
      if (dmg < 5) continue;
      hits[t.id] = dmg;
      if (ours && t.remote) {
        this.stats.damage += Math.min(dmg, t.remote.displayedHp);
        t.remote.reveal(dmg);
      }
    }
    const hitAnyone = Object.keys(hits).length > 0;
    // Firebase rejects undefined fields, so only include hits when there are some.
    const event = {
      type: 'blast' as const, id: blast.id, p: toArr(blast.p),
      ...(hitAnyone ? { hits } : {}), ...(mine ? { mine } : {}), ...(Object.keys(dep).length ? { dep } : {}),
    };
    if (!ours) {
      this.net.sendEventAs(owner, event);
      return;
    }
    this.grenades.explode(blast.id, blast.p, GRENADE_RADIUS);
    this.liftBodies(blast.p);
    sfx.playExplosion(1, this.soundAt(blast.p));
    if (hitAnyone) {
      this.hud.hitmarker(false);
      sfx.playHit(false);
    }
    this.net.sendEvent(event);
    this.recorder.event({ t: this.net.serverNow(), kind: 'blast', id: blast.id, p: toArr(blast.p) });
  }

  private updateAbilities(dt: number): void {
    const now = performance.now();

    if (this.shieldHp > 0 && now >= this.shieldUntil) this.endShield();
    if (this.cloakUntil && now >= this.cloakUntil) this.endCloak();
    if (this.speedUntil && now >= this.speedUntil) {
      this.speedUntil = 0;
      this.player.speedMultiplier = 1;
    }

    // (Both are nearly always empty: no new arrays every frame for nothing.)
    const due = this.pendingBlasts.length ? this.pendingBlasts.filter((b) => now >= b.at) : NONE;
    if (due.length) {
      this.pendingBlasts = this.pendingBlasts.filter((b) => now < b.at);
      due.forEach((b) => this.detonate(b, false, b.owner));
    }
    const landed = this.pendingSmokes.length ? this.pendingSmokes.filter((b) => now >= b.at) : NONE;
    if (landed.length) {
      this.pendingSmokes = this.pendingSmokes.filter((b) => now < b.at);
      for (const smoke of landed) {
        this.grenades.land(smoke.id);
        this.smoke.spawn(smoke.id, smoke.p);
        const heard = this.heardFrom(smoke.p);
        if (heard) sfx.playSlide('sand', heard.volume * 1.2, 0, heard.at);
      }
    }

    this.pickups.update(now / 1000);
    this.grenades.update();
    this.smoke.update();
    this.walls.update(this.net.serverNow());
    this.sweepMyWalls();
    this.fires.update(this.net.serverNow(), now / 1000);
    this.turrets.update(this.net.serverNow(), dt);
    this.mines.update(this.net.serverNow(), (owner) => owner === this.playerId || this.isAlly(owner));
    this.scanFx.update();
    this.updateNewAbilities(dt, now);
    if (this.joined && this.standing) this.tryPickup();
    if (this.joined) this.runSpawner(dt);

    const slots = this.inventory.view(now);
    // Times, not counts: the HUD counts down on its own, so this only changes when something starts or ends.
    const buffs = {
      speed: this.speedUntil > now ? this.speedUntil : null,
      shield: this.shieldHp > 0 ? Math.ceil(this.shieldHp) : null,
      cloak: this.cloakUntil > now ? this.cloakUntil : null,
      lifesteal: this.lifestealUntil > now ? this.lifestealUntil : null,
      scan: this.scanUntil > now ? this.scanUntil : null,
    };
    const key = JSON.stringify([slots, buffs]);
    if (key !== this.lastSlotsKey) {
      this.lastSlotsKey = key;
      this.hud.update({ slots, buffs });
      // Whoever watches through our eyes sees our items: type and uses left per slot, when they change.
      const ab = slots.map((s) => (s ? `${s.type}:${s.usesLeft}` : '')).join(',');
      if (ab !== this.lastAb && this.joined) {
        this.lastAb = ab;
        this.net.sendState({ ab: ab.replace(/,+$/, '') || null }).catch((err: unknown) => console.warn('Could not send our items', err));
      }
    }
  }

  private tryPickup(): void {
    // Zombies leave everything lying where it is.
    if (this.zombie) {
      this.setGunPrompt(null);
      return;
    }
    const p = this.player.position;
    const ignored = this.ignorePickup;
    if (ignored && Math.hypot(p.x - ignored.x, p.z - ignored.z) > 1.5) this.ignorePickup = null;
    const id = this.pickups.touching(p);
    if (!id || id === this.ignorePickup?.id) {
      this.fullToastFor = null;
      this.setGunPrompt(null);
      return;
    }
    if (this.claimingPickup) return; // one claim at a time, so two can't race for the last slot
    const touchingType = this.pickups.typeOf(id);
    const kind = touchingType ? kindOf(touchingType) : null;
    if (kind !== 'gun') this.setGunPrompt(null);
    if (kind === 'ammo' && !this.weapon.needsAmmo) {
      if (this.fullToastFor !== id) this.hud.toast('Ammo full');
      this.fullToastFor = id;
      return;
    }
    if (kind === 'ability' && !this.inventory.hasRoom) {
      if (this.fullToastFor !== id) {
        this.hud.toast('Slots full — use an ability to make room');
        this.hint('full-slots', () => (this.touch ? 'Open 🎒 to drop an ability' : `Open the inventory (${inputName('inventory')}) to drop one`));
      }
      this.fullToastFor = id;
      return;
    }
    // Guns wait for the interact key (see interact()): standing on one just says what it would do.
    if (touchingType && isPickupGun(touchingType)) {
      const carried = this.weapon.special;
      const name = GUNS[touchingType].name;
      this.setGunPrompt(!carried ? `Pick up ${name}` : carried === touchingType ? `Take ${name} ammo` : `Swap ${GUNS[carried].name} for ${name}`);
      return;
    }
    this.claimingPickup = id;
    this.net.claimPickup(id)
      .then((pickup) => {
        if (!pickup || !this.alive) return;
        if (pickup.type === 'ammo') {
          this.weapon.takeAmmo();
          this.hud.toast('Ammo restocked');
          this.bumpMyMatch('pickups');
          sfx.playPickup();
        } else if (isPickupGun(pickup.type)) {
          this.takeGun(pickup.type, pickup.uses);
        } else {
          const i = this.inventory.add(pickup.type, pickup.uses);
          if (i >= 0) {
            const def = ABILITIES[pickup.type];
            this.hud.toast(`Picked up ${def.name}`);
            this.hint(`ability:${pickup.type}`, () =>
              `${def.name}: ${def.description} — ${this.touch ? 'tap the slot' : inputName(ABILITY_ACTIONS[i] ?? 'ability1')}`);
            this.bumpMyMatch('pickups');
            sfx.playPickup();
          }
        }
      })
      .catch((err: unknown) => console.warn('Pickup claim failed', err))
      .finally(() => { this.claimingPickup = null; });
  }

  /** One player (the lowest id) keeps the map stocked; if they leave, the next one takes over. */
  private runSpawner(dt: number): void {
    // Nothing is placed during the results: the next map is on its way, and these would litter it.
    if (!this.isLeader() || this.roundOver) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    // What spawns is up to the mode (a fixed-gun loadout already switched guns and ammo off), and how
    // often: a higher spawn rate also leaves more lying about (up to twice as many).
    const { guns, abilities, ammo, pickupRate } = this.rules;
    const more = Math.min(2, Math.max(1, pickupRate));
    const stock: { kind: PickupKind; have: number; max: number }[] = [
      { kind: 'ability', have: this.pickups.countOf('ability'), max: abilities ? Math.round(MAX_PICKUPS * more) : 0 },
      { kind: 'gun', have: this.pickups.countOf('gun'), max: guns ? Math.round(MAX_GUN_PICKUPS * more) : 0 },
      { kind: 'ammo', have: this.pickups.countOf('ammo'), max: ammo ? Math.round(MAX_AMMO_PICKUPS * more) : 0 },
    ];
    // Fill up quickly when the map is bare, then trickle in.
    this.spawnTimer = (stock.some((s) => s.have < s.max / 2) ? 1.5 : 7) / pickupRate;
    // Top up whichever kind is furthest below its target (each is stocked separately).
    const short = stock.filter((s) => s.have < s.max).sort((a, b) => a.have / a.max - b.have / b.max)[0];
    if (!short) return;
    const spot = this.pickups.randomSpot();
    if (!spot) return;
    const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const type = short.kind === 'gun' ? pick(PICKUP_GUNS) ?? 'shotgun'
      // Headshots-only modes leave out what can't land a headshot: grenades, fire, turrets and mines.
      : short.kind === 'ammo' ? 'ammo' : pick(ABILITY_TYPES.filter((t) => !this.rules.headshotsOnly || (t !== 'grenade' && t !== 'molotov' && t !== 'turret' && t !== 'mine'))) ?? 'medkit';
    const pickup: PickupRecord = { type, ...spot };
    void this.net.spawnPickup(pickup);
  }

  private setGunPrompt(text: string | null): void {
    // While we carry the flag, the interact key drops it (guns can't be picked up anyway).
    if (this.alive && this.carryingFlag()) text = 'Drop flag';
    if (this.hud.get().gunPrompt !== text) this.hud.update({ gunPrompt: text });
  }

  /**
   * The interact key (E, or the on-screen button): take the gun we're standing on. With a different gun
   * already in the second slot it's a swap: ours goes down here with its rounds left, theirs comes up.
   */
  interact(): void {
    if (!this.joined || !this.standing) return;
    // S&D: planting or defusing comes before anything lying around. Horde: so does a teammate on the floor.
    if (this.mode === 'snd' && this.sndInteract()) return;
    if (this.mode === 'hrd' && this.revival.interact()) return;
    // Carrying the flag, E puts it down (to pass it to a teammate, or to get our guns back).
    if (this.carryingFlag()) {
      this.putFlagDown();
      return;
    }
    if (this.claimingPickup || this.zombie) return;
    const id = this.pickups.touching(this.player.position);
    if (!id || id === this.ignorePickup?.id) return;
    const type = this.pickups.typeOf(id);
    if (!type || !isPickupGun(type)) return;
    this.claimingPickup = id;
    this.net.claimPickup(id)
      .then((pickup) => {
        if (!pickup || !this.alive || !isPickupGun(pickup.type)) return;
        const carried = this.weapon.special;
        if (carried && carried !== pickup.type) {
          const old = this.weapon.takeSpecial();
          if (old && isPickupGun(old.kind) && old.rounds > 0) {
            const spot = { x: this.player.position.x, z: this.player.position.z };
            const dropped = this.net.spawnPickup({ type: old.kind, uses: old.rounds, ...spot });
            // Don't offer the gun we just put down until we step off it.
            if (dropped) this.ignorePickup = { id: dropped, ...spot };
          }
        }
        this.takeGun(pickup.type, pickup.uses, carried && carried !== pickup.type ? carried : null);
        this.setGunPrompt(null);
      })
      .catch((err: unknown) => console.warn('Pickup claim failed', err))
      .finally(() => { this.claimingPickup = null; });
  }

  /** Took a gun: it goes in the second slot, or adds ammo to the same gun. `swapped`: the gun it replaced. */
  private takeGun(kind: Exclude<GunKind, 'rifle'>, rounds: number | undefined, swapped: GunKind | null = null): void {
    const def = GUNS[kind];
    const had = this.weapon.special;
    const total = rounds ?? def.mag + def.reserve;
    if (!this.weapon.giveGun(kind, total)) {
      // We picked up another gun while this claim was in flight: put this one back.
      const spot = this.itemDropSpot();
      const id = this.net.spawnPickup({ type: kind, uses: total, ...spot });
      if (id) this.ignorePickup = { id, ...spot };
      return;
    }
    this.aimHeld = false;
    this.hud.toast(had === kind ? `+${def.name} ammo` : swapped ? `Swapped ${GUNS[swapped].name} for ${def.name}` : `Picked up ${def.name}`);
    if (had !== kind) this.hint('gun-swap', () => (this.touch ? '⇄ switches guns' : `${inputName('swap')}${padState.get().using ? '' : ' / wheel'} to switch guns`));
    this.bumpMyMatch('pickups');
    sfx.playSwitch();
  }

  // ---------------------------------------------------------------- loop

  private resize(): void {
    const host = this.renderer.domElement.parentElement;
    if (!host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.weapon.setAspect(w / h);
    this.povWeapon.setAspect(w / h);
  }

  private frame(): void {
    const frameStart = PERF_DEBUG ? performance.now() : 0;
    this.timer.update();
    const frameTime = this.timer.getDelta();
    const dt = Math.min(frameTime, 0.05);
    // Phones and high quality: fewer pixels while frames are slow, back up when they're quick again (dynamicResolution.ts).
    const ratio = this.dynamicResolution?.update(frameTime * 1000);
    if (ratio) this.renderer.setPixelRatio(ratio);
    this.update(dt);
    // After the update: the camera is where it'll be drawn (ours, or the eyes we're watching through).
    this.updateListener();
    if (PERF_DEBUG) this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    this.renderer.clear();
    if (this.post) this.post.render(this.scene, this.camera, this.world);
    else this.renderer.render(this.scene, this.camera);
    if (this.alive && !this.replay && !this.hud.get().scoped) {
      this.renderer.clearDepth();
      this.renderer.render(this.weapon.scene, this.weapon.camera);
    } else if (this.pov) {
      this.renderer.clearDepth();
      this.renderer.render(this.povWeapon.scene, this.povWeapon.camera);
    }
    if (PERF_DEBUG) this.recordPerf(frameStart);
  }

  /** CPU time of this frame and what the renderer drew, for the `?debug` overlay. */
  private recordPerf(frameStart: number): void {
    const ms = performance.now() - frameStart;
    const { render, memory, programs } = this.renderer.info;
    perfStats.frameSum += ms;
    perfStats.frameMax = Math.max(perfStats.frameMax, ms);
    perfStats.frames++;
    perfStats.calls = render.calls;
    perfStats.triangles = render.triangles;
    perfStats.programs = programs?.length ?? 0;
    perfStats.geometries = memory.geometries;
    perfStats.textures = memory.textures;
    perfStats.pixelRatio = this.renderer.getPixelRatio();
  }

  private update(dt: number): void {
    this.pad.update(dt);
    if (!this.alive && this.joined && !this.spectating && this.mode !== 'snd' && this.mode !== 'hrd') {
      this.respawnTimer -= dt;
      const respawnIn = Math.max(0, Math.ceil(this.respawnTimer));
      const death = this.hud.get().death;
      if (death && death.respawnIn !== respawnIn) this.hud.update({ death: { ...death, respawnIn } });
      // (The kill cam plays to the end, or until it's skipped, before we're back.)
      if (this.respawnTimer <= 0 && !this.killcam) this.respawn();
    }
    if (this.protectedUntil && performance.now() >= this.protectedUntil) this.endProtection();

    if (this.joined && this.locked && !this.introDone) {
      // First click to play: say what this mode is about (the pause card repeats it), and, the very
      // first time on a keyboard, what the keys do (touch screens get their own guide).
      this.introDone = true;
      this.hud.announce(this.rules.name, goalOf(this.rules), 3800);
      if (!this.touch && hints.once('controls')) this.hud.update({ controlsCard: this.hud.get().controlsCard + 1 });
    }
    // Carrying the enemy flag: guns stowed, the flag is the only weapon.
    const melee = this.alive && this.carryingFlag();
    this.weapon.setMelee(melee, this.team ? shownColor(TEAM_INFO[otherTeam(this.team)].color) : undefined);
    const claws = this.weapon.clawsMode;
    const aiming = this.aimHeld && this.standing && this.locked && !this.roundOver && !this.inventoryOpen && !melee && !claws;
    this.player.aiming = aiming;
    if (aiming) {
      this.hint('ads', () => `Aiming down sights: tighter spread, slower moves${settings.get().aimToggle ? ' — right-click again to stop' : ''}`);
    }
    // Nobody moves between rounds, while S&D holds everyone at spawn, or while planting or defusing.
    this.player.update(dt, this.alive && !this.roundOver && !this.frozen);
    this.bots.update(dt);
    // Bodies and loose props, after we've moved (our body shoves props out of the way).
    this.physics?.update(dt);
    this.debris.update();
    // Backstop for the invisible boundary (world.ts): if anything still put us outside, step back in.
    const edge = this.world.half - 0.9;
    const pos = this.player.position;
    if (Math.abs(pos.x) > edge + 0.5 || Math.abs(pos.z) > edge + 0.5) {
      pos.x = THREE.MathUtils.clamp(pos.x, -edge, edge);
      pos.z = THREE.MathUtils.clamp(pos.z, -edge, edge);
    }
    if (this.spectating && !this.replay) this.updateSpectator(dt);
    // S&D: out of this round, so watch a teammate (once the kill cam is done).
    else if (this.watchingTeam && !this.replay && !this.killcam) this.updateSpectator(dt);
    this.applyShake(dt);
    this.updateHeartbeat(dt);
    const speed = this.player.horizontalSpeed;
    const sprinting = this.player.sprintHeld && speed > 7;
    this.sprintFor = sprinting && this.alive ? this.sprintFor + dt : 0;
    if (this.sprintFor > 0.6) {
      this.hint('slide', () => (this.touch ? 'Tap ⤓ while sprinting to slide' : `Press ${inputName('crouch')} while sprinting to slide`));
    }

    // Holding the trigger drops the sprint (the gun comes up, then fires: see Weapon.update); the first
    // moments of a slide are for sliding, not shooting.
    this.player.firing = this.triggerHeld && this.standing && this.locked;
    const canAttack = this.triggerHeld && this.standing && !this.revival.busy && this.locked && this.joined && !this.roundOver
      && !(this.player.stance === 'slide' && this.player.slideAge < SLIDE_FIRE_DELAY);
    if (canAttack && melee) {
      if (this.weapon.trySwing(MELEE_COOLDOWN)) this.swingFlag();
    } else if (canAttack && claws) {
      if (this.weapon.tryClaw(CLAW_COOLDOWN)) this.claw();
    } else if (canAttack && this.weapon.tryFire()) {
      this.shoot();
    }
    if (this.weapon.specialEmpty) {
      this.weapon.removeSpecial();
      this.hud.toast('Out of ammo — back to the rifle');
    }
    if (this.alive && this.weapon.dry && this.triggerHeld && performance.now() - this.dryToastAt > 2500) {
      this.dryToastAt = performance.now();
      // Rifle dry but a picked-up gun has rounds: switch to it rather than clicking.
      if (this.weapon.gun === 'rifle' && this.weapon.special && !this.weapon.specialEmpty) this.switchGun();
      else this.hud.toast(this.weapon.special ? 'Out of ammo — find an ammo box' : 'Out of ammo — find an ammo box or a gun');
    }
    this.publishGun();
    this.weapon.update(dt, speed, sprinting && !this.triggerHeld && !aiming, aiming);
    this.updateZoom();
    // (Compared here first, so a frame where nothing changed doesn't build a patch for the store to throw away.)
    const w = this.weapon;
    const hud = this.hud.get();
    if (hud.ammo !== w.ammo || hud.magSize !== w.magSize || hud.reserve !== w.reserve || hud.gun !== w.gun || hud.special !== w.special
      || hud.primary !== w.primary || hud.kit !== w.kit
      || hud.specialRounds !== w.specialRounds || hud.melee !== melee || hud.reloading !== w.reloading) {
      this.hud.update({
        ammo: w.ammo,
        magSize: w.magSize,
        reserve: w.reserve,
        gun: w.gun,
        special: w.special,
        primary: w.primary,
        kit: w.kit,
        specialRounds: w.specialRounds,
        melee,
        reloading: w.reloading,
      });
    }

    if (this.alive) {
      if (this.player.slideStarted) sfx.playSlide(this.surfaceAt(this.player.position), 0.7);
      // Feet don't step during a slide.
      const sliding = this.player.stance === 'slide';
      const step = this.steps.update(dt, sliding ? 0 : speed, this.player.onGround);
      if (step) this.playStep(step, this.player.position, false, this.player.stance === 'crouch');
    }

    const serverNow = this.net.serverNow();
    for (const [id, r] of this.remotes) {
      r.setAlly(this.isAlly(id));
      r.setMaxHealth(this.maxHealthOf(id));
      r.setCarrying(this.mode === 'ctf' && TEAMS.some((t) => this.game.flags[t]?.by === id));
      r.update(dt, serverNow);
      this.updateRemoteSteps(id, r, dt);
      if (r.consumeReloadStart()) {
        if (this.seenThrough(id)) sfx.playReload(1, r.heldGun);
        else {
          const heard = this.heardFrom(r.position);
          if (heard) sfx.playReload(heard.volume * 1.5, r.heldGun, heard.at);
        }
      }
    }
    // Bodies: ours is solid while we play; everyone else's follows where we draw them.
    this.player.mover.setSolid(this.standing && this.joined && !this.spectating);
    this.remoteBodies.sync(this.physics, this.bodyPoses());
    this.updateAllySight(dt);
    this.effects.update(dt);
    this.world.sky.position.copy(this.camera.position);
    this.world.animate(dt);
    this.updateDamageIndicators();
    this.updateAbilities(dt);
    this.updateMode(dt);
    // After the player update, so the replay's camera wins.
    this.updateReplay(dt);
    this.updateKillcam(dt);
    this.applyPov(dt);
    this.recordSelf(dt);

    if (this.joined) this.updatePing(dt);

    if (this.joined) {
      this.sendTimer += dt;
      this.heartbeat += dt;
      this.statsTimer += dt;
      if (this.sendTimer >= SEND_INTERVAL && !this.offline) {
        // Keep the remainder, so the rate is the same at every frame rate (reset to zero, a 60 fps
        // client sent about 12 times a second, a 144 fps one 14). Never more than one send in arrears.
        this.sendTimer = Math.min(this.sendTimer - SEND_INTERVAL, SEND_INTERVAL);
        const pose = this.poseState();
        // update() merges into our record, so everyone keeps the fields we leave out.
        const full = !this.lastPose || this.heartbeat > HEARTBEAT;
        const changes = full ? pose : poseChanges(this.lastPose!, pose);
        let stats: Partial<PlayerState> | null = null;
        if (this.statsTimer >= STATS_INTERVAL || this.roundOver) {
          const moment = this.moments.get();
          const statsKey = JSON.stringify([this.stats, moment]);
          if (statsKey !== this.lastStatsKey) {
            this.lastStatsKey = statsKey;
            this.statsTimer = 0;
            stats = { ...this.stats, ...(moment ? { moment } : {}) };
            this.saveSession();
          }
        }
        if (changes || stats) {
          this.lastPose = pose;
          if (full) this.heartbeat = 0;
          // Stamped with when it was taken (server ms), so others can draw us between poses.
          // Only sent with a change, else the stamp alone would count as one.
          this.net.sendState({ ...changes, ...stats, t: Math.round(this.net.serverNow()) })
            .catch((err: unknown) => console.warn('Could not send our state', err));
        }
      }
    }

    this.scoreTimer += dt;
    if (this.scoreTimer > 0.25 && this.hud.get().scoreboardOpen) {
      this.scoreTimer = 0;
      this.hud.update({ scoreboard: this.scoreRows() });
    }
  }

  /**
   * Spectating someone, or the MVP replay: see through their eyes. The camera sits at their eye
   * height looking where they look, their body is hidden from us, and their gun is drawn in
   * first person (raised when they aim, flashing when they fire, zoomed like theirs).
   */
  private applyPov(dt: number): void {
    const playback = this.playback;
    const target = playback
      ? playback.pov
      : (this.spectating || this.watchingTeam) && !this.specFree && this.specTarget ? this.remotes.get(this.specTarget) ?? null : null;
    if (target !== this.pov) {
      this.pov?.setFirstPerson(false);
      this.pov = target;
      target?.setFirstPerson(true);
    }
    if (!target) return;
    const cam = this.camera;
    target.eyePosition(cam.position);
    cam.rotation.set(target.lookPitch, target.yaw, 0);

    const gun = target.heldGun;
    const pv = this.povWeapon;
    // A flag carrier holds the flag they took, in its team's colour.
    const carried = playback
      ? playback.carriedFlag(playback.mvpId)
      : this.specTarget ? TEAMS.find((t) => this.game.flags[t]?.by === this.specTarget) : undefined;
    pv.setMelee(target.carryingFlag, carried ? shownColor(TEAM_INFO[carried].color) : undefined);
    pv.setClaws(target.isZombie, ZOMBIE_COLOR);
    pv.setFinish(target.finish);
    pv.showGun(gun);
    if (target.consumeShotFlash()) pv.flashShot();
    if (target.consumeKnife()) pv.startKnife(0);
    // Their reload, in the viewmodel too (the sound comes with it elsewhere, like any remote reload).
    if (target.isReloading && !pv.reloading) pv.showReload();
    const aim = target.aimAmount;
    pv.update(dt, target.moveSpeed, target.sprinting && aim < 0.5, aim > 0.5);
    const fov = THREE.MathUtils.lerp(settings.get().fov, GUNS[gun].adsFov, aim);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Kick the camera around a little after being hit; dies down over about half a second. */
  private applyShake(dt: number): void {
    if (this.shake <= 0.001) {
      this.shake = 0;
      return;
    }
    this.shake *= Math.exp(-6 * dt);
    if (!settings.get().screenShake || this.playback) return;
    const a = this.shake * 0.035;
    const t = performance.now() / 1000;
    this.camera.rotation.x += Math.sin(t * 61) * a;
    this.camera.rotation.z += Math.sin(t * 47 + 1.3) * a * 0.8;
    this.camera.rotation.y += Math.sin(t * 53 + 2.1) * a * 0.5;
  }

  /** Below 30 health the heart pounds, faster and louder the closer to death. */
  private updateHeartbeat(dt: number): void {
    const low = this.maxHp * LOW_HEALTH;
    if (!this.alive || !this.joined || this.hp > low) {
      this.heartbeatTimer = 0;
      return;
    }
    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer > 0) return;
    const danger = 1 - Math.max(0, this.hp) / low;
    this.heartbeatTimer = 1.1 - 0.5 * danger;
    sfx.playHeartbeat(0.45 + 0.55 * danger);
  }

  /**
   * Point an arc at each recent attacker. Recomputed every frame from their position
   * at the time of the hit, so the arc swings around as we turn.
   */
  private updateDamageIndicators(): void {
    const now = performance.now();
    const p = this.player.position;
    const yaw = this.player.yaw;
    const indicators: DamageIndicator[] = [];
    for (const [id, hit] of this.hitSources) {
      const age = (now - hit.time) / 1000;
      if (age > INDICATOR_HOLD + INDICATOR_FADE) {
        this.hitSources.delete(id);
        continue;
      }
      const dx = hit.at.x - p.x;
      const dz = hit.at.z - p.z;
      // Project onto our facing (forward = -z at yaw 0) and right vectors.
      const ahead = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
      const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
      const opacity = age < INDICATOR_HOLD ? 1 : 1 - (age - INDICATOR_HOLD) / INDICATOR_FADE;
      indicators.push({
        id,
        // In 4° steps, so the HUD only re-renders when the arc visibly moves (not every frame we turn).
        angle: Math.round(THREE.MathUtils.radToDeg(Math.atan2(right, ahead)) / 4) * 4,
        opacity: Math.round(opacity * 20) / 20,
        strength: Math.round(Math.min(1, 0.4 + hit.damage / 60) * 10) / 10,
      });
    }
    const key = JSON.stringify(indicators);
    if (key === this.lastIndicatorKey) return;
    this.lastIndicatorKey = key;
    this.hud.update({ damageIndicators: indicators });
  }

  /**
   * Teammates behind cover get a glowing outline (and their name tag) drawn through it.
   * Hidden means both their chest and head are blocked from our eyes by the map.
   */
  private updateAllySight(dt: number): void {
    this.allySightTimer -= dt;
    if (this.allySightTimer > 0) return;
    this.allySightTimer = ALLY_SIGHT_INTERVAL;
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    for (const r of this.remotes.values()) {
      if (!r.isAlly || !r.alive) {
        r.setOccluded(false);
        continue;
      }
      const hidden = r.sightPoints().every((point) => {
        const toPoint = point.clone().sub(eye);
        const distance = toPoint.length();
        return !!this.physics?.castRay(eye, toPoint.normalize(), Math.max(0, distance - 0.1));
      });
      r.setOccluded(hidden);
    }
  }

  /**
   * Zoom with the aim: narrower field of view, and mouse look slowed by the same ratio so
   * the same hand movement covers the same part of the screen (times the aim sensitivity setting).
   */
  private updateZoom(): void {
    const aim = this.weapon.aim;
    const hipFov = settings.get().fov;
    const fov = THREE.MathUtils.lerp(hipFov, GUNS[this.weapon.gun].adsFov, aim);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const zoom = Math.tan(THREE.MathUtils.degToRad(fov / 2)) / Math.tan(THREE.MathUtils.degToRad(hipFov / 2));
    this.player.lookScale = zoom * THREE.MathUtils.lerp(1, settings.get().aimSensitivity, aim);
    // The sniper's scope takes over the screen once it's up to the eye.
    const scoped = GUNS[this.weapon.gun].scope && aim > 0.85;
    const aiming = aim > 0.6;
    const hud = this.hud.get();
    if (hud.aiming !== aiming || hud.scoped !== scoped) this.hud.update({ aiming, scoped });
  }

  private lastGunSent: GunKind = 'rifle';
  /** Tell everyone which gun we're holding, so our avatar shows it. */
  private publishGun(): void {
    const gun = this.weapon.gun;
    if (gun === this.lastGunSent || !this.joined) return;
    this.lastGunSent = gun;
    void this.net.sendState({ gun });
  }

  /** Our own movement for the replay recording (other players' come in with their updates). */
  private recordSelf(dt: number): void {
    if (!this.joined || this.roundOver) return;
    this.recordTimer -= dt;
    if (this.recordTimer > 0) return;
    this.recordTimer = RECORD_INTERVAL;
    this.recorder.pose(this.playerId, { name: this.name, color: this.color, ...this.poseState(), gun: this.weapon.gun, alive: this.alive, look: lookKey(this.career.look) }, this.net.serverNow());
  }

  /** Measure our ping every few seconds and publish it for everyone's scoreboard. */
  private updatePing(dt: number): void {
    this.pingTimer -= dt;
    if (this.pingTimer > 0 || this.pingInFlight) return;
    this.pingTimer = PING_INTERVAL;
    this.pingInFlight = true;
    this.net.measurePing(this.ping)
      .then((rtt) => {
        if (rtt === null) return;
        // Smooth out one-off spikes.
        this.ping = Math.round(this.ping === null ? rtt : this.ping * 0.6 + rtt * 0.4);
      })
      .catch((err: unknown) => console.warn('Ping failed', err))
      .finally(() => { this.pingInFlight = false; });
  }

  // ---------------------------------------------------------------- footsteps

  /** Other players' footsteps, quieter with distance and panned toward where they are. */
  private updateRemoteSteps(id: string, remote: RemotePlayer, dt: number): void {
    if (!remote.alive) {
      this.remoteSteps.delete(id);
      return;
    }
    let tracker = this.remoteSteps.get(id);
    if (!tracker) {
      tracker = new StepTracker();
      this.remoteSteps.set(id, tracker);
    }
    // We only get their position, so "on the ground" means standing on the floor or on top of a box.
    const pos = remote.position;
    const grounded = pos.y - this.groundBelow(pos) < 0.08;
    // Watching through their eyes, their steps and slides are ours: underfoot and centred, as quiet as our own.
    const mine = this.seenThrough(id);
    if (remote.consumeSlideStart() && this.joined) {
      if (mine) sfx.playSlide(this.surfaceAt(pos), 0.7);
      else {
        const heard = this.heardFrom(pos);
        if (heard) sfx.playSlide(this.surfaceAt(pos), heard.volume * 1.4, 0, heard.at);
      }
    }
    const step = tracker.update(dt, remote.stance === 'slide' ? 0 : remote.moveSpeed, grounded);
    // Cloaked players are quieter too, but still give themselves away.
    if (step && this.joined) this.playStep(step, pos, !mine, remote.stance === 'crouch', remote.cloaked);
  }

  /** What footsteps at `at` sound like: the top of whatever you're standing on, or the map's floor. */
  private surfaceAt(at: THREE.Vector3): sfx.Surface {
    return this.world.groundAt(at).surface ?? this.floorSurface;
  }

  /** How loud, and from which side, a sound at `at` reaches us; null when out of hearing range. */
  /**
   * A quiet sound (a step, a reload, a swing) from `at`, if it's within hearing range: how loud it still is
   * (it fades out toward the edge of the range) and where it is, for the spatial audio (which does the
   * distance falloff and the direction). Null when it's too far to hear at all.
   */
  private heardFrom(at: THREE.Vector3): { volume: number; at: sfx.Where } | null {
    const distance = at.distanceTo(this.camera.position);
    if (distance > STEP_HEARING_RANGE) return null;
    // Fade out smoothly toward the edge of hearing range.
    const edge = 1 - Math.max(0, (distance - STEP_HEARING_RANGE * 0.7) / (STEP_HEARING_RANGE * 0.3));
    return { volume: edge, at: this.soundAt(at) };
  }

  /**
   * Where our own hurt sound plays: a metre and a half from the camera toward `source`. Close enough to stay at full
   * volume and never be muffled (it's our pain, not a far-off sound), but panned so it says which side the hit came from.
   */
  private hurtFrom(source: THREE.Vector3): sfx.Where | undefined {
    const ear = this.camera.getWorldPosition(this.soundFrom);
    const dir = this.soundTo.copy(source).sub(ear);
    const len = dir.length();
    if (len < 0.01) return undefined;
    dir.multiplyScalar(1.5 / len).add(ear);
    return { x: dir.x, y: dir.y, z: dir.z };
  }

  /**
   * Where a sound in the world is, for the spatial audio: its position, and whether a wall stands between
   * it and the camera (then it's muffled). Aimed a little above `p`, so a sound at someone's feet isn't
   * "behind" the floor they stand on.
   */
  private soundAt(p: THREE.Vector3): sfx.Where {
    const from = this.camera.getWorldPosition(this.soundFrom);
    const to = this.soundTo.set(p.x, p.y + SOUND_LIFT, p.z);
    const distance = from.distanceTo(to);
    let occluded = false;
    if (distance > 1) {
      // (Short of the source itself: whatever it stands against doesn't count.)
      occluded = !!this.physics?.castRay(from, to.sub(from).divideScalar(distance), distance - 0.5);
    }
    return { x: p.x, y: p.y, z: p.z, occluded };
  }

  /**
   * Whether `id` is who we're watching through (spectating them, or watching a teammate after dying in S&D).
   * Their own sounds then play as ours do, centred: the camera is in their head, and placed in 3D they came
   * from just below and in front of our ears, at a stranger's loudness.
   */
  private seenThrough(id: string): boolean {
    return !!this.pov && !this.playback && this.remotes.get(id) === this.pov;
  }

  /** The spatial audio hears from the camera: our eyes, or whoever's we're watching through. */
  private updateListener(): void {
    const cam = this.camera;
    cam.getWorldPosition(this.soundFrom);
    cam.getWorldDirection(this.soundTo);
    const up = this.soundUp.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(this.soundQuat));
    sfx.setListener(this.soundFrom.x, this.soundFrom.y, this.soundFrom.z, this.soundTo.x, this.soundTo.y, this.soundTo.z, up.x, up.y, up.z);
  }

  /** @param crouched crouch-walking is much quieter; @param cloaked so is a cloaked player */
  private playStep(step: StepEvent, at: THREE.Vector3, remote = false, crouched = false, cloaked = false): void {
    const land = step.kind === 'land';
    // Our own steps: quiet and centered. Bigger drops land harder.
    let volume = land ? Math.min(1, 0.35 + step.airTime * 0.5) : step.running ? 0.5 : 0.38;
    if (crouched && !land) volume *= 0.4;
    if (cloaked) volume *= 0.5;
    let where: sfx.Where | undefined;
    if (remote) {
      const heard = this.heardFrom(at);
      if (!heard) return;
      volume *= 1.8 * heard.volume;
      where = heard.at;
    }
    sfx.playFootstep(this.surfaceAt(at), volume, 0, land, where);
  }

  private updateMode(dt: number): void {
    this.bombField?.update(performance.now() / 1000, this.net.serverNow());
    if (this.flagField) {
      this.flagField.update(performance.now() / 1000, (id) => {
        // During the replay, carried flags ride on the replay's stand-ins (including ours).
        const playback = this.playback;
        if (playback) return playback.carrier(id);
        const r = id === this.playerId ? undefined : this.remotes.get(id);
        return r?.alive ? { position: r.position, yaw: r.yaw, hand: r.handPosition(new THREE.Vector3()), swing: r.flagSwing } : null;
      });
    }
    if (this.emotes.isOpen && (!this.standing || this.roundOver || !(this.locked || this.touch))) this.closeEmotes(false);
    // (The others end it by the same signs: see remotePlayer.ts.)
    if (this.hud.get().emoting && (!this.standing || this.stats.shots !== this.emotedShots || this.player.horizontalSpeed > EMOTE_MAX_SPEED)) this.hud.update({ emoting: null });
    this.zones?.update();
    if (!this.joined) return;
    if (this.mode === 'ctf') {
      if (this.alive) this.updateFlags();
      this.refereeFlags();
    }
    if (this.mode === 'snd') {
      this.siteSpots();
      this.updateBomb();
      this.refereeSnd();
    }
    if (this.mode === 'inf') this.updateInfection();
    if (this.mode === 'hrd') this.updateHorde();
    this.updateGrowls();
    this.ensureRoundClock();
    this.updateWarmUp();
    this.checkTimeLimit();
    if (this.roundOver && this.net.serverNow() >= this.endedAt + this.intermissionMs()) this.requestNextRound();
    // Keeps the clocks and the round-over countdown ticking; does nothing when the score hasn't changed. They
    // count whole seconds, so ten looks a second do (each builds the whole view to compare it); a change to
    // the game record refreshes it at once (onGame).
    const now = performance.now();
    if (now >= this.scoreRefreshAt) {
      this.scoreRefreshAt = now + SCORE_REFRESH_MS;
      this.refreshScore();
    }
    this.updateRoundBed();
    this.updatePresence(dt);
    this.updateRadar();
  }

  /**
   * Whose eyes we're looking through, other than our own: the player we're spectating, the killer in
   * the kill cam, the MVP in their replay. Null when it's us.
   */
  private watchedId(): string | null {
    if (this.killcam) return this.killcam.viewerId;
    if (this.replay) return this.replay.viewerId;
    if (this.spectating && !this.specFree && this.specTarget) return this.specTarget;
    return null;
  }

  /** The watched player's panels (health, gun, items), from their record; null when we're on our own eyes. */
  private updateWatched(id: string | null): WatchedView | null {
    const p = id ? this.players[id] : undefined;
    const view: WatchedView | null = id && p ? {
      id,
      name: p.name,
      color: p.color,
      team: p.team ?? null,
      hp: Math.max(0, p.hp ?? 0),
      maxHp: this.maxHealthOf(id),
      gun: p.gun ?? 'rifle',
      ...parseAmmo(p.am),
      reloading: !!p.rl,
      slots: (p.ab ?? '').split(',').map((s) => {
        const [type, uses] = s.split(':');
        return type && type in ABILITIES ? { type: type as AbilityType, usesLeft: Number(uses) || 0 } : null;
      }),
    } : null;
    // Three slots, always (an empty record means none are known).
    if (view) while (view.slots.length < 3) view.slots.push(null);
    const key = JSON.stringify(view);
    if (key !== this.lastWatchedKey) {
      this.lastWatchedKey = key;
      this.hud.update({ watched: view });
    }
    return view;
  }

  /** The radar and the objective markers, from what this client knows this frame. */
  private updateRadar(): void {
    if (!this.joined || !this.map) return;
    const now = performance.now();
    // Through someone else's eyes, the radar follows them: centred on their avatar (the spectated player,
    // or the replay's stand-in), their team's colours. Not the camera: our own player re-syncs it to our
    // body every frame, and applyPov only moves it to them after this.
    const watchedId = this.watchedId();
    const watched = this.updateWatched(watchedId);
    const pov = this.playback ? this.playback.pov : watchedId ? this.remotes.get(watchedId) ?? null : null;
    const me = pov ? pov.position : this.player.position;
    const team = watched ? watched.team : this.team;
    const ally = (id: string) => (watched ? !!team && id !== watchedId && this.players[id]?.team === team : this.isAlly(id));
    const markers: MinimapMarker[] = [];
    const objectives: Objective[] = [];
    const scanning = this.scanUntil > now;
    // Infection: the zombies always know where the last survivor is.
    const survivors = this.mode === 'inf' && team === ZOMBIES ? this.survivorIds() : [];
    const hunted = survivors.length === 1 ? survivors[0]! : null;
    // Horde: the last few zombies of a wave show on the radar, so nobody hunts the map for a straggler.
    const stragglers = this.mode === 'hrd' && hordePhaseOf(this.game.horde, this.net.serverNow()) === 'live' && (this.game.horde?.left ?? 0) <= 3;
    for (const [id, r] of this.remotes) {
      if (!r.alive || this.players[id]?.spec || id === watchedId) continue;
      const p = r.position;
      if (ally(id)) {
        markers.push({ x: p.x, z: p.z, kind: 'ally', color: team ? shownColor(teamInfo(team, this.mode).color) : '#fff' });
        continue;
      }
      // Enemies only where a player could know: our scan pulse, or gunfire a moment ago.
      const fired = (this.lastShotAt.get(id) ?? -Infinity) > now - 2000;
      const scanned = scanning && p.distanceTo(this.scanOrigin) < SCAN_RADIUS;
      // (So does a boss, all along.)
      const straggler = (stragglers && !!this.players[id]?.npc) || r.zombieKind === 'boss';
      if (fired || scanned || id === hunted || straggler) markers.push({ x: p.x, z: p.z, kind: 'enemy', live: fired || id === hunted || straggler });
      if (id === hunted) objectives.push({ id: 'last-survivor', icon: '☠', label: 'Last survivor', color: ZOMBIE_COLOR, pos: p.clone(), live: true });
    }
    for (const p of this.pickups.list()) markers.push({ x: p.x, z: p.z, kind: 'pickup' });

    if (this.mode === 'ctf' && this.team) {
      for (const team of TEAMS) {
        const at = placementOf(this.game.flags[team]);
        const ours = team === this.team;
        const color = shownColor(TEAM_INFO[team].color);
        const carrier = at.at === 'carried' ? at.carrier : null;
        if (carrier === this.playerId) continue; // it's in our hand: nothing to point at
        const pos = at.at === 'base' ? FLAG_BASES[team]
          : at.at === 'ground' ? _objective.set(at.x, at.y, at.z)
          : this.remotes.get(carrier!)?.position ?? null;
        if (!pos) continue;
        markers.push({ x: pos.x, z: pos.z, kind: 'flag', color, label: ours ? '' : '', live: at.at !== 'base' });
        // Theirs is always the goal; ours only when it's away (bring it back) — never at home.
        if (!ours) objectives.push({ id: `flag-${team}`, icon: '⚑', label: at.at === 'base' ? 'Enemy flag' : at.at === 'ground' ? 'Enemy flag (dropped)' : 'Our carrier', color, pos: pos.clone(), live: at.at !== 'base' });
        else if (at.at !== 'base') objectives.push({ id: `flag-${team}`, icon: '⚑', label: at.at === 'ground' ? 'Our flag — return it' : 'Our flag — stop them', color, pos: pos.clone(), live: true });
      }
    }
    this.zones?.draw(this.team, objectives, markers);
    if (this.mode === 'snd' && this.snd && this.team) {
      const s = this.snd;
      const bomb = bombPlacement(s.bomb);
      const sites = this.siteSpots();
      const attacking = this.team === s.atk;
      if (bomb?.at === 'planted') {
        markers.push({ x: bomb.x, z: bomb.z, kind: 'bomb', color: '#ffb020', label: bomb.site.toUpperCase(), live: true });
        objectives.push({ id: 'bomb', icon: '✸', label: attacking ? 'Bomb — defend it' : 'Bomb — defuse it', color: '#ffb020', pos: _objective.set(bomb.x, bomb.y, bomb.z).clone(), live: true });
      } else {
        if (sites) {
          for (const id of SITE_IDS) {
            const site = sites[id];
            markers.push({ x: site.x, z: site.z, kind: 'site', color: '#ffb020', label: id.toUpperCase() });
            if (attacking && this.carryingBomb()) objectives.push({ id: `site-${id}`, icon: id.toUpperCase(), label: 'Plant here', color: '#ffb020', pos: _objective.set(site.x, site.y, site.z).clone() });
          }
        }
        if (bomb?.at === 'ground') {
          markers.push({ x: bomb.x, z: bomb.z, kind: 'bomb', color: '#ffb020', live: true });
          if (attacking) objectives.push({ id: 'bomb', icon: '✸', label: 'The bomb — pick it up', color: '#ffb020', pos: _objective.set(bomb.x, bomb.y, bomb.z).clone(), live: true });
        }
      }
    }

    // Pings are for our own team, whoever we're watching.
    if (!this.playback && team === this.team) {
      this.pinger.draw(objectives, markers);
      if (this.mode === 'hrd') this.revival.draw(objectives, markers);
    }
    if (settings.get().minimap) this.minimap.draw({ x: me.x, z: me.z, yaw: pov ? pov.yaw : this.player.yaw, team, markers });
    const host = this.renderer.domElement;
    this.markers.update(this.alive && !this.playback && !watched ? objectives : [], this.camera, this.camera.position, host.clientWidth, host.clientHeight);
  }

  /** Keep the Discord profile line current (mode, map, score, player count); at most every few seconds. */
  private updatePresence(dt: number): void {
    if (!IN_DISCORD) return;
    this.presenceTimer -= dt;
    if (this.presenceTimer > 0) return;
    this.presenceTimer = 5;
    const map = this.hud.get().map;
    const g = this.game;
    const count = Object.values(this.players).filter((p) => !p.spec && !p.npc).length;
    const details = `${this.rules.name}${map ? ` on ${map.name}` : ''}`;
    let state: string;
    if (this.spectating) state = 'Spectating';
    else if (this.roundOver) state = 'Round over';
    else if (this.mode === 'hrd') {
      const rec = g.horde;
      state = rec ? `Wave ${rec.wave} · ${rec.left} zombie${rec.left === 1 ? '' : 's'} left` : 'Waiting for the horde';
    } else if (this.mode === 'inf') {
      const left = this.infCount().survivors;
      state = this.zombie ? `Zombie · ${left} survivor${left === 1 ? '' : 's'} left` : `Surviving · ${left} left`;
    } else if (this.team) state = `Red ${g.score.red ?? 0} – ${g.score.blue ?? 0} Blue`;
    else if (this.rules.loadout === 'gungame') state = `Level ${Math.min(this.kills + 1, GUN_GAME_LADDER.length)} of ${GUN_GAME_LADDER.length}`;
    else state = `${this.kills} kill${this.kills === 1 ? '' : 's'}`;
    const key = `${details}|${state}|${count}`;
    if (key === this.presenceKey) return;
    this.presenceKey = key;
    setDiscordActivity({ details, state, partySize: count, partyMax: 16 });
  }

  private scoreRows(): ScoreRow[] {
    return Object.entries(this.players)
      .filter(([, p]) => !p.npc)
      .map(([id, p]) => {
        // Our own stats are fresher locally than the last copy we sent.
        const s = id === this.playerId ? this.stats : p;
        return {
          id,
          name: p.name,
          color: p.color,
          avatar: p.av ?? null,
          kills: p.kills || 0,
          deaths: p.deaths || 0,
          damage: Math.round(s.damage || 0),
          accuracy: s.shots ? (s.hits || 0) / s.shots : null,
          headshots: s.headshots || 0,
          bestStreak: s.best || 0,
          // Ours is fresher locally than the copy we published.
          ping: id === this.playerId ? this.ping : typeof p.ping === 'number' && p.ping > 0 ? Math.round(p.ping) : null,
          captures: s.captures || 0,
          team: (id === this.playerId ? this.team : p.team) ?? null,
          me: id === this.playerId,
          bot: !!p.bot,
          spectating: id === this.playerId ? this.spectating : !!p.spec,
          down: isDown(p),
          level: id === this.playerId ? this.career.level : typeof p.lv === 'number' && p.lv > 0 ? Math.floor(p.lv) : null,
        };
      })
      .sort((a, b) => Number(a.spectating) - Number(b.spectating) || b.captures - a.captures || b.kills - a.kills
        || b.damage - a.damage || a.deaths - b.deaths);
  }

  /** Stop the game, free GPU resources and leave the room. Safe to call more than once. */
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    // Leaving for good (a refresh never gets here): the next visit to this room is a fresh start.
    clearSession();
    this.renderer.setAnimationLoop(null);
    this.player.detachPhysics();
    this.bots.dispose();
    this.career.dispose();
    this.remoteBodies.clear();
    this.debris.dispose();
    setActivePhysics(null);
    this.physics?.dispose();
    this.physics = null;
    this.abort.abort();
    this.stopRoundBed();
    if (document.pointerLockElement) document.exitPointerLock();
    keyboardLock()?.unlock();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.pickups.dispose();
    this.grenades.dispose();
    this.smoke.dispose();
    this.walls.dispose();
    this.fires.clear();
    this.turrets.clear();
    this.mines.clear();
    this.stopReplay();
    this.standIns?.dispose();
    this.bombField?.dispose();
    this.zones?.dispose();
    this.flagField?.dispose();
    this.world.dispose();
    this.post?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.minimap.mount(null);
    this.markers.clear();
    this.markers.mount(null);
    this.hud.dispose();
    await Promise.all([this.dropFlag(), this.dropBomb()]);
    // leave() stops a join still under way, but only once that join has reached its next check.
    await this.joining?.catch(() => {});
    await this.net.leave();
  }
}

function samePlacement(a: FlagPlacement, b: FlagPlacement): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The fields of `next` that differ from `prev`, or null if none do. */
function poseChanges(prev: Pose, next: Pose): Partial<Pose> | null {
  let changes: Partial<Pose> | null = null;
  for (const key of Object.keys(next) as (keyof Pose)[]) {
    if (next[key] !== prev[key]) (changes ??= {})[key] = next[key] as never;
  }
  return changes;
}
