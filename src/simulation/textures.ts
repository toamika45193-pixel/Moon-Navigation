import * as THREE from 'three';
import { GLOBE_PLACES } from './astronomy';

// Simplified real-world [lon, lat] landmass polygons
const LAND_POLYGONS: Array<{ name: string; points: [number, number][] }> = [
  {
    name: 'NorthAmerica',
    points: [
      [-168, 66], [-162, 70], [-140, 70], [-125, 72], [-105, 72], [-90, 70],
      [-80, 62], [-64, 60], [-55, 52], [-66, 44], [-75, 35], [-81, 25],
      [-83, 29], [-90, 29], [-97, 26], [-96, 19], [-87, 21], [-83, 10],
      [-78, 8], [-85, 11], [-92, 14], [-105, 20], [-110, 24], [-115, 31],
      [-122, 37], [-125, 48], [-136, 58], [-152, 60], [-162, 56], [-166, 61],
    ],
  },
  {
    name: 'Greenland',
    points: [
      [-55, 60], [-42, 60], [-32, 68], [-20, 75], [-24, 82], [-48, 83],
      [-68, 78], [-58, 70],
    ],
  },
  {
    name: 'CubaHispaniola',
    points: [[-85, 22], [-74, 20], [-75, 22], [-84, 23]],
  },
  {
    name: 'SouthAmerica',
    points: [
      [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
      [-41, -22], [-48, -28], [-54, -34], [-63, -40], [-68, -52], [-74, -53],
      [-74, -42], [-72, -30], [-71, -18], [-77, -12], [-81, -5], [-79, 2],
    ],
  },
  {
    name: 'UK',
    points: [[-6, 50], [1.5, 51], [1.5, 53], [-2, 58], [-6, 58], [-5, 54]],
  },
  {
    name: 'Iceland',
    points: [[-24, 64], [-14, 64], [-14, 66.5], [-24, 66.5]],
  },
  {
    name: 'Eurasia',
    points: [
      [-9, 36], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [10, 58],
      [5, 60], [12, 66], [24, 71], [32, 69], [44, 67], [60, 70], [74, 73],
      [104, 77], [135, 72], [170, 68], [176, 65], [162, 58], [156, 51],
      [142, 54], [135, 44], [129, 35], [126, 38], [121, 39], [122, 31],
      [118, 24], [109, 20], [108, 12], [103, 2], [100, 13], [96, 16],
      [90, 22], [80, 10], [77, 8], [72, 20], [66, 25], [57, 26], [50, 29],
      [58, 22], [53, 16], [44, 13], [35, 29], [36, 36], [27, 37], [26, 41],
      [23, 37], [18, 40], [14, 44], [12, 41], [15, 38], [9, 44], [3, 43],
      [-5, 36],
    ],
  },
  {
    name: 'Africa',
    points: [
      [-6, 36], [10, 37], [12, 33], [24, 32], [32, 31], [38, 22], [43, 12],
      [51, 11], [45, 2], [40, -10], [35, -24], [28, -33], [18, -35], [14, -22],
      [12, -12], [9, 4], [2, 6], [-8, 5], [-17, 15], [-17, 22], [-10, 30],
    ],
  },
  {
    name: 'Madagascar',
    points: [[44, -25], [47, -25], [50, -13], [48, -13], [44, -19]],
  },
  {
    name: 'Japan',
    points: [[130, 32], [136, 34], [141, 38], [145, 44], [141, 45], [139, 39], [131, 34]],
  },
  {
    name: 'Sumatra',
    points: [[95, 5], [105, -5], [106, -6], [97, 3]],
  },
  {
    name: 'Borneo',
    points: [[109, -3], [118, -3], [118, 6], [112, 3]],
  },
  {
    name: 'Java',
    points: [[105, -6.5], [114, -8], [114, -7], [106, -6]],
  },
  {
    name: 'Philippines',
    points: [[120, 14], [126, 8], [126, 18], [121, 18]],
  },
  {
    name: 'NewGuinea',
    points: [[132, -2], [141, -3], [150, -10], [143, -9], [135, -5]],
  },
  {
    name: 'Australia',
    points: [
      [114, -22], [122, -17], [130, -12], [136, -12], [137, -15], [142, -11],
      [146, -18], [153, -27], [150, -37], [141, -38], [135, -34], [129, -32],
      [121, -34], [115, -34], [113, -27],
    ],
  },
  {
    name: 'NewZealand',
    points: [[167, -46], [174, -41], [178, -37], [173, -35], [171, -42]],
  },
  {
    name: 'Antarctica',
    points: [
      [-180, -73], [-120, -74], [-75, -72], [-60, -64], [-40, -76], [0, -70],
      [60, -68], [120, -67], [165, -72], [180, -73], [180, -90], [-180, -90],
    ],
  },
];

function lonToX(lon: number, width: number): number {
  return ((lon + 180) / 360) * width;
}

function latToY(lat: number, height: number): number {
  return ((90 - lat) / 180) * height;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface EarthTextureBundle {
  colorWithLabels: THREE.CanvasTexture;
  colorClean: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createEarthTextures(
  maxAnisotropy: number,
  isSoftwareGl: boolean
): EarthTextureBundle {
  const width = isSoftwareGl ? 2048 : 4096;
  const height = isSoftwareGl ? 1024 : 2048;

  // 1. Base Earth canvas (oceans + continents + biomes)
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;
  const ctx = baseCanvas.getContext('2d')!;

  // Deep ocean gradient
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0.0, '#102742');
  oceanGrad.addColorStop(0.18, '#0b223d');
  oceanGrad.addColorStop(0.5, '#071b34');
  oceanGrad.addColorStop(0.82, '#0b223d');
  oceanGrad.addColorStop(1.0, '#102742');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle bathymetric ocean mottled noise
  const rng = seededRandom(4219);
  for (let i = 0; i < 650; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const rx = (20 + rng() * 90) * (width / 2048);
    const ry = (8 + rng() * 35) * (height / 1024);
    ctx.fillStyle = rng() > 0.5 ? 'rgba(20, 62, 102, 0.14)' : 'rgba(4, 16, 36, 0.16)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Helper to trace all landmass polygons
  const traceLand = (targetCtx: CanvasRenderingContext2D) => {
    targetCtx.beginPath();
    for (const poly of LAND_POLYGONS) {
      poly.points.forEach(([lon, lat], idx) => {
        const x = lonToX(lon, width);
        const y = latToY(lat, height);
        if (idx === 0) targetCtx.moveTo(x, y);
        else targetCtx.lineTo(x, y);
      });
      targetCtx.closePath();
    }
  };

  // Coastal shallow-water shelf glow
  ctx.save();
  traceLand(ctx);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(38, 128, 165, 0.35)';
  ctx.lineWidth = 14 * (width / 2048);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(65, 168, 196, 0.25)';
  ctx.lineWidth = 5 * (width / 2048);
  ctx.stroke();
  ctx.restore();

  // Fill continents with latitudinal biome gradient clipped to landmasses
  ctx.save();
  traceLand(ctx);
  ctx.clip();

  const landGrad = ctx.createLinearGradient(0, 0, 0, height);
  landGrad.addColorStop(0.0, '#dce5ef'); // Arctic ice
  landGrad.addColorStop(0.11, '#8ea396'); // Tundra
  landGrad.addColorStop(0.2, '#3d6346'); // Boreal forest
  landGrad.addColorStop(0.3, '#52774b'); // Temperate
  landGrad.addColorStop(0.37, '#b59c6b'); // Subtropical desert belt
  landGrad.addColorStop(0.47, '#2d5e37'); // Tropical rainforest
  landGrad.addColorStop(0.55, '#3b6d3c'); // Equatorial south
  landGrad.addColorStop(0.64, '#a6915f'); // Southern arid
  landGrad.addColorStop(0.75, '#4b6e49'); // Southern temperate
  landGrad.addColorStop(0.86, '#cfdbe8'); // Antarctic shelf
  landGrad.addColorStop(1.0, '#eaf1f8'); // Antarctica ice cap
  ctx.fillStyle = landGrad;
  ctx.fillRect(0, 0, width, height);

  // Add subtle topographic & desert patches (Sahara, Arabia, Australia, Amazon)
  const biomes: Array<{ lon: number; lat: number; rx: number; ry: number; color: string }> = [
    { lon: 14, lat: 23, rx: 24, ry: 10, color: 'rgba(196, 162, 102, 0.65)' }, // Sahara
    { lon: 46, lat: 23, rx: 10, ry: 8, color: 'rgba(198, 164, 106, 0.60)' }, // Arabia
    { lon: 65, lat: 41, rx: 14, ry: 7, color: 'rgba(176, 152, 102, 0.45)' }, // Central Asia
    { lon: 132, lat: -24, rx: 12, ry: 8, color: 'rgba(182, 118, 74, 0.55)' }, // Outback
    { lon: -60, lat: -4, rx: 14, ry: 10, color: 'rgba(34, 88, 42, 0.55)' }, // Amazon
    { lon: 22, lat: 1, rx: 10, ry: 7, color: 'rgba(34, 86, 44, 0.50)' }, // Congo
    { lon: -42, lat: 72, rx: 18, ry: 11, color: 'rgba(226, 236, 246, 0.85)' }, // Greenland ice
    { lon: 90, lat: 33, rx: 14, ry: 7, color: 'rgba(155, 148, 134, 0.50)' }, // Tibetan plateau
  ];
  for (const b of biomes) {
    const cx = lonToX(b.lon, width);
    const cy = latToY(b.lat, height);
    const rx = (b.rx / 360) * width;
    const ry = (b.ry / 180) * height;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, b.color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Micro-terrain mottling
  for (let i = 0; i < 1600; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const r = (2 + rng() * 14) * (width / 2048);
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Crisp coastline stroke
  ctx.save();
  traceLand(ctx);
  ctx.strokeStyle = 'rgba(175, 215, 235, 0.42)';
  ctx.lineWidth = 1.6 * (width / 2048);
  ctx.stroke();
  ctx.restore();

  // 2. Specular / Roughness Map (Oceans glossy ~0.26 = gray 66, Land matte ~0.86 = gray 220)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 1024;
  roughCanvas.height = 512;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = 'rgb(70, 70, 70)';
  rCtx.fillRect(0, 0, 1024, 512);
  rCtx.fillStyle = 'rgb(222, 222, 222)';
  rCtx.beginPath();
  for (const poly of LAND_POLYGONS) {
    poly.points.forEach(([lon, lat], idx) => {
      const x = lonToX(lon, 1024);
      const y = latToY(lat, 512);
      if (idx === 0) rCtx.moveTo(x, y);
      else rCtx.lineTo(x, y);
    });
    rCtx.closePath();
  }
  rCtx.fill();

  // 3. Clone baseCanvas to create Clean vs Labeled textures
  const labeledCanvas = document.createElement('canvas');
  labeledCanvas.width = width;
  labeledCanvas.height = height;
  const lCtx = labeledCanvas.getContext('2d')!;
  lCtx.drawImage(baseCanvas, 0, 0);

  const scale = width / 2048;

  // Draw Latitude / Longitude Coordinate Grid
  lCtx.save();
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = lonToX(lon, width);
    const isMajor = lon % 30 === 0;
    const isPrime = lon === 0;
    lCtx.strokeStyle = isPrime
      ? 'rgba(56, 189, 248, 0.58)'
      : isMajor
      ? 'rgba(203, 213, 225, 0.28)'
      : 'rgba(203, 213, 225, 0.11)';
    lCtx.lineWidth = (isPrime ? 2.2 : isMajor ? 1.2 : 0.7) * scale;
    lCtx.beginPath();
    lCtx.moveTo(x, 0);
    lCtx.lineTo(x, height);
    lCtx.stroke();
  }

  for (let lat = -75; lat <= 75; lat += 15) {
    const y = latToY(lat, height);
    const isMajor = lat % 30 === 0;
    const isEquator = lat === 0;
    lCtx.strokeStyle = isEquator
      ? 'rgba(245, 158, 11, 0.65)'
      : isMajor
      ? 'rgba(203, 213, 225, 0.28)'
      : 'rgba(203, 213, 225, 0.11)';
    lCtx.lineWidth = (isEquator ? 2.4 : isMajor ? 1.2 : 0.7) * scale;
    lCtx.beginPath();
    lCtx.moveTo(0, y);
    lCtx.lineTo(width, y);
    lCtx.stroke();
  }

  // Tropics (+/- 23.4 deg) dashed
  lCtx.setLineDash([8 * scale, 8 * scale]);
  lCtx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
  lCtx.lineWidth = 1.1 * scale;
  for (const tropic of [23.4, -23.4]) {
    const y = latToY(tropic, height);
    lCtx.beginPath();
    lCtx.moveTo(0, y);
    lCtx.lineTo(width, y);
    lCtx.stroke();
  }
  lCtx.setLineDash([]);

  // Grid Degree Labels
  lCtx.font = `600 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
  lCtx.textAlign = 'center';
  lCtx.textBaseline = 'middle';
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = lonToX(lon, width);
    const y = latToY(2.5, height);
    const label = lon === 0 ? '0°' : lon > 0 ? `${lon}°E` : `${Math.abs(lon)}°W`;
    lCtx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    lCtx.fillText(label, x + 1, y + 1);
    lCtx.fillStyle = lon === 0 ? 'rgba(125, 211, 252, 0.92)' : 'rgba(241, 245, 249, 0.72)';
    lCtx.fillText(label, x, y);
  }
  for (const lat of [-60, -30, 30, 60]) {
    const y = latToY(lat, height);
    const label = lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
    for (const lon of [-90, 0, 90]) {
      const x = lonToX(lon + 4, width);
      lCtx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      lCtx.fillText(label, x + 1, y + 1);
      lCtx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      lCtx.fillText(label, x, y);
    }
  }

  // Country & Ocean Names
  lCtx.textAlign = 'center';
  lCtx.textBaseline = 'middle';
  for (const place of GLOBE_PLACES) {
    const x = lonToX(place.lon, width);
    const y = latToY(place.lat, height);
    const fontSize = place.isOcean
      ? Math.round(15 * scale)
      : place.name.length > 10
      ? Math.round(12 * scale)
      : Math.round(14 * scale);

    lCtx.font = place.isOcean
      ? `italic 600 ${fontSize}px "DM Sans", sans-serif`
      : `700 ${fontSize}px "Outfit", sans-serif`;

    // Dark stroke halo for crisp legibility on any terrain
    lCtx.lineWidth = 3.6 * scale;
    lCtx.strokeStyle = 'rgba(4, 9, 18, 0.85)';
    lCtx.strokeText(place.name, x, y);

    lCtx.fillStyle = place.isOcean
      ? 'rgba(125, 211, 252, 0.68)'
      : 'rgba(248, 250, 252, 0.94)';
    lCtx.fillText(place.name, x, y);
  }
  lCtx.restore();

  const colorWithLabels = new THREE.CanvasTexture(labeledCanvas);
  colorWithLabels.colorSpace = THREE.SRGBColorSpace;
  colorWithLabels.anisotropy = maxAnisotropy;
  colorWithLabels.wrapS = THREE.RepeatWrapping;
  colorWithLabels.needsUpdate = true;

  const colorClean = new THREE.CanvasTexture(baseCanvas);
  colorClean.colorSpace = THREE.SRGBColorSpace;
  colorClean.anisotropy = maxAnisotropy;
  colorClean.wrapS = THREE.RepeatWrapping;
  colorClean.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = Math.min(4, maxAnisotropy);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  return { colorWithLabels, colorClean, roughnessMap };
}

export interface MoonTextureBundle {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createMoonTextures(
  maxAnisotropy: number,
  isSoftwareGl: boolean
): MoonTextureBundle {
  const width = isSoftwareGl ? 1024 : 2048;
  const height = isSoftwareGl ? 512 : 1024;
  const scale = width / 2048;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base lunar regolith
  cCtx.fillStyle = '#c4c6cb';
  cCtx.fillRect(0, 0, width, height);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, width, height);

  const rng = seededRandom(1969);

  // Subtle surface albedo variation
  for (let i = 0; i < 900; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const r = (10 + rng() * 55) * scale;
    const bright = rng() > 0.5;
    cCtx.fillStyle = bright ? 'rgba(228,230,235,0.08)' : 'rgba(130,134,142,0.09)';
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Major Lunar Maria on Near Side (lon near 0 deg => u near 0.5)
  const maria: Array<{ lon: number; lat: number; rx: number; ry: number; alpha: number }> = [
    { lon: -22, lat: 20, rx: 32, ry: 26, alpha: 0.58 }, // Oceanus Procellarum
    { lon: -16, lat: 33, rx: 20, ry: 16, alpha: 0.55 }, // Mare Imbrium
    { lon: 18, lat: 27, rx: 14, ry: 12, alpha: 0.52 }, // Mare Serenitatis
    { lon: 31, lat: 8, rx: 15, ry: 11, alpha: 0.54 }, // Mare Tranquillitatis
    { lon: 48, lat: 17, rx: 9, ry: 8, alpha: 0.56 }, // Mare Crisium
    { lon: 16, lat: -16, rx: 11, ry: 9, alpha: 0.45 }, // Mare Nectaris
    { lon: -20, lat: -18, rx: 12, ry: 10, alpha: 0.45 }, // Mare Nubium
    { lon: -42, lat: -22, rx: 10, ry: 9, alpha: 0.48 }, // Mare Humorum
  ];

  for (const m of maria) {
    const cx = lonToX(m.lon, width);
    const cy = latToY(m.lat, height);
    const rx = (m.rx / 360) * width;
    const ry = (m.ry / 180) * height;

    const cg = cCtx.createRadialGradient(cx, cy, rx * 0.2, cx, cy, Math.max(rx, ry));
    cg.addColorStop(0, `rgba(74, 78, 86, ${m.alpha})`);
    cg.addColorStop(0.75, `rgba(92, 96, 104, ${m.alpha * 0.7})`);
    cg.addColorStop(1, 'rgba(150, 154, 160, 0)');
    cCtx.fillStyle = cg;
    cCtx.beginPath();
    cCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();

    // Maria are lower-elevation basins
    const bg = bCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    bg.addColorStop(0, 'rgba(65, 65, 65, 0.45)');
    bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bCtx.fillStyle = bg;
    bCtx.beginPath();
    bCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Procedural impact craters (bowl + raised rim)
  const craterCount = isSoftwareGl ? 320 : 650;
  for (let i = 0; i < craterCount; i++) {
    const x = rng() * width;
    const y = (0.06 + rng() * 0.88) * height;
    const latStretch = 1 / Math.max(0.35, Math.sin((y / height) * Math.PI));
    const r = (3 + Math.pow(rng(), 2.4) * 38) * scale;
    const rx = r * Math.min(latStretch, 2.2);
    const ry = r;

    // Color crater
    const cg = cCtx.createRadialGradient(x, y, r * 0.2, x, y, r);
    cg.addColorStop(0, 'rgba(115, 118, 125, 0.34)');
    cg.addColorStop(0.78, 'rgba(138, 141, 148, 0.22)');
    cg.addColorStop(0.92, 'rgba(232, 234, 238, 0.36)');
    cg.addColorStop(1, 'rgba(200, 200, 200, 0)');
    cCtx.fillStyle = cg;
    cCtx.beginPath();
    cCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    cCtx.fill();

    // Bump crater
    const bg = bCtx.createRadialGradient(x, y, r * 0.1, x, y, r);
    bg.addColorStop(0, 'rgba(40, 40, 40, 0.7)');
    bg.addColorStop(0.72, 'rgba(85, 85, 85, 0.5)');
    bg.addColorStop(0.9, 'rgba(235, 235, 235, 0.85)');
    bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bCtx.fillStyle = bg;
    bCtx.beginPath();
    bCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Tycho bright ray crater (lon -11, lat -43)
  const tychoX = lonToX(-11, width);
  const tychoY = latToY(-43, height);
  cCtx.save();
  cCtx.strokeStyle = 'rgba(245, 247, 250, 0.28)';
  cCtx.lineWidth = 2.2 * scale;
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2 + 0.2;
    const len = (60 + rng() * 140) * scale;
    cCtx.beginPath();
    cCtx.moveTo(tychoX, tychoY);
    cCtx.lineTo(tychoX + Math.cos(ang) * len, tychoY + Math.sin(ang) * len);
    cCtx.stroke();
  }
  cCtx.restore();

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = maxAnisotropy;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = Math.min(4, maxAnisotropy);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  return { colorMap, bumpMap };
}

export function createSunTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#ff8f1f');
  grad.addColorStop(0.5, '#ffbe3b');
  grad.addColorStop(1, '#ff8f1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const rng = seededRandom(777);
  for (let i = 0; i < 1200; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const r = 4 + rng() * 22;
    const hot = rng() > 0.35;
    ctx.fillStyle = hot ? 'rgba(255, 244, 194, 0.22)' : 'rgba(217, 72, 15, 0.24)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sunspot clusters near solar equator
  for (let i = 0; i < 14; i++) {
    const x = rng() * width;
    const y = height * (0.35 + rng() * 0.3);
    const r = 4 + rng() * 9;
    ctx.fillStyle = 'rgba(120, 32, 4, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createRadialGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.32, midColor);
  g.addColorStop(0.7, outerColor);
  g.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
