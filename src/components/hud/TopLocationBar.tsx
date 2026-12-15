import React from 'react';
import { Compass, Flag, Navigation2 } from 'lucide-react';
import type { GeoPoint, RoomMission } from '../../types/game';
import type { ConnectionStatus } from '../../hooks/useMultiplayer';
import {
  bearingDegrees,
  compassCardinal,
  formatDistance,
  haversineMeters,
  normalizeHeading,
} from '../../utils/geo';

interface TopLocationBarProps {
  locationLabel: string;
  heading: number;
  position: GeoPoint;
  roomCode: string;
  playerCount: number;
  connectionStatus: ConnectionStatus;
  mission: RoomMission | null;
  onOpenRoomModal: () => void;
  compact?: boolean;
}

export const TopLocationBar: React.FC<TopLocationBarProps> = ({
  locationLabel,
  heading,
  position,
  roomCode,
  playerCount,
  connectionStatus,
  mission,
  onOpenRoomModal,
  compact = false,
}) => {
  const normHeading = Math.round(normalizeHeading(heading));
  const cardinal = compassCardinal(normHeading);

  // Find nearest uncaptured checkpoint if mission is active
  let nearestCp: { title: string; dist: number; bearing: number } | null = null;
  let capturedCount = 0;
  let totalCount = 0;

  if (mission) {
    totalCount = mission.checkpoints.length;
    capturedCount = mission.checkpoints.filter((c) => Boolean(c.capturedBy)).length;
    for (const cp of mission.checkpoints) {
      if (cp.capturedBy) continue;
      const d = haversineMeters(position.lat, position.lng, cp.lat, cp.lng);
      if (!nearestCp || d < nearestCp.dist) {
        nearestCp = {
          title: cp.title,
          dist: d,
          bearing: bearingDegrees(position.lat, position.lng, cp.lat, cp.lng),
        };
      }
    }
  }

  return (
    <div
      className={`pointer-events-none fixed z-20 flex flex-col gap-1.5 ${
        compact
          ? 'top-3 left-3 max-w-[calc(100vw-142px)]'
          : 'top-4 left-4 max-w-[min(430px,calc(100vw-190px))]'
      }`}
    >
      {/* Primary Brand & Live Location Strip */}
      <div
        className={`pointer-events-auto rounded-2xl bg-slate-900/88 border border-white/15 shadow-xl ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        }`}
      >
        <div className="flex items-center justify-between gap-2.5">
          <span
            className={`font-display font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 ${
              compact ? 'text-sm' : 'text-base'
            }`}
          >
            StreetWalk 3D
          </span>
          <button
            type="button"
            onClick={onOpenRoomModal}
            className="text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <span className="font-mono-tabular text-sky-300 font-semibold">{roomCode}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono-tabular">{playerCount} pemain</span>
            {connectionStatus !== 'connected' && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-amber-300">Menyambung</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-1 flex items-center gap-2 text-xs text-slate-300">
          <span className="truncate font-medium text-white">{locationLabel}</span>
          <span aria-hidden="true" className="text-slate-500 shrink-0">·</span>
          <span className="inline-flex items-center gap-1 font-mono-tabular text-slate-300 whitespace-nowrap shrink-0">
            <Compass className="h-3.5 w-3.5 text-blue-400" />
            {normHeading}° {cardinal}
          </span>
        </div>
      </div>

      {/* Active Collaborative Checkpoint Mission Tracker */}
      {mission && (
        <div className="pointer-events-auto rounded-2xl bg-slate-900/90 border border-orange-400/35 px-4 py-2.5 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-300 whitespace-nowrap">
              <Flag className="h-3.5 w-3.5" />
              <span>
                {mission.status === 'completed'
                  ? 'Misi Checkpoint Selesai'
                  : `Misi Checkpoint (${capturedCount}/${totalCount})`}
              </span>
            </div>
            <span className="font-mono-tabular text-xs font-bold text-white whitespace-nowrap">
              {mission.teamScore} poin
            </span>
          </div>

          {nearestCp && mission.status === 'active' && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-200">
              <span className="truncate">{nearestCp.title}</span>
              <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-orange-300 whitespace-nowrap shrink-0">
                <Navigation2
                  className="h-3.5 w-3.5"
                  style={{
                    transform: `rotate(${Math.round(nearestCp.bearing - heading)}deg)`,
                  }}
                />
                {formatDistance(nearestCp.dist)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
