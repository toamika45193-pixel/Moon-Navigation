import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  EARTH_ORBIT_RADIUS,
  EARTH_RADIUS,
  MEAN_MOON_DISTANCE_KM,
  MOON_INCLINATION_DEG,
  MOON_ORBIT_RADIUS,
  MOON_RADIUS,
  SOLAR_HALF_ANGLE_TAN,
  SUN_RADIUS,
  computeEclipseMetrics,
  computeSystemTransforms,
  evaluateObserverOptics,
  latLonToLocalVec3,
} from './astronomy';
import {
  createEarthTextures,
  createMoonTextures,
  createRadialGlowTexture,
  createSunTexture,
} from './textures';
import type { SimulationState } from './types';

interface SolarLunarViewportProps {
  simState: SimulationState;
  onTickState: (deltaSec: number) => void;
  onGlobeClick?: (latDeg: number, lonDeg: number) => void;
}

// Pre-allocated math helpers for zero-GC animation loop
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _dirSM = new THREE.Vector3();
const _dirME = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _quat1 = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlTarget = new THREE.Vector3();
const _targetCamUp = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function updateBeamTransform(
  mesh: THREE.Mesh,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number
): void {
  _v1.subVectors(end, start);
  const len = _v1.length();
  if (len < 0.001) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.position.addVectors(start, end).multiplyScalar(0.5);
  _v1.divideScalar(len);
  mesh.quaternion.setFromUnitVectors(_upVec, _v1);
  mesh.scale.set(radius, len, radius);
}

export const SolarLunarViewport: React.FC<SolarLunarViewportProps> = ({
  simState,
  onTickState,
  onGlobeClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<SimulationState>(simState);
  const onTickRef = useRef(onTickState);
  const onGlobeClickRef = useRef(onGlobeClick);

  const prevPresetRef = useRef(simState.cameraPreset);
  const transitionActiveRef = useRef(true);

  useEffect(() => {
    stateRef.current = simState;
    if (prevPresetRef.current !== simState.cameraPreset) {
      prevPresetRef.current = simState.cameraPreset;
      transitionActiveRef.current = true;
    }
  }, [simState]);

  useEffect(() => {
    onTickRef.current = onTickState;
  }, [onTickState]);

  useEffect(() => {
    onGlobeClickRef.current = onGlobeClick;
  }, [onGlobeClick]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    // Renderer setup
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    // Procedural Studio Environment Map for metallic pinpoint beacon & optical instruments
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.08,
      2000
    );
    camera.position.set(118, 22, 34);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.minDistance = 2.6;
    controls.maxDistance = 420;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    const handleControlStart = () => {
      // Cancel scripted camera glide when user touches/drags
      if (stateRef.current.cameraPreset !== 'sky-view') {
        transitionActiveRef.current = false;
      }
    };
    controls.addEventListener('start', handleControlStart);

    // Subtle Starfield on pure black space
    const starCount = 2800;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 520 + Math.random() * 260;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = Math.random();
      const lum = 0.38 + Math.random() * 0.62;
      if (tint < 0.2) {
        starColors[i * 3] = 0.72 * lum;
        starColors[i * 3 + 1] = 0.84 * lum;
        starColors[i * 3 + 2] = 1.0 * lum;
      } else if (tint < 0.35) {
        starColors[i * 3] = 1.0 * lum;
        starColors[i * 3 + 1] = 0.88 * lum;
        starColors[i * 3 + 2] = 0.68 * lum;
      } else {
        starColors[i * 3] = 0.94 * lum;
        starColors[i * 3 + 1] = 0.96 * lum;
        starColors[i * 3 + 2] = 1.0 * lum;
      }
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 1.45,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x3a4d72, 0x060912, 0.22);
    scene.add(hemiLight);

    const sunDirLight = new THREE.DirectionalLight(0xfff6e5, 3.15);
    sunDirLight.castShadow = !isSoftwareGl;
    sunDirLight.shadow.mapSize.width = 2048;
    sunDirLight.shadow.mapSize.height = 2048;
    sunDirLight.shadow.camera.near = 40;
    sunDirLight.shadow.camera.far = 160;
    const shadowBound = 32;
    sunDirLight.shadow.camera.left = -shadowBound;
    sunDirLight.shadow.camera.right = shadowBound;
    sunDirLight.shadow.camera.top = shadowBound;
    sunDirLight.shadow.camera.bottom = -shadowBound;
    sunDirLight.shadow.bias = -0.0003;
    sunDirLight.shadow.normalBias = 0.02;
    scene.add(sunDirLight);
    scene.add(sunDirLight.target);

    // Subtle point light at Sun for nearby space illumination
    const sunPointLight = new THREE.PointLight(0xffcf77, 1.5, 45, 1.2);
    sunPointLight.position.set(0, 0, 0);
    scene.add(sunPointLight);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Procedural Textures
    const earthTextures = createEarthTextures(maxAnisotropy, isSoftwareGl);
    const moonTextures = createMoonTextures(maxAnisotropy, isSoftwareGl);
    const sunTexture = createSunTexture(maxAnisotropy);
    const sunGlowTex = createRadialGlowTexture(
      'rgba(255, 240, 190, 0.92)',
      'rgba(255, 150, 36, 0.36)',
      'rgba(255, 80, 0, 0.06)'
    );
    const laserFlareTex = createRadialGlowTexture(
      'rgba(255, 220, 220, 0.98)',
      'rgba(255, 42, 42, 0.72)',
      'rgba(220, 20, 20, 0.08)'
    );

    // 1. SUN MULTI-PART ASSEMBLY
    const sunGroup = new THREE.Group();
    scene.add(sunGroup);

    const sunCoreGeo = new THREE.SphereGeometry(SUN_RADIUS, 64, 48);
    const sunCoreMat = new THREE.MeshBasicMaterial({
      map: sunTexture,
      color: 0xffffff,
    });
    const sunMesh = new THREE.Mesh(sunCoreGeo, sunCoreMat);
    sunGroup.add(sunMesh);

    // Chromosphere rim shell
    const sunRimGeo = new THREE.SphereGeometry(SUN_RADIUS * 1.07, 48, 36);
    const sunRimMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xff7b1a) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(1.0 + dot(vNormal, vViewDir), 0.0, 1.0), 2.4);
          gl_FragColor = vec4(uColor * 1.4, rim * 0.85);
        }
      `,
    });
    const sunRimMesh = new THREE.Mesh(sunRimGeo, sunRimMat);
    sunGroup.add(sunRimMesh);

    // Outer Solar Corona Sprite
    const sunCoronaMat = new THREE.SpriteMaterial({
      map: sunGlowTex,
      color: 0xffb347,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sunCorona = new THREE.Sprite(sunCoronaMat);
    sunCorona.scale.set(SUN_RADIUS * 5.2, SUN_RADIUS * 5.2, 1);
    sunGroup.add(sunCorona);

    // Solar Equator Accent Ring
    const sunEquatGeo = new THREE.RingGeometry(SUN_RADIUS * 1.32, SUN_RADIUS * 1.35, 96);
    sunEquatGeo.rotateX(Math.PI / 2);
    const sunEquatMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sunEquatRing = new THREE.Mesh(sunEquatGeo, sunEquatMat);
    sunGroup.add(sunEquatRing);

    // 2. EARTH ORBITAL RING AROUND SUN
    const earthOrbitCurve = new THREE.EllipseCurve(
      0,
      0,
      EARTH_ORBIT_RADIUS,
      EARTH_ORBIT_RADIUS,
      0,
      Math.PI * 2,
      false,
      0
    );
    const earthOrbitPoints = earthOrbitCurve
      .getPoints(180)
      .map((p) => new THREE.Vector3(p.x, 0, p.y));
    const earthOrbitGeo = new THREE.BufferGeometry().setFromPoints(earthOrbitPoints);
    const earthOrbitMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
    });
    const earthOrbitLine = new THREE.LineLoop(earthOrbitGeo, earthOrbitMat);
    scene.add(earthOrbitLine);

    // 3. EARTH MULTI-PART ASSEMBLY
    const earthSystemGroup = new THREE.Group();
    scene.add(earthSystemGroup);

    const earthTiltGroup = new THREE.Group();
    earthSystemGroup.add(earthTiltGroup);

    // Axial Pole Rod & Polar Markers (shows 23.4 deg obliquity cleanly)
    const axisRodGeo = new THREE.CylinderGeometry(0.018, 0.018, EARTH_RADIUS * 2.85, 12);
    const axisRodMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
    });
    const axisRod = new THREE.Mesh(axisRodGeo, axisRodMat);
    earthTiltGroup.add(axisRod);

    const eqRingGeo = new THREE.RingGeometry(EARTH_RADIUS * 1.18, EARTH_RADIUS * 1.20, 72);
    eqRingGeo.rotateX(Math.PI / 2);
    const eqRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const eqRing = new THREE.Mesh(eqRingGeo, eqRingMat);
    earthTiltGroup.add(eqRing);

    // Earth Uniforms for analytic Moon-on-Earth Solar Eclipse Umbra/Penumbra
    const earthEclipseUniforms = {
      uSunPos: { value: new THREE.Vector3(0, 0, 0) },
      uMoonPos: { value: new THREE.Vector3(0, 0, 0) },
      uMoonRadius: { value: MOON_RADIUS },
      uTanAlpha: { value: SOLAR_HALF_ANGLE_TAN },
    };

    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 96, 64);
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTextures.colorWithLabels,
      roughnessMap: earthTextures.roughnessMap,
      roughness: 0.85,
      metalness: 0.06,
      envMapIntensity: 0.08,
    });

    earthMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = earthEclipseUniforms.uSunPos;
      shader.uniforms.uMoonPos = earthEclipseUniforms.uMoonPos;
      shader.uniforms.uMoonRadius = earthEclipseUniforms.uMoonRadius;
      shader.uniforms.uTanAlpha = earthEclipseUniforms.uTanAlpha;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vEarthWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vEarthWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           uniform vec3 uMoonPos;
           uniform float uMoonRadius;
           uniform float uTanAlpha;
           varying vec3 vEarthWorldPos;`
        )
        .replace(
          '#include <dithering_fragment>',
          `vec3 smDir = normalize(uMoonPos - uSunPos);
           vec3 mToFrag = vEarthWorldPos - uMoonPos;
           float zBehind = dot(mToFrag, smDir);
           if (zBehind > 0.0) {
             float perp = length(mToFrag - zBehind * smDir);
             float umbraR = max(0.01, uMoonRadius - zBehind * uTanAlpha);
             float penumbraR = uMoonRadius + zBehind * uTanAlpha;
             float solarShadow = smoothstep(umbraR, penumbraR, perp);
             float factor = mix(0.06, 1.0, solarShadow);
             gl_FragColor.rgb *= factor;
           }
           #include <dithering_fragment>`
        );
    };

    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthMesh.castShadow = true;
    earthMesh.receiveShadow = true;
    earthTiltGroup.add(earthMesh);

    // Atmospheric Rayleigh Scattering Shell
    const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.032, 64, 48);
    const atmoUniforms = {
      uSunPos: { value: new THREE.Vector3(0, 0, 0) },
    };
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: atmoUniforms,
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 sunDir = normalize(uSunPos - vWorldPos);
          float fresnel = pow(clamp(1.0 - max(dot(vWorldNormal, viewDir), 0.0), 0.0, 1.0), 3.2);
          float daySide = smoothstep(-0.25, 0.45, dot(vWorldNormal, sunDir));
          vec3 col = mix(vec3(0.10, 0.25, 0.55), vec3(0.32, 0.68, 1.0), daySide);
          gl_FragColor = vec4(col, fresnel * (0.14 + 0.52 * daySide));
        }
      `,
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    earthMesh.add(atmoMesh);

    // Observer Pinpoint Beacon attached directly to EarthMesh (rotates & tilts with globe)
    const beaconGroup = new THREE.Group();
    earthMesh.add(beaconGroup);

    const beaconRingGeo = new THREE.RingGeometry(0.055, 0.085, 32);
    beaconRingGeo.rotateX(-Math.PI / 2);
    const beaconRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const beaconRing = new THREE.Mesh(beaconRingGeo, beaconRingMat);
    beaconRing.position.y = 0.008;
    beaconGroup.add(beaconRing);

    const beaconMastGeo = new THREE.CylinderGeometry(0.012, 0.022, 0.24, 12);
    beaconMastGeo.translate(0, 0.12, 0);
    const beaconMastMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.85,
      roughness: 0.2,
    });
    const beaconMast = new THREE.Mesh(beaconMastGeo, beaconMastMat);
    beaconGroup.add(beaconMast);

    const beaconTipGeo = new THREE.SphereGeometry(0.042, 16, 16);
    beaconTipGeo.translate(0, 0.26, 0);
    const beaconTipMat = new THREE.MeshBasicMaterial({ color: 0xff2e2e });
    const beaconTip = new THREE.Mesh(beaconTipGeo, beaconTipMat);
    beaconGroup.add(beaconTip);

    // 4. MOON ORBIT RING & ECLIPTIC REFERENCE RING AROUND EARTH
    const moonOrbitPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const ang = (i / 128) * Math.PI * 2;
      moonOrbitPts.push(
        new THREE.Vector3(
          Math.cos(ang) * MOON_ORBIT_RADIUS,
          0,
          Math.sin(ang) * MOON_ORBIT_RADIUS
        )
      );
    }
    const moonOrbitGeo = new THREE.BufferGeometry().setFromPoints(moonOrbitPts);
    const moonOrbitMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.45,
    });
    const moonOrbitLine = new THREE.Line(moonOrbitGeo, moonOrbitMat);
    earthSystemGroup.add(moonOrbitLine);

    // 0-degree ecliptic reference circle around Earth
    const moonEclipticMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.28,
    });
    const moonEclipticLine = new THREE.Line(moonOrbitGeo, moonEclipticMat);
    earthSystemGroup.add(moonEclipticLine);

    // 5. ECLIPSE UMBRA CONE VISUAL GUIDE (optional toggle)
    const umbraConeLength = MOON_ORBIT_RADIUS * 1.18;
    const umbraTipR = Math.max(0.15, EARTH_RADIUS - umbraConeLength * SOLAR_HALF_ANGLE_TAN);
    const umbraConeGeo = new THREE.CylinderGeometry(
      umbraTipR,
      EARTH_RADIUS,
      umbraConeLength,
      40,
      1,
      true
    );
    umbraConeGeo.translate(0, umbraConeLength * 0.5, 0);
    const umbraConeMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.085,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const umbraConeMesh = new THREE.Mesh(umbraConeGeo, umbraConeMat);
    scene.add(umbraConeMesh);

    // 6. MOON MULTI-PART ASSEMBLY
    const moonGroup = new THREE.Group();
    scene.add(moonGroup);

    const moonEclipseUniforms = {
      uSunPos: { value: new THREE.Vector3(0, 0, 0) },
      uEarthPos: { value: new THREE.Vector3(0, 0, 0) },
      uEarthRadius: { value: EARTH_RADIUS },
      uTanAlpha: { value: SOLAR_HALF_ANGLE_TAN },
    };

    const moonGeo = new THREE.SphereGeometry(MOON_RADIUS, 64, 48);
    const moonMat = new THREE.MeshStandardMaterial({
      map: moonTextures.colorMap,
      bumpMap: moonTextures.bumpMap,
      bumpScale: 0.028,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.06,
    });

    moonMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = moonEclipseUniforms.uSunPos;
      shader.uniforms.uEarthPos = moonEclipseUniforms.uEarthPos;
      shader.uniforms.uEarthRadius = moonEclipseUniforms.uEarthRadius;
      shader.uniforms.uTanAlpha = moonEclipseUniforms.uTanAlpha;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vMoonWorldPos;
           varying vec3 vMoonWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vMoonWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vMoonWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           uniform vec3 uEarthPos;
           uniform float uEarthRadius;
           uniform float uTanAlpha;
           varying vec3 vMoonWorldPos;
           varying vec3 vMoonWorldNormal;`
        )
        .replace(
          '#include <dithering_fragment>',
          `vec3 seDir = normalize(uEarthPos - uSunPos);
           vec3 eToFrag = vMoonWorldPos - uEarthPos;
           float zBehind = dot(eToFrag, seDir);
           if (zBehind > 0.0) {
             float perp = length(eToFrag - zBehind * seDir);
             float umbraR = max(0.01, uEarthRadius - zBehind * uTanAlpha);
             float penumbraR = uEarthRadius + zBehind * uTanAlpha;
             float umbraMask = 1.0 - smoothstep(umbraR * 0.9, umbraR * 1.05, perp);
             float penumbraMask = 1.0 - smoothstep(umbraR, penumbraR, perp);
             float shadowAtten = mix(1.0, 0.36, penumbraMask);
             shadowAtten = mix(shadowAtten, 0.02, umbraMask);
             float sunFacing = max(dot(vMoonWorldNormal, normalize(uSunPos - vMoonWorldPos)), 0.0);
             // Copper-crimson refracted earthlight during total lunar eclipse
             vec3 bloodGlow = vec3(0.46, 0.11, 0.04) * umbraMask * (0.25 + 0.75 * sunFacing);
             gl_FragColor.rgb = gl_FragColor.rgb * shadowAtten + bloodGlow;
           }
           #include <dithering_fragment>`
        );
    };

    const moonMesh = new THREE.Mesh(moonGeo, moonMat);
    moonMesh.castShadow = true;
    moonMesh.receiveShadow = true;
    moonGroup.add(moonMesh);

    // Subtle sub-Earth Tidal Lock Pin Marker on Moon Near Side (+X)
    const tidalPinGeo = new THREE.ConeGeometry(0.032, 0.11, 10);
    tidalPinGeo.rotateZ(-Math.PI / 2);
    tidalPinGeo.translate(MOON_RADIUS + 0.055, 0, 0);
    const tidalPinMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.75,
    });
    const tidalPinMesh = new THREE.Mesh(tidalPinGeo, tidalPinMat);
    moonGroup.add(tidalPinMesh);

    // 7. RED LASER RAYTRACING SYSTEM
    const laserGroup = new THREE.Group();
    scene.add(laserGroup);

    const unitCylGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const laserGlowMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const incomingCore = new THREE.Mesh(unitCylGeo, laserCoreMat);
    const incomingGlow = new THREE.Mesh(unitCylGeo, laserGlowMat);
    const reflectedCore = new THREE.Mesh(unitCylGeo, laserCoreMat);
    const reflectedGlow = new THREE.Mesh(unitCylGeo, laserGlowMat);
    laserGroup.add(incomingCore, incomingGlow, reflectedCore, reflectedGlow);

    // Reflection normal indicator line on Moon
    const normalLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    ]);
    const normalLineMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.65,
    });
    const normalLine = new THREE.Line(normalLineGeo, normalLineMat);
    laserGroup.add(normalLine);

    // Laser pulse particles (6 along incoming, 5 along reflected)
    const pulseGeo = new THREE.SphereGeometry(0.085, 10, 10);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: 0xffb4b4,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const incomingPulses: THREE.Mesh[] = [];
    const reflectedPulses: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(pulseGeo, pulseMat);
      incomingPulses.push(m);
      laserGroup.add(m);
    }
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(pulseGeo, pulseMat);
      reflectedPulses.push(m);
      laserGroup.add(m);
    }

    // Laser impact flares
    const flareMat = new THREE.SpriteMaterial({
      map: laserFlareTex,
      color: 0xff4444,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const moonImpactFlare = new THREE.Sprite(flareMat);
    moonImpactFlare.scale.set(0.95, 0.95, 1);
    const earthImpactFlare = new THREE.Sprite(flareMat);
    earthImpactFlare.scale.set(0.85, 0.85, 1);
    laserGroup.add(moonImpactFlare, earthImpactFlare);

    // Raycaster for tapping directly on the Earth globe to set pinpoint observer
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0, time: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now() };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      const dt = performance.now() - pointerDownPos.time;
      // Only treat as a globe tap if pointer barely moved (< 7px) and quick tap (< 350ms)
      if (dx * dx + dy * dy > 49 || dt > 350) return;
      if (stateRef.current.cameraPreset === 'sky-view') return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (hits.length > 0 && onGlobeClickRef.current) {
        const localHit = earthMesh.worldToLocal(hits[0].point.clone());
        localHit.normalize();
        const lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(localHit.y, -1, 1)));
        const lon = THREE.MathUtils.radToDeg(Math.atan2(-localHit.z, localHit.x));
        onGlobeClickRef.current(Number(lat.toFixed(1)), Number(lon.toFixed(1)));
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Resize Observer
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Animation loop with software WebGL pacing
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let currentLabelsState = stateRef.current.showGlobeLabels;
    const prevEarthPos = new THREE.Vector3();
    let hasPrevEarthPos = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawDelta = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      // Advance simulation clock via callback
      onTickRef.current(rawDelta);

      const s = stateRef.current;

      // Swap Earth texture if label toggle changed
      if (s.showGlobeLabels !== currentLabelsState) {
        currentLabelsState = s.showGlobeLabels;
        earthMat.map = currentLabelsState
          ? earthTextures.colorWithLabels
          : earthTextures.colorClean;
        earthMat.needsUpdate = true;
      }

      // Compute Astronomical Transforms
      const t = computeSystemTransforms(s);
      const eclipse = computeEclipseMetrics(t);
      const optics = evaluateObserverOptics(
        t,
        s.observerLatDeg,
        s.observerLonDeg,
        eclipse.lunarShadowFactor,
        s.moonDistanceKm
      );

      // Update Sun
      sunMesh.rotation.y += rawDelta * 0.08;

      // Update Earth Transforms
      earthSystemGroup.position.copy(t.earthPos);
      earthTiltGroup.quaternion.copy(t.earthTiltQuat);
      earthMesh.rotation.y = THREE.MathUtils.degToRad(s.earthSpinDeg);
      earthMesh.updateMatrixWorld(true);

      // Update Observer Pinpoint Beacon on Earth surface (hidden in sky-view to avoid clipping camera)
      beaconGroup.visible = s.cameraPreset !== 'sky-view';
      latLonToLocalVec3(s.observerLatDeg, s.observerLonDeg, EARTH_RADIUS, _v1);
      beaconGroup.position.copy(_v1);
      _v2.copy(_v1).normalize();
      beaconGroup.quaternion.setFromUnitVectors(_upVec, _v2);

      // Update Moon Transforms
      moonGroup.position.copy(t.moonPos);
      moonGroup.quaternion.copy(t.moonWorldQuat);

      // Update Orbit Guides & Eclipse Cone Guides
      const distScale = s.moonDistanceKm / MEAN_MOON_DISTANCE_KM;
      earthOrbitLine.visible = s.showOrbitGuides;
      moonOrbitLine.visible = s.showOrbitGuides;
      moonOrbitLine.scale.setScalar(distScale);
      moonEclipticLine.visible = s.showOrbitGuides && s.moonTiltEnabled;
      moonEclipticLine.scale.setScalar(distScale);
      axisRod.visible = s.showOrbitGuides;
      eqRing.visible = s.showOrbitGuides;
      tidalPinMesh.visible = s.showOrbitGuides;

      // Orient inclined Moon orbital ring around tangential axis
      const incRad = s.moonTiltEnabled ? THREE.MathUtils.degToRad(MOON_INCLINATION_DEG) : 0;
      _v3.crossVectors(_upVec, t.sunToEarthDir).normalize(); // Prograde tangent
      moonOrbitLine.quaternion.setFromAxisAngle(_v3, -incRad);

      // Update Eclipse Umbra Cone behind Earth
      umbraConeMesh.visible = s.showEclipseCones;
      if (s.showEclipseCones) {
        umbraConeMesh.position.copy(t.earthPos);
        umbraConeMesh.quaternion.setFromUnitVectors(_upVec, t.sunToEarthDir);
      }

      // Update Directional Sunlight & Shadow Camera around Earth-Moon system
      _v1.copy(t.earthPos).addScaledVector(t.sunToEarthDir, -58);
      sunDirLight.position.copy(_v1);
      sunDirLight.target.position.copy(t.earthPos);
      sunDirLight.target.updateMatrixWorld();

      // Update Shader Uniforms for Analytic Umbra/Penumbra & Atmosphere
      atmoUniforms.uSunPos.value.copy(t.sunPos);
      moonEclipseUniforms.uSunPos.value.copy(t.sunPos);
      moonEclipseUniforms.uEarthPos.value.copy(t.earthPos);
      earthEclipseUniforms.uSunPos.value.copy(t.sunPos);
      earthEclipseUniforms.uMoonPos.value.copy(t.moonPos);

      // Update Red Laser Raytracing
      laserGroup.visible = s.showLaserRays;
      if (s.showLaserRays) {
        _dirSM.subVectors(t.moonPos, t.sunPos).normalize();
        const beamRadius = s.cameraPreset === 'free' ? 0.085 : 0.032;
        const glowRadius = s.cameraPreset === 'free' ? 0.24 : 0.088;

        // Incoming ray start at Sun limb
        _v1.copy(t.sunPos).addScaledVector(_dirSM, SUN_RADIUS * 1.02);

        if (eclipse.laserOccluded) {
          // Ray intersects Earth sphere before reaching Moon
          const toEarth = _v3.subVectors(t.earthPos, t.sunPos);
          const proj = toEarth.dot(_dirSM);
          const perpSq = toEarth.lengthSq() - proj * proj;
          const hitBack = Math.sqrt(Math.max(0, EARTH_RADIUS * EARTH_RADIUS - perpSq));
          const hitDist = Math.max(SUN_RADIUS, proj - hitBack);
          _v2.copy(t.sunPos).addScaledVector(_dirSM, hitDist);

          updateBeamTransform(incomingCore, _v1, _v2, beamRadius);
          updateBeamTransform(incomingGlow, _v1, _v2, glowRadius);

          // Animate incoming pulses
          const pulsePhase = (now * 0.00055) % 1;
          for (let i = 0; i < incomingPulses.length; i++) {
            const p = (pulsePhase + i / incomingPulses.length) % 1;
            incomingPulses[i].visible = true;
            incomingPulses[i].position.lerpVectors(_v1, _v2, p);
            const pScale = s.cameraPreset === 'free' ? 1.8 : 0.85;
            incomingPulses[i].scale.setScalar(pScale);
          }

          // Extinguish reflected laser
          reflectedCore.visible = false;
          reflectedGlow.visible = false;
          normalLine.visible = false;
          moonImpactFlare.visible = false;
          earthImpactFlare.visible = true;
          earthImpactFlare.position.copy(_v2);
          for (let i = 0; i < reflectedPulses.length; i++) {
            reflectedPulses[i].visible = false;
          }
        } else {
          // Ray hits Moon surface
          _v2.copy(t.moonPos).addScaledVector(_dirSM, -MOON_RADIUS * 0.98);
          updateBeamTransform(incomingCore, _v1, _v2, beamRadius);
          updateBeamTransform(incomingGlow, _v1, _v2, glowRadius);

          const pulsePhase = (now * 0.00055) % 1;
          for (let i = 0; i < incomingPulses.length; i++) {
            const p = (pulsePhase + i / incomingPulses.length) % 1;
            incomingPulses[i].visible = true;
            incomingPulses[i].position.lerpVectors(_v1, _v2, p);
            const pScale = s.cameraPreset === 'free' ? 1.8 : 0.85;
            incomingPulses[i].scale.setScalar(pScale);
          }

          // Reflected beam from Moon specular/center point toward Observer Pinpoint on Earth
          // (If Moon is below observer horizon, beam terminates on Earth's Moon-facing surface)
          _dirME.subVectors(optics.observerWorldPos, t.moonPos).normalize();

          // Compute exact specular point on Moon facing bisector between -dirSM and dirME
          _v4.copy(_dirSM).negate().add(_dirME);
          if (_v4.lengthSq() < 1e-6) {
            _v4.copy(_dirME);
          } else {
            _v4.normalize();
          }
          const moonReflectPt = _v3.copy(t.moonPos).addScaledVector(_v4, MOON_RADIUS);

          // Target on Earth: observer marker if visible, else Moon-facing intercept on Earth
          let earthTarget = optics.observerWorldPos;
          if (!optics.moonAboveHorizon) {
            const subLunarWorldDir = _v4.subVectors(t.moonPos, t.earthPos).normalize();
            earthTarget = t.earthPos.clone().addScaledVector(subLunarWorldDir, EARTH_RADIUS);
          }

          updateBeamTransform(reflectedCore, moonReflectPt, earthTarget, beamRadius);
          updateBeamTransform(reflectedGlow, moonReflectPt, earthTarget, glowRadius);

          const refPulsePhase = (now * 0.00085) % 1;
          for (let i = 0; i < reflectedPulses.length; i++) {
            const p = (refPulsePhase + i / reflectedPulses.length) % 1;
            reflectedPulses[i].visible = true;
            reflectedPulses[i].position.lerpVectors(moonReflectPt, earthTarget, p);
            const pScale = s.cameraPreset === 'free' ? 1.5 : 0.8;
            reflectedPulses[i].scale.setScalar(pScale);
          }

          // Update Optical Bisector Normal at Moon
          normalLine.visible = true;
          const normalPosAttr = normalLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          _v4.copy(_dirSM).negate().add(_dirME).normalize();
          normalPosAttr.setXYZ(0, moonReflectPt.x, moonReflectPt.y, moonReflectPt.z);
          normalPosAttr.setXYZ(
            1,
            moonReflectPt.x + _v4.x * 1.4,
            moonReflectPt.y + _v4.y * 1.4,
            moonReflectPt.z + _v4.z * 1.4
          );
          normalPosAttr.needsUpdate = true;

          moonImpactFlare.visible = true;
          moonImpactFlare.position.copy(moonReflectPt);
          earthImpactFlare.visible = true;
          earthImpactFlare.position.copy(earthTarget);
        }
      }

      // Camera Preset Management
      const preset = s.cameraPreset;
      const dampLambda = isSoftwareGl ? 30 : 7.5;

      if (preset === 'sky-view') {
        // Earth Sky View: Observer standing on globe surface looking at Moon with Zenith as camera.up
        controls.enabled = false;
        const desiredFov = 24;
        if (Math.abs(camera.fov - desiredFov) > 0.1) {
          camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, dampLambda, rawDelta);
          camera.updateProjectionMatrix();
        }

        // Camera slightly above surface at observer beacon
        _targetCamPos.copy(optics.observerWorldPos).addScaledVector(optics.zenithDir, 0.09);
        _targetCamUp.copy(optics.zenithDir);

        // Look at Moon (or slightly above horizon if Moon is below horizon so horizon is framed)
        if (optics.moonAboveHorizon) {
          _targetCtrlTarget.copy(t.moonPos);
        } else {
          _v1.subVectors(t.moonPos, _targetCamPos).normalize();
          _v2.copy(_v1).addScaledVector(optics.zenithDir, 0.25).normalize();
          _targetCtrlTarget.copy(_targetCamPos).addScaledVector(_v2, 20);
        }

        camera.position.copy(_targetCamPos);
        camera.up.copy(_targetCamUp);
        camera.lookAt(_targetCtrlTarget);
      } else {
        controls.enabled = true;
        const desiredFov = 45;
        if (Math.abs(camera.fov - desiredFov) > 0.1) {
          camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, dampLambda, rawDelta);
          camera.updateProjectionMatrix();
        }

        // Restore world up smoothly
        camera.up.lerp(_upVec, 1 - Math.exp(-dampLambda * rawDelta)).normalize();

        if (transitionActiveRef.current) {
          if (preset === 'free') {
            _targetCtrlTarget.copy(t.earthPos).multiplyScalar(0.55);
            _targetCamPos.set(
              t.earthPos.x * 0.55 + 48,
              52,
              t.earthPos.z * 0.55 + 98
            );
          } else if (preset === 'earth-moon') {
            _targetCtrlTarget.copy(t.earthPos).lerp(t.moonPos, 0.35);
            _v1.crossVectors(_upVec, t.sunToEarthDir).normalize();
            _targetCamPos
              .copy(_targetCtrlTarget)
              .addScaledVector(t.sunToEarthDir, -14)
              .addScaledVector(_v1, 34)
              .addScaledVector(_upVec, 15);
          } else if (preset === 'sun-view') {
            _targetCtrlTarget.copy(t.earthPos);
            _targetCamPos
              .copy(t.sunPos)
              .addScaledVector(t.sunToEarthDir, SUN_RADIUS * 2.2)
              .addScaledVector(_upVec, 4.5);
          } else if (preset === 'laser-pinpoint') {
            // Frame the observer pinpoint & reflected Moon-Earth red laser closely
            _targetCtrlTarget.copy(optics.observerWorldPos).lerp(t.moonPos, 0.12);
            _v1.subVectors(t.moonPos, t.earthPos).normalize();
            _v2.crossVectors(_upVec, _v1).normalize();
            _targetCamPos
              .copy(t.earthPos)
              .addScaledVector(optics.zenithDir, 3.6)
              .addScaledVector(_v2, 5.2)
              .addScaledVector(_v1, 3.8);
          }

          camera.position.lerp(_targetCamPos, 1 - Math.exp(-dampLambda * rawDelta));
          controls.target.lerp(_targetCtrlTarget, 1 - Math.exp(-dampLambda * rawDelta));

          if (
            camera.position.distanceTo(_targetCamPos) < 0.25 &&
            controls.target.distanceTo(_targetCtrlTarget) < 0.15
          ) {
            transitionActiveRef.current = false;
          }
        } else if (
          hasPrevEarthPos &&
          (preset === 'earth-moon' || preset === 'laser-pinpoint')
        ) {
          // Follow Earth orbital motion cleanly while preserving user's manual orbit offset
          _v1.subVectors(t.earthPos, prevEarthPos);
          camera.position.add(_v1);
          controls.target.add(_v1);
        }
        controls.update();
      }

      prevEarthPos.copy(t.earthPos);
      hasPrevEarthPos = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);

      // Dispose geometries, materials, textures
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine || (obj as THREE.Points).isPoints) {
          const mObj = obj as THREE.Mesh;
          mObj.geometry?.dispose();
          if (Array.isArray(mObj.material)) {
            mObj.material.forEach((m) => m.dispose());
          } else {
            mObj.material?.dispose();
          }
        }
      });

      earthTextures.colorWithLabels.dispose();
      earthTextures.colorClean.dispose();
      earthTextures.roughnessMap.dispose();
      moonTextures.colorMap.dispose();
      moonTextures.bumpMap.dispose();
      sunTexture.dispose();
      sunGlowTex.dispose();
      laserFlareTex.dispose();
      envRT.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 w-full h-full bg-black cursor-grab active:cursor-grabbing"
      aria-label="3D Solar-Lunar Optical Simulation Viewport"
    />
  );
};
