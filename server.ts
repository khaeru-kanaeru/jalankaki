import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteId,
  PlayerState,
  RoomMission,
  RoomSnapshot,
  WsClientMessage,
  WsServerMessage,
} from './src/types/game.js';
import { DEFAULT_AVATAR_CONFIG } from './src/types/game.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const EARTH_RADIUS_M = 6371000;
const CHECKPOINT_CAPTURE_RADIUS_M = 45;
const MAX_CHAT_HISTORY = 50;

interface ServerRoom {
  roomCode: string;
  isPrivate: boolean;
  players: Map<string, { ws: WebSocket; state: PlayerState }>;
  messages: ChatMessage[];
  mission: RoomMission | null;
}

const rooms = new Map<string, ServerRoom>();

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sanitizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return cleaned.length >= 3 ? cleaned : 'PUBLIC';
}

function sanitizeText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, maxLen);
  return trimmed || fallback;
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeAvatar(raw: Partial<AvatarConfig> | undefined): AvatarConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AVATAR_CONFIG };
  const hex = (v: unknown, fb: string) =>
    typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fb;
  return {
    skinColor: hex(raw.skinColor, DEFAULT_AVATAR_CONFIG.skinColor),
    hairStyle: ['fade', 'beanie', 'cap', 'bob', 'spiky'].includes(String(raw.hairStyle))
      ? (raw.hairStyle as AvatarConfig['hairStyle'])
      : DEFAULT_AVATAR_CONFIG.hairStyle,
    hairColor: hex(raw.hairColor, DEFAULT_AVATAR_CONFIG.hairColor),
    topStyle: ['hoodie', 'varsity', 'bomber', 'tee'].includes(String(raw.topStyle))
      ? (raw.topStyle as AvatarConfig['topStyle'])
      : DEFAULT_AVATAR_CONFIG.topStyle,
    topColor: hex(raw.topColor, DEFAULT_AVATAR_CONFIG.topColor),
    topAccent: hex(raw.topAccent, DEFAULT_AVATAR_CONFIG.topAccent),
    bottomStyle: ['cargo', 'jogger', 'shorts'].includes(String(raw.bottomStyle))
      ? (raw.bottomStyle as AvatarConfig['bottomStyle'])
      : DEFAULT_AVATAR_CONFIG.bottomStyle,
    bottomColor: hex(raw.bottomColor, DEFAULT_AVATAR_CONFIG.bottomColor),
    shoeStyle: ['chunky', 'runner', 'hightop'].includes(String(raw.shoeStyle))
      ? (raw.shoeStyle as AvatarConfig['shoeStyle'])
      : DEFAULT_AVATAR_CONFIG.shoeStyle,
    shoeColor: hex(raw.shoeColor, DEFAULT_AVATAR_CONFIG.shoeColor),
    accessory: ['none', 'sunglasses', 'headphones', 'backpack', 'crossbody'].includes(
      String(raw.accessory)
    )
      ? (raw.accessory as AvatarConfig['accessory'])
      : DEFAULT_AVATAR_CONFIG.accessory,
    accessoryColor: hex(raw.accessoryColor, DEFAULT_AVATAR_CONFIG.accessoryColor),
  };
}

function getOrCreateRoom(roomCode: string, isPrivate: boolean): ServerRoom {
  let room = rooms.get(roomCode);
  if (!room) {
    room = {
      roomCode,
      isPrivate: roomCode !== 'PUBLIC' && isPrivate,
      players: new Map(),
      messages: [
        {
          id: `sys-${Date.now()}`,
          senderId: 'system',
          senderName: 'StreetWalk 3D',
          text:
            roomCode === 'PUBLIC'
              ? 'Selamat datang di Lobi Publik! Gunakan WASD untuk berjalan dan jelajahi dunia bersama.'
              : `Room privat ${roomCode} aktif. Bagikan kode ini ke teman untuk jalan bareng!`,
          timestamp: Date.now(),
          system: true,
        },
      ],
      mission: null,
    };
    rooms.set(roomCode, room);
  }
  return room;
}

function toSnapshot(room: ServerRoom): RoomSnapshot {
  return {
    roomCode: room.roomCode,
    isPrivate: room.isPrivate,
    players: Array.from(room.players.values()).map((entry) => entry.state),
    messages: room.messages,
    mission: room.mission,
  };
}

function sendJson(ws: WebSocket, payload: WsServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room: ServerRoom, payload: WsServerMessage, excludePlayerId?: string) {
  const serialized = JSON.stringify(payload);
  for (const [pid, entry] of room.players.entries()) {
    if (excludePlayerId && pid === excludePlayerId) continue;
    if (entry.ws.readyState === WebSocket.OPEN) {
      entry.ws.send(serialized);
    }
  }
}

function pushChat(room: ServerRoom, msg: ChatMessage) {
  room.messages.push(msg);
  if (room.messages.length > MAX_CHAT_HISTORY) {
    room.messages.splice(0, room.messages.length - MAX_CHAT_HISTORY);
  }
  broadcast(room, { type: 'chat:message', message: msg });
}

function checkMissionProximity(room: ServerRoom, player: PlayerState) {
  if (!room.mission || room.mission.status !== 'active') return;
  let updated = false;
  let lastTitle = '';

  for (const cp of room.mission.checkpoints) {
    if (cp.capturedBy) continue;
    const dist = haversineMeters(player.lat, player.lng, cp.lat, cp.lng);
    if (dist <= CHECKPOINT_CAPTURE_RADIUS_M) {
      cp.capturedBy = player.id;
      cp.capturedByName = player.name;
      cp.capturedAt = Date.now();
      room.mission.teamScore += cp.points;
      updated = true;
      lastTitle = cp.title;
    }
  }

  if (updated) {
    const allDone = room.mission.checkpoints.every((c) => Boolean(c.capturedBy));
    if (allDone) {
      room.mission.status = 'completed';
      room.mission.completedAt = Date.now();
    }
    const announcement = allDone
      ? `Misi selesai! ${player.name} menaklukkan ${lastTitle}. Total skor tim: ${room.mission.teamScore} poin!`
      : `${player.name} mencapai ${lastTitle} (+100 poin)!`;

    pushChat(room, {
      id: `sys-cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: 'system',
      senderName: 'Misi',
      text: announcement,
      timestamp: Date.now(),
      system: true,
    });

    broadcast(room, {
      type: 'mission:updated',
      mission: room.mission,
      announcement,
    });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    let totalPlayers = 0;
    for (const r of rooms.values()) totalPlayers += r.players.size;
    res.json({
      status: 'ok',
      rooms: rooms.size,
      players: totalPlayers,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const playerId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    let currentRoom: ServerRoom | null = null;

    const leaveCurrentRoom = () => {
      if (!currentRoom) return;
      const existingEntry = currentRoom.players.get(playerId);
      currentRoom.players.delete(playerId);
      if (existingEntry) {
        broadcast(currentRoom, { type: 'player:left', playerId });
        pushChat(currentRoom, {
          id: `sys-left-${Date.now()}-${playerId}`,
          senderId: 'system',
          senderName: 'Room',
          text: `${existingEntry.state.name} keluar dari room.`,
          timestamp: Date.now(),
          system: true,
        });
      }
      if (currentRoom.players.size === 0 && currentRoom.roomCode !== 'PUBLIC') {
        rooms.delete(currentRoom.roomCode);
      }
      currentRoom = null;
    };

    ws.on('message', (raw) => {
      let msg: WsClientMessage;
      try {
        msg = JSON.parse(String(raw)) as WsClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:join') {
        const nextCode = sanitizeRoomCode(msg.roomCode || 'PUBLIC');
        const nextPrivate = Boolean(msg.isPrivate) && nextCode !== 'PUBLIC';

        if (currentRoom && currentRoom.roomCode !== nextCode) {
          leaveCurrentRoom();
        }

        const room = getOrCreateRoom(nextCode, nextPrivate);
        const alreadyIn = room.players.has(playerId);
        const state: PlayerState = {
          id: playerId,
          name: sanitizeText(msg.player?.name, 28, 'Penjelajah'),
          lat: clampNum(msg.player?.lat, -85, 85, 0),
          lng: clampNum(msg.player?.lng, -180, 180, 0),
          heading: clampNum(msg.player?.heading, -360, 720, 0),
          pitch: clampNum(msg.player?.pitch, -90, 90, 0),
          isMoving: false,
          isSprinting: false,
          emote: 'none',
          emoteTs: 0,
          avatar: sanitizeAvatar(msg.player?.avatar),
          locationLabel: sanitizeText(msg.player?.locationLabel, 64, 'Menjelajah'),
          lastActive: Date.now(),
        };

        room.players.set(playerId, { ws, state });
        currentRoom = room;

        sendJson(ws, {
          type: 'welcome',
          playerId,
          snapshot: toSnapshot(room),
        });

        if (!alreadyIn) {
          broadcast(room, { type: 'player:joined', player: state }, playerId);
          pushChat(room, {
            id: `sys-join-${Date.now()}-${playerId}`,
            senderId: 'system',
            senderName: 'Room',
            text: `${state.name} bergabung ke room.`,
            timestamp: Date.now(),
            system: true,
          });
        } else {
          broadcast(room, { type: 'player:updated', player: state }, playerId);
        }
        return;
      }

      if (!currentRoom) return;
      const entry = currentRoom.players.get(playerId);
      if (!entry) return;

      if (msg.type === 'player:move') {
        entry.state.lat = clampNum(msg.lat, -85, 85, entry.state.lat);
        entry.state.lng = clampNum(msg.lng, -180, 180, entry.state.lng);
        entry.state.heading = clampNum(msg.heading, -360, 720, entry.state.heading);
        entry.state.pitch = clampNum(msg.pitch, -90, 90, entry.state.pitch);
        entry.state.isMoving = Boolean(msg.isMoving);
        entry.state.isSprinting = Boolean(msg.isSprinting);
        entry.state.locationLabel = sanitizeText(
          msg.locationLabel,
          64,
          entry.state.locationLabel
        );
        entry.state.lastActive = Date.now();
        broadcast(currentRoom, { type: 'player:updated', player: entry.state }, playerId);
        checkMissionProximity(currentRoom, entry.state);
        return;
      }

      if (msg.type === 'player:avatar') {
        entry.state.name = sanitizeText(msg.name, 28, entry.state.name);
        entry.state.avatar = sanitizeAvatar(msg.avatar);
        entry.state.lastActive = Date.now();
        broadcast(currentRoom, { type: 'player:updated', player: entry.state });
        return;
      }

      if (msg.type === 'player:emote') {
        const validEmotes: EmoteId[] = ['none', 'wave', 'dance', 'jump', 'peace', 'clap'];
        const nextEmote = validEmotes.includes(msg.emote) ? msg.emote : 'none';
        entry.state.emote = nextEmote;
        entry.state.emoteTs = Date.now();
        entry.state.lastActive = Date.now();
        broadcast(currentRoom, { type: 'player:updated', player: entry.state });
        return;
      }

      if (msg.type === 'chat:send') {
        const text = sanitizeText(msg.text, 180);
        if (!text) return;
        pushChat(currentRoom, {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          senderId: playerId,
          senderName: entry.state.name,
          text,
          timestamp: Date.now(),
        });
        return;
      }

      if (msg.type === 'mission:start') {
        const rawCps = Array.isArray(msg.checkpoints) ? msg.checkpoints.slice(0, 5) : [];
        if (rawCps.length === 0) return;

        const mission: RoomMission = {
          id: `mission_${Date.now().toString(36)}`,
          status: 'active',
          startedBy: entry.state.name,
          startedAt: Date.now(),
          completedAt: null,
          teamScore: 0,
          checkpoints: rawCps.map((cp, idx) => ({
            id: `cp_${idx + 1}_${Date.now().toString(36)}`,
            index: idx + 1,
            title: sanitizeText(cp.title, 48, `Checkpoint #${idx + 1}`),
            lat: clampNum(cp.lat, -85, 85, entry.state.lat),
            lng: clampNum(cp.lng, -180, 180, entry.state.lng),
            capturedBy: null,
            capturedByName: null,
            capturedAt: null,
            points: 100,
          })),
        };

        currentRoom.mission = mission;
        const announcement = `${entry.state.name} memulai Misi Checkpoint (${mission.checkpoints.length} titik)! Ikuti penanda oranye di jalan.`;
        pushChat(currentRoom, {
          id: `sys-mstart-${Date.now()}`,
          senderId: 'system',
          senderName: 'Misi',
          text: announcement,
          timestamp: Date.now(),
          system: true,
        });
        broadcast(currentRoom, {
          type: 'mission:updated',
          mission,
          announcement,
        });
        return;
      }

      if (msg.type === 'mission:claim') {
        if (!currentRoom.mission || currentRoom.mission.status !== 'active') return;
        const target = currentRoom.mission.checkpoints.find((c) => c.id === msg.checkpointId);
        if (!target || target.capturedBy) return;
        const dist = haversineMeters(entry.state.lat, entry.state.lng, target.lat, target.lng);
        if (dist <= CHECKPOINT_CAPTURE_RADIUS_M + 10) {
          checkMissionProximity(currentRoom, entry.state);
        }
        return;
      }

      if (msg.type === 'mission:stop') {
        if (!currentRoom.mission) return;
        currentRoom.mission = null;
        broadcast(currentRoom, {
          type: 'mission:updated',
          mission: null,
          announcement: `${entry.state.name} menghentikan misi aktif.`,
        });
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`StreetWalk 3D server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
