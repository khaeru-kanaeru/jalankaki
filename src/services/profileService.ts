import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AccessoryStyle,
  AvatarConfig,
  AvatarPreset,
  BottomStyle,
  DEFAULT_AVATAR_CONFIG,
  HairStyle,
  ShoeStyle,
  TopStyle,
  UserCloudProfile,
} from '../types/game';

const LOCAL_AVATAR_KEY = 'streetwalk3d_avatar_v1';
const LOCAL_NAME_KEY = 'streetwalk3d_name_v1';
const LOCAL_PRESETS_KEY = 'streetwalk3d_presets_v1';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^[a-zA-Z0-9_\-]+$/;

const HAIR_STYLES: HairStyle[] = ['fade', 'beanie', 'cap', 'bob', 'spiky'];
const TOP_STYLES: TopStyle[] = ['hoodie', 'varsity', 'bomber', 'tee'];
const BOTTOM_STYLES: BottomStyle[] = ['cargo', 'jogger', 'shorts'];
const SHOE_STYLES: ShoeStyle[] = ['chunky', 'runner', 'hightop'];
const ACCESSORY_STYLES: AccessoryStyle[] = [
  'none',
  'sunglasses',
  'headphones',
  'backpack',
  'crossbody',
];

function safeHex(val: unknown, fallback: string): string {
  return typeof val === 'string' && HEX_RE.test(val) ? val : fallback;
}

export function sanitizeAvatarConfig(input: Partial<AvatarConfig> | undefined): AvatarConfig {
  const src = input || {};
  return {
    skinColor: safeHex(src.skinColor, DEFAULT_AVATAR_CONFIG.skinColor),
    hairStyle: HAIR_STYLES.includes(src.hairStyle as HairStyle)
      ? (src.hairStyle as HairStyle)
      : DEFAULT_AVATAR_CONFIG.hairStyle,
    hairColor: safeHex(src.hairColor, DEFAULT_AVATAR_CONFIG.hairColor),
    topStyle: TOP_STYLES.includes(src.topStyle as TopStyle)
      ? (src.topStyle as TopStyle)
      : DEFAULT_AVATAR_CONFIG.topStyle,
    topColor: safeHex(src.topColor, DEFAULT_AVATAR_CONFIG.topColor),
    topAccent: safeHex(src.topAccent, DEFAULT_AVATAR_CONFIG.topAccent),
    bottomStyle: BOTTOM_STYLES.includes(src.bottomStyle as BottomStyle)
      ? (src.bottomStyle as BottomStyle)
      : DEFAULT_AVATAR_CONFIG.bottomStyle,
    bottomColor: safeHex(src.bottomColor, DEFAULT_AVATAR_CONFIG.bottomColor),
    shoeStyle: SHOE_STYLES.includes(src.shoeStyle as ShoeStyle)
      ? (src.shoeStyle as ShoeStyle)
      : DEFAULT_AVATAR_CONFIG.shoeStyle,
    shoeColor: safeHex(src.shoeColor, DEFAULT_AVATAR_CONFIG.shoeColor),
    accessory: ACCESSORY_STYLES.includes(src.accessory as AccessoryStyle)
      ? (src.accessory as AccessoryStyle)
      : DEFAULT_AVATAR_CONFIG.accessory,
    accessoryColor: safeHex(src.accessoryColor, DEFAULT_AVATAR_CONFIG.accessoryColor),
  };
}

export function sanitizeDisplayName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, ' ').slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'Penjelajah';
}

export function loadLocalAvatar(): AvatarConfig {
  try {
    const raw = localStorage.getItem(LOCAL_AVATAR_KEY);
    if (!raw) return { ...DEFAULT_AVATAR_CONFIG };
    return sanitizeAvatarConfig(JSON.parse(raw) as Partial<AvatarConfig>);
  } catch {
    return { ...DEFAULT_AVATAR_CONFIG };
  }
}

export function saveLocalAvatar(avatar: AvatarConfig) {
  try {
    localStorage.setItem(LOCAL_AVATAR_KEY, JSON.stringify(sanitizeAvatarConfig(avatar)));
  } catch {
    // ignore storage quota
  }
}

export function loadLocalName(): string {
  try {
    const stored = localStorage.getItem(LOCAL_NAME_KEY);
    if (stored && stored.trim().length > 0) return sanitizeDisplayName(stored);
  } catch {
    // ignore
  }
  const suffix = Math.floor(100 + Math.random() * 899);
  const generated = `Explorer${suffix}`;
  saveLocalName(generated);
  return generated;
}

export function saveLocalName(name: string) {
  try {
    localStorage.setItem(LOCAL_NAME_KEY, sanitizeDisplayName(name));
  } catch {
    // ignore
  }
}

export function loadLocalPresets(): AvatarPreset[] {
  try {
    const raw = localStorage.getItem(LOCAL_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 12).map((item) => ({
      id: typeof item.id === 'string' && ID_RE.test(item.id) ? item.id : `preset-${Date.now()}`,
      name: sanitizeDisplayName(String(item.name || 'Kostum')),
      avatar: sanitizeAvatarConfig(item.avatar),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
    }));
  } catch {
    return [];
  }
}

export function saveLocalPresets(presets: AvatarPreset[]) {
  try {
    localStorage.setItem(LOCAL_PRESETS_KEY, JSON.stringify(presets.slice(0, 12)));
  } catch {
    // ignore
  }
}

export async function loadOrCreateCloudProfile(
  uid: string,
  fallbackName: string,
  fallbackAvatar: AvatarConfig
): Promise<UserCloudProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: sanitizeDisplayName(String(data.displayName || fallbackName)),
        avatar: sanitizeAvatarConfig(data.avatar as Partial<AvatarConfig>),
        totalCheckpoints: Math.max(0, Math.floor(Number(data.totalCheckpoints || 0))),
        totalSteps: Math.max(0, Math.floor(Number(data.totalSteps || 0))),
        visitedCount: Math.max(0, Math.floor(Number(data.visitedCount || 1))),
      };
    }

    const cleanName = sanitizeDisplayName(fallbackName);
    const cleanAvatar = sanitizeAvatarConfig(fallbackAvatar);
    await setDoc(ref, {
      uid,
      displayName: cleanName,
      avatar: cleanAvatar,
      totalCheckpoints: 0,
      totalSteps: 0,
      visitedCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid,
      displayName: cleanName,
      avatar: cleanAvatar,
      totalCheckpoints: 0,
      totalSteps: 0,
      visitedCount: 1,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudProfileAvatar(
  uid: string,
  displayName: string,
  avatar: AvatarConfig
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      displayName: sanitizeDisplayName(displayName),
      avatar: sanitizeAvatarConfig(avatar),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudProfileStats(
  uid: string,
  stats: { totalCheckpoints: number; totalSteps: number; visitedCount: number }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      totalCheckpoints: Math.min(1000000, Math.max(0, Math.floor(stats.totalCheckpoints))),
      totalSteps: Math.min(100000000, Math.max(0, Math.floor(stats.totalSteps))),
      visitedCount: Math.min(100000, Math.max(0, Math.floor(stats.visitedCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listCloudPresets(uid: string): Promise<AvatarPreset[]> {
  const path = `users/${uid}/presets`;
  try {
    const q = query(
      collection(db, 'users', uid, 'presets'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: sanitizeDisplayName(String(data.name || 'Kostum')),
        avatar: sanitizeAvatarConfig(data.avatar as Partial<AvatarConfig>),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudPreset(
  uid: string,
  name: string,
  avatar: AvatarConfig
): Promise<AvatarPreset> {
  const presetId = `outfit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/presets/${presetId}`;
  const cleanName = sanitizeDisplayName(name);
  const cleanAvatar = sanitizeAvatarConfig(avatar);
  try {
    await setDoc(doc(db, 'users', uid, 'presets', presetId), {
      id: presetId,
      ownerId: uid,
      name: cleanName,
      avatar: cleanAvatar,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: presetId,
      name: cleanName,
      avatar: cleanAvatar,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudPreset(uid: string, presetId: string): Promise<void> {
  if (!ID_RE.test(presetId)) return;
  const path = `users/${uid}/presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
