import * as THREE from 'three';
import { EMOTE_MAX_SPEED, emoteOf, handsFor, type EmoteDef } from './emotes';
import { onLegs } from './hitModel';
import { gameFx } from './gfx/surfaceFx';
import { NameTag } from './nameTag';
import { PoseBuffer, RENDER_DELAY, type PoseSnap } from './poseBuffer';
import { makeXrayMaterial, makeXrayMeshes } from './xray';
import { GUNS, buildRemoteGun } from './guns';
import { GUN_HOLD, heldScale, type Curl, type HandHold } from './gunHold';
import { buildKnifeModel } from './weapon';
import { reach, setWorldQuaternion } from './ik';
import { Ragdoll, type RagdollBones } from './ragdoll';
import { BONES, cloneCharacter, GAITS, type CharacterAsset, type Gait } from './character';
import { CARRIED_LEAN } from './flags';
import { TEAMS, TEAM_INFO } from './modes';
import { shownColor } from './palette';
import { HELMETS, STANDARD_LOOK, lookKey, parseLook, type FinishId, type Look } from './looks';
import { patterned } from './patterns';
import { hangBody, playerBody, zombieBody, type BodyRef } from './bodyModels';
import { modelParts, whenModels } from './modelFiles';
import { ZOMBIE_COLOR, ZOMBIE_KINDS } from './zombies';
import { isDown } from './downed';
import type { GunKind, PlayerState, Stance, Team, ZombieKind, EmoteKind } from '../types';

/** Attached to hitbox meshes so a raycast hit can be traced back to a player. */
export interface HitboxData {
  playerId: string;
  head: boolean;
}

// Movement speed (m/s) at which the animation switches gait.
const WALK_FROM = 0.5;
const RUN_FROM = 6.8;
const FADE = 0.2;
// How much of the aim pitch the upper body takes.
const SPINE_PITCH = 0.7;
// The rest of the aim pitch goes to the head.
const HEAD_PITCH = 0.3;

/*
 * Holding a gun, layered over the walk/run animation's legs and body. The gun is placed first, then both
 * arms are solved to bring each hand to its place on it (gunHold.ts). It's held one of two ways:
 *   aimed    pointing exactly where the player is looking: the butt in the shoulder, raised to the eye
 *            when they aim down the sights. A pistol is held out in both hands.
 *   carried  across the chest in both hands, muzzle up, while sprinting or sliding
 * To hold a long gun the body stands side-on, left shoulder forward: the arms are too short to reach the
 * fore-end square-on.
 */
/** Where the butt goes, from the right shoulder joint, along the look direction / up / right (m) */
const SHOULDER_POCKET = { forward: 0.075, up: 0.01, right: -0.025 };
/** Further forward while aiming, to clear the jaw (m) */
const CHEEK_FORWARD = 0.035;
/** Where a pistol's grip goes, from between the shoulders; aiming, only `forward` is used (the rest lines up with the eye) */
const PISTOL_READY = { forward: 0.36, up: -0.09, right: 0.02 };
const PISTOL_ADS = 0.42;
/** Which side of the eyes' middle the sights come up on (m) */
const SIGHT_RIGHT = 0.07;
/** Carried: where the grip is from between the shoulders, and which way the gun points (level forward, up, right) */
const CARRY = {
  long: { at: { forward: 0.22, up: -0.27, right: 0.13 }, point: { forward: 0.45, up: 0.55, right: -0.7 } },
  pistol: { at: { forward: 0.27, up: -0.2, right: 0.04 }, point: { forward: 0.75, up: -0.45, right: -0.35 } },
};
/** How far the upper body turns side-on (rad): with a long gun aimed, with one carried, with a pistol */
const BLADE = { long: 0.6, carry: 0.2, pistol: 0.1 };
/** Aiming brings the head down to a long gun's sights: forward and over to the right (rad) */
const CHEEK = { nod: 0.2, roll: 0.2 };
/** A shot pushes the gun back (m) and up (rad), gone in about this long (ms) */
const KICK = { back: 0.03, up: 0.05, ms: 70 };
/** Where the eye is relative to the head bone: up the skull and a bit forward (m) */
const EYE_UP = 0.09;
const EYE_FORWARD = 0.08;
/** After a shot the aim pose holds this long, so a burst fired on the run reads as shooting (ms) */
const SHOOT_HOLD_MS = 700;
/** How far the name tag rises for each extra head's worth of a big head (m) */
const TAG_LIFT = 0.35;

/** Big-head modes: every player's head this many times its size (rules.ts headSize), set by the game */
let headSize = 1;
export function setHeadSize(size: number): void {
  headSize = size;
}
/** Blend speeds for the ready pose (on/off) and for raising the sights */
const READY_SPEED = 8;
const ADS_SPEED = 12;

const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _anchor = new THREE.Vector3();
const _gunAt = new THREE.Vector3();
const _handAt = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _support = new THREE.Vector3();
const _carryAt = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _gunQuat = new THREE.Quaternion();
const _carryQuat = new THREE.Quaternion();
const _supportQuat = new THREE.Quaternion();
const _foreQuat = new THREE.Quaternion();
const _wristRest = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _tmp = new THREE.Vector3();
/** The pose sampled for this frame, as a vector */
const _at = new THREE.Vector3();
/** setData's new position, updateGait's step and plantFeet's foot */
const _next = new THREE.Vector3();
const _moved = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _color = new THREE.Color();
/** Lengths of the switch dip and the throw swing (s) */
const SWITCH_LEN = 0.4;
/** A knife slash with the free hand (s) */
const KNIFE_LEN = 0.42;
const _bladeDir = new THREE.Vector3();
const UP_Y = new THREE.Vector3(0, 1, 0);
const THROW_LEN = 0.55;
/** A carried flag's swing: tipped back this far over the shoulder, then through this far forward (radians) */
const FLAG_WIND = 0.9;
const FLAG_STRIKE = 1.7;
/** Where a carried flag's pole is gripped, from the shoulder (m): out in front, elbow bent */
const FLAG_CARRY = { forward: 0.24, up: -0.3, right: 0.04 };
const _fwd = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _handQuat = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
const _scale = new THREE.Vector3();
const POLE_IN_HAND_INV = new THREE.Quaternion();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

// After we hit someone, trust our own damage estimate over slightly stale server updates for this long.
const HP_PREDICTION_MS = 600;

/*
 * The model has no crouch or slide animation, so they're posed on top of whatever it's
 * playing: thighs forward, knees bent, upper body leaning (radians), then the body is
 * lowered until the feet are back on the ground. The pose blends in and out.
 */
const CROUCH_POSE = { thigh: 1.1, knee: 1.75, lean: 0.35 };
const SLIDE_POSE = { thigh: 1.65, knee: 0.3, lean: -0.8 };
/** How high the foot bones sit above the ground when standing (m) */
const FOOT_REST = 0.02;
/** Body hitbox height (scale) and how far a crouch / slide lowers the head tag and chest */
const CROUCH_BODY = 0.68;
const SLIDE_BODY = 0.42;

/*
 * Tinting. Only the uniform takes the player's colour (the gear stays black, the skin skin-toned).
 * In free-for-all it's a wash of their own colour; in team modes the uniform takes the team
 * colour, with a faint glow so teams stay readable in shadow and at a distance.
 */
const FFA_TINT = 0.45;
const TEAM_TINT = 0.65;
const TEAM_GLOW = 0.1;
const TEAM_VISOR_GLOW = 0.7;
/** What a cloaked enemy fades to instead of their colour: a pale glassy grey */
const CLOAK_COLOR = new THREE.Color(0xd8dee4);

/** The team a colour belongs to (replay stand-ins only know the colour); a zombie's is Infection's red */
const teamOfColor = (color: string | undefined): Team | undefined =>
  (color?.toLowerCase() === ZOMBIE_COLOR ? 'red' : TEAMS.find((t) => TEAM_INFO[t].color.toLowerCase() === color?.toLowerCase()));

/*
 * A zombie (anyone wearing ZOMBIE_COLOR): grey-green skin, the uniform dark and stained, the visor glowing
 * red like eyes; no gun, arms reaching out in front, and a swipe of the claws for an attack.
 */
const ZOMBIE_SKIN = new THREE.Color(0.42, 0.62, 0.36);
const ZOMBIE_RAGS = new THREE.Color(0.32, 0.4, 0.26);
const ZOMBIE_EYES = new THREE.Color(1, 0.16, 0.06);
/** Where a zombie's hands reach, from the head (m): forward, down, out to the side */
const ZOMBIE_REACH = { forward: 0.55, down: 0.32, out: 0.2 };

// Hitboxes are invisible but still raycastable.
const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
const bodyHitGeo = new THREE.CapsuleGeometry(0.3, 0.9, 2, 8);
const headHitGeo = new THREE.SphereGeometry(0.16, 8, 6);
const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
const shieldMat = new THREE.MeshBasicMaterial({
  color: 0x4aa8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
});
/** Spawn protection: the same bubble, a faint white shimmer (the shield's blue means a shield) */
const protectMat = new THREE.MeshBasicMaterial({
  color: 0xffffff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false,
});

// How a flag pole lies in the right fist: the way it points, and which way is "up" across it, in the hand
// bone's space.
const HAND_FORWARD = new THREE.Vector3(-0.89, 0.32, 0.31).normalize();
const HAND_UP = new THREE.Vector3(-0.3, -0.95, 0.11).normalize();
const POLE_IN_HAND = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3().crossVectors(HAND_UP, HAND_FORWARD).normalize(),
    HAND_UP,
    HAND_FORWARD,
  ),
);
/** The middle of the fist from the hand bone (m, in its axes): a flag pole runs through it */
const PALM = new THREE.Vector3(0, 0.1, -0.03);
/*
 * The model's fingers are straight, so a hand that holds something is curled into a fist: each joint
 * turns about the knuckle line (the hand bone's X, both hands; the palms face its -Z) by these angles
 * (rad), knuckle to tip. The thumb closes less.
 */
const CURL_AXIS = new THREE.Vector3(-1, 0, 0);
const FIST: Curl = [1.3, 1.4, 1.0];
/** An open hand (emotes) */
const OPEN: Curl = [0.08, 0.1, 0.08];
const THUMB_CURL = [0.75, 0.8];
/** The head hitbox's centre from the head bone (m, in its axes): up the skull and a touch forward */
const HEAD_HIT_OFFSET = new THREE.Vector3(0, 0.18, 0.02);
/** The body's left in the model's space (it faces -Z): the axis legs, spine and head bend about */
const MODEL_LEFT = new THREE.Vector3(-1, 0, 0);
const MODEL_UP = new THREE.Vector3(0, 1, 0);
const MODEL_BACK = new THREE.Vector3(0, 0, 1);
POLE_IN_HAND_INV.copy(POLE_IN_HAND).invert();

/** 0 before `from`, 1 after `to`, easing between */
const smooth = (x: number, from: number, to: number) => THREE.MathUtils.smoothstep(x, from, to);

function angleLerp(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function bone(root: THREE.Object3D, name: string): THREE.Object3D {
  const found = root.getObjectByName(name);
  if (!found) throw new Error(`Character model is missing bone ${name}`);
  return found;
}

export class RemotePlayer {
  readonly id: string;
  /** (Changes only when a replay stand-in is reused for someone else.) */
  name: string;
  readonly target: THREE.Vector3;
  alive: boolean;

  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Gait, THREE.AnimationAction>;
  private readonly spine: THREE.Object3D;
  /** Hips to neck: the bones that share the side-on turn */
  private readonly back: THREE.Object3D[];
  private readonly neck: THREE.Object3D;
  private readonly hips: THREE.Object3D;
  private readonly thighs: THREE.Object3D[];
  private readonly shins: THREE.Object3D[];
  private readonly feet: THREE.Object3D[];
  private readonly head: THREE.Object3D;
  /** The head bone's own scale, and how many times that it's drawn (big-head modes) */
  private readonly headRest: number;
  private headSized = 1;
  /** Upper arm, forearm, hand: right then left */
  private readonly rightArm: [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  private readonly leftArm: [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  /** Aiming down sights, as last reported */
  private aiming = false;
  /** Reloading, as last reported, and how far through the hand's trip to the magazine we are (s) */
  private reloading = false;
  private reloadTime = 0;
  private reloadStarted = false;
  /** Throw animation: seconds since it started, or -1 */
  private throwTime = -1;
  /** Knife slash: seconds since it started, or -1; the knife in their free hand (made on first slash) */
  private knifeTime = -1;
  private knifeMesh: THREE.Group | null = null;
  /** A slash not yet shown in the first-person view of this player */
  private knifeFlash = false;
  private flagSwingNow = 0;
  /** 0..1 blend from carrying the flag to swinging it, so the arm eases back after a strike */
  private swingAmount = 0;
  /** PALM in the hand bone's units */
  private readonly palm = new THREE.Vector3();
  /** Finger joints of each hand (right, left): bind-pose rotation, CURL_AXIS in the joint's space, full-fist angle */
  private readonly fists: { bone: THREE.Object3D; rest: THREE.Quaternion; axis: THREE.Vector3; finger: number; joint: number }[][];
  /** The arm bones' bind-pose rotations (in `arms`' order): holding a gun, the arms are solved from these, not
   *  from the animation, so they don't roll about as it swings them */
  private readonly armRest: THREE.Quaternion[];
  /** Metres per unit of the hand bones */
  private readonly handScale: number;
  /**
   * The bones we turn on top of the animation, and how it had them. The mixer only writes what has changed
   * since its last frame, so ours are put back first: on a bone the clip holds still, they'd add up.
   */
  private readonly posed: { bone: THREE.Object3D; animated: THREE.Quaternion }[];
  /** How far the body is turned side-on now (rad) */
  private bladeNow = 0;
  /** How much the left hand is on the gun (0 while it throws, slashes or fetches a magazine) */
  private leftOnGun = 1;
  private throwsSeen: number | undefined;
  /** Gun switch: the gun dips for a moment */
  private switchTime = -1;
  /** Death: a sideways tilt chosen per fall so bodies don't all drop the same way */
  private fallRoll = 0;
  /** Carrying the enemy flag: no gun in hand, arms swing free except when they strike */
  private carrying = false;
  /** A zombie (Infection): no gun, arms out, claws (it's in their colour: see setColor) */
  private zombie = false;
  /** Each zombie's arms sway out of step with the others' */
  private readonly swayPhase = Math.random() * Math.PI * 2;
  /** One of Horde's zombies: no name tag (a horde of tags would bury the view) */
  private npc = false;
  /** Cloak ability on (as last reported), and how far the fade has got (0..1) */
  private cloak = false;
  private cloakAmount = 0;
  private lastCloakLook = -1;
  /** Cloaked enough that an enemy loses the gun and name tag */
  private cloakHidden = false;
  /** When they last fired (performance.now ms): shooting holds the aim pose even at a sprint */
  private firedAt = -Infinity;
  /** A shot not yet shown as a muzzle flash in the first-person view of this player */
  private shotFlash = false;
  /** We're watching through their eyes: their own body is hidden so it doesn't block the view */
  private firstPerson = false;
  /** Their body after death; made on the first frame they're dead so it starts from the last pose */
  private ragdoll: Ragdoll | null = null;
  private ragdollBones: RagdollBones;
  /** The killing hit, if it arrives before the body exists */
  private pendingHit: { dir: THREE.Vector3; strength: number; head: boolean } | null = null;
  /** The mode's full health, so the name tag's bar reads right in 50 / 200 HP modes */
  private maxHp = 100;
  /** Ground velocity, smoothed (m/s), so a body keeps the momentum it died with */
  private readonly velocity = new THREE.Vector3();
  /** 0..1: from carrying the gun to aiming it, and from the shoulder to the sights */
  private readyAmount = 1;
  private adsAmount = 0;
  /** The animation's arm rotations, kept to blend the aim pose over them */
  private readonly armAnim: THREE.Quaternion[] = Array.from({ length: 6 }, () => new THREE.Quaternion());
  /** The right arm's bones then the left's, in armAnim's order */
  private readonly arms: THREE.Object3D[];
  /** The emote they're in the middle of, and how far into it (s) */
  /** What they wear, and the parts of the body that show it (with the uniform as it came) */
  private look: Look = STANDARD_LOOK;
  private lookNow = lookKey(STANDARD_LOOK);
  private readonly uniform: { mesh: THREE.Mesh; plain: THREE.BufferGeometry; metres: boolean }[] = [];
  private gesture: EmoteDef | null = null;
  private gestureTime = 0;
  private kind: ZombieKind | null = null;
  private tough = 1;
  private stanceNow: Stance = 'stand';
  /** On the floor (Horde), waiting for someone to get them up */
  private down = false;
  private colorNow: string | undefined;
  /** The soldier's meshes, and those of each other body they've had (hung on the same bones; one set is shown) */
  private readonly ownBody: THREE.SkinnedMesh[] = [];
  private readonly otherBodies = new Map<string, THREE.SkinnedMesh[]>();
  private bodyNow = '';
  /** Stops waiting for a body that's still loading */
  private unwait: (() => void) | null = null;
  /** In the right hand: one model per gun they've held, only the current one shown */
  private gunHolder = new THREE.Group();
  private gunModels = new Map<GunKind, THREE.Group>();
  /** X-ray copies of the gun in hand (rebuilt when they switch) */
  private gunXray: THREE.Mesh[] = [];
  private gunNow: GunKind = 'rifle';
  private ally = false;
  /** Flat silhouette drawn over the walls while a teammate is behind cover (made on first need) */
  private xray: THREE.Mesh[] = [];
  private xrayMaterial: THREE.ShaderMaterial | null = null;
  /**
   * The same for the gun, sharing its colour: the gun isn't skinned, and one material on skinned and plain
   * meshes has three.js look its shader up again at every switch, twice a frame.
   */
  private gunXrayMaterial: THREE.ShaderMaterial | null = null;
  /** Red outline from our scan pulse */
  private scanned = false;
  private scanXray: THREE.Mesh[] = [];
  private scanMaterial: THREE.ShaderMaterial | null = null;
  private occluded = false;
  private teamNow: Team | undefined;
  /** 0..1 blend toward the crouch and slide poses */
  private crouchAmount = 0;
  private slideAmount = 0;
  private slideStarted = false;
  private readonly bodyHit: THREE.Mesh;
  private readonly headHit: THREE.Mesh;
  private readonly tag: NameTag;
  private readonly shield: THREE.Mesh;
  private readonly lastPos = new THREE.Vector3();
  private gait: Gait = 'Idle';
  private speed = 0;
  private targetYaw: number;
  private targetPitch: number;
  /**
   * Timed poses, drawn a little behind the clock so there's one either side of the moment shown
   * (see poseBuffer.ts). Empty for a client that sends no times (an older build, replay stand-ins):
   * those are eased towards their latest pose instead.
   */
  private readonly buffer = new PoseBuffer();
  private readonly sampled: PoseSnap = { t: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  private pitch: number;
  private fall: number;
  /** Health as last reported by the server */
  private hp: number;
  /** Health shown on our tag: drops instantly on our hits, then follows the server */
  private shownHp: number;
  private lastHitAt = 0;

  constructor(id: string, data: PlayerState, scene: THREE.Scene, asset: CharacterAsset) {
    this.id = id;
    this.scene = scene;
    this.name = data.name;
    this.alive = data.alive !== false;
    this.target = new THREE.Vector3(data.x || 0, data.y || 0, data.z || 0);
    this.targetYaw = data.yaw || 0;
    this.targetPitch = this.pitch = data.pitch || 0;
    if (typeof data.t === 'number') this.buffer.push({ t: data.t, x: this.target.x, y: this.target.y, z: this.target.z, yaw: this.targetYaw, pitch: this.targetPitch });
    this.fall = this.alive ? 0 : 1;
    this.hp = this.shownHp = data.hp ?? 100;
    this.group.rotation.order = 'YXZ';

    // The model already faces -Z, the same way players look at yaw 0.
    this.model = cloneCharacter(asset);
    this.model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.castShadow = true;
      // Animated bounds don't match the bind pose, so never cull.
      mesh.frustumCulled = false;
      this.ownBody.push(mesh);
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      this.prepare(mat);
      mesh.material = mat;
      if (mat.name === 'Uniform') this.uniform.push({ mesh, plain: mesh.geometry, metres: false });
      // The head's gear is the helmet (each part of the model is its own mesh, with its own material).
      if (mat.name === 'Gear' && /^Swat_Head/.test(mesh.name)) mat.userData.helmet = true;
    });
    this.wear(data.look);
    this.setKind(data);
    this.setColor(data.color, data.team);

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = Object.fromEntries(
      GAITS.map((g) => [g, this.mixer.clipAction(asset.clips[g])]),
    ) as Record<Gait, THREE.AnimationAction>;
    this.actions.Idle.play();

    const bones = (names: readonly string[]) => names.map((n) => bone(this.model, n));
    this.spine = bone(this.model, BONES.chest);
    this.back = bones(BONES.back);
    this.neck = bone(this.model, BONES.neck);
    this.hips = bone(this.model, BONES.body);
    this.thighs = bones(BONES.thighs);
    this.shins = bones(BONES.shins);
    this.feet = bones(BONES.feet);
    this.head = bone(this.model, BONES.head);
    this.headRest = this.head.scale.x;
    this.rightArm = bones(BONES.rightArm) as [THREE.Object3D, THREE.Object3D, THREE.Object3D];
    this.leftArm = bones(BONES.leftArm) as [THREE.Object3D, THREE.Object3D, THREE.Object3D];
    this.arms = [...this.rightArm, ...this.leftArm];
    this.armRest = this.arms.map((b) => b.quaternion.clone());
    this.posed = [...this.back, this.neck, this.head, ...this.thighs, ...this.shins, ...this.arms]
      .map((b) => ({ bone: b, animated: b.quaternion.clone() }));
    this.ragdollBones = {
      hips: this.hips, chest: this.spine, head: this.head,
      lArm: this.leftArm[0], lFore: this.leftArm[1], lHand: this.leftArm[2],
      rArm: this.rightArm[0], rFore: this.rightArm[1], rHand: this.rightArm[2],
      lUp: this.thighs[0]!, lLeg: this.shins[0]!, lFoot: this.feet[0]!,
      rUp: this.thighs[1]!, rLeg: this.shins[1]!, rFoot: this.feet[1]!,
    };
    this.aiming = !!data.aim;
    this.stanceNow = data.stance ?? 'stand';

    // Things riding on bones are sized in metres: undo the skeleton's scale.
    const boneScale = (b: THREE.Object3D) => b.getWorldScale(_scale).x / this.model.getWorldScale(_tmp).x;
    const gun = this.gunHolder;
    const handScale = this.handScale = boneScale(this.rightArm[2]);
    this.setGun(data.gun ?? 'rifle');
    gun.scale.setScalar(1 / handScale);
    this.palm.copy(PALM).divideScalar(handScale);
    this.fists = [BONES.rightFingers, BONES.leftFingers].map((hand) => hand.flatMap((chain, f) => {
      // The axis is the same line all along a finger, so in each joint's space it's the parent's, undone by the joint's rest turn.
      // (Each chain starts at the knuckle, under the finger's palm bone.)
      const palmBone = bone(this.model, chain[0]!).parent!;
      const axis = CURL_AXIS.clone().applyQuaternion(_q.copy(palmBone.quaternion).invert());
      return chain.map((name, j) => {
        const b = bone(this.model, name);
        axis.applyQuaternion(_q.copy(b.quaternion).invert());
        return { bone: b, rest: b.quaternion.clone(), axis: axis.clone(), finger: f, joint: j };
      });
    }));
    this.rightArm[2].add(gun);

    this.bodyHit = new THREE.Mesh(bodyHitGeo, hitboxMat);
    this.bodyHit.position.y = 0.75;
    this.bodyHit.userData = { playerId: id, head: false } satisfies HitboxData;

    // The head hitbox rides on the head bone so it follows the animation.
    this.headHit = new THREE.Mesh(headHitGeo, hitboxMat);
    const headScale = boneScale(this.head);
    this.headHit.scale.setScalar(1 / headScale);
    this.headHit.position.copy(HEAD_HIT_OFFSET).divideScalar(headScale);
    this.headHit.userData = { playerId: id, head: true } satisfies HitboxData;
    this.head.add(this.headHit);

    this.tag = new NameTag(data.name || '???');
    this.tag.sprite.position.y = 2.15;

    this.shield = new THREE.Mesh(shieldGeo, shieldMat);
    this.shield.scale.set(0.75, 1.05, 0.75);
    this.shield.position.y = 0.95;
    this.shield.visible = !!data.shield;

    this.group.add(this.model, this.bodyHit, this.tag.sprite, this.shield);
    this.group.position.copy(this.target);
    this.group.rotation.y = this.targetYaw;
    this.lastPos.copy(this.target);
    scene.add(this.group);
  }

  setData(data: Partial<PlayerState>): void {
    const next = _next.set(data.x ?? this.target.x, data.y ?? this.target.y, data.z ?? this.target.z);
    const wasAlive = this.alive;
    this.alive = data.alive !== false;
    // Snap on respawn / big jumps instead of sliding across the map.
    const respawned = !wasAlive && this.alive;
    if (respawned || next.distanceTo(this.target) > 6) {
      this.group.position.copy(next);
      this.lastPos.copy(next);
      this.fall = 0;
      this.buffer.reset();
    }
    this.target.copy(next);
    this.targetYaw = data.yaw ?? this.targetYaw;
    this.targetPitch = data.pitch ?? this.targetPitch;
    if (typeof data.t === 'number') this.buffer.push({ t: data.t, x: next.x, y: next.y, z: next.z, yaw: this.targetYaw, pitch: this.targetPitch });
    if (data.look !== undefined) this.setLook(data.look);
    // A colour comes with the whole record, so a missing team then means none (the owner switched to free-for-all).
    if (data.color || data.team) this.setColor(data.color ?? this.colorNow, data.color ? data.team : this.teamNow);
    this.setKind(data);
    if (data.name) this.tag.setName(data.name);
    // One bubble: blue for a shield, a faint white shimmer for spawn protection (a shield wins).
    this.shield.material = data.shield ? shieldMat : protectMat;
    this.shield.visible = (!!data.shield || !!data.inv) && this.alive;
    if (data.cloak !== undefined) this.cloak = data.cloak;
    if (data.gun && data.gun !== this.gunNow) {
      this.setGun(data.gun);
      if (this.alive) this.switchTime = 0;
    }
    if (data.aim !== undefined) this.aiming = data.aim;
    if (data.rl !== undefined) {
      if (data.rl && !this.reloading) {
        this.reloadTime = 0;
        this.reloadStarted = true;
      }
      this.reloading = data.rl;
    }
    if (data.th !== undefined && data.th !== this.throwsSeen) {
      if (this.throwsSeen !== undefined && this.alive) this.throwTime = 0;
      this.throwsSeen = data.th;
    }
    if (wasAlive && !this.alive) this.fallRoll = (Math.random() - 0.5) * 1.2;
    if (this.alive) {
      this.ragdoll?.dispose();
      this.ragdoll = null;
      this.pendingHit = null;
    }
    this.down = isDown(data);
    if (data.stance) {
      if (data.stance === 'slide' && this.stanceNow !== 'slide') this.slideStarted = true;
      this.stanceNow = data.stance;
    }
    if (data.hp !== undefined) {
      this.hp = data.hp;
      const predicting = performance.now() - this.lastHitAt < HP_PREDICTION_MS;
      if (!predicting || this.hp < this.shownHp || respawned) this.shownHp = this.hp;
      this.tag.setHp(this.hpPercent(this.shownHp));
    }
    if (!this.alive) this.tag.hide();
  }

  /** We just shot this player: show their name and (predicted) health to us. */
  reveal(damage: number): void {
    if (!this.alive) return;
    this.lastHitAt = performance.now();
    this.shownHp = Math.max(0, Math.min(this.shownHp, this.hp) - damage / this.tough);
    this.tag.reveal(this.hpPercent(this.shownHp));
  }

  setMaxHealth(max: number): void {
    this.maxHp = Math.max(1, max);
  }

  private hpPercent(hp: number): number {
    return (hp / this.maxHp) * 100;
  }

  /** Our best guess of the damage they can still take (the server's value, minus our unconfirmed hits). */
  get displayedHp(): number {
    return Math.min(this.shownHp, this.hp) * this.tough;
  }

  /** How fast the avatar is moving across the ground (m/s, smoothed). */
  get moveSpeed(): number {
    return this.speed;
  }

  /** Where the avatar is drawn right now (interpolated). */
  get position(): THREE.Vector3 {
    return this.group.position;
  }

  get yaw(): number {
    return this.group.rotation.y;
  }

  get stance(): Stance {
    return this.stanceNow;
  }

  /** True once after this player starts a slide (for its sound). */
  consumeSlideStart(): boolean {
    const started = this.slideStarted;
    this.slideStarted = false;
    return started;
  }

  /** Height of their chest above their feet, lower when crouching or sliding (for grenade line of sight). */
  get chestHeight(): number {
    return 1 - 0.35 * this.crouchAmount - 0.55 * this.slideAmount;
  }

  /**
   * The gun a shot of theirs says they fired: a shot can arrive just before the state update that
   * says they switched, so trust the shot.
   */
  showGun(kind: GunKind): void {
    if (kind === this.gunNow) return;
    this.setGun(kind);
    if (this.alive) this.switchTime = 0;
  }

  /** Show the gun they're holding. */
  private setGun(kind: GunKind): void {
    this.gunNow = kind;
    let model = this.gunModels.get(kind);
    if (!model) {
      model = buildRemoteGun(kind, this.look.finish);
      this.gunModels.set(kind, model);
      this.gunHolder.add(model);
    }
    for (const [k, m] of this.gunModels) m.visible = k === kind;
    // Where the gun is from the hand that holds it: the hold (the hand from the gun) turned round.
    const { at, turn, palm } = GUN_HOLD[kind].right;
    this.gunHolder.quaternion.copy(turn).invert();
    this.gunHolder.position.copy(at).multiplyScalar(-heldScale(kind)).applyQuaternion(this.gunHolder.quaternion)
      .add(palm).divideScalar(this.handScale);
    if (this.xrayMaterial) this.buildGunXray();
  }

  /** X-ray copies of the gun in hand, so it's part of a teammate's silhouette behind walls. */
  private buildGunXray(): void {
    for (const copy of this.gunXray) copy.removeFromParent();
    this.gunXray = [];
    if (!this.xrayMaterial) return;
    if (!this.gunXrayMaterial) {
      this.gunXrayMaterial = this.xrayMaterial.clone();
      this.gunXrayMaterial.uniforms = this.xrayMaterial.uniforms;
    }
    const material = this.gunXrayMaterial;
    const sources: THREE.Mesh[] = [];
    this.gunModels.get(this.gunNow)?.traverse((o) => { if ((o as THREE.Mesh).isMesh) sources.push(o as THREE.Mesh); });
    for (const mesh of sources) {
      const copy = new THREE.Mesh(mesh.geometry, material);
      copy.renderOrder = 10;
      copy.visible = this.occluded;
      mesh.add(copy);
      this.gunXray.push(copy);
    }
  }

  /** Hide the avatar (e.g. while the MVP replay is on). */
  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  /** Teammates always show their name and health. */
  setAlly(ally: boolean): void {
    if (ally === this.ally) return;
    this.ally = ally;
    this.tag.setPinned(ally);
    if (!ally) this.setOccluded(false);
  }

  get isAlly(): boolean {
    return this.ally;
  }

  /**
   * A teammate is behind cover: show a flat 2D silhouette of their character in team colour
   * over the walls. Their name tag is hidden meanwhile; it comes back once they're in sight.
   * Only for allies; enemies behind walls stay hidden.
   */
  /** Shown through walls in red by an enemy's scan pulse (only while it lasts). */
  setScanned(on: boolean): void {
    const show = on && this.alive;
    if (show === this.scanned) return;
    this.scanned = show;
    if (show && !this.scanXray.length) {
      this.scanMaterial = makeXrayMaterial('#ff3b3b');
      this.scanXray = makeXrayMeshes(this.model, this.scanMaterial);
    }
    for (const mesh of this.scanXray) mesh.visible = show;
  }

  setOccluded(occluded: boolean): void {
    const show = occluded && this.ally && this.alive;
    if (show === this.occluded) return;
    this.occluded = show;
    if (show && !this.xray.length) {
      this.xrayMaterial = makeXrayMaterial(shownColor(this.colorNow ?? '#ffffff'));
      this.xray = makeXrayMeshes(this.model, this.xrayMaterial);
      // The gun they're holding is part of the silhouette too (rebuilt when they switch).
      this.buildGunXray();
    }
    for (const mesh of this.xray) mesh.visible = show;
    for (const mesh of this.gunXray) mesh.visible = show;
  }

  /** They just fired: bring the gun up (and keep it up for a moment) whatever they're doing. */
  noteShot(): void {
    this.firedAt = performance.now();
    this.shotFlash = true;
  }

  /** They slashed with the knife: the free hand cuts across, knife in hand. */
  noteKnife(): void {
    if (!this.alive) return;
    this.knifeTime = 0;
    this.knifeFlash = true;
  }

  /** True once per knife slash (to slash in the first-person view of this player too). */
  consumeKnife(): boolean {
    // (Only while it's still going: not one from before we started watching.)
    const slash = this.knifeFlash && this.knifeTime >= 0;
    this.knifeFlash = false;
    return slash;
  }

  /** True once per shot (for the muzzle flash when watching through their eyes). */
  consumeShotFlash(): boolean {
    const flash = this.shotFlash;
    this.shotFlash = false;
    return flash;
  }

  /** Where their eyes are, following crouches and slides (same heights as our own camera). */
  eyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.group.position).setY(this.group.position.y + 1.6 - 0.55 * this.crouchAmount - 0.75 * this.slideAmount);
  }

  /** Where they're looking up / down (radians, smoothed) */
  get lookPitch(): number {
    return this.pitch;
  }

  /** The gun in their hands, and how far they've raised the sights (0..1) */
  get heldGun(): GunKind {
    return this.gunNow;
  }

  get aimAmount(): number {
    return this.adsAmount;
  }

  get sprinting(): boolean {
    return this.gait === 'Run';
  }

  /** How far a carried flag is tipped by their swing (radians, + forward); 0 when not swinging */
  get flagSwing(): number {
    return this.flagSwingNow;
  }

  /** Where their right fist is (world space): a carried flag's pole runs through it. */
  handPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.rightArm[2].localToWorld(out.copy(this.palm));
  }

  get carryingFlag(): boolean {
    return this.carrying;
  }

  get isZombie(): boolean {
    return this.zombie;
  }

  /** Horde: how big this one is, how hard to kill, and its colours (a record is reused for one zombie after another) */
  private setKind(data: Partial<PlayerState>): void {
    if (data.kind === undefined) return;
    this.tough = data.tough ?? 1;
    if (data.kind === this.kind) return;
    this.kind = data.kind;
    // (Its hitboxes grow with it, as the bots' bullets have them: hitscan.ts.)
    this.group.scale.setScalar(ZOMBIE_KINDS[data.kind].size);
    this.repaint();
  }

  /** They're waving, saluting... (not with their hands full) */
  playEmote(kind: EmoteKind): void {
    if (!this.alive || this.zombie || this.carrying || this.down) return;
    this.gesture = emoteOf(kind) ?? null;
    this.gestureTime = 0;
  }

  get emoting(): EmoteKind | null {
    return this.gesture?.kind ?? null;
  }

  /** Whether a hit at height `y` is on their legs (hitModel.ts) */
  hitOnLegs(y: number): boolean {
    return onLegs(y, this.group.position.y, this.stanceNow, this.group.scale.y);
  }

  /** Horde's kind of zombie, if it's one of those */
  get zombieKind(): ZombieKind | null {
    return this.kind;
  }

  setNpc(on: boolean): void {
    this.npc = on;
    if (on) this.tag.hide();
  }

  /** Watching through their eyes: hide their body, name tag and shield bubble from us. */
  setFirstPerson(on: boolean): void {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.model.visible = !on;
    if (on) this.tag.hide();
  }

  /** They're carrying the enemy flag (guns stowed; a "throw" is a swing of the flag). */
  setCarrying(carrying: boolean): void {
    if (carrying === this.carrying) return;
    this.carrying = carrying;
    this.swingAmount = 0;
    this.gunHolder.visible = !carrying && !this.zombie;
  }

  /**
   * The hit that killed them: `from` is where it came from. Shoves the body away (headshots snap
   * the head back); blasts lift the whole body.
   */
  knockback(from: THREE.Vector3, strength: number, head: boolean, blast = false): void {
    const dir = this.group.position.clone().sub(from);
    if (blast && this.ragdoll) {
      this.ragdoll.blast(from, strength);
      return;
    }
    if (this.ragdoll) this.ragdoll.impulse(dir, strength, head);
    else this.pendingHit = { dir, strength: blast ? strength * 0.8 : strength, head };
  }

  /** True once per reload they start (for the sound). */
  /** Reloading right now, as their record says (see consumeReloadStart for the moment it began) */
  get isReloading(): boolean {
    return this.reloading;
  }

  consumeReloadStart(): boolean {
    const started = this.reloadStarted;
    this.reloadStarted = false;
    return started;
  }

  /** Points to test for line of sight: chest and head, in world space. */
  sightPoints(): THREE.Vector3[] {
    const p = this.group.position;
    return [
      new THREE.Vector3(p.x, p.y + this.chestHeight, p.z),
      this.headHit.getWorldPosition(new THREE.Vector3()),
    ];
  }

  get hitboxes(): THREE.Mesh[] {
    return this.alive ? [this.bodyHit, this.headHit] : [];
  }

  /** Cloaked as far as we know (for their footsteps) */
  get cloaked(): boolean {
    return this.cloak && this.alive;
  }

  /**
   * Fade toward a faint shimmer while cloaked: enemies see ~6% of them, teammates a ghost at ~45%.
   * Their gun, name tag and shadow go too (the gun's material is shared, so it's hidden, not faded).
   */
  /** The colours setColor gave each material, which the cloak fades from and back to */
  private readonly baseLook = new Map<THREE.MeshStandardMaterial, { color: THREE.Color; emissive: THREE.Color }>();

  private updateCloak(dt: number): void {
    const on = this.cloaked;
    this.cloakAmount += ((on ? 1 : 0) - this.cloakAmount) * (1 - Math.exp(-8 * dt));
    if (!on && this.cloakAmount < 0.01) this.cloakAmount = 0;
    const amount = Math.round(this.cloakAmount * 50) / 50;
    this.cloakHidden = amount > 0.5 && !this.ally;
    this.gunHolder.visible = !this.carrying && !this.cloakHidden && !this.zombie && !this.gesture;
    const look = amount + (this.ally ? 10 : 0);
    if (look === this.lastCloakLook) return;
    this.lastCloakLook = look;
    const opacity = 1 - amount * (1 - (this.ally ? 0.45 : 0.06));
    const faded = amount > 0;
    // Enemies lose the team colour and glow too, leaving a faint neutral shimmer; teammates keep it.
    const neutral = this.ally ? 0 : amount;
    for (const mat of this.materials) {
      mat.opacity = opacity;
      mat.depthWrite = !faded;
      const base = this.baseLook.get(mat);
      if (base) {
        mat.color.copy(base.color).lerp(CLOAK_COLOR, neutral);
        mat.emissive.copy(base.emissive).multiplyScalar(1 - neutral);
      }
    }
    this.model.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = !faded; });
  }

  /** @param serverNow the server clock (ms), which timed poses are drawn against */
  update(dt: number, serverNow?: number): void {
    this.applyHeadSize();
    this.updateCloak(dt);
    if (serverNow !== undefined && this.buffer.sample(serverNow - RENDER_DELAY, this.sampled) !== 'empty') {
      // The pose for this moment is known: go to it nearly at once (the little ease hides the step
      // when a late snapshot moves the line).
      const s = this.sampled;
      const t = 1 - Math.exp(-30 * dt);
      _at.set(s.x, s.y, s.z);
      this.group.position.lerp(_at, t);
      this.group.rotation.y = angleLerp(this.group.rotation.y, s.yaw, t);
      this.pitch = THREE.MathUtils.lerp(this.pitch, s.pitch, t);
    } else {
      // No times to go by: chase the latest pose.
      const t = 1 - Math.exp(-14 * dt);
      this.group.position.lerp(this.target, t);
      this.group.rotation.y = angleLerp(this.group.rotation.y, this.targetYaw, t);
      this.pitch = THREE.MathUtils.lerp(this.pitch, this.targetPitch, t);
    }

    // A body doesn't change gait: with the mixer frozen a cross-fade would never finish and
    // both clips would end up at full weight.
    if (this.alive) this.updateGait(dt);
    else this.lastPos.copy(this.group.position);
    if (!this.alive) this.velocity.multiplyScalar(this.ragdoll ? 0 : 1);
    // Freeze the pose while falling over, so the body drops stiffly.
    this.mixer.timeScale = this.alive ? 1 : 0;
    for (const { bone: b, animated } of this.posed) b.quaternion.copy(animated);
    this.mixer.update(dt);
    for (const { bone: b, animated } of this.posed) animated.copy(b.quaternion);
    this.turnSideOn(dt);
    // Lean the upper body to match where they're aiming (applied after the animation).
    this.bend(this.spine, -this.pitch * SPINE_PITCH);
    this.applyStance(dt);
    this.applyAim(dt);
    this.closeHands();

    // Died while we were watching: the body goes limp as a ragdoll, starting from this pose.
    if (!this.alive && !this.ragdoll && this.fall < 1) {
      this.group.rotation.x = 0;
      this.group.rotation.z = 0;
      this.model.position.y = 0;
      this.group.updateMatrixWorld(true);
      this.ragdoll = new Ragdoll(this.ragdollBones, this.velocity);
      if (this.pendingHit) this.ragdoll.impulse(this.pendingHit.dir, this.pendingHit.strength, this.pendingHit.head);
      this.pendingHit = null;
    }
    if (this.ragdoll) {
      this.fall = 1;
      this.group.updateMatrixWorld(true);
      this.ragdoll.update(dt);
    } else {
    this.fall = THREE.MathUtils.clamp(this.fall + (this.alive ? -dt * 4 : dt * 2.2), 0, 1);
    if (this.fall > 0) {
      // Knees give first, then the body tips over and rolls a little to one side.
      const f = this.fall;
      const buckle = Math.min(1, f * 2.5);
      for (const thigh of this.thighs) this.bend(thigh, -buckle * 0.9);
      for (const shin of this.shins) this.bend(shin, buckle * 1.4);
      this.bend(this.spine, buckle * 0.5);
      this.bend(this.head, buckle * 0.6);
      const tip = Math.max(0, (f - 0.15) / 0.85);
      const eased = 1 - (1 - tip) ** 3;
      this.group.rotation.x = (-Math.PI / 2) * eased;
      this.group.rotation.z = this.fallRoll * eased;
      // Sink a touch so the slumped body meets the floor.
      this.model.position.y = -0.25 * buckle * (1 - eased) - 0.05 * eased;
    } else {
      // Back on their feet (a respawn snaps `fall` straight to 0, so undo the whole tilt here).
      this.group.rotation.x = 0;
      this.group.rotation.z = 0;
      this.model.position.y = 0;
    }
    }
    this.tag.update(this.alive && !this.occluded && !this.firstPerson && !this.cloakHidden && !this.npc && !this.down);
    if (this.firstPerson) this.shield.visible = false;
  }

  /**
   * The head as big as the mode makes it. Its hitbox rides on the head bone, so it grows too, from the
   * neck up (as the bots' bullets have it: hitscan.ts).
   */
  private applyHeadSize(): void {
    if (this.headSized === headSize) return;
    this.headSized = headSize;
    this.head.scale.setScalar(this.headRest * headSize);
  }

  /** Blend the crouch / slide pose and shrink the hitbox, name tag and shield to match. */
  private applyStance(dt: number): void {
    const ease = 1 - Math.exp(-12 * dt);
    const crouch = this.alive && this.stanceNow === 'crouch' && !this.down ? 1 : 0;
    const down = this.alive && this.down;
    // On the floor they sit slumped back, legs out: a slide that isn't going anywhere, head down.
    const slide = this.alive && this.stanceNow === 'slide' || down ? 1 : 0;
    this.crouchAmount += (crouch - this.crouchAmount) * ease;
    this.slideAmount += (slide - this.slideAmount) * ease;
    const c = this.crouchAmount;
    const sl = this.slideAmount;

    if (c > 0.001 || sl > 0.001) {
      for (const thigh of this.thighs) this.bend(thigh, -(c * CROUCH_POSE.thigh + sl * SLIDE_POSE.thigh));
      for (const shin of this.shins) this.bend(shin, c * CROUCH_POSE.knee + sl * SLIDE_POSE.knee);
      this.bend(this.spine, c * CROUCH_POSE.lean + sl * SLIDE_POSE.lean);
      this.plantFeet();
    }

    const body = 1 - (1 - CROUCH_BODY) * c - (1 - SLIDE_BODY) * sl;
    this.bodyHit.scale.y = body;
    this.bodyHit.position.y = 0.75 * body;
    this.tag.sprite.position.y = 2.15 + TAG_LIFT * (this.headSized - 1) - 0.6 * c - 0.95 * sl;
    this.shield.scale.y = 1.05 * body;
    this.shield.position.y = 0.95 * body;
  }

  /**
   * Stand side-on to hold a long gun: the back turns, a share at each bone, and the neck and head turn
   * back so they still face forward.
   */
  private turnSideOn(dt: number): void {
    const pistol = this.gunNow === 'deagle';
    const lerp = THREE.MathUtils.lerp;
    if (this.alive) {
      const target = this.carrying || this.zombie ? 0
        : pistol ? BLADE.pistol : lerp(BLADE.carry, BLADE.long, this.readyAmount);
      this.bladeNow += (target - this.bladeNow) * (1 - Math.exp(-14 * dt));
    }
    if (this.bladeNow < 0.001) return;
    for (const b of this.back) this.bend(b, -this.bladeNow / this.back.length, MODEL_UP);
    this.bend(this.neck, this.bladeNow * 0.4, MODEL_UP);
    this.bend(this.head, this.bladeNow * 0.6, MODEL_UP);
  }

  /**
   * Hold what they're holding. The head takes the rest of the look pitch; then the gun is placed (aimed
   * where they're looking, or carried across the chest) and both arms are solved to put the hands on it.
   */
  private applyAim(dt: number): void {
    const sinceShot = performance.now() - this.firedAt;
    const shooting = sinceShot < SHOOT_HOLD_MS;
    const ready = !this.alive ? this.readyAmount
      : this.down ? 0
        : this.carrying || this.zombie || this.knifeTime >= 0 ? 1
        : this.aiming || shooting || (this.gait !== 'Run' && this.slideAmount < 0.5) ? 1 : 0;
    // Snap up fast for a strike or a shot (the first bullets shouldn't leave from the hip), ease otherwise.
    const speed = this.carrying || shooting ? 16 : READY_SPEED;
    this.readyAmount += (ready - this.readyAmount) * (1 - Math.exp(-speed * dt));
    this.adsAmount += ((this.aiming && this.alive ? 1 : 0) - this.adsAmount) * (1 - Math.exp(-ADS_SPEED * dt));
    // Crouching leans the back forward: the head stays level.
    this.bend(this.head, -this.pitch * HEAD_PITCH - this.crouchAmount * CROUCH_POSE.lean);
    if (this.adsAmount > 0.001 && this.gunNow !== 'deagle') {
      this.bend(this.neck, CHEEK.nod * this.adsAmount);
      this.bend(this.head, -CHEEK.nod * 0.5 * this.adsAmount);
      this.bend(this.head, -CHEEK.roll * this.adsAmount, MODEL_BACK);
    }
    this.flagSwingNow = 0;
    if (this.knifeTime >= 0) this.knifeTime = this.knifeTime + dt > KNIFE_LEN || !this.alive || this.carrying ? -1 : this.knifeTime + dt;
    // The body has gone limp: the ragdoll poses the arms.
    if (this.ragdoll) {
      this.showKnife(false);
      return;
    }
    const w = this.readyAmount;

    for (let i = 0; i < this.arms.length; i++) this.armAnim[i]!.copy(this.arms[i]!.quaternion);
    this.group.updateMatrixWorld(true);

    if (this.reloading) this.reloadTime += dt;
    const reloadPhase = this.reloading ? Math.min(1, this.reloadTime / GUNS[this.gunNow].reloadTime) : 0;
    // Switch: a quick dip as the new gun comes up.
    if (this.switchTime >= 0) this.switchTime = this.switchTime + dt > SWITCH_LEN ? -1 : this.switchTime + dt;
    const switchDip = this.switchTime >= 0 ? Math.sin((this.switchTime / SWITCH_LEN) * Math.PI) : 0;
    // Throw: the free hand swings up behind the head and snaps forward.
    if (this.throwTime >= 0) this.throwTime = this.throwTime + dt > THROW_LEN ? -1 : this.throwTime + dt;
    const throwPhase = this.throwTime >= 0 ? this.throwTime / THROW_LEN : -1;

    // Aim frame: where they're looking (the model faces -Z at yaw 0).
    const yaw = this.group.rotation.y;
    const cp = Math.cos(this.pitch);
    _dir.set(-Math.sin(yaw) * cp, Math.sin(this.pitch), -Math.cos(yaw) * cp);
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _up.crossVectors(_right, _dir).normalize();

    if (this.gesture) {
      this.gestureTime += dt;
      // Anything else they do ends it.
      const busy = this.gestureTime >= this.gesture.length || !this.alive || this.down || this.carrying || this.aiming || shooting || this.reloading
        || this.knifeTime >= 0 || this.throwTime >= 0 || this.stanceNow === 'slide' || Math.hypot(this.velocity.x, this.velocity.z) > EMOTE_MAX_SPEED;
      if (busy) this.gesture = null;
      else {
        this.showKnife(false);
        this.gesturing(this.gesture);
        return;
      }
    }
    if (this.carrying) {
      // The flag is in the right hand: that arm holds and swings it, the left keeps its animation.
      this.swingFlag(throwPhase, w, dt);
      this.blendArms(3, w);
      return;
    }
    if (this.zombie) {
      this.reachOut();
      this.blendArms(6, w);
      this.showKnife(false);
      return;
    }

    const hold = GUN_HOLD[this.gunNow];
    const size = heldScale(this.gunNow);
    this.placeGun(hold.butt, hold.right.at, hold.sight, size, w, shooting ? Math.exp(-sinceShot / KICK.ms) : 0);
    // Reloading tips the gun up and rolls it over so the magazine faces the free hand; switching dips it.
    const tipped = smooth(reloadPhase, 0, 0.12) * (1 - smooth(reloadPhase, 0.88, 1));
    if (tipped > 0 || switchDip > 0) {
      _tmp.copy(hold.right.at).multiplyScalar(size);
      _gunAt.add(_offset.copy(_tmp).applyQuaternion(_gunQuat));
      _gunQuat.premultiply(_q.setFromAxisAngle(_dir, 0.35 * tipped)).premultiply(_q.setFromAxisAngle(_right, 0.3 * tipped - 0.7 * switchDip));
      // (About the grip, so the right hand stays put.)
      _gunAt.sub(_offset.copy(_tmp).applyQuaternion(_gunQuat));
    }

    for (let i = 0; i < this.arms.length; i++) this.arms[i]!.quaternion.copy(this.armRest[i]!);
    this.rightArm[0].updateMatrixWorld(true);
    this.leftArm[0].updateMatrixWorld(true);

    this.wristOn(hold.right, size, _handAt, _handQuat);
    _pole.copy(_right).multiplyScalar(THREE.MathUtils.lerp(0.45, 1.1, this.adsAmount)).addScaledVector(WORLD_UP, -1);
    this.poseArm(0, _handAt, _handQuat, _pole, 1);

    // The left hand holds the gun too, unless it has something else to do.
    this.wristOn(hold.left, size, _support, _supportQuat);
    let onGun = 1;
    if (reloadPhase > 0 && reloadPhase < 1) {
      // Off to the pouch on the belt for a magazine (or a round), up to the gun with it, and back for the next
      const trips = reloadPhase * (hold.loads + 0.5);
      const loading = trips >= hold.loads ? 1 : Math.abs(Math.cos(trips * Math.PI));
      const back = smooth(trips, hold.loads + 0.15, hold.loads + 0.5);
      this.wristOn(hold.mag, size, _handAt, _q);
      _supportQuat.slerp(_q, Math.min(1, reloadPhase / 0.1) * (1 - back));
      this.hips.getWorldPosition(_tmp).addScaledVector(_right, -0.24).addScaledVector(WORLD_UP, 0.12).addScaledVector(_fwd.set(_right.z, 0, -_right.x), 0.12);
      _tmp.lerp(_handAt, loading);
      _support.lerp(_tmp, smooth(reloadPhase, 0, 0.08) * (1 - back));
      onGun = THREE.MathUtils.lerp(0.45 + 0.55 * loading, 1, back);
    }
    if (throwPhase >= 0) {
      // Wind up behind the head, then whip forward and down.
      const wind = Math.min(1, throwPhase / 0.4);
      const release = Math.max(0, (throwPhase - 0.4) / 0.6);
      this.head.getWorldPosition(_tmp);
      const back = _tmp.clone().addScaledVector(_dir, -0.25).addScaledVector(WORLD_UP, 0.35).addScaledVector(_right, -0.2);
      const fwd = _tmp.clone().addScaledVector(_dir, 0.7).addScaledVector(WORLD_UP, -0.1).addScaledVector(_right, -0.15);
      const target = release > 0 ? back.lerp(fwd, 1 - (1 - release) ** 2) : _support.clone().lerp(back, wind);
      _support.copy(target);
      onGun = 0;
    }
    const knifePhase = this.knifeTime >= 0 ? this.knifeTime / KNIFE_LEN : -1;
    if (knifePhase >= 0) {
      // The free hand comes up on the left, then cuts across in front and down to the right.
      this.head.getWorldPosition(_tmp);
      const cut = knifePhase < 0.3 ? 0 : Math.min(1, (knifePhase - 0.3) / 0.4);
      const ready = _tmp.clone().addScaledVector(_dir, 0.3).addScaledVector(WORLD_UP, 0.05).addScaledVector(_right, -0.35);
      const through = _tmp.clone().addScaledVector(_dir, 0.6).addScaledVector(WORLD_UP, -0.3).addScaledVector(_right, 0.2);
      const at = ready.lerp(through, 1 - (1 - cut) ** 2);
      // In from the support grip, and back to it at the end.
      const blend = Math.min(1, knifePhase / 0.2, (1 - knifePhase) / 0.15);
      _support.lerp(at, blend);
      onGun = 1 - blend;
    }
    this.leftOnGun += (onGun - this.leftOnGun) * (1 - Math.exp(-20 * dt));
    _pole.copy(_right).multiplyScalar(-0.45).addScaledVector(WORLD_UP, -1);
    this.poseArm(3, _support, _supportQuat, _pole, this.leftOnGun);
    this.showKnife(knifePhase >= 0);
  }

  /**
   * Where the gun goes (into _gunAt, _gunQuat: its model's origin and turn), from the aim frame applyAim
   * just set. `aimed` 0..1 is from carried to aimed; `kick` 0..1 is how fresh the last shot is.
   */
  private placeGun(butt: THREE.Vector3 | null, grip: THREE.Vector3, sight: number, size: number, aimed: number, kick: number): void {
    const a = this.adsAmount;
    // x = forward × up, i.e. to their right; the guns point along -Z
    _basis.makeBasis(_right, _up, _offset.copy(_dir).negate());
    _gunQuat.setFromRotationMatrix(_basis);
    if (kick > 0.01) _gunQuat.premultiply(_q.setFromAxisAngle(_right, KICK.up * kick));

    this.rightArm[0].getWorldPosition(_tmp);
    this.leftArm[0].getWorldPosition(_mid).add(_tmp).multiplyScalar(0.5);
    // The part of the gun we place: the butt in the shoulder, or a pistol's grip out in front
    const held = butt ?? grip;
    if (butt) _anchor.copy(_tmp).addScaledVector(_dir, SHOULDER_POCKET.forward).addScaledVector(_up, SHOULDER_POCKET.up).addScaledVector(_right, SHOULDER_POCKET.right);
    else _anchor.copy(_mid).addScaledVector(_dir, PISTOL_READY.forward).addScaledVector(_up, PISTOL_READY.up).addScaledVector(_right, PISTOL_READY.right);
    if (a > 0.001) {
      // Up to the eye: the sights on the eye's line, and as far forward as it was (a pistol goes further out).
      this.head.getWorldPosition(_gunAt).addScaledVector(WORLD_UP, EYE_UP * this.headSized).addScaledVector(_dir, EYE_FORWARD * this.headSized)
        .addScaledVector(_right, butt ? SIGHT_RIGHT * this.headSized : 0).addScaledVector(_up, (held.y - sight) * size);
      const forward = butt ? _offset.copy(_anchor).sub(_gunAt).dot(_dir) + CHEEK_FORWARD : _offset.copy(_mid).sub(_gunAt).dot(_dir) + PISTOL_ADS;
      _gunAt.addScaledVector(_dir, forward);
      _anchor.lerp(_gunAt, a);
    }
    _gunAt.copy(_anchor).addScaledVector(_dir, -KICK.back * kick).sub(_offset.copy(held).multiplyScalar(size).applyQuaternion(_gunQuat));
    if (aimed > 0.999) return;

    // Carried: relative to the shoulders, which way they face (not where they look), swaying with the stride
    const { at, point } = butt ? CARRY.long : CARRY.pistol;
    const run = this.actions.Run;
    const stride = (run.time / run.getClip().duration) * Math.PI * 2;
    const sway = this.gait === 'Run' ? 1 : 0;
    _fwd.set(_right.z, 0, -_right.x);
    _carryAt.copy(_mid).addScaledVector(_fwd, at.forward).addScaledVector(WORLD_UP, at.up + Math.sin(stride * 2) * 0.012 * sway)
      .addScaledVector(_right, at.right + Math.sin(stride) * 0.025 * sway);
    _offset.copy(_fwd).multiplyScalar(-point.forward).addScaledVector(WORLD_UP, -point.up - Math.sin(stride) * 0.06 * sway).addScaledVector(_right, -point.right).normalize();
    _tmp.crossVectors(WORLD_UP, _offset).normalize();
    _basis.makeBasis(_tmp, _pole.crossVectors(_offset, _tmp), _offset);
    _carryQuat.setFromRotationMatrix(_basis);
    _carryAt.sub(_offset.copy(grip).multiplyScalar(size).applyQuaternion(_carryQuat));
    _gunAt.lerp(_carryAt, 1 - aimed);
    _gunQuat.slerp(_carryQuat, 1 - aimed);
  }

  /** The hand bone's place and turn (world) for a hold on the gun where placeGun has put it */
  private wristOn(hold: HandHold, size: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
    turn.copy(_gunQuat).multiply(hold.turn);
    at.copy(hold.at).multiplyScalar(size).applyQuaternion(_gunQuat).add(_gunAt).sub(_offset.copy(hold.palm).applyQuaternion(turn));
  }

  /**
   * Bring a hand to `wrist` and turn it to `turn` (`amount` 0..1 of the way from in line with the forearm).
   * @param first the arm's first bone in `arms`: 0 the right arm, 3 the left
   */
  private poseArm(first: 0 | 3, wrist: THREE.Vector3, turn: THREE.Quaternion, pole: THREE.Vector3, amount: number): void {
    const [upper, fore, hand] = first === 0 ? this.rightArm : this.leftArm;
    reach(upper, fore, hand, wrist, pole);
    hand.getWorldQuaternion(_foreQuat).slerp(turn, amount);
    // Share the wrist's twist with the forearm, as real ones do, or the cuff wrings like a rag.
    fore.getWorldQuaternion(_q).invert().multiply(_foreQuat).multiply(_wristRest.copy(this.armRest[first + 2]!).invert());
    _tmp.copy(hand.position).normalize();
    let twist = 2 * Math.atan2(_tmp.x * _q.x + _tmp.y * _q.y + _tmp.z * _q.z, _q.w);
    if (twist > Math.PI) twist -= Math.PI * 2;
    else if (twist < -Math.PI) twist += Math.PI * 2;
    fore.rotateOnAxis(_tmp, twist * 0.6);
    fore.updateMatrixWorld(true);
    setWorldQuaternion(hand, _foreQuat);
  }

  /**
   * The knife in the free hand while slashing: out of the fist, pointing forward and the way the cut
   * goes (so it reads from any side, not just end-on). Uses the aim frame applyAim just set.
   */
  private showKnife(on: boolean): void {
    if (!on || this.firstPerson || this.cloakHidden) {
      if (this.knifeMesh) this.knifeMesh.visible = false;
      return;
    }
    if (!this.knifeMesh) {
      this.knifeMesh = buildKnifeModel();
      this.scene.add(this.knifeMesh);
    }
    const knife = this.knifeMesh;
    this.group.updateMatrixWorld(true);
    this.leftArm[2].getWorldPosition(_handAt);
    _bladeDir.copy(_dir).multiplyScalar(0.6).addScaledVector(_right, 0.7).addScaledVector(_up, 0.25).normalize();
    knife.position.copy(_handAt).addScaledVector(_dir, 0.05).addScaledVector(_bladeDir, 0.03);
    knife.quaternion.setFromUnitVectors(UP_Y, _bladeDir);
    knife.visible = true;
  }

  /**
   * A zombie's arms: both reaching out in front at chest height, swaying a little. A swipe of the claws
   * (a "knife" slash, to everyone else) brings the right hand down across from high on the right.
   * Uses the aim frame applyAim just set.
   */
  private reachOut(): void {
    const t = performance.now() / 1000;
    const phase = this.knifeTime >= 0 ? this.knifeTime / KNIFE_LEN : -1;
    // Level forward: zombies reach ahead, not where they look.
    _fwd.set(_right.z, 0, -_right.x);
    this.head.getWorldPosition(_anchor);
    const size = this.group.scale.x;
    for (const side of [1, -1] as const) {
      const arm = side > 0 ? this.rightArm : this.leftArm;
      const sway = Math.sin(t * 2.3 + this.swayPhase + (side > 0 ? 0 : 1.7)) * 0.05;
      _handAt.copy(_anchor)
        .addScaledVector(_fwd, (ZOMBIE_REACH.forward + sway * 0.5) * size)
        .addScaledVector(WORLD_UP, (-ZOMBIE_REACH.down + sway) * size)
        .addScaledVector(_right, ZOMBIE_REACH.out * side * size);
      if (phase >= 0 && side > 0) {
        // Raised high and wide, then raked down and across.
        const rake = phase < 0.3 ? 0 : Math.min(1, (phase - 0.3) / 0.4);
        const up = _tmp.copy(_anchor).addScaledVector(_fwd, 0.3 * size).addScaledVector(WORLD_UP, 0.15 * size).addScaledVector(_right, 0.4 * size);
        const down = _gunAt.copy(_anchor).addScaledVector(_fwd, 0.65 * size).addScaledVector(WORLD_UP, -0.5 * size).addScaledVector(_right, -0.15 * size);
        const swipe = up.lerp(down, 1 - (1 - rake) ** 2);
        // In from the reach, and back to it at the end.
        const blend = Math.min(1, phase / 0.2, (1 - phase) / 0.15);
        _handAt.lerp(swipe, blend);
      }
      _pole.copy(_right).multiplyScalar(0.7 * side).addScaledVector(WORLD_UP, -1);
      reach(arm[0], arm[1], arm[2], _handAt, _pole);
    }
  }

  /** The arms of an emote: hands sent to where it wants them, in from the animation's pose and back to it. */
  private gesturing(emote: EmoteDef): void {
    const t = this.gestureTime;
    const { right, left } = handsFor(emote.kind, t, this.pitch);
    const size = this.group.scale.x;
    _fwd.set(_right.z, 0, -_right.x);
    this.head.getWorldPosition(_anchor);
    for (const [side, to, arm] of [[1, right, this.rightArm], [-1, left, this.leftArm]] as const) {
      if (!to) continue;
      _handAt.copy(_anchor).addScaledVector(_fwd, to.forward * size).addScaledVector(WORLD_UP, to.up * size).addScaledVector(_right, to.out * side * size);
      // Elbows out to the side (and a little down).
      _pole.copy(_right).multiplyScalar(side).addScaledVector(WORLD_UP, -0.5);
      reach(arm[0], arm[1], arm[2], _handAt, _pole);
      if (to.fingers && to.palm) {
        // The hand bone's Y runs to the fingertips, and the palm faces its -Z.
        const dir = (d: typeof to.fingers, v: THREE.Vector3) => v.set(0, 0, 0).addScaledVector(_fwd, d.forward).addScaledVector(WORLD_UP, d.up).addScaledVector(_right, d.out * side);
        const y = dir(to.fingers, _tmp).normalize();
        const z = dir(to.palm, _offset).negate().addScaledVector(y, -_offset.dot(y)).normalize();
        setWorldQuaternion(arm[2], _q.setFromRotationMatrix(_basis.makeBasis(_pole.crossVectors(y, z), y, z)));
      }
    }
    this.blendArms(this.arms.length, Math.min(1, t / 0.18, (emote.length - t) / 0.2));
  }

  /** The fingers round what each hand holds: the gun, the flag's pole (right hand only), or nothing (a zombie's claws). */
  private closeHands(): void {
    if (this.gesture) {
      // An open hand, but for pointing (the index finger out).
      const point = this.gesture.kind === 'point';
      this.curlFingers(0, OPEN, point ? FIST : OPEN, 1);
      this.curlFingers(1, OPEN, OPEN, 1);
      return;
    }
    if (this.zombie || this.carrying) {
      this.curlFingers(0, FIST, FIST, this.zombie ? 0.45 : 1);
      this.curlFingers(1, FIST, FIST, this.zombie ? 0.45 : 0);
      return;
    }
    const { right, left } = GUN_HOLD[this.gunNow];
    this.curlFingers(0, right.index, right.fingers, 1);
    // The left lets go when they die; the knife is held in a fist.
    if (this.knifeTime >= 0) this.curlFingers(1, FIST, FIST, 1);
    else this.curlFingers(1, left.index, left.fingers, this.alive ? 0.4 + 0.6 * this.leftOnGun : 0.3);
  }

  /** Close hand 0 (right) or 1 (left), `amount` 0..1 of the way to the angles given. */
  private curlFingers(hand: number, index: Curl, others: Curl, amount: number): void {
    for (const { bone: b, rest, axis, finger, joint } of this.fists[hand]!) {
      const angle = finger === 4 ? THUMB_CURL[joint]! : (finger === 0 ? index : others)[joint]!;
      b.quaternion.copy(rest).multiply(_q.setFromAxisAngle(axis, angle * amount));
    }
  }

  /** Blend the first `count` arm bones (right arm, then left) from the animation's pose to the one just set, by `w`. */
  private blendArms(count: number, w: number): void {
    if (w >= 0.999) return;
    for (let i = 0; i < count; i++) {
      const b = this.arms[i]!;
      // (Not slerpQuaternions(anim, b.quaternion, w): that copies `anim` over b.quaternion before reading it.)
      _q.copy(b.quaternion);
      b.quaternion.copy(this.armAnim[i]!).slerp(_q, w);
    }
  }

  /**
   * The carried flag: held upright out in front, the fist round the pole. A swing winds the hand up
   * over the shoulder (flag tipped back), then chops forward and down (flag swung through to past
   * level), like a club, and eases back to the carry.
   */
  private swingFlag(phase: number, w: number, dt: number): void {
    this.swingAmount += ((phase >= 0 ? 1 : 0) - this.swingAmount) * (1 - Math.exp(-16 * dt));
    const s = this.swingAmount;
    // After the strike (phase < 0) the arm eases back from the follow-through as `s` fades.
    if (phase < 0) phase = 1;
    const wind = Math.min(1, phase / 0.35);
    const release = Math.max(0, (phase - 0.35) / 0.65);
    const strike = 1 - (1 - release) ** 2;
    const tip = (release > 0 ? THREE.MathUtils.lerp(-FLAG_WIND, FLAG_STRIKE, strike) : -FLAG_WIND * wind) * s;
    this.flagSwingNow = tip * w;

    // Level forward (the flag ignores the look pitch), and where the fist goes.
    _fwd.set(_right.z, 0, -_right.x);
    this.rightArm[0].getWorldPosition(_grip)
      .addScaledVector(_fwd, FLAG_CARRY.forward).addScaledVector(WORLD_UP, FLAG_CARRY.up).addScaledVector(_right, FLAG_CARRY.right);
    if (s > 0.001) {
      this.head.getWorldPosition(_tmp);
      const back = _tmp.clone().addScaledVector(_fwd, -0.15).addScaledVector(WORLD_UP, 0.3).addScaledVector(_right, 0.3);
      const fwd = _tmp.clone().addScaledVector(_fwd, 0.65).addScaledVector(WORLD_UP, -0.45).addScaledVector(_right, 0.12);
      const swung = release > 0 ? back.lerp(fwd, strike) : _grip.clone().lerp(back, wind);
      _grip.lerp(swung, s);
    }

    // The fist holds the pole as it would a gun pointing up the pole: along it, leaning forward with the flag.
    const lean = CARRIED_LEAN + this.flagSwingNow;
    _gunAt.copy(WORLD_UP).multiplyScalar(Math.cos(lean)).addScaledVector(_fwd, Math.sin(lean));
    _support.copy(WORLD_UP).multiplyScalar(Math.sin(lean)).addScaledVector(_fwd, -Math.cos(lean));
    _basis.makeBasis(_offset.crossVectors(_support, _gunAt), _support, _gunAt);
    _handQuat.setFromRotationMatrix(_basis).multiply(POLE_IN_HAND_INV);

    const hand = this.rightArm[2];
    _handAt.copy(_grip).sub(_offset.copy(PALM).applyQuaternion(_handQuat));
    _pole.copy(_right).multiplyScalar(0.8).addScaledVector(WORLD_UP, -1);
    reach(this.rightArm[0], this.rightArm[1], hand, _handAt, _pole);
    setWorldQuaternion(hand, _handQuat);
  }

  /**
   * Turn a bone about the body's left-right axis, whatever way the rig's bone axes point:
   * + tips a leg's far end back and the spine and head forward. (Or about another of the body's axes.)
   */
  private bend(b: THREE.Object3D, angle: number, about = MODEL_LEFT): void {
    this.model.getWorldQuaternion(_q);
    _tmp.copy(about).applyQuaternion(_q);
    b.getWorldQuaternion(_q);
    b.rotateOnAxis(_tmp.applyQuaternion(_q.invert()), angle);
  }

  /** Lower the body so the lowest foot is back at standing height after the legs were bent. */
  private plantFeet(): void {
    const parent = this.hips.parent;
    if (!parent) return;
    this.model.updateMatrixWorld(true);
    let lowest = Infinity;
    for (const f of this.feet) lowest = Math.min(lowest, f.getWorldPosition(_foot).y);
    const lift = lowest - this.group.position.y - FOOT_REST * this.group.scale.y;
    if (lift <= 0) return;
    // World down in the parent's space (the animation sets the position afresh every frame).
    parent.getWorldQuaternion(_q).invert();
    const scale = parent.getWorldScale(_foot).x;
    this.hips.position.addScaledVector(_foot.set(0, -1, 0).applyQuaternion(_q), lift / scale);
  }

  /** Pick Idle / Walk / Run from how fast the avatar is actually moving. */
  private updateGait(dt: number): void {
    const moved = _moved.copy(this.group.position).sub(this.lastPos);
    this.lastPos.copy(this.group.position);
    moved.y = 0;
    const instant = dt > 0 ? moved.length() / dt : 0;
    if (dt > 0) this.velocity.lerp(_tmp.copy(moved).divideScalar(dt), 1 - Math.exp(-10 * dt));
    this.speed += (instant - this.speed) * (1 - Math.exp(-10 * dt));

    const next: Gait = this.speed < WALK_FROM ? 'Idle' : this.speed < RUN_FROM ? 'Walk' : 'Run';
    if (next !== this.gait) {
      const from = this.actions[this.gait];
      const to = this.actions[next];
      to.reset().play();
      from.crossFadeTo(to, FADE, false);
      this.gait = next;
    }

    // Play walk/run backwards when moving away from where they face.
    const yaw = this.group.rotation.y;
    const forward = -Math.sin(yaw) * moved.x - Math.cos(yaw) * moved.z;
    const direction = forward < -1e-4 ? -1 : 1;
    this.actions.Walk.timeScale = direction;
    this.actions.Run.timeScale = direction;
  }

  /** The gun finish they have, for whoever looks through their eyes */
  get finish(): FinishId {
    return this.look.finish;
  }

  /** Dress as `key` says (see looks.ts) */
  setLook(key: string | undefined): void {
    if (this.wear(key)) this.repaint();
  }

  private wear(key: string | undefined): boolean {
    const look = parseLook(key);
    if (lookKey(look) === this.lookNow) return false;
    const regun = look.finish !== this.look.finish;
    this.look = look;
    this.lookNow = lookKey(look);
    // (While it's being built, there's no gun yet.)
    if (regun && this.gunModels.size) {
      for (const m of this.gunModels.values()) m.removeFromParent();
      this.gunModels.clear();
      this.setGun(this.gunNow);
    }
    return true;
  }

  /** Sets up one of this body's own materials: ready to fade, with a rim of light, painted by setColor */
  private prepare(mat: THREE.MeshStandardMaterial): void {
    // Always on the transparent path (drawn solid at opacity 1): three.js compiles opaque
    // materials to ignore opacity, so switching for the cloak would need a shader recompile.
    // It costs next to nothing: the materials are single-sided (no back/front double pass) and
    // keep writing depth, so it's the same draw calls, just drawn after the opaque scene.
    mat.transparent = true;
    mat.userData.baseColor = mat.color.clone();
    // The rim fades with the rest of them when cloaked: it's part of the colour the opacity scales.
    gameFx.add(mat, mat.name === 'Skin' ? { subsurface: 'skin', rim: 0.3 } : mat.name === 'Visor' ? {} : { rim: 0.45 });
    this.materials.push(mat);
  }

  /**
   * Into another body, or back into the soldier's (null). Each is made on first need, on the same bones. One
   * that's still loading is put on (and painted) when it's here: until then they stay the soldier.
   */
  private dressAs(body: BodyRef | null): void {
    this.unwait?.();
    this.unwait = null;
    if (body && !modelParts(body.file, body.id)) {
      this.unwait = whenModels(body.file, () => this.repaint());
      body = null;
    }
    const key = body ? `${body.file}/${body.id}` : '';
    if (key === this.bodyNow) return;
    this.bodyNow = key;
    let worn = body ? this.otherBodies.get(key) : this.ownBody;
    if (!worn) {
      worn = hangBody(body!, this.ownBody[0]!, this.model);
      for (const mesh of worn) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (body!.file === 'zombies') mat.userData.zombie = true;
        if (mat.name === 'Helmet') mat.userData.helmet = true;
        this.prepare(mat);
        if (mat.name === 'Uniform' && body!.file === 'bodies') this.uniform.push({ mesh, plain: mesh.geometry, metres: true });
      }
      this.otherBodies.set(key, worn);
    }
    for (const mesh of [this.ownBody, ...this.otherBodies.values()].flat()) mesh.visible = worn.includes(mesh);
    // Silhouettes through walls are copies of the body: made again from this one when next needed.
    for (const mesh of [...this.xray, ...this.scanXray]) mesh.removeFromParent();
    this.xray = [];
    this.scanXray = [];
    this.occluded = this.scanned = false;
    for (const mat of [this.xrayMaterial, this.gunXrayMaterial, this.scanMaterial]) mat?.dispose();
    this.xrayMaterial = this.gunXrayMaterial = this.scanMaterial = null;
    this.buildGunXray();
  }

  /** The palette changed (see palette.ts): the same colour, painted again */
  repaint(): void {
    const color = this.colorNow;
    this.colorNow = undefined;
    this.setColor(color, this.teamNow);
  }

  private setColor(color: string | undefined, team?: Team): void {
    if (!color) return;
    if (color === this.colorNow && team === this.teamNow) return;
    this.colorNow = color;
    this.teamNow = team;
    const lean = this.kind && ZOMBIE_KINDS[this.kind].tint;
    const kindTint = lean ? new THREE.Color(lean) : null;
    // (Whose colour it is goes by the record's; what's painted, by our palette.)
    const shown = shownColor(color);
    this.xrayMaterial?.uniforms.color?.value.set(shown);
    const onTeam = !!(team ?? teamOfColor(color));
    const tint = new THREE.Color(shown);
    this.zombie = color.toLowerCase() === ZOMBIE_COLOR;
    this.dressAs(this.zombie ? zombieBody(this.kind) : playerBody(this.look.body));
    this.gunHolder.visible = !this.carrying && !this.cloakHidden && !this.zombie && !this.gesture;
    // Zombies have had their clothes ruined.
    const { pattern, helmet } = this.zombie ? STANDARD_LOOK : this.look;
    for (const { mesh, plain, metres } of this.uniform) {
      mesh.geometry = patterned(plain, pattern, metres);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const colored = mesh.geometry.hasAttribute('color');
      if (mat.vertexColors === colored) continue;
      mat.vertexColors = colored;
      mat.needsUpdate = true;
    }
    const helmetColor = HELMETS.find((h) => h.id === helmet)?.color ?? null;
    for (const mat of this.materials) {
      const base = mat.userData.baseColor as THREE.Color;
      if (mat.userData.helmet) {
        if (helmetColor === null) mat.color.copy(base);
        else mat.color.setHex(helmetColor);
      }
      if (mat.userData.zombie && mat.name !== 'Visor') {
        // (A zombie's own body has its colours in it: only lean them toward its kind's.)
        mat.color.copy(base);
        // (At full brightness: a dark tint would only dim them. Boots, belts and bones stay as they are.)
        if (kindTint && mat.name !== 'Gear') mat.color.lerp(_color.copy(kindTint).multiplyScalar(1 / Math.max(kindTint.r, kindTint.g, kindTint.b)), 0.6);
        mat.emissive.copy(tint).multiplyScalar(mat.name === 'Uniform' ? 0.05 : 0);
      } else if (this.zombie) {
        if (mat.name === 'Visor') {
          mat.color.copy(ZOMBIE_EYES);
          mat.emissive.copy(ZOMBIE_EYES).multiplyScalar(1.4);
        } else if (mat.name === 'Uniform') {
          mat.color.copy(base).multiply(ZOMBIE_RAGS);
          if (kindTint) mat.color.lerp(kindTint, 0.65);
          mat.emissive.copy(tint).multiplyScalar(0.05);
        } else if (mat.name === 'Skin') {
          mat.color.copy(base).multiply(ZOMBIE_SKIN);
          if (kindTint) mat.color.lerp(kindTint, 0.5);
        }
      } else if (mat.name === 'Skin') {
        mat.color.copy(base);
      } else if (mat.name === 'Visor') {
        // Visor in full colour; in team modes it glows too.
        mat.color.copy(tint);
        mat.emissive.copy(tint).multiplyScalar(onTeam ? TEAM_VISOR_GLOW : 0);
      } else if (mat.name === 'Uniform') {
        mat.color.copy(mat.userData.baseColor as THREE.Color).multiply(_color.setRGB(1, 1, 1).lerp(tint, onTeam ? TEAM_TINT : FFA_TINT));
        mat.emissive.copy(tint).multiplyScalar(onTeam ? TEAM_GLOW : 0);
      }
      this.baseLook.set(mat, { color: mat.color.clone(), emissive: mat.emissive.clone() });
    }
    // Re-apply the cloak over the new colours.
    this.lastCloakLook = -1;
  }

  /** Put away for reuse (a replay stand-in between replays): hidden, its body's physics freed. */
  park(): void {
    this.ragdoll?.dispose();
    this.ragdoll = null;
    this.pendingHit = null;
    if (this.knifeMesh) this.knifeMesh.visible = false;
    this.setVisible(false);
  }

  /**
   * Start over as someone else (a replay stand-in reused for the next replay): their name, colour,
   * gun and pose, and nothing left from the last one (its body, swings, aim, the first-person view).
   */
  reuse(data: PlayerState): void {
    this.park();
    this.name = data.name;
    this.alive = data.alive !== false;
    this.fall = this.alive ? 0 : 1;
    this.fallRoll = 0;
    this.target.set(data.x || 0, data.y || 0, data.z || 0);
    this.targetYaw = data.yaw || 0;
    this.targetPitch = this.pitch = data.pitch || 0;
    this.buffer.reset();
    this.group.position.copy(this.target);
    this.group.rotation.set(0, this.targetYaw, 0);
    this.model.position.y = 0;
    this.lastPos.copy(this.target);
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.mixer.stopAllAction();
    this.actions.Idle.reset().play();
    this.gait = 'Idle';
    this.hp = this.shownHp = data.hp ?? 100;
    this.maxHp = 100;
    this.lastHitAt = 0;
    this.aiming = !!data.aim;
    this.reloading = this.reloadStarted = false;
    this.reloadTime = 0;
    this.throwTime = this.knifeTime = this.switchTime = -1;
    this.throwsSeen = undefined;
    this.knifeFlash = this.shotFlash = this.slideStarted = false;
    this.firedAt = -Infinity;
    this.flagSwingNow = this.swingAmount = 0;
    this.readyAmount = this.leftOnGun = 1;
    this.bladeNow = 0;
    this.adsAmount = this.crouchAmount = this.slideAmount = 0;
    this.stanceNow = data.stance ?? 'stand';
    this.down = isDown(data);
    this.setCarrying(false);
    this.cloak = !!data.cloak;
    this.cloakAmount = 0;
    this.cloakHidden = false;
    this.lastCloakLook = -1;
    this.setFirstPerson(false);
    this.setAlly(false);
    this.setScanned(false);
    this.setLook(data.look);
    this.setColor(data.color, data.team);
    this.setGun(data.gun ?? 'rifle');
    this.tag.setName(data.name || '???');
    this.tag.setHp(this.hpPercent(this.shownHp));
    this.tag.hide();
    this.shield.material = shieldMat;
    this.shield.visible = !!data.shield;
    this.setVisible(true);
  }

  dispose(): void {
    this.unwait?.();
    this.ragdoll?.dispose();
    this.ragdoll = null;
    if (this.knifeMesh) this.scene.remove(this.knifeMesh);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.scene.remove(this.group);
    for (const mat of this.materials) mat.dispose();
    this.xrayMaterial?.dispose();
    this.gunXrayMaterial?.dispose();
    this.scanMaterial?.dispose();
    this.tag.dispose();
  }
}
