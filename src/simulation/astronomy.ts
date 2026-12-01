import * as THREE from 'three';
import type {
  EclipseState,
  OpticalTelemetry,
  PinpointInput,
  PinpointResult,
  SimulationState,
  SkyCondition,
} from './types';

export const MEAN_MOON_DISTANCE_KM = 384400;

export const SUN_RADIUS = 5.2;
export const EARTH_ORBIT_RADIUS = 92.0;
export const EARTH_RADIUS = 1.5;
export const MOON_ORBIT_RADIUS = 27.0;
export const MOON_RADIUS = 0.44;
export const EARTH_OBLIQUITY_DEG = 23.4;
export const MOON_INCLINATION_DEG = 5.14;
// Calibrated solar angular half-angle (~0.45 deg) so umbra & penumbra cones are visually distinct
// while 5.14 deg inclination cleanly clears Earth's penumbra at Full Moon.
export const SOLAR_HALF_ANGLE_TAN = Math.tan(THREE.MathUtils.degToRad(0.45));

export interface SystemTransforms {
  sunPos: THREE.Vector3;
  earthPos: THREE.Vector3;
  earthTiltQuat: THREE.Quaternion; // Axial obliquity only
  earthWorldQuat: THREE.Quaternion; // Obliquity * Spin
  moonPos: THREE.Vector3;
  moonWorldQuat: THREE.Quaternion;
  sunToEarthDir: THREE.Vector3;
}

const _zAxis = new THREE.Vector3(0, 0, 1);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _tmpMat = new THREE.Matrix4();
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();

export function latLonToLocalVec3(
  latDeg: number,
  lonDeg: number,
  radius: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const lon = THREE.MathUtils.degToRad(lonDeg);
  const cosLat = Math.cos(lat);
  return out.set(
    radius * cosLat * Math.cos(lon),
    radius * Math.sin(lat),
    -radius * cosLat * Math.sin(lon)
  );
}

export function localVec3ToLatLon(v: THREE.Vector3): { latDeg: number; lonDeg: number } {
  const len = v.length();
  if (len < 1e-8) return { latDeg: 0, lonDeg: 0 };
  const ny = THREE.MathUtils.clamp(v.y / len, -1, 1);
  const latDeg = THREE.MathUtils.radToDeg(Math.asin(ny));
  const lonDeg = THREE.MathUtils.radToDeg(Math.atan2(-v.z, v.x));
  return { latDeg, lonDeg };
}

export function computeSystemTransforms(
  state: Pick<
    SimulationState,
    | 'earthOrbitDeg'
    | 'earthSpinDeg'
    | 'earthTiltEnabled'
    | 'moonPhaseDeg'
    | 'moonTiltEnabled'
    | 'moonTidalLock'
    | 'moonFreeSpinDeg'
  > & { moonDistanceKm?: number }
): SystemTransforms {
  const sunPos = new THREE.Vector3(0, 0, 0);

  const earthOrbRad = THREE.MathUtils.degToRad(state.earthOrbitDeg);
  const earthPos = new THREE.Vector3(
    EARTH_ORBIT_RADIUS * Math.cos(earthOrbRad),
    0,
    -EARTH_ORBIT_RADIUS * Math.sin(earthOrbRad)
  );

  const sunToEarthDir = earthPos.clone().sub(sunPos).normalize();

  // Fixed inertial axial tilt (23.4 deg around Z axis)
  const tiltRad = state.earthTiltEnabled
    ? THREE.MathUtils.degToRad(EARTH_OBLIQUITY_DEG)
    : 0;
  const earthTiltQuat = new THREE.Quaternion().setFromAxisAngle(_zAxis, tiltRad);
  const spinRad = THREE.MathUtils.degToRad(state.earthSpinDeg);
  const spinQuat = new THREE.Quaternion().setFromAxisAngle(_yAxis, spinRad);
  const earthWorldQuat = earthTiltQuat.clone().multiply(spinQuat);

  // Moon orbital position relative to Earth.
  // moonPhaseDeg = 0 is New Moon (direction toward Sun = -sunToEarthDir).
  // moonPhaseDeg = 180 is Full Moon (direction away from Sun = +sunToEarthDir).
  const phaseRad = THREE.MathUtils.degToRad(state.moonPhaseDeg);
  const incRad = state.moonTiltEnabled
    ? THREE.MathUtils.degToRad(MOON_INCLINATION_DEG)
    : 0;

  const distScale = (state.moonDistanceKm ?? MEAN_MOON_DISTANCE_KM) / MEAN_MOON_DISTANCE_KM;
  const scaledOrbitRadius = MOON_ORBIT_RADIUS * distScale;

  // Tangential axis perpendicular to sunToEarthDir in the ecliptic plane:
  // u_tangent = up x sunToEarthDir (points in prograde Earth orbit direction)
  const dirFromEarthToSun = sunToEarthDir.clone().negate();
  const progradeTangent = new THREE.Vector3().crossVectors(_up, sunToEarthDir).normalize();

  // Inclined plane basis:
  // At phaseRad = 0 (New Moon): cos(0) = 1 -> along dirFromEarthToSun tilted by -incRad in Y
  // At phaseRad = PI (Full Moon): cos(PI) = -1 -> along +sunToEarthDir tilted by +incRad in Y
  const radialX = Math.cos(phaseRad);
  const tangZ = Math.sin(phaseRad);

  const moonRel = new THREE.Vector3()
    .addScaledVector(dirFromEarthToSun, radialX * Math.cos(incRad))
    .addScaledVector(progradeTangent, tangZ)
    .addScaledVector(_up, -radialX * Math.sin(incRad))
    .multiplyScalar(scaledOrbitRadius);

  const moonPos = earthPos.clone().add(moonRel);

  // Moon orientation
  const moonWorldQuat = new THREE.Quaternion();
  if (state.moonTidalLock) {
    // Near-side (+X in Moon local space, matching prime meridian u=0.5) faces Earth
    const toEarth = earthPos.clone().sub(moonPos).normalize();
    // Construct basis where local +X points toEarth, local +Y approximates orbital normal
    const orbitNormal = new THREE.Vector3()
      .crossVectors(dirFromEarthToSun, progradeTangent)
      .normalize();
    const localZ = new THREE.Vector3().crossVectors(toEarth, orbitNormal).normalize();
    const localY = new THREE.Vector3().crossVectors(localZ, toEarth).normalize();
    _tmpMat.makeBasis(toEarth, localY, localZ);
    moonWorldQuat.setFromRotationMatrix(_tmpMat);
  } else {
    moonWorldQuat.setFromAxisAngle(
      _yAxis,
      THREE.MathUtils.degToRad(state.moonFreeSpinDeg)
    );
  }

  return {
    sunPos,
    earthPos,
    earthTiltQuat,
    earthWorldQuat,
    moonPos,
    moonWorldQuat,
    sunToEarthDir,
  };
}

export function computeEclipseMetrics(transforms: SystemTransforms): {
  eclipseState: EclipseState;
  eclipseCoveragePct: number;
  lunarShadowFactor: number; // 1 = full sun, 0 = total umbra
  solarShadowFactor: number; // 1 = full sun, 0 = total umbra on Earth sub-solar region
  laserOccluded: boolean;
} {
  const { sunPos, earthPos, moonPos } = transforms;

  // 1. Check Lunar Eclipse (Earth shadows Moon)
  const sunToEarth = earthPos.clone().sub(sunPos);
  const distSE = sunToEarth.length();
  const axisSE = sunToEarth.clone().divideScalar(distSE);

  const earthToMoon = moonPos.clone().sub(earthPos);
  const zMoon = earthToMoon.dot(axisSE);

  let lunarShadowFactor = 1;
  let lunarCoverage = 0;
  let lunarType: 'none' | 'penumbral' | 'partial' | 'total' = 'none';
  let laserOccluded = false;

  if (zMoon > 0) {
    const perpDist = earthToMoon.clone().addScaledVector(axisSE, -zMoon).length();
    const umbraR = Math.max(0.01, EARTH_RADIUS - zMoon * SOLAR_HALF_ANGLE_TAN);
    const penumbraR = EARTH_RADIUS + zMoon * SOLAR_HALF_ANGLE_TAN;

    // Exact center-ray occlusion by Earth sphere for the incoming red laser beam
    const sunToMoon = moonPos.clone().sub(sunPos);
    const distSM = sunToMoon.length();
    const axisSM = sunToMoon.clone().divideScalar(distSM);
    const projEarthOnSM = earthPos.clone().sub(sunPos).dot(axisSM);
    if (projEarthOnSM > 0 && projEarthOnSM < distSM) {
      const closestPerp = earthPos
        .clone()
        .sub(sunPos)
        .addScaledVector(axisSM, -projEarthOnSM)
        .length();
      if (closestPerp <= EARTH_RADIUS) {
        laserOccluded = true;
      }
    }

    if (perpDist <= umbraR - MOON_RADIUS) {
      lunarShadowFactor = 0.04;
      lunarCoverage = 100;
      lunarType = 'total';
    } else if (perpDist < umbraR + MOON_RADIUS) {
      const frac = THREE.MathUtils.clamp(
        (umbraR + MOON_RADIUS - perpDist) / (2 * MOON_RADIUS),
        0,
        1
      );
      lunarShadowFactor = THREE.MathUtils.lerp(0.6, 0.05, frac);
      lunarCoverage = 40 + frac * 60;
      lunarType = frac > 0.92 ? 'total' : 'partial';
    } else if (perpDist < penumbraR + MOON_RADIUS) {
      const frac = THREE.MathUtils.clamp(
        (penumbraR + MOON_RADIUS - perpDist) / (penumbraR + MOON_RADIUS - umbraR + MOON_RADIUS),
        0,
        1
      );
      lunarShadowFactor = THREE.MathUtils.lerp(1.0, 0.6, frac);
      lunarCoverage = frac * 40;
      lunarType = 'penumbral';
    }
  }

  // 2. Check Solar Eclipse (Moon shadows Earth)
  const sunToMoon = moonPos.clone().sub(sunPos);
  const distSM = sunToMoon.length();
  const axisSM = sunToMoon.clone().divideScalar(distSM);
  const moonToEarth = earthPos.clone().sub(moonPos);
  const zEarth = moonToEarth.dot(axisSM);

  let solarShadowFactor = 1;
  let solarCoverage = 0;
  let solarType: 'none' | 'partial' | 'total' = 'none';

  if (zEarth > 0) {
    const perpDist = moonToEarth.clone().addScaledVector(axisSM, -zEarth).length();
    const umbraR = Math.max(0.01, MOON_RADIUS - zEarth * SOLAR_HALF_ANGLE_TAN);
    const penumbraR = MOON_RADIUS + zEarth * SOLAR_HALF_ANGLE_TAN;

    if (perpDist < EARTH_RADIUS + umbraR) {
      solarType = 'total';
      solarShadowFactor = 0.1;
      solarCoverage = 100;
    } else if (perpDist < EARTH_RADIUS + penumbraR) {
      solarType = 'partial';
      const frac = THREE.MathUtils.clamp(
        (EARTH_RADIUS + penumbraR - perpDist) / (penumbraR - umbraR),
        0,
        1
      );
      solarShadowFactor = THREE.MathUtils.lerp(1.0, 0.45, frac);
      solarCoverage = Math.round(frac * 85);
    }
  }

  let eclipseState: EclipseState = 'none';
  let eclipseCoveragePct = 0;

  if (lunarType !== 'none') {
    eclipseState = `lunar-${lunarType}` as EclipseState;
    eclipseCoveragePct = lunarCoverage;
  } else if (solarType !== 'none') {
    eclipseState = `solar-${solarType}` as EclipseState;
    eclipseCoveragePct = solarCoverage;
  }

  return {
    eclipseState,
    eclipseCoveragePct,
    lunarShadowFactor,
    solarShadowFactor,
    laserOccluded,
  };
}

export function evaluateObserverOptics(
  transforms: SystemTransforms,
  latDeg: number,
  lonDeg: number,
  lunarShadowFactor = 1,
  moonDistanceKm = MEAN_MOON_DISTANCE_KM
): {
  observerWorldPos: THREE.Vector3;
  zenithDir: THREE.Vector3;
  moonGlowPct: number;
  geometricPhasePct: number;
  apparentTiltDeg: number;
  brightLimbSide: 'Right' | 'Left' | 'Top' | 'Bottom';
  moonElevationDeg: number;
  moonAzimuthDeg: number;
  moonAboveHorizon: boolean;
  sunElevationDeg: number;
  skyCondition: SkyCondition;
  airMass: number;
  lunarNorthSkyAngleDeg: number;
  apparentSizeArcmin: number;
  reflectionAngleDeg: number;
  parallaxShiftDeg: number;
  skySunDir: { x: number; y: number; z: number };
} {
  const { sunPos, earthPos, earthWorldQuat, moonPos, moonWorldQuat } = transforms;

  // Observer world position & zenith vector
  const localPos = latLonToLocalVec3(latDeg, lonDeg, EARTH_RADIUS, _tmpVec);
  const zenithDir = localPos.clone().normalize().applyQuaternion(earthWorldQuat).normalize();
  const observerWorldPos = earthPos.clone().addScaledVector(zenithDir, EARTH_RADIUS);

  // Observer local East & North directions for azimuth
  const northPoleWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(earthWorldQuat).normalize();
  const eastDir = new THREE.Vector3().crossVectors(northPoleWorld, zenithDir);
  if (eastDir.lengthSq() < 1e-6) {
    eastDir.set(1, 0, 0);
  } else {
    eastDir.normalize();
  }
  const northDir = new THREE.Vector3().crossVectors(zenithDir, eastDir).normalize();

  // Line of sight from observer to Moon (topocentric) vs Earth center to Moon (geocentric)
  const topoToMoon = moonPos.clone().sub(observerWorldPos).normalize();
  const geoToMoon = moonPos.clone().sub(earthPos).normalize();
  const parallaxShiftDeg = THREE.MathUtils.radToDeg(
    Math.acos(THREE.MathUtils.clamp(topoToMoon.dot(geoToMoon), -1, 1))
  );

  // Elevation above local horizon
  const sinElev = THREE.MathUtils.clamp(topoToMoon.dot(zenithDir), -1, 1);
  const moonElevationDeg = THREE.MathUtils.radToDeg(Math.asin(sinElev));
  const moonAboveHorizon = moonElevationDeg > 0;

  // Sun elevation at observer for Day / Twilight / Night contrast
  const obsToSun = sunPos.clone().sub(observerWorldPos).normalize();
  const sunElevationDeg = THREE.MathUtils.radToDeg(
    Math.asin(THREE.MathUtils.clamp(obsToSun.dot(zenithDir), -1, 1))
  );
  let skyCondition: SkyCondition = 'Night';
  if (sunElevationDeg > 0) skyCondition = 'Daylight';
  else if (sunElevationDeg > -12) skyCondition = 'Twilight';

  // Kasten-Young Air Mass formula
  let airMass = 38.0;
  if (moonElevationDeg > 0) {
    const h = Math.max(0.2, moonElevationDeg);
    const sinH = Math.sin(THREE.MathUtils.degToRad(h));
    airMass = Math.min(
      38.0,
      1.0 / (sinH + 0.50572 * Math.pow(h + 6.07995, -1.6364))
    );
  }

  // Azimuth (0 = North, 90 = East, 180 = South, 270 = West)
  const projHorizon = topoToMoon.clone().addScaledVector(zenithDir, -sinElev);
  const northComp = projHorizon.dot(northDir);
  const eastComp = projHorizon.dot(eastDir);
  let moonAzimuthDeg = THREE.MathUtils.radToDeg(Math.atan2(eastComp, northComp));
  if (moonAzimuthDeg < 0) moonAzimuthDeg += 360;

  // Illumination fraction (Moon Glow %)
  const moonToSun = sunPos.clone().sub(moonPos).normalize();
  const moonToObserver = observerWorldPos.clone().sub(moonPos).normalize();
  const moonToEarth = earthPos.clone().sub(moonPos).normalize();

  const cosPhaseTopo = THREE.MathUtils.clamp(moonToSun.dot(moonToObserver), -1, 1);
  const cosPhaseGeo = THREE.MathUtils.clamp(moonToSun.dot(moonToEarth), -1, 1);

  const rawGlowPct = ((1 + cosPhaseTopo) * 0.5) * 100;
  const geometricPhasePct = ((1 + cosPhaseGeo) * 0.5) * 100;
  const moonGlowPct = rawGlowPct * lunarShadowFactor;

  // Optical reflection half-angle (incident = reflected at specular reflection normal)
  const reflectionAngleDeg = THREE.MathUtils.radToDeg(Math.acos(cosPhaseTopo)) * 0.5;

  // Apparent Moon Tilt (Parallactic angle of bright limb relative to local horizon)
  // Camera looking from observer toward Moon (forward = topoToMoon), with local horizon level:
  const skyRight = new THREE.Vector3().crossVectors(topoToMoon, zenithDir);
  if (skyRight.lengthSq() < 1e-6) {
    skyRight.copy(eastDir);
  } else {
    skyRight.normalize();
  }
  const skyUp = new THREE.Vector3().crossVectors(skyRight, topoToMoon).normalize();

  // Lunar North Pole projected onto observer's sky plane (gives real hemisphere rotation!)
  const moonNorthWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(moonWorldQuat).normalize();
  const lunarNorthSkyAngleDeg = THREE.MathUtils.radToDeg(
    Math.atan2(moonNorthWorld.dot(skyRight), moonNorthWorld.dot(skyUp))
  );

  // Project moonToSun onto observer's sky image plane perpendicular to topoToMoon
  const brightLimbProj = moonToSun
    .clone()
    .addScaledVector(topoToMoon, -moonToSun.dot(topoToMoon));
  const bx = brightLimbProj.dot(skyRight);
  const by = brightLimbProj.dot(skyUp);
  const sz = moonToSun.dot(topoToMoon.clone().negate());
  const sx = moonToSun.dot(skyRight);
  const sy = moonToSun.dot(skyUp);

  // Tilt angle in [-90, +90]:
  // +90 = Top-lit (umbrella/cap), 0 = Side-lit (vertical terminator), -90 = Bottom-lit (smile/boat)
  const apparentTiltDeg = THREE.MathUtils.radToDeg(Math.atan2(by, Math.abs(bx) + 1e-6));

  let brightLimbSide: 'Right' | 'Left' | 'Top' | 'Bottom' = 'Right';
  if (Math.abs(by) > Math.abs(bx) * 1.6) {
    brightLimbSide = by >= 0 ? 'Top' : 'Bottom';
  } else {
    brightLimbSide = bx >= 0 ? 'Right' : 'Left';
  }

  const apparentSizeArcmin = 31.07 * (MEAN_MOON_DISTANCE_KM / moonDistanceKm);

  return {
    observerWorldPos,
    zenithDir,
    moonGlowPct,
    geometricPhasePct,
    apparentTiltDeg,
    brightLimbSide,
    moonElevationDeg,
    moonAzimuthDeg,
    moonAboveHorizon,
    sunElevationDeg,
    skyCondition,
    airMass,
    lunarNorthSkyAngleDeg,
    apparentSizeArcmin,
    reflectionAngleDeg,
    parallaxShiftDeg,
    skySunDir: { x: sx, y: sy, z: sz },
  };
}

export function computeFullTelemetry(state: SimulationState): OpticalTelemetry {
  const transforms = computeSystemTransforms(state);
  const eclipse = computeEclipseMetrics(transforms);
  const optics = evaluateObserverOptics(
    transforms,
    state.observerLatDeg,
    state.observerLonDeg,
    eclipse.lunarShadowFactor,
    state.moonDistanceKm
  );

  // Sub-lunar point on Earth
  const earthToMoonWorld = transforms.moonPos.clone().sub(transforms.earthPos).normalize();
  const invEarthQuat = transforms.earthWorldQuat.clone().invert();
  const earthToMoonLocal = earthToMoonWorld.applyQuaternion(invEarthQuat);
  const subLunar = localVec3ToLatLon(earthToMoonLocal);

  return {
    moonGlowPct: optics.moonGlowPct,
    geometricPhasePct: optics.geometricPhasePct,
    apparentTiltDeg: optics.apparentTiltDeg,
    brightLimbSide: optics.brightLimbSide,
    moonElevationDeg: optics.moonElevationDeg,
    moonAzimuthDeg: optics.moonAzimuthDeg,
    moonAboveHorizon: optics.moonAboveHorizon,
    sunElevationDeg: optics.sunElevationDeg,
    skyCondition: optics.skyCondition,
    airMass: optics.airMass,
    lunarNorthSkyAngleDeg: optics.lunarNorthSkyAngleDeg,
    apparentSizeArcmin: optics.apparentSizeArcmin,
    reflectionAngleDeg: optics.reflectionAngleDeg,
    parallaxShiftDeg: optics.parallaxShiftDeg,
    skySunDir: optics.skySunDir,
    lunarShadowFactor: eclipse.lunarShadowFactor,
    eclipseState: eclipse.eclipseState,
    eclipseCoveragePct: eclipse.eclipseCoveragePct,
    laserOccluded: eclipse.laserOccluded,
    observerRegion: findNearestRegionName(state.observerLatDeg, state.observerLonDeg),
    subLunarLatDeg: subLunar.latDeg,
    subLunarLonDeg: subLunar.lonDeg,
  };
}

export function solveSkyEventSpinDeg(
  state: SimulationState,
  event: 'moonrise' | 'transit' | 'moonset'
): number {
  let bestSpin = state.earthSpinDeg;
  let bestScore = event === 'transit' ? -Infinity : Infinity;

  for (let deg = 0; deg < 360; deg += 1) {
    const t = computeSystemTransforms({ ...state, earthSpinDeg: deg });
    const res = evaluateObserverOptics(
      t,
      state.observerLatDeg,
      state.observerLonDeg,
      1,
      state.moonDistanceKm
    );

    if (event === 'transit') {
      if (res.moonElevationDeg > bestScore) {
        bestScore = res.moonElevationDeg;
        bestSpin = deg;
      }
    } else if (event === 'moonrise') {
      // Rising in East (Azimuth 0..180) near +4 deg above horizon
      const azPenalty = res.moonAzimuthDeg <= 180 ? 0 : 120;
      const score = Math.abs(res.moonElevationDeg - 4.0) + azPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestSpin = deg;
      }
    } else {
      // Setting in West (Azimuth 180..360) near +4 deg above horizon
      const azPenalty = res.moonAzimuthDeg >= 180 ? 0 : 120;
      const score = Math.abs(res.moonElevationDeg - 4.0) + azPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestSpin = deg;
      }
    }
  }

  return bestSpin;
}

export function solvePinpointLocation(
  state: SimulationState,
  input: PinpointInput
): PinpointResult {
  const targetGlow = THREE.MathUtils.clamp(input.targetGlowPct, 0, 100);
  const targetTilt = THREE.MathUtils.clamp(input.targetTiltDeg, -90, 90);

  // Determine waxing vs waning branch
  const isWaning =
    input.phasePreference === 'waning' ||
    (input.phasePreference === 'auto' && state.moonPhaseDeg > 180 && state.moonPhaseDeg < 360);

  // Solve moonPhaseDeg so geocentric illumination matches targetGlowPct
  // phase = 0 (New, 0%) -> 180 (Full, 100%) on waxing; 360 -> 180 on waning.
  let lo = 0;
  let hi = 180;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    const candidatePhase = isWaning ? 360 - mid : mid;
    const t = computeSystemTransforms({ ...state, moonPhaseDeg: candidatePhase });
    const moonToSun = t.sunPos.clone().sub(t.moonPos).normalize();
    const moonToEarth = t.earthPos.clone().sub(t.moonPos).normalize();
    const glow = ((1 + moonToSun.dot(moonToEarth)) * 0.5) * 100;
    if (glow < targetGlow) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const solvedHalfPhase = (lo + hi) * 0.5;
  const solvedMoonPhaseDeg = isWaning ? (360 - solvedHalfPhase) % 360 : solvedHalfPhase;

  const solvedTransforms = computeSystemTransforms({
    ...state,
    moonPhaseDeg: solvedMoonPhaseDeg,
  });
  const eclipse = computeEclipseMetrics(solvedTransforms);

  // Search Earth's surface (lat, lon) for best match to targetTilt & targetGlow where Moon is visible
  let bestLat = 0;
  let bestLon = 0;
  let bestScore = Infinity;

  const evaluateCandidate = (lat: number, lon: number): number => {
    const res = evaluateObserverOptics(
      solvedTransforms,
      lat,
      lon,
      eclipse.lunarShadowFactor
    );
    if (res.moonElevationDeg < 4) {
      return 1e6 + (4 - res.moonElevationDeg) * 100;
    }
    const tiltErr = Math.abs(res.apparentTiltDeg - targetTilt);
    const glowErr = Math.abs(res.moonGlowPct - targetGlow);
    // Prefer comfortable sky elevation (~32 deg) when multiple points share the same tilt locus
    const elevPreference = Math.abs(res.moonElevationDeg - 32) * 0.015;
    return tiltErr * 4.0 + glowErr * 0.6 + elevPreference;
  };

  // Coarse global search
  for (let lat = -82; lat <= 82; lat += 6) {
    for (let lon = -180; lon < 180; lon += 6) {
      const score = evaluateCandidate(lat, lon);
      if (score < bestScore) {
        bestScore = score;
        bestLat = lat;
        bestLon = lon;
      }
    }
  }

  // Multi-scale local refinement
  const steps = [2.0, 0.5, 0.12];
  for (const step of steps) {
    const centerLat = bestLat;
    const centerLon = bestLon;
    for (let dLat = -step * 3; dLat <= step * 3 + 1e-6; dLat += step) {
      const lat = THREE.MathUtils.clamp(centerLat + dLat, -86, 86);
      for (let dLon = -step * 3; dLon <= step * 3 + 1e-6; dLon += step) {
        let lon = centerLon + dLon;
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        const score = evaluateCandidate(lat, lon);
        if (score < bestScore) {
          bestScore = score;
          bestLat = lat;
          bestLon = lon;
        }
      }
    }
  }

  const finalOptics = evaluateObserverOptics(
    solvedTransforms,
    bestLat,
    bestLon,
    eclipse.lunarShadowFactor
  );

  return {
    latDeg: Number(bestLat.toFixed(2)),
    lonDeg: Number(bestLon.toFixed(2)),
    moonPhaseDeg: Number(solvedMoonPhaseDeg.toFixed(2)),
    achievedGlowPct: Number(finalOptics.moonGlowPct.toFixed(1)),
    achievedTiltDeg: Number(finalOptics.apparentTiltDeg.toFixed(1)),
    moonElevationDeg: Number(finalOptics.moonElevationDeg.toFixed(1)),
    tiltErrorDeg: Number(Math.abs(finalOptics.apparentTiltDeg - targetTilt).toFixed(2)),
    regionName: findNearestRegionName(bestLat, bestLon),
  };
}

export interface GeoPlace {
  name: string;
  lat: number;
  lon: number;
  isOcean?: boolean;
}

export const GLOBE_PLACES: GeoPlace[] = [
  { name: 'CANADA', lat: 57, lon: -106 },
  { name: 'UNITED STATES', lat: 39, lon: -98 },
  { name: 'MEXICO', lat: 23, lon: -102 },
  { name: 'GREENLAND', lat: 72, lon: -42 },
  { name: 'BRAZIL', lat: -12, lon: -52 },
  { name: 'ARGENTINA', lat: -36, lon: -64 },
  { name: 'CHILE', lat: -33, lon: -71 },
  { name: 'PERU', lat: -10, lon: -75 },
  { name: 'UNITED KINGDOM', lat: 54, lon: -2 },
  { name: 'FRANCE', lat: 46.5, lon: 2.5 },
  { name: 'SPAIN', lat: 40, lon: -4 },
  { name: 'GERMANY', lat: 51, lon: 10 },
  { name: 'ITALY', lat: 42.5, lon: 12.5 },
  { name: 'NORWAY', lat: 62, lon: 9 },
  { name: 'TURKEY', lat: 39, lon: 35 },
  { name: 'EGYPT', lat: 26, lon: 30 },
  { name: 'MOROCCO', lat: 32, lon: -6 },
  { name: 'NIGERIA', lat: 9, lon: 8 },
  { name: 'KENYA', lat: 0.5, lon: 38 },
  { name: 'SOUTH AFRICA', lat: -29, lon: 24 },
  { name: 'SAUDI ARABIA', lat: 24, lon: 45 },
  { name: 'IRAN', lat: 32, lon: 53 },
  { name: 'INDIA', lat: 22, lon: 79 },
  { name: 'RUSSIA', lat: 62, lon: 95 },
  { name: 'CHINA', lat: 35, lon: 104 },
  { name: 'MONGOLIA', lat: 47, lon: 104 },
  { name: 'JAPAN', lat: 36, lon: 138 },
  { name: 'THAILAND', lat: 15, lon: 101 },
  { name: 'INDONESIA', lat: -2, lon: 118 },
  { name: 'AUSTRALIA', lat: -25, lon: 134 },
  { name: 'NEW ZEALAND', lat: -42, lon: 173 },
  { name: 'ANTARCTICA', lat: -80, lon: 15 },
  { name: 'PACIFIC OCEAN', lat: 5, lon: -148, isOcean: true },
  { name: 'ATLANTIC OCEAN', lat: 18, lon: -38, isOcean: true },
  { name: 'INDIAN OCEAN', lat: -20, lon: 76, isOcean: true },
];

export function findNearestRegionName(latDeg: number, lonDeg: number): string {
  const target = latLonToLocalVec3(latDeg, lonDeg, 1, _tmpVec);
  let bestName = 'Open Ocean';
  let bestDot = -2;

  for (const place of GLOBE_PLACES) {
    const p = latLonToLocalVec3(place.lat, place.lon, 1, _tmpVec2);
    const d = target.dot(p);
    if (d > bestDot) {
      bestDot = d;
      bestName = place.name;
    }
  }

  // Title-case nicely for HUD display
  return bestName
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatLatLon(latDeg: number, lonDeg: number): string {
  const latH = latDeg >= 0 ? 'N' : 'S';
  const lonH = lonDeg >= 0 ? 'E' : 'W';
  return `${Math.abs(latDeg).toFixed(1)}°${latH}, ${Math.abs(lonDeg).toFixed(1)}°${lonH}`;
}
