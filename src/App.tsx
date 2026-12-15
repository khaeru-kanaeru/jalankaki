import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  deleteCloudPreset,
  listCloudPresets,
  loadLocalAvatar,
  loadLocalName,
  loadLocalPresets,
  loadOrCreateCloudProfile,
  sanitizeAvatarConfig,
  sanitizeDisplayName,
  saveCloudPreset,
  saveLocalAvatar,
  saveLocalName,
  saveLocalPresets,
  updateCloudProfileAvatar,
  updateCloudProfileStats,
} from './services/profileService';
import {
  AvatarConfig,
  AvatarPreset,
  CameraMode,
  EMOTE_CATALOG,
  EmoteId,
  GeoPoint,
  GraphicsQuality,
  ICONIC_DESTINATIONS,
  PlayerState,
  StreetViewLinkInfo,
} from './types/game';
import { soundEngine } from './utils/sound';
import { useMultiplayer } from './hooks/useMultiplayer';
import {
  StreetViewController,
  StreetViewViewport,
} from './components/maps/StreetViewViewport';
import { WorldMapModal } from './components/maps/WorldMapModal';
import { MiniMapRadar } from './components/maps/MiniMapRadar';
import { LivePovRef, StreetViewOverlay3D } from './three/StreetViewOverlay3D';
import { TopLocationBar } from './components/hud/TopLocationBar';
import { BottomDock } from './components/hud/BottomDock';
import { ChatDrawer } from './components/hud/ChatDrawer';
import { OnScreenControls } from './components/hud/OnScreenControls';
import { AvatarStudioModal } from './components/modals/AvatarStudioModal';
import { MultiplayerModal } from './components/modals/MultiplayerModal';

const MAPS_API_KEY: string = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function getInitialRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room');
    if (r) {
      const cleaned = r.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (cleaned.length >= 3) return cleaned;
    }
  } catch {
    // ignore
  }
  return 'PUBLIC';
}

export default function App() {
  // Quota warning state (Tier 1 + Tier 2)
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Firebase Auth & Cloud Profile State
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [playerName, setPlayerName] = useState<string>(() => loadLocalName());
  const [avatar, setAvatar] = useState<AvatarConfig>(() => loadLocalAvatar());
  const [savedPresets, setSavedPresets] = useState<AvatarPreset[]>(() => loadLocalPresets());
  const [totalCheckpoints, setTotalCheckpoints] = useState<number>(0);
  const [totalSteps, setTotalSteps] = useState<number>(0);
  const [visitedCount, setVisitedCount] = useState<number>(1);

  // Gameplay & HUD UI state
  const [position, setPosition] = useState<GeoPoint>({ lat: 0, lng: 0 });
  const [heading, setHeading] = useState<number>(0);
  const [locationLabel, setLocationLabel] = useState<string>('Bundaran HI, Jakarta');
  const [links, setLinks] = useState<StreetViewLinkInfo[]>([]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('third-person');
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>('balanced');
  const [muted, setMuted] = useState<boolean>(false);
  const [showOnScreenPad, setShowOnScreenPad] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.innerWidth < 768 ||
      window.matchMedia?.('(pointer: coarse)').matches === true
    );
  });
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [localEmote, setLocalEmote] = useState<EmoteId>('none');

  // Modals & Drawers
  const [worldMapOpen, setWorldMapOpen] = useState<boolean>(false);
  const [avatarStudioOpen, setAvatarStudioOpen] = useState<boolean>(false);
  const [multiplayerOpen, setMultiplayerOpen] = useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [isGeneratingMission, setIsGeneratingMission] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  // Shared high-frequency mutable refs (zero React re-render overhead in Three.js/StreetView loops)
  const svControllerRef = useRef<StreetViewController | null>(null);
  const povRef = useRef<LivePovRef>({
    lat: 0,
    lng: 0,
    heading: 0,
    pitch: -9,
    isMoving: false,
    isSprinting: false,
    turnBank: 0,
    moveInputX: 0,
    moveInputZ: 0,
    charWorldHeading: 0,
    charWorldEastM: 0,
    charWorldNorthM: 4.6,
    charPosY: 0,
    velY: 0,
    worldSpeed: 0,
    stepProgress: 0,
    hitWall: false,
    wallNormalE: 0,
    wallNormalN: 0,
    links: [],
  });
  const virtualInputRef = useRef({
    forward: 0,
    strafe: 0,
    turn: 0,
    sprint: false,
  });

  const emoteTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingCloudStatsTimerRef = useRef<number | null>(null);
  const statsRef = useRef({ totalCheckpoints: 0, totalSteps: 0, visitedCount: 1 });
  statsRef.current = { totalCheckpoints, totalSteps, visitedCount };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Listen for Google Maps Platform quota events
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Debounced cloud stats sync (never writes per step/frame)
  const scheduleStatsCloudSync = useCallback(
    (uid: string | undefined) => {
      if (!uid) return;
      if (pendingCloudStatsTimerRef.current) {
        window.clearTimeout(pendingCloudStatsTimerRef.current);
      }
      pendingCloudStatsTimerRef.current = window.setTimeout(() => {
        void updateCloudProfileStats(uid, statsRef.current).catch((err) => {
          console.error('Stats sync failed:', err);
        });
      }, 4500);
    },
    []
  );

  // Real-time WebSocket Multiplayer
  const mp = useMultiplayer({
    initialRoomCode: getInitialRoomCodeFromUrl(),
    playerName,
    avatar,
    initialLat: 0,
    initialLng: 0,
    initialLocationLabel: locationLabel,
    onAnnouncement: showToast,
    onCheckpointCaptured: () => {
      setTotalCheckpoints((c) => {
        const next = c + 1;
        statsRef.current.totalCheckpoints = next;
        scheduleStatsCloudSync(auth.currentUser?.uid);
        return next;
      });
    },
  });

  // Track unread chat messages when drawer is closed
  const prevMsgCountRef = useRef(0);
  useEffect(() => {
    if (mp.messages.length > prevMsgCountRef.current) {
      const added = mp.messages.slice(prevMsgCountRef.current);
      if (!chatOpen) {
        const nonSystem = added.filter((m) => !m.system && m.senderId !== mp.playerId).length;
        if (nonSystem > 0) setUnreadChatCount((c) => c + nonSystem);
      }
    }
    prevMsgCountRef.current = mp.messages.length;
  }, [mp.messages, mp.playerId, chatOpen]);

  // Firebase Authentication & Cloud Profile Loading
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const profile = await loadOrCreateCloudProfile(
            nextUser.uid,
            nextUser.displayName || loadLocalName(),
            loadLocalAvatar()
          );
          setPlayerName(profile.displayName);
          setAvatar(profile.avatar);
          setTotalCheckpoints(profile.totalCheckpoints);
          setTotalSteps(profile.totalSteps);
          setVisitedCount(profile.visitedCount);
          saveLocalName(profile.displayName);
          saveLocalAvatar(profile.avatar);
          mp.sendAvatarUpdate(profile.displayName, profile.avatar);

          const cloudPresets = await listCloudPresets(nextUser.uid);
          setSavedPresets(cloudPresets);
        } catch (err) {
          console.error('Failed loading cloud profile:', err);
          showToast('Profil cloud gagal dimuat, menggunakan data lokal.');
        }
      } else {
        setSavedPresets(loadLocalPresets());
      }
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Berhasil masuk! Profil dan kostum Anda sekarang tersimpan di cloud.');
    } catch (err) {
      console.error('Sign in failed:', err);
      showToast('Login Google dibatalkan atau gagal.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Anda keluar dari akun cloud.');
    } catch (err) {
      console.error('Sign out failed:', err);
    }
  };

  const handleSaveProfile = async (rawName: string, nextAvatar: AvatarConfig) => {
    const cleanName = sanitizeDisplayName(rawName);
    const cleanAvatar = sanitizeAvatarConfig(nextAvatar);
    setPlayerName(cleanName);
    setAvatar(cleanAvatar);
    saveLocalName(cleanName);
    saveLocalAvatar(cleanAvatar);
    mp.sendAvatarUpdate(cleanName, cleanAvatar);

    if (user) {
      await updateCloudProfileAvatar(user.uid, cleanName, cleanAvatar);
    }
    showToast('Karakter streetwear berhasil diperbarui!');
  };

  const handleSavePreset = async (presetName: string, nextAvatar: AvatarConfig) => {
    const cleanAvatar = sanitizeAvatarConfig(nextAvatar);
    if (user) {
      const created = await saveCloudPreset(user.uid, presetName, cleanAvatar);
      setSavedPresets((prev) => [created, ...prev]);
      showToast(`Preset "${created.name}" disimpan ke cloud.`);
    } else {
      const created: AvatarPreset = {
        id: `local_${Date.now()}`,
        name: sanitizeDisplayName(presetName),
        avatar: cleanAvatar,
      };
      const updated = [created, ...savedPresets].slice(0, 12);
      setSavedPresets(updated);
      saveLocalPresets(updated);
      showToast(`Preset "${created.name}" disimpan di browser.`);
    }
  };

  const handleDeletePreset = async (presetId: string) => {
    if (user) {
      await deleteCloudPreset(user.uid, presetId);
      setSavedPresets((prev) => prev.filter((p) => p.id !== presetId));
    } else {
      const updated = savedPresets.filter((p) => p.id !== presetId);
      setSavedPresets(updated);
      saveLocalPresets(updated);
    }
  };

  const handlePositionSync = useCallback(
    (info: {
      lat: number;
      lng: number;
      heading: number;
      pitch: number;
      isMoving: boolean;
      isSprinting: boolean;
      locationLabel: string;
      links: StreetViewLinkInfo[];
    }) => {
      setPosition({ lat: info.lat, lng: info.lng });
      setHeading(info.heading);
      setLocationLabel(info.locationLabel);
      setLinks(info.links);
      mp.sendMove(
        info.lat,
        info.lng,
        info.heading,
        info.pitch,
        info.isMoving,
        info.isSprinting,
        info.locationLabel
      );
    },
    [mp.sendMove]
  );

  const handleStepWalked = useCallback(() => {
    setTotalSteps((s) => {
      const next = s + 1;
      statsRef.current.totalSteps = next;
      if (next % 10 === 0) {
        scheduleStatsCloudSync(auth.currentUser?.uid);
      }
      return next;
    });
  }, [scheduleStatsCloudSync]);

  const triggerEmote = useCallback(
    (emote: Exclude<EmoteId, 'none'>) => {
      setLocalEmote(emote);
      mp.sendEmote(emote);
      soundEngine.playEmote();
      if (emoteTimerRef.current) window.clearTimeout(emoteTimerRef.current);
      emoteTimerRef.current = window.setTimeout(() => {
        setLocalEmote('none');
        mp.sendEmote('none');
      }, 4200);
    },
    [mp.sendEmote]
  );

  const handleSelectDestination = useCallback(
    async (point: GeoPoint, label?: string) => {
      const ok = await svControllerRef.current?.teleportTo(point, label);
      if (ok) {
        setVisitedCount((v) => {
          const next = v + 1;
          statsRef.current.visitedCount = next;
          scheduleStatsCloudSync(auth.currentUser?.uid);
          return next;
        });
        showToast(`Berpindah ke ${label || 'lokasi baru'}!`);
      }
    },
    [scheduleStatsCloudSync, showToast]
  );

  const handleTeleportToPlayer = useCallback(
    async (peer: PlayerState) => {
      await handleSelectDestination(
        { lat: peer.lat, lng: peer.lng },
        peer.locationLabel || `Lokasi ${peer.name}`
      );
    },
    [handleSelectDestination]
  );

  const handleStartMission = useCallback(async () => {
    if (!svControllerRef.current) return;
    setIsGeneratingMission(true);
    try {
      const cps = await svControllerRef.current.generateNearbyMissionCheckpoints();
      if (cps.length === 0) {
        showToast('Tidak cukup jalan Street View di sekitar sini. Pindah ke area kota terlebih dahulu.');
        return;
      }
      mp.startMission(cps);
    } finally {
      setIsGeneratingMission(false);
    }
  }, [mp.startMission, showToast]);

  const anyModalOpen = worldMapOpen || avatarStudioOpen || multiplayerOpen;

  // Global keyboard shortcuts (M = Map, C = Character, R = Room, V = Camera, H = Cinema Mode, 1-5 = Emotes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Escape') {
        setWorldMapOpen(false);
        setAvatarStudioOpen(false);
        setMultiplayerOpen(false);
        setChatOpen(false);
        return;
      }

      if (anyModalOpen) return;

      if (e.code === 'KeyM') {
        setWorldMapOpen(true);
      } else if (e.code === 'KeyC') {
        setAvatarStudioOpen(true);
      } else if (e.code === 'KeyR') {
        setMultiplayerOpen(true);
      } else if (e.code === 'KeyV') {
        setCameraMode((m) => (m === 'third-person' ? 'first-person' : 'third-person'));
      } else if (e.code === 'KeyH') {
        setDockCollapsed((v) => !v);
      } else if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const em = EMOTE_CATALOG[idx];
        if (em) triggerEmote(em.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, triggerEmote]);

  // Keep URL ?room= synced cleanly when switching private rooms
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (mp.roomCode && mp.roomCode !== 'PUBLIC') {
        url.searchParams.set('room', mp.roomCode);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore iframe history restrictions
    }
  }, [mp.roomCode]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      {/* Mandatory Demo Key Quota Notice Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <APIProvider apiKey={MAPS_API_KEY} language="id" region="ID">
        {/* Layer 1: Full-Bleed Google Street View 360° */}
        <StreetViewViewport
          controllerRef={svControllerRef}
          povRef={povRef}
          initialQuery={ICONIC_DESTINATIONS[0].query}
          inputLocked={anyModalOpen || chatOpen}
          virtualInputRef={virtualInputRef}
          onPositionSync={handlePositionSync}
          onStepWalked={handleStepWalked}
          onStatusToast={showToast}
        />

        {/* Layer 2: Transparent Ultra-Light Three.js 3D Avatar & Multiplayer Overlay */}
        <StreetViewOverlay3D
          localAvatar={avatar}
          localEmote={localEmote}
          cameraMode={cameraMode}
          graphicsQuality={graphicsQuality}
          povRef={povRef}
          remotePlayers={mp.remotePlayers}
          checkpoints={mp.mission?.checkpoints ?? []}
          recentChatsBySender={mp.recentChatsBySender}
        />

        {/* Layer 3: Clean Ergonomic HUD Overlays */}
        {!dockCollapsed && (
          <>
            <TopLocationBar
              locationLabel={locationLabel}
              heading={heading}
              position={position}
              roomCode={mp.roomCode}
              playerCount={Math.max(1, mp.players.length)}
              connectionStatus={mp.status}
              mission={mp.mission}
              onOpenRoomModal={() => setMultiplayerOpen(true)}
              compact={showOnScreenPad}
            />

            <MiniMapRadar
              position={position}
              heading={heading}
              links={links}
              remotePlayers={mp.remotePlayers}
              checkpoints={mp.mission?.checkpoints ?? []}
              onOpenWorldMap={() => setWorldMapOpen(true)}
              compact={showOnScreenPad}
            />
          </>
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-slate-900/95 border border-white/15 px-4 py-2 text-xs font-semibold text-white shadow-xl text-center max-w-[90vw]">
            {toast}
          </div>
        )}

        {/* Mobile Mode (Mode HP): 360° Virtual Analog Stick + Jump/Sprint/Camera Actions */}
        <OnScreenControls
          visible={showOnScreenPad && !dockCollapsed && !anyModalOpen && !chatOpen}
          cameraMode={cameraMode}
          virtualInputRef={virtualInputRef}
          onJump={() => svControllerRef.current?.triggerJump()}
          onToggleCameraMode={() =>
            setCameraMode((m) => (m === 'third-person' ? 'first-person' : 'third-person'))
          }
        />

        {/* Subtle Open-World Keyboard Hint (bottom-left, hidden when chat or pad is open) */}
        {!dockCollapsed && !chatOpen && !showOnScreenPad && !anyModalOpen && (
          <div className="pointer-events-none fixed bottom-4 left-4 z-20 hidden md:flex items-center gap-2 rounded-xl bg-slate-950/70 border border-white/10 px-3 py-1.5 text-[11px] font-medium text-slate-300 shadow-lg">
            <span className="font-mono-tabular font-semibold text-white">WASD</span>
            <span>Jalan</span>
            <span className="text-slate-600">·</span>
            <span className="font-mono-tabular font-semibold text-white">Shift</span>
            <span>Lari</span>
            <span className="text-slate-600">·</span>
            <span className="font-mono-tabular font-semibold text-white">Spasi</span>
            <span>Lompat</span>
            <span className="text-slate-600">·</span>
            <span>Geser Putar 360°</span>
          </div>
        )}

        {/* Live Room Chat Drawer */}
        <ChatDrawer
          isOpen={chatOpen && !dockCollapsed}
          onClose={() => setChatOpen(false)}
          messages={mp.messages}
          localPlayerId={mp.playerId}
          roomCode={mp.roomCode}
          onSendMessage={mp.sendChat}
        />

        {/* Unified Collapsible Bottom Control Dock */}
        <BottomDock
          cameraMode={cameraMode}
          onToggleCameraMode={() =>
            setCameraMode((m) => (m === 'third-person' ? 'first-person' : 'third-person'))
          }
          graphicsQuality={graphicsQuality}
          onChangeGraphicsQuality={(q) => {
            setGraphicsQuality(q);
            showToast(
              q === 'ultra-light'
                ? 'Mode Grafis Super Ringan aktif (FPS maksimal).'
                : q === 'balanced'
                ? 'Mode Grafis Seimbang aktif.'
                : 'Mode Grafis Tinggi aktif.'
            );
          }}
          muted={muted}
          onToggleMute={() => {
            setMuted((prev) => {
              const next = !prev;
              soundEngine.setMuted(next);
              return next;
            });
          }}
          showOnScreenPad={showOnScreenPad}
          onToggleOnScreenPad={() => {
            setShowOnScreenPad((v) => {
              const next = !v;
              showToast(
                next
                  ? 'Mode HP aktif: gunakan analog kiri untuk jalan & geser layar kanan untuk putar 360°.'
                  : 'Mode HP dimatikan (kontrol keyboard WASD aktif).'
              );
              return next;
            });
          }}
          activeEmote={localEmote}
          onTriggerEmote={triggerEmote}
          chatOpen={chatOpen}
          unreadChatCount={unreadChatCount}
          onToggleChat={() => {
            setChatOpen((v) => {
              const next = !v;
              if (next) setUnreadChatCount(0);
              return next;
            });
          }}
          mission={mp.mission}
          isGeneratingMission={isGeneratingMission}
          onStartMission={() => void handleStartMission()}
          onStopMission={mp.stopMission}
          onOpenWorldMap={() => setWorldMapOpen(true)}
          onOpenAvatarStudio={() => setAvatarStudioOpen(true)}
          onOpenMultiplayer={() => setMultiplayerOpen(true)}
          collapsed={dockCollapsed}
          onToggleCollapsed={() => setDockCollapsed((v) => !v)}
        />

        {/* Modals */}
        <WorldMapModal
          isOpen={worldMapOpen}
          onClose={() => setWorldMapOpen(false)}
          currentPosition={position}
          currentLocationLabel={locationLabel}
          remotePlayers={mp.remotePlayers}
          checkpoints={mp.mission?.checkpoints ?? []}
          onSelectDestination={handleSelectDestination}
        />

        <AvatarStudioModal
          isOpen={avatarStudioOpen}
          onClose={() => setAvatarStudioOpen(false)}
          playerName={playerName}
          avatar={avatar}
          user={user}
          authLoading={authLoading}
          savedPresets={savedPresets}
          totalCheckpoints={totalCheckpoints}
          totalSteps={totalSteps}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onSaveProfile={handleSaveProfile}
          onSavePreset={handleSavePreset}
          onDeletePreset={handleDeletePreset}
        />

        <MultiplayerModal
          isOpen={multiplayerOpen}
          onClose={() => setMultiplayerOpen(false)}
          roomCode={mp.roomCode}
          isPrivate={mp.isPrivate}
          players={mp.players}
          localPlayerId={mp.playerId}
          localPosition={position}
          mission={mp.mission}
          isGeneratingMission={isGeneratingMission}
          onCreatePrivateRoom={() => {
            const code = mp.createPrivateRoom();
            showToast(`Room privat ${code} dibuat! Bagikan kodenya ke teman.`);
            return code;
          }}
          onJoinRoom={(code, priv) => {
            mp.joinRoom(code, priv);
            showToast(`Bergabung ke room ${code}.`);
          }}
          onTeleportToPlayer={handleTeleportToPlayer}
          onStartMission={() => void handleStartMission()}
          onStopMission={mp.stopMission}
        />
      </APIProvider>
    </div>
  );
}
