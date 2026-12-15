import React from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Zap } from 'lucide-react';

interface OnScreenControlsProps {
  visible: boolean;
  virtualInputRef: React.MutableRefObject<{
    forward: number;
    strafe: number;
    turn: number;
    sprint: boolean;
  }>;
  onJump: () => void;
}

export const OnScreenControls: React.FC<OnScreenControlsProps> = ({
  visible,
  virtualInputRef,
  onJump,
}) => {
  if (!visible) return null;

  const setInput = (patch: Partial<typeof virtualInputRef.current>) => {
    Object.assign(virtualInputRef.current, patch);
  };

  return (
    <div className="pointer-events-auto fixed bottom-28 right-4 z-20 flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900/86 border border-white/15 p-2.5 shadow-xl">
      <button
        type="button"
        onPointerDown={() => setInput({ forward: 1 })}
        onPointerUp={() => setInput({ forward: 0 })}
        onPointerLeave={() => setInput({ forward: 0 })}
        className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 active:bg-blue-600 text-white transition-colors"
        aria-label="Jalan Maju (W)"
      >
        <ArrowUp className="h-5 w-5" />
      </button>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onPointerDown={() => setInput({ strafe: -1 })}
          onPointerUp={() => setInput({ strafe: 0 })}
          onPointerLeave={() => setInput({ strafe: 0 })}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 active:bg-blue-600 text-white transition-colors"
          aria-label="Jalan Kiri (A)"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onPointerDown={() => setInput({ sprint: true, forward: 1 })}
          onPointerUp={() => setInput({ sprint: false, forward: 0 })}
          onPointerLeave={() => setInput({ sprint: false, forward: 0 })}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-500 active:bg-orange-400 text-white transition-colors"
          aria-label="Lari Cepat"
          title="Tahan untuk lari cepat"
        >
          <Zap className="h-4 w-4" />
        </button>

        <button
          type="button"
          onPointerDown={() => setInput({ strafe: 1 })}
          onPointerUp={() => setInput({ strafe: 0 })}
          onPointerLeave={() => setInput({ strafe: 0 })}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 active:bg-blue-600 text-white transition-colors"
          aria-label="Jalan Kanan (D)"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onPointerDown={() => setInput({ forward: -1 })}
          onPointerUp={() => setInput({ forward: 0 })}
          onPointerLeave={() => setInput({ forward: 0 })}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 active:bg-blue-600 text-white transition-colors"
          aria-label="Jalan Mundur (S)"
        >
          <ArrowDown className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onJump}
          className="h-11 px-3 rounded-xl bg-blue-600 active:bg-blue-500 text-xs font-bold text-white transition-colors whitespace-nowrap"
        >
          Lompat
        </button>
      </div>
    </div>
  );
};
