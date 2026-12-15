import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  MapMouseEvent,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  Crosshair,
  Eye,
  Flag,
  MapPin,
  Navigation,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  GeoPoint,
  ICONIC_DESTINATIONS,
  IconicDestination,
  MissionCheckpoint,
  PlayerState,
} from '../../types/game';
import { useAutocompleteSuggestions } from '../../hooks/useAutocompleteSuggestions';
import { formatDistance, haversineMeters } from '../../utils/geo';

interface WorldMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPosition: GeoPoint;
  currentLocationLabel: string;
  remotePlayers: PlayerState[];
  checkpoints: MissionCheckpoint[];
  onSelectDestination: (point: GeoPoint, label?: string) => Promise<void>;
}

interface CameraCommand {
  id: number;
  center: GeoPoint;
  zoom?: number;
}

/**
 * Imperative Google Map helper so user panning/dragging/pinch-zooming stays 100% native
 * with ZERO React re-render lag or rubber-banding.
 */
const MapCameraAndCoverageHelper: React.FC<{
  cameraCmd: CameraCommand | null;
  showStreetViewCoverage: boolean;
  mapInstanceRef: React.MutableRefObject<google.maps.Map | null>;
}> = ({ cameraCmd, showStreetViewCoverage, mapInstanceRef }) => {
  const map = useMap();
  const coverageLayerRef = useRef<google.maps.StreetViewCoverageLayer | null>(null);

  useEffect(() => {
    mapInstanceRef.current = map;
  }, [map, mapInstanceRef]);

  // Smoothly pan/zoom ONLY on explicit commands (search, iconic city, friend, recenter)
  useEffect(() => {
    if (!map || !cameraCmd) return;
    map.panTo(cameraCmd.center);
    if (typeof cameraCmd.zoom === 'number') {
      map.setZoom(cameraCmd.zoom);
    }
  }, [map, cameraCmd]);

  // Toggle native blue Street View road coverage overlay
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.StreetViewCoverageLayer) {
      return;
    }
    if (!coverageLayerRef.current) {
      coverageLayerRef.current = new google.maps.StreetViewCoverageLayer();
    }
    coverageLayerRef.current.setMap(showStreetViewCoverage ? map : null);
    return () => {
      coverageLayerRef.current?.setMap(null);
    };
  }, [map, showStreetViewCoverage]);

  return null;
};

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  isOpen,
  onClose,
  currentPosition,
  currentLocationLabel,
  remotePlayers,
  checkpoints,
  onSelectDestination,
}) => {
  const placesLib = useMapsLibrary('places');

  const [searchInput, setSearchInput] = useState('');
  const [selectedPin, setSelectedPin] = useState<GeoPoint | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string>('');
  const [cameraCmd, setCameraCmd] = useState<CameraCommand | null>(null);
  const [showCoverage, setShowCoverage] = useState<boolean>(true);
  const [isTeleporting, setIsTeleporting] = useState(false);
  const [resolvingCityId, setResolvingCityId] = useState<string | null>(null);

  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const cmdCounterRef = useRef<number>(1);
  // Cache resolved iconic destinations in memory to save API quota
  const resolvedCitiesRef = useRef<Record<string, { point: GeoPoint; label: string }>>({});

  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(searchInput, 'id');

  const flyMapTo = useCallback((center: GeoPoint, zoom?: number) => {
    cmdCounterRef.current += 1;
    setCameraCmd({ id: cmdCounterRef.current, center, zoom });
  }, []);

  const handleMapClick = useCallback((ev: MapMouseEvent) => {
    const latLng = ev.detail.latLng;
    if (!latLng) return;
    setSelectedPin({ lat: latLng.lat, lng: latLng.lng });
    setSelectedLabel(
      `Titik Pilihan (${latLng.lat.toFixed(4)}, ${latLng.lng.toFixed(4)})`
    );
  }, []);

  const handlePickMapCenter = () => {
    const center = mapInstanceRef.current?.getCenter();
    if (!center) return;
    const pt = { lat: center.lat(), lng: center.lng() };
    setSelectedPin(pt);
    setSelectedLabel(`Tengah Peta (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
  };

  const handleSuggestionPick = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      if (place.location) {
        const pt = { lat: place.location.lat(), lng: place.location.lng() };
        const label = place.displayName || place.formattedAddress || 'Lokasi Pilihan';
        flyMapTo(pt, 16);
        setSelectedPin(pt);
        setSelectedLabel(label);
        setSearchInput('');
        resetSession();
      }
    } catch (err) {
      console.error('Place detail fetch failed:', err);
    }
  };

  const handleIconicClick = async (dest: IconicDestination) => {
    const cached = resolvedCitiesRef.current[dest.id];
    if (cached) {
      flyMapTo(cached.point, 16);
      setSelectedPin(cached.point);
      setSelectedLabel(cached.label);
      return;
    }

    if (!placesLib) return;
    setResolvingCityId(dest.id);
    try {
      const { places } = await placesLib.Place.searchByText({
        textQuery: dest.query,
        fields: ['location', 'displayName'],
        maxResultCount: 1,
      });
      const first = places?.[0];
      if (first?.location) {
        const pt = { lat: first.location.lat(), lng: first.location.lng() };
        const label = `${dest.label}, ${dest.region}`;
        resolvedCitiesRef.current[dest.id] = { point: pt, label };
        flyMapTo(pt, 16);
        setSelectedPin(pt);
        setSelectedLabel(label);
      }
    } catch (err) {
      console.error('Iconic city search failed:', err);
    } finally {
      setResolvingCityId(null);
    }
  };

  const handleConfirmTeleport = async (pt: GeoPoint, label?: string) => {
    setIsTeleporting(true);
    try {
      await onSelectDestination(pt, label);
      onClose();
    } finally {
      setIsTeleporting(false);
    }
  };

  if (!isOpen) return null;

  const hasCurrent = !(currentPosition.lat === 0 && currentPosition.lng === 0);
  const initialCenter = hasCurrent ? currentPosition : { lat: -6.195, lng: 106.823 };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 md:p-6">
      <div className="relative flex flex-col w-full max-w-6xl h-[88vh] rounded-2xl bg-slate-50 text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="font-display text-lg md:text-xl font-bold tracking-tight text-slate-900">
              Peta Dunia & Pilih Lokasi Jalan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Geser peta dengan bebas, lalu klik garis jalan berwarna biru (atau seret pin oranye) untuk turun ke lokasi
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
            aria-label="Tutup Peta"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Iconic Cities Bar */}
        <div className="bg-white border-b border-slate-200 px-5 py-3 flex flex-col gap-3">
          <div className="relative">
            <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-blue-600 focus-within:bg-white transition-colors">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari jalan, kota, atau landmark dunia (mis. Monas, Shibuya, Menara Eiffel)..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    resetSession();
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap"
                >
                  Hapus
                </button>
              )}
            </div>

            {/* Places API (New) Autocomplete Dropdown */}
            {(suggestions.length > 0 || isLoading || error) && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden max-h-60 overflow-y-auto sw-scroll">
                {isLoading && (
                  <div className="px-4 py-3 text-xs text-slate-500">Mencari lokasi...</div>
                )}
                {error && (
                  <div className="px-4 py-3 text-xs text-rose-600 flex items-center justify-between">
                    <span>Gagal memuat saran pencarian.</span>
                    <button
                      type="button"
                      onClick={retry}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      Coba lagi
                    </button>
                  </div>
                )}
                {suggestions.map((sug) => {
                  const pred = sug.placePrediction;
                  if (!pred) return null;
                  return (
                    <button
                      key={pred.placeId || pred.text.text}
                      type="button"
                      onClick={() => void handleSuggestionPick(sug)}
                      className="w-full text-left px-4 py-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-b-0 flex items-center gap-2.5 transition-colors"
                    >
                      <MapPin className="h-4 w-4 text-blue-600 shrink-0" />
                      <span className="text-sm text-slate-800 truncate">{pred.text.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Curated Iconic Cities Quick Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 sw-scroll">
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0 mr-1">
              Kota Ikonik:
            </span>
            {ICONIC_DESTINATIONS.map((dest) => (
              <button
                key={dest.id}
                type="button"
                disabled={resolvingCityId === dest.id}
                onClick={() => void handleIconicClick(dest)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {resolvingCityId === dest.id ? 'Memuat...' : `${dest.label} · ${dest.region}`}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split: Native Uncontrolled Google Map + Friends/Action Sidebar */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Interactive Google Map Canvas */}
          <div className="relative flex-1 min-h-[300px] h-full">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={initialCenter}
              defaultZoom={14}
              onClick={handleMapClick}
              clickableIcons={false}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={true}
              zoomControl={true}
              fullscreenControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraAndCoverageHelper
                cameraCmd={cameraCmd}
                showStreetViewCoverage={showCoverage}
                mapInstanceRef={mapInstanceRef}
              />

              {/* Current Player Location Marker */}
              {hasCurrent && (
                <AdvancedMarker position={currentPosition} title={`Anda: ${currentLocationLabel}`}>
                  <div className="flex flex-col items-center pointer-events-none">
                    <div className="rounded-lg bg-blue-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-md whitespace-nowrap mb-1">
                      Anda
                    </div>
                    <div className="h-4 w-4 rounded-full bg-blue-600 border-2 border-white shadow-md" />
                  </div>
                </AdvancedMarker>
              )}

              {/* Selected Draggable Drop Pin */}
              {selectedPin && (
                <AdvancedMarker
                  position={selectedPin}
                  title={selectedLabel}
                  draggable={true}
                  onDragEnd={(ev) => {
                    const pos = ev.latLng;
                    if (!pos) return;
                    const lat = pos.lat();
                    const lng = pos.lng();
                    setSelectedPin({ lat, lng });
                    setSelectedLabel(`Titik Pilihan (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
                  }}
                >
                  <div className="flex flex-col items-center cursor-grab active:cursor-grabbing">
                    <div className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white shadow-lg whitespace-nowrap mb-1">
                      {selectedLabel}
                    </div>
                    <div className="h-6 w-6 rounded-full bg-orange-500 border-2 border-white shadow-lg flex items-center justify-center">
                      <div className="h-2 w-2 rounded-full bg-white" />
                    </div>
                  </div>
                </AdvancedMarker>
              )}

              {/* Multiplayer Friends Markers */}
              {remotePlayers.map((peer) => (
                <AdvancedMarker
                  key={peer.id}
                  position={{ lat: peer.lat, lng: peer.lng }}
                  title={peer.name}
                  onClick={() => {
                    const pt = { lat: peer.lat, lng: peer.lng };
                    setSelectedPin(pt);
                    setSelectedLabel(`Lokasi ${peer.name}`);
                    flyMapTo(pt, 16);
                  }}
                >
                  <div className="flex flex-col items-center cursor-pointer">
                    <div className="rounded-lg bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-md whitespace-nowrap mb-1">
                      {peer.name}
                    </div>
                    <div className="h-4 w-4 rounded-full bg-emerald-500 border-2 border-white shadow-md" />
                  </div>
                </AdvancedMarker>
              ))}

              {/* Active Mission Checkpoints */}
              {checkpoints
                .filter((c) => !c.capturedBy)
                .map((cp) => (
                  <AdvancedMarker
                    key={cp.id}
                    position={{ lat: cp.lat, lng: cp.lng }}
                    title={cp.title}
                    onClick={() => {
                      const pt = { lat: cp.lat, lng: cp.lng };
                      setSelectedPin(pt);
                      setSelectedLabel(cp.title);
                      flyMapTo(pt, 16);
                    }}
                  >
                    <div className="flex flex-col items-center cursor-pointer">
                      <div className="rounded-lg bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white shadow-md whitespace-nowrap mb-1">
                        {cp.title}
                      </div>
                      <div className="h-4 w-4 rotate-45 bg-orange-500 border-2 border-white shadow-md" />
                    </div>
                  </AdvancedMarker>
                ))}
            </GoogleMap>

            {/* Subtle Center Crosshair Guide so picking center is effortless */}
            <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 opacity-45">
              <Crosshair className="h-5 w-5 text-slate-800 drop-shadow" />
            </div>

            {/* Map Control Helpers (Street View Blue Roads Toggle + Pick Center) */}
            <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
              <button
                type="button"
                onClick={handlePickMapCenter}
                className="flex items-center gap-1.5 rounded-xl bg-white/95 hover:bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-md transition-colors whitespace-nowrap"
              >
                <Crosshair className="h-3.5 w-3.5 text-orange-500" />
                <span>Pilih Tengah Peta</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCoverage((v) => !v)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-md transition-colors whitespace-nowrap ${
                  showCoverage
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Jalur 360°</span>
              </button>
            </div>

            {/* Bottom Action Bar over Map when Pin is Selected */}
            {selectedPin && (
              <div className="absolute bottom-4 left-4 right-4 md:left-1/2 md:right-auto md:-translate-x-1/2 z-20 flex items-center justify-between gap-4 rounded-2xl bg-slate-900/95 text-white px-5 py-3 shadow-2xl border border-white/15">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{selectedLabel}</p>
                  <p className="text-[11px] font-mono-tabular text-slate-400">
                    {selectedPin.lat.toFixed(5)}, {selectedPin.lng.toFixed(5)} · Pin bisa digeser
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isTeleporting}
                  onClick={() => void handleConfirmTeleport(selectedPin, selectedLabel)}
                  className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Navigation className="h-4 w-4" />
                  {isTeleporting ? 'Berpindah...' : 'Turun ke Lokasi Ini'}
                </button>
              </div>
            )}
          </div>

          {/* Right Context Panel: Friends & Checkpoints in Room */}
          <div className="w-full lg:w-72 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 p-4 flex flex-col gap-4 overflow-y-auto sw-scroll">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-2">
                <Compass className="h-3.5 w-3.5 text-blue-600" />
                <span>Posisi Anda Saat Ini</span>
              </div>
              <p className="text-sm font-semibold text-slate-900 leading-snug">
                {currentLocationLabel}
              </p>
              {hasCurrent && (
                <button
                  type="button"
                  onClick={() => flyMapTo(currentPosition, 16)}
                  className="mt-2 text-xs font-semibold text-blue-600 hover:underline"
                >
                  Pusatkan peta ke saya
                </button>
              )}
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                  <Users className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Teman di Room ({remotePlayers.length})</span>
                </div>
              </div>
              {remotePlayers.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Belum ada teman lain di room ini. Bagikan kode room di menu Room untuk jalan bareng.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {remotePlayers.map((peer) => {
                    const dist = hasCurrent
                      ? formatDistance(
                          haversineMeters(
                            currentPosition.lat,
                            currentPosition.lng,
                            peer.lat,
                            peer.lng
                          )
                        )
                      : '—';
                    return (
                      <div
                        key={peer.id}
                        className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {peer.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {peer.locationLabel} · {dist}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleConfirmTeleport(
                              { lat: peer.lat, lng: peer.lng },
                              peer.locationLabel
                            )
                          }
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          Samperin
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {checkpoints.length > 0 && (
              <div className="border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-2">
                  <Flag className="h-3.5 w-3.5 text-orange-500" />
                  <span>Target Checkpoint</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {checkpoints.map((cp) => (
                    <div
                      key={cp.id}
                      className="flex items-center justify-between text-xs py-1"
                    >
                      <span
                        className={
                          cp.capturedBy
                            ? 'line-through text-slate-400 truncate'
                            : 'font-medium text-slate-800 truncate'
                        }
                      >
                        {cp.title}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-500 shrink-0 ml-2">
                        {cp.capturedBy ? 'Tercapai' : 'Aktif'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
