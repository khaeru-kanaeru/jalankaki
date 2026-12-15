import React, { useState } from 'react';
import {
  Check,
  Copy,
  Flag,
  Globe,
  Link2,
  Lock,
  Navigation,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type { GeoPoint, PlayerState, RoomMission } from '../../types/game';
import { formatDistance, haversineMeters } from '../../utils/geo';

interface MultiplayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomCode: string;
  isPrivate: boolean;
  players: PlayerState[];
  localPlayerId: string | null;
  localPosition: GeoPoint;
  mission: RoomMission | null;
  isGeneratingMission: boolean;
  onCreatePrivateRoom: () => string;
  onJoinRoom: (code: string, isPrivate?: boolean) => void;
  onTeleportToPlayer: (player: PlayerState) => Promise<void>;
  onStartMission: () => void;
  onStopMission: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  isOpen,
  onClose,
  roomCode,
  isPrivate,
  players,
  localPlayerId,
  localPosition,
  mission,
  isGeneratingMission,
  onCreatePrivateRoom,
  onJoinRoom,
  onTeleportToPlayer,
  onStartMission,
  onStopMission,
}) => {
  const [joinInput, setJoinInput] = useState('');
  const [copiedMode, setCopiedMode] = useState<'none' | 'code' | 'link'>('none');

  if (!isOpen) return null;

  const copyText = (text: string, mode: 'code' | 'link') => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode('none'), 2000);
  };

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
    roomCode
  )}`;

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinInput.trim().toUpperCase();
    if (cleaned.length < 3) return;
    onJoinRoom(cleaned, cleaned !== 'PUBLIC');
    setJoinInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 md:p-6">
      <div className="flex flex-col w-full max-w-3xl max-h-[86vh] rounded-2xl bg-slate-50 text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="font-display text-lg md:text-xl font-bold text-slate-900">
              Multiplayer & Room Teman
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Jalan bareng di Google Street View 360°, saling samperin, dan berburu checkpoint tim
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="Tutup Menu Room"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-6 sw-scroll">
          {/* Active Room Banner */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                {isPrivate ? (
                  <Lock className="h-3.5 w-3.5 text-orange-500" />
                ) : (
                  <Globe className="h-3.5 w-3.5 text-blue-600" />
                )}
                <span>{isPrivate ? 'Room Privat Aktif' : 'Lobi Publik Global'}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono-tabular text-2xl font-bold tracking-wider text-slate-900">
                  {roomCode}
                </span>
                <span className="text-xs text-slate-500">· {players.length} pemain online</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(roomCode, 'code')}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
              >
                {copiedMode === 'code' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedMode === 'code' ? 'Kode Disalin' : 'Salin Kode'}</span>
              </button>

              <button
                type="button"
                onClick={() => copyText(inviteUrl, 'link')}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                {copiedMode === 'link' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                <span>{copiedMode === 'link' ? 'Link Disalin' : 'Salin Link Undangan'}</span>
              </button>
            </div>
          </div>

          {/* Room Switcher: Create Private / Join Code / Public */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Buat Room Privat Baru</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Dapatkan kode unik 6 huruf untuk jalan bareng teman terdekat tanpa gangguan.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onCreatePrivateRoom()}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Buat Room Privat</span>
                </button>
                {roomCode !== 'PUBLIC' && (
                  <button
                    type="button"
                    onClick={() => onJoinRoom('PUBLIC', false)}
                    className="rounded-xl border border-slate-200 hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                  >
                    Ke Lobi Publik
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={handleJoinSubmit}
              className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-900">Gabung Pakai Kode Room</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Masukkan kode room teman Anda untuk langsung terhubung dalam satu sesi.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                  maxLength={8}
                  placeholder="Contoh: SW4K9P"
                  className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 font-mono-tabular text-xs font-semibold uppercase text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joinInput.trim().length < 3}
                  className="rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Gabung
                </button>
              </div>
            </form>
          </div>

          {/* Collaborative Checkpoint Mission Box */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-600">
                <Flag className="h-3.5 w-3.5" />
                <span>Misi Berburu Checkpoint Bareng</span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {mission && mission.status === 'active'
                  ? `Misi aktif dimulai oleh ${mission.startedBy} · Skor tim saat ini ${mission.teamScore} poin.`
                  : 'Bangkitkan 3 titik checkpoint Street View di sekitar lokasi Anda sekarang dan taklukkan bersama teman satu room.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isGeneratingMission}
              onClick={() => {
                if (mission && mission.status === 'active') {
                  onStopMission();
                } else {
                  onStartMission();
                  onClose();
                }
              }}
              className={`rounded-xl px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                mission && mission.status === 'active'
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-orange-500 hover:bg-orange-400'
              }`}
            >
              {isGeneratingMission
                ? 'Menyiapkan Titik...'
                : mission && mission.status === 'active'
                ? 'Hentikan Misi'
                : 'Mulai Misi di Sini'}
            </button>
          </div>

          {/* Live Players List */}
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 mb-3">
              <Users className="h-4 w-4 text-blue-600" />
              <span>Pemain di Room Ini ({players.length})</span>
            </div>
            <div className="flex flex-col gap-2">
              {players.map((p) => {
                const isMe = p.id === localPlayerId;
                const dist =
                  !isMe && localPosition.lat !== 0
                    ? formatDistance(
                        haversineMeters(localPosition.lat, localPosition.lng, p.lat, p.lng)
                      )
                    : null;
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white border border-slate-200 px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="h-8 w-8 rounded-full border-2 border-white shadow-sm shrink-0 flex items-center justify-center text-xs font-bold text-white"
                        style={{ backgroundColor: p.avatar.topColor }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {p.name} {isMe && <span className="text-xs font-normal text-blue-600">(Anda)</span>}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {p.locationLabel}
                          {dist ? ` · ${dist}` : ''}
                        </p>
                      </div>
                    </div>

                    {!isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          void onTeleportToPlayer(p);
                          onClose();
                        }}
                        className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        <span>Teleport</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
