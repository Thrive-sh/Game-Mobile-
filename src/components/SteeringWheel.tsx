import React, { useCallback, useEffect, useRef, useState } from 'react';

interface SteeringWheelProps {
  /** Normalized steering feedback from keyboard/simulation (-1 left .. +1 right) */
  externalSteer: number;
  /** Called continuously when user actively drags the wheel; null on release */
  onSteerChange: (axis: number | null) => void;
}

const MAX_ROTATION_DEG = 125;
const DEADZONE_DEG = 5;

function normalizeAngleDelta(deltaRad: number): number {
  let d = deltaRad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const SteeringWheel: React.FC<SteeringWheelProps> = ({
  externalSteer,
  onSteerChange,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [angleDeg, setAngleDeg] = useState(0);

  const draggingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const prevPointerAngleRef = useRef(0);
  const prevPointerXRef = useRef(0);
  const angleDegRef = useRef(0);
  const returnRafRef = useRef<number>(0);

  const emitAxis = useCallback(
    (deg: number, active: boolean) => {
      if (!active) {
        onSteerChange(null);
        return;
      }
      if (Math.abs(deg) <= DEADZONE_DEG) {
        onSteerChange(0);
        return;
      }
      const effective =
        (Math.sign(deg) * (Math.abs(deg) - DEADZONE_DEG)) /
        (MAX_ROTATION_DEG - DEADZONE_DEG);
      onSteerChange(Math.max(-1, Math.min(1, effective)));
    },
    [onSteerChange]
  );

  // Smooth spring-return to center after release
  const startSpringReturn = useCallback(() => {
    cancelAnimationFrame(returnRafRef.current);
    const step = () => {
      if (draggingRef.current) return;
      const current = angleDegRef.current;
      if (Math.abs(current) < 0.8) {
        angleDegRef.current = 0;
        setAngleDeg(0);
        onSteerChange(null);
        return;
      }
      const next = current * 0.78;
      angleDegRef.current = next;
      setAngleDeg(next);
      emitAxis(next, true);
      returnRafRef.current = requestAnimationFrame(step);
    };
    returnRafRef.current = requestAnimationFrame(step);
  }, [emitAxis, onSteerChange]);

  useEffect(() => {
    return () => cancelAnimationFrame(returnRafRef.current);
  }, []);

  // Mirror keyboard steering smoothly when user is not dragging the wheel
  useEffect(() => {
    if (draggingRef.current) return;
    if (Math.abs(angleDegRef.current) > 1 && Math.abs(externalSteer) < 0.02) {
      return;
    }
    const targetDeg = externalSteer * 95;
    angleDegRef.current = targetDeg;
    setAngleDeg(targetDeg);
  }, [externalSteer]);

  const getPointerPolar = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return { angle: 0, dist: 0 };
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    return {
      angle: Math.atan2(dy, dx),
      dist: Math.hypot(dx, dy),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    cancelAnimationFrame(returnRafRef.current);
    draggingRef.current = true;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    const { angle } = getPointerPolar(e.clientX, e.clientY);
    prevPointerAngleRef.current = angle;
    prevPointerXRef.current = e.clientX;
    emitAxis(angleDegRef.current, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const { angle, dist } = getPointerPolar(e.clientX, e.clientY);
    let deltaDeg = 0;

    if (dist > 16) {
      // Natural rotary steering around center
      const dRad = normalizeAngleDelta(angle - prevPointerAngleRef.current);
      deltaDeg = (dRad * 180) / Math.PI;
    } else {
      // Fallback linear horizontal drag if cursor passes near hub center
      deltaDeg = (e.clientX - prevPointerXRef.current) * 1.3;
    }

    prevPointerAngleRef.current = angle;
    prevPointerXRef.current = e.clientX;

    const nextDeg = Math.max(
      -MAX_ROTATION_DEG,
      Math.min(MAX_ROTATION_DEG, angleDegRef.current + deltaDeg)
    );
    angleDegRef.current = nextDeg;
    setAngleDeg(nextDeg);
    emitAxis(nextDeg, true);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    draggingRef.current = false;
    pointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startSpringReturn();
  };

  const normalizedDisplay = Math.round((angleDeg / MAX_ROTATION_DEG) * 100);

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      {/* Angle Readout */}
      <div className="text-[10px] font-mono-num text-slate-300 bg-[#0B0F17]/85 border border-white/10 rounded px-2 py-0.5">
        {normalizedDisplay === 0
          ? 'LURUS'
          : normalizedDisplay < 0
            ? `KIRI ${Math.abs(normalizedDisplay)}%`
            : `KANAN ${normalizedDisplay}%`}
      </div>

      {/* Ergonomic GT Steering Wheel */}
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        role="slider"
        aria-label="Setir mobil"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={normalizedDisplay}
        className="w-36 h-36 sm:w-40 sm:h-40 rounded-full touch-none cursor-grab active:cursor-grabbing relative flex items-center justify-center drop-shadow-2xl"
      >
        {/* Subtle outer reference ring */}
        <div className="absolute inset-1 rounded-full border border-white/10 pointer-events-none" />

        {/* Rotating Steering Wheel SVG */}
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full pointer-events-none"
          style={{
            transform: `rotate(${angleDeg}deg)`,
            transition: draggingRef.current ? 'none' : 'transform 60ms linear',
          }}
        >
          {/* Outer Rim Shadow & Grip */}
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="#0f172a"
            strokeWidth="22"
          />
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="#1e293b"
            strokeWidth="17"
          />
          {/* Left & Right Ergonomic Thumb Grip Inserts */}
          <path
            d="M 21 76 A 84 84 0 0 0 21 124"
            fill="none"
            stroke="#334155"
            strokeWidth="19"
            strokeLinecap="round"
          />
          <path
            d="M 179 76 A 84 84 0 0 1 179 124"
            fill="none"
            stroke="#334155"
            strokeWidth="19"
            strokeLinecap="round"
          />

          {/* 12 O'Clock Racing Center Stripe */}
          <path
            d="M 93 16 A 84 84 0 0 1 107 16"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="19"
          />

          {/* Three Metallic Spokes */}
          <path
            d="M 28 96 L 74 92 L 74 108 L 28 106 Z"
            fill="#475569"
          />
          <path
            d="M 172 96 L 126 92 L 126 108 L 172 106 Z"
            fill="#475569"
          />
          <path
            d="M 90 124 L 110 124 L 106 176 L 94 176 Z"
            fill="#475569"
          />

          {/* Central Hub */}
          <circle cx="100" cy="100" r="30" fill="#0b0f17" stroke="#64748b" strokeWidth="3" />
          <circle cx="100" cy="100" r="21" fill="#141b26" />

          {/* GT Emblem Triangle */}
          <path
            d="M 100 88 L 111 109 L 89 109 Z"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
};
