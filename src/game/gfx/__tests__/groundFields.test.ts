import { describe, expect, it } from 'vitest';
import { CLASSIC_SEED, GENERATOR_VERSION, generateMap, type MapData } from '../../mapgen';
import { mapHash } from '../../mapgen/hash';
import { FIELD_CELL, buildGroundFields } from '../groundFields';
import { lookOf } from '../looks';

const make = (seed: string) => generateMap({ seed, size: 's', gen: GENERATOR_VERSION });
const fieldsOf = (map: MapData) => buildGroundFields(map, lookOf(map.theme.name));

describe('ground fields', () => {
  const maps = [CLASSIC_SEED, 'S1', 'S2', 'S4', 'S8', 'S14'].map(make);

  it("leaves the map, and so its fingerprint, alone; the same map always gets the same puddles", () => {
    for (const map of maps) {
      const a = fieldsOf(map);
      expect(mapHash(map)).toBe(map.hash);
      expect(fieldsOf(map).data).toEqual(a.data);
    }
  });

  it('keeps puddles off flags and spawns, and from flooding the map', () => {
    for (const map of maps) {
      const { size, data } = fieldsOf(map);
      const water = (x: number, z: number) => {
        const i = Math.floor((x + map.half) / FIELD_CELL);
        const k = Math.floor((z + map.half) / FIELD_CELL);
        return data[(k * size + i) * 4 + 1]!;
      };
      for (const [x, , z] of [map.flags.red, map.flags.blue]) expect(water(x, z), map.name).toBe(0);
      for (const s of map.spawns) expect(water(s.x, s.z), map.name).toBe(0);
      let wet = 0;
      for (let c = 0; c < size * size; c++) if (data[c * 4 + 1]! > 100) wet++;
      expect(wet / (size * size), map.name).toBeLessThan(0.2);
    }
  });

  it('is darker beside a wall than out in the open', () => {
    const map = make(CLASSIC_SEED);
    const { size, data } = fieldsOf(map);
    const open = (x: number, z: number) => data[(Math.floor((z + map.half) / FIELD_CELL) * size + Math.floor((x + map.half) / FIELD_CELL)) * 4]!;
    // The long wall at z = 24 (1 m thick), and the open floor well in front of it
    expect(open(0, 23.2)).toBeLessThan(180);
    expect(open(0, 18)).toBe(255);
  });
});
