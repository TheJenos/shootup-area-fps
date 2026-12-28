/**
 * Turns the generated models listed in models.config.mjs (raw files in assets-src/generated/<id>.glb) into
 *   public/models/items.glb, zombies.glb ...   one node per model, named by id, in metres, no textures:
 *                                              a few flat colours baked into the corners
 * Things have their base centred on the origin. Bodies are fitted to the soldier's skeleton: each comes as
 * one mesh per material ("walker_Skin"), facing -Z like Soldier.glb, with the bones that move each corner
 * (JOINTS_0 numbers are the order of Soldier.glb's skin) but no skeleton of its own; the game hangs it on
 * the one it already has. Shading is flat, so no normals are stored.
 * Cover is stretched to fill a 1 m cube (long side along x), for world.ts to stretch to each box it stands for.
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

/** Turned, sized and stood on the ground at the origin */
function place(pos, model, { bodies, fill }) {
  const turn = ((model.turn ?? 0) + (bodies ? 180 : 0)) * (Math.PI / 180);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const turned = [];
  for (let i = 0; i < pos.length; i += 3) turned.push(pos[i] * cos + pos[i + 2] * sin, pos[i + 1], -pos[i] * sin + pos[i + 2] * cos);
  const { min, max, size } = bounds(turned);
  if (fill && size[2] > size[0] * 1.05) return place(pos, { ...model, turn: (model.turn ?? 0) + 90 }, { fill });
  const scale = fill ? size.map((v) => 1 / v) : new Array(3).fill(bodies ? model.height / size[1] : model.size / Math.max(...size));
  const mid = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  return turned.map((v, i) => (v - mid[i % 3]) * scale[i % 3]);
}

/** One mesh with a colour per triangle (and bones per corner): corners are shared where all of that is the same. */
function primitive(doc, buffer, mesh, tags, colors, only, weights) {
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
        color.push(...parseHex(colors[tag].to ?? colors[tag].from).map((c) => Math.round(toLinear(c) * 65535)), 65535);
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
    if (model.shape) {
      ({ mesh, tags } = SHAPES[model.id]());
      from = 'built';
    } else {
      const raw = path.join(SRC, `${model.id}.glb`);
      if (!fs.existsSync(raw)) {
        console.log(`${model.id.padEnd(12)} skipped: no ${path.relative(ROOT, raw)}`);
        continue;
      }
      const source = await readRaw(raw, model.colors);
      source.mesh.pos = place(source.mesh.pos, model, file);
      const few = await reduce(source.mesh, source.tags, model.tris);
      mesh = few === source.mesh ? compact(few) : few;
      tags = paint(mesh, source.mesh, source.tags);
      // (Reducing nibbles at the corners: stretched again, cover reaches every side of its box.)
      if (file.fill) mesh.pos = place(mesh.pos, model, file);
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
    } else {
      const prim = primitive(doc, buffer, mesh, tags, model.colors, model.colors.map((_, i) => i), null).setMaterial(material(name));
      scene.addChild(doc.createNode(model.id).setMesh(doc.createMesh(model.id).addPrimitive(prim)));
    }
    made++;
    const { size } = bounds(mesh.pos);
    const shares = model.colors.map((c, i) => `${c.part ?? c.from ?? c.to} ${Math.round((tags.filter((t) => t === i).length / count) * 100)}%`).join(', ');
    console.log(`${model.id.padEnd(12)} ${size.map((v) => v.toFixed(2)).join(' × ')} m  ${from} → ${count} triangles  ${shares}${note ? `\n${' '.repeat(13)}${note}` : ''}`);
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
