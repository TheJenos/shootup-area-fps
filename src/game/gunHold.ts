import * as THREE from 'three';
import type { GunKind } from '../types';

/*
 * How other players' characters hold each gun: where each hand goes on it, how it's turned, how far the
 * fingers close, and where the gun is held against the body.
 *
 * Points are measured on the gun models, in gun space at life size: x right, y up, -z toward the muzzle
 * (the models' own space, see guns.ts). A hand is described by the way its fingers point and the way its
 * palm faces. In the character's hand bones +Y runs along the fingers, -Z is the palm's side, and X is the
 * knuckle line, so whatever is held lies along X, against the palm.
 */

/** Other players hold a slightly smaller copy of a long gun, so it fits the character. Pistols are life size. */
export const heldScale = (kind: GunKind): number => (kind === 'deagle' ? 1 : 0.85);

/** Finger joint angles (rad), knuckle to tip */
export type Curl = readonly [number, number, number];

export interface HandHold {
  /** The middle of what the hand closes round (gun space, m) */
  at: THREE.Vector3;
  /** The hand bone's turn relative to the gun */
  turn: THREE.Quaternion;
  /** Where `at` is from the hand bone (its axes, m) */
  palm: THREE.Vector3;
  index: Curl;
  fingers: Curl;
}

export interface GunHold {
  right: HandHold;
  left: HandHold;
  /** The left hand on the magazine (or the loading port) */
  mag: HandHold;
  /** Trips from the pouch to the gun in one reload: once with a magazine, several times with loose rounds */
  loads: number;
  /** The middle of the butt, which goes in the shoulder; null for a pistol, held out in both hands */
  butt: THREE.Vector3 | null;
  /** Height of the line the eye looks along */
  sight: number;
}

/** The hand bone's turn for fingers pointing one way with the palm facing another (gun space) */
export function handTurn(fingers: THREE.Vector3, palm: THREE.Vector3): THREE.Quaternion {
  const y = fingers.clone().normalize();
  const z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize().negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * A hand closed round an upright grip from one side: fingers forward and round the front of it.
 * @param side which side the palm is on: 1 right (the right hand), -1 left
 * @param lean how far the grip's top leans forward (rad); more on a shotgun's straight stock
 * @param behind how far the palm comes round to the back of the grip (rad)
 */
function gripTurn(side: 1 | -1, lean: number, behind: number): THREE.Quaternion {
  const ahead = v(0, -Math.sin(lean), -Math.cos(lean));
  const out = v(side, 0, 0);
  return handTurn(
    ahead.clone().multiplyScalar(Math.cos(behind)).addScaledVector(out, Math.sin(behind)),
    out.clone().multiplyScalar(-Math.cos(behind)).addScaledVector(ahead, Math.sin(behind)),
  );
}

/** The left hand under the fore-end: palm up, fingers across to the right and round the far side */
const UNDER = handTurn(v(0.76, 0.3, -0.58), v(-0.1, 1, 0.25));
/** The left hand round a magazine from the front */
const ROUND_MAG = handTurn(v(0.8, 0.1, -0.4), v(0.4, 0.15, 1));

const FIST: Curl = [1.25, 1.35, 0.9];
/** The first finger lies along the trigger guard instead of closing with the rest */
const TRIGGER: Curl = [0.55, 0.75, 0.35];
const CRADLE: Curl = [0.95, 1.15, 0.8];
/** Closed over the right hand's fingers rather than the pistol itself */
const OVER_HAND: Curl = [0.95, 1.1, 0.8];

/** @param along how far toward the little finger the grip sits (m): less for a stock, held in the crook of the thumb */
const right = (at: THREE.Vector3, lean: number, behind = 0.2, along = 0.018): HandHold =>
  ({ at, turn: gripTurn(1, lean, behind), palm: v(along, 0.112, -0.04), index: TRIGGER, fingers: FIST });
const under = (at: THREE.Vector3): HandHold =>
  ({ at, turn: UNDER, palm: v(0, 0.115, -0.042), index: CRADLE, fingers: CRADLE });
const magazine = (at: THREE.Vector3): HandHold =>
  ({ at, turn: ROUND_MAG, palm: v(0, 0.115, -0.045), index: CRADLE, fingers: CRADLE });

export const GUN_HOLD: Record<GunKind, GunHold> = {
  rifle: {
    right: right(v(0, -0.08, 0.108), 0.2), left: under(v(0, 0.002, -0.2)),
    mag: magazine(v(0, -0.13, -0.05)), loads: 1, butt: v(0, -0.05, 0.4), sight: 0.066,
  },
  shotgun: {
    right: right(v(0, -0.012, 0.055), 0.42, 0.05, -0.012), left: under(v(0, 0, -0.27)),
    mag: magazine(v(0, -0.05, -0.08)), loads: 4, butt: v(0, -0.035, 0.325), sight: 0.066,
  },
  sniper: {
    right: right(v(0, -0.062, 0), 0.1), left: under(v(0, -0.015, -0.24)),
    mag: magazine(v(0, -0.07, -0.13)), loads: 1, butt: v(0, -0.05, 0.34), sight: 0.069,
  },
  deagle: {
    right: right(v(0, -0.066, 0.02), 0.3, 0.3),
    left: { at: v(0, -0.074, 0.012), turn: gripTurn(-1, 0.15, 0.1), palm: v(0, 0.1, -0.052), index: OVER_HAND, fingers: OVER_HAND },
    mag: magazine(v(0, -0.15, 0.05)), loads: 1, butt: null, sight: 0.058,
  },
};
