import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { GAITS, type CharacterAsset } from '../character';
import { GUN_HOLD, handTurn, heldScale } from '../gunHold';
import { RemotePlayer } from '../remotePlayer';
import type { GunKind, PlayerState } from '../../types';

// The name tag draws on a canvas, which there isn't one of here.
vi.mock('../nameTag', () => ({
  NameTag: class {
    sprite = new THREE.Object3D();
    setName() {} setHp() {} hide() {} reveal() {} setPinned() {} update() {} dispose() {}
  },
}));

let asset: CharacterAsset;
beforeAll(async () => {
  const file = readFileSync('public/models/Soldier.glb');
  const gltf = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  asset = {
    scene: gltf.scene,
    clips: Object.fromEntries(GAITS.map((g) => [g, THREE.AnimationClip.findByName(gltf.animations, g)])) as CharacterAsset['clips'],
  };
});

const KINDS = Object.keys(GUN_HOLD) as GunKind[];
const DT = 1 / 60;

function player(gun: GunKind, extra: Partial<PlayerState> = {}, speed = 0, frames = 90) {
  const data = { name: 'P', color: '#4d8dff', x: 0, y: 0, z: 0, yaw: 0.7, pitch: 0, hp: 100, alive: true, gun, ...extra } as PlayerState;
  const p = new RemotePlayer('p', data, new THREE.Scene(), asset);
  for (let i = 1; i <= frames; i++) {
    if (speed) p.setData({ ...data, z: -speed * i * DT });
    p.update(DT);
  }
  p['group'].updateMatrixWorld(true);
  return p;
}

/** How far each palm is from the place on the gun it should be holding (m) */
function gaps(p: RemotePlayer, gun: GunKind) {
  const model = p['gunModels'].get(gun)!;
  const metres = p['handScale'];
  const gap = (hand: THREE.Object3D, hold: { at: THREE.Vector3; palm: THREE.Vector3 }) =>
    model.localToWorld(hold.at.clone()).distanceTo(hand.localToWorld(hold.palm.clone().divideScalar(metres)));
  return { right: gap(p['rightArm'][2], GUN_HOLD[gun].right), left: gap(p['leftArm'][2], GUN_HOLD[gun].left) };
}

const barrel = (p: RemotePlayer, gun: GunKind) =>
  new THREE.Vector3(0, 0, -1).transformDirection(p['gunModels'].get(gun)!.matrixWorld);

describe('holding a gun', () => {
  it("a hand's turn points its fingers and palm where asked", () => {
    const turn = handTurn(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0));
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(turn).distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-6);
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(turn).distanceTo(new THREE.Vector3(-1, 0, 0))).toBeLessThan(1e-6);
  });

  it.each(KINDS)('%s: both hands are on it, however it is held', (gun) => {
    const poses: [string, Partial<PlayerState>, number][] = [
      ['ready', {}, 0], ['aiming', { aim: true }, 0], ['walking', {}, 4], ['sprinting', {}, 8],
      ['crouched', { stance: 'crouch' }, 0], ['sliding', { stance: 'slide' }, 0],
      ['up', { pitch: 0.9 }, 0], ['down', { pitch: -0.9 }, 0],
      ['aiming up', { pitch: 0.9, aim: true }, 0], ['aiming down', { pitch: -0.9, aim: true }, 0],
    ];
    for (const [name, extra, speed] of poses) {
      const { right, left } = gaps(player(gun, extra, speed), gun);
      expect(right, `${name}, right hand`).toBeLessThan(0.02);
      expect(left, `${name}, left hand`).toBeLessThan(0.03);
    }
  });

  it.each(KINDS)('%s: points where they look, unless they sprint', (gun) => {
    const look = (yaw: number, pitch: number) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    for (const pitch of [-0.8, 0, 0.8]) for (const aim of [false, true]) {
      expect(barrel(player(gun, { pitch, aim }), gun).angleTo(look(0.7, pitch))).toBeLessThan(0.02);
    }
    expect(barrel(player(gun, {}, 8), gun).angleTo(look(0.7, 0))).toBeGreaterThan(0.4);
  });

  it('settles: turning the body adds up to the same pose however many frames go by', () => {
    // A whole number of idle loops apart, so the animation is at the same moment.
    const loop = Math.round(asset.clips.Idle.duration / DT);
    const facing = (frames: number) => {
      const p = player('rifle', {}, 0, frames);
      return [p['head'], p['spine']].map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
    };
    const [headA, chestA] = facing(120);
    const [headB, chestB] = facing(120 + loop * 3);
    expect(headA!.angleTo(headB!)).toBeLessThan(0.05);
    expect(chestA!.angleTo(chestB!)).toBeLessThan(0.05);
  });

  it('is held at the size the gun is drawn', () => {
    for (const gun of KINDS) expect(player(gun)['gunModels'].get(gun)!.scale.x).toBe(heldScale(gun));
  });
});
