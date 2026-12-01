import React, { useEffect, useMemo, useRef } from 'react';
import type { EclipseState, SkyCondition } from '../simulation/types';

interface MoonOpticalScaleProps {
  skySunDir: { x: number; y: number; z: number };
  glowPct: number;
  tiltDeg: number;
  eclipseState?: EclipseState;
  lunarShadowFactor?: number;
  lunarNorthSkyAngleDeg?: number;
  airMass?: number;
  skyCondition?: SkyCondition;
  atmosphereOpticsEnabled?: boolean;
  earthshinePct?: number;
  lunarReliefContrast?: number;
  apparentSizeArcmin?: number;
  viewZoom?: number;
  size?: number;
  caption?: string;
  showNorthMarker?: boolean;
  onClick?: () => void;
}

const MARIA = [
  { x: -0.26, y: 0.22, rx: 0.34, ry: 0.32, dark: 0.34 }, // Procellarum
  { x: -0.14, y: 0.42, rx: 0.24, ry: 0.20, dark: 0.32 }, // Imbrium
  { x: 0.24, y: 0.32, rx: 0.18, ry: 0.16, dark: 0.30 },  // Serenitatis
  { x: 0.38, y: 0.08, rx: 0.20, ry: 0.15, dark: 0.32 },  // Tranquillitatis
  { x: 0.56, y: 0.20, rx: 0.11, ry: 0.10, dark: 0.33 },  // Crisium
  { x: -0.20, y: -0.22, rx: 0.18, ry: 0.15, dark: 0.24 }, // Nubium
  { x: 0.18, y: -0.20, rx: 0.14, ry: 0.12, dark: 0.22 },  // Nectaris
];

// Deterministic lunar surface albedo in selenographic coordinates (sx, sy)
function sampleLunarAlbedo(sx: number, sy: number, reliefContrast: number): number {
  const hash =
    Math.sin(sx * 27.3 + sy * 41.7) * 0.042 +
    Math.cos(sx * 63.1 - sy * 53.9) * 0.032 +
    Math.sin(sx * 112.0 + sy * 88.0) * 0.018;
  let alb = 0.85 + hash * reliefContrast;

  for (let m = 0; m < MARIA.length; m++) {
    const mp = MARIA[m];
    const mx = (sx - mp.x) / mp.rx;
    const my = (sy - mp.y) / mp.ry;
    const d2 = mx * mx + my * my;
    if (d2 < 1) {
      const w = (1 - d2) * (1 - d2);
      alb -= mp.dark * w * (0.65 + 0.35 * reliefContrast);
    }
  }

  // Tycho bright ray crater at southern highland (~ -0.14, -0.68)
  const tx = sx + 0.14;
  const ty = sy + 0.68;
  const td = Math.hypot(tx, ty);
  if (td < 0.24) {
    alb += (1 - td / 0.24) * 0.12 * reliefContrast;
  }

  return Math.max(0.24, Math.min(0.99, alb));
}

function buildDiskGeometryCache(pixelSize: number, diskScale: number): {
  nxArr: Float32Array;
  nyArr: Float32Array;
  nzArr: Float32Array;
  edgeAlpha: Float32Array;
} {
  const total = pixelSize * pixelSize;
  const nxArr = new Float32Array(total);
  const nyArr = new Float32Array(total);
  const nzArr = new Float32Array(total);
  const edgeAlpha = new Float32Array(total);

  const half = pixelSize * 0.5;
  const diskRadius = (half - 2) * diskScale;

  for (let py = 0; py < pixelSize; py++) {
    for (let px = 0; px < pixelSize; px++) {
      const idx = py * pixelSize + px;
      const dx = (px + 0.5 - half) / diskRadius;
      const dy = -(py + 0.5 - half) / diskRadius;
      const rSq = dx * dx + dy * dy;

      if (rSq >= 1.04) {
        edgeAlpha[idx] = 0;
        continue;
      }

      const r = Math.sqrt(rSq);
      const aa = Math.max(0, Math.min(1, (1.0 - r) * diskRadius * 0.85 + 0.5));
      edgeAlpha[idx] = aa;

      const clampedRSq = Math.min(0.9999, rSq);
      nxArr[idx] = dx;
      nyArr[idx] = dy;
      nzArr[idx] = Math.sqrt(1 - clampedRSq);
    }
  }

  return { nxArr, nyArr, nzArr, edgeAlpha };
}

export const MoonOpticalScale: React.FC<MoonOpticalScaleProps> = ({
  skySunDir,
  glowPct,
  tiltDeg,
  eclipseState = 'none',
  lunarShadowFactor = 1,
  lunarNorthSkyAngleDeg = 0,
  airMass = 1.2,
  skyCondition = 'Night',
  atmosphereOpticsEnabled = true,
  earthshinePct = 8,
  lunarReliefContrast = 1.0,
  apparentSizeArcmin = 31.1,
  viewZoom = 1.0,
  size = 56,
  caption,
  showNorthMarker = false,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pixelSize = size * 2;

  // Scale disk radius softly with Perigee/Apogee apparent angular size & viewZoom
  const diskScale = useMemo(() => {
    const sizeFactor = apparentSizeArcmin / 31.1;
    return Math.min(0.98, Math.max(0.55, 0.82 * sizeFactor * Math.min(1.18, 0.85 + viewZoom * 0.15)));
  }, [apparentSizeArcmin, viewZoom]);

  const diskCache = useMemo(
    () => buildDiskGeometryCache(pixelSize, diskScale),
    [pixelSize, diskScale]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(pixelSize, pixelSize);
    const data = imgData.data;

    // Normalize sun direction in observer sky frame
    const len = Math.hypot(skySunDir.x, skySunDir.y, skySunDir.z) || 1;
    const sx = skySunDir.x / len;
    const sy = skySunDir.y / len;
    const sz = skySunDir.z / len;

    // Parallactic rotation of Moon's surface features (maria/craters) in observer's sky
    // If lunarNorthSkyAngleDeg = +180 (Southern Hemisphere), maria flip upside down!
    const northRad = (lunarNorthSkyAngleDeg * Math.PI) / 180;
    const cosN = Math.cos(northRad);
    const sinN = Math.sin(northRad);

    // Atmospheric extinction & Rayleigh horizon reddening
    let atmR = 1.0;
    let atmG = 1.0;
    let atmB = 1.0;
    let skyBgR = 5;
    let skyBgG = 8;
    let skyBgB = 15;

    if (atmosphereOpticsEnabled) {
      const amExcess = Math.max(0, airMass - 1.0);
      atmR = Math.exp(-0.022 * amExcess);
      atmG = Math.exp(-0.068 * amExcess);
      atmB = Math.exp(-0.155 * amExcess);
      // Normalize brightness gently so horizon moon remains legible while glowing amber-orange
      const boost = 1 / Math.max(0.45, atmR);
      atmR = Math.min(1.0, atmR * boost * 0.96);
      atmG = Math.min(1.0, atmG * boost * 0.94);
      atmB = Math.min(1.0, atmB * boost * 0.92);

      if (skyCondition === 'Daylight') {
        skyBgR = 44;
        skyBgG = 88;
        skyBgB = 138;
      } else if (skyCondition === 'Twilight') {
        skyBgR = 17;
        skyBgG = 28;
        skyBgB = 56;
      }
    }

    const { nxArr, nyArr, nzArr, edgeAlpha } = diskCache;
    const isLunarEclipse =
      eclipseState === 'lunar-penumbral' ||
      eclipseState === 'lunar-partial' ||
      eclipseState === 'lunar-total';
    const shadowF = isLunarEclipse ? lunarShadowFactor : 1;
    const copperAmt = isLunarEclipse ? Math.max(0, 1 - shadowF) : 0;
    const earthshineBase = Math.max(0, Math.min(0.28, earthshinePct / 100));

    const total = pixelSize * pixelSize;
    for (let i = 0; i < total; i++) {
      const alpha = edgeAlpha[i];
      if (alpha <= 0) {
        data[i * 4] = skyBgR;
        data[i * 4 + 1] = skyBgG;
        data[i * 4 + 2] = skyBgB;
        data[i * 4 + 3] = atmosphereOpticsEnabled && skyCondition !== 'Night' ? 255 : 0;
        continue;
      }

      const nx = nxArr[i];
      const ny = nyArr[i];
      const nz = nzArr[i];

      // Rotate disk coordinates into Moon's selenographic frame
      const selX = nx * cosN - ny * sinN;
      const selY = nx * sinN + ny * cosN;
      const alb = sampleLunarAlbedo(selX, selY, lunarReliefContrast);

      // Cosine of solar incidence angle on 3D spherical Moon
      const mu0 = nx * sx + ny * sy + nz * sz;

      // Lommel-Seeliger lunar photometric curve with terminator relief
      let directLit = 0;
      if (mu0 > -0.02) {
        const smoothMu = Math.max(0, (mu0 + 0.02) / 1.02);
        const ls = (smoothMu * 1.48) / (smoothMu + 0.34 * nz + 0.14);
        const termBlend = Math.min(1, (mu0 + 0.02) / 0.045);
        directLit = Math.min(1, ls) * termBlend;
      }

      const sunLit = directLit * shadowF;
      const moonLum = Math.min(1, earthshineBase + sunLit * 0.94) * alb;

      // Apply atmospheric extinction color shift
      let r = moonLum * 246 * atmR;
      let g = moonLum * 242 * atmG;
      let b = moonLum * 234 * atmB;

      // Daytime sky scattering adds foreground blue sky veil across the lunar disk
      if (atmosphereOpticsEnabled && skyCondition === 'Daylight') {
        r = Math.min(255, r * 0.85 + skyBgR * 0.9);
        g = Math.min(255, g * 0.85 + skyBgG * 0.9);
        b = Math.min(255, b * 0.85 + skyBgB * 0.9);
      } else if (atmosphereOpticsEnabled && skyCondition === 'Twilight') {
        r = Math.min(255, r + skyBgR * 0.45);
        g = Math.min(255, g + skyBgG * 0.45);
        b = Math.min(255, b + skyBgB * 0.45);
      }

      if (copperAmt > 0.02 && directLit > 0.01) {
        const blood = directLit * copperAmt * alb;
        r = r * (1 - copperAmt * 0.4) + blood * 188;
        g = g * (1 - copperAmt * 0.72) + blood * 54;
        b = b * (1 - copperAmt * 0.85) + blood * 24;
      }

      // Blend smoothly with sky background at limb
      const outR = skyBgR * (1 - alpha) + r * alpha;
      const outG = skyBgG * (1 - alpha) + g * alpha;
      const outB = skyBgB * (1 - alpha) + b * alpha;

      data[i * 4] = Math.min(255, Math.round(outR));
      data[i * 4 + 1] = Math.min(255, Math.round(outG));
      data[i * 4 + 2] = Math.min(255, Math.round(outB));
      data[i * 4 + 3] =
        atmosphereOpticsEnabled && skyCondition !== 'Night'
          ? 255
          : Math.round(alpha * 255);
    }

    ctx.putImageData(imgData, 0, 0);
  }, [
    diskCache,
    pixelSize,
    skySunDir.x,
    skySunDir.y,
    skySunDir.z,
    eclipseState,
    lunarShadowFactor,
    lunarNorthSkyAngleDeg,
    airMass,
    skyCondition,
    atmosphereOpticsEnabled,
    earthshinePct,
    lunarReliefContrast,
  ]);

  // SVG perimeter bright-limb tilt pointer
  const limbAngleRad = Math.atan2(skySunDir.y, skySunDir.x);
  const limbLen = Math.hypot(skySunDir.x, skySunDir.y);
  const ringR = size * 0.5 - 2;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const indX = cx + Math.cos(limbAngleRad) * (ringR - 1);
  const indY = cy - Math.sin(limbAngleRad) * (ringR - 1);

  // Lunar North pole indicator position on outer dial
  const northDialRad = ((90 - lunarNorthSkyAngleDeg) * Math.PI) / 180;
  const nX = cx + Math.cos(northDialRad) * (ringR - 5);
  const nY = cy - Math.sin(northDialRad) * (ringR - 5);

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`flex items-center gap-2.5 shrink-0 text-left ${
        onClick
          ? 'rounded-xl pr-1.5 py-0.5 hover:bg-slate-900/80 active:scale-[0.98] transition-all cursor-pointer'
          : ''
      }`}
      title={`Moon Glow ${glowPct.toFixed(1)}% · Apparent Tilt ${tiltDeg >= 0 ? '+' : ''}${tiltDeg.toFixed(1)}°`}
    >
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <canvas
          ref={canvasRef}
          width={pixelSize}
          height={pixelSize}
          className="w-full h-full rounded-full overflow-hidden"
          style={{ padding: 5 }}
        />

        {/* Surrounding Optical Tilt Degree Scale */}
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx={cx}
            cy={cy}
            r={ringR}
            fill="none"
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth={1}
          />
          {[-90, -60, -30, 0, 30, 60, 90].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const isMajor = deg === 0 || Math.abs(deg) === 90;
            const tickLen = isMajor ? 3.5 : 2;
            const x1R = cx + Math.cos(rad) * (ringR - tickLen);
            const y1R = cy - Math.sin(rad) * (ringR - tickLen);
            const x2R = cx + Math.cos(rad) * ringR;
            const y2R = cy - Math.sin(rad) * ringR;

            const x1L = cx - Math.cos(rad) * (ringR - tickLen);
            const y1L = cy - Math.sin(rad) * (ringR - tickLen);
            const x2L = cx - Math.cos(rad) * ringR;
            const y2L = cy - Math.sin(rad) * ringR;

            const stroke =
              deg === 0
                ? 'rgba(56, 189, 248, 0.72)'
                : Math.abs(deg) === 90
                ? 'rgba(245, 158, 11, 0.72)'
                : 'rgba(148, 163, 184, 0.35)';

            return (
              <g key={deg}>
                <line
                  x1={x1R}
                  y1={y1R}
                  x2={x2R}
                  y2={y2R}
                  stroke={stroke}
                  strokeWidth={isMajor ? 1.25 : 0.85}
                />
                {Math.abs(deg) !== 90 && (
                  <line
                    x1={x1L}
                    y1={y1L}
                    x2={x2L}
                    y2={y2L}
                    stroke={stroke}
                    strokeWidth={isMajor ? 1.25 : 0.85}
                  />
                )}
              </g>
            );
          })}

          {showNorthMarker && (
            <text
              x={nX}
              y={nY}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#38bdf8"
              fontSize="7.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              N
            </text>
          )}

          {limbLen > 0.04 && (
            <circle
              cx={indX}
              cy={indY}
              r={2.5}
              fill="#ef4444"
              stroke="#090d16"
              strokeWidth={0.8}
            />
          )}
        </svg>
      </div>

      <div className="flex flex-col justify-center leading-tight">
        {caption && (
          <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
            {caption}
          </span>
        )}
        <span className="text-xs font-mono-tabular font-semibold text-slate-100 whitespace-nowrap">
          {glowPct.toFixed(1)}%
        </span>
        <span className="text-[11px] font-mono-tabular text-amber-300 whitespace-nowrap">
          {tiltDeg >= 0 ? '+' : ''}
          {tiltDeg.toFixed(1)}°
        </span>
      </div>
    </Wrapper>
  );
};
