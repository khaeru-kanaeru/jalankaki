import type { StreetViewLinkInfo } from '../types/game';
import { normalizeHeading, shortestAngleDelta, toRad } from './geo';

export const ROAD_HALF_WIDTH_M = 4.35;
export const STAGE_MAX_ARM_M = 13.8;
export const STAGE_TRANSITION_M = 11.8;
export const CAMERA_NEAR_KEEP_OUT_M = 1.65;

export interface CorridorCollisionResult {
  e: number;
  n: number;
  hitWall: boolean;
  wallNormalE: number;
  wallNormalN: number;
  activeArm: StreetViewLinkInfo | null;
  armProgressM: number;
  laneOffsetM: number;
}

/**
 * Computes walkable street corridors + automatic building-facade colliders from
 * the current Street View location's road topology (straight roads, T-junctions,
 * 4-way intersections, or dead-end plazas).
 *
 * Anywhere outside the union of navigable road arms (width ±4.35m from centerline)
 * acts as a solid smooth-sliding building wall so the character stays grounded
 * inside the real street environment without clipping through storefronts.
 */
export function collideWithRoadCorridors(
  desiredE: number,
  desiredN: number,
  links: StreetViewLinkInfo[],
  roadHalfWidth = ROAD_HALF_WIDTH_M,
  maxArmDist = STAGE_MAX_ARM_M
): CorridorCollisionResult {
  let e = desiredE;
  let n = desiredN;

  // Fallback plaza if a panorama has no road links
  if (!links || links.length === 0) {
    const r = Math.hypot(e, n);
    const maxR = 5.4;
    if (r > maxR) {
      const nx = -e / r;
      const nz = -n / r;
      return {
        e: (e / r) * maxR,
        n: (n / r) * maxR,
        hitWall: true,
        wallNormalE: nx,
        wallNormalN: nz,
        activeArm: null,
        armProgressM: r,
        laneOffsetM: 0,
      };
    }
    return {
      e,
      n,
      hitWall: false,
      wallNormalE: 0,
      wallNormalN: 0,
      activeArm: null,
      armProgressM: r,
      laneOffsetM: 0,
    };
  }

  let bestDistSq = Infinity;
  let bestClosestE = 0;
  let bestClosestN = 0;
  let bestArm: StreetViewLinkInfo | null = null;
  let bestT = 0;
  let bestLane = 0;

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const rad = toRad(link.heading);
    const dirE = Math.sin(rad);
    const dirN = Math.cos(rad);

    // Project (e, n) onto the road arm centerline segment [0, maxArmDist]
    const rawT = e * dirE + n * dirN;
    const clampedT = Math.max(0, Math.min(maxArmDist, rawT));
    const closestE = dirE * clampedT;
    const closestN = dirN * clampedT;

    const dx = e - closestE;
    const dn = n - closestN;
    const distSq = dx * dx + dn * dn;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestClosestE = closestE;
      bestClosestN = closestN;
      bestArm = link;
      bestT = clampedT;
      // Signed lateral lane offset (+ right of arm direction, - left)
      const rightE = Math.cos(rad);
      const rightN = -Math.sin(rad);
      bestLane = e * rightE + n * rightN;
    }
  }

  const dist = Math.sqrt(bestDistSq);
  let hitWall = false;
  let wallNormalE = 0;
  let wallNormalN = 0;

  if (dist > roadHalfWidth && dist > 0.0001) {
    // Character hit a building facade / curb boundary: clamp smoothly onto boundary so diagonal movement slides cleanly
    const inv = 1 / dist;
    const outE = (e - bestClosestE) * inv;
    const outN = (n - bestClosestN) * inv;
    e = bestClosestE + outE * roadHalfWidth;
    n = bestClosestN + outN * roadHalfWidth;
    hitWall = true;
    wallNormalE = -outE;
    wallNormalN = -outN;
    bestLane = Math.max(-roadHalfWidth, Math.min(roadHalfWidth, bestLane));
  }

  return {
    e,
    n,
    hitWall,
    wallNormalE,
    wallNormalN,
    activeArm: bestArm,
    armProgressM: bestT,
    laneOffsetM: bestLane,
  };
}

/** Find the best Street View link closest to a target compass heading within maxDiffDeg */
export function findLinkByHeading(
  links: StreetViewLinkInfo[],
  targetHeadingDeg: number,
  maxDiffDeg = 80,
  excludePanoId?: string
): { link: StreetViewLinkInfo; diff: number } | null {
  let best: StreetViewLinkInfo | null = null;
  let bestDiff = 999;

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (excludePanoId && link.pano === excludePanoId) continue;
    const diff = Math.abs(shortestAngleDelta(normalizeHeading(targetHeadingDeg), link.heading));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = link;
    }
  }

  if (best && bestDiff <= maxDiffDeg) {
    return { link: best, diff: bestDiff };
  }
  return null;
}
