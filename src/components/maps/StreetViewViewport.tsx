import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { GeoPoint, StreetViewLinkInfo } from '../../types/game';
import {
  normalizeHeading,
  offsetLatLng,
  shortestAngleDelta,
  toRad,
} from '../../utils/geo';
import {
  CAMERA_NEAR_KEEP_OUT_M,
  collideWithRoadCorridors,
  findLinkByHeading,
  STAGE_TRANSITION_M,
} from '../../utils/roadCollider';
import { soundEngine } from '../../utils/sound';
import { detectSoftwareWebGL } from '../../three/avatarBuilder';
import type { LivePovRef } from '../../three/StreetViewOverlay3D';

export interface StreetViewController {
  teleportTo: (point: GeoPoint, labelHint?: string) => Promise<boolean>;
  generateNearbyMissionCheckpoints: () => Promise<
    Array<{ title: string; lat: number; lng: number }>
  >;
  triggerJump: () => void;
  rotateCamera: (deltaHeading: number, deltaPitch?: number) => void;
}

interface StreetViewViewportProps {
  controllerRef: React.MutableRefObject<StreetViewController | null>;
  povRef: React.MutableRefObject<LivePovRef>;
  initialQuery: string;
  inputLocked: boolean;
  virtualInputRef: React.MutableRefObject<{
    forward: number;
    strafe: number;
    turn: number;
    sprint: boolean;
  }>;
  onPositionSync: (info: {
    lat: number;
    lng: number;
    heading: number;
    pitch: number;
    isMoving: boolean;
    isSprinting: boolean;
    locationLabel: string;
    links: StreetViewLinkInfo[];
  }) => void;
  onStepWalked: () => void;
  onStatusToast: (msg: string) => void;
}

// Natural 81° FOV (~1.15 zoom) eliminates fisheye barrel distortion
const BASE_PANO_ZOOM = 1.15;
const DEFAULT_PITCH = -9;
const SPAWN_AHEAD_M = 4.6;
const CROSSFADE_MS = 320;
const MAX_CACHE_ENTRIES = 48;

interface PanoSlot {
  idx: number;
  pano: google.maps.StreetViewPanorama | null;
  panoId: string;
  ready: boolean;
  loadingToken: number;
  lastUsedTs: number;
}

function extractLinks(
  rawLinks: (google.maps.StreetViewLink | null)[] | null | undefined
): StreetViewLinkInfo[] {
  return (rawLinks ?? [])
    .filter((l): l is google.maps.StreetViewLink => Boolean(l && l.pano))
    .map((l) => ({
      heading: normalizeHeading(l.heading ?? 0),
      pano: l.pano!,
      description: l.description ?? '',
    }));
}

/** Convert (East, North) meter offset from an anchor GeoPoint to real lat/lng */
function applyMeterOffset(anchor: GeoPoint, eastM: number, northM: number): GeoPoint {
  const dist = Math.hypot(eastM, northM);
  if (dist < 0.01) return anchor;
  const bearing = normalizeHeading((Math.atan2(eastM, northM) * 180) / Math.PI);
  return offsetLatLng(anchor.lat, anchor.lng, dist, bearing);
}

export const StreetViewViewport: React.FC<StreetViewViewportProps> = ({
  controllerRef,
  povRef,
  initialQuery,
  inputLocked,
  virtualInputRef,
  onPositionSync,
  onStepWalked,
  onStatusToast,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const placesLib = useMapsLibrary('places');

  // 3-Slot Warm Panorama Pool (Active + Preloaded Front + Preloaded Back/Intersection)
  // On software WebGL, slot 2 stays unused so only 2 slots run.
  const wrapRefs = useRef<[HTMLDivElement | null, HTMLDivElement | null, HTMLDivElement | null]>([
    null,
    null,
    null,
  ]);
  const mountRefs = useRef<[HTMLDivElement | null, HTMLDivElement | null, HTMLDivElement | null]>([
    null,
    null,
    null,
  ]);
  const slotsRef = useRef<PanoSlot[]>([
    { idx: 0, pano: null, panoId: '', ready: false, loadingToken: 0, lastUsedTs: 0 },
    { idx: 1, pano: null, panoId: '', ready: false, loadingToken: 0, lastUsedTs: 0 },
    { idx: 2, pano: null, panoId: '', ready: false, loadingToken: 0, lastUsedTs: 0 },
  ]);
  const slotCountRef = useRef<number>(3);
  const activeSlotIdxRef = useRef<number>(0);
  const prevSlotIdxRef = useRef<number>(-1);
  const isCrossfadingRef = useRef<boolean>(false);
  const crossfadeTimerRef = useRef<number | null>(null);

  // 2-Hop Metadata Cache (stores 1–2 nodes ahead, behind, and intersection branches)
  const panoDataCacheRef = useRef<Map<string, google.maps.StreetViewPanoramaData>>(new Map());
  const svServiceRef = useRef<google.maps.StreetViewService | null>(null);
  const bootStartedRef = useRef(false);
  const linksRef = useRef<StreetViewLinkInfo[]>([]);
  const lastLocationLabelRef = useRef('Memuat lokasi...');
  const panoAnchorRef = useRef<GeoPoint>({ lat: 0, lng: 0 });
  const currentPanoIdRef = useRef<string>('');
  const transitioningRef = useRef<boolean>(false);
  const lastTransitionTsRef = useRef<number>(0);
  const lastManualDragTsRef = useRef<number>(0);

  // Smooth damped 360° perspective camera targets
  const targetHeadingRef = useRef<number>(0);
  const targetPitchRef = useRef<number>(DEFAULT_PITCH);
  const camVelHeadingRef = useRef<number>(0);
  const camVelPitchRef = useRef<number>(0);
  const lastAppliedPovRef = useRef<{ heading: number; pitch: number }>({
    heading: 0,
    pitch: DEFAULT_PITCH,
  });

  const footstepSoundAccumRef = useRef<number>(0);
  const lastSyncReportTsRef = useRef<number>(0);

  const [isLoadingPano, setIsLoadingPano] = useState(true);
  const [noCoverageNotice, setNoCoverageNotice] = useState<string | null>(null);

  const callbacksRef = useRef({
    onPositionSync,
    onStepWalked,
    onStatusToast,
    inputLocked,
  });
  callbacksRef.current = {
    onPositionSync,
    onStepWalked,
    onStatusToast,
    inputLocked,
  };

  const cachePanoData = (data: google.maps.StreetViewPanoramaData) => {
    const id = data.location?.pano;
    if (!id) return;
    const cache = panoDataCacheRef.current;
    cache.delete(id);
    cache.set(id, data);
    if (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
  };

  const getPanoDataById = async (
    panoId: string
  ): Promise<google.maps.StreetViewPanoramaData | null> => {
    const cached = panoDataCacheRef.current.get(panoId);
    if (cached) return cached;
    const svc = svServiceRef.current;
    if (!svc) return null;
    try {
      const res = await svc.getPanorama({ pano: panoId });
      if (res?.data?.location?.pano) {
        cachePanoData(res.data);
        return res.data;
      }
    } catch {
      // ignore failed single link
    }
    return null;
  };

  const findNearestPanorama = async (
    point: GeoPoint,
    radii = [55, 250, 1200]
  ): Promise<google.maps.StreetViewPanoramaData | null> => {
    const svc = svServiceRef.current;
    if (!svc) return null;
    for (const radius of radii) {
      try {
        const res = await svc.getPanorama({
          location: { lat: point.lat, lng: point.lng },
          radius,
          preference: google.maps.StreetViewPreference.NEAREST,
          source: google.maps.StreetViewSource.OUTDOOR,
        });
        if (res?.data?.location?.pano) {
          cachePanoData(res.data);
          return res.data;
        }
      } catch {
        // try next radius
      }
    }
    return null;
  };

  const waitForTilesLoaded = (
    pano: google.maps.StreetViewPanorama,
    timeoutMs = 800
  ): Promise<void> => {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (listener) google.maps.event.removeListener(listener);
        resolve();
      };
      const listener = pano.addListener('tilesloaded', done);
      const timer = window.setTimeout(done, timeoutMs);
    });
  };

  /** Pick an inactive standby slot (preferring one that already holds targetPanoId, else LRU) */
  const pickStandbySlot = (targetPanoId: string, protectedPanoIds: Set<string>): PanoSlot | null => {
    const activeIdx = activeSlotIdxRef.current;
    const prevIdx = isCrossfadingRef.current ? prevSlotIdxRef.current : -1;
    const maxSlots = slotCountRef.current;

    // 1. Already loaded or loading in a standby slot? Reuse it!
    for (let i = 0; i < maxSlots; i++) {
      const s = slotsRef.current[i];
      if (i !== activeIdx && s.pano && s.panoId === targetPanoId) {
        return s;
      }
    }

    // 2. Pick an inactive slot not currently crossfading and not holding a protected neighbor if possible
    let candidate: PanoSlot | null = null;
    for (let i = 0; i < maxSlots; i++) {
      if (i === activeIdx || i === prevIdx) continue;
      const s = slotsRef.current[i];
      if (!s.pano) continue;
      if (!candidate) {
        candidate = s;
      } else {
        const cProt = protectedPanoIds.has(candidate.panoId);
        const sProt = protectedPanoIds.has(s.panoId);
        if (cProt && !sProt) {
          candidate = s;
        } else if (cProt === sProt && s.lastUsedTs < candidate.lastUsedTs) {
          candidate = s;
        }
      }
    }
    return candidate;
  };

  /** Silently render a neighbor panorama's tiles into a background GPU slot */
  const warmLoadSlot = async (
    panoId: string,
    heading: number,
    pitch: number,
    protectedIds: Set<string>
  ): Promise<PanoSlot | null> => {
    if (!panoId || panoId === currentPanoIdRef.current) return null;

    // Already warm in some standby slot?
    const maxSlots = slotCountRef.current;
    for (let i = 0; i < maxSlots; i++) {
      const s = slotsRef.current[i];
      if (i !== activeSlotIdxRef.current && s.pano && s.panoId === panoId) {
        s.lastUsedTs = performance.now();
        return s;
      }
    }

    const slot = pickStandbySlot(panoId, protectedIds);
    if (!slot || !slot.pano) return null;

    const token = ++slot.loadingToken;
    slot.panoId = panoId;
    slot.ready = false;
    slot.lastUsedTs = performance.now();

    const tilesPromise = waitForTilesLoaded(slot.pano, 850);
    slot.pano.setPano(panoId);
    slot.pano.setPov({ heading, pitch });
    slot.pano.setZoom(BASE_PANO_ZOOM);
    await tilesPromise;

    if (slot.loadingToken === token && slot.panoId === panoId) {
      slot.ready = true;
    }
    return slot;
  };

  /**
   * Prefetch 1–2 road sections AHEAD, BEHIND, and INTERSECTION branches!
   * - Hop 1 metadata: all immediate links (front, back, left/right turns)
   * - Hop 2 metadata: 1 additional section deeper ahead & behind
   * - Warm GPU tile slots: pre-renders Front + Back (or top 2 branches) immediately
   */
  const prefetchNeighborhood = async (
    centerData: google.maps.StreetViewPanoramaData,
    primaryHeadingDeg: number
  ) => {
    const centerPano = centerData.location?.pano;
    if (!centerPano) return;
    const links = extractLinks(centerData.links);
    if (links.length === 0) return;

    // Prioritize: (1) Front link, (2) Back link, (3+) Intersection side branches
    const frontMatch = findLinkByHeading(links, primaryHeadingDeg, 90, centerPano);
    const backMatch = findLinkByHeading(
      links,
      normalizeHeading(primaryHeadingDeg + 180),
      90,
      frontMatch?.link.pano
    );

    const ordered: StreetViewLinkInfo[] = [];
    const seen = new Set<string>([centerPano]);
    if (frontMatch) {
      ordered.push(frontMatch.link);
      seen.add(frontMatch.link.pano);
    }
    if (backMatch && !seen.has(backMatch.link.pano)) {
      ordered.push(backMatch.link);
      seen.add(backMatch.link.pano);
    }
    for (const l of links) {
      if (!seen.has(l.pano)) {
        ordered.push(l);
        seen.add(l.pano);
      }
    }

    const warmTargets = ordered.slice(0, Math.max(1, slotCountRef.current - 1));
    const protectedSet = new Set(warmTargets.map((l) => l.pano));

    // Kick off GPU tile pre-rendering for Front & Back immediately
    warmTargets.forEach((l) => {
      void warmLoadSlot(l.pano, povRef.current.heading, povRef.current.pitch, protectedSet);
    });

    // Fetch Hop 1 metadata for all branches (up to 4) in parallel
    const hop1Datas = await Promise.all(
      ordered.slice(0, 4).map((l) => getPanoDataById(l.pano))
    );

    // Bail if user already moved on to a different panorama
    if (currentPanoIdRef.current !== centerPano) return;

    // Fetch Hop 2 metadata (2nd section ahead & 2nd section behind)
    const hop2Promises: Array<Promise<google.maps.StreetViewPanoramaData | null>> = [];
    for (let i = 0; i < Math.min(2, hop1Datas.length); i++) {
      const h1 = hop1Datas[i];
      const h1Link = ordered[i];
      if (!h1 || !h1Link) continue;
      const h1Links = extractLinks(h1.links);
      const nextStraight = findLinkByHeading(h1Links, h1Link.heading, 60, centerPano);
      if (nextStraight && !panoDataCacheRef.current.has(nextStraight.link.pano)) {
        hop2Promises.push(getPanoDataById(nextStraight.link.pano));
      }
    }
    if (hop2Promises.length > 0) {
      await Promise.all(hop2Promises);
    }
  };

  /**
   * Commit zero-blank-screen crossfade from outgoing slot to a ready target slot.
   * Outgoing slot stays 100% opaque at zIndex 2 while incoming fades 0 -> 1 at zIndex 3.
   */
  const commitSlotCrossfade = (
    nextIdx: number,
    meta: {
      data: google.maps.StreetViewPanoramaData;
      heading: number;
      pitch: number;
      label: string;
      links: StreetViewLinkInfo[];
      spawnEastM: number;
      spawnNorthM: number;
      charWorldHeading: number;
    },
    instant = false
  ) => {
    const prevIdx = activeSlotIdxRef.current;
    const nextSlot = slotsRef.current[nextIdx];
    const nextWrap = wrapRefs.current[nextIdx];
    const prevWrap = wrapRefs.current[prevIdx];
    const panoId = meta.data.location?.pano || '';

    if (crossfadeTimerRef.current) {
      window.clearTimeout(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }

    if (nextSlot.pano) {
      nextSlot.pano.setPov({ heading: meta.heading, pitch: meta.pitch });
      nextSlot.pano.setZoom(BASE_PANO_ZOOM);
    }
    nextSlot.panoId = panoId;
    nextSlot.ready = true;
    nextSlot.lastUsedTs = performance.now();

    if (nextWrap) {
      // Push all unused slots to zIndex 0
      for (let i = 0; i < slotCountRef.current; i++) {
        const w = wrapRefs.current[i];
        if (w && i !== nextIdx && i !== prevIdx) {
          w.style.transition = 'none';
          w.style.zIndex = '0';
          w.style.opacity = '1';
        }
      }

      if (instant || !prevWrap || prevIdx === nextIdx) {
        nextWrap.style.transition = 'none';
        nextWrap.style.opacity = '1';
        nextWrap.style.zIndex = '2';
        if (prevWrap && prevIdx !== nextIdx) {
          prevWrap.style.transition = 'none';
          prevWrap.style.zIndex = '1';
          prevWrap.style.opacity = '1';
        }
        isCrossfadingRef.current = false;
        prevSlotIdxRef.current = -1;
      } else {
        isCrossfadingRef.current = true;
        prevSlotIdxRef.current = prevIdx;

        prevWrap.style.transition = 'none';
        prevWrap.style.opacity = '1';
        prevWrap.style.zIndex = '2';

        nextWrap.style.transition = 'none';
        nextWrap.style.opacity = '0';
        nextWrap.style.zIndex = '3';
        void nextWrap.offsetHeight;

        nextWrap.style.transition = `opacity ${CROSSFADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        nextWrap.style.opacity = '1';

        crossfadeTimerRef.current = window.setTimeout(() => {
          nextWrap.style.transition = 'none';
          nextWrap.style.zIndex = '2';

          prevWrap.style.transition = 'none';
          prevWrap.style.zIndex = '1';
          prevWrap.style.opacity = '1';
          isCrossfadingRef.current = false;
          prevSlotIdxRef.current = -1;
        }, CROSSFADE_MS + 25);
      }
    }

    const latLng = meta.data.location?.latLng;
    const anchorLat = latLng ? latLng.lat() : povRef.current.lat;
    const anchorLng = latLng ? latLng.lng() : povRef.current.lng;

    activeSlotIdxRef.current = nextIdx;
    currentPanoIdRef.current = panoId;
    linksRef.current = meta.links;
    lastLocationLabelRef.current = meta.label;
    panoAnchorRef.current = { lat: anchorLat, lng: anchorLng };

    // Apply corridor collision cleanly on spawn position
    const clampedSpawn = collideWithRoadCorridors(
      meta.spawnEastM,
      meta.spawnNorthM,
      meta.links
    );
    const realCharPos = applyMeterOffset(
      panoAnchorRef.current,
      clampedSpawn.e,
      clampedSpawn.n
    );

    const pov = povRef.current;
    pov.lat = realCharPos.lat;
    pov.lng = realCharPos.lng;
    pov.heading = meta.heading;
    pov.pitch = meta.pitch;
    pov.charWorldEastM = clampedSpawn.e;
    pov.charWorldNorthM = clampedSpawn.n;
    pov.charWorldHeading = meta.charWorldHeading;
    pov.links = meta.links;
    pov.stepProgress = 0;
    pov.hitWall = false;

    targetHeadingRef.current = meta.heading;
    targetPitchRef.current = meta.pitch;
    lastAppliedPovRef.current = { heading: meta.heading, pitch: meta.pitch };
    lastTransitionTsRef.current = performance.now();

    setNoCoverageNotice(null);
    setIsLoadingPano(false);

    callbacksRef.current.onPositionSync({
      lat: pov.lat,
      lng: pov.lng,
      heading: meta.heading,
      pitch: meta.pitch,
      isMoving: pov.isMoving,
      isSprinting: pov.isSprinting,
      locationLabel: meta.label,
      links: meta.links,
    });

    // Immediately warm-preload 1–2 sections ahead, behind, and intersection branches!
    void prefetchNeighborhood(meta.data, meta.charWorldHeading);
  };

  /** Transition cleanly into a neighbor Street View section (using warm slot if ready!) */
  const transitionToSection = async (
    targetPanoId: string,
    travelHeadingDeg: number,
    preserveLaneOffsetM: number,
    preserveCameraHeading = true
  ) => {
    if (transitioningRef.current || isCrossfadingRef.current) return;
    if (!targetPanoId || targetPanoId === currentPanoIdRef.current) return;
    const now = performance.now();
    if (now - lastTransitionTsRef.current < 450) return;

    transitioningRef.current = true;
    try {
      const data = await getPanoDataById(targetPanoId);
      if (!data?.location?.pano) return;

      const links = extractLinks(data.links);
      const nextHeading = preserveCameraHeading
        ? povRef.current.heading
        : travelHeadingDeg;
      const nextPitch = preserveCameraHeading ? povRef.current.pitch : DEFAULT_PITCH;

      // Find if already warm-rendered in a standby slot!
      let targetSlot: PanoSlot | null = null;
      for (let i = 0; i < slotCountRef.current; i++) {
        const s = slotsRef.current[i];
        if (i !== activeSlotIdxRef.current && s.pano && s.panoId === targetPanoId) {
          targetSlot = s;
          break;
        }
      }

      if (!targetSlot) {
        targetSlot = await warmLoadSlot(
          targetPanoId,
          nextHeading,
          nextPitch,
          new Set([targetPanoId])
        );
      } else if (!targetSlot.ready && targetSlot.pano) {
        await waitForTilesLoaded(targetSlot.pano, 650);
        targetSlot.ready = true;
      }

      if (!targetSlot) return;

      const label =
        data.location.shortDescription ||
        data.location.description ||
        lastLocationLabelRef.current ||
        'Jalanan Dunia';

      // Spawn character cleanly in the foreground of the new static perspective environment
      // along their travel direction, preserving their sidewalk lane!
      const rad = toRad(travelHeadingDeg);
      const dirE = Math.sin(rad);
      const dirN = Math.cos(rad);
      const rightE = Math.cos(rad);
      const rightN = -Math.sin(rad);
      const clampedLane = Math.max(-3.1, Math.min(3.1, preserveLaneOffsetM));

      const spawnE = dirE * SPAWN_AHEAD_M + rightE * clampedLane;
      const spawnN = dirN * SPAWN_AHEAD_M + rightN * clampedLane;

      commitSlotCrossfade(
        targetSlot.idx,
        {
          data,
          heading: nextHeading,
          pitch: nextPitch,
          label,
          links,
          spawnEastM: spawnE,
          spawnNorthM: spawnN,
          charWorldHeading: travelHeadingDeg,
        },
        false
      );
      callbacksRef.current.onStepWalked();
    } finally {
      transitioningRef.current = false;
    }
  };

  /** Load a fresh city/coordinate (boot or world map teleport) */
  const loadFreshLocation = async (
    data: google.maps.StreetViewPanoramaData,
    labelHint?: string,
    instant = false
  ) => {
    if (!data.location?.pano) return;
    const links = extractLinks(data.links);
    const heading = links[0]?.heading ?? povRef.current.heading;
    const pitch = DEFAULT_PITCH;
    const label =
      data.location.shortDescription ||
      data.location.description ||
      labelHint ||
      lastLocationLabelRef.current ||
      'Jalanan Dunia';

    let targetSlot: PanoSlot | null = null;
    if (instant) {
      targetSlot = slotsRef.current[activeSlotIdxRef.current];
      if (targetSlot.pano) {
        const tilesPromise = waitForTilesLoaded(targetSlot.pano, 900);
        targetSlot.pano.setPano(data.location.pano);
        targetSlot.pano.setPov({ heading, pitch });
        targetSlot.pano.setZoom(BASE_PANO_ZOOM);
        await tilesPromise;
      }
    } else {
      targetSlot = await warmLoadSlot(
        data.location.pano,
        heading,
        pitch,
        new Set([data.location.pano])
      );
    }

    if (!targetSlot) return;

    const rad = toRad(heading);
    commitSlotCrossfade(
      targetSlot.idx,
      {
        data,
        heading,
        pitch,
        label,
        links,
        spawnEastM: Math.sin(rad) * SPAWN_AHEAD_M,
        spawnNorthM: Math.cos(rad) * SPAWN_AHEAD_M,
        charWorldHeading: heading,
      },
      instant
    );
  };

  const rotateCamera = (deltaHeading: number, deltaPitch = 0) => {
    targetHeadingRef.current = normalizeHeading(targetHeadingRef.current + deltaHeading);
    targetPitchRef.current = Math.max(-32, Math.min(32, targetPitchRef.current + deltaPitch));
  };

  const triggerJump = () => {
    if (povRef.current.charPosY <= 0.03) {
      povRef.current.velY = 5.4;
      soundEngine.playStep(true);
    }
  };

  useImperativeHandle(controllerRef, () => ({
    teleportTo: async (point: GeoPoint, labelHint?: string) => {
      const data = await findNearestPanorama(point);
      if (!data) {
        setNoCoverageNotice(
          'Tidak ditemukan panorama Street View di titik tersebut. Coba pilih garis jalan berwarna biru di Peta Dunia.'
        );
        callbacksRef.current.onStatusToast(
          'Titik ini belum memiliki Google Street View. Pilih garis jalan biru di Peta.'
        );
        return false;
      }
      povRef.current.charPosY = 0;
      povRef.current.velY = 0;
      await loadFreshLocation(data, labelHint, false);
      soundEngine.playTeleport();
      return true;
    },

    generateNearbyMissionCheckpoints: async () => {
      const originLat = povRef.current.lat;
      const originLng = povRef.current.lng;
      const results: Array<{ title: string; lat: number; lng: number }> = [];
      const bearings = [0, 95, 195, 290];
      const distances = [95, 165, 225, 290];

      for (let i = 0; i < 3; i++) {
        const baseBearing = normalizeHeading(
          povRef.current.heading + bearings[i] + (Math.random() * 40 - 20)
        );
        const target = offsetLatLng(originLat, originLng, distances[i], baseBearing);
        const panoData = await findNearestPanorama(target);
        if (panoData?.location?.latLng) {
          const desc =
            panoData.location.shortDescription ||
            panoData.location.description ||
            `Checkpoint #${i + 1}`;
          results.push({
            title: `CP ${i + 1} · ${desc.slice(0, 26)}`,
            lat: panoData.location.latLng.lat(),
            lng: panoData.location.latLng.lng(),
          });
        }
      }
      return results;
    },

    triggerJump,
    rotateCamera,
  }));

  // Initialize 3-Slot Warm StreetViewPanorama Pool (2 slots on software WebGL)
  useEffect(() => {
    if (!streetViewLib || !mountRefs.current[0] || slotsRef.current[0].pano) {
      return;
    }

    const svc = new streetViewLib.StreetViewService();
    svServiceRef.current = svc;

    const isSoftware = detectSoftwareWebGL();
    const totalSlots = isSoftware ? 2 : 3;
    slotCountRef.current = totalSlots;

    const commonOpts: google.maps.StreetViewPanoramaOptions = {
      disableDefaultUI: true,
      addressControl: false,
      fullscreenControl: false,
      linksControl: false,
      panControl: false,
      zoomControl: false,
      enableCloseButton: false,
      motionTracking: false,
      motionTrackingControl: false,
      showRoadLabels: false,
      clickToGo: false,
      scrollwheel: false,
      zoom: BASE_PANO_ZOOM,
    };

    for (let i = 0; i < totalSlots; i++) {
      const mount = mountRefs.current[i];
      if (!mount) continue;
      slotsRef.current[i].pano = new streetViewLib.StreetViewPanorama(mount, commonOpts);
    }

    return () => {
      if (crossfadeTimerRef.current) {
        window.clearTimeout(crossfadeTimerRef.current);
      }
      slotsRef.current.forEach((s) => {
        s.pano = null;
        s.panoId = '';
        s.ready = false;
      });
      svServiceRef.current = null;
    };
  }, [streetViewLib]);

  // Boot initial iconic city
  useEffect(() => {
    if (!streetViewLib || !placesLib || !slotsRef.current[0].pano || bootStartedRef.current) {
      return;
    }
    bootStartedRef.current = true;

    let cancelled = false;
    const bootInitialLocation = async () => {
      setIsLoadingPano(true);
      try {
        const { places } = await placesLib.Place.searchByText({
          textQuery: initialQuery,
          fields: ['location', 'displayName'],
          maxResultCount: 1,
        });
        if (cancelled) return;
        const first = places?.[0];
        if (first?.location) {
          const data = await findNearestPanorama({
            lat: first.location.lat(),
            lng: first.location.lng(),
          });
          if (!cancelled && data) {
            await loadFreshLocation(data, first.displayName ?? initialQuery, true);
            return;
          }
        }
        if (!cancelled) {
          setIsLoadingPano(false);
          setNoCoverageNotice(
            'Pilih lokasi dari Peta Dunia untuk mulai menjelajah dunia 360°.'
          );
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setIsLoadingPano(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setNoCoverageNotice(
          'Klik tombol Peta Dunia di bawah untuk memilih titik jalan mana saja di bumi.'
        );
      }
    };

    void bootInitialLocation();
    return () => {
      cancelled = true;
    };
  }, [streetViewLib, placesLib, initialQuery]);

  // 60 FPS True 2.5D/3D Free-Roam Movement + Automatic Building Colliders + Smart Preloaded Transitions
  useEffect(() => {
    const keys = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || callbacksRef.current.inputLocked) return;

      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      if (e.code === 'Space' && !e.repeat) {
        triggerJump();
      }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const onBlur = () => keys.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.06);
      lastTime = now;

      const pov = povRef.current;

      // Jump gravity simulation
      if (pov.charPosY > 0 || pov.velY > 0) {
        pov.charPosY += pov.velY * dt;
        pov.velY -= 15.5 * dt;
        if (pov.charPosY <= 0) {
          pov.charPosY = 0;
          pov.velY = 0;
          soundEngine.playStep(false);
        }
      }

      const activeSlot = slotsRef.current[activeSlotIdxRef.current];
      const activePano = activeSlot?.pano;
      const fadingPrevPano =
        isCrossfadingRef.current && prevSlotIdxRef.current >= 0
          ? slotsRef.current[prevSlotIdxRef.current]?.pano
          : null;

      if (!callbacksRef.current.inputLocked && activePano) {
        const vIn = virtualInputRef.current;
        const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || vIn.sprint;

        // 1. Direct WASD 8-way character free-roam input
        let moveZ = vIn.forward;
        let moveX = vIn.strafe;

        if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ -= 1;
        if (keys.has('KeyA')) moveX -= 1;
        if (keys.has('KeyD')) moveX += 1;

        const mag = Math.hypot(moveX, moveZ);
        if (mag > 1) {
          moveX /= mag;
          moveZ /= mag;
        }

        const isMovingNow = mag > 0.08;
        pov.moveInputX = moveX;
        pov.moveInputZ = moveZ;
        pov.isMoving = isMovingNow;
        pov.isSprinting = isMovingNow && sprint;

        // 2. Manual 360° perspective camera controls (Q/E, ArrowLeft/Right, or mouse drag)
        let camTurn = vIn.turn;
        if (keys.has('KeyQ') || keys.has('ArrowLeft')) camTurn -= 1;
        if (keys.has('KeyE') || keys.has('ArrowRight')) camTurn += 1;

        if (Math.abs(camTurn) > 0.02) {
          const rotSpeed = sprint ? 92 : 70;
          targetHeadingRef.current = normalizeHeading(
            targetHeadingRef.current + camTurn * rotSpeed * dt
          );
          lastManualDragTsRef.current = now;
        }

        // Inertial coast when pointer drag releases
        if (!dragRef.current.active) {
          if (Math.abs(camVelHeadingRef.current) > 0.05) {
            targetHeadingRef.current = normalizeHeading(
              targetHeadingRef.current + camVelHeadingRef.current * dt
            );
            camVelHeadingRef.current *= Math.exp(-9 * dt);
          } else {
            camVelHeadingRef.current = 0;
          }
          if (Math.abs(camVelPitchRef.current) > 0.05) {
            targetPitchRef.current = Math.max(
              -32,
              Math.min(32, targetPitchRef.current + camVelPitchRef.current * dt)
            );
            camVelPitchRef.current *= Math.exp(-9 * dt);
          } else {
            camVelPitchRef.current = 0;
          }
        }

        // 3. True 2.5D/3D free-roam locomotion inside the static perspective street environment!
        const analogScale = Math.max(0.35, Math.min(1, mag));
        const targetSpeed = isMovingNow ? (sprint ? 7.0 : 3.9) * analogScale : 0;
        pov.worldSpeed += (targetSpeed - pov.worldSpeed) * (1 - Math.exp(-9 * dt));

        if (isMovingNow) {
          const moveAngleOffsetDeg = (Math.atan2(moveX, moveZ) * 180) / Math.PI;
          const worldWalkHeading = normalizeHeading(pov.heading + moveAngleOffsetDeg);
          pov.charWorldHeading = worldWalkHeading;

          const walkRad = toRad(worldWalkHeading);
          const stepM = pov.worldSpeed * dt;
          const rawNextE = pov.charWorldEastM + Math.sin(walkRad) * stepM;
          const rawNextN = pov.charWorldNorthM + Math.cos(walkRad) * stepM;

          // Automatic road-corridor & building-facade collider check
          const col = collideWithRoadCorridors(rawNextE, rawNextN, linksRef.current);
          let nextE = col.e;
          let nextN = col.n;

          // Check camera near-lens keep-out (when walking close toward camera with S)
          const distFromCam = Math.hypot(nextE, nextN);
          const walkingTowardCam =
            distFromCam > 0.01 &&
            (Math.sin(walkRad) * nextE + Math.cos(walkRad) * nextN) / distFromCam < -0.35;

          if (distFromCam < CAMERA_NEAR_KEEP_OUT_M + 0.45 && walkingTowardCam) {
            // See if there is a rear road link behind the camera to seamlessly transition into!
            const rearLink = findLinkByHeading(
              linksRef.current,
              worldWalkHeading,
              75,
              currentPanoIdRef.current
            );
            if (rearLink && !transitioningRef.current && !isCrossfadingRef.current) {
              void transitionToSection(
                rearLink.link.pano,
                worldWalkHeading,
                col.laneOffsetM,
                false
              );
            } else if (distFromCam < CAMERA_NEAR_KEEP_OUT_M && distFromCam > 0.001) {
              // No road behind camera: keep character nicely outside lens near-plane
              nextE = (nextE / distFromCam) * CAMERA_NEAR_KEEP_OUT_M;
              nextN = (nextN / distFromCam) * CAMERA_NEAR_KEEP_OUT_M;
            }
          }

          pov.charWorldEastM = nextE;
          pov.charWorldNorthM = nextN;
          pov.hitWall = col.hitWall;
          pov.wallNormalE = col.wallNormalE;
          pov.wallNormalN = col.wallNormalN;
          pov.stepProgress = Math.min(1, col.armProgressM / STAGE_TRANSITION_M);

          // Update real-world GPS coordinates to the exact meter!
          if (panoAnchorRef.current.lat !== 0 || panoAnchorRef.current.lng !== 0) {
            const realGeo = applyMeterOffset(panoAnchorRef.current, nextE, nextN);
            pov.lat = realGeo.lat;
            pov.lng = realGeo.lng;
          }

          // Subtle turn lean when steering
          const targetBank = Math.max(-1, Math.min(1, moveX * 0.65));
          pov.turnBank += (targetBank - pov.turnBank) * (1 - Math.exp(-8 * dt));

          // Smart intersection preload: if player walks > 3.2m down a side branch, ensure its GPU slot is warm!
          if (col.activeArm && col.armProgressM >= 3.2) {
            const armPano = col.activeArm.pano;
            const alreadyWarm = slotsRef.current.some(
              (s, i) => i !== activeSlotIdxRef.current && s.panoId === armPano
            );
            if (!alreadyWarm) {
              void warmLoadSlot(armPano, pov.heading, pov.pitch, new Set([armPano]));
            }
          }

          // Seamless section transition when character walks deep down any road arm (>= 11.8m)!
          if (
            col.activeArm &&
            col.armProgressM >= STAGE_TRANSITION_M &&
            !transitioningRef.current &&
            !isCrossfadingRef.current
          ) {
            void transitionToSection(
              col.activeArm.pano,
              col.activeArm.heading,
              col.laneOffsetM,
              true
            );
          }

          // Gentle tripod auto-frame ONLY if character walks near the horizontal screen edge
          // (keeps camera 100% static in the center of the street, never fights manual mouse drag!)
          if (
            !dragRef.current.active &&
            now - lastManualDragTsRef.current > 650 &&
            Math.hypot(nextE, nextN) > 2.2
          ) {
            const charBearingFromCam = normalizeHeading(
              (Math.atan2(nextE, nextN) * 180) / Math.PI
            );
            const offCenterDeg = shortestAngleDelta(
              targetHeadingRef.current,
              charBearingFromCam
            );
            if (Math.abs(offCenterDeg) > 25) {
              const excess = offCenterDeg - Math.sign(offCenterDeg) * 25;
              targetHeadingRef.current = normalizeHeading(
                targetHeadingRef.current + excess * Math.min(1, dt * 3.8)
              );
            }
          }

          // Rhythmic footsteps audio
          if (pov.charPosY <= 0.03) {
            footstepSoundAccumRef.current += dt * (sprint ? 3.2 : 2.1);
            if (footstepSoundAccumRef.current >= 1) {
              footstepSoundAccumRef.current = 0;
              soundEngine.playStep(sprint);
            }
          }
        } else {
          pov.hitWall = false;
          pov.turnBank *= Math.max(0, 1 - dt * 10);
        }

        // Smoothly damp camera POV (100% static when untouched!)
        const camSmooth = 1 - Math.exp(-16 * dt);
        const hDelta = shortestAngleDelta(pov.heading, targetHeadingRef.current);
        pov.heading = normalizeHeading(pov.heading + hDelta * camSmooth);
        pov.pitch = pov.pitch + (targetPitchRef.current - pov.pitch) * camSmooth;

        const hMoved = Math.abs(
          shortestAngleDelta(lastAppliedPovRef.current.heading, pov.heading)
        );
        const pMoved = Math.abs(lastAppliedPovRef.current.pitch - pov.pitch);
        if (hMoved > 0.025 || pMoved > 0.025) {
          const nextPov = { heading: pov.heading, pitch: pov.pitch };
          activePano.setPov(nextPov);
          if (fadingPrevPano) {
            fadingPrevPano.setPov(nextPov);
          }
          lastAppliedPovRef.current = nextPov;
        }

        // Sync HUD, MiniMap & Multiplayer at ~10Hz
        if (now - lastSyncReportTsRef.current >= 110 && (pov.lat !== 0 || pov.lng !== 0)) {
          lastSyncReportTsRef.current = now;
          callbacksRef.current.onPositionSync({
            lat: pov.lat,
            lng: pov.lng,
            heading: pov.charWorldHeading,
            pitch: pov.pitch,
            isMoving: pov.isMoving,
            isSprinting: pov.isSprinting,
            locationLabel: lastLocationLabelRef.current,
            links: linksRef.current,
          });
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [povRef, virtualInputRef]);

  // Smooth multi-touch 360° perspective camera look-around drag surface
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    x: number;
    y: number;
    lastTs: number;
  }>({
    active: false,
    pointerId: null,
    x: 0,
    y: 0,
    lastTs: 0,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inputLocked || dragRef.current.active) return;
    camVelHeadingRef.current = 0;
    camVelPitchRef.current = 0;
    lastManualDragTsRef.current = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastTs: performance.now(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId || inputLocked) {
      return;
    }
    const now = performance.now();
    const dtSec = Math.max(0.008, (now - dragRef.current.lastTs) / 1000);
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    dragRef.current.lastTs = now;
    lastManualDragTsRef.current = now;

    const dHeading = -dx * 0.22;
    const dPitch = dy * 0.16;
    rotateCamera(dHeading, dPitch);

    camVelHeadingRef.current = Math.max(-180, Math.min(180, (dHeading / dtSec) * 0.25));
    camVelPitchRef.current = Math.max(-80, Math.min(80, (dPitch / dtSec) * 0.2));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div className="relative w-full h-full bg-slate-900 overflow-hidden select-none">
      {/* 3-Slot Warm Preloaded Street View Environment Pool (zero blank screen transitions) */}
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          ref={(el) => {
            wrapRefs.current[idx] = el;
          }}
          className="absolute inset-0 will-change-transform"
          style={{
            zIndex: idx === 0 ? 2 : idx === 1 ? 1 : 0,
            opacity: 1,
          }}
        >
          <div
            ref={(el) => {
              mountRefs.current[idx] = el;
            }}
            className="w-full h-full"
          />
        </div>
      ))}

      {/* Invisible Full-Screen 360° Perspective Look-Around Surface */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 z-[5] cursor-grab active:cursor-grabbing touch-none"
        aria-label="Area kamera 360 derajat — geser untuk melihat sekeliling lingkungan"
      />

      {isLoadingPano && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/65">
          <div className="rounded-2xl bg-slate-900/95 border border-white/15 px-6 py-4 text-center shadow-2xl">
            <div className="mx-auto mb-2.5 h-7 w-7 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
            <p className="text-sm font-semibold text-white">Memuat Dunia 360°</p>
            <p className="mt-0.5 text-xs text-slate-400">Menyiapkan lingkungan jalan & persimpangan...</p>
          </div>
        </div>
      )}

      {noCoverageNotice && !isLoadingPano && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 max-w-md rounded-xl bg-slate-900/95 border border-amber-400/40 px-4 py-3 text-center shadow-xl">
          <p className="text-xs font-medium text-amber-200">{noCoverageNotice}</p>
        </div>
      )}
    </div>
  );
};
