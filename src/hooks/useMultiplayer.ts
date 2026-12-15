import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AvatarConfig,
  ChatMessage,
  EmoteId,
  PlayerState,
  RoomMission,
  WsClientMessage,
  WsServerMessage,
} from '../types/game';
import { soundEngine } from '../utils/sound';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

interface UseMultiplayerOptions {
  initialRoomCode: string;
  playerName: string;
  avatar: AvatarConfig;
  initialLat: number;
  initialLng: number;
  initialLocationLabel: string;
  onAnnouncement?: (text: string) => void;
  onCheckpointCaptured?: () => void;
}

export function useMultiplayer({
  initialRoomCode,
  playerName,
  avatar,
  initialLat,
  initialLng,
  initialLocationLabel,
  onAnnouncement,
  onCheckpointCaptured,
}: UseMultiplayerOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string>(initialRoomCode);
  const [isPrivate, setIsPrivate] = useState<boolean>(initialRoomCode !== 'PUBLIC');
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mission, setMission] = useState<RoomMission | null>(null);
  const [recentChatsBySender, setRecentChatsBySender] = useState<
    Record<string, { text: string; ts: number }>
  >({});

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const lastMoveSentRef = useRef(0);

  const stateRef = useRef({
    roomCode,
    isPrivate,
    playerName,
    avatar,
    lat: initialLat,
    lng: initialLng,
    heading: 0,
    pitch: 0,
    locationLabel: initialLocationLabel,
    onAnnouncement,
    onCheckpointCaptured,
  });

  stateRef.current.roomCode = roomCode;
  stateRef.current.isPrivate = isPrivate;
  stateRef.current.playerName = playerName;
  stateRef.current.avatar = avatar;
  stateRef.current.onAnnouncement = onAnnouncement;
  stateRef.current.onCheckpointCaptured = onCheckpointCaptured;

  const sendRaw = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const customWsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
      const url = customWsUrl || `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setStatus('connected');
        const cur = stateRef.current;
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode: cur.roomCode,
            isPrivate: cur.isPrivate,
            player: {
              name: cur.playerName,
              lat: cur.lat,
              lng: cur.lng,
              heading: cur.heading,
              pitch: cur.pitch,
              avatar: cur.avatar,
              locationLabel: cur.locationLabel,
            },
          } satisfies WsClientMessage)
        );
      };

      ws.onmessage = (evt) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(String(evt.data)) as WsServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          setPlayerId(msg.playerId);
          setRoomCode(msg.snapshot.roomCode);
          setIsPrivate(msg.snapshot.isPrivate);
          setPlayers(msg.snapshot.players);
          setMessages(msg.snapshot.messages);
          setMission(msg.snapshot.mission);
        } else if (msg.type === 'room:snapshot') {
          setRoomCode(msg.snapshot.roomCode);
          setIsPrivate(msg.snapshot.isPrivate);
          setPlayers(msg.snapshot.players);
          setMessages(msg.snapshot.messages);
          setMission(msg.snapshot.mission);
        } else if (msg.type === 'player:joined') {
          setPlayers((prev) => {
            if (prev.some((p) => p.id === msg.player.id)) {
              return prev.map((p) => (p.id === msg.player.id ? msg.player : p));
            }
            return [...prev, msg.player];
          });
        } else if (msg.type === 'player:updated') {
          setPlayers((prev) => {
            const exists = prev.some((p) => p.id === msg.player.id);
            if (!exists) return [...prev, msg.player];
            return prev.map((p) => (p.id === msg.player.id ? msg.player : p));
          });
        } else if (msg.type === 'player:left') {
          setPlayers((prev) => prev.filter((p) => p.id !== msg.playerId));
        } else if (msg.type === 'chat:message') {
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            const next = [...prev, msg.message];
            return next.length > 60 ? next.slice(next.length - 60) : next;
          });
          if (!msg.message.system) {
            soundEngine.playChatPop();
            setRecentChatsBySender((prev) => ({
              ...prev,
              [msg.message.senderId]: {
                text: msg.message.text,
                ts: msg.message.timestamp,
              },
            }));
          }
        } else if (msg.type === 'mission:updated') {
          setMission(msg.mission);
          if (msg.announcement) {
            stateRef.current.onAnnouncement?.(msg.announcement);
            if (msg.announcement.includes('+100 poin') || msg.announcement.includes('Misi selesai')) {
              soundEngine.playCheckpoint();
              stateRef.current.onCheckpointCaptured?.();
            }
          }
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setStatus('reconnecting');
        const delay = Math.min(8000, 1000 * Math.pow(1.6, attemptRef.current));
        attemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // handled by onclose
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  const joinRoom = useCallback(
    (code: string, makePrivate = false) => {
      const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PUBLIC';
      const priv = makePrivate && normalized !== 'PUBLIC';
      setRoomCode(normalized);
      setIsPrivate(priv);
      stateRef.current.roomCode = normalized;
      stateRef.current.isPrivate = priv;

      sendRaw({
        type: 'room:join',
        roomCode: normalized,
        isPrivate: priv,
        player: {
          name: stateRef.current.playerName,
          lat: stateRef.current.lat,
          lng: stateRef.current.lng,
          heading: stateRef.current.heading,
          pitch: stateRef.current.pitch,
          avatar: stateRef.current.avatar,
          locationLabel: stateRef.current.locationLabel,
        },
      });
    },
    [sendRaw]
  );

  const createPrivateRoom = useCallback(() => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'SW';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    joinRoom(code, true);
    return code;
  }, [joinRoom]);

  const sendMove = useCallback(
    (
      lat: number,
      lng: number,
      heading: number,
      pitch: number,
      isMoving: boolean,
      isSprinting: boolean,
      locationLabel: string,
      force = false
    ) => {
      stateRef.current.lat = lat;
      stateRef.current.lng = lng;
      stateRef.current.heading = heading;
      stateRef.current.pitch = pitch;
      stateRef.current.locationLabel = locationLabel;

      const now = performance.now();
      if (!force && now - lastMoveSentRef.current < 120) return;
      lastMoveSentRef.current = now;

      sendRaw({
        type: 'player:move',
        lat,
        lng,
        heading,
        pitch,
        isMoving,
        isSprinting,
        locationLabel,
      });
    },
    [sendRaw]
  );

  const sendAvatarUpdate = useCallback(
    (name: string, nextAvatar: AvatarConfig) => {
      stateRef.current.playerName = name;
      stateRef.current.avatar = nextAvatar;
      sendRaw({
        type: 'player:avatar',
        name,
        avatar: nextAvatar,
      });
    },
    [sendRaw]
  );

  const sendEmote = useCallback(
    (emote: EmoteId) => {
      sendRaw({ type: 'player:emote', emote });
    },
    [sendRaw]
  );

  const sendChat = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      sendRaw({ type: 'chat:send', text: cleaned });
    },
    [sendRaw]
  );

  const startMission = useCallback(
    (checkpoints: Array<{ title: string; lat: number; lng: number }>) => {
      sendRaw({ type: 'mission:start', checkpoints });
    },
    [sendRaw]
  );

  const stopMission = useCallback(() => {
    sendRaw({ type: 'mission:stop' });
  }, [sendRaw]);

  const remotePlayers = players.filter((p) => p.id !== playerId);

  return {
    status,
    playerId,
    roomCode,
    isPrivate,
    players,
    remotePlayers,
    messages,
    mission,
    recentChatsBySender,
    joinRoom,
    createPrivateRoom,
    sendMove,
    sendAvatarUpdate,
    sendEmote,
    sendChat,
    startMission,
    stopMission,
  };
}
