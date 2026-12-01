import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { SkyReticleOverlay } from './components/SkyReticleOverlay';
import { SolarLunarViewport } from './simulation/SolarLunarViewport';
import {
  MEAN_MOON_DISTANCE_KM,
  computeFullTelemetry,
  solvePinpointLocation,
} from './simulation/astronomy';
import type {
  PinpointInput,
  PinpointResult,
  SimulationState,
} from './simulation/types';
import { hapticConfirm, hapticTap } from './utils/haptic';

const INITIAL_STATE: SimulationState = {
  isPlaying: true,
  speedMultiplier: 0.5,
  earthOrbitDeg: 0,
  earthSpinDeg: 0,
  earthTiltEnabled: true,
  moonPhaseDeg: 115,
  moonTiltEnabled: true,
  moonTidalLock: true,
  moonFreeSpinDeg: 0,
  moonDistanceKm: MEAN_MOON_DISTANCE_KM,
  showGlobeLabels: true,
  showLaserRays: true,
  showOrbitGuides: true,
  showEclipseCones: false,
  cameraPreset: 'earth-moon',
  observerLatDeg: 24,
  observerLonDeg: 45,
  atmosphereOpticsEnabled: true,
  earthshinePct: 8,
  lunarReliefContrast: 1.0,
  lunarViewZoom: 1.0,
};

const INITIAL_PINPOINT_INPUT: PinpointInput = {
  targetGlowPct: 45,
  targetTiltDeg: -35,
  phasePreference: 'auto',
};

export default function App() {
  const [simState, setSimState] = useState<SimulationState>(INITIAL_STATE);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [pinpointInput, setPinpointInput] = useState<PinpointInput>(
    INITIAL_PINPOINT_INPUT
  );
  const [lastPinpointResult, setLastPinpointResult] =
    useState<PinpointResult | null>(null);

  const simStateRef = useRef(simState);
  simStateRef.current = simState;

  const telemetry = useMemo(() => computeFullTelemetry(simState), [simState]);

  const handlePatchState = useCallback((patch: Partial<SimulationState>) => {
    setSimState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleReset = useCallback(() => {
    setSimState(INITIAL_STATE);
    setPinpointInput(INITIAL_PINPOINT_INPUT);
    setLastPinpointResult(null);
  }, []);

  const handleTickState = useCallback((deltaSec: number) => {
    const current = simStateRef.current;
    if (!current.isPlaying) return;

    const spd = current.speedMultiplier;
    setSimState((prev) => {
      if (!prev.isPlaying) return prev;
      return {
        ...prev,
        earthOrbitDeg: (prev.earthOrbitDeg + deltaSec * 0.65 * spd) % 360,
        earthSpinDeg: (prev.earthSpinDeg + deltaSec * 7.5 * spd) % 360,
        moonPhaseDeg: (prev.moonPhaseDeg + deltaSec * 2.2 * spd) % 360,
        moonFreeSpinDeg: prev.moonTidalLock
          ? prev.moonFreeSpinDeg
          : (prev.moonFreeSpinDeg + deltaSec * 12 * spd) % 360,
      };
    });
  }, []);

  const handleGlobeClick = useCallback((latDeg: number, lonDeg: number) => {
    hapticTap();
    setSimState((prev) => ({
      ...prev,
      observerLatDeg: latDeg,
      observerLonDeg: lonDeg,
    }));
  }, []);

  const handleSolvePinpoint = useCallback(() => {
    const current = simStateRef.current;
    const result = solvePinpointLocation(current, pinpointInput);
    setLastPinpointResult(result);
    setSimState((prev) => ({
      ...prev,
      isPlaying: false,
      moonPhaseDeg: result.moonPhaseDeg,
      observerLatDeg: result.latDeg,
      observerLonDeg: result.lonDeg,
      showLaserRays: true,
      cameraPreset:
        prev.cameraPreset === 'sky-view' ? 'sky-view' : 'laser-pinpoint',
    }));
  }, [pinpointInput]);

  const handleJumpToSubLunar = useCallback(() => {
    hapticConfirm();
    setSimState((prev) => ({
      ...prev,
      observerLatDeg: Number(telemetry.subLunarLatDeg.toFixed(1)),
      observerLonDeg: Number(telemetry.subLunarLonDeg.toFixed(1)),
    }));
  }, [telemetry.subLunarLatDeg, telemetry.subLunarLonDeg]);

  // Keyboard shortcut 'H' to toggle controls for full-screen inspection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setControlsVisible((v) => !v);
      } else if (e.key === ' ') {
        e.preventDefault();
        setSimState((prev) => ({ ...prev, isPlaying: !prev.isPlaying }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main className="relative w-full h-full bg-black overflow-hidden">
      <SolarLunarViewport
        simState={simState}
        onTickState={handleTickState}
        onGlobeClick={handleGlobeClick}
      />

      {simState.cameraPreset === 'sky-view' && (
        <SkyReticleOverlay
          telemetry={telemetry}
          observerLatDeg={simState.observerLatDeg}
          observerLonDeg={simState.observerLonDeg}
          onJumpToSubLunar={handleJumpToSubLunar}
        />
      )}

      <ControlDock
        simState={simState}
        telemetry={telemetry}
        controlsVisible={controlsVisible}
        onToggleControls={() => setControlsVisible((v) => !v)}
        onPatchState={handlePatchState}
        onReset={handleReset}
        pinpointInput={pinpointInput}
        onChangePinpointInput={(patch) =>
          setPinpointInput((prev) => ({ ...prev, ...patch }))
        }
        lastPinpointResult={lastPinpointResult}
        onSolvePinpoint={handleSolvePinpoint}
      />
    </main>
  );
}
