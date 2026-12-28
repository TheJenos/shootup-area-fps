import * as THREE from 'three';
import { MIST_HEIGHT, MIST_MAX, type SurfaceFx } from './surfaceFx';
import { screenLikeTarget } from './targets';

/*
 * High quality's last steps, on the finished picture and its depth:
 *
 *   1. the scene, drawn off screen (with the same 4x smoothing the canvas has)
 *   2. at half size: ambient occlusion in corners and creases, and the mist along each line of sight,
 *      which looks up the sun's shadows as it goes, so light falls through it in shafts
 *   3. smoothed, without bleeding across edges
 *   4. put together at full size on the canvas
 *
 * The first-person gun is drawn after all this, straight onto the canvas: it has no depth of its own here.
 */

/** Samples per pixel: occlusion, and steps through the mist */
const AO_SAMPLES = 10;
const MIST_STEPS = 10;
/** How far around a point occlusion looks (m) */
const AO_RADIUS = 0.75;
/** The mist is followed this far (m) */
const MIST_REACH = 80;

export interface PostWorld {
  sun: THREE.DirectionalLight;
  fx: SurfaceFx;
  drawMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
}

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 1.0, 1.0 );
}
`;

const DEPTH = /* glsl */ `
#include <common>
#include <packing>
varying vec2 vUv;
uniform highp sampler2D depthMap;
uniform vec2 range; // the camera's near and far
/** Distance in front of the camera (m) */
float reach( float depth ) { return -perspectiveDepthToViewZ( depth, range.x, range.y ); }
/** 0..1, each value once in every 4x4 block: the smoothing pass averages exactly one block */
float pattern( ivec2 p ) {
  p &= 3;
  int a = p.x ^ p.y;
  return ( float( ( ( a & 1 ) << 3 ) | ( ( p.y & 1 ) << 2 ) | ( ( a & 2 ) ) | ( ( p.y & 2 ) >> 1 ) ) + 0.5 ) / 16.0;
}
`;

const gatherShader = /* glsl */ `
${DEPTH}
uniform vec2 lens; // half the view's width and height one metre ahead
uniform mat4 cameraMatrix;
uniform vec2 pixels; // the full picture's size
uniform highp sampler2DShadow shadowMap;
uniform mat4 shadowMatrix;
uniform float shadowOn;
uniform sampler2D fxNoise;
uniform float fxTime;
uniform float fxMist;
uniform vec3 fxSunDir;

/** Where a pixel of the full picture is, from the camera. (Whole pixels: a lookup between two would pair one's depth with the other's place.) */
vec3 at( ivec2 p ) {
  p = clamp( p, ivec2( 0 ), ivec2( pixels ) - 1 );
  float z = reach( texelFetch( depthMap, p, 0 ).x );
  return vec3( ( ( vec2( p ) + 0.5 ) / pixels * 2.0 - 1.0 ) * lens * z, -z );
}

void main() {
  ivec2 cell = ivec2( gl_FragCoord.xy );
  float dither = pattern( cell );
  ivec2 me = min( cell * 2, ivec2( pixels ) - 1 );
  float raw = texelFetch( depthMap, me, 0 ).x;
  vec3 here = at( me );

  // --- occlusion: how much of what's around rises above the surface here (McGuire's "Scalable Ambient Obscurance")
  float open = 1.0;
  if ( raw < 1.0 && -here.z < 60.0 ) {
    // The surface's direction, from whichever neighbours lie on it
    vec3 r = at( me + ivec2( 1, 0 ) ) - here;
    vec3 l = here - at( me - ivec2( 1, 0 ) );
    vec3 u = at( me + ivec2( 0, 1 ) ) - here;
    vec3 d = here - at( me - ivec2( 0, 1 ) );
    vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( d.z ) ? u : d ) );
    float disc = min( ${AO_RADIUS.toFixed(2)} * 0.5 / ( lens.y * -here.z ), 0.16 );
    float sum = 0.0;
    for ( int i = 0; i < ${AO_SAMPLES}; i ++ ) {
      float k = ( float( i ) + 0.5 ) / ${AO_SAMPLES}.0;
      float angle = ( k * 7.0 + dither ) * PI2;
      vec3 v = at( me + ivec2( vec2( cos( angle ), sin( angle ) ) * disc * k * pixels.y ) ) - here;
      float vv = dot( v, v );
      float f = max( 1.0 - vv / ${(AO_RADIUS * AO_RADIUS).toFixed(4)}, 0.0 );
      sum += f * f * f * max( dot( v, n ) - 0.012 - 0.0012 * -here.z, 0.0 ) / ( vv + 0.02 );
    }
    open = max( 0.0, 1.0 - sum * ${(1.5 / AO_SAMPLES).toFixed(4)} );
    open = mix( open, 1.0, smoothstep( 35.0, 60.0, -here.z ) );
  }

  // --- mist: walk toward the surface, gathering haze, and light wherever the sun gets through
  vec3 from = cameraMatrix[ 3 ].xyz;
  vec3 to = ( cameraMatrix * vec4( here, 1.0 ) ).xyz;
  float len = distance( from, to );
  vec3 dir = ( to - from ) / len;
  len = min( len, ${MIST_REACH.toFixed(1)} );
  float clear = 1.0;
  float light = 0.0;
  float before = 0.0;
  for ( int i = 0; i < ${MIST_STEPS}; i ++ ) {
    // Shorter steps nearby, where shafts are seen up close
    float k = ( float( i ) + 1.0 ) / ${MIST_STEPS}.0;
    float after = len * k * sqrt( k );
    float d = mix( before, after, dither );
    float dt = after - before;
    before = after;
    vec3 p = from + dir * d;
    float drift = texture2D( fxNoise, p.xz * 0.021 + vec2( fxTime * 0.0045, p.y * 0.06 + fxTime * 0.002 ) ).r;
    float thick = fxMist * smoothstep( 2.0, 14.0, d ) * exp( -max( p.y, 0.0 ) / ${MIST_HEIGHT.toFixed(2)} ) * ( 0.35 + 1.3 * drift );
    float through = exp( -thick * dt );
    float lit = 1.0;
    if ( shadowOn > 0.0 ) {
      vec3 s = ( shadowMatrix * vec4( p, 1.0 ) ).xyz;
      if ( all( lessThan( abs( s - 0.5 ), vec3( 0.5 ) ) ) ) lit = texture( shadowMap, s );
    }
    light += clear * ( 1.0 - through ) * lit;
    clear *= through;
  }
  // Mist throws light mostly onward: it glows looking toward the sun
  float toSun = dot( dir, fxSunDir );
  light *= 0.35 + 1.1 * pow( max( toSun, 0.0 ), 3.0 );
  gl_FragColor = vec4( open, 1.0 - clear, light, -here.z );
}
`;

const smoothShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D gathered;
void main() {
  ivec2 c = ivec2( gl_FragCoord.xy );
  ivec2 last = textureSize( gathered, 0 ) - 1;
  vec4 mid = texelFetch( gathered, c, 0 );
  vec3 sum = vec3( 0.0 );
  float weight = 0.0;
  for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) {
    vec4 s = texelFetch( gathered, clamp( c + ivec2( x, y ), ivec2( 0 ), last ), 0 );
    float w = max( 0.001, 1.0 - abs( s.a - mid.a ) / ( 0.05 + mid.a * 0.04 ) );
    sum += s.rgb * w;
    weight += w;
  }
  gl_FragColor = vec4( sum / weight, mid.a );
}
`;

const finishShader = /* glsl */ `
${DEPTH}
uniform sampler2D picture;
uniform sampler2D gathered;
uniform vec3 fxMistColor;
uniform vec3 sunColor;
void main() {
  vec3 color = sRGBTransferEOTF( texture2D( picture, vUv ) ).rgb;
  float z = reach( texture2D( depthMap, vUv ).x );

  // Up to full size: of the four nearest half-size pixels, those at this depth
  vec2 size = vec2( textureSize( gathered, 0 ) );
  vec2 p = floor( gl_FragCoord.xy ) * 0.5;
  ivec2 base = ivec2( floor( p ) );
  vec2 f = fract( p );
  vec3 sum = vec3( 0.0 );
  float weight = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    ivec2 o = ivec2( i & 1, i >> 1 );
    vec4 s = texelFetch( gathered, clamp( base + o, ivec2( 0 ), ivec2( size ) - 1 ), 0 );
    float w = ( o.x == 1 ? f.x : 1.0 - f.x ) * ( o.y == 1 ? f.y : 1.0 - f.y );
    w = ( w + 0.01 ) * max( 0.001, 1.0 - abs( s.a - z ) / ( 0.05 + z * 0.04 ) );
    sum += s.rgb * w;
    weight += w;
  }
  vec3 g = sum / weight;

  color *= mix( 0.12, 1.0, g.r );
  float haze = min( g.g, ${MIST_MAX.toFixed(2)} );
  vec3 mist = sRGBTransferEOTF( vec4( fxMistColor, 1.0 ) ).rgb;
  color = mix( color, mist * 0.92, haze ) + sunColor * 0.16 * g.b;
  gl_FragColor = sRGBTransferOETF( vec4( color, 1.0 ) );
  // Half a step of noise, so slow gradients in the mist don't show as bands
  gl_FragColor.rgb += ( pattern( ivec2( gl_FragCoord.xy ) ) - 0.5 ) / 255.0;
}
`;

export class PostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private picture: THREE.WebGLRenderTarget | null = null;
  private gathered: THREE.WebGLRenderTarget | null = null;
  private smoothed: THREE.WebGLRenderTarget | null = null;
  private readonly size = new THREE.Vector2();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly gather: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly finish: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const pass = (name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ name, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const shared = { depthMap: { value: null }, range: { value: new THREE.Vector2() } };
    this.gather = pass('gather', gatherShader, {
      ...shared,
      lens: { value: new THREE.Vector2() }, pixels: { value: new THREE.Vector2() }, cameraMatrix: { value: new THREE.Matrix4() },
      shadowMap: { value: null }, shadowMatrix: { value: new THREE.Matrix4() }, shadowOn: { value: 0 },
      fxNoise: { value: null }, fxTime: { value: 0 }, fxMist: { value: 0 }, fxSunDir: { value: new THREE.Vector3() },
    });
    this.smooth = pass('smooth', smoothShader, { gathered: { value: null } });
    this.finish = pass('finish', finishShader, {
      ...shared,
      picture: { value: null }, gathered: { value: null }, fxMistColor: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() },
    });
    // One big triangle over the whole picture
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(geo, this.finish);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** Draw `scene` onto the canvas with everything above. The canvas's own depth is left empty. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, world: PostWorld): void {
    const { renderer } = this;
    this.resize();
    const { picture, gathered, smoothed } = this;
    if (!picture || !gathered || !smoothed) return;
    world.drawMirror(renderer, scene, camera);

    renderer.setRenderTarget(picture);
    renderer.clear();
    renderer.render(scene, camera);

    const { fx, sun } = world;
    const top = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom;
    const g = this.gather.uniforms;
    g.depthMap!.value = picture.depthTexture;
    (g.range!.value as THREE.Vector2).set(camera.near, camera.far);
    (g.lens!.value as THREE.Vector2).set(top * camera.aspect, top);
    (g.pixels!.value as THREE.Vector2).copy(this.size);
    (g.cameraMatrix!.value as THREE.Matrix4).copy(camera.matrixWorld);
    const shadow = renderer.shadowMap.enabled ? sun.shadow.map?.depthTexture ?? null : null;
    g.shadowMap!.value = shadow;
    g.shadowOn!.value = shadow ? 1 : 0;
    (g.shadowMatrix!.value as THREE.Matrix4).copy(sun.shadow.matrix);
    g.fxNoise!.value = fx.uniforms.fxNoise.value;
    g.fxTime!.value = fx.uniforms.fxTime.value;
    g.fxMist!.value = fx.uniforms.fxMist.value;
    (g.fxSunDir!.value as THREE.Vector3).copy(fx.uniforms.fxSunDir.value);
    this.draw(this.gather, gathered);

    this.smooth.uniforms.gathered!.value = gathered.texture;
    this.draw(this.smooth, smoothed);

    const f = this.finish.uniforms;
    f.depthMap!.value = picture.depthTexture;
    f.picture!.value = picture.texture;
    f.gathered!.value = smoothed.texture;
    (f.fxMistColor!.value as THREE.Vector3).copy(fx.uniforms.fxMistColor.value);
    (f.sunColor!.value as THREE.Color).copy(sun.color).multiplyScalar(sun.intensity);
    this.draw(this.finish, null);
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.picture && this.picture.width === x && this.picture.height === y) return;
    this.free();
    if (x < 2 || y < 2) return;
    const depthTexture = new THREE.DepthTexture(x, y);
    this.picture = screenLikeTarget(x, y, { samples: 4, depthTexture, minFilter: THREE.LinearFilter });
    const half = () => new THREE.WebGLRenderTarget(Math.ceil(x / 2), Math.ceil(y / 2), {
      type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    this.gathered = half();
    this.smoothed = half();
  }

  private free(): void {
    this.picture?.depthTexture?.dispose();
    this.picture?.dispose();
    this.gathered?.dispose();
    this.smoothed?.dispose();
    this.picture = this.gathered = this.smoothed = null;
  }

  dispose(): void {
    this.free();
    this.quad.geometry.dispose();
    this.gather.dispose();
    this.smooth.dispose();
    this.finish.dispose();
  }
}
