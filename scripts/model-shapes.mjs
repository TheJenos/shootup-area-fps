/**
 * Cover, built here after its concept picture: a generated mesh comes out crumpled at this few triangles. Each fills a 1 m cube standing on the origin (long side along x), for world.ts to
 * stretch, and comes as { mesh: { pos, tri }, tags }: a tag is the place of its colour in models.config.mjs.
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
  return { quad, block, done: () => ({ mesh: { pos, tri }, tags }) };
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

export const SHAPES = { barrel, crate, container, pallets, sandbags };
