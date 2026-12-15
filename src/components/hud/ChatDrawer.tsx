import React, { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import type { ChatMessage } from '../../types/game';

interface ChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  localPlayerId: string | null;
  roomCode: string;
  onSendMessage: (text: string) => void;
}

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  isOpen,
  onClose,
  messages,
  localPlayerId,
  roomCode,
  onSendMessage,
}) => {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [isOpen, messages.length]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(draft);
    setDraft('');
  };

  return (
    <div className="pointer-events-auto fixed bottom-28 left-4 z-30 w-[min(360px,calc(100vw-2rem))] rounded-2xl bg-slate-900/92 border border-white/15 shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="text-xs font-semibold text-white">
          Obrolan Room <span className="font-mono-tabular text-sky-300 ml-1">{roomCode}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-white transition-colors"
          aria-label="Tutup Obrolan"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        ref={listRef}
        className="h-56 overflow-y-auto px-4 py-3 flex flex-col gap-2.5 sw-scroll"
      >
        {messages.map((msg) => {
          const isMe = msg.senderId === localPlayerId;
          if (msg.system) {
            return (
              <div
                key={msg.id}
                className="text-[11px] text-slate-400 leading-relaxed text-center py-0.5"
              >
                {msg.text}
              </div>
            );
          }
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
            >
              <span className="text-[10px] font-medium text-slate-400 mb-0.5 px-1">
                {isMe ? 'Anda' : msg.senderName}
              </span>
              <div
                className={`max-w-[85%] rounded-xl px-3 py-1.5 text-xs leading-relaxed ${
                  isMe
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800 text-slate-100 border border-white/10'
                }`}
              >
                {msg.text}
              </div>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/10 p-2.5 bg-slate-950/60"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={180}
          placeholder="Ketik pesan untuk room..."
          className="flex-1 rounded-xl bg-slate-800 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition-colors shrink-0"
          aria-label="Kirim Pesan"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
};
