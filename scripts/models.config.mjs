/**
 * The generated models build-models.mjs turns into public/models/*.glb. The raw files (GLB with a painted
 * texture, front facing +Z) go in assets-src/generated/, which git ignores.
 *
 * - `colors`: every colour the model may end up with. `from` is about what it is in the raw texture (each
 *   triangle takes the nearest one), `to` what the game shows; both default to the same.
 * - Things: `size` is the longest side in metres; `turn` (degrees, seen from above) if the front isn't +Z.
 * - Cover (`fill`): stretched to a cube; `to` colours are shades of whatever colour the map gives it.
 *   `shape`: not generated but built by the function of that name in model-shapes.mjs.
 * - Bodies: standing in a T-pose, `height` in metres. Each colour belongs to one of the soldier's materials
 *   (`part`), which is what remotePlayer.ts tints.
 */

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
