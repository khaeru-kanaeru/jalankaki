export type HairStyle = 'fade' | 'beanie' | 'cap' | 'bob' | 'spiky';
export type TopStyle = 'hoodie' | 'varsity' | 'bomber' | 'tee';
export type BottomStyle = 'cargo' | 'jogger' | 'shorts';
export type ShoeStyle = 'chunky' | 'runner' | 'hightop';
export type AccessoryStyle = 'none' | 'sunglasses' | 'headphones' | 'backpack' | 'crossbody';

export type EmoteId = 'none' | 'wave' | 'dance' | 'jump' | 'peace' | 'clap';
export type GraphicsQuality = 'ultra-light' | 'balanced' | 'high';
export type CameraMode = 'third-person' | 'first-person';

export interface AvatarConfig {
  skinColor: string;
  hairStyle: HairStyle;
  hairColor: string;
  topStyle: TopStyle;
  topColor: string;
  topAccent: string;
  bottomStyle: BottomStyle;
  bottomColor: string;
  shoeStyle: ShoeStyle;
  shoeColor: string;
  accessory: AccessoryStyle;
  accessoryColor: string;
}

export interface AvatarPreset {
  id: string;
  name: string;
  avatar: AvatarConfig;
  updatedAt?: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface StreetViewLinkInfo {
  heading: number;
  pano: string;
  description: string;
}

export interface PlayerState {
  id: string;
  name: string;
  lat: number;
  lng: number;
  heading: number;
  pitch: number;
  isMoving: boolean;
  isSprinting: boolean;
  emote: EmoteId;
  emoteTs: number;
  avatar: AvatarConfig;
  locationLabel: string;
  lastActive: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface MissionCheckpoint {
  id: string;
  index: number;
  title: string;
  lat: number;
  lng: number;
  capturedBy: string | null;
  capturedByName: string | null;
  capturedAt: number | null;
  points: number;
}

export interface RoomMission {
  id: string;
  status: 'active' | 'completed';
  startedBy: string;
  startedAt: number;
  completedAt: number | null;
  teamScore: number;
  checkpoints: MissionCheckpoint[];
}

export interface RoomSnapshot {
  roomCode: string;
  isPrivate: boolean;
  players: PlayerState[];
  messages: ChatMessage[];
  mission: RoomMission | null;
}

export interface UserCloudProfile {
  uid: string;
  displayName: string;
  avatar: AvatarConfig;
  totalCheckpoints: number;
  totalSteps: number;
  visitedCount: number;
}

export interface IconicDestination {
  id: string;
  label: string;
  region: string;
  query: string;
}

export const ICONIC_DESTINATIONS: IconicDestination[] = [
  { id: 'bundaran-hi', label: 'Bundaran HI', region: 'Jakarta', query: 'Bundaran HI, Jakarta, Indonesia' },
  { id: 'malioboro', label: 'Malioboro', region: 'Yogyakarta', query: 'Jalan Malioboro, Yogyakarta, Indonesia' },
  { id: 'kuta-bali', label: 'Pantai Kuta', region: 'Bali', query: 'Jalan Pantai Kuta, Bali, Indonesia' },
  { id: 'shibuya', label: 'Shibuya Crossing', region: 'Tokyo', query: 'Shibuya Crossing, Tokyo, Japan' },
  { id: 'marina-bay', label: 'Marina Bay', region: 'Singapura', query: 'Marina Bay Promenade, Singapore' },
  { id: 'champs-elysees', label: 'Champs-Élysées', region: 'Paris', query: 'Avenue des Champs-Élysées, Paris, France' },
  { id: 'times-square', label: 'Times Square', region: 'New York', query: 'Times Square, New York, USA' },
  { id: 'colosseum', label: 'Colosseum', region: 'Roma', query: 'Colosseum, Rome, Italy' },
];

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  skinColor: '#E5B899',
  hairStyle: 'cap',
  hairColor: '#1E293B',
  topStyle: 'hoodie',
  topColor: '#2563EB',
  topAccent: '#F97316',
  bottomStyle: 'cargo',
  bottomColor: '#1E293B',
  shoeStyle: 'chunky',
  shoeColor: '#F8FAFC',
  accessory: 'headphones',
  accessoryColor: '#F97316',
};

export const STARTER_PRESETS: AvatarPreset[] = [
  {
    id: 'starter-cobalt',
    name: 'Jakarta Street',
    avatar: { ...DEFAULT_AVATAR_CONFIG },
  },
  {
    id: 'starter-shibuya',
    name: 'Shibuya Varsity',
    avatar: {
      skinColor: '#F0C8A8',
      hairStyle: 'beanie',
      hairColor: '#0F172A',
      topStyle: 'varsity',
      topColor: '#0F766E',
      topAccent: '#FDE68A',
      bottomStyle: 'jogger',
      bottomColor: '#334155',
      shoeStyle: 'hightop',
      shoeColor: '#F97316',
      accessory: 'sunglasses',
      accessoryColor: '#0F172A',
    },
  },
  {
    id: 'starter-urban',
    name: 'Urban Runner',
    avatar: {
      skinColor: '#C68C63',
      hairStyle: 'fade',
      hairColor: '#1C1917',
      topStyle: 'bomber',
      topColor: '#EA580C',
      topAccent: '#F8FAFC',
      bottomStyle: 'shorts',
      bottomColor: '#0F172A',
      shoeStyle: 'runner',
      shoeColor: '#10B981',
      accessory: 'crossbody',
      accessoryColor: '#1E293B',
    },
  },
  {
    id: 'starter-studio',
    name: 'Daylight Tee',
    avatar: {
      skinColor: '#F4D1B8',
      hairStyle: 'bob',
      hairColor: '#3B2F2F',
      topStyle: 'tee',
      topColor: '#F8FAFC',
      topAccent: '#2563EB',
      bottomStyle: 'cargo',
      bottomColor: '#57534E',
      shoeStyle: 'chunky',
      shoeColor: '#2563EB',
      accessory: 'backpack',
      accessoryColor: '#F97316',
    },
  },
];

export const EMOTE_CATALOG: { id: Exclude<EmoteId, 'none'>; label: string; keyHint: string }[] = [
  { id: 'wave', label: 'Sapa', keyHint: '1' },
  { id: 'dance', label: 'Joget', keyHint: '2' },
  { id: 'jump', label: 'Lompat', keyHint: '3' },
  { id: 'peace', label: 'Pose Foto', keyHint: '4' },
  { id: 'clap', label: 'Tepuk', keyHint: '5' },
];

export type WsClientMessage =
  | {
      type: 'room:join';
      roomCode: string;
      isPrivate?: boolean;
      player: {
        name: string;
        lat: number;
        lng: number;
        heading: number;
        pitch: number;
        avatar: AvatarConfig;
        locationLabel: string;
      };
    }
  | {
      type: 'player:move';
      lat: number;
      lng: number;
      heading: number;
      pitch: number;
      isMoving: boolean;
      isSprinting: boolean;
      locationLabel: string;
    }
  | {
      type: 'player:avatar';
      name: string;
      avatar: AvatarConfig;
    }
  | {
      type: 'player:emote';
      emote: EmoteId;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'mission:start';
      checkpoints: Array<{
        title: string;
        lat: number;
        lng: number;
      }>;
    }
  | {
      type: 'mission:claim';
      checkpointId: string;
    }
  | {
      type: 'mission:stop';
    };

export type WsServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      snapshot: RoomSnapshot;
    }
  | {
      type: 'room:snapshot';
      snapshot: RoomSnapshot;
    }
  | {
      type: 'player:joined';
      player: PlayerState;
    }
  | {
      type: 'player:left';
      playerId: string;
    }
  | {
      type: 'player:updated';
      player: PlayerState;
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'mission:updated';
      mission: RoomMission | null;
      announcement?: string;
    }
  | {
      type: 'error';
      message: string;
    };
