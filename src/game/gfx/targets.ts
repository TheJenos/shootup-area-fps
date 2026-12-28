import * as THREE from 'three';

/**
 * A render target drawn into exactly like the canvas: colours are stored encoded (sRGB), so transparent
 * things blend the same as they do on screen (a cloaked player is as faint as on any other quality) and
 * every material keeps the shader it already has. three.js keeps that behaviour for targets marked as an
 * XR session's; the plain RGBA8 storage stops WebGL encoding a second time.
 */
export function screenLikeTarget(width: number, height: number, options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, { ...options, colorSpace: THREE.SRGBColorSpace });
  target.texture.internalFormat = 'RGBA8';
  (target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  return target;
}
