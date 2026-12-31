import type * as THREE from 'three';
import type { BoxSurface } from '../textures';
import type { MapBox, MapData } from '../mapgen';

/** Some geometry in world space, drawn with a box texture in a colour (world.ts merges all that share both) */
export interface Dressed {
  surface: BoxSurface;
  color: number;
  /** Not indexed or indexed alike; needs position, normal and uv, like a BoxGeometry */
  geometry: THREE.BufferGeometry;
}

/** What to draw in place of a box; null to draw the plain box */
export type Dresser = (b: MapBox, map: MapData) => Dressed[] | null;
