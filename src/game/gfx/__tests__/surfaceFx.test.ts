import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FRAGMENT_EDITS, SurfaceFx, VERTEX_EDITS, shadowPars } from '../surfaceFx';

const count = (text: string, part: string) => text.split(part).length - 1;

/** What three.js would hand the material's onBeforeCompile */
const compile = (mat: THREE.MeshStandardMaterial) => {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, null as never);
  return shader;
};

describe('the shader edits fit this version of three.js', () => {
  it('every place they go is there, once', () => {
    for (const [at] of VERTEX_EDITS) expect(count(THREE.ShaderLib.standard.vertexShader, at), at).toBe(1);
    for (const [at] of FRAGMENT_EDITS) expect(count(THREE.ShaderLib.standard.fragmentShader, at), at).toBe(1);
  });

  it("three.js's own shadow lookup steps aside for ours", () => {
    expect(count(shadowPars(), 'float getShadow( sampler2DShadow shadowMap,')).toBe(1);
    expect(count(shadowPars(), 'float fxPlainShadow( sampler2DShadow shadowMap,')).toBe(1);
  });
});

describe('SurfaceFx', () => {
  it('recompiles its materials when the level changes, and only then', () => {
    const fx = new SurfaceFx();
    const mat = fx.add(new THREE.MeshStandardMaterial(), { world: true });
    const low = mat.customProgramCacheKey();
    let version = mat.version;
    fx.setLevel(0);
    expect(mat.version).toBe(version);
    fx.setLevel(2);
    expect(mat.version).toBeGreaterThan(version);
    expect(mat.customProgramCacheKey()).not.toBe(low);
    // A disposed material is let go.
    version = mat.version;
    mat.dispose();
    fx.setLevel(1);
    expect(mat.version).toBe(version);
  });

  it('shares its uniforms with every material, so one write reaches all', () => {
    const fx = new SurfaceFx();
    const a = compile(fx.add(new THREE.MeshStandardMaterial(), { rim: 0.3 }));
    const b = compile(fx.add(new THREE.MeshStandardMaterial(), { floor: true, world: true }));
    expect(a.uniforms.fxTime).toBe(fx.uniforms.fxTime);
    expect(b.uniforms.fxTime).toBe(fx.uniforms.fxTime);
  });

  it('puts mist in the material everywhere but on high, where the post pass draws it', () => {
    const fx = new SurfaceFx();
    const mat = fx.add(new THREE.MeshStandardMaterial());
    for (const [level, mist] of [[0, 1], [1, 1], [2, 0]] as const) {
      fx.setLevel(level);
      expect(count(compile(mat).fragmentShader, '#define FX_MIST'), `level ${level}`).toBe(mist);
    }
  });
});
