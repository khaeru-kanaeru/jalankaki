import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AvatarConfig,
  CameraMode,
  EmoteId,
  GraphicsQuality,
  MissionCheckpoint,
  PlayerState,
  StreetViewLinkInfo,
} from '../types/game';
import {
  bearingDegrees,
  formatDistance,
  haversineMeters,
  shortestAngleDelta,
  toRad,
} from '../utils/geo';
import { STAGE_TRANSITION_M } from '../utils/roadCollider';
import {
  AvatarRig,
  buildStreetwearAvatar,
  detectSoftwareWebGL,
  disposeObject3D,
  updateAvatarRig,
} from './avatarBuilder';

export interface LivePovRef {
  lat: number;
  lng: number;
  heading: number;
  pitch: number;
  isMoving: boolean;
  isSprinting: boolean;
  turnBank: number;
  moveInputX: number;
  moveInputZ: number;
  charWorldHeading: number;
  /** True 3D world-space offset in meters from the current static Street View camera origin */
  charWorldEastM: number;
  charWorldNorthM: number;
  charPosY: number;
  velY: number;
  worldSpeed: number;
  stepProgress: number;
  hitWall: boolean;
  wallNormalE: number;
  wallNormalN: number;
  links: StreetViewLinkInfo[];
}

interface ProjectedLabel {
  id: string;
  name: string;
  sublabel: string;
  x: number;
  y: number;
  kind: 'friend' | 'checkpoint';
  chatBubble?: string;
}

interface DustParticle {
  mesh: THREE.Mesh;
  worldE: number;
  worldN: number;
  y: number;
  vE: number;
  vY: number;
  vN: number;
  life: number;
  maxLife: number;
}

interface StreetViewOverlay3DProps {
  localAvatar: AvatarConfig;
  localEmote: EmoteId;
  cameraMode: CameraMode;
  graphicsQuality: GraphicsQuality;
  povRef: React.MutableRefObject<LivePovRef>;
  remotePlayers: PlayerState[];
  checkpoints: MissionCheckpoint[];
  recentChatsBySender: Record<string, { text: string; ts: number }>;
}

const _projVec = new THREE.Vector3();

// Google Street View car roof camera height (~2.45m above asphalt road)
const SV_CAMERA_HEIGHT = 2.45;
const SUN_WORLD_AZIMUTH_DEG = 215;

// Compute exact Three.js vertical FOV matching Google Street View at zoom = 1.15 (hFOV ≈ 81.1°)
function computeMatchedVerticalFov(width: number, height: number): number {
  const aspect = Math.max(0.6, width / Math.max(1, height));
  const svHorizontalFovRad = toRad(180 / Math.pow(2, 1.15));
  const vFovRad = 2 * Math.atan(Math.tan(svHorizontalFovRad / 2) / aspect);
  return THREE.MathUtils.clamp((vFovRad * 180) / Math.PI, 40, 68);
}

/** Convert world (East, North) meters relative to Street View camera into Three.js camera-space (x, z) */
function worldToCameraXZ(
  worldE: number,
  worldN: number,
  camHeadingRad: number
): { x: number; z: number } {
  const sinH = Math.sin(camHeadingRad);
  const cosH = Math.cos(camHeadingRad);
  const right = worldE * cosH - worldN * sinH;
  const forward = worldE * sinH + worldN * cosH;
  return { x: right, z: -forward };
}

function buildCheckpointBeacon(): THREE.Group {
  const group = new THREE.Group();

  const crystalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#F97316'),
    emissive: new THREE.Color('#EA580C'),
    emissiveIntensity: 0.48,
    roughness: 0.22,
    metalness: 0.35,
  });

  const ringMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#38BDF8'),
    emissive: new THREE.Color('#2563EB'),
    emissiveIntensity: 0.42,
    roughness: 0.3,
    metalness: 0.6,
  });

  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), crystalMat);
  crystal.position.y = 2.05;
  crystal.name = 'crystal';
  group.add(crystal);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.06, 8, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.16;
  ring.name = 'ring';
  group.add(ring);

  const beamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#F97316'),
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.45, 3.2, 12, 1, true),
    beamMat
  );
  beam.position.y = 1.6;
  group.add(beam);

  return group;
}

/** Ground-flush checkpoint direction arrow only (no floating sci-fi ring) */
function buildGroundPointer(): { group: THREE.Group; cpPointer: THREE.Group } {
  const group = new THREE.Group();

  const cpPointer = new THREE.Group();
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.28);
  arrowShape.lineTo(-0.14, 0);
  arrowShape.lineTo(0.14, 0);
  arrowShape.closePath();

  const arrowMesh = new THREE.Mesh(
    new THREE.ShapeGeometry(arrowShape),
    new THREE.MeshBasicMaterial({
      color: '#F97316',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  arrowMesh.rotation.x = -Math.PI / 2;
  arrowMesh.position.set(0, 0.015, -0.82);
  cpPointer.add(arrowMesh);
  cpPointer.visible = false;
  group.add(cpPointer);

  return { group, cpPointer };
}

/** Subtle pavement chevron marking road section exits when walking near transition zone */
function buildRoadExitChevron(): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.55);
  shape.lineTo(-0.48, 0.05);
  shape.lineTo(-0.32, -0.08);
  shape.lineTo(0, 0.26);
  shape.lineTo(0.32, -0.08);
  shape.lineTo(0.48, 0.05);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: '#38BDF8',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  return mesh;
}

export const StreetViewOverlay3D: React.FC<StreetViewOverlay3DProps> = ({
  localAvatar,
  localEmote,
  cameraMode,
  graphicsQuality,
  povRef,
  remotePlayers,
  checkpoints,
  recentChatsBySender,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);

  const propsRef = useRef({
    localAvatar,
    localEmote,
    cameraMode,
    graphicsQuality,
    remotePlayers,
    checkpoints,
    recentChatsBySender,
  });
  propsRef.current = {
    localAvatar,
    localEmote,
    cameraMode,
    graphicsQuality,
    remotePlayers,
    checkpoints,
    recentChatsBySender,
  };

  const localAvatarKey = JSON.stringify(localAvatar);
  const rebuildLocalRef = useRef<((cfg: AvatarConfig) => void) | null>(null);
  const applyQualityRef = useRef<((q: GraphicsQuality) => void) | null>(null);

  useEffect(() => {
    rebuildLocalRef.current?.(localAvatar);
  }, [localAvatarKey]);

  useEffect(() => {
    applyQualityRef.current?.(graphicsQuality);
  }, [graphicsQuality]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const scene = new THREE.Scene();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    let baseVFov = computeMatchedVerticalFov(width, height);
    const camera = new THREE.PerspectiveCamera(baseVFov, width / height, 0.1, 220);
    // Static perspective camera pinned at Street View roof capture origin (0, 2.45, 0)
    camera.position.set(0, SV_CAMERA_HEIGHT, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(width, height);

    const applyQuality = (q: GraphicsQuality) => {
      const dprCap = q === 'ultra-light' ? 1 : q === 'balanced' ? 1.5 : 2;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, dprCap));
      renderer.shadowMap.enabled = !isSoftwareGl && q !== 'ultra-light';
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    };
    applyQuality(propsRef.current.graphicsQuality);
    applyQualityRef.current = applyQuality;

    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.98);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.5);
    keyLight.position.set(4, 10, -4);
    keyLight.target.position.set(0, 0, -5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    rimLight.position.set(-4, 3, -4);
    scene.add(rimLight);

    // Wide invisible asphalt shadow catcher plane covering the entire 360° street environment
    const shadowCatcherGeo = new THREE.PlaneGeometry(60, 60);
    const shadowCatcherMat = new THREE.ShadowMaterial({
      color: 0x050912,
      opacity: 0.46,
    });
    const shadowCatcher = new THREE.Mesh(shadowCatcherGeo, shadowCatcherMat);
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.set(0, 0, 0);
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    // Subtle building-facade collider boundary shimmer (only visible when character touches a wall)
    const wallShimmerGeo = new THREE.PlaneGeometry(1.4, 0.55);
    const wallShimmerMat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wallShimmer = new THREE.Mesh(wallShimmerGeo, wallShimmerMat);
    wallShimmer.visible = false;
    scene.add(wallShimmer);

    // Pool of up to 4 ground-flush road-exit chevrons (shows intersections/next sections when nearby)
    const exitChevrons: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const ch = buildRoadExitChevron();
      scene.add(ch);
      exitChevrons.push(ch);
    }

    // Local Player Streetwear Avatar + Grounded Checkpoint Pointer
    const localAnchor = new THREE.Group();
    scene.add(localAnchor);

    const { group: groundPointer, cpPointer } = buildGroundPointer();
    localAnchor.add(groundPointer);

    let localRig: AvatarRig = buildStreetwearAvatar(propsRef.current.localAvatar, !isSoftwareGl);
    localRig.root.position.set(0, 0, -4.8);
    localRig.root.rotation.y = Math.PI;
    localAnchor.add(localRig.root);

    rebuildLocalRef.current = (cfg: AvatarConfig) => {
      const prevPos = localRig.root.position.clone();
      const prevRotY = localRig.root.rotation.y;
      localAnchor.remove(localRig.root);
      disposeObject3D(localRig.root);
      localRig = buildStreetwearAvatar(cfg, !isSoftwareGl);
      localRig.root.position.copy(prevPos);
      localRig.root.rotation.y = prevRotY;
      localAnchor.add(localRig.root);
    };

    // World-space pooled sneaker dust particles (stay anchored to the street even when rotating camera)
    const dustPool: DustParticle[] = [];
    const dustGeo = new THREE.SphereGeometry(0.065, 6, 6);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#E2E8F0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(dustGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      dustPool.push({
        mesh,
        worldE: 0,
        worldN: 0,
        y: 0,
        vE: 0,
        vY: 0,
        vN: 0,
        life: 0,
        maxLife: 0.45,
      });
    }
    let dustIdx = 0;
    let dustSpawnAccum = 0;

    const spawnDust = (worldE: number, worldN: number, count = 1) => {
      for (let c = 0; c < count; c++) {
        const p = dustPool[dustIdx];
        dustIdx = (dustIdx + 1) % dustPool.length;
        p.worldE = worldE + (Math.random() - 0.5) * 0.24;
        p.worldN = worldN + (Math.random() - 0.5) * 0.24;
        p.y = 0.035;
        p.mesh.scale.setScalar(0.75 + Math.random() * 0.45);
        p.vE = (Math.random() - 0.5) * 0.7;
        p.vY = 0.35 + Math.random() * 0.45;
        p.vN = (Math.random() - 0.5) * 0.7;
        p.life = 0.42;
        p.maxLife = 0.42;
        p.mesh.visible = true;
      }
    };

    // Remote Multiplayer Avatars & Checkpoint Beacons
    const remoteRigs = new Map<string, { rig: AvatarRig; avatarKey: string }>();
    const remoteRoot = new THREE.Group();
    scene.add(remoteRoot);

    const beaconMap = new Map<string, THREE.Group>();
    const beaconRoot = new THREE.Group();
    scene.add(beaconRoot);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      baseVFov = computeMatchedVerticalFov(w, h);
      camera.aspect = w / h;
      camera.fov = baseVFov;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let labelThrottle = 0;
    let hadLabels = false;
    let smoothedPitch = toRad(povRef.current.pitch);
    let smoothedCharWorldHeading = povRef.current.charWorldHeading;
    let wallShimmerAlpha = 0;
    let wasAirborne = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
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
      const pov = povRef.current;
      const {
        localEmote: emote,
        cameraMode: camMode,
        remotePlayers: peers,
        checkpoints: cps,
        recentChatsBySender: chats,
      } = propsRef.current;

      // Keep Three.js perspective camera locked 1:1 with static Street View lens (0 distortion!)
      if (Math.abs(camera.fov - baseVFov) > 0.05) {
        camera.fov = baseVFov;
        camera.updateProjectionMatrix();
      }

      // Pure static perspective camera at Street View roof elevation (2.45m)
      camera.position.set(0, camMode === 'third-person' ? SV_CAMERA_HEIGHT : 1.65, 0);

      const targetPitchRad = THREE.MathUtils.clamp(toRad(pov.pitch), -0.62, 0.62);
      smoothedPitch = THREE.MathUtils.damp(smoothedPitch, targetPitchRad, 22, dt);
      camera.rotation.order = 'YXZ';
      camera.rotation.x = smoothedPitch;
      camera.rotation.y = 0;

      const camHeadingRad = toRad(pov.heading);

      // Local character positioned in TRUE 3D WORLD COORDINATES (charWorldEastM, charWorldNorthM)
      // relative to the static Street View camera origin!
      localAnchor.visible = camMode === 'third-person';
      if (localAnchor.visible) {
        const isAirborne = pov.charPosY > 0.03;

        if (wasAirborne && !isAirborne) {
          spawnDust(pov.charWorldEastM, pov.charWorldNorthM, 3);
        }
        wasAirborne = isAirborne;

        // Zero-lag world-to-camera transform: character NEVER slides when rotating the camera!
        const camXZ = worldToCameraXZ(
          pov.charWorldEastM,
          pov.charWorldNorthM,
          camHeadingRad
        );
        localRig.root.position.set(camXZ.x, pov.charPosY, camXZ.z);

        // Lock directional sun & cast shadow to world compass and follow character anywhere in 360° street
        const relSunRad = toRad(shortestAngleDelta(pov.heading, SUN_WORLD_AZIMUTH_DEG));
        keyLight.position.set(
          camXZ.x + Math.sin(relSunRad) * 6.8,
          9.5,
          camXZ.z - Math.cos(relSunRad) * 6.8
        );
        keyLight.target.position.set(camXZ.x, 0, camXZ.z);
        keyLight.target.updateMatrixWorld();

        rimLight.position.set(
          camXZ.x - Math.sin(relSunRad) * 5.0,
          3.2,
          camXZ.z + Math.cos(relSunRad) * 5.0
        );

        // Keep contact shadows & checkpoint arrow pinned to pavement y = 0 even while jumping
        localRig.shadowMesh.position.y = 0.004 - pov.charPosY;
        localRig.leftFootShadow.position.y = 0.007 - pov.charPosY;
        localRig.rightFootShadow.position.y = 0.007 - pov.charPosY;
        groundPointer.position.set(camXZ.x, 0, camXZ.z);

        // Smooth world-space character heading (only turns when walking, 0 lag against camera rotation)
        const worldHeadingDelta = shortestAngleDelta(
          smoothedCharWorldHeading,
          pov.charWorldHeading
        );
        smoothedCharWorldHeading =
          (smoothedCharWorldHeading + worldHeadingDelta * (1 - Math.exp(-13 * dt)) + 360) % 360;

        const relCharHeadingDeg = shortestAngleDelta(pov.heading, smoothedCharWorldHeading);
        localRig.root.rotation.y = Math.PI - toRad(relCharHeadingDeg);

        updateAvatarRig(
          localRig,
          {
            isMoving: pov.isMoving,
            isSprinting: pov.isSprinting,
            isAirborne,
            emote: pov.isMoving ? 'none' : emote,
            turnBank: pov.isMoving ? pov.turnBank : 0,
          },
          dt,
          elapsed
        );

        if (pov.isMoving && !isAirborne) {
          dustSpawnAccum += dt * (pov.isSprinting ? 8.5 : 3.2);
          if (dustSpawnAccum >= 1) {
            dustSpawnAccum = 0;
            spawnDust(pov.charWorldEastM, pov.charWorldNorthM, 1);
          }
        }

        // Subtle building-facade collider boundary shimmer when pressing against a storefront wall
        const targetWallAlpha = pov.hitWall && pov.isMoving ? 0.34 : 0;
        wallShimmerAlpha = THREE.MathUtils.damp(wallShimmerAlpha, targetWallAlpha, 12, dt);
        if (wallShimmerAlpha > 0.015) {
          wallShimmer.visible = true;
          const wallWorldE = pov.charWorldEastM - pov.wallNormalE * 0.42;
          const wallWorldN = pov.charWorldNorthM - pov.wallNormalN * 0.42;
          const wallXZ = worldToCameraXZ(wallWorldE, wallWorldN, camHeadingRad);
          wallShimmer.position.set(wallXZ.x, 0.35, wallXZ.z);
          const normalCam = worldToCameraXZ(pov.wallNormalE, pov.wallNormalN, camHeadingRad);
          wallShimmer.rotation.y = Math.atan2(normalCam.x, normalCam.z);
          wallShimmerMat.opacity = wallShimmerAlpha;
        } else {
          wallShimmer.visible = false;
        }
      } else {
        wallShimmer.visible = false;
      }

      // Subtle pavement exit chevrons along open road arms when player approaches transition edge
      const activeLinks = pov.links;
      for (let i = 0; i < exitChevrons.length; i++) {
        const ch = exitChevrons[i];
        const link = activeLinks[i];
        if (!link || camMode !== 'third-person') {
          ch.visible = false;
          continue;
        }
        const rad = toRad(link.heading);
        const exitE = Math.sin(rad) * (STAGE_TRANSITION_M - 0.5);
        const exitN = Math.cos(rad) * (STAGE_TRANSITION_M - 0.5);
        const distToExit = Math.hypot(pov.charWorldEastM - exitE, pov.charWorldNorthM - exitN);

        if (distToExit < 6.5) {
          const chXZ = worldToCameraXZ(exitE, exitN, camHeadingRad);
          ch.visible = true;
          ch.position.set(chXZ.x, 0.025, chXZ.z);
          ch.rotation.y = Math.PI - toRad(shortestAngleDelta(pov.heading, link.heading));
          const proximity = Math.max(0, 1 - distToExit / 6.5);
          const pulse = 0.78 + Math.sin(elapsed * 4.5) * 0.22;
          (ch.material as THREE.MeshBasicMaterial).opacity = proximity * 0.58 * pulse;
        } else {
          ch.visible = false;
        }
      }

      // Update world-anchored dust particles
      for (const p of dustPool) {
        if (p.life > 0) {
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
          } else {
            p.worldE += p.vE * dt;
            p.worldN += p.vN * dt;
            p.y += p.vY * dt;
            const dXZ = worldToCameraXZ(p.worldE, p.worldN, camHeadingRad);
            p.mesh.position.set(dXZ.x, p.y, dXZ.z);
            const ratio = p.life / p.maxLife;
            (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.42;
            const s = 0.8 + (1 - ratio) * 1.1;
            p.mesh.scale.setScalar(s);
          }
        }
      }

      // Nearest mission checkpoint pointer on pavement
      let nearestCpBearing: number | null = null;
      let nearestDist = Infinity;
      for (const cp of cps) {
        if (cp.capturedBy) continue;
        const d = haversineMeters(pov.lat, pov.lng, cp.lat, cp.lng);
        if (d < nearestDist) {
          nearestDist = d;
          nearestCpBearing = bearingDegrees(pov.lat, pov.lng, cp.lat, cp.lng);
        }
      }
      if (nearestCpBearing !== null) {
        cpPointer.visible = true;
        cpPointer.rotation.y = -toRad(shortestAngleDelta(pov.heading, nearestCpBearing));
      } else {
        cpPointer.visible = false;
      }

      // Sync remote multiplayer avatars in 3D space
      const activePeerIds = new Set<string>();
      const nextLabels: ProjectedLabel[] = [];
      const w = container.clientWidth;
      const h = container.clientHeight;
      const now = Date.now();

      for (const peer of peers) {
        activePeerIds.add(peer.id);
        const distM = haversineMeters(pov.lat, pov.lng, peer.lat, peer.lng);

        if (distM > 240) {
          const existing = remoteRigs.get(peer.id);
          if (existing) existing.rig.root.visible = false;
          continue;
        }

        const peerAvatarKey = JSON.stringify(peer.avatar);
        let record = remoteRigs.get(peer.id);
        if (!record || record.avatarKey !== peerAvatarKey) {
          if (record) {
            remoteRoot.remove(record.rig.root);
            disposeObject3D(record.rig.root);
          }
          const newRig = buildStreetwearAvatar(peer.avatar, !isSoftwareGl);
          remoteRoot.add(newRig.root);
          record = { rig: newRig, avatarKey: peerAvatarKey };
          remoteRigs.set(peer.id, record);
        }

        record.rig.root.visible = true;

        const brng = bearingDegrees(pov.lat, pov.lng, peer.lat, peer.lng);
        const relBearingRad = toRad(shortestAngleDelta(pov.heading, brng));
        const visualDist =
          distM < 2.2 ? 3.8 : Math.min(34, 3.0 + Math.pow(distM, 0.72));
        const angleOffset =
          distM < 2.2
            ? (peer.id.charCodeAt(peer.id.length - 1) % 2 === 0 ? 1 : -1) * 0.45
            : relBearingRad;

        const targetX = Math.sin(angleOffset) * visualDist;
        const targetZ = -Math.cos(angleOffset) * visualDist;

        record.rig.root.position.x = THREE.MathUtils.damp(
          record.rig.root.position.x,
          targetX,
          9,
          dt
        );
        record.rig.root.position.z = THREE.MathUtils.damp(
          record.rig.root.position.z,
          targetZ,
          9,
          dt
        );
        record.rig.root.position.y = 0;

        const peerYaw = Math.PI - toRad(shortestAngleDelta(pov.heading, peer.heading));
        record.rig.root.rotation.y = peerYaw;

        const activePeerEmote: EmoteId =
          peer.emote !== 'none' && now - peer.emoteTs < 4500 ? peer.emote : 'none';
        updateAvatarRig(
          record.rig,
          {
            isMoving: peer.isMoving,
            isSprinting: peer.isSprinting,
            emote: activePeerEmote,
          },
          dt,
          elapsed
        );

        _projVec.set(
          record.rig.root.position.x,
          1.98,
          record.rig.root.position.z
        );
        _projVec.project(camera);
        if (_projVec.z < 1 && _projVec.z > -1) {
          const sx = (_projVec.x * 0.5 + 0.5) * w;
          const sy = (-_projVec.y * 0.5 + 0.5) * h;
          if (sx > -80 && sx < w + 80 && sy > 20 && sy < h - 20) {
            const recentChat = chats[peer.id];
            const chatBubble =
              recentChat && now - recentChat.ts < 6500 ? recentChat.text : undefined;
            nextLabels.push({
              id: `peer-${peer.id}`,
              name: peer.name,
              sublabel: distM < 3 ? 'Di sebelahmu' : formatDistance(distM),
              x: sx,
              y: sy,
              kind: 'friend',
              chatBubble,
            });
          }
        }
      }

      for (const [pid, rec] of remoteRigs.entries()) {
        if (!activePeerIds.has(pid)) {
          remoteRoot.remove(rec.rig.root);
          disposeObject3D(rec.rig.root);
          remoteRigs.delete(pid);
        }
      }

      // Sync active mission checkpoint beacons in 3D
      const activeCpIds = new Set<string>();
      for (const cp of cps) {
        if (cp.capturedBy) continue;
        activeCpIds.add(cp.id);

        let beacon = beaconMap.get(cp.id);
        if (!beacon) {
          beacon = buildCheckpointBeacon();
          beaconRoot.add(beacon);
          beaconMap.set(cp.id, beacon);
        }

        const distM = haversineMeters(pov.lat, pov.lng, cp.lat, cp.lng);
        const brng = bearingDegrees(pov.lat, pov.lng, cp.lat, cp.lng);
        const relBearingRad = toRad(shortestAngleDelta(pov.heading, brng));
        const visualDist = Math.min(48, Math.max(5.5, distM * 0.25));

        beacon.position.set(
          Math.sin(relBearingRad) * visualDist,
          0,
          -Math.cos(relBearingRad) * visualDist
        );

        const crystal = beacon.getObjectByName('crystal');
        if (crystal) {
          crystal.rotation.y = elapsed * 1.8;
          crystal.position.y = 2.05 + Math.sin(elapsed * 2.8 + cp.index) * 0.22;
        }
        const ring = beacon.getObjectByName('ring');
        if (ring) {
          const s = 1 + Math.sin(elapsed * 3.2) * 0.14;
          ring.scale.set(s, s, 1);
        }

        _projVec.set(beacon.position.x, 3.05, beacon.position.z);
        _projVec.project(camera);
        if (_projVec.z < 1 && _projVec.z > -1) {
          const sx = (_projVec.x * 0.5 + 0.5) * w;
          const sy = (-_projVec.y * 0.5 + 0.5) * h;
          if (sx > 24 && sx < w - 24 && sy > 40 && sy < h - 40) {
            nextLabels.push({
              id: `cp-${cp.id}`,
              name: cp.title,
              sublabel: formatDistance(distM),
              x: sx,
              y: sy,
              kind: 'checkpoint',
            });
          }
        }
      }

      for (const [cid, group] of beaconMap.entries()) {
        if (!activeCpIds.has(cid)) {
          beaconRoot.remove(group);
          disposeObject3D(group);
          beaconMap.delete(cid);
        }
      }

      renderer.render(scene, camera);

      labelThrottle += dt;
      if (labelThrottle >= 0.08) {
        labelThrottle = 0;
        if (nextLabels.length > 0 || hadLabels) {
          hadLabels = nextLabels.length > 0;
          setLabels(nextLabels);
        }
      }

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
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      disposeObject3D(localRig.root);
      disposeObject3D(groundPointer);
      shadowCatcherGeo.dispose();
      shadowCatcherMat.dispose();
      wallShimmerGeo.dispose();
      wallShimmerMat.dispose();
      exitChevrons.forEach((c) => {
        c.geometry.dispose();
        (c.material as THREE.Material).dispose();
      });
      dustGeo.dispose();
      dustPool.forEach((p) => (p.mesh.material as THREE.Material).dispose());
      for (const rec of remoteRigs.values()) disposeObject3D(rec.rig.root);
      for (const b of beaconMap.values()) disposeObject3D(b);
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [povRef]);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 52%, rgba(0,0,0,0) 66%, rgba(2,6,23,0.3) 100%)',
        }}
      />

      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="pointer-events-auto absolute bottom-24 left-1/2 -translate-x-1/2 rounded-xl bg-slate-900/90 border border-white/15 px-4 py-2 text-xs text-slate-200">
          Mode ringan aktif: tampilan 3D WebGL sedang dipulihkan.
        </div>
      )}

      {labels.map((lbl) => (
        <div
          key={lbl.id}
          style={{
            transform: `translate3d(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px, 0) translate(-50%, -100%)`,
          }}
          className="absolute top-0 left-0 will-change-transform flex flex-col items-center gap-1"
        >
          {lbl.chatBubble && (
            <div className="max-w-[200px] rounded-xl bg-white px-2.5 py-1 text-xs font-medium text-slate-900 shadow-lg border border-slate-200 text-center">
              {lbl.chatBubble}
            </div>
          )}
          {lbl.kind === 'checkpoint' ? (
            <div className="rounded-lg bg-orange-500/95 px-2.5 py-1 text-white shadow-md border border-orange-300/40 flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-xs font-semibold">{lbl.name}</span>
              <span className="text-[11px] font-mono-tabular opacity-90">{lbl.sublabel}</span>
            </div>
          ) : (
            <div className="rounded-lg bg-slate-900/88 px-2.5 py-1 text-white shadow-md border border-white/15 flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-xs font-semibold">{lbl.name}</span>
              <span className="text-[11px] font-mono-tabular text-sky-300">{lbl.sublabel}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
