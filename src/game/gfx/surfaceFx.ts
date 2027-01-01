import * as THREE from 'three';
import type { Quality } from '../settings';
import { FIELD_HEIGHT } from './groundFields';
import { causticTexture, noiseTexture } from './noiseTextures';
import type { SurfaceMaps } from './relief';

/*
 * What the game's materials do beyond three.js's standard one. It adds to MeshStandardMaterial's shader
 * (onBeforeCompile) rather than replacing it, so lights, skinning, instancing and fog stay three.js's.
 *
 *   low     only the mist (it hides things, so everyone gets the same) and a little light through leaves, whose
 *           undersides would be black
 *   medium  + procedural noise, sky reflections by roughness, shade against walls, wet ground, caustics,
 *           light through leaves / skin / snow / cloth, rim light, softened shadows
 *   high    + shadows that soften with distance from what casts them; the mist is left to PostPipeline,
 *           which lights it properly, along with screen-space ambient occlusion
 *
 * Everything drawn in one scene shares one SurfaceFx: its uniforms are the same objects in every material,
 * so setting a value once a frame reaches all of them.
 */

export type FxLevel = 0 | 1 | 2;
export const levelOf = (quality: Quality): FxLevel => (quality === 'high' ? 2 : quality === 'medium' ? 1 : 0);

/** Mist: how thick at ground level (per metre), how fast it thins with height (m), and the most it ever hides */
export const MIST_DENSITY = 0.011;
export const MIST_HEIGHT = 2.2;
export const MIST_MAX = 0.36;

export type Subsurface = 'leaves' | 'skin' | 'snow' | 'cloth';

export interface SurfaceOptions {
  /** Part of the map: noise in world space, shade against walls, wet ground and caustics */
  world?: boolean;
  /** The ground itself: takes the shade painted for it, and lies under the puddles */
  floor?: boolean;
  /** Light that goes into the surface and comes out elsewhere */
  subsurface?: Subsurface;
  /** Light catching the outline (0..1) */
  rim?: number;
  /** A second surface blended in along the lanes (the `pathMix` vertex attribute) */
  lanes?: { map: THREE.Texture; maps: () => SurfaceMaps | null; scale: number };
}

const SUBSURFACE: Record<Subsurface, string> = { leaves: 'FX_LEAVES', skin: 'FX_SKIN', snow: 'FX_SNOW', cloth: 'FX_CLOTH' };

const VERTEX_PARS = /* glsl */ `
#include <common>
varying vec3 vFxPos;
#ifdef FX_LANES
  attribute float pathMix;
  varying float vPathMix;
#endif
`;

const VERTEX_MAIN = /* glsl */ `
#include <project_vertex>
{
  vec4 fxAt = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fxAt = instanceMatrix * fxAt;
  #endif
  vFxPos = ( modelMatrix * fxAt ).xyz;
}
#ifdef FX_LANES
  vPathMix = pathMix;
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
#include <common>
varying vec3 vFxPos;
uniform float fxTime;
uniform sampler2D fxNoise;
uniform sampler2D fxCaustics;
uniform sampler2D fxGround;
uniform float fxGroundScale;
uniform float fxCausticAmount;
uniform vec3 fxSkyUp;
uniform vec3 fxSkySide;
uniform vec3 fxSkyDown;
uniform vec3 fxMistColor;
uniform float fxMist;
uniform vec3 fxShadowRight;
uniform vec3 fxShadowUp;
uniform vec3 fxSunDir;
uniform vec4 fxShadowScale; // uv per metre, depth per metre, metres per texel, unused
#ifdef FX_LANES
  uniform sampler2D pathMap;
  uniform sampler2D pathNormal;
  uniform sampler2D pathOrm;
  varying float vPathMix;
#endif
/** The surface's own normal in world space (before the normal map), for the shadow lookup */
vec3 fxFlat = vec3( 0.0, 1.0, 0.0 );

vec3 fxSky( vec3 dir ) {
  return dir.y > 0.0 ? mix( fxSkySide, fxSkyUp, pow( dir.y, 0.6 ) ) : mix( fxSkySide, fxSkyDown, min( 1.0, -dir.y * 4.0 ) );
}

/** Two copies of the net sliding past each other: where both are bright, light gathers */
float fxCausticAt( vec2 p ) {
  float t = fxTime * 0.035;
  float a = texture2D( fxCaustics, p * 0.31 + vec2( t, t * 0.6 ) ).r;
  float b = texture2D( fxCaustics, p * 0.24 + vec2( -t * 0.8, t * 0.9 ) + 0.4 ).r;
  return min( a, b ) * 2.4 + a * b;
}
`;

/** Shadows with a soft edge, in place of three.js's getShadow (see its shadowmap_pars_fragment) */
const SHADOWS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )

/** Lit (1) or not (0) at \`off\` metres across the light's view from \`p\`, moved \`lift\` metres nearer the light */
float fxLit( sampler2DShadow map, vec3 p, vec2 off, vec2 slope, float lift ) {
  // The surface tilts away from the light: follow it, or a wide blur would shade it with itself.
  float z = p.z + ( dot( off, slope ) - lift ) * fxShadowScale.y;
  return texture( map, vec3( p.xy + off * fxShadowScale.x, z ) );
}

float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  vec3 p = shadowCoord.xyz / shadowCoord.w;
  if ( p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0 ) return 1.0;
  float facing = dot( fxFlat, fxSunDir );
  if ( facing <= 0.0 ) return 0.0;
  vec2 slope = vec2( dot( fxFlat, fxShadowRight ), dot( fxFlat, fxShadowUp ) ) / max( facing, 0.3 );
  float bias = 0.012 + fxShadowScale.z * ( 0.4 + 0.9 * min( length( slope ), 3.0 ) );
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
  #ifdef FX_CONTACT_SHADOWS
    // How far off is whatever's in the way? Ask again from 1.2 m and 5 m nearer the light: still in
    // shadow means it's further than that, and its edge is softer.
    // (The point itself first: scattered samples alone can all miss something thin right beside it.)
    float blocked = 1.0 - fxLit( shadowMap, p, vec2( 0.0 ), slope, bias );
    for ( int i = 0; i < 5; i ++ ) blocked += 1.0 - fxLit( shadowMap, p, vogelDiskSample( i, 5, phi ) * 0.42, slope, bias );
    if ( blocked < 0.01 ) return 1.0;
    float beyond = 0.0;
    for ( int i = 0; i < 4; i ++ ) {
      vec2 off = vogelDiskSample( i, 4, phi ) * 0.3;
      beyond += 2.0 - fxLit( shadowMap, p, off, slope, 1.2 ) - fxLit( shadowMap, p, off, slope, 5.0 );
    }
    float radius = mix( 0.05, 0.42, min( 1.0, beyond / 8.0 ) );
    float lit = 0.0;
    for ( int i = 0; i < 12; i ++ ) lit += fxLit( shadowMap, p, vogelDiskSample( i, 12, phi ) * radius, slope, bias );
    lit /= 12.0;
  #else
    float lit = 0.0;
    for ( int i = 0; i < 6; i ++ ) lit += fxLit( shadowMap, p, vogelDiskSample( i, 6, phi ) * 0.17, slope, bias );
    lit /= 6.0;
  #endif
  return mix( 1.0, lit, shadowIntensity );
}
#endif
`;

const LANE_COLOR = /* glsl */ `
#include <map_fragment>
#if defined( FX_LANES ) && defined( USE_MAP )
  float fxLane = smoothstep( 0.3, 0.7, vPathMix );
  diffuseColor.rgb = mix( diffuseColor.rgb, texture2D( pathMap, vMapUv * FX_LANES ).rgb, fxLane );
#endif
`;

const ROUGHNESS = /* glsl */ `
#include <roughnessmap_fragment>
#if defined( FX_LANE_MAPS ) && defined( USE_ROUGHNESSMAP )
  vec3 fxLaneOrm = texture2D( pathOrm, vMapUv * FX_LANES ).rgb;
  roughnessFactor = mix( roughnessFactor, roughness * fxLaneOrm.g, fxLane );
#endif
`;

const METALNESS = /* glsl */ `
#include <metalnessmap_fragment>
#if defined( FX_LANE_MAPS ) && defined( USE_ROUGHNESSMAP )
  metalnessFactor *= 1.0 - fxLane;
#endif
`;

const NORMALS = /* glsl */ `
#if defined( FX_LANE_MAPS ) && defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 mapN = mix( texture2D( normalMap, vNormalMapUv ).xyz, texture2D( pathNormal, vMapUv * FX_LANES ).xyz, fxLane ) * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
#else
  #include <normal_fragment_maps>
#endif
fxFlat = transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix );
float fxShade = 1.0;
#if FX_LEVEL > 0 && defined( FX_WORLD )
  // Procedural noise in world space: large, faint blotches of colour and polish over the repeating
  // textures. The slanted lookup works on floors and walls alike, without a seam where they meet.
  vec2 fxAcross = vFxPos.xz + vFxPos.y * vec2( 0.6, 0.8 );
  float fxBlotch = texture2D( fxNoise, fxAcross * 0.023 ).r;
  float fxSpeck = texture2D( fxNoise, fxAcross * 0.11 + 0.37 ).g;
  diffuseColor.rgb *= 0.78 + 0.3 * fxBlotch + 0.14 * fxSpeck;
  roughnessFactor += ( fxSpeck - 0.5 ) * 0.16 + ( fxBlotch - 0.5 ) * 0.14;

  // R: open to the sky, G: puddle, B: near water, A: the ground's height
  vec4 fxField = texture2D( fxGround, vFxPos.xz * fxGroundScale + 0.5 );
  float fxAbove = vFxPos.y - fxField.a * ${FIELD_HEIGHT.toFixed(1)};
  #ifdef FX_FLOOR
    fxShade = fxField.r;
    // Damp ground round the puddles: darker and smoother
    float fxDamp = smoothstep( 0.12, 0.75, fxField.b );
    diffuseColor.rgb *= 1.0 - 0.34 * fxDamp;
    roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.5, fxDamp );
  #else
    // Walls darken toward the ground they stand on
    fxShade = mix( 0.58, 1.0, smoothstep( -0.1, 1.3, fxAbove ) );
    fxShade = mix( fxShade, 1.0, abs( fxFlat.y ) );
  #endif
#endif
roughnessFactor = clamp( roughnessFactor, 0.06, 1.0 );
`;

/** After three.js has added up the direct lights: \`directLight\` is still the sun, already shadowed */
const DIRECT = /* glsl */ `
#include <lights_fragment_begin>
#if FX_LEVEL == 0 && NUM_DIR_LIGHTS > 0 && defined( FX_LEAVES )
  reflectedLight.directDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 1.25, 1.35, 0.5 ) * RECIPROCAL_PI
    * smoothstep( 0.0, 0.08, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) )
    * saturate( 0.25 - 0.6 * dot( geometryNormal, directionalLights[ 0 ].direction ) ) * 0.5;
#endif
#if FX_LEVEL > 0 && NUM_DIR_LIGHTS > 0
{
  vec3 fxSun = directionalLights[ 0 ].color;
  float fxNL = dot( geometryNormal, directLight.direction );
  // How much of the sun gets here at all; leaves and skin are thin, so they glow a little even in their own shadow.
  float fxReach = dot( directLight.color, vec3( 1.0 ) ) / max( dot( fxSun, vec3( 1.0 ) ), 1e-4 );
  // Looking toward the sun through something thin
  float fxThrough = pow( saturate( dot( geometryViewDir, -normalize( directLight.direction + geometryNormal * 0.35 ) ) ), 4.0 );

  #ifdef FX_LEAVES
    // Props share one material, painted by vertex: only what's green is a leaf.
    float fxLeaf = smoothstep( 0.0, 0.08, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) );
    vec3 fxGlow = diffuseColor.rgb * vec3( 1.25, 1.35, 0.5 );
    reflectedLight.directDiffuse += fxLeaf * fxSun * fxGlow * RECIPROCAL_PI
      * ( saturate( -fxNL * 0.6 + 0.25 ) * 0.7 + fxThrough * 1.6 ) * mix( 0.35, 1.0, fxReach );
  #endif
  #ifdef FX_CLOTH
    reflectedLight.directDiffuse += fxSun * diffuseColor.rgb * RECIPROCAL_PI * ( saturate( -fxNL ) * 0.8 + fxThrough * 1.2 );
  #endif
  #ifdef FX_SKIN
    // Red light travels furthest under the skin: it bleeds past the edge of the lit side.
    vec3 fxWrap = saturate( ( vec3( fxNL ) + vec3( 0.5, 0.22, 0.12 ) ) / vec3( 1.5, 1.22, 1.12 ) ) - saturate( fxNL );
    reflectedLight.directDiffuse += max( fxWrap, 0.0 ) * fxSun * diffuseColor.rgb * RECIPROCAL_PI * mix( 0.4, 1.0, fxReach );
  #endif
  #ifdef FX_SNOW
    // Snow glows blue where light has come a long way through it.
    vec3 fxWrap = saturate( ( vec3( fxNL ) + vec3( 0.12, 0.22, 0.4 ) ) / vec3( 1.12, 1.22, 1.4 ) ) - saturate( fxNL );
    reflectedLight.directDiffuse += max( fxWrap, 0.0 ) * fxSun * diffuseColor.rgb * RECIPROCAL_PI * fxReach;
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 0.0, 0.025, 0.07 );
  #endif

  #ifdef FX_WORLD
    #ifdef FX_FLOOR
      // Through the puddle onto the ground under it
      float fxPool = smoothstep( 0.25, 0.7, fxField.g ) * fxCausticAmount;
      if ( fxPool > 0.0 ) reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * fxPool * 0.42 * fxCausticAt( vFxPos.xz );
    #else
      // Thrown back up off the water onto what stands beside it, fading as it climbs
      float fxBounce = fxField.b * fxCausticAmount * ( 1.0 - smoothstep( 0.2, 2.8, fxAbove ) ) * ( 1.0 - 0.7 * abs( fxFlat.y ) );
      if ( fxBounce > 0.01 ) {
        vec2 fxOn = vec2( vFxPos.x + vFxPos.z, vFxPos.y * 0.75 );
        reflectedLight.directDiffuse += fxSun * diffuseColor.rgb * fxBounce * 0.055 * fxCausticAt( fxOn );
      }
    #endif
  #endif
}
#endif
`;

const INDIRECT = /* glsl */ `
#include <lights_fragment_maps>
#if FX_LEVEL > 0 && defined( RE_IndirectSpecular )
  // The sky in every surface, as sharp as its roughness lets it be
  radiance += mix( fxSky( transformNormalByInverseViewMatrix( reflect( -geometryViewDir, geometryNormal ), viewMatrix ) ), fxSkySide, material.roughness * 0.6 ) * 0.7 * fxShade;
#endif
`;

const OCCLUSION = /* glsl */ `
#if defined( FX_LANE_MAPS ) && defined( USE_AOMAP )
  float ambientOcclusion = mix( texture2D( aoMap, vAoMapUv ).r, fxLaneOrm.r, fxLane );
  reflectedLight.indirectDiffuse *= ambientOcclusion;
#else
  #include <aomap_fragment>
#endif
reflectedLight.indirectDiffuse *= fxShade;
reflectedLight.directDiffuse *= mix( 1.0, fxShade, 0.3 );
`;

const RIM = /* glsl */ `
#if defined( FX_RIM ) && FX_LEVEL > 0
{
  // Fresnel: grazing angles catch the sky, most of all from above
  float fxEdge = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 3.5 );
  float fxUp = transformNormalByInverseViewMatrix( normal, viewMatrix ).y * 0.35 + 0.65;
  outgoingLight += ( fxSkyUp * 0.75 + diffuseColor.rgb * 0.6 ) * fxEdge * fxUp * FX_RIM * fxShade;
}
#endif
#include <opaque_fragment>
`;

/** The amount of mist between the eye and a point: its density falls off with height, so this adds up exactly */
export const MIST_GLSL = /* glsl */ `
float fxMistBetween( vec3 from, vec3 to, float density ) {
  float a = max( from.y, 0.0 ) / ${MIST_HEIGHT.toFixed(2)};
  float b = max( to.y, 0.0 ) / ${MIST_HEIGHT.toFixed(2)};
  float rise = b - a;
  float mean = abs( rise ) < 0.01 ? exp( -a ) : ( exp( -a ) - exp( -b ) ) / rise;
  // None right in front of you: it starts a few metres off
  return min( ${MIST_MAX.toFixed(2)}, 1.0 - exp( -density * max( distance( from, to ) - 7.0, 0.0 ) * mean ) );
}
`;

const FOG = /* glsl */ `
#include <fog_fragment>
#ifdef FX_MIST
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fxMistColor, fxMistBetween( cameraPosition, vFxPos, fxMist ) );
#endif
`;

/** three.js's shadow lookup under another name, so ours can take its place */
const PCF_LOOKUP = 'float getShadow( sampler2DShadow shadowMap,';
export const shadowPars = (): string =>
  `${THREE.ShaderChunk.shadowmap_pars_fragment.replace(PCF_LOOKUP, 'float fxPlainShadow( sampler2DShadow shadowMap,')}\n${SHADOWS}`;

/** Every place the shader is added to: [what three.js has there, what goes in]. */
export const VERTEX_EDITS: readonly (readonly [string, () => string])[] = [
  ['#include <common>', () => VERTEX_PARS],
  ['#include <project_vertex>', () => VERTEX_MAIN],
];
export const FRAGMENT_EDITS: readonly (readonly [string, () => string])[] = [
  ['#include <common>', () => FRAGMENT_PARS + MIST_GLSL],
  ['#include <shadowmap_pars_fragment>', shadowPars],
  ['#include <map_fragment>', () => LANE_COLOR],
  ['#include <roughnessmap_fragment>', () => ROUGHNESS],
  ['#include <metalnessmap_fragment>', () => METALNESS],
  ['#include <normal_fragment_maps>', () => NORMALS],
  ['#include <lights_fragment_begin>', () => DIRECT],
  ['#include <lights_fragment_maps>', () => INDIRECT],
  ['#include <aomap_fragment>', () => OCCLUSION],
  ['#include <opaque_fragment>', () => RIM],
  ['#include <fog_fragment>', () => FOG],
];

const edit = (source: string, edits: typeof FRAGMENT_EDITS) =>
  // (A function, so a "$" in the shader isn't read as a replacement pattern.)
  edits.reduce((s, [at, text]) => s.replace(at, () => text()), source);

const flat = (r: number, g: number, b: number, a: number) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};
/** Open sky, dry, at height 0: until a map is built, and for scenes without one */
const NO_FIELDS = flat(255, 0, 0, 0);

export class SurfaceFx {
  readonly uniforms = {
    fxTime: { value: 0 },
    fxNoise: { value: null as THREE.Texture | null },
    fxCaustics: { value: null as THREE.Texture | null },
    fxGround: { value: NO_FIELDS as THREE.Texture },
    /** 1 / the width the ground fields cover (m) */
    fxGroundScale: { value: 0 },
    fxCausticAmount: { value: 0 },
    /** The sky overhead, at the horizon, and the light off the ground (linear) */
    fxSkyUp: { value: new THREE.Color(0.55, 0.65, 0.8) },
    fxSkySide: { value: new THREE.Color(0.5, 0.55, 0.6) },
    fxSkyDown: { value: new THREE.Color(0.12, 0.11, 0.1) },
    /** As it's drawn on screen (sRGB): mixed in after the colour is encoded, like three.js's fog */
    fxMistColor: { value: new THREE.Vector3(0.7, 0.75, 0.8) },
    fxMist: { value: 0 },
    /** The light's view: across, up and toward the sun, and its scale (see the shader) */
    fxShadowRight: { value: new THREE.Vector3(1, 0, 0) },
    fxShadowUp: { value: new THREE.Vector3(0, 0, -1) },
    fxSunDir: { value: new THREE.Vector3(0, 1, 0) },
    fxShadowScale: { value: new THREE.Vector4(0.01, 0.01, 0.1, 0) },
  };

  private levelNow: FxLevel = 0;
  private readonly materials = new Set<THREE.Material>();

  get level(): FxLevel {
    return this.levelNow;
  }

  /** Recompiles everything drawn with these effects, so only when the setting changes. */
  setLevel(level: FxLevel): void {
    if (level === this.levelNow) return;
    this.levelNow = level;
    if (level > 0) {
      this.uniforms.fxNoise.value ??= noiseTexture();
      this.uniforms.fxCaustics.value ??= causticTexture();
    }
    for (const m of this.materials) m.needsUpdate = true;
  }

  /** Give a material the effects. Its clones don't inherit them: call this on each. */
  add<M extends THREE.MeshStandardMaterial>(mat: M, options: SurfaceOptions = {}): M {
    const { lanes } = options;
    this.materials.add(mat);
    mat.addEventListener('dispose', () => this.materials.delete(mat));

    const defines = () => {
      const level = this.levelNow;
      return [
        `#define FX_LEVEL ${level}`,
        level < 2 ? '#define FX_MIST' : '',
        level === 2 ? '#define FX_CONTACT_SHADOWS' : '',
        options.world ? '#define FX_WORLD' : '',
        options.floor ? '#define FX_FLOOR' : '',
        options.subsurface ? `#define ${SUBSURFACE[options.subsurface]}` : '',
        options.rim ? `#define FX_RIM ${options.rim.toFixed(2)}` : '',
        lanes ? `#define FX_LANES ${lanes.scale.toFixed(3)}` : '',
        lanes && level > 0 ? '#define FX_LANE_MAPS' : '',
      ].filter(Boolean).join('\n');
    };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      if (lanes) {
        shader.uniforms.pathMap = { value: lanes.map };
        const maps = this.levelNow > 0 ? lanes.maps() : null;
        shader.uniforms.pathNormal = { value: maps?.normal ?? null };
        shader.uniforms.pathOrm = { value: maps?.orm ?? null };
      }
      const head = `${defines()}\n`;
      shader.vertexShader = head + edit(shader.vertexShader, VERTEX_EDITS);
      shader.fragmentShader = head + edit(shader.fragmentShader, FRAGMENT_EDITS);
    };
    mat.customProgramCacheKey = () => `fx:${defines()}`;
    mat.needsUpdate = true;
    return mat;
  }
}

/** The match being played: its map, players, guns and flags all share these. */
export const gameFx = new SurfaceFx();
/** The first-person gun and arms, in their own little scene */
export const viewFx = new SurfaceFx();
