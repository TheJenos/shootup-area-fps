/** How each theme (mapgen/themes.ts) dresses the effects in this folder: its water and its mist. */

export interface Look {
  /** Share of the flat ground that's under puddles, roughly (0..1) */
  puddles: number;
  /** Colour of the water itself (what it tints the ground under it with) */
  water: number;
  /** Frozen: still, and no caustics */
  ice: boolean;
  /** How thick the mist lies (1 = usual) */
  mist: number;
}

const LOOKS: Record<string, Look> = {
  'Training Yard': { puddles: 0.45, water: 0x2c4a55, ice: false, mist: 0.9 },
  'Dust Bowl': { puddles: 0.28, water: 0x3f5a4a, ice: false, mist: 0.8 },
  'Frostbite': { puddles: 0.45, water: 0x9cc3d8, ice: true, mist: 1.15 },
  'Dusk Yard': { puddles: 0.55, water: 0x23253f, ice: false, mist: 1.1 },
  'Greenwood': { puddles: 0.5, water: 0x2e4a3c, ice: false, mist: 1.2 },
  'Toxic Works': { puddles: 0.5, water: 0x5f8a1f, ice: false, mist: 1.1 },
};

export const lookOf = (theme: string): Look => LOOKS[theme] ?? LOOKS['Training Yard']!;
