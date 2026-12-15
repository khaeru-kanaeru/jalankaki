import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Flag,
  Globe,
  MessageSquare,
  SlidersHorizontal,
  Smartphone,
  Smile,
  UserRound,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CameraMode,
  EMOTE_CATALOG,
  EmoteId,
  GraphicsQuality,
  RoomMission,
} from '../../types/game';

interface BottomDockProps {
  cameraMode: CameraMode;
  onToggleCameraMode: () => void;
  graphicsQuality: GraphicsQuality;
  onChangeGraphicsQuality: (q: GraphicsQuality) => void;
  muted: boolean;
  onToggleMute: () => void;
  showOnScreenPad: boolean;
  onToggleOnScreenPad: () => void;
  activeEmote: EmoteId;
  onTriggerEmote: (emote: Exclude<EmoteId, 'none'>) => void;
  chatOpen: boolean;
  unreadChatCount: number;
  onToggleChat: () => void;
  mission: RoomMission | null;
  isGeneratingMission: boolean;
  onStartMission: () => void;
  onStopMission: () => void;
  onOpenWorldMap: () => void;
  onOpenAvatarStudio: () => void;
  onOpenMultiplayer: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  cameraMode,
  onToggleCameraMode,
  graphicsQuality,
  onChangeGraphicsQuality,
  muted,
  onToggleMute,
  showOnScreenPad,
  onToggleOnScreenPad,
  activeEmote,
  onTriggerEmote,
  chatOpen,
  unreadChatCount,
  onToggleChat,
  mission,
  isGeneratingMission,
  onStartMission,
  onStopMission,
  onOpenWorldMap,
  onOpenAvatarStudio,
  onOpenMultiplayer,
  collapsed,
  onToggleCollapsed,
}) => {
  const [subMenu, setSubMenu] = useState<'none' | 'emotes' | 'settings'>('none');

  const qualityLabel: Record<GraphicsQuality, string> = {
    'ultra-light': 'Super Ringan',
    balanced: 'Seimbang',
    high: 'Tinggi',
  };

  return (
    <div
      className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[96vw] ${
        showOnScreenPad ? 'bottom-2.5' : 'bottom-4'
      }`}
    >
      {/* Expandable Emote Strip */}
      {!collapsed && subMenu === 'emotes' && (
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl bg-slate-900/92 border border-white/15 px-3 py-2 shadow-2xl">
          {EMOTE_CATALOG.map((em) => {
            const active = activeEmote === em.id;
            return (
              <button
                key={em.id}
                type="button"
                onClick={() => {
                  onTriggerEmote(em.id);
                  setSubMenu('none');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-orange-500 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {em.label}{' '}
                <span className="font-mono-tabular text-[10px] opacity-65 ml-1">
                  [{em.keyHint}]
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Expandable Graphics & Controls Strip */}
      {!collapsed && subMenu === 'settings' && (
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-slate-900/92 border border-white/15 px-4 py-2.5 shadow-2xl text-xs text-slate-200">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium whitespace-nowrap">Grafis:</span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-0.5">
              {(['ultra-light', 'balanced', 'high'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onChangeGraphicsQuality(q)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    graphicsQuality === q
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {qualityLabel[q]}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            className="flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-slate-400" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-400" />}
            <span>{muted ? 'Suara Mati' : 'Suara Aktif'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleOnScreenPad}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors whitespace-nowrap shrink-0 ${
              showOnScreenPad
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Mode HP (Analog)</span>
          </button>

          <span className="text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
            WASD Jalan · Shift Lari · Spasi Lompat · Drag Putar 360° · H Sinema
          </span>
        </div>
      )}

      {/* Cinema / Zen Mode Collapse Handle */}
      <button
        type="button"
        onClick={() => {
          setSubMenu('none');
          onToggleCollapsed();
        }}
        className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-slate-900/86 hover:bg-slate-800 border border-white/15 px-3 py-1 text-[11px] font-semibold text-slate-200 shadow-lg transition-colors whitespace-nowrap"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Tampilkan Kontrol</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Mode Sinema</span>
          </>
        )}
      </button>

      {/* Main Unified Control Dock */}
      {!collapsed && (
        <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-[96vw] rounded-2xl bg-slate-900/90 border border-white/15 p-2 shadow-2xl sw-scroll">
          <button
            type="button"
            onClick={() => {
              setSubMenu('none');
              onOpenWorldMap();
            }}
            className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="h-4 w-4" />
            <span>Peta Dunia</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubMenu('none');
              onOpenAvatarStudio();
            }}
            className="flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <UserRound className="h-4 w-4 text-sky-400" />
            <span>Karakter</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubMenu('none');
              onOpenMultiplayer();
            }}
            className="flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Users className="h-4 w-4 text-emerald-400" />
            <span>Room</span>
          </button>

          <button
            type="button"
            disabled={isGeneratingMission}
            onClick={() => {
              setSubMenu('none');
              if (mission && mission.status === 'active') {
                onStopMission();
              } else {
                onStartMission();
              }
            }}
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              mission && mission.status === 'active'
                ? 'bg-orange-500 hover:bg-orange-400 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            <Flag className="h-4 w-4" />
            <span>
              {isGeneratingMission
                ? 'Menyiapkan...'
                : mission && mission.status === 'active'
                ? 'Hentikan Misi'
                : 'Misi Bareng'}
            </span>
          </button>

          <div className="h-6 w-px bg-white/10 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => setSubMenu((m) => (m === 'emotes' ? 'none' : 'emotes'))}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subMenu === 'emotes'
                ? 'bg-orange-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            <Smile className="h-4 w-4" />
            <span>Emote</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubMenu('none');
              onToggleChat();
            }}
            className={`relative flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              chatOpen
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Chat</span>
            {unreadChatCount > 0 && !chatOpen && (
              <span className="ml-0.5 font-mono-tabular text-[11px] font-bold text-orange-300">
                ({unreadChatCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleOnScreenPad}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              showOnScreenPad
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
            title="Aktifkan/Matikan Mode HP dengan Analog"
          >
            <Smartphone className="h-4 w-4" />
            <span>Mode HP</span>
          </button>

          <button
            type="button"
            onClick={onToggleCameraMode}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0"
            title="Ganti sudut kamera (V)"
          >
            <Eye className="h-4 w-4 text-slate-300" />
            <span>{cameraMode === 'third-person' ? '3rd Person' : '1st Person'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubMenu((m) => (m === 'settings' ? 'none' : 'settings'))}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subMenu === 'settings'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
            aria-label="Pengaturan Grafis dan Kontrol"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Grafis</span>
          </button>
        </div>
      )}
    </div>
  );
};
