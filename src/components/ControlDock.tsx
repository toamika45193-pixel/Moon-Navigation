import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Globe,
  Moon,
  Orbit,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  formatLatLon,
  solveSkyEventSpinDeg,
} from '../simulation/astronomy';
import { MoonOpticalScale } from './MoonOpticalScale';
import type {
  CameraPreset,
  OpticalTelemetry,
  PhasePreference,
  PinpointInput,
  PinpointResult,
  SimulationState,
} from '../simulation/types';
import { hapticConfirm, hapticSliderTick, hapticTap } from '../utils/haptic';

type DockTab = 'orbit' | 'lunar' | 'pinpoint' | 'camera' | 'optics';

interface ControlDockProps {
  simState: SimulationState;
  telemetry: OpticalTelemetry;
  controlsVisible: boolean;
  onToggleControls: () => void;
  onPatchState: (patch: Partial<SimulationState>) => void;
  onReset: () => void;
  pinpointInput: PinpointInput;
  onChangePinpointInput: (patch: Partial<PinpointInput>) => void;
  lastPinpointResult: PinpointResult | null;
  onSolvePinpoint: () => void;
}

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'free', label: 'Free Orbit' },
  { id: 'earth-moon', label: 'Earth & Moon' },
  { id: 'sky-view', label: 'Earth Sky View' },
  { id: 'sun-view', label: 'Sun Perspective' },
  { id: 'laser-pinpoint', label: 'Laser Pinpoint' },
];

const WORLD_LOCATIONS: Array<{ label: string; lat: number; lon: number }> = [
  { label: 'Arctic 66°N', lat: 66.5, lon: 18 },
  { label: 'London 51°N', lat: 51.5, lon: -0.1 },
  { label: 'Cairo 30°N', lat: 30.0, lon: 31.2 },
  { label: 'Equator 0°', lat: 0.0, lon: 36.8 },
  { label: 'Sydney 34°S', lat: -33.9, lon: 151.2 },
  { label: 'Antarctic 78°S', lat: -78.0, lon: 15.0 },
];

const SPEED_OPTIONS = [0.5, 1, 3, 8];

function formatEclipseLabel(telemetry: OpticalTelemetry): string {
  switch (telemetry.eclipseState) {
    case 'lunar-total':
      return `Total Lunar Eclipse (${telemetry.eclipseCoveragePct.toFixed(0)}%)`;
    case 'lunar-partial':
      return `Partial Lunar Eclipse (${telemetry.eclipseCoveragePct.toFixed(0)}%)`;
    case 'lunar-penumbral':
      return `Penumbral Lunar Eclipse (${telemetry.eclipseCoveragePct.toFixed(0)}%)`;
    case 'solar-total':
      return 'Total Solar Eclipse';
    case 'solar-partial':
      return `Partial Solar Eclipse (${telemetry.eclipseCoveragePct.toFixed(0)}%)`;
    default:
      return 'Clear Path';
  }
}

export const ControlDock: React.FC<ControlDockProps> = ({
  simState,
  telemetry,
  controlsVisible,
  onToggleControls,
  onPatchState,
  onReset,
  pinpointInput,
  onChangePinpointInput,
  lastPinpointResult,
  onSolvePinpoint,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('orbit');

  const handleButton = (fn: () => void) => {
    hapticTap();
    fn();
  };

  const handleSlider = (fn: () => void) => {
    hapticSliderTick();
    fn();
  };

  const handleSkyEvent = (event: 'moonrise' | 'transit' | 'moonset') => {
    hapticConfirm();
    const solvedSpin = solveSkyEventSpinDeg(simState, event);
    onPatchState({ earthSpinDeg: solvedSpin, isPlaying: false });
  };

  // Compute exact 3D sun-direction vector for the Pinpoint Target preview
  const targetK = Math.max(0, Math.min(1, pinpointInput.targetGlowPct / 100));
  const targetSz = 2 * targetK - 1;
  const targetPerp = Math.sqrt(Math.max(0, 1 - targetSz * targetSz));
  const targetTiltRad = (pinpointInput.targetTiltDeg * Math.PI) / 180;
  const targetIsWaning =
    pinpointInput.phasePreference === 'waning' ||
    (pinpointInput.phasePreference === 'auto' &&
      simState.moonPhaseDeg > 180 &&
      simState.moonPhaseDeg < 360);
  const targetSideSign = targetIsWaning ? -1 : 1;
  const targetSkySunDir = {
    x: targetPerp * Math.cos(targetTiltRad) * targetSideSign,
    y: targetPerp * Math.sin(targetTiltRad),
    z: targetSz,
  };

  return (
    <>
      {/* Minimal Top Bar */}
      <header
        className="fixed top-0 left-0 right-0 z-30 h-12 px-3 sm:px-5 flex items-center justify-between gap-3 border-b border-slate-800/80"
        style={{ backgroundColor: 'rgba(6, 9, 16, 0.90)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-display text-sm sm:text-base font-semibold tracking-tight text-slate-100 truncate">
            Solar-Lunar Optical &amp; Tilt Pinpoint Simulation
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden lg:flex items-center gap-2 text-xs font-mono-tabular text-slate-400">
            <span>Glow {telemetry.moonGlowPct.toFixed(1)}%</span>
            <span aria-hidden="true">·</span>
            <span>
              Tilt {telemetry.apparentTiltDeg >= 0 ? '+' : ''}
              {telemetry.apparentTiltDeg.toFixed(1)}°
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatLatLon(simState.observerLatDeg, simState.observerLonDeg)}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                telemetry.eclipseState === 'none'
                  ? 'text-slate-300'
                  : 'text-amber-400'
              }
            >
              {formatEclipseLabel(telemetry)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleButton(onToggleControls)}
            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-transform"
            aria-expanded={controlsVisible}
          >
            {controlsVisible ? (
              <>
                <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
                <span>Hide Controls</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
                <span>Show Controls</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Collapsible Bottom Control Dock */}
      {controlsVisible && (
        <section
          aria-label="Simulation Controls"
          className="fixed bottom-2 sm:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[96vw] max-w-[980px] rounded-2xl border border-slate-800/90 shadow-2xl overflow-hidden"
          style={{ backgroundColor: 'rgba(10, 14, 24, 0.94)' }}
        >
          {/* Control Bar Header: Live Real-Light Moon View Scale + Tab Navigation */}
          <div className="flex flex-col sm:flex-row sm:items-stretch border-b border-slate-800/90 bg-slate-950/75">
            <div className="flex items-center justify-between gap-3 px-3 py-1.5 border-b sm:border-b-0 sm:border-r border-slate-800/90 shrink-0">
              <MoonOpticalScale
                skySunDir={telemetry.skySunDir}
                glowPct={telemetry.moonGlowPct}
                tiltDeg={telemetry.apparentTiltDeg}
                eclipseState={telemetry.eclipseState}
                lunarShadowFactor={telemetry.lunarShadowFactor}
                lunarNorthSkyAngleDeg={telemetry.lunarNorthSkyAngleDeg}
                airMass={telemetry.airMass}
                skyCondition={telemetry.skyCondition}
                atmosphereOpticsEnabled={simState.atmosphereOpticsEnabled}
                earthshinePct={simState.earthshinePct}
                lunarReliefContrast={simState.lunarReliefContrast}
                apparentSizeArcmin={telemetry.apparentSizeArcmin}
                size={48}
                caption="Sky Moon"
                onClick={() => handleButton(() => setActiveTab('lunar'))}
              />
              <div className="flex sm:hidden flex-col items-end text-[10px] font-mono-tabular text-slate-400 leading-tight">
                <span>
                  {telemetry.skyCondition} · Elev {telemetry.moonElevationDeg.toFixed(0)}°
                </span>
                <span>
                  {telemetry.brightLimbSide} · {telemetry.airMass.toFixed(1)}× AM
                </span>
              </div>
            </div>

            <div className="grid grid-cols-5 flex-1">
              {(
                [
                  { id: 'orbit', label: 'Orbit', Icon: Orbit },
                  { id: 'lunar', label: 'Lunar View', Icon: Moon },
                  { id: 'pinpoint', label: 'Pinpoint', Icon: Crosshair },
                  { id: 'camera', label: 'Camera', Icon: Camera },
                  { id: 'optics', label: 'Optics', Icon: Eye },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleButton(() => setActiveTab(id))}
                    className={`min-h-[44px] sm:min-h-[56px] px-1.5 sm:px-2 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[10px] sm:text-xs font-medium whitespace-nowrap transition-colors border-b-2 ${
                      active
                        ? 'border-amber-400 text-amber-300 bg-slate-900/70'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tab Body */}
          <div className="p-3 sm:p-4 max-h-[45vh] sm:max-h-[360px] overflow-y-auto dock-scroll">
            {activeTab === 'orbit' && (
              <div className="space-y-3">
                {/* Transport & Speed Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({ isPlaying: !simState.isPlaying })
                        )
                      }
                      className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-transform ${
                        simState.isPlaying
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {simState.isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>Play</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center p-1 rounded-xl bg-slate-900 border border-slate-800">
                      {SPEED_OPTIONS.map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() =>
                            handleButton(() => onPatchState({ speedMultiplier: spd }))
                          }
                          className={`min-h-[36px] px-2.5 rounded-lg text-xs font-mono-tabular whitespace-nowrap transition-colors ${
                            simState.speedMultiplier === spd
                              ? 'bg-slate-700 text-white font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {spd}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      hapticConfirm();
                      onReset();
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-transform"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>

                {/* Sliders Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Earth Orbit */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Earth Orbit</span>
                      <span className="font-mono-tabular text-cyan-300">
                        {simState.earthOrbitDeg.toFixed(1)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={0.5}
                      value={simState.earthOrbitDeg}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ earthOrbitDeg: Number(e.target.value) })
                        )
                      }
                      className="sim-slider sim-slider-cyan"
                      aria-label="Earth Orbital Position Degrees"
                    />
                  </div>

                  {/* Earth Spin */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Earth Axial Spin</span>
                      <span className="font-mono-tabular text-cyan-300">
                        {simState.earthSpinDeg.toFixed(1)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={0.5}
                      value={simState.earthSpinDeg}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ earthSpinDeg: Number(e.target.value) })
                        )
                      }
                      className="sim-slider sim-slider-cyan"
                      aria-label="Earth Axial Spin Degrees"
                    />
                  </div>

                  {/* Moon Phase */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Moon Phase Orbit</span>
                      <span className="font-mono-tabular text-amber-300">
                        {simState.moonPhaseDeg.toFixed(1)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={0.5}
                      value={simState.moonPhaseDeg}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ moonPhaseDeg: Number(e.target.value) })
                        )
                      }
                      className="sim-slider"
                      aria-label="Moon Orbital Phase Degrees"
                    />
                  </div>
                </div>

                {/* Quick Moon Phase Shortcuts + Physics Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: 'New 0°', deg: 0 },
                      { label: '1st Qtr', deg: 90 },
                      { label: 'Full 180°', deg: 180 },
                      { label: '3rd Qtr', deg: 270 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() =>
                          handleButton(() => onPatchState({ moonPhaseDeg: p.deg }))
                        }
                        className="min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-600 text-[11px] font-medium text-slate-300 whitespace-nowrap"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({ earthTiltEnabled: !simState.earthTiltEnabled })
                        )
                      }
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                        simState.earthTiltEnabled
                          ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      23.4° Earth Tilt: {simState.earthTiltEnabled ? 'On' : '0°'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({ moonTiltEnabled: !simState.moonTiltEnabled })
                        )
                      }
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                        simState.moonTiltEnabled
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                          : 'bg-red-500/15 border-red-500/60 text-red-200'
                      }`}
                    >
                      Moon Orbit: {simState.moonTiltEnabled ? '5.14° Tilt' : '0° Eclipse Plane'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({ moonTidalLock: !simState.moonTidalLock })
                        )
                      }
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                        simState.moonTidalLock
                          ? 'bg-slate-800 border-slate-600 text-slate-100'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Tidal Lock: {simState.moonTidalLock ? 'On' : 'Free'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'lunar' && (
              <div className="space-y-3">
                {/* Detailed Lunar Optical Scope + Local Atmospheric Readouts */}
                <div className="flex flex-col sm:flex-row gap-3 items-stretch">
                  <div className="flex items-center justify-between sm:justify-start gap-3 px-3 py-2.5 rounded-xl bg-slate-950/80 border border-slate-800/80 shrink-0">
                    <MoonOpticalScale
                      skySunDir={telemetry.skySunDir}
                      glowPct={telemetry.moonGlowPct}
                      tiltDeg={telemetry.apparentTiltDeg}
                      eclipseState={telemetry.eclipseState}
                      lunarShadowFactor={telemetry.lunarShadowFactor}
                      lunarNorthSkyAngleDeg={telemetry.lunarNorthSkyAngleDeg}
                      airMass={telemetry.airMass}
                      skyCondition={telemetry.skyCondition}
                      atmosphereOpticsEnabled={simState.atmosphereOpticsEnabled}
                      earthshinePct={simState.earthshinePct}
                      lunarReliefContrast={simState.lunarReliefContrast}
                      apparentSizeArcmin={telemetry.apparentSizeArcmin}
                      viewZoom={simState.lunarViewZoom}
                      size={92}
                      showNorthMarker={true}
                      caption={telemetry.observerRegion}
                    />
                    <div className="flex flex-col gap-1 text-[11px] font-mono-tabular text-slate-300 border-l border-slate-800 pl-3">
                      <div>
                        <span className="text-slate-500">Sky </span>
                        <span
                          className={
                            telemetry.skyCondition === 'Night'
                              ? 'text-indigo-300'
                              : telemetry.skyCondition === 'Twilight'
                              ? 'text-amber-300'
                              : 'text-sky-300'
                          }
                        >
                          {telemetry.skyCondition}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Elev </span>
                        <span>{telemetry.moonElevationDeg.toFixed(1)}°</span>
                        <span className="text-slate-500"> · Az </span>
                        <span>{telemetry.moonAzimuthDeg.toFixed(0)}°</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Air Mass </span>
                        <span>
                          {telemetry.moonAboveHorizon
                            ? `${telemetry.airMass.toFixed(2)}×`
                            : 'Below Horizon'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">North Rot </span>
                        <span className="text-cyan-300">
                          {telemetry.lunarNorthSkyAngleDeg >= 0 ? '+' : ''}
                          {telemetry.lunarNorthSkyAngleDeg.toFixed(0)}°
                        </span>
                        <span className="text-slate-500"> · </span>
                        <span>{telemetry.apparentSizeArcmin.toFixed(1)}&apos;</span>
                      </div>
                    </div>
                  </div>

                  {/* Place-to-Place Lat/Lon & Sky Event Controls */}
                  <div className="flex-1 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300 font-medium">Observer Latitude</span>
                          <span className="font-mono-tabular text-cyan-300">
                            {Math.abs(simState.observerLatDeg).toFixed(1)}°
                            {simState.observerLatDeg >= 0 ? 'N' : 'S'}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-86}
                          max={86}
                          step={0.5}
                          value={simState.observerLatDeg}
                          onChange={(e) =>
                            handleSlider(() =>
                              onPatchState({ observerLatDeg: Number(e.target.value) })
                            )
                          }
                          className="sim-slider sim-slider-cyan"
                          aria-label="Observer Latitude"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300 font-medium">Observer Longitude</span>
                          <span className="font-mono-tabular text-cyan-300">
                            {Math.abs(simState.observerLonDeg).toFixed(1)}°
                            {simState.observerLonDeg >= 0 ? 'E' : 'W'}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={0.5}
                          value={simState.observerLonDeg}
                          onChange={(e) =>
                            handleSlider(() =>
                              onPatchState({ observerLonDeg: Number(e.target.value) })
                            )
                          }
                          className="sim-slider sim-slider-cyan"
                          aria-label="Observer Longitude"
                        />
                      </div>
                    </div>

                    {/* World Location Presets + Sky Events */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {WORLD_LOCATIONS.map((loc) => (
                        <button
                          key={loc.label}
                          type="button"
                          onClick={() =>
                            handleButton(() =>
                              onPatchState({
                                observerLatDeg: loc.lat,
                                observerLonDeg: loc.lon,
                              })
                            )
                          }
                          className="min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-600 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                        >
                          {loc.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400 mr-1">Jump Sky:</span>
                      {(
                        [
                          { id: 'moonrise', label: 'Moonrise (East)' },
                          { id: 'transit', label: 'Peak Transit' },
                          { id: 'moonset', label: 'Moonset (West)' },
                        ] as const
                      ).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => handleSkyEvent(ev.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-amber-500/10 border border-amber-500/40 hover:bg-amber-500/20 text-[11px] font-medium text-amber-200 whitespace-nowrap"
                        >
                          {ev.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Detailed Optical Sliders & Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800/80">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Lunar Distance</span>
                      <span className="font-mono-tabular text-amber-300">
                        {(simState.moonDistanceKm / 1000).toFixed(1)}k km
                      </span>
                    </div>
                    <input
                      type="range"
                      min={356400}
                      max={406700}
                      step={500}
                      value={simState.moonDistanceKm}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ moonDistanceKm: Number(e.target.value) })
                        )
                      }
                      className="sim-slider"
                      aria-label="Lunar Distance Kilometers"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Earthshine</span>
                      <span className="font-mono-tabular text-slate-200">
                        {simState.earthshinePct.toFixed(0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      step={1}
                      value={simState.earthshinePct}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ earthshinePct: Number(e.target.value) })
                        )
                      }
                      className="sim-slider sim-slider-cyan"
                      aria-label="Earthshine Intensity Percentage"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Relief Contrast</span>
                      <span className="font-mono-tabular text-slate-200">
                        {simState.lunarReliefContrast.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={simState.lunarReliefContrast}
                      onChange={(e) =>
                        handleSlider(() =>
                          onPatchState({ lunarReliefContrast: Number(e.target.value) })
                        )
                      }
                      className="sim-slider"
                      aria-label="Lunar Surface Relief Contrast"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({
                            atmosphereOpticsEnabled: !simState.atmosphereOpticsEnabled,
                          })
                        )
                      }
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap ${
                        simState.atmosphereOpticsEnabled
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      Atmospheric Optics: {simState.atmosphereOpticsEnabled ? 'On' : 'Vacuum'}
                    </button>

                    <div className="flex items-center p-1 rounded-xl bg-slate-900 border border-slate-800">
                      {[1.0, 1.5, 2.0].map((z) => (
                        <button
                          key={z}
                          type="button"
                          onClick={() =>
                            handleButton(() => onPatchState({ lunarViewZoom: z }))
                          }
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-mono-tabular whitespace-nowrap ${
                            simState.lunarViewZoom === z
                              ? 'bg-slate-700 text-white font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {z.toFixed(1)}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleButton(() => onPatchState({ cameraPreset: 'sky-view' }))
                    }
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-slate-100 whitespace-nowrap"
                  >
                    Open Earth Sky View
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'pinpoint' && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-center justify-between sm:justify-center px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800/80 shrink-0">
                    <MoonOpticalScale
                      skySunDir={targetSkySunDir}
                      glowPct={pinpointInput.targetGlowPct}
                      tiltDeg={pinpointInput.targetTiltDeg}
                      lunarNorthSkyAngleDeg={telemetry.lunarNorthSkyAngleDeg}
                      earthshinePct={simState.earthshinePct}
                      lunarReliefContrast={simState.lunarReliefContrast}
                      size={56}
                      caption="Target Shape"
                    />
                    <div className="sm:hidden text-right text-[11px] text-slate-400 leading-tight">
                      <div className="text-slate-200 font-medium">
                        {targetIsWaning ? 'Waning' : 'Waxing'}
                      </div>
                      <div>Real Light Physics</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                    {/* Observed Moon Glow (%) */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <label htmlFor="glow-input" className="text-slate-300 font-medium">
                          Observed Moon Glow (%)
                        </label>
                        <input
                          id="glow-input"
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={pinpointInput.targetGlowPct}
                          onChange={(e) =>
                            handleSlider(() =>
                              onChangePinpointInput({
                                targetGlowPct: Math.max(
                                  0,
                                  Math.min(100, Number(e.target.value) || 0)
                                ),
                              })
                            )
                          }
                          className="w-20 px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-right font-mono-tabular text-xs text-amber-300"
                        />
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        step={1}
                        value={pinpointInput.targetGlowPct}
                        onChange={(e) =>
                          handleSlider(() =>
                            onChangePinpointInput({
                              targetGlowPct: Number(e.target.value),
                            })
                          )
                        }
                        className="sim-slider"
                        aria-label="Observed Moon Glow Percentage"
                      />
                    </div>

                    {/* Observed Apparent Moon Tilt (-90 to +90) */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <label htmlFor="tilt-input" className="text-slate-300 font-medium">
                          Observed Apparent Tilt (°)
                        </label>
                        <input
                          id="tilt-input"
                          type="number"
                          min={-90}
                          max={90}
                          step={1}
                          value={pinpointInput.targetTiltDeg}
                          onChange={(e) =>
                            handleSlider(() =>
                              onChangePinpointInput({
                                targetTiltDeg: Math.max(
                                  -90,
                                  Math.min(90, Number(e.target.value) || 0)
                                ),
                              })
                            )
                          }
                          className="w-20 px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-right font-mono-tabular text-xs text-red-300"
                        />
                      </div>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        step={1}
                        value={pinpointInput.targetTiltDeg}
                        onChange={(e) =>
                          handleSlider(() =>
                            onChangePinpointInput({
                              targetTiltDeg: Number(e.target.value),
                            })
                          )
                        }
                        className="sim-slider sim-slider-red"
                        aria-label="Observed Apparent Moon Tilt Degrees"
                      />
                    </div>
                  </div>
                </div>

                {/* Phase Side + Pinpoint Solve CTA */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
                    {(['auto', 'waxing', 'waning'] as PhasePreference[]).map((pref) => (
                      <button
                        key={pref}
                        type="button"
                        onClick={() =>
                          handleButton(() =>
                            onChangePinpointInput({ phasePreference: pref })
                          )
                        }
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                          pinpointInput.phasePreference === pref
                            ? 'bg-slate-700 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {pref}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        hapticConfirm();
                        onSolvePinpoint();
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform"
                    >
                      <Crosshair className="w-4 h-4" />
                      <span>Pinpoint Location</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleButton(() =>
                          onPatchState({ cameraPreset: 'sky-view' })
                        )
                      }
                      className="min-h-[44px] px-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap"
                    >
                      Verify in Sky
                    </button>
                  </div>
                </div>

                {/* Solved Readout & Observer Fine-Tune */}
                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular text-slate-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-red-400 font-semibold">
                      Marker: {formatLatLon(simState.observerLatDeg, simState.observerLonDeg)}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>{telemetry.observerRegion}</span>
                    <span className="text-slate-600">·</span>
                    <span>Elev {telemetry.moonElevationDeg.toFixed(1)}°</span>
                    {lastPinpointResult && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-amber-300">
                          Residual {lastPinpointResult.tiltErrorDeg.toFixed(2)}°
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] font-sans text-slate-400">
                    Tip: Tap any point on Earth to move the laser target
                  </span>
                </div>
              </div>
            )}

            {activeTab === 'camera' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {CAMERA_PRESETS.map((preset) => {
                    const active = simState.cameraPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          handleButton(() =>
                            onPatchState({ cameraPreset: preset.id })
                          )
                        }
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap truncate transition-colors ${
                          active
                            ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                            : 'bg-slate-900 text-slate-200 border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-400">
                  Use 1-finger drag to orbit and 2-finger pinch to zoom in Free Orbit, Earth &amp; Moon, Sun Perspective, and Laser Pinpoint views. Earth Sky View anchors to the globe marker looking toward the Moon with a local horizon reticle.
                </p>
              </div>
            )}

            {activeTab === 'optics' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleButton(() =>
                        onPatchState({ showGlobeLabels: !simState.showGlobeLabels })
                      )
                    }
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      simState.showGlobeLabels
                        ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>Labels &amp; Grid</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleButton(() =>
                        onPatchState({ showLaserRays: !simState.showLaserRays })
                      )
                    }
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap ${
                      simState.showLaserRays
                        ? 'bg-red-500/15 border-red-500/60 text-red-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    Red Laser: {simState.showLaserRays ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleButton(() =>
                        onPatchState({ showOrbitGuides: !simState.showOrbitGuides })
                      )
                    }
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap ${
                      simState.showOrbitGuides
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    Orbit Planes: {simState.showOrbitGuides ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleButton(() =>
                        onPatchState({ showEclipseCones: !simState.showEclipseCones })
                      )
                    }
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border whitespace-nowrap ${
                      simState.showEclipseCones
                        ? 'bg-red-500/15 border-red-500/60 text-red-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    Umbra Cone: {simState.showEclipseCones ? 'On' : 'Off'}
                  </button>
                </div>

                {/* Optical & Topocentric Telemetry Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800/80 text-xs">
                  <div>
                    <div className="text-slate-400">Moon Glow</div>
                    <div className="font-mono-tabular text-slate-100 font-semibold">
                      {telemetry.moonGlowPct.toFixed(1)}% ({telemetry.brightLimbSide})
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Apparent Tilt</div>
                    <div className="font-mono-tabular text-amber-300 font-semibold">
                      {telemetry.apparentTiltDeg >= 0 ? '+' : ''}
                      {telemetry.apparentTiltDeg.toFixed(1)}°
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Reflection / Parallax</div>
                    <div className="font-mono-tabular text-slate-100 font-semibold">
                      {telemetry.reflectionAngleDeg.toFixed(1)}° / {telemetry.parallaxShiftDeg.toFixed(2)}°
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Eclipse &amp; Laser</div>
                    <div className="font-mono-tabular text-slate-100 font-semibold truncate">
                      {telemetry.laserOccluded
                        ? 'Occluded by Earth'
                        : formatEclipseLabel(telemetry)}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
};
