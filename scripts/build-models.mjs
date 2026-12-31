/**
 * Turns the generated models listed in models.config.mjs (raw files in assets-src/generated/<id>.glb) into
 *   public/models/items.glb, zombies.glb ...   one node per model, named by id, in metres, no textures:
 *                                              a few flat colours baked into the corners
 * Things have their base centred on the origin. Bodies are fitted to the soldier's skeleton: each comes as
 * one mesh per material ("walker_Skin"), facing -Z like Soldier.glb, with the bones that move each corner
 * (JOINTS_0 numbers are the order of Soldier.glb's skin) but no skeleton of its own; the game hangs it on
 * the one it already has. Shading is flat, so no normals are stored.
 * Cover is stretched to fill a 1 m cube (long side along x), for world.ts to stretch to each box it stands for.
 * Scenery is stretched to the size its prop has in src/game/propManifest.ts, so the collision boxes there fit it: a
 * node per prop, one primitive per part (what scenery.ts tints: Rock, Leaves, Paint, Rest). Props made from one raw
 * model share its mesh, each node stretching it to its own size.
 * src/game/modelManifest.ts lists what there is; the game draws its plain shapes for the rest.
 *
 * Run with `npm run build:models`, or `npm run build:models -- items` for one file. Fails if a file or model
 * is over its limit. (--src and --out: other folders, for trying things out.)
 */

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { FILES } from './models.config.mjs';
import { SHAPES } from './model-shapes.mjs';
import { borrowWeights, bounds, compact, dropSpecks, fitLimbs, paint, reduce, weld } from './model-fit.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : path.resolve(args.splice(i, 2)[1]);
};
const SRC = option('src', path.join(ROOT, 'assets-src/generated'));
const OUT = option('out', path.join(ROOT, 'public/models'));
const SOLDIER = path.join(ROOT, 'public/models/Soldier.glb');
const MANIFEST = path.join(ROOT, 'src/game/modelManifest.ts');
const PROP_MANIFEST = path.join(ROOT, 'src/game/propManifest.ts');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const parseHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** How different two colours (sRGB 0..1) look: by hue more than by brightness, which shading baked into a texture changes */
function apart(a, b) {
  const split = ([r, g, bl]) => [0.3 * r + 0.59 * g + 0.11 * bl, r - g, (r + g) / 2 - bl];
  const [p, q] = [split(a), split(b)];
  return Math.hypot((p[0] - q[0]) * 0.8, (p[1] - q[1]) * 1.2, (p[2] - q[2]) * 1.2);
}

const pictures = new Map();
async function pixels(texture) {
  if (!pictures.has(texture)) {
    pictures.set(texture, await sharp(Buffer.from(texture.getImage())).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }));
  }
  return pictures.get(texture);
}

/** Every triangle of a raw model in one mesh, and which of `colors` each is */
async function readRaw(file, colors) {
  const doc = await io.read(file);
  const choices = colors.map((c) => parseHex(c.from));
  // Colours that end up the same are one from here on (a highlight and what it shines on, say): no edge to keep between them.
  const same = colors.map((c) => colors.findIndex((o) => (o.to ?? o.from) === (c.to ?? c.from) && o.part === c.part));
  const pos = [];
  const tri = [];
  const tags = [];
  const p = new THREE.Vector3();
  for (const node of doc.getRoot().listNodes()) {
    const m = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const at = prim.getAttribute('POSITION');
      const material = prim.getMaterial();
      const uv = prim.getAttribute(`TEXCOORD_${material?.getBaseColorTextureInfo()?.getTexCoord() ?? 0}`);
      const texture = material?.getBaseColorTexture();
      const image = texture && uv ? await pixels(texture) : null;
      const plain = (material?.getBaseColorFactor() ?? [1, 1, 1]).slice(0, 3).map((c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
      const start = pos.length / 3;
      for (let i = 0; i < at.getCount(); i++) pos.push(...p.fromArray(at.getElement(i, [])).applyMatrix4(m).toArray());
      const index = prim.getIndices()?.getArray() ?? Array.from({ length: at.getCount() }, (_, i) => i);
      for (let i = 0; i + 2 < index.length; i += 3) {
        const corners = [index[i], index[i + 1], index[i + 2]];
        let rgb = plain;
        if (image) {
          const { data, info } = image;
          const uvs = corners.map((v) => uv.getElement(v, []));
          const sum = [0, 0, 0];
          const spots = [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]];
          for (const s of spots) {
            const [u, v] = [0, 1].map((k) => uvs[0][k] * s[0] + uvs[1][k] * s[1] + uvs[2][k] * s[2]);
            const x = Math.min(info.width - 1, Math.floor((u - Math.floor(u)) * info.width));
            const y = Math.min(info.height - 1, Math.floor((v - Math.floor(v)) * info.height));
            for (let k = 0; k < 3; k++) sum[k] += data[(y * info.width + x) * info.channels + k] / 255 / spots.length;
          }
          rgb = sum;
        }
        tri.push(...corners.map((v) => start + v));
        const far = choices.map((c) => apart(c, rgb));
        tags.push(same[far.indexOf(Math.min(...far))]);
      }
    }
  }
  if (!tri.length) throw new Error(`${file} has no triangles`);
  const joined = weld(pos, tri, tags);
  return dropSpecks(joined.mesh, joined.tags);
}

/** The soldier in the game's metres (facing -Z), the bones that move each of its corners, and where the bones are */
async function readSoldier() {
  const doc = await io.read(SOLDIER);
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints();
  const pos = [];
  const tri = [];
  const bones = [];
  let toWorld = null;
  const p = new THREE.Vector3();
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getSkin()) continue;
    toWorld = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of node.getMesh().listPrimitives()) {
      const start = pos.length / 3;
      const [at, j, w] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map((s) => prim.getAttribute(s));
      for (let i = 0; i < at.getCount(); i++) {
        pos.push(...p.fromArray(at.getElement(i, [])).applyMatrix4(toWorld).toArray());
        const weights = w.getElement(i, []);
        bones.push(j.getElement(i, []).map((joint, k) => [joint, weights[k]]).filter(([, amount]) => amount > 0));
      }
      tri.push(...[...prim.getIndices().getArray()].map((v) => v + start));
    }
  }
  const inverse = skin.getInverseBindMatrices();
  const where = Object.fromEntries(joints.map((joint, i) => [
    joint.getName(),
    new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(inverse.getElement(i, [])).invert().premultiply(toWorld)).toArray(),
  ]));
  return { mesh: { pos, tri }, bones, joints: where, tip: Math.max(...pos.filter((_, i) => i % 3 === 0)), count: joints.length };
}

/** Every map prop's size and collision boxes, as the game has them */
function readProps() {
  const text = fs.readFileSync(PROP_MANIFEST, 'utf8');
  const from = text.indexOf('{', text.indexOf('export const PROPS'));
  return new Function(`return ${text.slice(from, text.lastIndexOf('}') + 1)}`)();
}

/** Whether two footprints, [along x, , along z], lie along different sides */
const across = (a, b) => Math.log(a[0] / a[2]) * Math.log(b[0] / b[2]) < -0.005;

/**
 * What's out among the leaves is leaves: the back of a clump, which its picture doesn't show, takes the colour of
 * the nearest thing that it does, and next to a branch that's bark.
 */
function leafOut(mesh, tags, colors) {
  const { min, size } = bounds(mesh.pos);
  const mid = [min[0] + size[0] / 2, min[2] + size[2] / 2];
  const leaf = colors.findIndex((c, i) => c.part === 'Leaves' && colors[i + 1]?.part === 'Leaves') + 1;
  tags.forEach((tag, t) => {
    if (colors[tag].part === 'Leaves') return;
    const [x, y, z] = [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, c) => sum + mesh.pos[mesh.tri[t * 3 + c] * 3 + k] / 3, 0));
    if (y > min[1] + size[1] * 0.3 && Math.hypot((x - mid[0]) / size[0], (z - mid[1]) / size[2]) > 0.2) tags[t] = leaf;
  });
}

/** Turned, sized and stood on the ground at the origin. `box`: stretched to this size, instead of keeping its shape. */
function place(pos, model, { bodies, fill, box = fill && [1, 1, 1] }) {
  const turn = ((model.turn ?? 0) + (bodies ? 180 : 0)) * (Math.PI / 180);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const turned = [];
  for (let i = 0; i < pos.length; i += 3) turned.push(pos[i] * cos + pos[i + 2] * sin, pos[i + 1], -pos[i] * sin + pos[i + 2] * cos);
  const { min, max, size } = bounds(turned);
  if (fill ? size[2] > size[0] * 1.05 : box && across(size, box)) return place(turned, { turn: 90 }, { fill, box });
  const scale = box ? size.map((v, i) => box[i] / v) : new Array(3).fill(bodies ? model.height / size[1] : model.size / Math.max(...size));
  const mid = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  return turned.map((v, i) => (v - mid[i % 3]) * scale[i % 3]);
}

/** Where the triangles for which `only(t)` cross height `y`: the middle and width of what's there, or null */
function sliceAt(mesh, only, y) {
  const found = [];
  for (let t = 0; t < mesh.tri.length / 3; t++) {
    if (!only(t)) continue;
    const c = [0, 1, 2].map((k) => mesh.pos.slice(mesh.tri[t * 3 + k] * 3, mesh.tri[t * 3 + k] * 3 + 3));
    for (let k = 0; k < 3; k++) {
      const [a, b] = [c[k], c[(k + 1) % 3]];
      if ((a[1] - y) * (b[1] - y) >= 0) continue;
      found.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), 0, a[2] + ((b[2] - a[2]) * (y - a[1])) / (b[1] - a[1]));
    }
  }
  if (!found.length) return null;
  const { min, max, size } = bounds(found);
  return { x: (min[0] + max[0]) / 2, z: (min[2] + max[2]) / 2, wide: (size[0] + size[2]) / 2 };
}

/** How low a tree's crown hangs (but for a few leaves), and how thick its trunk is and where, halfway up to that */
function measureTree(id, mesh, leafy) {
  const low = [];
  for (let t = 0; t < mesh.tri.length / 3; t++) {
    if (!leafy(t)) continue;
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(mesh.pos, mesh.tri[t * 3 + k] * 3));
    low.push([Math.min(a.y, b.y, c.y), b.clone().sub(a).cross(c.clone().sub(a)).length()]);
  }
  low.sort((a, b) => a[0] - b[0]);
  let few = low.reduce((sum, [, area]) => sum + area, 0) * 0.03;
  const crown = low.find(([, area]) => (few -= area) < 0)?.[0] ?? 0;
  const slices = [0.35, 0.45, 0.55, 0.65, 0.75].flatMap((k) => sliceAt(mesh, (t) => !leafy(t), crown * k) ?? []);
  if (crown < 0.05 || slices.length < 3) throw new Error(`${id}: no bare trunk under the leaves (check its colours in models.config.mjs)`);
  const middle = (key) => slices.map((s) => s[key]).sort((a, b) => a - b)[Math.floor(slices.length / 2)];
  return { crown, trunk: middle('wide'), x: middle('x'), z: middle('z') };
}

/**
 * Moves a tree onto its collision boxes: the underside of its crown to `crown`, its trunk over the middle and
 * `trunk` thick. The change fades out in the first metre of the crown, where the leaves hide it.
 */
function fitTree(id, mesh, leafy, { crown, trunk }) {
  const is = measureTree(id, mesh, leafy);
  const top = bounds(mesh.pos).max[1];
  const pos = [...mesh.pos];
  for (let i = 0; i < pos.length; i += 3) {
    const [x, was, z] = mesh.pos.slice(i, i + 3);
    const y = was < is.crown ? (was / is.crown) * crown : crown + ((was - is.crown) / (top - is.crown)) * (top - crown);
    const k = 1 - THREE.MathUtils.smoothstep(y, crown, crown + 1);
    const thin = trunk / is.trunk;
    pos[i] = x + ((x - is.x) * thin - x) * k;
    pos[i + 1] = y;
    pos[i + 2] = z + ((z - is.z) * thin - z) * k;
  }
  return { ...mesh, pos };
}

/** How well a model fills its collision boxes: how much of them is under its top side, on average, and how far it sticks out above them (m) */
function filling(mesh, boxes) {
  const N = 16;
  let full = 0;
  let above = 0;
  for (const b of boxes) {
    for (let i = 0; i < N * N; i++) {
      const x = b.dx + b.w * (((i % N) + 0.5) / N - 0.5);
      const z = b.dz + b.d * ((Math.floor(i / N) + 0.5) / N - 0.5);
      let top = 0;
      for (let t = 0; t < mesh.tri.length; t += 3) {
        const [a, c, e] = [0, 1, 2].map((k) => mesh.tri[t + k] * 3);
        const [ax, az, cx, cz, ex, ez] = [a, c, e].flatMap((v) => [mesh.pos[v] - x, mesh.pos[v + 2] - z]);
        const [u, v, w] = [cx * ez - cz * ex, ex * az - ez * ax, ax * cz - az * cx];
        if (!(Math.min(u, v, w) >= 0 || Math.max(u, v, w) <= 0) || !(u + v + w)) continue;
        top = Math.max(top, (mesh.pos[a + 1] * u + mesh.pos[c + 1] * v + mesh.pos[e + 1] * w) / (u + v + w));
      }
      full += Math.min(1, Math.max(0, top - b.y) / b.h) / (N * N * boxes.length);
      if (b === boxes[0] && boxes.length === 1) above = Math.max(above, top - b.y - b.h);
    }
  }
  return { full, above };
}

/** One mesh with a colour per triangle (and bones per corner): corners are shared where all of that is the same. `shade`: how bright a corner is, by its height. */
function primitive(doc, buffer, mesh, tags, colors, only, weights, shade = () => 1) {
  const seen = new Map();
  const pos = [];
  const color = [];
  const joint = [];
  const weight = [];
  const index = [];
  tags.forEach((tag, t) => {
    if (!only.includes(tag)) return;
    for (let k = 0; k < 3; k++) {
      const v = mesh.tri[t * 3 + k];
      const key = `${v}:${tag}`;
      if (!seen.has(key)) {
        seen.set(key, pos.length / 3);
        pos.push(...mesh.pos.slice(v * 3, v * 3 + 3));
        const light = shade(mesh.pos[v * 3 + 1]);
        color.push(...parseHex(colors[tag].to ?? colors[tag].from).map((c) => Math.round(toLinear(c) * light * 65535)), 65535);
        if (weights) {
          const bytes = weights[v].map(([, w]) => Math.round(w * 255));
          bytes[0] += 255 - bytes.reduce((s, b) => s + b, 0);
          joint.push(...weights[v].map(([j]) => j));
          weight.push(...bytes);
        }
      }
      index.push(seen.get(key));
    }
  });
  const accessor = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(pos)))
    // (Sixteen bits: eight can't tell dark linear colours apart.)
    .setAttribute('COLOR_0', accessor('VEC4', new Uint16Array(color), true))
    .setIndices(accessor('SCALAR', new Uint16Array(index)));
  if (weights) prim.setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(joint))).setAttribute('WEIGHTS_0', accessor('VEC4', new Uint8Array(weight), true));
  return prim;
}

/** Leaves are darker toward the crown's underside, rock toward the ground: the light a flat colour leaves out */
const SHADES = { Leaves: [0.62, 0, 0.75], Rock: [0.72, 0, 0.45] };

/** A map prop's node, or several sharing (as far as they can) one mesh, stretched to the sizes in propManifest.ts */
function addScenery(doc, buffer, scene, model, mesh, tags, material) {
  const partOf = (t) => model.colors[tags[t]].part ?? 'Rest';
  const parts = [...new Set(model.colors.map((c) => c.part ?? 'Rest'))].filter((part) => tags.some((_, t) => partOf(t) === part));
  const toMesh = (name, { pos, tri }) => {
    const out = doc.createMesh(name);
    for (const part of parts) {
      const only = model.colors.flatMap((c, i) => ((c.part ?? 'Rest') === part ? [i] : []));
      const [dark, from, to] = SHADES[part] ?? [1, 0, 1];
      const heights = tags.flatMap((tag, t) => (only.includes(tag) ? [0, 1, 2].map((k) => pos[tri[t * 3 + k] * 3 + 1]) : []));
      const [low, high] = [Math.min(...heights), Math.max(...heights)];
      const shade = (y) => dark + (1 - dark) * THREE.MathUtils.smoothstep((y - low) / (high - low || 1), from, to);
      out.addPrimitive(primitive(doc, buffer, { pos, tri }, tags, model.colors, only, null, shade).setMaterial(material(part)));
    }
    return out;
  };
  let shared = null;
  for (const id of model.props ?? [model.id]) {
    const prop = PROPS[id];
    const box = [prop.w, prop.h, prop.d];
    const node = doc.createNode(id);
    let own = mesh;
    let note = '';
    if (model.trunk) {
      // Each tree is fitted to its own boxes: stretched like the others, its trunk and crown would end up somewhere else.
      const leafy = (t) => partOf(t) === 'Leaves';
      const [trunk, leaves] = [prop.colliders.find((c) => !c.blocks), prop.colliders.find((c) => c.blocks === 'shots')];
      own = { ...mesh, pos: place(mesh.pos, {}, { box }) };
      const was = measureTree(id, own, leafy);
      own = fitTree(id, own, leafy, { crown: leaves.y - 0.2, trunk: trunk.w * 1.1 });
      own.pos = place(own.pos, {}, { box });
      const is = measureTree(id, own, leafy);
      note = `crown from ${is.crown.toFixed(2)} m (was ${was.crown.toFixed(2)}, stops bullets from ${leaves.y}), trunk ${is.trunk.toFixed(2)} m thick (was ${was.trunk.toFixed(2)}, stops you at ${trunk.w})`;
      node.setMesh(toMesh(id, own));
    } else {
      if (!shared) shared = { mesh: toMesh(model.id, mesh), size: bounds(mesh.pos).size };
      const { size } = shared;
      const turned = across(size, box);
      if (turned) node.setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
      const scale = turned ? [box[2] / size[0], box[1] / size[1], box[0] / size[2]] : box.map((v, i) => v / size[i]);
      if (scale.some((v) => Math.abs(v - 1) > 1e-4)) node.setScale(scale);
      own = { ...mesh, pos: place(mesh.pos, {}, { box }) };
      node.setMesh(shared.mesh);
      const boxes = prop.colliders.filter((c) => !c.blocks);
      if (boxes.length) {
        const { full, above } = filling(own, boxes);
        note = `fills ${Math.round(full * 100)}% of what stops you${above > 0.05 ? `, up to ${above.toFixed(2)} m above it` : ''}`;
      }
    }
    scene.addChild(node);
    console.log(`${' '.repeat(13)}${id}: ${box.join(' × ')} m${note ? `, ${note}` : ''}`);
  }
}

const PROPS = readProps();
const wanted = args.length ? args : Object.keys(FILES);
let soldier = null;
for (const name of wanted) {
  const file = FILES[name];
  if (!file) throw new Error(`models.config.mjs has no file "${name}"`);
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(name);
  const materials = new Map();
  const material = (part) => {
    if (!materials.has(part)) {
      materials.set(part, doc.createMaterial(part).setRoughnessFactor(0.8).setMetallicFactor(0)
        .setBaseColorFactor([...parseHex(file.base?.[part] ?? '#ffffff').map(toLinear), 1]));
    }
    return materials.get(part);
  };
  let made = 0;
  for (const model of file.models) {
    let mesh, tags, from;
    let stretched = '';
    const prop = file.scenery && PROPS[model.props?.[0] ?? model.id];
    const how = prop ? { box: [prop.w, prop.h, prop.d] } : file;
    if (model.shape) {
      ({ mesh, tags } = SHAPES[model.id](prop));
      from = 'built';
      const off = prop && bounds(mesh.pos).size.map((v, i) => Math.abs(v - how.box[i]));
      if (off?.some((v) => v > 0.02)) throw new Error(`${model.id} is ${off.map((v) => v.toFixed(3)).join(', ')} m off its size in propManifest.ts`);
    } else {
      const raw = path.join(SRC, `${model.id}.glb`);
      if (!fs.existsSync(raw)) {
        console.log(`${model.id.padEnd(12)} skipped: no ${path.relative(ROOT, raw)}`);
        continue;
      }
      const source = await readRaw(raw, model.colors);
      const { size: was } = bounds(source.mesh.pos);
      source.mesh.pos = place(source.mesh.pos, model, how);
      if (prop) {
        const { size: is } = bounds(source.mesh.pos);
        const by = (across(was, is) || (model.turn ?? 0) % 180 ? [was[2], was[1], was[0]] : was).map((v, i) => is[i] / v);
        const mean = Math.cbrt(by[0] * by[1] * by[2]);
        stretched = `stretched ${by.map((v) => (v / mean).toFixed(2)).join(' × ')}`;
      }
      if (model.trunk) leafOut(source.mesh, source.tags, model.colors);
      const few = await reduce(source.mesh, source.tags, model.tris);
      mesh = few === source.mesh ? compact(few) : few;
      tags = paint(mesh, source.mesh, source.tags);
      // (Reducing nibbles at the corners: stretched again, it reaches every side of its box.)
      if (how.fill || how.box) mesh.pos = place(mesh.pos, {}, how);
      from = source.mesh.tri.length / 3;
    }
    const count = mesh.tri.length / 3;
    let note = '';
    if (file.bodies) {
      soldier ??= await readSoldier();
      const fitted = fitLimbs(mesh.pos, soldier.joints, soldier.tip);
      mesh.pos = fitted.pos;
      const weights = borrowWeights(mesh, soldier, { hipY: soldier.joints['UpperLeg.R'][1] });
      if (weights.some((w) => w.some(([j]) => j >= soldier.count) || Math.abs(w.reduce((s, [, a]) => s + a, 0) - 1) > 1e-3)) throw new Error(`${model.id}: a corner has no bones`);
      const node = doc.createNode(model.id);
      let colors = model.colors;
      if (file.helmets) {
        // The gear on the head is the helmet, a material of its own: its colour can be chosen.
        const chin = model.helmetFrom ?? soldier.joints.Head[1] - 0.05;
        colors = [...model.colors, ...model.colors.map((c) => ({ ...c, part: c.part === 'Gear' ? 'Helmet' : null, to: '#ffffff' }))];
        tags.forEach((tag, t) => {
          const y = [0, 1, 2].reduce((s, k) => s + mesh.pos[mesh.tri[t * 3 + k] * 3 + 1] / 3, 0);
          if (y > chin && model.colors[tag].part === 'Gear') tags[t] = tag + model.colors.length;
        });
      }
      for (const part of new Set(colors.map((c) => c.part))) {
        if (!part) continue;
        const only = colors.flatMap((c, i) => (c.part === part ? [i] : []));
        if (!tags.some((t) => only.includes(t))) throw new Error(`${model.id}: nothing came out as ${part} (check its colour in models.config.mjs)`);
        const prim = primitive(doc, buffer, mesh, tags, colors, only, weights).setMaterial(material(part));
        node.addChild(doc.createNode(`${model.id}_${part}`).setMesh(doc.createMesh(`${model.id}_${part}`).addPrimitive(prim)));
      }
      scene.addChild(node);
      note = Object.entries(fitted.report).map(([side, r]) => `${side}: arm ${(r.armUp * 100).toFixed(0)} cm up, ×${r.armLength.toFixed(2)} long, leg ${(r.legOut * 100).toFixed(0)} cm out`).join('; ');
    } else if (!file.scenery) {
      const prim = primitive(doc, buffer, mesh, tags, model.colors, model.colors.map((_, i) => i), null).setMaterial(material(name));
      scene.addChild(doc.createNode(model.id).setMesh(doc.createMesh(model.id).addPrimitive(prim)));
    }
    made++;
    const { size } = bounds(mesh.pos);
    const shares = model.colors.map((c, i) => `${c.part ?? c.from ?? c.to} ${Math.round((tags.filter((t) => t === i).length / count) * 100)}%`).join(', ');
    console.log(`${model.id.padEnd(12)} ${size.map((v) => v.toFixed(2)).join(' × ')} m  ${from} → ${count} triangles  ${shares}${stretched && `  ${stretched}`}${note ? `\n${' '.repeat(13)}${note}` : ''}`);
    if (file.scenery) addScenery(doc, buffer, scene, model, mesh, tags, material);
  }
  if (!made) continue;
  fs.mkdirSync(OUT, { recursive: true });
  const target = path.join(OUT, `${name}.glb`);
  const bytes = await io.writeBinary(doc);
  if (bytes.length / 1024 > file.limitKB) throw new Error(`${name}.glb would be ${(bytes.length / 1024).toFixed(0)} KB, over its limit of ${file.limitKB} KB`);
  fs.writeFileSync(target, bytes);
  console.log(`→ ${path.relative(ROOT, target)} (${(bytes.length / 1024).toFixed(0)} KB, limit ${file.limitKB})`);
}

// What the files hold now, whichever of them were built this time.
if (OUT === path.join(ROOT, 'public/models')) {
  const held = {};
  for (const name of Object.keys(FILES)) {
    const file = path.join(OUT, `${name}.glb`);
    held[name] = fs.existsSync(file) ? (await io.read(file)).getRoot().listScenes()[0].listChildren().map((n) => n.getName()) : [];
  }
  fs.writeFileSync(MANIFEST, `// GENERATED by scripts/build-models.mjs: do not edit.
// The generated models that exist, by the file they're in (public/models/<file>.glb).

export const MODELS = {
${Object.entries(held).map(([name, ids]) => `  ${name}: [${ids.map((id) => `'${id}'`).join(', ')}],`).join('\n')}
} as const satisfies Record<string, readonly string[]>;
`);
}
