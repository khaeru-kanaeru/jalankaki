import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AvatarConfig, EmoteId } from '../types/game';
import {
  AvatarRig,
  buildStreetwearAvatar,
  detectSoftwareWebGL,
  disposeObject3D,
  updateAvatarRig,
} from './avatarBuilder';

interface AvatarStudioCanvasProps {
  avatar: AvatarConfig;
  previewPose: 'idle' | 'walk' | Exclude<EmoteId, 'none'>;
}

export const AvatarStudioCanvas: React.FC<AvatarStudioCanvasProps> = ({
  avatar,
  previewPose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef(previewPose);
  poseRef.current = previewPose;

  const rebuildRef = useRef<((cfg: AvatarConfig) => void) | null>(null);
  const avatarKey = JSON.stringify(avatar);

  useEffect(() => {
    rebuildRef.current?.(avatar);
  }, [avatarKey]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EEF2F7');
    scene.fog = new THREE.Fog('#EEF2F7', 6.5, 14);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 40);
    camera.position.set(0, 1.28, 3.25);
    camera.lookAt(0, 0.92, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(w, h);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // 3-point bright studio lighting
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 1.05));

    const key = new THREE.DirectionalLight(0xfff7ed, 1.45);
    key.position.set(2.8, 4.8, 3.6);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.set(512, 512);
    key.shadow.camera.left = -2.2;
    key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 2.5;
    key.shadow.camera.bottom = -1.5;
    key.shadow.bias = -0.0005;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x60a5fa, 0.85);
    rim.position.set(-3.2, 2.8, -3.0);
    scene.add(rim);

    // Clean modern streetwear studio turntable pedestal
    const pedestalGroup = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 1.02, 0.14, 32),
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.35,
        metalness: 0.08,
      })
    );
    disc.position.y = -0.07;
    disc.receiveShadow = !isSoftwareGl;
    pedestalGroup.add(disc);

    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.93, 0.018, 8, 40),
      new THREE.MeshStandardMaterial({
        color: '#2563EB',
        roughness: 0.25,
        metalness: 0.5,
      })
    );
    accentRing.rotation.x = Math.PI / 2;
    accentRing.position.y = -0.005;
    pedestalGroup.add(accentRing);
    scene.add(pedestalGroup);

    let rig: AvatarRig = buildStreetwearAvatar(avatar, !isSoftwareGl);
    scene.add(rig.root);

    rebuildRef.current = (cfg: AvatarConfig) => {
      const prevYaw = rig.root.rotation.y;
      scene.remove(rig.root);
      disposeObject3D(rig.root);
      rig = buildStreetwearAvatar(cfg, !isSoftwareGl);
      rig.root.rotation.y = prevYaw;
      scene.add(rig.root);
    };

    // Drag-to-orbit rotation
    let dragging = false;
    let lastX = 0;
    let targetYaw = 0.25;
    let currentYaw = 0.25;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      renderer.domElement.style.cursor = 'grabbing';
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      targetYaw += dx * 0.012;
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const nw = Math.max(1, container.clientWidth);
      const nh = Math.max(1, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();

      if (!dragging && !isSoftwareGl) {
        targetYaw += dt * 0.18;
      }
      currentYaw = THREE.MathUtils.damp(currentYaw, targetYaw, 10, dt);
      rig.root.rotation.y = currentYaw;
      pedestalGroup.rotation.y = currentYaw * 0.5;

      const pose = poseRef.current;
      updateAvatarRig(
        rig,
        {
          isMoving: pose === 'walk',
          isSprinting: false,
          emote: pose === 'idle' || pose === 'walk' ? 'none' : pose,
        },
        dt,
        elapsed
      );

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      disposeObject3D(rig.root);
      disposeObject3D(pedestalGroup);
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full min-h-[260px] rounded-xl overflow-hidden bg-[#EEF2F7] border border-slate-200">
      <div ref={mountRef} className="w-full h-full" />
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-slate-900/75 px-3 py-1 text-[11px] font-medium text-white whitespace-nowrap">
        Geser untuk putar 360°
      </div>
    </div>
  );
};
