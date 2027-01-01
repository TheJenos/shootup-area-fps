import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMap, GENERATOR_VERSION, type MapProp } from '../mapgen';
import { THEMES } from '../mapgen/themes';
import { MODELS } from '../modelManifest';
import { PROPS, type PropId } from '../propManifest';

/** What scenery.glb is said to have and really has, whether each file loads, and who waits for it */
const store = vi.hoisted(() => ({ said: [] as string[], parts: new Map<string, unknown[]>(), fails: false, old: [] as (() => void)[], own: [] as [() => void, () => void][] }));
vi.mock('../modelFiles', () => ({
  hasModel: (_: string, id: string) => store.said.includes(id),
  modelParts: (_: string, id: string) => store.parts.get(id) ?? null,
  whenModels: (_: string, cb: () => void, failed: () => void) => {
    const wait: [() => void, () => void] = [cb, failed];
    store.own.push(wait);
    return () => { store.own = store.own.filter((w) => w !== wait); };
  },
  loadModels: () => Promise.resolve(),
}));
const oldPart = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial({ name: 'props' }) };
vi.mock('../props', async (original) => ({
  ...(await original<typeof import('../props')>()),
  propParts: () => [oldPart],
  whenPropsReady: (cb: () => void) => {
    store.old.push(cb);
    return () => { store.old = store.old.filter((c) => c !== cb); };
  },
}));
const { drawScenery, tintOf } = await import('../scenery');
const { PLACED } = await import('../props');

const prop = (id: PropId, x = 0, z = 0): MapProp => ({ id, x, y: 1, z, rot: 0 });
const geometry = new THREE.BoxGeometry();
const own = (name: string, matrix = new THREE.Matrix4()) => ({ name, geometry, material: new THREE.MeshStandardMaterial({ name }), matrix });
/** Draws them, lets the files load (or not), and says which file each mesh came from and how many it draws */
function drawn(props: MapProp[]) {
  const meshes: THREE.InstancedMesh[] = [];
  const stop = drawScenery(props, 'Greenwood', (base) => base, (made) => meshes.push(...made));
  for (const [cb, failed] of store.own.splice(0)) (store.fails ? failed : cb)();
  for (const cb of store.old.splice(0)) cb();
  return { meshes, stop, list: meshes.map((m) => `${(m.material as THREE.Material).name} ${m.count}`).sort() };
}

beforeAll(() => { vi.stubGlobal('self', globalThis); });
beforeEach(() => Object.assign(store, { said: ['rock-a', 'rock-e'], parts: new Map([['rock-a', [own('Rock')]], ['rock-e', [own('Rock')]]]), fails: false, old: [], own: [] }));

describe('which file a prop comes from', () => {
  it('ours if we have made it, the old one otherwise', () => {
    expect(drawn([prop('rock-a'), prop('tree-oak'), prop('tree-fat')]).list).toEqual(['Rock 1', 'props 2']);
  });
  it('the old file isn’t asked for when ours covers the map', () => {
    drawScenery([prop('rock-a'), prop('rock-e')], 'Greenwood', (base) => base, () => {});
    expect(store.old).toHaveLength(0);
  });
  it('all from the old one if ours can’t be loaded', () => {
    store.fails = true;
    expect(drawn([prop('rock-a'), prop('tree-oak')]).list).toEqual(['props 1', 'props 1']);
  });
  it('one the loaded file turns out not to have comes from the old one', () => {
    store.parts.delete('rock-e');
    expect(drawn([prop('rock-a'), prop('rock-e')]).list).toEqual(['Rock 1', 'props 1']);
  });
  it('stops waiting when the map goes', () => {
    drawScenery([prop('rock-a'), prop('tree-oak')], 'Greenwood', (base) => base, () => {})();
    expect([...store.old, ...store.own]).toHaveLength(0);
  });
  it('draws props made of the same geometry in one go, each at its own size', () => {
    const wide = new THREE.Matrix4().makeScale(3, 1, 1);
    store.parts.set('rock-e', [own('Rock', wide)]);
    const { meshes } = drawn([prop('rock-a', 5, 0), prop('rock-e', -5, 0)]);
    expect(meshes.map((m) => m.count)).toEqual([2]);
    const at = new THREE.Matrix4();
    meshes[0]!.getMatrixAt(1, at);
    expect(new THREE.Vector3(1, 0, 0).applyMatrix4(at).toArray()).toEqual([-2, 1, 0]);
  });
});

describe('colours', () => {
  const themes = THEMES.map((t) => t.name);
  it('the same place always gives the same one', () => {
    for (const theme of themes) for (const part of ['Rock', 'Leaves', 'Rest'] as const) {
      expect(tintOf('tree-oak', part, theme, 12.34, -56.78).toArray()).toEqual(tintOf('tree-oak', part, theme, 12.34, -56.78).toArray());
    }
    // To the centimetre, like the map's fingerprint: a last digit that comes out differently doesn't matter.
    expect(tintOf('rock-a', 'Rock', 'Dust Bowl', 12.34 + 1e-9, -56.78).toArray()).toEqual(tintOf('rock-a', 'Rock', 'Dust Bowl', 12.34, -56.78).toArray());
  });
  it('places differ, a dumpster’s paint by three colours', () => {
    const hues = new Set<number>();
    const lights = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const c = tintOf('dumpster', 'Paint', 'Dust Bowl', i * 3.7, i * -1.3);
      hues.add(Math.round(c.getHSL({ h: 0, s: 0, l: 0 }).h * 20));
      lights.add(c.getHexString());
    }
    expect(hues.size).toBe(3);
    expect(lights.size).toBeGreaterThan(30);
  });
  it('leaves are green in every theme, and nothing else takes a colour from it', () => {
    for (const theme of themes) for (let i = 0; i < 20; i++) {
      for (const id of ['tree-oak', 'tree-cone', 'planter']) {
        const { r, g, b } = tintOf(id, 'Leaves', theme, i, 2 * i);
        // (In the dry themes yellow-green: as much red as green)
        expect(g).toBeGreaterThan(b);
        expect(g).toBeGreaterThan(r * 0.95);
      }
      const { r, g, b } = tintOf('tree-oak', 'Rest', theme, i, 2 * i);
      expect([g, b]).toEqual([r, r]);
      expect(Math.abs(r - 1)).toBeLessThan(0.11);
    }
  });
});

describe('scenery.glb', () => {
  const nodes = async () => {
    const buf = fs.readFileSync('public/models/scenery.glb');
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
    gltf.scene.updateMatrixWorld(true);
    return gltf.scene.children;
  };
  it('has what the manifest says', async () => {
    expect((await nodes()).map((n) => n.name)).toEqual([...MODELS.scenery]);
  });
  it('every model is the size of its prop, standing on the ground in the middle', async () => {
    for (const node of await nodes()) {
      const { w, h, d } = PROPS[node.name as PropId];
      const { min, max } = new THREE.Box3().setFromObject(node, true);
      for (const [got, wanted] of [[min.x, -w / 2], [max.x, w / 2], [min.y, 0], [max.y, h], [min.z, -d / 2], [max.z, d / 2]] as const) {
        expect(Math.abs(got - wanted), `${node.name}: ${got.toFixed(3)} instead of ${wanted.toFixed(3)}`).toBeLessThan(0.02);
      }
    }
  });
  it('nobody leaning against one has their eyes inside it, and sees right through', async () => {
    // Eyes are 0.37 m from what stops you, and what's nearer than 0.05 m isn't drawn. (Sliding, the lowest, is over
    // before you've looked: the edge of a stone may show a glimpse.)
    const EYES = [[1.6, 0.34], [1.05, 0.34], [0.85, 0.4]] as const;
    // The biggest each is drawn (mapgen/biomes.ts)
    const biggest = (id: string) => (/^rock-[ace]$/.test(id) ? 0.9 : /^rock-[bdf]$/.test(id) ? 0.8 : id.startsWith('tree-') ? 1.2 : id.startsWith('rock-') ? 1.1 : 1);
    for (const node of await nodes()) {
      const boxes = PROPS[node.name as PropId].colliders.filter((c) => !('blocks' in c));
      if (!boxes.length) continue;
      const scale = biggest(node.name);
      const half = { x: Math.max(...boxes.map((c) => Math.abs(c.dx) + c.w / 2)), z: Math.max(...boxes.map((c) => Math.abs(c.dz) + c.d / 2)) };
      const out = EYES.map(() => 0);
      node.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).name === 'Leaves') return;
        const pos = o.geometry.getAttribute('position');
        const index = o.geometry.getIndex();
        const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
        // Cut through at each height: a side between two corners can stick out further there than either of them does
        for (let i = 0; i < (index ?? pos).count; i += 3) for (const k of [0, 1, 2]) {
          const [a, b] = [corner(i + k), corner(i + ((k + 1) % 3))];
          EYES.forEach(([height], n) => {
            const y = height / scale;
            if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) return;
            const at = a.clone().lerp(b, (y - a.y) / (b.y - a.y));
            out[n] = Math.max(out[n]!, (Math.abs(at.x) - half.x) * scale, (Math.abs(at.z) - half.z) * scale);
          });
        }
      });
      EYES.forEach(([height, limit], n) => expect(out[n], `${node.name}, eyes at ${height} m`).toBeLessThan(limit));
    }
  });
  it('the planter is drawn right up to where it stops bullets', async () => {
    const node = (await nodes()).find((n) => n.name === 'planter')!;
    const { w, h, d } = PROPS.planter;
    const ray = new THREE.Raycaster();
    // Level shots straight at each side, 10 cm under the top of its box, where people shoot over it
    for (const [side, half, long] of [['x', w / 2, d], ['z', d / 2, w]] as const) for (const sign of [1, -1]) {
      let [open, deep, all] = [0, 0, 0];
      for (let a = -long / 2 + 0.01; a < long / 2; a += 0.02) {
        const from = side === 'x' ? new THREE.Vector3(sign * 9, h - 0.1, a) : new THREE.Vector3(a, h - 0.1, sign * 9);
        ray.set(from, side === 'x' ? new THREE.Vector3(-sign, 0, 0) : new THREE.Vector3(0, 0, -sign));
        const hit = ray.intersectObject(node, true)[0];
        all++;
        if (!hit) open++;
        else if (hit.distance > 9 - half + 0.12) deep++;
      }
      expect(open / all, `seen through from ${sign}${side}`).toBeLessThan(0.05);
      expect(deep / all, `leaves far behind its box from ${sign}${side}`).toBeLessThan(0.15);
    }
  });
  it('barriers are yellow and black: neither team’s colour, nor the orange red is drawn in for the colour-blind', async () => {
    const node = (await nodes()).find((n) => n.name === 'barrier')!;
    let yellow = 0;
    node.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const colors = o.geometry.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < colors.count; i++) {
        const { h, s } = new THREE.Color().fromBufferAttribute(colors, i).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
        if (s < 0.15) continue;
        yellow++;
        expect(h * 360).toBeGreaterThan(38);
        expect(h * 360).toBeLessThan(65);
      }
    });
    expect(yellow).toBeGreaterThan(0);
  });
  it('its materials are ones scenery.ts knows', async () => {
    for (const node of await nodes()) node.traverse((o) => {
      if (o instanceof THREE.Mesh) expect(['Rock', 'Leaves', 'Paint', 'Rest']).toContain((o.material as THREE.Material).name);
    });
  });
});

it('the lobby knows of every model maps place', () => {
  for (let i = 0; i < 24; i++) {
    for (const p of generateMap({ seed: `M${i}`, size: 'm', gen: GENERATOR_VERSION }).props) expect(PLACED).toContain(p.id);
  }
}, 120_000);
