import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { loadCharacter } from '../game/character';
import { loadGunModels } from '../game/guns';
import { RemotePlayer } from '../game/remotePlayer';
import { reducedMotion } from '../game/settings';
import type { PlayerState } from '../types';

const FRAME_MS = 1000 / 30;
/** Seconds for one turn on the spot */
const TURN = 12;

/** How others will see you: the game's own player model, turning slowly in `look`. */
export function LookPreview({ look, name }: { look: string; name: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const show = useRef<((look: string) => void) | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return; // no WebGL: the names of the looks will have to do
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x4a4238, 2.2));
    const sun = new THREE.DirectionalLight(0xfff1d8, 2.6);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 1.25, 4.1);
    camera.lookAt(0, 0.95, 0);

    let player: RemotePlayer | null = null;
    let disposed = false;
    let frame = 0;
    let last = 0;
    // (Facing the camera, a little to the side.)
    let yaw = Math.PI + 0.5;
    const data = (): PlayerState => ({ name, color: '#3d8bff', team: 'blue', x: 0, y: 0, z: 0, yaw, pitch: 0, hp: 100, alive: true, kills: 0, deaths: 0, gun: 'rifle', look: lookRef.current });
    const draw = (dt: number) => {
      if (!player) return;
      player.setData(data());
      player.update(dt);
      renderer.render(scene, camera);
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (document.hidden || now - last < FRAME_MS) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!reducedMotion()) yaw += (dt / TURN) * Math.PI * 2;
      draw(dt);
    };
    const size = () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const resize = new ResizeObserver(size);
    resize.observe(host);
    show.current = (key) => player?.setLook(key);
    Promise.all([loadCharacter(), loadGunModels()]).then(([character]) => {
      if (disposed) return;
      player = new RemotePlayer('preview', data(), scene, character);
      size();
      frame = requestAnimationFrame(loop);
    }).catch((err: unknown) => console.warn('Could not show the look', err));

    return () => {
      disposed = true;
      show.current = null;
      cancelAnimationFrame(frame);
      resize.disconnect();
      player?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    // (A new look is put on the same player, below.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => show.current?.(look), [look]);

  return <div ref={hostRef} className="look-preview" aria-hidden="true" />;
}
