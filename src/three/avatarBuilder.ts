import * as THREE from 'three';
import type { AvatarConfig, EmoteId } from '../types/game';

export interface AvatarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  shadowMesh: THREE.Mesh;
  leftFootShadow: THREE.Mesh;
  rightFootShadow: THREE.Mesh;
  walkPhase: number;
  emoteTime: number;
  lastEmote: EmoteId;
}

export interface AvatarAnimInput {
  isMoving: boolean;
  isSprinting: boolean;
  isAirborne?: boolean;
  emote: EmoteId;
  turnBank?: number;
}

let cachedShadowTex: THREE.CanvasTexture | null = null;

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.04,
      size / 2,
      size / 2,
      size * 0.49
    );
    grad.addColorStop(0, 'rgba(5, 9, 18, 0.86)');
    grad.addColorStop(0.42, 'rgba(8, 13, 24, 0.48)');
    grad.addColorStop(0.75, 'rgba(10, 16, 28, 0.16)');
    grad.addColorStop(1, 'rgba(10, 16, 28, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedShadowTex = tex;
  return tex;
}

function createGraphicTeeTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle fabric grain
    ctx.fillStyle = 'rgba(0,0,0,0.035)';
    for (let y = 0; y < 256; y += 6) {
      ctx.fillRect(0, y, 256, 2);
    }

    // Bold geometric modern streetwear emblem on chest (front UV band)
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.moveTo(86, 86);
    ctx.lineTo(170, 86);
    ctx.lineTo(154, 150);
    ctx.lineTo(102, 150);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(102, 108, 52, 8);
    ctx.fillRect(112, 124, 32, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function stdMat(
  color: string,
  roughness: number,
  metalness = 0.04,
  map?: THREE.Texture
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness,
    metalness,
    map: map ?? null,
  });
}

export function buildStreetwearAvatar(
  config: AvatarConfig,
  castShadow = true
): AvatarRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Rich grounded body drop shadow + per-sneaker contact AO shadows flush on pavement
  const shadowTex = getContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.68,
  });
  const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.92), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.004;
  root.add(shadowMesh);

  const footShadowGeo = new THREE.PlaneGeometry(0.28, 0.42);
  const leftFootShadow = new THREE.Mesh(
    footShadowGeo,
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    })
  );
  leftFootShadow.rotation.x = -Math.PI / 2;
  leftFootShadow.position.set(-0.135, 0.007, 0.045);

  const rightFootShadow = new THREE.Mesh(
    footShadowGeo,
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    })
  );
  rightFootShadow.rotation.x = -Math.PI / 2;
  rightFootShadow.position.set(0.135, 0.007, 0.045);
  root.add(leftFootShadow, rightFootShadow);

  // Shared materials with clear roughness/metalness contrast
  const skinMat = stdMat(config.skinColor, 0.68, 0.02);
  const hairMat = stdMat(config.hairColor, 0.78, 0.05);
  const topMat =
    config.topStyle === 'tee'
      ? stdMat('#FFFFFF', 0.85, 0.02, createGraphicTeeTexture(config.topColor, config.topAccent))
      : stdMat(config.topColor, config.topStyle === 'bomber' ? 0.42 : 0.82, config.topStyle === 'bomber' ? 0.18 : 0.04);
  const accentMat = stdMat(config.topAccent, 0.58, 0.08);
  const bottomMat = stdMat(config.bottomColor, 0.88, 0.03);
  const shoeMat = stdMat(config.shoeColor, 0.55, 0.08);
  const soleMat = stdMat('#F8FAFC', 0.36, 0.05);
  const accMat = stdMat(config.accessoryColor, 0.32, 0.35);
  const darkMat = stdMat('#0F172A', 0.25, 0.2);
  const whiteMat = stdMat('#FFFFFF', 0.3, 0.05);

  const setShadow = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = castShadow;
        child.receiveShadow = castShadow;
      }
    });
  };

  // --- LEGS & SNEAKERS (hip pivot at y = 0.76) ---
  const createLeg = (side: -1 | 1): THREE.Group => {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.135, 0.76, 0);

    if (config.bottomStyle === 'shorts') {
      const upper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.108, 0.32, 12),
        bottomMat
      );
      upper.position.y = -0.16;
      legGroup.add(upper);

      const calf = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.06, 0.32, 10),
        skinMat
      );
      calf.position.y = -0.46;
      legGroup.add(calf);

      // Crew street sock
      const sock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.066, 0.064, 0.1, 10),
        whiteMat
      );
      sock.position.y = -0.58;
      legGroup.add(sock);
    } else {
      const topRad = config.bottomStyle === 'cargo' ? 0.118 : 0.106;
      const botRad = config.bottomStyle === 'cargo' ? 0.098 : 0.072;
      const pant = new THREE.Mesh(
        new THREE.CylinderGeometry(topRad, botRad, 0.62, 12),
        bottomMat
      );
      pant.position.y = -0.31;
      legGroup.add(pant);

      if (config.bottomStyle === 'cargo') {
        const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.12), bottomMat);
        pocket.position.set(side * 0.095, -0.28, 0.01);
        legGroup.add(pocket);
      } else {
        const cuff = new THREE.Mesh(
          new THREE.CylinderGeometry(0.076, 0.074, 0.06, 10),
          accentMat
        );
        cuff.position.y = -0.6;
        legGroup.add(cuff);
      }
    }

    // Stylized multi-part sneaker sitting flush at y = -0.76 (world y = 0)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.69, 0.045);

    const soleHeight = config.shoeStyle === 'chunky' ? 0.065 : 0.045;
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.145, soleHeight, 0.27),
      soleMat
    );
    sole.position.y = -0.07 + soleHeight / 2;
    shoeGroup.add(sole);

    const upperHeight = config.shoeStyle === 'hightop' ? 0.14 : 0.095;
    const upper = new THREE.Mesh(
      new THREE.BoxGeometry(0.132, upperHeight, 0.24),
      shoeMat
    );
    upper.position.set(0, -0.07 + soleHeight + upperHeight / 2 - 0.01, -0.01);
    shoeGroup.add(upper);

    // Toe cap accent
    const toe = new THREE.Mesh(
      new THREE.BoxGeometry(0.126, 0.055, 0.08),
      accentMat
    );
    toe.position.set(0, -0.07 + soleHeight + 0.025, 0.085);
    shoeGroup.add(toe);

    legGroup.add(shoeGroup);
    return legGroup;
  };

  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  // --- TORSO (pelvis at y = 0.76) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.76, 0);
  bodyPivot.add(torsoGroup);

  // Hip base connector
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.24), bottomMat);
  pelvis.position.y = 0.04;
  torsoGroup.add(pelvis);

  // Main upper body
  const chestWidth = config.topStyle === 'hoodie' || config.topStyle === 'bomber' ? 0.48 : 0.44;
  const chestDepth = config.topStyle === 'hoodie' || config.topStyle === 'bomber' ? 0.29 : 0.25;
  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(chestWidth * 0.49, chestWidth * 0.45, 0.56, 14),
    topMat
  );
  chest.scale.set(1.06, 1, chestDepth / (chestWidth * 0.94));
  chest.position.y = 0.36;
  torsoGroup.add(chest);

  // Style-specific outerwear details
  if (config.topStyle === 'hoodie') {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.06), accentMat);
    pouch.position.set(0, 0.22, chestDepth * 0.47);
    torsoGroup.add(pouch);

    const hoodCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.15, 0.055, 8, 16),
      topMat
    );
    hoodCollar.rotation.x = Math.PI / 2 + 0.28;
    hoodCollar.position.set(0, 0.62, -0.04);
    torsoGroup.add(hoodCollar);

    const cordL = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), whiteMat);
    cordL.position.set(-0.055, 0.51, chestDepth * 0.48);
    const cordR = cordL.clone();
    cordR.position.x = 0.055;
    torsoGroup.add(cordL, cordR);
  } else if (config.topStyle === 'varsity') {
    const hemBand = new THREE.Mesh(
      new THREE.CylinderGeometry(chestWidth * 0.47, chestWidth * 0.46, 0.07, 14),
      accentMat
    );
    hemBand.scale.set(1.06, 1, chestDepth / (chestWidth * 0.94));
    hemBand.position.y = 0.11;
    torsoGroup.add(hemBand);

    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.03), accentMat);
    badge.position.set(0.11, 0.46, chestDepth * 0.48);
    torsoGroup.add(badge);
  } else if (config.topStyle === 'bomber') {
    const zipMat = stdMat('#E2E8F0', 0.2, 0.85);
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.5, 0.03), zipMat);
    zip.position.set(0, 0.36, chestDepth * 0.48);
    torsoGroup.add(zip);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.08, 12),
      accentMat
    );
    collar.position.y = 0.64;
    torsoGroup.add(collar);
  }

  // Torso accessories (backpack / crossbody)
  if (config.accessory === 'backpack') {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.16), accMat);
    pack.position.set(0, 0.38, -chestDepth * 0.5 - 0.08);
    torsoGroup.add(pack);

    const packPocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.05), darkMat);
    packPocket.position.set(0, 0.27, -chestDepth * 0.5 - 0.17);
    torsoGroup.add(packPocket);
  } else if (config.accessory === 'crossbody') {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, chestDepth + 0.05), accMat);
    strap.position.set(0, 0.37, 0);
    strap.rotation.z = -0.58;
    torsoGroup.add(strap);

    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.13, 0.07), accMat);
    pouch.position.set(-0.08, 0.26, chestDepth * 0.52);
    pouch.rotation.z = 0.2;
    torsoGroup.add(pouch);
  }

  // --- ARMS (shoulder pivots at y = 0.58 relative to torsoGroup) ---
  const createArm = (side: -1 | 1): THREE.Group => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * (chestWidth * 0.52 + 0.045), 0.56, 0);

    const sleeveMat = config.topStyle === 'varsity' ? accentMat : topMat;

    if (config.topStyle === 'tee') {
      const upperSleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.078, 0.074, 0.22, 10),
        sleeveMat
      );
      upperSleeve.position.y = -0.11;
      armGroup.add(upperSleeve);

      const forearm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.058, 0.05, 0.3, 10),
        skinMat
      );
      forearm.position.y = -0.35;
      armGroup.add(forearm);
    } else {
      const fullSleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.082, 0.062, 0.48, 10),
        sleeveMat
      );
      fullSleeve.position.y = -0.24;
      armGroup.add(fullSleeve);

      const wristCuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.06, 0.05, 10),
        accentMat
      );
      wristCuff.position.y = -0.47;
      armGroup.add(wristCuff);
    }

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 10), skinMat);
    hand.position.y = -0.53;
    armGroup.add(hand);

    return armGroup;
  };

  const leftArm = createArm(-1);
  const rightArm = createArm(1);
  torsoGroup.add(leftArm, rightArm);

  // --- HEAD GROUP (neck pivot at y = 0.68 relative to torsoGroup) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.68, 0);
  torsoGroup.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 10), skinMat);
  neck.position.y = 0.02;
  headGroup.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.205, 18, 16), skinMat);
  skull.scale.set(0.96, 1.04, 0.98);
  skull.position.y = 0.22;
  headGroup.add(skull);

  // Subtle ears
  const earGeo = new THREE.SphereGeometry(0.042, 8, 8);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.195, 0.21, 0);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.195, 0.21, 0);
  headGroup.add(earL, earR);

  // Expressive eyes (front = +Z)
  const eyeGeo = new THREE.SphereGeometry(0.026, 10, 10);
  const eyeL = new THREE.Mesh(eyeGeo, darkMat);
  eyeL.position.set(-0.07, 0.235, 0.18);
  const eyeR = new THREE.Mesh(eyeGeo, darkMat);
  eyeR.position.set(0.07, 0.235, 0.18);

  const shineGeo = new THREE.SphereGeometry(0.009, 6, 6);
  const shineL = new THREE.Mesh(shineGeo, whiteMat);
  shineL.position.set(-0.062, 0.244, 0.2);
  const shineR = new THREE.Mesh(shineGeo, whiteMat);
  shineR.position.set(0.078, 0.244, 0.2);
  headGroup.add(eyeL, eyeR, shineL, shineR);

  // Eyebrows
  const browGeo = new THREE.BoxGeometry(0.058, 0.014, 0.015);
  const browL = new THREE.Mesh(browGeo, hairMat);
  browL.position.set(-0.072, 0.28, 0.182);
  browL.rotation.z = 0.08;
  const browR = new THREE.Mesh(browGeo, hairMat);
  browR.position.set(0.072, 0.28, 0.182);
  browR.rotation.z = -0.08;
  headGroup.add(browL, browR);

  // Hair / Headwear
  if (config.hairStyle === 'cap') {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.218, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    dome.position.y = 0.245;
    headGroup.add(dome);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.024, 0.18), accentMat);
    brim.position.set(0, 0.285, 0.17);
    brim.rotation.x = 0.08;
    headGroup.add(brim);

    const button = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), accentMat);
    button.position.set(0, 0.465, 0);
    headGroup.add(button);
  } else if (config.hairStyle === 'beanie') {
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.222, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat
    );
    crown.scale.set(1, 1.15, 1);
    crown.position.y = 0.255;
    headGroup.add(crown);

    const cuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.195, 0.042, 8, 18),
      accentMat
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = 0.295;
    headGroup.add(cuff);
  } else if (config.hairStyle === 'fade') {
    const topCrop = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.11, 0.34),
      hairMat
    );
    topCrop.position.set(0, 0.405, -0.01);
    headGroup.add(topCrop);

    const backFade = new THREE.Mesh(
      new THREE.SphereGeometry(0.208, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      hairMat
    );
    backFade.position.set(0, 0.24, -0.015);
    headGroup.add(backFade);
  } else if (config.hairStyle === 'bob') {
    const capHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.222, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    capHair.position.set(0, 0.245, -0.01);
    headGroup.add(capHair);

    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.26), hairMat);
    sideL.position.set(-0.19, 0.18, -0.03);
    const sideR = sideL.clone();
    sideR.position.x = 0.19;
    const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.12), hairMat);
    backHair.position.set(0, 0.17, -0.17);
    headGroup.add(sideL, sideR, backHair);
  } else if (config.hairStyle === 'spiky') {
    const baseHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.212, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      hairMat
    );
    baseHair.position.y = 0.245;
    headGroup.add(baseHair);

    const spikeOffsets = [
      [-0.08, 0.45, 0.05, 0.25, -0.2],
      [0, 0.47, 0.06, 0.3, 0],
      [0.08, 0.45, 0.05, 0.25, 0.2],
      [-0.05, 0.46, -0.06, -0.25, -0.15],
      [0.06, 0.46, -0.06, -0.25, 0.15],
    ];
    spikeOffsets.forEach(([x, y, z, rx, rz]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 6), hairMat);
      cone.position.set(x, y, z);
      cone.rotation.set(rx, 0, rz);
      headGroup.add(cone);
    });
  }

  // Head Accessories
  if (config.accessory === 'sunglasses') {
    const lensMat = stdMat('#020617', 0.12, 0.7);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.022, 0.04), accMat);
    frame.position.set(0, 0.25, 0.2);
    const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.065, 0.026), lensMat);
    lensL.position.set(-0.075, 0.232, 0.206);
    const lensR = lensL.clone();
    lensR.position.x = 0.075;
    headGroup.add(frame, lensL, lensR);
  } else if (config.accessory === 'headphones') {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.23, 0.022, 8, 20, Math.PI),
      accMat
    );
    band.position.set(0, 0.245, 0);
    const cupGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.055, 14);
    cupGeo.rotateZ(Math.PI / 2);
    const cupL = new THREE.Mesh(cupGeo, darkMat);
    cupL.position.set(-0.225, 0.22, 0);
    const cupR = new THREE.Mesh(cupGeo, darkMat);
    cupR.position.set(0.225, 0.22, 0);
    const trimGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.062, 12);
    trimGeo.rotateZ(Math.PI / 2);
    const trimL = new THREE.Mesh(trimGeo, accMat);
    trimL.position.set(-0.225, 0.22, 0);
    const trimR = new THREE.Mesh(trimGeo, accMat);
    trimR.position.set(0.225, 0.22, 0);
    headGroup.add(band, cupL, cupR, trimL, trimR);
  }

  setShadow(bodyPivot);

  return {
    root,
    bodyPivot,
    torsoGroup,
    headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    shadowMesh,
    leftFootShadow,
    rightFootShadow,
    walkPhase: 0,
    emoteTime: 0,
    lastEmote: 'none',
  };
}

/** Frame-rate independent damped animation update (zero GC allocations) */
export function updateAvatarRig(
  rig: AvatarRig,
  input: AvatarAnimInput,
  dt: number,
  elapsed: number
) {
  const safeDt = Math.min(dt, 0.08);
  const dampSpeed = 12;

  if (input.emote !== rig.lastEmote) {
    rig.lastEmote = input.emote;
    rig.emoteTime = 0;
  } else if (input.emote !== 'none') {
    rig.emoteTime += safeDt;
  }

  let targetBodyY = 0;
  let targetBodyPitch = 0;
  let targetBodyRoll = -(input.turnBank ?? 0) * 0.22;
  let targetTorsoY = 0.76;
  let targetTorsoYaw = 0;
  let targetHeadPitch = 0;
  let targetHeadYaw = 0;
  let targetHeadRoll = 0;
  let targetLArmX = 0;
  let targetLArmZ = 0.12;
  let targetRArmX = 0;
  let targetRArmZ = -0.12;
  let targetLLegX = 0;
  let targetRLegX = 0;

  if (input.emote !== 'none') {
    const t = rig.emoteTime;
    if (input.emote === 'wave') {
      targetRArmZ = -2.45 + Math.sin(t * 11) * 0.35;
      targetRArmX = -0.25;
      targetLArmZ = 0.18;
      targetHeadRoll = 0.14;
      targetBodyY = Math.abs(Math.sin(t * 4)) * 0.03;
    } else if (input.emote === 'dance') {
      const beat = t * 7.5;
      targetBodyY = Math.abs(Math.sin(beat)) * 0.09;
      targetBodyRoll = Math.sin(beat * 0.5) * 0.14;
      targetTorsoYaw = Math.sin(beat * 0.5) * 0.26;
      targetLArmX = Math.sin(beat) * 0.9 - 0.5;
      targetRArmX = -Math.sin(beat) * 0.9 - 0.5;
      targetLArmZ = 0.55 + Math.cos(beat) * 0.35;
      targetRArmZ = -0.55 - Math.cos(beat) * 0.35;
      targetLLegX = Math.sin(beat) * 0.35;
      targetRLegX = -Math.sin(beat) * 0.35;
      targetHeadYaw = -targetTorsoYaw * 0.6;
    } else if (input.emote === 'jump') {
      const cycle = (t * 2.4) % 1;
      targetBodyY = Math.sin(cycle * Math.PI) * 0.42;
      targetLArmZ = 2.6;
      targetRArmZ = -2.6;
      targetLLegX = -Math.sin(cycle * Math.PI) * 0.35;
      targetRLegX = Math.sin(cycle * Math.PI) * 0.35;
    } else if (input.emote === 'peace') {
      targetTorsoYaw = 0.35;
      targetHeadYaw = -0.28;
      targetHeadRoll = -0.14;
      targetRArmX = -1.15;
      targetRArmZ = -0.45;
      targetLArmZ = 0.32;
      targetLLegX = -0.12;
      targetRLegX = 0.12;
    } else if (input.emote === 'clap') {
      const clap = Math.sin(t * 14);
      targetLArmX = -1.25;
      targetRArmX = -1.25;
      targetLArmZ = -0.25 + clap * 0.22;
      targetRArmZ = 0.25 - clap * 0.22;
      targetBodyY = Math.abs(clap) * 0.03;
    }
  } else if (input.isAirborne) {
    // Athletic mid-air jump pose (knees tucked, arms slightly lifted for balance)
    targetBodyPitch = input.isMoving ? 0.14 : 0.05;
    targetLArmX = -0.55;
    targetRArmX = -0.45;
    targetLArmZ = 0.55;
    targetRArmZ = -0.55;
    targetLLegX = -0.52;
    targetRLegX = 0.36;
    targetHeadPitch = -0.06;
  } else if (input.isMoving) {
    const freq = input.isSprinting ? 11.8 : 7.8;
    const amp = input.isSprinting ? 0.72 : 0.48;
    rig.walkPhase += safeDt * freq;
    const s = Math.sin(rig.walkPhase);

    // Inverted-pendulum hip kinematics: hip lowers during full stride so sneaker soles stay planted on y = 0
    const legAngle = Math.abs(s) * amp;
    targetBodyY = -0.76 * (1 - Math.cos(legAngle));
    targetBodyPitch = input.isSprinting ? 0.12 : 0.05;
    targetTorsoYaw = -s * 0.09;
    targetLLegX = s * amp;
    targetRLegX = -s * amp;
    targetLArmX = -s * amp * 0.82;
    targetRArmX = s * amp * 0.82;
    targetLArmZ = 0.13;
    targetRArmZ = -0.13;
  } else {
    // Subtle alive idle breathing
    targetTorsoY = 0.76 + Math.sin(elapsed * 2.2) * 0.012;
    targetLArmZ = 0.11 + Math.sin(elapsed * 2.2) * 0.025;
    targetRArmZ = -0.11 - Math.sin(elapsed * 2.2) * 0.025;
    targetHeadYaw = Math.sin(elapsed * 0.8) * 0.08;
    targetHeadPitch = Math.sin(elapsed * 1.4) * 0.03;
  }

  rig.bodyPivot.position.y = THREE.MathUtils.damp(
    rig.bodyPivot.position.y,
    targetBodyY,
    dampSpeed,
    safeDt
  );
  rig.bodyPivot.rotation.x = THREE.MathUtils.damp(
    rig.bodyPivot.rotation.x,
    targetBodyPitch,
    dampSpeed,
    safeDt
  );
  rig.bodyPivot.rotation.z = THREE.MathUtils.damp(
    rig.bodyPivot.rotation.z,
    targetBodyRoll,
    dampSpeed,
    safeDt
  );
  rig.torsoGroup.position.y = THREE.MathUtils.damp(
    rig.torsoGroup.position.y,
    targetTorsoY,
    dampSpeed,
    safeDt
  );
  rig.torsoGroup.rotation.y = THREE.MathUtils.damp(
    rig.torsoGroup.rotation.y,
    targetTorsoYaw,
    dampSpeed,
    safeDt
  );
  rig.headGroup.rotation.x = THREE.MathUtils.damp(
    rig.headGroup.rotation.x,
    targetHeadPitch,
    dampSpeed,
    safeDt
  );
  rig.headGroup.rotation.y = THREE.MathUtils.damp(
    rig.headGroup.rotation.y,
    targetHeadYaw,
    dampSpeed,
    safeDt
  );
  rig.headGroup.rotation.z = THREE.MathUtils.damp(
    rig.headGroup.rotation.z,
    targetHeadRoll,
    dampSpeed,
    safeDt
  );
  rig.leftArm.rotation.x = THREE.MathUtils.damp(
    rig.leftArm.rotation.x,
    targetLArmX,
    dampSpeed,
    safeDt
  );
  rig.leftArm.rotation.z = THREE.MathUtils.damp(
    rig.leftArm.rotation.z,
    targetLArmZ,
    dampSpeed,
    safeDt
  );
  rig.rightArm.rotation.x = THREE.MathUtils.damp(
    rig.rightArm.rotation.x,
    targetRArmX,
    dampSpeed,
    safeDt
  );
  rig.rightArm.rotation.z = THREE.MathUtils.damp(
    rig.rightArm.rotation.z,
    targetRArmZ,
    dampSpeed,
    safeDt
  );
  rig.leftLeg.rotation.x = THREE.MathUtils.damp(
    rig.leftLeg.rotation.x,
    targetLLegX,
    dampSpeed,
    safeDt
  );
  rig.rightLeg.rotation.x = THREE.MathUtils.damp(
    rig.rightLeg.rotation.x,
    targetRLegX,
    dampSpeed,
    safeDt
  );

  // Keep contact shadows tightly anchored under both sneakers on pavement
  const liftHeight = Math.max(0, rig.bodyPivot.position.y);
  const shadowScale = Math.max(0.55, 1 - liftHeight * 0.65);
  rig.shadowMesh.scale.set(shadowScale, shadowScale, 1);

  const lFootZ = Math.sin(rig.leftLeg.rotation.x) * 0.68 + 0.045;
  const rFootZ = Math.sin(rig.rightLeg.rotation.x) * 0.68 + 0.045;
  rig.leftFootShadow.position.z = lFootZ;
  rig.rightFootShadow.position.z = rFootZ;

  const footOpacity = input.isAirborne ? 0.2 : Math.max(0.25, 0.84 - liftHeight * 1.1);
  (rig.leftFootShadow.material as THREE.MeshBasicMaterial).opacity = footOpacity;
  (rig.rightFootShadow.material as THREE.MeshBasicMaterial).opacity = footOpacity;
}

export function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m && 'map' in m && m.map && m.map !== cachedShadowTex) {
          (m.map as THREE.Texture).dispose();
        }
        m?.dispose();
      });
    }
  });
}

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}
