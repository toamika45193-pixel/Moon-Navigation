import React from 'react';
import type { OpticalTelemetry } from '../simulation/types';
import { formatLatLon } from '../simulation/astronomy';

interface SkyReticleOverlayProps {
  telemetry: OpticalTelemetry;
  observerLatDeg: number;
  observerLonDeg: number;
  onJumpToSubLunar: () => void;
}

export const SkyReticleOverlay: React.FC<SkyReticleOverlayProps> = ({
  telemetry,
  observerLatDeg,
  observerLonDeg,
  onJumpToSubLunar,
}) => {
  // Convert apparentTiltDeg & brightLimbSide into SVG needle angle
  // 0 deg = horizontal right/left, +90 = straight up (Top), -90 = straight down (Bottom)
  const isLeft = telemetry.brightLimbSide === 'Left';
  const tiltRad = (telemetry.apparentTiltDeg * Math.PI) / 180;
  const dirSign = isLeft ? -1 : 1;
  const dx = Math.cos(tiltRad) * dirSign;
  const dy = -Math.sin(tiltRad); // SVG Y is downward

  const rInner = 46;
  const rOuter = 96;

  return (
    <div className="fixed inset-0 pointer-events-none z-10 flex items-center justify-center">
      {/* Optical Sky Reticle SVG */}
      <svg
        viewBox="-140 -140 280 280"
        className="w-[260px] h-[260px] sm:w-[310px] sm:h-[310px] overflow-visible"
        aria-hidden="true"
      >
        {/* Outer Calibration Ring */}
        <circle
          cx={0}
          cy={0}
          r={110}
          fill="none"
          stroke="rgba(148, 163, 184, 0.28)"
          strokeWidth={1}
          strokeDasharray="3 5"
        />

        {/* Inner Moon Target Ring */}
        <circle
          cx={0}
          cy={0}
          r={46}
          fill="none"
          stroke="rgba(245, 158, 11, 0.45)"
          strokeWidth={1.2}
        />

        {/* Horizon Reference Hairline (Horizontal) */}
        <line
          x1={-130}
          y1={0}
          x2={-52}
          y2={0}
          stroke="rgba(56, 189, 248, 0.5)"
          strokeWidth={1.1}
        />
        <line
          x1={52}
          y1={0}
          x2={130}
          y2={0}
          stroke="rgba(56, 189, 248, 0.5)"
          strokeWidth={1.1}
        />
        <text
          x={-128}
          y={-6}
          fill="rgba(125, 211, 252, 0.78)"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          HORIZON 0°
        </text>

        {/* Zenith Axis Hairline (Vertical) */}
        <line
          x1={0}
          y1={-126}
          x2={0}
          y2={-52}
          stroke="rgba(148, 163, 184, 0.42)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <line
          x1={0}
          y1={52}
          x2={0}
          y2={126}
          stroke="rgba(148, 163, 184, 0.42)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <text
          x={6}
          y={-118}
          fill="rgba(226, 232, 240, 0.75)"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          ZENITH +90°
        </text>

        {/* Dynamic Bright-Limb Tilt Vector */}
        <line
          x1={dx * rInner}
          y1={dy * rInner}
          x2={dx * rOuter}
          y2={dy * rOuter}
          stroke="#ef4444"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <circle cx={dx * rOuter} cy={dy * rOuter} r={3.5} fill="#ef4444" />

        {/* Opposite Terminator Normal Tick */}
        <line
          x1={-dx * rInner}
          y1={-dy * rInner}
          x2={-dx * (rInner + 18)}
          y2={-dy * (rInner + 18)}
          stroke="rgba(239, 68, 68, 0.45)"
          strokeWidth={1.4}
          strokeDasharray="2 2"
        />
      </svg>

      {/* Compact Sky Telemetry Header below Top Bar */}
      <div
        className="fixed top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg border border-slate-700/70 text-center"
        style={{ backgroundColor: 'rgba(9, 13, 22, 0.88)' }}
      >
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] sm:text-xs font-mono-tabular text-slate-200 whitespace-nowrap">
          <span>{formatLatLon(observerLatDeg, observerLonDeg)}</span>
          <span className="text-slate-500">·</span>
          <span>Elev {telemetry.moonElevationDeg.toFixed(1)}°</span>
          <span className="text-slate-500">·</span>
          <span>Az {telemetry.moonAzimuthDeg.toFixed(0)}°</span>
          <span className="text-slate-500">·</span>
          <span className="text-amber-400">
            Tilt {telemetry.apparentTiltDeg >= 0 ? '+' : ''}
            {telemetry.apparentTiltDeg.toFixed(1)}°
          </span>
          <span className="hidden sm:inline text-slate-500">·</span>
          <span className="hidden sm:inline text-cyan-300">
            {telemetry.skyCondition} ({telemetry.airMass.toFixed(1)}× AM)
          </span>
        </div>

        {!telemetry.moonAboveHorizon && (
          <div className="mt-1.5 flex items-center justify-center gap-2 pointer-events-auto">
            <span className="text-[11px] text-rose-400">
              Moon is below local horizon
            </span>
            <button
              type="button"
              onClick={onJumpToSubLunar}
              className="px-2.5 py-1 min-h-[32px] text-[11px] font-medium rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 active:scale-95 transition-transform"
            >
              Move to Visible Hemisphere
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
