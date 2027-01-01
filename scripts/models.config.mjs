/**
 * The generated models build-models.mjs turns into public/models/*.glb. The raw files (GLB with a painted
 * texture, front facing +Z) go in assets-src/generated/, which git ignores.
 *
 * - `colors`: every colour the model may end up with. `from` is about what it is in the raw texture (each
 *   triangle takes the nearest one), `to` what the game shows; both default to the same.
 * - Things: `size` is the longest side in metres; `turn` (degrees, seen from above) if the front isn't +Z.
 * - Cover (`fill`): stretched to a cube; `to` colours are shades of whatever colour the map gives it.
 *   `shape`: not generated but built by the function of that name in model-shapes.mjs.
 * - Scenery (`scenery`): the map's props, stretched to the sizes propManifest.ts gives them. `props`: the props a
 *   raw model stands in for, if not just the one of its own name. `turn` as for things; a model that lies along the
 *   other side than its prop is turned a quarter by itself. `trunk`: a tree: its crown is moved to where its leaves
 *   stop bullets, and it gets a new trunk about the size of the box that stops you (`branches`: but keeps its
 *   boughs). `foot`: how much of its height goes into the ground, and `swell` and `lift` (under 1): how much thicker it
 *   gets and its lower parts rise, for what's slimmer than the box that stops you. `along`: a log, its last colour the
 *   sawn ends'. A colour's `part` is what scenery.ts tints it as (Rock, Leaves, Paint; Rest keeps its colour): shades
 *   of white for the first three.
 * - Bodies: standing in a T-pose, `height` in metres. Each colour belongs to one of the soldier's materials
 *   (`part`), which is what remotePlayer.ts tints.
 */

/** Scenery's colours: `from` is what the generated pictures came out as, `to` shades of what scenery.ts tints them */
const STONE = [
  { part: 'Rock', from: '#616263', to: '#ffffff' },
  { part: 'Rock', from: '#4a4c4d', to: '#e2e1df' },
  { part: 'Rock', from: '#36373a', to: '#c2c1c0' },
];
const LEAVES = [
  { part: 'Leaves', from: '#62cc62', to: '#ffffff' },
  { part: 'Leaves', from: '#3fa04c', to: '#e3e9d8' },
  { part: 'Leaves', from: '#2a7643', to: '#bfcab0' },
];
const BARK = [
  { part: 'Rest', from: '#86563a', to: '#7b5a3e' },
  { part: 'Rest', from: '#5e3c26', to: '#5f4530' },
];
const SAWN = [{ part: 'Rest', from: '#dfb783', to: '#d3b184' }];

export const FILES = {
  items: {
    limitKB: 450,
    models: [
      { id: 'medkit', size: 0.5, tris: 900, colors: [{ from: '#c0281f', to: '#2fae5a' }, { from: '#f2f2f2' }, { from: '#3a3d42' }, { from: '#141416' }, { from: '#9a9da2', to: '#3a3d42' }] },
      { id: 'ammo', size: 0.5, tris: 900, colors: [{ from: '#5f6b3a' }, { from: '#3a3d42' }, { from: '#d0a040' }, { from: '#8a5020', to: '#d0a040' }] },
      { id: 'shield', size: 0.4, tris: 900, colors: [{ from: '#3aa0ff', to: '#4aa8ff' }, { from: '#3a3d42' }, { from: '#7a828c' }] },
      { id: 'speed', size: 0.5, tris: 900, colors: [{ from: '#ffd23f' }, { from: '#3a3d42' }, { from: '#8a9098' }] },
      { id: 'dash', size: 0.45, tris: 900, colors: [{ from: '#3a3d42' }, { from: '#7a828c' }, { from: '#ff7a20' }] },
      { id: 'lifesteal', size: 0.35, tris: 900, colors: [{ from: '#c8202e' }, { from: '#3a3d42' }, { from: '#7a828c' }] },
      { id: 'cloak', size: 0.3, tris: 900, colors: [{ from: '#9a60ff', to: '#b48cff' }, { from: '#3a3d42' }, { from: '#1c1d20' }] },
      { id: 'scan', size: 0.35, tris: 900, colors: [{ from: '#3a3d42' }, { from: '#40e070', to: '#3fe0c8' }, { from: '#8a9098' }] },
      { id: 'wall', size: 0.5, tris: 900, colors: [{ from: '#2f9aa0' }, { from: '#3a3d42' }] },
      { id: 'grenade', size: 0.22, tris: 700, colors: [{ from: '#4a5a2c' }, { from: '#8a9098' }, { from: '#3a3d42' }] },
      { id: 'smoke', size: 0.24, tris: 700, colors: [{ from: '#c9d1dc' }, { from: '#4a78c0' }, { from: '#3a3d42' }] },
      { id: 'flash', size: 0.24, tris: 700, colors: [{ from: '#3a3d42' }, { from: '#e8e8e8' }, { from: '#8a9098' }] },
      { id: 'molotov', size: 0.3, tris: 700, colors: [{ from: '#6a3414' }, { from: '#d08a30' }, { from: '#e8e0d0' }] },
      { id: 'turret-head', size: 0.95, tris: 1000, turn: 180, colors: [{ from: '#3a3d42', to: '#d8dce2' }, { from: '#1c1d20', to: '#4a4f56' }, { from: '#e0301c', to: '#ff3b3b' }, { from: '#ffc928', to: '#ffe08a' }] },
      { id: 'turret-base', size: 0.85, tris: 900, colors: [{ from: '#3a3d42' }, { from: '#ffc928' }] },
      { id: 'mine', size: 0.46, tris: 500, colors: [{ from: '#4a4d3a' }, { from: '#2a2c2e' }, { from: '#e0301c' }] },
      { id: 'bombcase', size: 0.55, tris: 1400, colors: [{ from: '#3a3d42' }, { from: '#1c1d20' }, { from: '#ffc928' }, { from: '#e0301c' }] },
    ],
  },
  cover: {
    limitKB: 150,
    fill: true,
    models: [
      { id: 'barrel', shape: true, colors: [{ to: '#d8d8d8' }, { to: '#ffffff' }, { to: '#b4b4b4' }] },
      { id: 'crate', shape: true, colors: [{ to: '#ffffff' }, { to: '#d2c8bc' }, { to: '#beb2a4' }] },
      { id: 'container', shape: true, colors: [{ to: '#ffffff' }, { to: '#e2e2e2' }, { to: '#c4c4c4' }, { to: '#a8a8a8' }] },
      { id: 'sandbags', shape: true, colors: [{ to: '#ffffff' }, { to: '#e8e0d2' }, { to: '#cfc5b3' }] },
      { id: 'pallets', shape: true, colors: [{ to: '#ffffff' }, { to: '#e6dccf' }, { to: '#c0b09c' }, { to: '#4a4038' }] },
    ],
  },
  scenery: {
    limitKB: 700,
    scenery: true,
    models: [
      { id: 'rock-flat', props: ['rock-a', 'rock-e'], foot: 0.12, tris: 420, colors: STONE },
      { id: 'rock-flat2', props: ['rock-c', 'rock-b'], foot: 0.3, swell: 0.3, lift: 0.6, tris: 440, colors: STONE },
      { id: 'rock-big2', props: ['rock-d', 'rock-f'], foot: 0.1, swell: 0.5, lift: 0.7, tris: 480, colors: STONE },
      { id: 'rock-tall-c', foot: 0.24, swell: 0.55, tris: 380, colors: STONE },
      { id: 'rock-tall-e', foot: 0.45, swell: 0.34, lift: 0.5, tris: 360, colors: STONE },
      { id: 'tree-oak', props: ['tree-oak', 'tree-default'], trunk: true, branches: true, tris: 660, colors: [...LEAVES, ...BARK] },
      { id: 'tree-fat', props: ['tree-fat', 'tree-detailed'], trunk: true, tris: 620, colors: [...LEAVES, ...BARK] },
      { id: 'tree-tall', trunk: true, tris: 600, colors: [...LEAVES, ...BARK] },
      { id: 'tree-pine-tall-a', trunk: true, tris: 640, colors: [...LEAVES, ...BARK] },
      { id: 'tree-cone', props: ['tree-cone', 'tree-pine-round-c'], trunk: true, tris: 620, colors: [...LEAVES, ...BARK] },
      { id: 'tree-street', trunk: true, tris: 600, colors: [...LEAVES, ...BARK] },
      { id: 'bush', props: ['bush', 'bush-small'], foot: 0.15, tris: 360, colors: LEAVES },
      { id: 'stump', foot: 0.05, swell: 0.35, tris: 340, colors: [...BARK, ...SAWN] },
      { id: 'log', along: true, foot: 0.08, tris: 460, colors: [...BARK, ...SAWN] },
      { id: 'log-stack', shape: true, colors: [{ to: '#7b5a3e' }, { to: '#6b4c34' }, { to: '#d3b184' }, { to: '#2c2019' }] },
      // (Neither team's colour: not red, nor the orange that red is drawn in for the colour-blind, as far as the light lets it)
      { id: 'barrier', shape: true, colors: [{ to: '#c09c46' }, { to: '#3b3d41' }, { to: '#33363b' }, { to: '#8d7236' }] },
      {
        id: 'dumpster',
        shape: true,
        colors: [
          { part: 'Paint', to: '#ffffff' }, { part: 'Paint', to: '#dcdcdc' }, { part: 'Paint', to: '#a8a29a' },
          { to: '#3b3f45' }, { to: '#4b5057' }, { to: '#232529' }, { to: '#c9c6bc' },
        ],
      },
      {
        id: 'planter',
        shape: true,
        colors: [
          { part: 'Leaves', to: '#ffffff' }, { part: 'Leaves', to: '#dbe4cc' }, { part: 'Leaves', to: '#b4c3a2' }, { part: 'Leaves', to: '#8fa37e' },
          { to: '#a39d92' }, { to: '#8f897f' }, { to: '#b9b3a7' },
        ],
      },
      { id: 'fence-wood', shape: true, colors: [{ to: '#a07c55' }, { to: '#8f6c48' }, { to: '#ab8860' }, { to: '#7c5d40' }, { to: '#6b5039' }, { to: '#c4a274' }] },
      {
        id: 'tank',
        shape: true,
        colors: [
          { part: 'Paint', to: '#ffffff' }, { part: 'Paint', to: '#e6e6e6' }, { part: 'Paint', to: '#d2d2d2' },
          { to: '#7c828a' }, { to: '#454a51' }, { to: '#85827a' }, { to: '#66727a' }, { to: '#b3422e' }, { to: '#e3dfd2' },
        ],
      },
    ],
  },
  zombies: {
    limitKB: 600,
    bodies: true,
    models: [
      {
        id: 'walker',
        height: 1.73,
        tris: 4000,
        colors: [
          { part: 'Skin', from: '#9dbb6c', to: '#8fae5c' },
          { part: 'Skin', from: '#728f48', to: '#728f48' },
          { part: 'Uniform', from: '#c0c0bc', to: '#b4b2a8' },
          { part: 'Uniform', from: '#7c7a74', to: '#6f6c64' },
          { part: 'Gear', from: '#3a3b40', to: '#2b2c30' },
          { part: 'Visor', from: '#d07a30', to: '#ffffff' },
        ],
      },
      {
        id: 'brute',
        height: 1.73,
        tris: 4000,
        colors: [
          { part: 'Skin', from: '#9dbb6c', to: '#8fae5c' },
          { part: 'Skin', from: '#728f48', to: '#728f48' },
          { part: 'Uniform', from: '#c0c0bc', to: '#b4b2a8' },
          { part: 'Uniform', from: '#7c7a74', to: '#6f6c64' },
          { part: 'Gear', from: '#3a3b40', to: '#2b2c30' },
          { part: 'Visor', from: '#d07a30', to: '#ffffff' },
        ],
      },
      {
        id: 'spitter',
        height: 1.73,
        tris: 4000,
        colors: [
          { part: 'Skin', from: '#9dbb6c', to: '#8fae5c' },
          { part: 'Skin', from: '#728f48', to: '#728f48' },
          { part: 'Uniform', from: '#c0c0bc', to: '#b4b2a8' },
          { part: 'Uniform', from: '#7c7a74', to: '#6f6c64' },
          { part: 'Gear', from: '#3a3b40', to: '#2b2c30' },
          { part: 'Visor', from: '#d07a30', to: '#ffffff' },
        ],
      },
      {
        id: 'boss',
        height: 1.78, // with the horns
        tris: 4000,
        colors: [
          { part: 'Skin', from: '#9dbb6c', to: '#b3a596' },
          { part: 'Skin', from: '#728f48', to: '#8c7f72' },
          { part: 'Uniform', from: '#c0c0bc', to: '#6e665c' },
          { part: 'Uniform', from: '#7c7a74', to: '#474239' },
          { part: 'Gear', from: '#3a3b40', to: '#2b2c30' },
          { part: 'Visor', from: '#d07a30', to: '#ffffff' },
          { part: 'Gear', from: '#ece0bc', to: '#d8d0b8' },
        ],
      },
    ],
  },
  bodies: {
    limitKB: 500,
    bodies: true,
    helmets: true,
    /** Like the soldier's own: the uniform a light grey that takes the player's colour */
    base: { Uniform: '#adaeb1', Visor: '#cbcbcb', Helmet: '#343536' },
    models: [
      {
        id: 'scout',
        height: 1.73,
        tris: 5000,
        colors: [
          { part: 'Uniform', from: '#b9b6ac', to: '#ffffff' },
          { part: 'Uniform', from: '#8d8a80', to: '#d8d8d8' },
          { part: 'Gear', from: '#2b2c30', to: '#343536' },
          { part: 'Skin', from: '#c89070', to: '#c89070' },
          { part: 'Visor', from: '#40a0ff', to: '#ffffff' },
        ],
      },
      {
        id: 'heavy',
        height: 1.73,
        tris: 5000,
        /** Where the helmet ends and the vest's collar starts (m) */
        helmetFrom: 1.5,
        colors: [
          { part: 'Uniform', from: '#b9b6ac', to: '#ffffff' },
          { part: 'Uniform', from: '#8d8a80', to: '#d8d8d8' },
          { part: 'Gear', from: '#2b2c30', to: '#343536' },
          { part: 'Skin', from: '#c89070', to: '#c89070' },
          { part: 'Visor', from: '#3c4270', to: '#ffffff' },
        ],
      },
    ],
  },
};
