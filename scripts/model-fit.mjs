/**
 * Geometry for build-models.mjs: turning a generated model (any size, any triangle count, a painted
 * texture) into one the game can use (metres, few triangles, a handful of flat colours), and hanging a
 * generated body on the soldier's skeleton.
 *
 * A mesh here is { pos: number[] (xyz), tri: number[] (three corners each) }, corners shared by position.
 */

import { MeshoptSimplifier } from 'meshoptimizer';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const at = (list, i) => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];

/** The same numbers every run, so a rebuild of the same files gives the same models */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bounds(pos) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    min[i % 3] = Math.min(min[i % 3], pos[i]);
    max[i % 3] = Math.max(max[i % 3], pos[i]);
  }
  return { min, max, size: sub(max, min) };
}

function faceNormal(mesh, t) {
  const [a, b, c] = [0, 1, 2].map((k) => at(mesh.pos, mesh.tri[t * 3 + k]));
  const n = cross(sub(b, a), sub(c, a));
  const len = Math.hypot(...n);
  return { n: len ? n.map((v) => v / len) : [0, 1, 0], area: len / 2 };
}

/** Joins corners at the same place, and drops triangles that have no area. `tag`: a value per triangle, kept in step. */
export function weld(pos, tri, tags = null) {
  const { size } = bounds(pos);
  const step = Math.max(...size) * 1e-5 || 1;
  const seen = new Map();
  const outPos = [];
  const map = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const key = `${Math.round(pos[i * 3] / step)},${Math.round(pos[i * 3 + 1] / step)},${Math.round(pos[i * 3 + 2] / step)}`;
    let to = seen.get(key);
    if (to === undefined) {
      seen.set(key, (to = outPos.length / 3));
      outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
    map.push(to);
  }
  const outTri = [];
  const outTags = [];
  for (let t = 0; t < tri.length / 3; t++) {
    const [a, b, c] = [map[tri[t * 3]], map[tri[t * 3 + 1]], map[tri[t * 3 + 2]]];
    if (a === b || b === c || a === c) continue;
    outTri.push(a, b, c);
    if (tags) outTags.push(tags[t]);
  }
  return { mesh: { pos: outPos, tri: outTri }, tags: outTags };
}

/** Drops specks: pieces joined to nothing else with less than `share` of the whole surface. */
export function dropSpecks(mesh, tags, share = 0.002) {
  const parent = Array.from({ length: mesh.pos.length / 3 }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let t = 0; t < mesh.tri.length; t += 3) {
    parent[find(mesh.tri[t])] = find(mesh.tri[t + 1]);
    parent[find(mesh.tri[t + 1])] = find(mesh.tri[t + 2]);
  }
  const area = new Map();
  let total = 0;
  for (let t = 0; t < mesh.tri.length / 3; t++) {
    const a = faceNormal(mesh, t).area;
    const root = find(mesh.tri[t * 3]);
    area.set(root, (area.get(root) ?? 0) + a);
    total += a;
  }
  const tri = [];
  const kept = [];
  for (let t = 0; t < mesh.tri.length / 3; t++) {
    if (area.get(find(mesh.tri[t * 3])) < total * share) continue;
    tri.push(...mesh.tri.slice(t * 3, t * 3 + 3));
    kept.push(tags[t]);
  }
  return { mesh: { pos: mesh.pos, tri }, tags: kept };
}

/** Points spread evenly over a surface, to look up what's nearest: { p, n, t (triangle), w (its corners' shares) } */
export function scatter(mesh, count, seed = 1) {
  const random = seeded(seed);
  const faces = Array.from({ length: mesh.tri.length / 3 }, (_, t) => faceNormal(mesh, t));
  const total = faces.reduce((s, f) => s + f.area, 0);
  const points = [];
  let owed = 0;
  faces.forEach((f, t) => {
    owed += (f.area / total) * count;
    // (At least one each, so no small detail is left out.)
    const n = Math.max(1, Math.floor(owed));
    owed -= n;
    const [a, b, c] = [0, 1, 2].map((k) => at(mesh.pos, mesh.tri[t * 3 + k]));
    for (let i = 0; i < n; i++) {
      let [u, v] = [random(), random()];
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const w = [1 - u - v, u, v];
      points.push({ p: [0, 1, 2].map((k) => a[k] * w[0] + b[k] * w[1] + c[k] * w[2]), n: f.n, t, w });
    }
  });
  return points;
}

/** The points nearest a place, found through a grid of cells */
export class Nearby {
  constructor(points, cell) {
    this.cell = cell;
    this.cells = new Map();
    for (const point of points) {
      const key = this.key(point.p.map((v) => Math.floor(v / cell)));
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push(point);
    }
  }

  key(c) { return `${c[0]},${c[1]},${c[2]}`; }

  /** Up to `k` points with the lowest `cost(point, distance)` (at least the distance; Infinity rules a point out) */
  find(p, k, cost = (_, d) => d) {
    const mid = p.map((v) => Math.floor(v / this.cell));
    let best = [];
    for (let r = 0; r < 200; r++) {
      for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) {
        if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
        for (const q of this.cells.get(this.key([mid[0] + x, mid[1] + y, mid[2] + z])) ?? []) {
          const c = cost(q, Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]));
          if (c < Infinity) best.push({ q, c });
        }
      }
      best.sort((a, b) => a.c - b.c);
      best = best.slice(0, k);
      // Anything further out is at least r cells away.
      if (best.length === k && best[k - 1].c <= r * this.cell) break;
    }
    return best;
  }
}

/** Fewer triangles, holding on to the edges between colours. `tags`: a colour number per triangle. */
export async function reduce(mesh, tags, target) {
  if (mesh.tri.length / 3 <= target) return mesh;
  await MeshoptSimplifier.ready;
  const count = mesh.pos.length / 3;
  // Each corner's mix of colours, which the simplifier tries to keep.
  const kinds = Math.min(8, tags.reduce((most, t) => Math.max(most, t), 0) + 1);
  const mix = new Float32Array(count * kinds);
  const uses = new Float32Array(count);
  mesh.tri.forEach((v, i) => {
    const k = tags[Math.floor(i / 3)];
    if (k < kinds) mix[v * kinds + k]++;
    uses[v]++;
  });
  for (let v = 0; v < count; v++) for (let k = 0; k < kinds; k++) mix[v * kinds + k] /= uses[v] || 1;
  const run = (goal) => MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(mesh.tri), new Float32Array(mesh.pos), 3, mix, kinds, new Array(kinds).fill(0.4), null, goal * 3, 1,
  )[0];
  const out = run(target);
  if (out.length / 3 > target * 1.02) throw new Error(`stuck at ${out.length / 3} triangles, wanted ${target}: the mesh is too broken up to reduce`);
  return compact({ pos: mesh.pos, tri: [...out] });
}

/** Without the corners nothing uses */
export function compact(mesh) {
  const map = new Map();
  const pos = [];
  const tri = mesh.tri.map((v) => {
    if (!map.has(v)) {
      map.set(v, pos.length / 3);
      pos.push(...at(mesh.pos, v));
    }
    return map.get(v);
  });
  return { pos, tri };
}

/** Each triangle's colour number: the commonest of the nearest places on the original, then lone odd ones out join their neighbours. */
export function paint(mesh, source, sourceTags) {
  const cell = Math.max(...bounds(source.pos).size) / 60;
  const cloud = new Nearby(scatter(source, 60000), cell);
  const spots = [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6], [0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]];
  const most = (list) => {
    const votes = new Map();
    for (const v of list) votes.set(v, (votes.get(v) ?? 0) + 1);
    return [...votes].sort((a, b) => b[1] - a[1])[0];
  };
  let tags = Array.from({ length: mesh.tri.length / 3 }, (_, t) => {
    const { n } = faceNormal(mesh, t);
    const corners = [0, 1, 2].map((k) => at(mesh.pos, mesh.tri[t * 3 + k]));
    // (Not from the far side of something thin: facing away costs distance.)
    const cost = (q, d) => d + cell * (1 - (q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2]));
    return most(spots.map((s) => {
      const p = [0, 1, 2].map((k) => corners[0][k] * s[0] + corners[1][k] * s[1] + corners[2][k] * s[2]);
      return sourceTags[cloud.find(p, 1, cost)[0].q.t];
    }))[0];
  });
  const edges = new Map();
  tags.forEach((_, t) => {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [mesh.tri[t * 3 + k], mesh.tri[t * 3 + ((k + 1) % 3)]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push(t);
    }
  });
  const beside = tags.map(() => []);
  for (const sharing of edges.values()) for (const t of sharing) beside[t].push(...sharing.filter((o) => o !== t));
  tags = tags.map((tag, t) => {
    if (beside[t].length < 3 || beside[t].some((o) => tags[o] === tag)) return tag;
    const [winner, votes] = most(beside[t].map((o) => tags[o]));
    return votes >= 2 ? winner : tag;
  });
  return tags;
}

// ---------------------------------------------------------------- bodies

/** Straight line through points (x → y), as a function */
function line(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  const slope = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / (points.reduce((s, p) => s + (p[0] - mx) ** 2, 0) || 1);
  return (x) => my + slope * (x - mx);
}

/** The middle of a limb in slices along it: `along(p)` is where on it, null for corners that aren't its */
function spine(pos, along, across, from, to, slices = 12) {
  const boxes = Array.from({ length: slices }, () => [Infinity, -Infinity]);
  for (let i = 0; i < pos.length / 3; i++) {
    const p = at(pos, i);
    const s = along(p);
    if (s === null || s < from || s >= to) continue;
    const box = boxes[Math.floor(((s - from) / (to - from)) * slices)];
    box[0] = Math.min(box[0], across(p));
    box[1] = Math.max(box[1], across(p));
  }
  const points = boxes.flatMap(([a, b], i) => (a <= b ? [[from + ((i + 0.5) / slices) * (to - from), (a + b) / 2]] : []));
  if (points.length < 3) throw new Error(`no limb found between ${from} and ${to} m: is it standing in a T-pose, facing the right way?`);
  return line(points);
}

/**
 * Moves a T-posed body's limbs onto the skeleton's: arms to the height, depth and length of its arms, legs
 * over its legs. The body keeps its own thickness and shape. `joints`: metres, by bone name; `tip`: how far
 * out the soldier's fingertips are.
 */
export function fitLimbs(pos, joints, tip) {
  const out = [...pos];
  const report = {};
  for (const [side, sign] of [['R', 1], ['L', -1]]) {
    const shoulder = joints[`UpperArm.${side}`];
    const wrist = joints[`Wrist.${side}`];
    if (Math.sign(shoulder[0]) !== sign) throw new Error('the skeleton faces the wrong way');
    const reach = pos.reduce((far, x, i) => (i % 3 === 0 ? Math.max(far, x * sign) : far), -Infinity);
    if (reach < 0.45) throw new Error(`the ${side} arm only reaches ${reach.toFixed(2)} m out: it isn't in a T-pose`);
    const root = Math.abs(shoulder[0]);
    const armFrom = root + (reach - root) * 0.3;
    const armTo = root + (reach - root) * 0.75;
    const along = (p) => (p[0] * sign > 0 ? p[0] * sign : null);
    const armY = spine(pos, along, (p) => p[1], armFrom, armTo);
    const armZ = spine(pos, along, (p) => p[2], armFrom, armTo);
    const boneAt = (k) => (x) => shoulder[k] + (wrist[k] - shoulder[k]) * ((x - root) / (Math.abs(wrist[0]) - root));

    const hip = joints[`UpperLeg.${side}`];
    const ankle = joints[`Foot.${side}`];
    const down = (p) => (p[0] * sign > 0 ? p[1] : null);
    const legFrom = hip[1] * 0.2;
    const legTo = hip[1] * 0.78;
    const legX = spine(pos, down, (p) => p[0], legFrom, legTo);
    const legZ = spine(pos, down, (p) => p[2], legFrom, legTo);
    const thigh = (k) => (y) => ankle[k] + (hip[k] - ankle[k]) * ((y - ankle[1]) / (hip[1] - ankle[1]));
    report[side] = {
      armUp: boneAt(1)(armFrom) - armY(armFrom), armLength: (tip - root) / (reach - root), legOut: (thigh(0)(legFrom) - legX(legFrom)) * sign,
    };

    for (let i = 0; i < pos.length / 3; i++) {
      const [x, y, z] = at(pos, i);
      if (x * sign <= 0) continue;
      const far = x * sign;
      const arm = smooth(root * 0.8, armFrom, far) * smooth(hip[1], hip[1] + 0.2, y);
      const stretched = far > root ? root + (far - root) * ((tip - root) / (reach - root)) : far;
      const leg = 1 - smooth(hip[1] * 0.75, hip[1], y);
      out[i * 3] = x + (stretched - far) * sign * arm + (thigh(0)(y) - legX(y)) * leg;
      out[i * 3 + 1] = y + (boneAt(1)(stretched) - armY(far)) * arm;
      out[i * 3 + 2] = z + (boneAt(2)(stretched) - armZ(far)) * arm + (thigh(2)(y) - legZ(y)) * leg;
    }
  }
  return { pos: out, report };
}

/**
 * Which bones move each corner: those of the nearest places on the soldier (the same side of the body,
 * facing the same way), smoothed over the surface. `soldier`: { mesh, bones: per corner [joint, weight][] }.
 * Returns four [joint, weight] per corner, adding up to 1.
 */
export function borrowWeights(mesh, soldier, { rounds = 3, hipY = 0.92 } = {}) {
  const cloud = new Nearby(scatter(soldier.mesh, 80000), 0.02);
  const count = mesh.pos.length / 3;
  const normals = Array.from({ length: count }, () => [0, 0, 0]);
  const beside = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < mesh.tri.length / 3; t++) {
    const { n, area } = faceNormal(mesh, t);
    const corners = mesh.tri.slice(t * 3, t * 3 + 3);
    for (const v of corners) {
      for (let k = 0; k < 3; k++) normals[v][k] += n[k] * area;
      for (const o of corners) if (o !== v) beside[v].add(o);
    }
  }
  let weights = Array.from({ length: count }, (_, v) => {
    const p = at(mesh.pos, v);
    const len = Math.hypot(...normals[v]) || 1;
    const n = normals[v].map((c) => c / len);
    const near = cloud.find(p, 6, (q, d) => {
      // Not the other leg.
      if (p[1] < hipY && Math.abs(p[0]) > 0.015 && q.p[0] * p[0] < 0) return Infinity;
      return d + 0.03 * (1 - (q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2]));
    });
    const sum = new Map();
    for (const { q, c } of near) {
      const share = 1 / (c + 0.004);
      q.w.forEach((w, k) => {
        for (const [joint, amount] of soldier.bones[soldier.mesh.tri[q.t * 3 + k]]) sum.set(joint, (sum.get(joint) ?? 0) + amount * w * share);
      });
    }
    return normalise(sum);
  });
  for (let r = 0; r < rounds; r++) {
    weights = weights.map((own, v) => {
      if (!beside[v].size) return own;
      const sum = new Map([...own].map(([j, w]) => [j, w * 0.5]));
      for (const o of beside[v]) for (const [j, w] of weights[o]) sum.set(j, (sum.get(j) ?? 0) + (w * 0.5) / beside[v].size);
      return sum;
    });
  }
  return weights.map((w) => {
    const top = [...normalise(new Map([...w].sort((a, b) => b[1] - a[1]).slice(0, 4)))];
    while (top.length < 4) top.push([0, 0]);
    return top;
  });
}

function normalise(weights) {
  const total = [...weights.values()].reduce((s, w) => s + w, 0) || 1;
  return new Map([...weights].map(([j, w]) => [j, w / total]));
}
