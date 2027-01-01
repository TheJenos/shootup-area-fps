/**
 * Things with straight edges, built here: a generated mesh comes out crumpled at this few triangles. Cover (after its
 * concept picture) fills a 1 m cube standing on the origin (long side along x), for world.ts to stretch. Scenery is
 * made in metres, to the size and collision boxes it has in propManifest.ts. Each comes as
 * { mesh: { pos, tri }, tags }: a tag is the place of its colour in models.config.mjs.
 */

function builder() {
  const pos = [];
  const tri = [];
  const tags = [];
  /** Corners counter-clockwise seen from the outside */
  const quad = (tag, ...corners) => {
    const at = pos.length / 3;
    pos.push(...corners.flat());
    tri.push(at, at + 1, at + 2, at, at + 2, at + 3);
    tags.push(tag, tag);
  };
  /** From corner to corner; `skip`: sides nobody sees, of '+x -x +y -y +z -z' */
  const block = (tag, [x0, y0, z0], [x1, y1, z1], skip = '') => {
    if (!skip.includes('+x')) quad(tag, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    if (!skip.includes('-x')) quad(tag, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!skip.includes('+y')) quad(tag, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!skip.includes('-y')) quad(tag, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    if (!skip.includes('+z')) quad(tag, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (!skip.includes('-z')) quad(tag, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  };
  /** Any flat shape without dents, corners counter-clockwise seen from the outside */
  const poly = (tag, corners) => {
    const at = pos.length / 3;
    pos.push(...corners.flat());
    for (let i = 2; i < corners.length; i++) {
      tri.push(at, at + i - 1, at + i);
      tags.push(tag);
    }
  };
  /**
   * The skin between two rings of as many corners, each going round counter-clockwise seen from the second one's side.
   * `tag` may be a function of the place in the ring, null for nothing there.
   */
  const loft = (tag, from, to) => from.forEach((_, i) => {
    const n = (i + 1) % from.length;
    const what = typeof tag === 'function' ? tag(i) : tag;
    // (Split from the first ring's next corner to the second one's own: right for a second ring turned half a step on.)
    if (what !== null) quad(what, from[n], to[n], to[i], from[i]);
  });
  return { quad, block, poly, loft, done: () => ({ mesh: { pos, tri }, tags }) };
}

/** The four upright sides: [along, out] on each, turned a quarter at a time */
const SIDES = [0, 1, 2, 3].map((n) => (a, y, out) => [[a, y, out], [out, y, -a], [-a, y, -out], [-out, y, a]][n]);

/** Colours: body, rings, lid */
function barrel() {
  const { quad, done } = builder();
  const N = 16;
  const ring = (y, r) => Array.from({ length: N }, (_, i) => [Math.sin((i / N) * Math.PI * 2) * r, y, Math.cos((i / N) * Math.PI * 2) * r]);
  // [height, radius] going up, and the colour of the band that ends there
  const profile = [
    [0, 0.5], [0.04, 0.5, 1], [0.05, 0.47, 1], [0.32, 0.47, 0], [0.35, 0.5, 1], [0.38, 0.47, 1],
    [0.63, 0.47, 0], [0.66, 0.5, 1], [0.69, 0.47, 1], [0.95, 0.47, 0], [0.96, 0.5, 1], [1, 0.5, 1], [0.98, 0.455, 1],
  ];
  for (let k = 1; k < profile.length; k++) {
    const [low, high] = [ring(profile[k - 1][0], profile[k - 1][1]), ring(profile[k][0], profile[k][1])];
    for (let i = 0; i < N; i++) quad(profile[k][2], low[i], low[(i + 1) % N], high[(i + 1) % N], high[i]);
  }
  const lid = ring(0.98, 0.455);
  for (let i = 0; i < N / 2 - 1; i++) quad(2, lid[i], lid[i + 1], lid[N - 2 - i], lid[N - 1 - i]);
  return done();
}

/** Colours: frame, planks, every other plank */
function crate() {
  const { quad, block, done } = builder();
  const [e, w, deep] = [0.5, 0.11, 0.465];
  const PLANKS = 6;
  const inner = e - w;
  for (const at of SIDES) {
    for (let i = 0; i < PLANKS; i++) {
      const [a, b] = [i, i + 1].map((n) => -inner + (2 * inner * n) / PLANKS);
      quad(1 + (i % 2), at(a, w, deep), at(b, w, deep), at(b, 1 - w, deep), at(a, 1 - w, deep));
    }
    // The board across, corner to corner
    const [t, out] = [0.075, 0.488];
    const line = [[-inner, w], [-inner + t, w], [inner, 1 - w - t], [inner, 1 - w], [inner - t, 1 - w], [-inner, w + t]];
    const p = (i, o) => at(line[i][0], line[i][1], o);
    quad(0, p(0, out), p(1, out), p(2, out), p(3, out));
    quad(0, p(0, out), p(3, out), p(4, out), p(5, out));
    quad(0, p(1, deep), p(2, deep), p(2, out), p(1, out));
    quad(0, p(4, deep), p(5, deep), p(5, out), p(4, out));
  }
  // The lid hardly sinks in: people stand on it.
  for (let i = 0; i < PLANKS; i++) {
    const [a, b] = [i, i + 1].map((n) => -inner + (2 * inner * n) / PLANKS);
    quad(1 + (i % 2), [a, 0.985, inner], [b, 0.985, inner], [b, 0.985, -inner], [a, 0.985, -inner]);
  }
  for (const y of [0, 1 - w]) {
    const under = y ? '' : '-y';
    for (const s of [-1, 1]) {
      const [n, f] = [Math.min(s * e, s * inner), Math.max(s * e, s * inner)];
      block(0, [-e, y, n], [e, y + w, f], under);
      block(0, [n, y, -inner], [f, y + w, inner], `${under}+z-z`);
    }
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    block(0, [Math.min(x * e, x * inner), w, Math.min(z * e, z * inner)], [Math.max(x * e, x * inner), 1 - w, Math.max(z * e, z * inner)], '+y-y');
  }
  return done();
}

/** Colours: frame, walls, the slopes of their ribs, door bars. The map stretches it to about 6 × 2.6 × 2.4 m. */
function container() {
  const { quad, block, done } = builder();
  const [post, rail] = [0.022, 0.055];
  const RIBS = 14;
  const [near, far] = [0.496, 0.478];
  const x0 = -0.5 + post;
  const step = (1 - 2 * post) / RIBS;
  for (const s of [1, -1]) {
    const wall = (tag, a, da, b, db) => quad(tag, [a * s, rail, da * s], [b * s, rail, db * s], [b * s, 1 - rail, db * s], [a * s, 1 - rail, da * s]);
    for (let i = 0; i < RIBS; i++) {
      const a = x0 + i * step;
      wall(1, a, near, a + step * 0.38, near);
      wall(2, a + step * 0.38, near, a + step * 0.5, far);
      wall(1, a + step * 0.5, far, a + step * 0.88, far);
      wall(2, a + step * 0.88, far, a + step, near);
    }
    // One end is a plain wall, the other two doors with their bars.
    const end = (tag, a, b, y0, y1, out) => quad(tag, [out * s, y0, -a * s], [out * s, y0, -b * s], [out * s, y1, -b * s], [out * s, y1, -a * s]);
    const deep = 0.492;
    if (s < 0) {
      for (let i = 0; i < 6; i++) end(1 + (i % 2), -0.45 + i * 0.15, -0.3 + i * 0.15, rail, 1 - rail, deep);
    } else {
      end(1, -0.45, -0.008, rail, 1 - rail, deep);
      end(2, -0.008, 0.008, rail, 1 - rail, deep);
      end(1, 0.008, 0.45, rail, 1 - rail, deep);
      for (const z of [-0.34, -0.13, 0.13, 0.34]) {
        block(3, [deep, rail, z - 0.012], [0.499, 1 - rail, z + 0.012], '-x+y-y');
        block(3, [deep, 0.36, z - 0.05], [0.4995, 0.41, z + 0.05], '-x');
      }
    }
  }
  for (let i = 0; i < RIBS; i++) quad(1 + (i % 2), [x0 + i * step, 0.99, 0.46], [x0 + (i + 1) * step, 0.99, 0.46], [x0 + (i + 1) * step, 0.99, -0.46], [x0 + i * step, 0.99, -0.46]);
  for (const y of [0, 1 - rail]) {
    for (const s of [-1, 1]) {
      block(0, [-0.5, y, Math.min(s * 0.5, s * 0.45)], [0.5, y + rail, Math.max(s * 0.5, s * 0.45)], y ? '' : '-y');
      block(0, [Math.min(s * 0.5, s * (0.5 - post)), y, -0.45], [Math.max(s * 0.5, s * (0.5 - post)), y + rail, 0.45], y ? '+z-z' : '+z-z-y');
    }
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    block(0, [Math.min(x * 0.5, x * (0.5 - post)), rail, Math.min(z * 0.5, z * 0.45)], [Math.max(x * 0.5, x * (0.5 - post)), 1 - rail, Math.max(z * 0.5, z * 0.45)], '+y-y');
  }
  return done();
}

/** Three stacked. Colours: boards, every other board, blocks, the dark inside (no seeing through: bullets stop here) */
function pallets() {
  const { block, done } = builder();
  const LAYERS = 3;
  const BOARDS = 6;
  const tall = 1 / LAYERS;
  const [deck, foot] = [0.06, 0.05];
  block(3, [-0.44, 0, -0.44], [0.44, 0.96, 0.44], '+y-y');
  for (let n = 0; n < LAYERS; n++) {
    const y = n * tall;
    const [top, under] = [y + tall, y + foot];
    const pitch = 1 / BOARDS;
    for (let i = 0; i < BOARDS; i++) {
      const a = -0.5 + i * pitch + (i ? 0.012 : 0);
      block((i + n) % 2, [a, top - deck, -0.5], [-0.5 + (i + 1) * pitch - (i < BOARDS - 1 ? 0.012 : 0), top, 0.5]);
    }
    for (const z of [-0.5, -0.09, 0.32]) {
      block((n + 1) % 2, [-0.5, y, z], [0.5, under, z + 0.18], n ? '' : '-y');
      for (const x of [-0.495, -0.09, 0.315]) {
        if (x === -0.09 && z === -0.09) continue; // inside
        block(2, [x, under, z + 0.005], [x + 0.18, top - deck, z + 0.175], '+y-y');
      }
    }
  }
  return done();
}

/** Three rows laid like bricks. Colours: bags, every other bag, the folded ends. About 3 × 1.1 × 0.9 m. */
function sandbags() {
  const { quad, done } = builder();
  const ROWS = 3;
  const tall = 1 / ROWS;
  // Half a bag end on: [height, depth] round its edge, as parts of its half sizes
  const round = [[-1, -0.7], [-1, 0.7], [-0.6, 0.96], [0, 1], [0.6, 0.96], [1, 0.7], [1, -0.7], [0.6, -0.96], [0, -1], [-0.6, -0.96]];
  const bag = (tag, x0, x1, row, deep) => {
    const mid = (row + 0.5) * tall;
    // (A little taller than its row, so no light shows between the rows, but not at the top or bottom.)
    const up = tall / 2 + (row < ROWS - 1 ? 0.012 : 0);
    const down = tall / 2 + (row ? 0.012 : 0);
    const end = Math.min(0.045, (x1 - x0) / 4);
    const rings = [[x0, 0.62], [x0 + end, 1], [x1 - end, 1], [x1, 0.62]].map(([x, s]) =>
      round.map(([y, z]) => [x, mid + y * (y > 0 ? up : down) * (s < 1 ? 0.7 : 1), z * deep * (s < 1 ? 0.82 : 1)]));
    for (let k = 1; k < rings.length; k++) {
      for (let i = 0; i < round.length; i++) {
        const n = (i + 1) % round.length;
        quad(k === 2 ? tag : 2, rings[k - 1][i], rings[k][i], rings[k][n], rings[k - 1][n]);
      }
    }
    for (const [ring, flip] of [[rings[0], false], [rings[3], true]]) {
      for (let i = 0; i < round.length / 2 - 1; i++) {
        const c = [ring[i], ring[i + 1], ring[round.length - 2 - i], ring[round.length - 1 - i]];
        quad(2, ...(flip ? c.reverse() : c));
      }
    }
  };
  for (let row = 0; row < ROWS; row++) {
    const cuts = row % 2 ? [-0.5, -0.33, 0, 0.33, 0.5] : [-0.5, -0.17, 0.17, 0.5];
    for (let i = 1; i < cuts.length; i++) bag((row + i) % 2, cuts[i - 1] - (i > 1 ? 0.012 : 0), cuts[i] + (i < cuts.length - 1 ? 0.012 : 0), row, row % 2 ? 0.48 : 0.5);
  }
  return done();
}

// ---------------------------------------------------------------- scenery

/** A level rectangle at height y with its corners cut off, `x` and `z` from the middle, as a ring for loft */
const plan = (y, x, z, cut) => [
  [cut - x, y, z], [x - cut, y, z], [x, y, z - cut], [x, y, cut - z], [x - cut, y, -z], [cut - x, y, -z], [-x, y, cut - z], [-x, y, z - cut],
];

/** A level round ring */
const round = (y, r, n, cx = 0, cz = 0) => Array.from({ length: n }, (_, i) => [cx + Math.sin((i / n) * Math.PI * 2) * r, y, cz + Math.cos((i / n) * Math.PI * 2) * r]);

/** The part of a flat shape (corners [a, y]) where from ≤ a + y ≤ to */
function slantedPart(shape, from, to) {
  const keep = (corners, side) => corners.flatMap((p, i) => {
    const n = corners[(i + 1) % corners.length];
    const [here, next] = [side(p), side(n)];
    const cross = here * next < 0 ? [[0, 1].map((k) => p[k] + ((n[k] - p[k]) * here) / (here - next))] : [];
    return here >= 0 ? [p, ...cross] : cross;
  });
  return keep(keep(shape, ([a, y]) => a + y - from), ([a, y]) => to - a - y);
}

/** A water-filled road barrier, long side along z. Colours: paint, stripes, dark, the paint of its foot */
function barrier({ w, d, h }) {
  const { block, poly, loft, done } = builder();
  const [x, z] = [w / 2, d / 2];
  // Foot, body and rounded top: never more than a few centimetres inside the box
  const rings = [
    [plan(0, x - 0.005, z, 0.05)], [plan(0.17, x - 0.005, z, 0.05), 3], [plan(0.23, x - 0.04, z - 0.035, 0.07), 3],
    [plan(0.88, x - 0.055, z - 0.045, 0.07), 0], [plan(h - 0.05, x - 0.11, z - 0.1, 0.05), 0],
  ];
  for (let i = 1; i < rings.length; i++) loft(rings[i][1], rings[i - 1][0], rings[i][0]);
  poly(0, rings.at(-1)[0]);
  // A striped board on each long side
  const [half, low, high, step] = [z - 0.12, 0.33, 0.82, 0.235];
  const board = [[-half, low], [half, low], [half, high], [-half, high]];
  for (const s of [1, -1]) {
    const at = ([a, y], out) => [s * out, y, -s * a];
    const [face, back] = [x - 0.012, x - 0.07];
    for (let k = 0, from = low - half; from < high + half; k++, from += step) {
      const part = slantedPart(board, from, from + step);
      if (part.length > 2) poly(k % 2, part.map((p) => at(p, face)));
    }
    board.forEach((p, i) => {
      const n = board[(i + 1) % 4];
      poly(1, [at(p, back), at(n, back), at(n, face), at(p, face)]);
    });
    // Slots for a forklift
    for (const a of [-0.42, 0.42]) poly(2, [[a - 0.16, 0], [a + 0.16, 0], [a + 0.13, 0.11], [a - 0.13, 0.11]].map((p) => at(p, x)));
  }
  // The rib that hooks into the next one
  for (const s of [1, -1]) block(1, [-0.11, 0.23, Math.min(s * z, s * (z - 0.06))], [0.11, 0.86, Math.max(s * z, s * (z - 0.06))], s > 0 ? '-z' : '+z');
  // A grip along the top, between the caps it's filled through
  const top = h - 0.05;
  loft(3, plan(top, 0.16, 0.42, 0.04), plan(h, 0.13, 0.39, 0.04));
  poly(0, plan(h, 0.13, 0.39, 0.04));
  for (const s of [1, -1]) {
    const cap = [0, 0.045].map((up) => round(top + up, 0.1 - up * 0.3, 8, 0, s * 0.6));
    loft(2, cap[0], cap[1]);
    poly(2, cap[1]);
  }
  return done();
}

/** Long side along z. Colours: painted steel, its ribs, its shaded foot; lid, lid ridges, dark, light */
function dumpster({ w, d, h }) {
  const { block, poly, loft, done } = builder();
  const [x, z] = [w / 2, d / 2];
  const [LID, RIDGE, DARK, LIGHT] = [3, 4, 5, 6];
  const [floor, rim, lid] = [0.16, 1.24, 1.38];
  loft(DARK, plan(0, x - 0.09, z - 0.09, 0.05), plan(floor, x - 0.07, z - 0.07, 0.05));
  loft(2, plan(floor, x - 0.07, z - 0.07, 0.05), plan(0.3, x - 0.06, z - 0.06, 0.05));
  loft(0, plan(0.3, x - 0.06, z - 0.06, 0.05), plan(rim, x - 0.045, z - 0.045, 0.05));
  loft(1, plan(rim, x - 0.045, z - 0.045, 0.05), plan(rim + 0.03, x, z, 0.05));
  loft(1, plan(rim + 0.03, x, z, 0.05), plan(lid, x, z, 0.05));
  // (Dark, as only slits of it show between the lids: a light one glitters from afar)
  poly(DARK, plan(lid, x, z, 0.05));
  for (const s of [1, -1]) {
    // Ribs down the long sides, the pockets it's lifted by on the ends
    for (const at of [-1.2, -0.6, 0, 0.6, 1.2]) block(1, [Math.min(s * (x - 0.075), s * (x - 0.01)), 0.22, at - 0.07], [Math.max(s * (x - 0.075), s * (x - 0.01)), rim, at + 0.07], `${s > 0 ? '-x' : '+x'}+y`);
    block(1, [-0.86, 0.66, Math.min(s * (z - 0.07), s * (z - 0.005))], [0.86, 0.92, Math.max(s * (z - 0.07), s * (z - 0.005))], s > 0 ? '-z' : '+z');
    for (const at of [-0.55, 0.55]) block(DARK, [at - 0.2, 0.72, Math.min(s * (z - 0.02), s * z)], [at + 0.2, 0.86, Math.max(s * (z - 0.02), s * z)], `${s > 0 ? '-z' : '+z'}+x-x+y-y`);
    // Wheels
    for (const at of [-1.08, 1.08]) {
      const disc = (out, r = 0.14) => Array.from({ length: 8 }, (_, i) => [s * out, 0.13 + Math.cos(((i + 0.5) / 8) * Math.PI * 2) * r, at + s * Math.sin(((i + 0.5) / 8) * Math.PI * 2) * r].map((v, k) => (k === 1 ? Math.max(0, v) : v)));
      loft(DARK, disc(x - 0.1), disc(x - 0.015));
      poly(DARK, disc(x - 0.015));
      poly(LIGHT, disc(x - 0.005, 0.055));
    }
    // Two lids, each with a ridge along it
    const half = z / 2 - 0.02;
    const over = (y, out, cut) => plan(y, x - out, half - out, cut).map(([a, b, c]) => [a, b, c + s * (z / 2)]);
    loft(LID, over(lid, 0.01, 0.05), over(h - 0.1, 0.02, 0.05));
    loft(LID, over(h - 0.1, 0.02, 0.05), over(h - 0.03, 0.1, 0.05));
    poly(LID, over(h - 0.03, 0.1, 0.05));
    for (const at of [-0.34, 0.34]) block(RIDGE, [-x + 0.13, h - 0.04, s * (z / 2) + at - 0.13], [x - 0.13, h, s * (z / 2) + at + 0.13], '-y');
    // A grip on each lid's edge
    for (const at of [1, -1]) block(DARK, [Math.min(s * (x - 0.05), s * x), lid + 0.04, at * (z / 2) - 0.17], [Math.max(s * (x - 0.05), s * x), lid + 0.1, at * (z / 2) + 0.17], s > 0 ? '-x' : '+x');
  }
  return done();
}

/**
 * Clipped bushes in a stone trough. Colours: leaves from light to dark (four), stone, its panels, its rim.
 * The box stops bullets right up to its top, so the leaves fill it: nearly flat on top, square at the corners, and
 * only some centimetres deep between one bush and the next.
 */
function planter({ w, d, h }) {
  const { block, poly, loft, done } = builder();
  const [x, z] = [w / 2, d / 2];
  const [STONE, PANEL, RIM] = [4, 5, 6];
  const [foot, lip, top] = [0.12, 0.52, 0.68];
  loft(RIM, plan(0, x, z, 0.08), plan(foot, x, z, 0.08));
  loft(RIM, plan(foot, x, z, 0.08), plan(foot + 0.03, x - 0.05, z - 0.05, 0.08));
  loft(STONE, plan(foot + 0.03, x - 0.05, z - 0.05, 0.08), plan(lip, x - 0.05, z - 0.05, 0.08));
  loft(RIM, plan(lip, x - 0.05, z - 0.05, 0.08), plan(lip + 0.02, x, z, 0.08));
  loft(RIM, plan(lip + 0.02, x, z, 0.08), plan(top - 0.03, x, z, 0.08));
  loft(RIM, plan(top - 0.03, x, z, 0.08), plan(top, x - 0.03, z - 0.03, 0.08));
  loft(RIM, plan(top, x - 0.03, z - 0.03, 0.08), plan(top, x - 0.2, z - 0.2, 0.06));
  for (const s of [1, -1]) {
    const out = (edge) => [Math.min(s * (edge - 0.06), s * (edge - 0.025)), Math.max(s * (edge - 0.06), s * (edge - 0.025))];
    for (const at of [-0.82, 0, 0.82]) block(PANEL, [at - 0.34, foot + 0.09, out(z)[0]], [at + 0.34, lip - 0.06, out(z)[1]], s > 0 ? '-z' : '+z');
    for (const at of [-0.44, 0.44]) block(PANEL, [out(x)[0], foot + 0.09, at - 0.34], [out(x)[1], lip - 0.06, at + 0.34], s > 0 ? '-x' : '+x');
  }
  // [from x, to x, from z, to z, top]: two rows, each bush a little into its neighbours, and no gap in one row
  // where there's one in the other
  const [mid, lap] = [0.04, 0.05];
  const bushes = [
    [-x, -0.5, mid, z, h - 0.02], [-0.5, 0.36, mid, z, h], [0.36, x, mid, z, h - 0.03],
    [-x, -0.34, -z, mid, h], [-0.34, 0.52, -z, mid, h - 0.03], [0.52, x, -z, mid, h - 0.01],
  ].map(([x0, x1, z0, z1, peak]) => [Math.max(-x, x0 - lap), Math.min(x, x1 + lap), Math.max(-z, z0 - lap), Math.min(z, z1 + lap), peak]);
  bushes.forEach(([x0, x1, z0, z1, peak], b) => {
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const uneven = (i, k) => 0.5 + 0.5 * Math.sin(i * 5.3 + b * 7.1 + k * 3.7);
    // `less` inside the bush's own box, wavering down by up to `slope`: less at the top, which people shoot over.
    // Rings are by turns one with its corners cut off and one with a corner at each corner and halfway along each
    // side, each half a step on from the last.
    const ring = (k, y, less, cut, slope = 0.02) => {
      const [ax, az] = [(x1 - x0) / 2 - less, (z1 - z0) / 2 - less];
      const [kx, kz] = [ax - cut, az - cut];
      const corners = k % 2
        ? [[0, az], [kx, kz], [ax, 0], [kx, -kz], [0, -az], [-kx, -kz], [-ax, 0], [-kx, kz]]
        : plan(0, ax, az, cut).map((p) => [p[0], p[2]]);
      return corners.map((_, i) => {
        const at = (i + Math.floor(k / 2)) % 8;
        const near = 1 - 0.05 * uneven(at, k);
        const [px, pz] = [cx + corners[at][0] * near, cz + corners[at][1] * near];
        // At its foot a bush stands back from the rim, but not from its neighbours.
        const [ex, ez] = k ? [x, z] : [x - 0.07, z - 0.07];
        return [Math.max(-ex, Math.min(ex, px)), y - slope * uneven(at + 3, k), Math.max(-ez, Math.min(ez, pz))];
      });
    };
    const rings = [
      ring(0, top, 0, 0.16), ring(1, top + 0.2, 0, 0.05, 0.1), ring(2, h - 0.14, 0, 0.13, 0.12),
      ring(3, h - 0.025, 0.03, 0.06, 0.015), ring(4, peak - 0.01, 0.17, 0.13),
    ];
    // Every triangle light or dark by itself, like clumps of leaves
    const tone = (light, i) => light + ((i * 5 + b * 3) % 7 < 3 ? 1 : 0);
    [2, 1, 1, 0].forEach((light, k) => rings[k].forEach((p, i) => {
      const [next, up, far] = [rings[k][(i + 1) % 8], rings[k + 1][i], rings[k + 1][(i + 1) % 8]];
      poly(tone(light, i * 2 + k), [p, next, up]);
      poly(tone(light, i * 2 + k + 1), [next, far, up]);
    }));
    const middle = [cx + 0.12 * (uneven(1, 5) - 0.5), peak, cz + 0.12 * (uneven(2, 5) - 0.5)];
    rings[4].forEach((p, i) => poly(tone(0, i + 2), [p, rings[4][(i + 1) % 8], middle]));
  });
  // The dark between them, seen from above
  poly(3, plan(h - 0.09, x - 0.2, z - 0.2, 0.05));
  return done();
}

/** Upright planks with rails across both sides, long side along x. Colours: planks, every other plank, every third, rails, posts, sawn tops */
function fenceWood({ w, d, h }) {
  const { quad, block, poly, done } = builder();
  const [x, z] = [w / 2, d / 2];
  const [RAIL, POST, TOP] = [3, 4, 5];
  const PLANKS = 15;
  const post = 0.13;
  // (How much lower, how slanted and how thick each is: as if nailed up by hand)
  const uneven = [3, 7, 1, 9, 4, 0, 6, 2, 8, 5, 1, 7, 3, 9, 2];
  for (let i = 0; i < PLANKS; i++) {
    const [a, b] = [i, i + 1].map((n) => -x + 0.02 + ((w - 0.04) * n) / PLANKS);
    const u = uneven[i] / 9;
    const deep = z - (i % 2 ? 0.075 : 0.055) - u * 0.01;
    const [left, right] = [h - 0.03 - u * 0.09, h - 0.03 - (1 - u) * 0.07];
    const tag = i % 3;
    const top = Math.min(left, right);
    block(tag, [a, 0, -deep], [b, top - 0.06, deep], '+y-y');
    // The top: cut at a slant, its edges broken
    const [n0, n1] = [a + 0.03, b - 0.03];
    for (const s of [1, -1]) {
      const c = [[a, top - 0.06, s * deep], [b, top - 0.06, s * deep], [n1, right, s * (deep - 0.03)], [n0, left, s * (deep - 0.03)]];
      quad(tag, ...(s > 0 ? c : c.reverse()));
    }
    quad(TOP, [n0, left, deep - 0.03], [n1, right, deep - 0.03], [n1, right, 0.03 - deep], [n0, left, 0.03 - deep]);
    quad(TOP, [b, top - 0.06, deep], [b, top - 0.06, -deep], [n1, right, 0.03 - deep], [n1, right, deep - 0.03]);
    quad(TOP, [a, top - 0.06, -deep], [a, top - 0.06, deep], [n0, left, deep - 0.03], [n0, left, 0.03 - deep]);
  }
  const posts = [-x + post, 0, x - post];
  for (const at of posts) {
    const ring = (y, in_) => [[at - post + in_, y, z - in_], [at + post - in_, y, z - in_], [at + post - in_, y, in_ - z], [at - post + in_, y, in_ - z]];
    block(POST, [at - post, 0, -z], [at + post, h - 0.06, z], '+y-y');
    const [low, high] = [ring(h - 0.06, 0), ring(h, 0.06)];
    low.forEach((p, i) => quad(TOP, p, low[(i + 1) % 4], high[(i + 1) % 4], high[i]));
    poly(TOP, high);
  }
  for (const s of [1, -1]) {
    for (const [y, tilt] of [[0.34, 0.02], [1.16, -0.02]]) {
      for (let i = 1; i < posts.length; i++) {
        const [a, b] = [posts[i - 1] + post, posts[i] - post];
        const [near, far] = [s * (z - 0.09), s * (z - 0.015)];
        const [y0, y1] = i % 2 ? [y, y + tilt] : [y + tilt, y];
        const c = (px, py, pz) => [px, py, pz];
        const tall = 0.17;
        const face = [c(a, y0, far), c(b, y1, far), c(b, y1 + tall, far), c(a, y0 + tall, far)];
        const up = [c(a, y0 + tall, far), c(b, y1 + tall, far), c(b, y1 + tall, near), c(a, y0 + tall, near)];
        const under = [c(a, y0, near), c(b, y1, near), c(b, y1, far), c(a, y0, far)];
        for (const q of [face, up, under]) quad(RAIL, ...(s > 0 ? q : q.reverse()));
      }
    }
  }
  return done();
}

/**
 * A tank lying on its side with a walkway along the top, a valve cabinet off one end, on a thin slab. Its three
 * collision boxes (tank, walkway, cabinet) are what it's built to; the slab is too thin to bump into.
 * Colours: painted steel, every other sheet of it, its ends; steel, dark steel, concrete, cabinet, red, light
 */
function tank({ w, d, colliders }) {
  const { block, poly, loft, done } = builder();
  const [STEEL, DARK, SLAB, CABINET, RED, LIGHT] = [3, 4, 5, 6, 7, 8];
  const [body, walk, box] = colliders;
  const slab = 0.05;
  // (Dark: sloping ground covers parts of it, and what's left should pass for shade)
  loft(DARK, plan(0, w / 2, d / 2, 0.3), plan(slab, w / 2 - 0.03, d / 2 - 0.03, 0.3));
  poly(DARK, plan(slab, w / 2 - 0.03, d / 2 - 0.03, 0.3));

  const [x, z] = [body.w / 2, body.d / 2];
  const at = ([a, b, c]) => [a + body.dx, b, c + body.dz];
  const solid = (tag, from, to, skip) => block(tag, at(from), at(to), skip);
  // Its outline end on: a square with rounded corners, `less` inside the tank's own
  const [low, high] = [0.2, body.h - 0.06];
  const around = (px, less) => {
    const [hz, r] = [z - 0.05 - less, 0.42 - less * 0.5];
    const corner = (cz, cy, from) => [0, 1, 2].map((k) => {
      const a = ((from + k / 2) * Math.PI) / 2;
      return at([px, cy + Math.cos(a) * r, cz + Math.sin(a) * r]);
    });
    const [y0, y1] = [low + less + r, high - less - r];
    return [...corner(hz - r, y1, 0), ...corner(hz - r, y0, 1), ...corner(r - hz, y0, 2), ...corner(r - hz, y1, 3)];
  };
  // (Nothing under the deck or on the saddles, where nobody sees it)
  const sides = (tag) => (i) => (i === 5 || i === 11 ? null : tag);
  const SHEETS = 4;
  const long = x - 0.12;
  for (let i = 0; i < SHEETS; i++) loft(sides(i % 2), around(-long + (2 * long * i) / SHEETS, 0), around(-long + (2 * long * (i + 1)) / SHEETS, 0));
  for (const s of [1, -1]) {
    const ends = [around(s * long, 0), around(s * (x - 0.05), 0.07), around(s * (x - 0.02), 0.32)];
    for (let i = 1; i < ends.length; i++) (s > 0 ? loft(2, ends[i - 1], ends[i]) : loft(2, ends[i], ends[i - 1]));
    poly(2, s > 0 ? ends[2] : [...ends[2]].reverse());
  }
  // Straps round it, and the saddles it lies in
  for (const px of [-1.62, 0, 1.62]) {
    const [a, b] = [around(px - 0.09, -0.035), around(px + 0.09, -0.035)];
    loft(sides(STEEL), a, b);
    loft(sides(STEEL), around(px - 0.09, 0.02), a);
    loft(sides(STEEL), b, around(px + 0.09, 0.02));
    solid(SLAB, [px - 0.24, 0, -z], [px + 0.24, 0.62, z], '-y');
  }
  solid(DARK, [-x + 0.06, 0, -z + 0.06], [x - 0.06, 0.34, z - 0.06], '-y+y');
  solid(DARK, [-x + 0.06, 0.34, -z + 0.06], [x - 0.06, 0.341, z - 0.06], '-y+x-x+z-z');
  // The walkway: a deck out to the sides, the raised middle, two hatches
  solid(STEEL, [-x, body.h - 0.1, -z], [x, body.h, z]);
  const mid = (y, less) => plan(y, walk.w / 2 - less, walk.d / 2 - less, 0.06).map(([a, b, c]) => [a + walk.dx, b, c + walk.dz]);
  const crest = walk.y + walk.h;
  loft(DARK, mid(walk.y, 0), mid(crest - 0.07, 0));
  loft(STEEL, mid(crest - 0.07, 0), mid(crest - 0.03, 0.04));
  poly(STEEL, mid(crest - 0.03, 0.04));
  for (const px of [-1.35, 1.35]) {
    const lid = [0, 0.03].map((up) => round(crest - 0.03 + up, 0.46 - up, 10, walk.dx + px, walk.dz));
    loft(DARK, lid[0], lid[1]);
    poly(RED, lid[1]);
  }
  // A ladder up one side
  for (const px of [0.62, 1.06]) solid(DARK, [px - 0.03, 0.34, z - 0.06], [px + 0.03, body.h - 0.1, z], '-z+y-y');
  for (let y = 0.6; y < body.h - 0.2; y += 0.4) solid(DARK, [0.65, y, z - 0.055], [1.03, y + 0.045, z - 0.01], '-z+x-x');
  // A warning diamond on the other side and on the far end
  for (const [tag, r, out] of [[LIGHT, 0.42, 0.01], [RED, 0.31, 0.02]]) {
    const diamond = [[0, -r], [r, 0], [0, r], [-r, 0]];
    poly(tag, diamond.map(([a, y]) => at([-0.81 - a, 1.65 + y, -z + 0.05 - out])));
    poly(tag, diamond.map(([a, y]) => at([x - 0.02 + out, 1.65 + y, -a])));
  }

  // The cabinet, with a wheel to turn on its door, and the pipe to the tank low enough to step over
  const [cx, cz] = [box.w / 2, box.d / 2];
  const by = ([a, b, c]) => [a + box.dx, b, c + box.dz];
  const part = (tag, from, to, skip) => block(tag, by(from), by(to), skip);
  part(SLAB, [-cx, 0, -cz], [cx, 0.14, cz], '-y');
  part(CABINET, [-cx + 0.05, 0.14, -cz + 0.05], [cx - 0.05, box.h - 0.12, cz - 0.05], '+y-y');
  part(DARK, [-cx, box.h - 0.12, -cz], [cx, box.h, cz]);
  for (const s of [1, -1]) part(DARK, [-cx + 0.02, 0.3, s * 0.26 - 0.22], [-cx + 0.051, 1.45, s * 0.26 + 0.22], '+x');
  const wheel = (out, r) => Array.from({ length: 8 }, (_, i) => by([out, 1.02 + Math.cos((i / 8) * Math.PI * 2) * r, -Math.sin((i / 8) * Math.PI * 2) * r]));
  loft(RED, wheel(-cx + 0.02, 0.2), wheel(-cx + 0.005, 0.2));
  poly(RED, wheel(-cx + 0.005, 0.2));
  poly(DARK, wheel(-cx, 0.07));
  const pipe = (px) => Array.from({ length: 8 }, (_, i) => [px, 0.2 + Math.cos((i / 8) * Math.PI * 2) * 0.09, box.dz + Math.sin((i / 8) * Math.PI * 2) * 0.09]);
  loft(RED, pipe(box.dx + cx - 0.06), pipe(body.dx - x + 0.08));
  return done();
}

/**
 * Logs along z in three rows of five, four and five, each resting between the ones under it, which happens to come
 * out just as wide and high as the box. Colours: bark, every other log's, sawn ends, the dark between them
 */
function logStack({ w, d, h }) {
  const { poly, loft, done } = builder();
  const [SAWN, DARK] = [2, 3];
  const r = w / 10;
  const N = 8;
  const rise = (h - 2 * r) / 2;
  // (How far short each end stops, in cm, and how far each log is rolled)
  const uneven = [0, 6, 2, 8, 4, 7, 1, 5, 3, 3, 0, 7, 2, 5];
  let n = 0;
  [5, 4, 5].forEach((count, row) => {
    for (let i = 0; i < count; i++, n++) {
      const [x, y] = [(i - (count - 1) / 2) * 2 * r, r + row * rise];
      const ring = (z) => Array.from({ length: N }, (_, k) => {
        const a = (k / N) * Math.PI * 2;
        return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
      });
      const [back, front] = [ring(-d / 2 + uneven[n] / 100), ring(d / 2 - uneven[(n + 5) % 14] / 100)];
      loft((n + row) % 2, back, front);
      poly(SAWN, front);
      poly(SAWN, [...back].reverse());
    }
  });
  // Nobody sees through the gaps between them, as nothing can be shot through them.
  const wall = [[-r * 4, r, 0], [r * 4, r, 0], [r * 4, h - r, 0], [-r * 4, h - r, 0]];
  poly(DARK, wall);
  poly(DARK, [...wall].reverse());
  return done();
}

export const SHAPES = {
  barrel, crate, container, pallets, sandbags,
  barrier, dumpster, planter, 'fence-wood': fenceWood, tank, 'log-stack': logStack,
};
