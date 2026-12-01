export type CameraPreset =
  | 'free'
  | 'earth-moon'
  | 'sky-view'
  | 'sun-view'
  | 'laser-pinpoint';

export type EclipseState =
  | 'none'
  | 'lunar-penumbral'
  | 'lunar-partial'
  | 'lunar-total'
  | 'solar-partial'
  | 'solar-total';

export type PhasePreference = 'auto' | 'waxing' | 'waning';

export type SkyCondition = 'Night' | 'Twilight' | 'Daylight';

export interface SimulationState {
  isPlaying: boolean;
  speedMultiplier: number;
  earthOrbitDeg: number; // 0..360 around Sun
  earthSpinDeg: number; // 0..360 sidereal rotation
  earthTiltEnabled: boolean; // 23.4 deg vs 0 deg
  moonPhaseDeg: number; // 0 = New, 90 = First Quarter, 180 = Full, 270 = Third Quarter
  moonTiltEnabled: boolean; // 5.14 deg vs 0 deg eclipse plane
  moonTidalLock: boolean;
  moonFreeSpinDeg: number;
  moonDistanceKm: number; // 356400 (Perigee) .. 406700 (Apogee), default 384400
  showGlobeLabels: boolean;
  showLaserRays: boolean;
  showOrbitGuides: boolean;
  showEclipseCones: boolean;
  cameraPreset: CameraPreset;
  observerLatDeg: number; // -90..90
  observerLonDeg: number; // -180..180
  // Detailed lunar view optical settings
  atmosphereOpticsEnabled: boolean;
  earthshinePct: number; // 0..25
  lunarReliefContrast: number; // 0.5..2.0
  lunarViewZoom: number; // 1.0..2.0
}

export interface OpticalTelemetry {
  moonGlowPct: number; // 0..100 (after topocentric parallax & eclipse attenuation)
  geometricPhasePct: number; // 0..100
  apparentTiltDeg: number; // -90..+90 relative to observer local horizon
  brightLimbSide: 'Right' | 'Left' | 'Top' | 'Bottom';
  moonElevationDeg: number; // -90..+90 above observer local horizon
  moonAzimuthDeg: number; // 0..360 from North
  moonAboveHorizon: boolean;
  sunElevationDeg: number; // -90..+90 at observer location
  skyCondition: SkyCondition;
  airMass: number; // 1.0 (zenith) .. ~38 (horizon)
  lunarNorthSkyAngleDeg: number; // Parallactic field rotation of Moon's North pole in sky (0=up, 180=inverted)
  apparentSizeArcmin: number; // ~29.4' (Apogee) .. ~33.5' (Perigee)
  reflectionAngleDeg: number; // Sun-Moon-Observer half-angle (incident = reflected)
  parallaxShiftDeg: number; // Topocentric vs geocentric shift
  skySunDir: { x: number; y: number; z: number }; // Sun unit vector in observer sky plane (right, up, toward-observer)
  lunarShadowFactor: number; // 1 = full sun, <1 = penumbra/umbra eclipse
  eclipseState: EclipseState;
  eclipseCoveragePct: number;
  laserOccluded: boolean;
  observerRegion: string;
  subLunarLatDeg: number;
  subLunarLonDeg: number;
}

export interface PinpointInput {
  targetGlowPct: number; // 0..100
  targetTiltDeg: number; // -90..+90
  phasePreference: PhasePreference;
}

export interface PinpointResult {
  latDeg: number;
  lonDeg: number;
  moonPhaseDeg: number;
  achievedGlowPct: number;
  achievedTiltDeg: number;
  moonElevationDeg: number;
  tiltErrorDeg: number;
  regionName: string;
}
