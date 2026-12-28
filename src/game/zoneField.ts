import * as THREE from 'three';
import { letterTexture } from './bombsites';
import { ZONE_IDS, ZONE_NAME, ZONE_RADIUS, type Point } from './domination';
import type { ZoneId } from '../types';

const LETTER_HEIGHT = 3.4;
const ringGeo = new THREE.RingGeometry(ZONE_RADIUS - 0.3, ZONE_RADIUS, 64).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(ZONE_RADIUS - 0.3, 48).rotateX(-Math.PI / 2);

/** How a zone is drawn: its owner's colour, and how far whoever's taking it has got */
export interface ZoneLook {
  color: string;
  takingColor: string | null;
  progress: number;
  contested: boolean;
}

type Flat = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** Domination's zones in the world: a ring in the owner's colour, filling up as it's taken. */
export class ZoneField {
  private readonly views = {} as Record<ZoneId, { ring: Flat; fill: Flat; letter: THREE.Sprite }>;
  private readonly group = new THREE.Group();

  constructor(private readonly scene: THREE.Scene) {
    // Seen over whatever the floor does under them: a little bump doesn't cut a hole in the ring.
    const mat = (opacity: number) => new THREE.MeshBasicMaterial({
      transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    for (const id of ZONE_IDS) {
      const ring = new THREE.Mesh(ringGeo, mat(0.85));
      const fill = new THREE.Mesh(discGeo, mat(0.3));
      const letter = new THREE.Sprite(new THREE.SpriteMaterial({ map: letterTexture(ZONE_NAME[id], '#ffffff', '#ffffff'), depthTest: false, transparent: true, opacity: 0.85 }));
      letter.scale.setScalar(1.6);
      letter.renderOrder = 10;
      this.views[id] = { ring, fill, letter };
      this.group.add(ring, fill, letter);
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  place(zones: Record<ZoneId, Point> | null): void {
    this.group.visible = !!zones;
    if (!zones) return;
    for (const id of ZONE_IDS) {
      const { x, y, z } = zones[id];
      this.views[id].ring.position.set(x, y + 0.08, z);
      this.views[id].fill.position.set(x, y + 0.07, z);
      this.views[id].letter.position.set(x, y + LETTER_HEIGHT, z);
    }
  }

  /**
   * @param time seconds, for the pulse of a contested zone
   * @param letters float each zone's letter over it (players have markers on screen instead)
   */
  draw(looks: Record<ZoneId, ZoneLook>, time: number, letters: boolean): void {
    for (const id of ZONE_IDS) {
      const { ring, fill, letter } = this.views[id];
      const look = looks[id];
      ring.material.color.set(look.color);
      ring.material.opacity = look.contested ? 0.55 + Math.sin(time * 8) * 0.3 : 0.85;
      letter.visible = letters;
      letter.material.color.set(look.color);
      fill.material.color.set(look.takingColor ?? look.color);
      fill.scale.setScalar(look.takingColor ? Math.max(0.01, look.progress) : 1);
      fill.material.opacity = look.takingColor ? 0.45 : 0.14;
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const { ring, fill, letter } of Object.values(this.views)) {
      ring.material.dispose();
      fill.material.dispose();
      letter.material.map?.dispose();
      letter.material.dispose();
    }
  }
}
