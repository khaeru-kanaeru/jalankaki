import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Eye, Zap } from 'lucide-react';
import type { CameraMode } from '../../types/game';

interface OnScreenControlsProps {
  visible: boolean;
  cameraMode: CameraMode;
  virtualInputRef: React.MutableRefObject<{
    forward: number;
    strafe: number;
    turn: number;
    sprint: boolean;
  }>;
  onJump: () => void;
  onToggleCameraMode: () => void;
}

const PAD_SIZE = 132;
const KNOB_SIZE = 54;
const MAX_RADIUS = (PAD_SIZE - KNOB_SIZE) / 2 + 8; // 47px travel radius
const DEADZONE = 0.1;

export const OnScreenControls: React.FC<OnScreenControlsProps> = ({
  visible,
  cameraMode,
  virtualInputRef,
  onJump,
  onToggleCameraMode,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [stickActive, setStickActive] = useState(false);
  const [sprintLocked, setSprintLocked] = useState(false);

  // Reset virtual input cleanly when hidden or unmounted
  useEffect(() => {
    if (!visible) {
      activePointerIdRef.current = null;
      setStickActive(false);
      setSprintLocked(false);
      virtualInputRef.current.forward = 0;
      virtualInputRef.current.strafe = 0;
      virtualInputRef.current.sprint = false;
      if (knobRef.current) {
        knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
    }
  }, [visible, virtualInputRef]);

  useEffect(() => {
    return () => {
      virtualInputRef.current.forward = 0;
      virtualInputRef.current.strafe = 0;
      virtualInputRef.current.sprint = false;
    };
  }, [virtualInputRef]);

  if (!visible) return null;

  const updateStickFromClient = (clientX: number, clientY: number) => {
    const dx = clientX - centerRef.current.x;
    const dy = clientY - centerRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, MAX_RADIUS);
    const angle = Math.atan2(dy, dx);

    const visualX = Math.cos(angle) * clampedDist;
    const visualY = Math.sin(angle) * clampedDist;

    // 60 FPS direct DOM transform (zero React re-render lag)
    if (knobRef.current) {
      knobRef.current.style.transform = `translate3d(${visualX.toFixed(1)}px, ${visualY.toFixed(1)}px, 0)`;
    }

    const normMag = clampedDist / MAX_RADIUS;
    if (normMag < DEADZONE) {
      virtualInputRef.current.strafe = 0;
      virtualInputRef.current.forward = 0;
      return;
    }

    // Rescale smoothly from deadzone..1 to 0..1
    const scaledMag = (normMag - DEADZONE) / (1 - DEADZONE);
    const nx = Math.cos(angle) * scaledMag;
    const ny = Math.sin(angle) * scaledMag;

    virtualInputRef.current.strafe = nx;
    virtualInputRef.current.forward = -ny; // screen up (-Y) is forward (+1)
  };

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (activePointerIdRef.current !== null) return;
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;

    activePointerIdRef.current = e.pointerId;
    centerRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    setStickActive(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const releaseStick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    activePointerIdRef.current = null;
    setStickActive(false);
    virtualInputRef.current.strafe = 0;
    virtualInputRef.current.forward = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const toggleSprint = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setSprintLocked((prev) => {
      const next = !prev;
      virtualInputRef.current.sprint = next;
      return next;
    });
  };

  const handleJumpPress = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onJump();
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none">
      {/* Left Thumb: 360° Virtual Analog Joystick */}
      <div className="pointer-events-auto fixed bottom-24 left-4 sm:left-6 flex flex-col items-center gap-1.5">
        <div
          ref={padRef}
          onPointerDown={handleStickDown}
          onPointerMove={handleStickMove}
          onPointerUp={releaseStick}
          onPointerCancel={releaseStick}
          style={{ width: PAD_SIZE, height: PAD_SIZE }}
          className={`relative rounded-full touch-none flex items-center justify-center transition-colors shadow-2xl border-2 ${
            stickActive
              ? sprintLocked
                ? 'bg-slate-950/75 border-orange-400/80'
                : 'bg-slate-950/75 border-blue-400/80'
              : 'bg-slate-950/55 border-white/20'
          }`}
          role="application"
          aria-label="Analog 360 derajat untuk menggerakkan karakter"
        >
          {/* Inner guide ring */}
          <div className="pointer-events-none absolute inset-4 rounded-full border border-white/10" />

          {/* Subtle cardinal direction ticks */}
          <span className="pointer-events-none absolute top-2 text-[9px] font-bold text-white/40">
            ▲
          </span>
          <span className="pointer-events-none absolute bottom-2 text-[9px] font-bold text-white/40">
            ▼
          </span>
          <span className="pointer-events-none absolute left-2.5 text-[9px] font-bold text-white/40">
            ◄
          </span>
          <span className="pointer-events-none absolute right-2.5 text-[9px] font-bold text-white/40">
            ►
          </span>

          {/* Draggable Analog Thumb Knob */}
          <div
            ref={knobRef}
            style={{ width: KNOB_SIZE, height: KNOB_SIZE }}
            className={`pointer-events-none rounded-full shadow-xl border-2 will-change-transform flex items-center justify-center ${
              stickActive
                ? sprintLocked
                  ? 'bg-gradient-to-b from-orange-400 to-orange-600 border-white'
                  : 'bg-gradient-to-b from-blue-400 to-blue-600 border-white'
                : 'bg-gradient-to-b from-slate-100 to-slate-300 border-white/90'
            }`}
          >
            <div
              className={`h-3.5 w-3.5 rounded-full ${
                stickActive ? 'bg-white/90' : 'bg-slate-500/40'
              }`}
            />
          </div>
        </div>
        <span className="rounded-md bg-slate-950/65 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-slate-300">
          ANALOG
        </span>
      </div>

      {/* Right Thumb: Ergonomic Mobile Action Cluster (Sprint, Camera, Jump) */}
      <div className="pointer-events-auto fixed bottom-24 right-4 sm:right-6 flex flex-col items-end gap-3 touch-none">
        {/* Top Row: Quick Camera Mode Toggle */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onToggleCameraMode();
          }}
          className="flex h-11 w-11 flex-col items-center justify-center rounded-full bg-slate-900/80 active:scale-95 border border-white/20 text-slate-100 shadow-lg transition-transform"
          aria-label="Ganti Kamera 1st/3rd Person"
          title="Ganti sudut kamera"
        >
          <Eye className="h-4 w-4 text-sky-300" />
          <span className="text-[9px] font-bold leading-none mt-0.5">
            {cameraMode === 'third-person' ? '3RD' : '1ST'}
          </span>
        </button>

        {/* Main Thumb Arc: Sprint Toggle + Primary Jump Button */}
        <div className="flex items-end gap-3">
          <button
            type="button"
            onPointerDown={toggleSprint}
            className={`flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 shadow-xl active:scale-95 transition-all ${
              sprintLocked
                ? 'bg-orange-500 border-orange-200 text-white'
                : 'bg-slate-900/80 border-white/20 text-slate-200'
            }`}
            aria-label="Aktifkan atau matikan lari cepat"
            aria-pressed={sprintLocked}
          >
            <Zap className="h-5 w-5" />
            <span className="text-[10px] font-bold leading-none mt-0.5">
              {sprintLocked ? 'LARI ON' : 'LARI'}
            </span>
          </button>

          <button
            type="button"
            onPointerDown={handleJumpPress}
            className="flex h-16 w-16 flex-col items-center justify-center rounded-full bg-blue-600/92 active:bg-blue-500 active:scale-95 border-2 border-blue-200/80 text-white shadow-2xl transition-transform"
            aria-label="Lompat"
          >
            <ArrowUp className="h-6 w-6" />
            <span className="text-[10px] font-extrabold leading-none mt-0.5">LOMPAT</span>
          </button>
        </div>
      </div>
    </div>
  );
};
