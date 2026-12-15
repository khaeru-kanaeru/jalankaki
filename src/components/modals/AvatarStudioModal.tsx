import React, { useState } from 'react';
import {
  Check,
  Cloud,
  LogIn,
  LogOut,
  Save,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AccessoryStyle,
  AvatarConfig,
  AvatarPreset,
  BottomStyle,
  EmoteId,
  HairStyle,
  ShoeStyle,
  STARTER_PRESETS,
  TopStyle,
} from '../../types/game';
import { AvatarStudioCanvas } from '../../three/AvatarStudioCanvas';

interface AvatarStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  playerName: string;
  avatar: AvatarConfig;
  user: User | null;
  authLoading: boolean;
  savedPresets: AvatarPreset[];
  totalCheckpoints: number;
  totalSteps: number;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveProfile: (name: string, nextAvatar: AvatarConfig) => Promise<void>;
  onSavePreset: (presetName: string, nextAvatar: AvatarConfig) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
}

const SKIN_SWATCHES = ['#F6D7C3', '#E5B899', '#C68C63', '#9F6944', '#6E462C'];
const FABRIC_SWATCHES = [
  '#2563EB',
  '#F97316',
  '#0F172A',
  '#F8FAFC',
  '#10B981',
  '#E11D48',
  '#0F766E',
  '#7C3AED',
  '#D97706',
  '#475569',
];

const HAIR_OPTIONS: { id: HairStyle; label: string }[] = [
  { id: 'cap', label: 'Topi Cap' },
  { id: 'beanie', label: 'Beanie' },
  { id: 'fade', label: 'Fade Crop' },
  { id: 'bob', label: 'Bob' },
  { id: 'spiky', label: 'Spiky' },
];

const TOP_OPTIONS: { id: TopStyle; label: string }[] = [
  { id: 'hoodie', label: 'Hoodie' },
  { id: 'varsity', label: 'Varsity' },
  { id: 'bomber', label: 'Bomber' },
  { id: 'tee', label: 'Kaos Grafis' },
];

const BOTTOM_OPTIONS: { id: BottomStyle; label: string }[] = [
  { id: 'cargo', label: 'Cargo' },
  { id: 'jogger', label: 'Jogger' },
  { id: 'shorts', label: 'Shorts' },
];

const SHOE_OPTIONS: { id: ShoeStyle; label: string }[] = [
  { id: 'chunky', label: 'Chunky' },
  { id: 'runner', label: 'Runner' },
  { id: 'hightop', label: 'High-Top' },
];

const ACCESSORY_OPTIONS: { id: AccessoryStyle; label: string }[] = [
  { id: 'none', label: 'Tanpa' },
  { id: 'headphones', label: 'Headphone' },
  { id: 'sunglasses', label: 'Kacamata' },
  { id: 'backpack', label: 'Ransel' },
  { id: 'crossbody', label: 'Sling Bag' },
];

type TabKey = 'style' | 'colors' | 'presets';

export const AvatarStudioModal: React.FC<AvatarStudioModalProps> = ({
  isOpen,
  onClose,
  playerName,
  avatar,
  user,
  authLoading,
  savedPresets,
  totalCheckpoints,
  totalSteps,
  onSignIn,
  onSignOut,
  onSaveProfile,
  onSavePreset,
  onDeletePreset,
}) => {
  const [draftName, setDraftName] = useState(playerName);
  const [draftAvatar, setDraftAvatar] = useState<AvatarConfig>(avatar);
  const [activeTab, setActiveTab] = useState<TabKey>('style');
  const [previewPose, setPreviewPose] = useState<'idle' | 'walk' | Exclude<EmoteId, 'none'>>('idle');
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setDraftName(playerName);
      setDraftAvatar(avatar);
      setSavedNotice(false);
    }
  }, [isOpen, playerName, avatar]);

  if (!isOpen) return null;

  const updateField = <K extends keyof AvatarConfig>(key: K, value: AvatarConfig[K]) => {
    setDraftAvatar((prev) => ({ ...prev, [key]: value }));
  };

  const randomize = () => {
    const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
    setDraftAvatar({
      skinColor: pick(SKIN_SWATCHES),
      hairStyle: pick(HAIR_OPTIONS).id,
      hairColor: pick(FABRIC_SWATCHES),
      topStyle: pick(TOP_OPTIONS).id,
      topColor: pick(FABRIC_SWATCHES),
      topAccent: pick(FABRIC_SWATCHES),
      bottomStyle: pick(BOTTOM_OPTIONS).id,
      bottomColor: pick(['#0F172A', '#1E293B', '#334155', '#57534E', '#1E3A8A']),
      shoeStyle: pick(SHOE_OPTIONS).id,
      shoeColor: pick(FABRIC_SWATCHES),
      accessory: pick(ACCESSORY_OPTIONS).id,
      accessoryColor: pick(FABRIC_SWATCHES),
    });
  };

  const handleApplyAndSave = async () => {
    setSaving(true);
    try {
      await onSaveProfile(draftName, draftAvatar);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    setSavingPreset(true);
    try {
      await onSavePreset(trimmed, draftAvatar);
      setPresetName('');
    } finally {
      setSavingPreset(false);
    }
  };

  const renderSwatchRow = (
    label: string,
    selected: string,
    swatches: string[],
    onPick: (hex: string) => void
  ) => (
    <div>
      <p className="text-xs font-semibold text-slate-600 mb-2">{label}</p>
      <div className="flex flex-wrap gap-2">
        {swatches.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => onPick(hex)}
            style={{ backgroundColor: hex }}
            className={`h-8 w-8 rounded-full border-2 transition-transform ${
              selected.toLowerCase() === hex.toLowerCase()
                ? 'border-blue-600 scale-110 ring-2 ring-blue-300'
                : 'border-slate-300 hover:scale-105'
            }`}
            aria-label={`${label} ${hex}`}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 md:p-6">
      <div className="flex flex-col w-full max-w-5xl h-[88vh] rounded-2xl bg-slate-50 text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="font-display text-lg md:text-xl font-bold text-slate-900">
              Studio Karakter Streetwear 3D
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Racik gaya karakter Anda · {totalSteps.toLocaleString('id-ID')} langkah ·{' '}
              {totalCheckpoints} checkpoint tercapai
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <Cloud className="h-3.5 w-3.5" />
                  Cloud Aktif
                </span>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void onSignIn()}
                className="flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Masuk Google (Cloud Save)</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              aria-label="Tutup Studio"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body Split: Left 3D Preview | Right Controls */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left 3D Preview Stage */}
          <div className="lg:col-span-5 p-4 flex flex-col gap-3 bg-white border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="flex-1 min-h-[260px]">
              <AvatarStudioCanvas avatar={draftAvatar} previewPose={previewPose} />
            </div>

            {/* Live Pose Preview Buttons */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto sw-scroll">
                {(
                  [
                    ['idle', 'Diam'],
                    ['walk', 'Jalan'],
                    ['wave', 'Sapa'],
                    ['dance', 'Joget'],
                    ['peace', 'Foto'],
                  ] as const
                ).map(([poseId, lbl]) => (
                  <button
                    key={poseId}
                    type="button"
                    onClick={() => setPreviewPose(poseId)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      previewPose === poseId
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={randomize}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Acak</span>
              </button>
            </div>
          </div>

          {/* Right Customization Panel */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-slate-50">
            {/* Player Name + Segmented Tabs */}
            <div className="px-5 pt-4 pb-3 bg-white border-b border-slate-200 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor="sw-player-name"
                  className="text-xs font-semibold text-slate-600 whitespace-nowrap"
                >
                  Nama Pemain
                </label>
                <input
                  id="sw-player-name"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={32}
                  placeholder="Nama tampilan di multiplayer"
                  className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
                {(
                  [
                    ['style', 'Model & Aksesori'],
                    ['colors', 'Palet Warna'],
                    ['presets', `Preset (${savedPresets.length + STARTER_PRESETS.length})`],
                  ] as const
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setActiveTab(tabId)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === tabId
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Tab Content */}
            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5 sw-scroll">
              {activeTab === 'style' && (
                <>
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Kepala & Rambut
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {HAIR_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('hairStyle', opt.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            draftAvatar.hairStyle === opt.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Atasan Streetwear
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {TOP_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('topStyle', opt.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            draftAvatar.topStyle === opt.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Bawahan</p>
                    <div className="flex flex-wrap gap-2">
                      {BOTTOM_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('bottomStyle', opt.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            draftAvatar.bottomStyle === opt.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Sneakers</p>
                    <div className="flex flex-wrap gap-2">
                      {SHOE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('shoeStyle', opt.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            draftAvatar.shoeStyle === opt.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Aksesori</p>
                    <div className="flex flex-wrap gap-2">
                      {ACCESSORY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('accessory', opt.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            draftAvatar.accessory === opt.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'colors' && (
                <div className="flex flex-col gap-5">
                  {renderSwatchRow('Warna Kulit', draftAvatar.skinColor, SKIN_SWATCHES, (c) =>
                    updateField('skinColor', c)
                  )}
                  {renderSwatchRow(
                    'Warna Rambut / Topi',
                    draftAvatar.hairColor,
                    FABRIC_SWATCHES,
                    (c) => updateField('hairColor', c)
                  )}
                  {renderSwatchRow('Warna Atasan', draftAvatar.topColor, FABRIC_SWATCHES, (c) =>
                    updateField('topColor', c)
                  )}
                  {renderSwatchRow('Aksen Atasan', draftAvatar.topAccent, FABRIC_SWATCHES, (c) =>
                    updateField('topAccent', c)
                  )}
                  {renderSwatchRow(
                    'Warna Bawahan',
                    draftAvatar.bottomColor,
                    FABRIC_SWATCHES,
                    (c) => updateField('bottomColor', c)
                  )}
                  {renderSwatchRow('Warna Sneakers', draftAvatar.shoeColor, FABRIC_SWATCHES, (c) =>
                    updateField('shoeColor', c)
                  )}
                  {renderSwatchRow(
                    'Warna Aksesori',
                    draftAvatar.accessoryColor,
                    FABRIC_SWATCHES,
                    (c) => updateField('accessoryColor', c)
                  )}
                </div>
              )}

              {activeTab === 'presets' && (
                <div className="flex flex-col gap-5">
                  <form onSubmit={handleCreatePreset} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      maxLength={32}
                      placeholder="Nama preset kostum baru (mis. Tokyo Drip)..."
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingPreset || !presetName.trim()}
                      className="flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{savingPreset ? 'Menyimpan...' : 'Simpan Preset'}</span>
                    </button>
                  </form>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Preset Tersimpan ({user ? 'Cloud Firebase' : 'Lokal Browser'})
                    </p>
                    {savedPresets.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Belum ada preset tersimpan. Beri nama kostum di atas lalu klik Simpan Preset.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {savedPresets.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5"
                          >
                            <button
                              type="button"
                              onClick={() => setDraftAvatar(p.avatar)}
                              className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                            >
                              <span
                                className="h-6 w-6 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: p.avatar.topColor }}
                              />
                              <span className="text-xs font-semibold text-slate-800 truncate">
                                {p.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeletePreset(p.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                              aria-label={`Hapus preset ${p.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">
                      Koleksi Bawaan Streetwear
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {STARTER_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setDraftAvatar(p.avatar)}
                          className="flex items-center gap-2.5 rounded-xl bg-white border border-slate-200 hover:border-blue-500 px-3.5 py-2.5 text-left transition-colors"
                        >
                          <span
                            className="h-6 w-6 rounded-full border border-slate-300 shrink-0"
                            style={{ backgroundColor: p.avatar.topColor }}
                          />
                          <span className="text-xs font-semibold text-slate-800 truncate">
                            {p.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Save Bar */}
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-white border-t border-slate-200">
              <span className="text-xs text-slate-500">
                {savedNotice
                  ? 'Karakter diperbarui dan disinkronkan ke room.'
                  : user
                  ? 'Perubahan otomatis tersimpan ke cloud akun Google Anda.'
                  : 'Tersimpan lokal di browser. Masuk Google untuk sinkronisasi cloud.'}
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleApplyAndSave()}
                className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {savedNotice ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                <span>{saving ? 'Menyimpan...' : savedNotice ? 'Tersimpan' : 'Pakai Karakter'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
