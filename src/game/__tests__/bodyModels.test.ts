import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerState, ZombieKind } from '../../types';
import type { CharacterAsset } from '../character';
import { patterned } from '../patterns';
import { ZOMBIE_COLOR } from '../zombies';

/** What there is to load, and whether it has: a made-up body of one triangle per material */
const store = vi.hoisted(() => ({ made: {} as Record<string, string[]>, loaded: false, waiting: [] as (() => void)[], parts: null as unknown }));
vi.mock('../modelFiles', () => ({
  hasModel: (file: string, id: string) => !!store.made[file]?.includes(id),
  modelParts: (file: string, id: string) => (store.loaded && store.made[file]?.includes(id) ? store.parts : null),
  whenModels: (_: string, cb: () => void) => {
    store.waiting.push(cb);
    return () => { store.waiting = store.waiting.filter((c) => c !== cb); };
  },
}));
const { RemotePlayer } = await import('../remotePlayer');

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0.1, 1, 0, 0.12, 1, 0, 0.1, 1.02, 0]), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint16Array(12).fill(65535 / 2), 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(12).fill(4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), 4, true));
  return g;
};

let asset: CharacterAsset;
beforeAll(async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ width: 0 }), set: () => true }), style: {} }) });
  const buf = fs.readFileSync('public/models/Soldier.glb');
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
  const clip = (n: string) => THREE.AnimationClip.findByName(gltf.animations, n)!;
  asset = { scene: gltf.scene, clips: { Idle: clip('Idle'), Walk: clip('Walk'), Run: clip('Run') } };
  store.parts = ['Uniform', 'Helmet', 'Skin'].map((name) => ({ name, geometry: triangle(), material: new THREE.MeshStandardMaterial({ name, vertexColors: true }) }));
});
beforeEach(() => {
  store.made = { zombies: ['walker', 'brute'], bodies: ['scout'] };
  store.loaded = true;
  store.waiting = [];
});

const human = { name: 'P', color: '#4d8dff', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, alive: true, gun: 'rifle' } as PlayerState;
const zombie = (kind?: ZombieKind) => ({ ...human, color: ZOMBIE_COLOR, ...(kind ? { kind } : {}) }) as PlayerState;
const make = (data: PlayerState) => new RemotePlayer('p', data, new THREE.Scene(), asset);
const shown = (p: InstanceType<typeof RemotePlayer>) => ({
  soldier: p['ownBody'].filter((m) => m.visible).length,
  others: [...p['otherBodies']].filter(([, list]) => list.some((m) => m.visible)).map(([k]) => k),
});
const SOLDIER = { soldier: 9, others: [] };

describe('other bodies on the soldier’s bones', () => {
  it('a zombie wears its kind’s, or the walker’s if its own isn’t made', () => {
    expect(shown(make(zombie()))).toEqual({ soldier: 0, others: ['zombies/walker'] });
    expect(shown(make(zombie('runner'))).others).toEqual(['zombies/walker']);
    expect(shown(make(zombie('brute'))).others).toEqual(['zombies/brute']);
    expect(shown(make(zombie('boss'))).others).toEqual(['zombies/walker']);
  });
  it('one record reused for another kind, or turned back into a person, changes body', () => {
    const p = make(zombie('brute'));
    p.setData(zombie('walker'));
    expect(shown(p).others).toEqual(['zombies/walker']);
    p.setData(human);
    expect(shown(p)).toEqual(SOLDIER);
  });
  it('stays the soldier while the file loads, then changes; or for good if there is none', () => {
    store.loaded = false;
    const p = make(zombie());
    expect(shown(p)).toEqual(SOLDIER);
    store.loaded = true;
    for (const cb of [...store.waiting]) cb();
    expect(shown(p).others).toEqual(['zombies/walker']);
    store.made = {};
    expect(shown(make(zombie()))).toEqual(SOLDIER);
  });
  it('stops waiting when they leave', () => {
    store.loaded = false;
    const p = make(zombie());
    p.dispose();
    expect(store.waiting).toHaveLength(0);
  });
  it('puts a body in metres where the bones expect it', () => {
    const p = make(zombie());
    p['group'].updateMatrixWorld(true);
    const mesh = p['otherBodies'].get('zombies/walker')![0]!;
    mesh.skeleton.pose();
    p['group'].updateMatrixWorld(true);
    // In the pose it was made in, a corner is exactly where the file says (the body faces -Z both ways).
    const at = mesh.applyBoneTransform(0, new THREE.Vector3(0.1, 1, 0)).applyMatrix4(mesh.matrixWorld);
    expect(at.distanceTo(new THREE.Vector3(0.1, 1, 0))).toBeLessThan(0.002);
  });
  it('a pattern shades a body’s own colours', () => {
    const plain = triangle();
    expect(patterned(plain, 'plain', true)).toBe(plain);
    const tiger = patterned(plain, 'tiger', true).getAttribute('color');
    expect([0.55, 1.2].some((s) => Math.abs(tiger.getX(0) - s / 2) < 0.01)).toBe(true);
  });
});
