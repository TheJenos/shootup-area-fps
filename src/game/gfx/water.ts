import * as THREE from 'three';
import { groundHeight, type MapData } from '../mapgen';
import { FIELD_CELL, WATER_DEPTH, type GroundFields } from './groundFields';
import type { Look } from './looks';
import type { SurfaceFx } from './surfaceFx';
import { screenLikeTarget } from './targets';

/*
 * Puddles on the level ground and water in the fountain. A film over the ground that's already there:
 * you walk through it, and nothing in the game knows about it.
 *
 * On high quality the scene is drawn a second time, mirrored in the water (a planar reflection). That
 * works for one height at a time, so it's done for the flat middle of the map, where most of the puddles
 * are; those further up the hills, the fountain and lower qualities reflect the sky instead.
 */

/** The mirrored picture's size, as a share of the screen's */
const MIRROR_SCALE = 0.5;
/** Puddles up to this much above the mirror's plane use it too (m): the picture is a little off, but far better than bare sky */
const MIRROR_SLACK = 0.6;
/** Cells of puddle with less water than this at every corner aren't drawn */
const DRY = 0.02;

const vertexShader = /* glsl */ `
attribute float pool;
varying vec3 vPos;
varying float vPool;
varying vec4 vMirror;
uniform mat4 mirrorMatrix;
#include <fog_pars_vertex>
void main() {
  vec4 at = modelMatrix * vec4( position, 1.0 );
  vPos = at.xyz;
  vPool = pool;
  vMirror = mirrorMatrix * at;
  vec4 mvPosition = viewMatrix * at;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
#include <common>
varying vec3 vPos;
varying float vPool;
varying vec4 vMirror;
uniform float fxTime;
uniform sampler2D fxNoise;
uniform sampler2D fxGround;
uniform float fxGroundScale;
uniform vec3 fxSkyUp;
uniform vec3 fxSkySide;
uniform vec3 fxSunDir;
uniform vec3 sunColor;
uniform vec3 waterColor;
uniform float ice;
uniform sampler2D mirror;
uniform float mirrorHeight;
#include <fog_pars_fragment>
#if FX_LEVEL > 0
  uniform highp sampler2DShadow fxShadowMap;
  uniform mat4 fxShadowMatrix;
  uniform float fxShadowOn;
#endif
void main() {
  // A ragged shoreline: the field is coarse, so noise decides exactly where the edge falls.
  float amount = texture2D( fxGround, vPos.xz * fxGroundScale + 0.5 ).g;
  amount += ( texture2D( fxNoise, vPos.xz * 0.19 ).g - 0.5 ) * 0.3 * ( 1.0 - amount );
  float deep = mix( smoothstep( 0.32, 0.85, amount ), 1.0, vPool );
  float cover = mix( smoothstep( 0.32, 0.4, amount ), 1.0, vPool );
  if ( cover < 0.01 ) discard;

  vec3 toEye = cameraPosition - vPos;
  float away = length( toEye );
  vec3 view = toEye / away;

  // Ripples: two layers of slopes drifting across each other. Ice has frosted dents that stay put.
  float t = fxTime * ( 1.0 - ice );
  vec2 slope = texture2D( fxNoise, vPos.xz * 0.21 + vec2( t * 0.021, t * 0.013 ) ).ba - 0.5;
  slope += texture2D( fxNoise, vPos.xz * 0.47 - vec2( t * 0.017, -t * 0.029 ) ).ba - 0.5;
  slope *= mix( 0.16, 0.08, ice ) * ( 1.0 + 0.8 * vPool ) / ( 1.0 + away * 0.03 );
  vec3 normal = normalize( vec3( -slope.x, 1.0, -slope.y ) );

  // Fresnel: a window straight down, a mirror toward the horizon
  float fresnel = 0.03 + 0.97 * pow( 1.0 - saturate( dot( normal, view ) ), 5.0 );
  fresnel = mix( fresnel, 0.12 + 0.75 * fresnel, ice );
  vec3 bounce = reflect( -view, normal );
  vec3 seen = mix( fxSkySide, fxSkyUp, pow( saturate( bounce.y ), 0.6 ) );
  #ifdef MIRROR
    float level = 1.0 - smoothstep( 0.25, 0.6, abs( vPos.y - mirrorHeight ) );
    if ( level > 0.0 ) {
      vec2 at = vMirror.xy / vMirror.w + slope * 0.35;
      vec3 picture = sRGBTransferEOTF( texture2D( mirror, at ) ).rgb;
      #ifdef FROSTED
        picture = 0.4 * picture + 0.15 * (
          sRGBTransferEOTF( texture2D( mirror, at + vec2( 0.008, 0.003 ) ) ).rgb + sRGBTransferEOTF( texture2D( mirror, at - vec2( 0.008, 0.003 ) ) ).rgb +
          sRGBTransferEOTF( texture2D( mirror, at + vec2( -0.003, 0.012 ) ) ).rgb + sRGBTransferEOTF( texture2D( mirror, at - vec2( -0.003, 0.012 ) ) ).rgb );
      #endif
      seen = mix( seen, picture, level );
    }
  #endif

  // What's left of the ground's own colour shows through: the deeper, the more of the water's
  float murk = deep * mix( mix( 0.4, 0.55, vPool ), 0.5, ice );
  float sun = 1.0;
  #if FX_LEVEL > 0
    if ( fxShadowOn > 0.0 ) {
      vec4 s = fxShadowMatrix * vec4( vPos, 1.0 );
      if ( all( lessThan( abs( s.xyz - 0.5 ), vec3( 0.5 ) ) ) ) sun = texture( fxShadowMap, vec3( s.xy, s.z - 0.0004 ) );
    }
  #endif
  vec3 body = waterColor * ( fxSkySide * 0.6 + sunColor * 0.25 * sun );
  float glint = pow( saturate( dot( normal, normalize( fxSunDir + view ) ) ), mix( 900.0, 160.0, ice ) ) * mix( 3.0, 0.6, ice ) * sun;

  // Drawn premultiplied: the mirror covers what's under it, the murk tints it.
  float alpha = fresnel + murk * ( 1.0 - fresnel );
  vec3 color = ( seen * fresnel + body * murk * ( 1.0 - fresnel ) ) / alpha + sunColor * glint;
  gl_FragColor = vec4( color, alpha );
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.a *= cover;
  gl_FragColor.rgb *= gl_FragColor.a;
}
`;

export interface Water {
  mesh: THREE.Mesh;
  /** Draw what the puddles reflect, if any are in view. Call before drawing the scene itself (high quality only). */
  drawMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** Whether this quality draws the mirror */
  setMirrored(on: boolean): void;
  setLevel(level: number): void;
  dispose(): void;
}

/** The water on a map, or null if it's all dry. */
export function buildWater(map: MapData, fields: GroundFields, look: Look, fx: SurfaceFx, sun: THREE.DirectionalLight): Water | null {
  if (!fields.wet && !fields.basins.length) return null;
  const geometry = waterGeometry(map, fields);
  const mirrorMatrix = new THREE.Matrix4();
  const uniforms = {
    ...fx.uniforms,
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) as typeof THREE.UniformsLib.fog,
    waterColor: { value: new THREE.Color(look.water) },
    sunColor: { value: sun.color.clone().multiplyScalar(sun.intensity) },
    ice: { value: look.ice ? 1 : 0 },
    mirror: { value: null as THREE.Texture | null },
    mirrorMatrix: { value: mirrorMatrix },
    mirrorHeight: { value: WATER_DEPTH },
    fxShadowMap: { value: null as THREE.Texture | null },
    fxShadowMatrix: { value: sun.shadow.matrix },
    fxShadowOn: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'water',
    uniforms,
    vertexShader,
    fragmentShader,
    defines: { FX_LEVEL: 0, ...(look.ice ? { FROSTED: 1 } : {}) },
    transparent: true,
    depthWrite: false,
    fog: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    // Over the ground patches and markings, which sit a hair above the ground themselves
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'water';
  // Before other see-through things (smoke, glows, players), which stand in or over it
  mesh.renderOrder = -0.5;
  mesh.onBeforeRender = (renderer) => {
    const shadow = renderer.shadowMap.enabled ? sun.shadow.map?.depthTexture ?? null : null;
    uniforms.fxShadowMap.value = shadow;
    uniforms.fxShadowOn.value = shadow ? 1 : 0;
  };

  /** The puddles the mirror works for: those about as high as the map's flat middle */
  const mirrored = levelBounds(geometry);
  const mirrorCamera = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum();
  const m = new THREE.Matrix4();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const eye = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const size = new THREE.Vector2();
  const smallest = new THREE.Vector2(1, 1);
  let target: THREE.WebGLRenderTarget | null = null;
  let on = false;

  const drawMirror: Water['drawMirror'] = (renderer, scene, camera) => {
    if (!on || !mirrored) return;
    camera.updateMatrixWorld();
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (eye.y <= WATER_DEPTH + 0.02) return;
    frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!frustum.intersectsBox(mirrored)) return;

    // The eye and what it looks at, reflected in the water's plane
    camera.getWorldDirection(ahead).add(eye);
    mirrorCamera.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    mirrorCamera.up.y *= -1;
    mirrorCamera.position.set(eye.x, 2 * WATER_DEPTH - eye.y, eye.z);
    mirrorCamera.lookAt(ahead.x, 2 * WATER_DEPTH - ahead.y, ahead.z);
    mirrorCamera.near = camera.near;
    mirrorCamera.far = camera.far;
    mirrorCamera.updateMatrixWorld();
    const projection = mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(projection).multiply(mirrorCamera.matrixWorldInverse);

    // Cut off everything under the water by tilting the near plane onto it (Lengyel, "Oblique View Frustum")
    plane.setComponents(0, 1, 0, -WATER_DEPTH).applyMatrix4(mirrorCamera.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = projection.elements;
    q.set((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    mirrorCamera.projectionMatrixInverse.copy(projection).invert();

    renderer.getDrawingBufferSize(size).multiplyScalar(MIRROR_SCALE).floor().max(smallest);
    if (!target) {
      target = screenLikeTarget(size.x, size.y);
      uniforms.mirror.value = target.texture;
    } else if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);

    // Last frame's shadows will do: they're redrawn when the scene itself is. (Unless there are none yet.)
    const shadows = renderer.shadowMap.autoUpdate;
    const before = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = !sun.shadow.map;
    mesh.visible = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(before);
    mesh.visible = true;
    renderer.shadowMap.autoUpdate = shadows;
  };

  const define = (name: string, value: number | null) => {
    if ((material.defines[name] ?? null) === value) return;
    if (value === null) delete material.defines[name];
    else material.defines[name] = value;
    material.needsUpdate = true;
  };

  return {
    mesh,
    drawMirror,
    setMirrored(next) {
      on = next && !!mirrored;
      define('MIRROR', on ? 1 : null);
      if (!on) {
        target?.dispose();
        target = null;
        uniforms.mirror.value = null;
      }
    },
    setLevel: (level) => define('FX_LEVEL', level),
    dispose() {
      target?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** The film over every wet square metre (split like the ground under it, so it never dips below), and a disc per basin */
function waterGeometry(map: MapData, fields: GroundFields): THREE.BufferGeometry {
  const { half, ground } = map;
  const n = Math.round(half * 2);
  const positions: number[] = [];
  const pools: number[] = [];
  const index: number[] = [];
  const made = new Map<number, number>();
  const vertex = (ix: number, iz: number) => {
    const key = iz * (n + 1) + ix;
    let v = made.get(key);
    if (v === undefined) {
      v = positions.length / 3;
      const x = ix - half;
      const z = iz - half;
      positions.push(x, groundHeight(ground, x, z) + WATER_DEPTH, z);
      pools.push(0);
      made.set(key, v);
    }
    return v;
  };
  const per = Math.round(1 / FIELD_CELL);
  const { size, data } = fields;
  const isWet = (ix: number, iz: number) => {
    // One texel past the cell on each side too: the lookup blends across
    for (let k = -1; k <= per; k++) for (let i = -1; i <= per; i++) {
      const c = Math.min(size - 1, Math.max(0, iz * per + k)) * size + Math.min(size - 1, Math.max(0, ix * per + i));
      if (data[c * 4 + 1]! > DRY * 255) return true;
    }
    return false;
  };
  if (fields.wet) {
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      if (!isWet(ix, iz)) continue;
      const a = vertex(ix, iz);
      const b = vertex(ix + 1, iz);
      const d = vertex(ix, iz + 1);
      const e = vertex(ix + 1, iz + 1);
      index.push(a, d, b, b, d, e);
    }
  }
  const SIDES = 40;
  for (const b of fields.basins) {
    const centre = positions.length / 3;
    positions.push(b.x, b.y, b.z);
    pools.push(1);
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      positions.push(b.x + Math.cos(a) * b.r, b.y, b.z + Math.sin(a) * b.r);
      pools.push(1);
      index.push(centre, centre + 1 + ((i + 1) % SIDES), centre + 1 + i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('pool', new THREE.Float32BufferAttribute(pools, 1));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return geo;
}

/** Bounds of the water near the height of the map's flat middle (null: none) */
function levelBounds(geo: THREE.BufferGeometry): THREE.Box3 | null {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (Math.abs(p.y - WATER_DEPTH) < MIRROR_SLACK) box.expandByPoint(p);
  }
  return box.isEmpty() ? null : box;
}
