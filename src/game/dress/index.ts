/*
 * Draws the map's plain boxes as what they are: cliffs, buildings, huts, walls, centrepieces. Only looks:
 * the box itself is what you bump into and shoot, so what's drawn keeps to it (to within a few centimetres
 * where players can get at it), and none of it depends on anything but the map, so everyone sees the same.
 */

import type { BoxPart, MapBox, MapData } from '../mapgen';
import { dressBuilding } from './buildings';
import { dressCliff } from './cliffs';
import { dressStructure } from './structures';
import type { Dressed, Dresser } from './types';

export type { Dressed } from './types';

const DRESSERS: Record<BoxPart, Dresser> = {
  cliff: dressCliff,
  banner: dressCliff,
  building: dressBuilding,
  window: dressBuilding,
  door: dressBuilding,
  stripe: dressBuilding,
  hut: dressBuilding,
  'hut-roof': dressBuilding,
  wall: dressStructure,
  'low-wall': dressStructure,
  pillar: dressStructure,
  tower: dressStructure,
  'tower-top': dressStructure,
  basin: dressStructure,
  column: dressStructure,
  bowl: dressStructure,
  tank: dressStructure,
  plinth: dressStructure,
  ruin: dressStructure,
};

/** What to draw for a box, or null for the plain box */
export const dress = (b: MapBox, map: MapData): Dressed[] | null => (b.part ? DRESSERS[b.part](b, map) : null);
