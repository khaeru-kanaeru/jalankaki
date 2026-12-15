import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Map as MapIcon } from 'lucide-react';
import type {
  GeoPoint,
  MissionCheckpoint,
  PlayerState,
  StreetViewLinkInfo,
} from '../../types/game';
import { bearingDegrees, haversineMeters, toRad } from '../../utils/geo';

interface MiniMapRadarProps {
  position: GeoPoint;
  heading: number;
  links: StreetViewLinkInfo[];
  remotePlayers: PlayerState[];
  checkpoints: MissionCheckpoint[];
  onOpenWorldMap: () => void;
  compact?: boolean;
}

export const MiniMapRadar: React.FC<MiniMapRadarProps> = ({
  position,
  heading,
  links,
  remotePlayers,
  checkpoints,
  onOpenWorldMap,
  compact = false,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const size = compact ? 104 : 148;
  const cx = size / 2;
  const cy = size / 2;
  const maxRadiusPx = compact ? 38 : 56;
  const radarRangeM = 320;

  // Map a geo coordinate relative to player into radar SVG coords (player faces UP!)
  const projectToRadar = (lat: number, lng: number) => {
    const dist = haversineMeters(position.lat, position.lng, lat, lng);
    const brng = bearingDegrees(position.lat, position.lng, lat, lng);
    const relRad = toRad(brng - heading);
    const r = Math.min(maxRadiusPx, (dist / radarRangeM) * maxRadiusPx);
    return {
      x: cx + Math.sin(relRad) * r,
      y: cy - Math.cos(relRad) * r,
      clamped: dist > radarRangeM,
    };
  };

  return (
    <div
      className={`pointer-events-auto fixed z-20 flex flex-col items-end gap-2 ${
        compact ? 'top-3 right-3' : 'top-4 right-4'
      }`}
    >
      <div className="rounded-2xl bg-slate-900/86 border border-white/15 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-white/10">
          <button
            type="button"
            onClick={onOpenWorldMap}
            className="flex items-center gap-1.5 text-xs font-semibold text-white hover:text-blue-300 transition-colors whitespace-nowrap"
          >
            <MapIcon className="h-3.5 w-3.5 text-blue-400" />
            <span>Radar Jalan</span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-0.5 text-slate-400 hover:text-white transition-colors"
            aria-label={collapsed ? 'Perbesar Radar' : 'Perkecil Radar'}
          >
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>

        {!collapsed && (
          <div className="p-2.5 flex flex-col items-center">
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              className="block rounded-full bg-slate-950/90 border border-white/10"
            >
              {/* Concentric distance rings */}
              <circle cx={cx} cy={cy} r={maxRadiusPx * 0.36} fill="none" stroke="rgba(148,163,184,0.16)" />
              <circle cx={cx} cy={cy} r={maxRadiusPx * 0.72} fill="none" stroke="rgba(148,163,184,0.16)" />
              <circle cx={cx} cy={cy} r={maxRadiusPx * 1.07} fill="none" stroke="rgba(148,163,184,0.22)" />

              {/* Field-of-view heading cone facing straight up */}
              <path
                d={`M ${cx} ${cy} L ${cx - maxRadiusPx * 0.46} ${cy - maxRadiusPx * 0.96} A ${maxRadiusPx * 1.07} ${maxRadiusPx * 1.07} 0 0 1 ${cx + maxRadiusPx * 0.46} ${cy - maxRadiusPx * 0.96} Z`}
                fill="rgba(37, 99, 235, 0.22)"
              />

              {/* Available Street View road links */}
              {links.map((link, idx) => {
                const relRad = toRad(link.heading - heading);
                const x2 = cx + Math.sin(relRad) * (maxRadiusPx * 0.78);
                const y2 = cy - Math.cos(relRad) * (maxRadiusPx * 0.78);
                return (
                  <line
                    key={`${link.pano}-${idx}`}
                    x1={cx}
                    y1={cy}
                    x2={x2}
                    y2={y2}
                    stroke="rgba(226, 232, 240, 0.45)"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* North compass tick rotated relative to heading */}
              {(() => {
                const northRad = toRad(-heading);
                const nx = cx + Math.sin(northRad) * (maxRadiusPx + 8);
                const ny = cy - Math.cos(northRad) * (maxRadiusPx + 8);
                return (
                  <text
                    x={nx}
                    y={ny + 3}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="9"
                    fontWeight="700"
                  >
                    U
                  </text>
                );
              })()}

              {/* Mission Checkpoints */}
              {checkpoints
                .filter((c) => !c.capturedBy)
                .map((cp) => {
                  const pt = projectToRadar(cp.lat, cp.lng);
                  return (
                    <g key={cp.id} transform={`translate(${pt.x}, ${pt.y})`}>
                      <rect
                        x={-4.5}
                        y={-4.5}
                        width={9}
                        height={9}
                        transform="rotate(45)"
                        fill="#F97316"
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                })}

              {/* Multiplayer Friends */}
              {remotePlayers.map((peer) => {
                const pt = projectToRadar(peer.lat, peer.lng);
                return (
                  <circle
                    key={peer.id}
                    cx={pt.x}
                    cy={pt.y}
                    r={4.5}
                    fill="#10B981"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />
                );
              })}

              {/* Local Player Center Triangle */}
              <polygon
                points={`${cx},${cy - 7} ${cx - 5},${cy + 5} ${cx + 5},${cy + 5}`}
                fill="#3B82F6"
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            </svg>

            <div className="mt-2 flex items-center gap-3 text-[10px] text-slate-300">
              <span className="flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
                Teman ({remotePlayers.length})
              </span>
              {checkpoints.some((c) => !c.capturedBy) && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rotate-45 bg-orange-500" />
                  Misi
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
