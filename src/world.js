import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  POOL_FLOOR, POOL_HALF_L, POOL_HALF_W, PLATFORM_TOP, WATER_LEVEL,
} from './config.js';
import {
  makeCausticTexture, makeConcreteTexture, makeGlowTexture, makeGlyphTexture,
  makeGraffitiTexture, makeGroundTexture, makeHazardTexture, makeKeypadScreenTexture,
  makeMetalTexture, makeMosaicTexture, makeMoonTexture, makePlaqueTexture,
  makePosterTexture, makePumpkinTexture, makeSignTexture, makeStainTexture,
  makeWaterNormalTexture,
} from './textures.js';
import {
  clamp, damp, formatTime, makeCanvas, mulberry32, rand, randInt, setRepeat, shuffle, TAU,
} from './utils.js';
import { Effects } from './effects.js';

const PLATFORM_ROUTE_X = [
  0, -1.8, -3.4, -2.0, 0.4, 2.6, 3.8, 2.2, 0.2, -2.0,
  -3.6, -2.4, -0.2, 2.0, 3.8, 2.4, 0.3, -1.7, -2.6, -1.2,
];
const PLATFORM_ROUTE_Z = 47.5;
const PLATFORM_SPACING = 5.0;
const DOOR_KEYPAD_WORLD = new THREE.Vector3(2.85, 1.45, -57.2);

function makeBox(width, height, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function makePlane(width, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

function groundPlaneMaterial(texture, width, depth, repeat = 18) {
  const map = setRepeat(texture, width / repeat, depth / repeat);
  return new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.96, metalness: 0.01 });
}

function simpleMetalMaterial(color = 0x454f48, rough = 0.64) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.58 });
}

export class World {
  constructor(scene, renderer, audio) {
    this.scene = scene;
    this.renderer = renderer;
    this.audio = audio;
    this.time = 0;
    this.platforms = [];
    this.digitMarkers = [];
    this.codeSlots = [];
    this.code = '';
    this.collectedDigits = new Set();
    this.stones = [];
    this.projectiles = [];
    this.nextStoneId = 1;
    this.stoneSpawnTimer = 0;
    this.skyGroup = new THREE.Group();
    this.effects = new Effects(scene);
    this.onStoneImpact = null;
    this.mistSprites = [];
    this.fireflies = null;
    this.lampMaterials = [];
    this.doorOpenAmount = 0;
    this.doorTarget = 0;
    this.doorScreenTexture = null;
    this.doorScreen = null;
    this.keypadScreenTexture = null;
    this.keypadScreen = null;
    this.nextIdleRipple = 1.8;
    this.lightningNext = 18 + Math.random() * 18;
    this.lightningPower = 0;
    this.lightningSequence = 0;
    this.dead = false;
    this.escapeLight = null;
    this.escapePointLight = null;
    this.doorGlowMaterials = [];
    this.clock = 0;
    this.buildMaterials();
    this.buildSky();
    this.buildGround();
    this.buildPool();
    this.buildPlatforms();
    this.buildGate();
    this.buildSetDressing();
    this.buildLights();
    this.buildAmbientLife();
    this.prepareLevel();
  }

  buildMaterials() {
    this.textures = {
      mosaic: makeMosaicTexture({ base: [215, 224, 213], grout: [114, 130, 122], seed: 4 }),
      mosaicPool: makeMosaicTexture({ base: [223, 232, 225], grout: [100, 122, 115], tint: [0, 8, 9], seed: 14 }),
      concrete: makeConcreteTexture({ seed: 8, base: '#6c766d' }),
      concreteDark: makeConcreteTexture({ seed: 21, base: '#3d4842' }),
      ground: makeGroundTexture({ seed: 7 }),
      metal: makeMetalTexture({ seed: 31 }),
      rust: makeMetalTexture({ seed: 61, base: '#51362b' }),
      waterNormal: makeWaterNormalTexture(512),
      caustic: makeCausticTexture(512),
      pooledLight: makeGlowTexture(256, 'rgba(154,255,242,0.9)', 'rgba(34,126,130,0)'),
      warmLight: makeGlowTexture(256, 'rgba(255,199,119,0.95)', 'rgba(199,80,22,0)'),
      pumpkin: makePumpkinTexture(512),
      moon: makeMoonTexture(512),
      stain: makeStainTexture(256, 'rgba(18,23,17,0.48)'),
      hazard: makeHazardTexture({ label: '' }),
      poster: makePosterTexture(),
      graffiti: makeGraffitiTexture('不要玩水', 'DON\'T PLAY WITH WATER'),
    };
    this.materials = {
      mosaic: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.mosaic, 2.2, 2.2),
        roughness: 0.32,
        metalness: 0.03,
        color: 0xe7eee4,
      }),
      mosaicWall: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.mosaicPool, 9.4, 0.5),
        roughness: 0.3,
        metalness: 0.03,
        color: 0xd8e6df,
      }),
      mosaicPoolFloor: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.mosaicPool, 9.4, 31.2),
        roughness: 0.34,
        metalness: 0.02,
        color: 0xa9c8c3,
      }),
      concrete: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.concrete, 1, 1),
        roughness: 0.88,
        metalness: 0.03,
        color: 0x8f9789,
      }),
      metal: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.metal, 2, 2),
        roughness: 0.58,
        metalness: 0.54,
        color: 0x8e978b,
      }),
      darkMetal: simpleMetalMaterial(0x252f2c, 0.72),
      rust: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.rust, 1.5, 1.5),
        roughness: 0.8,
        metalness: 0.3,
        color: 0x8f7666,
      }),
      blackMetal: simpleMetalMaterial(0x0d1412, 0.82),
      orangePaint: new THREE.MeshStandardMaterial({ color: 0xbf6a27, roughness: 0.7, metalness: 0.18 }),
      tealPaint: new THREE.MeshStandardMaterial({ color: 0x37645f, roughness: 0.65, metalness: 0.2 }),
      whitePaint: new THREE.MeshStandardMaterial({ color: 0xc4d0c3, roughness: 0.7, metalness: 0.05 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x121c19, roughness: 0.94, metalness: 0.03 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x3d3528, roughness: 0.92, metalness: 0.01 }),
      bark: new THREE.MeshStandardMaterial({ color: 0x30312a, roughness: 0.96, metalness: 0.01 }),
      foliage: new THREE.MeshStandardMaterial({ color: 0x333a28, roughness: 0.92, metalness: 0.01, side: THREE.DoubleSide }),
      glowTeal: new THREE.MeshStandardMaterial({
        color: 0x052e2a,
        emissive: 0x19b9a5,
        emissiveIntensity: 1.4,
        roughness: 0.35,
        metalness: 0.2,
      }),
      glowOrange: new THREE.MeshStandardMaterial({
        color: 0x4a1a06,
        emissive: 0xff7f22,
        emissiveIntensity: 2.2,
        roughness: 0.4,
        metalness: 0.1,
      }),
      darkGlass: new THREE.MeshStandardMaterial({
        color: 0x0b1815,
        roughness: 0.18,
        metalness: 0.5,
        emissive: 0x0b2e2a,
        emissiveIntensity: 0.2,
      }),
    };
    this.materials.mosaic.side = THREE.DoubleSide;
    this.materials.mosaicWall.side = THREE.DoubleSide;
  }

  buildSky() {
    const skyGeometry = new THREE.SphereGeometry(620, 40, 24);
    const skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uFlash: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDirection;
        uniform float uTime;
        uniform float uFlash;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        void main() {
          vec3 dir = normalize(vDirection);
          float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 horizon = vec3(0.048, 0.085, 0.082);
          vec3 middle = vec3(0.018, 0.045, 0.058);
          vec3 zenith = vec3(0.006, 0.016, 0.028);
          vec3 col = mix(horizon, middle, smoothstep(0.45, 0.64, h));
          col = mix(col, zenith, smoothstep(0.62, 0.96, h));
          // Sickly green band low on the horizon.
          float band = exp(-pow((h - 0.52) * 13.0, 2.0));
          col += vec3(0.027, 0.052, 0.034) * band;
          // Slow, barely-there cloud strata.
          float clouds = sin(dir.x * 7.0 + uTime * 0.006) * sin(dir.z * 10.0 - uTime * 0.004);
          clouds += sin((dir.x + dir.z) * 19.0 + uTime * 0.008) * 0.4;
          clouds = smoothstep(0.35, 1.1, clouds) * smoothstep(0.47, 0.7, h);
          col += vec3(0.018, 0.026, 0.024) * clouds;
          float beneath = smoothstep(0.49, 0.44, h);
          col = mix(col, vec3(0.005, 0.012, 0.012), beneath * 0.92);
          col += vec3(0.22, 0.31, 0.34) * uFlash * (0.35 + 0.65 * smoothstep(0.4, 0.8, h));
          // Grain to keep the sky from banding.
          float grain = hash(dir * 421.0) * 0.006;
          gl_FragColor = vec4(col + grain, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(skyGeometry, skyMaterial);
    this.sky.renderOrder = -100;
    this.skyGroup.add(this.sky);

    const starCount = 540;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const color = new THREE.Color();
    for (let i = 0; i < starCount; i += 1) {
      const theta = Math.random() * TAU;
      const y = 0.17 + Math.random() * 0.8;
      const radius = Math.sqrt(1 - y * y);
      const r = 560;
      starPositions[i * 3] = Math.cos(theta) * radius * r;
      starPositions[i * 3 + 1] = y * r;
      starPositions[i * 3 + 2] = Math.sin(theta) * radius * r;
      color.setHSL(0.46 + Math.random() * 0.1, 0.18, 0.56 + Math.random() * 0.3);
      starColors[i * 3] = color.r;
      starColors[i * 3 + 1] = color.g;
      starColors[i * 3 + 2] = color.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 1.4,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.skyGroup.add(this.stars);

    const moonGlowMat = new THREE.SpriteMaterial({
      map: this.textures.moon,
      color: 0xbfcab1,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.moonSprite = new THREE.Sprite(moonGlowMat);
    this.moonSprite.scale.set(132, 132, 1);
    this.moonSprite.position.set(-245, 240, -500);
    this.skyGroup.add(this.moonSprite);
    const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(256, 'rgba(187,205,181,0.8)', 'rgba(98,130,112,0)'),
      color: 0x9cb0a1,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }));
    moonHalo.scale.set(290, 290, 1);
    moonHalo.position.copy(this.moonSprite.position);
    this.skyGroup.add(moonHalo);

    // Low ragged cloud shadows float above the tree line.
    const cloudTexture = makeGlowTexture(256, 'rgba(123,146,135,0.22)', 'rgba(65,82,74,0)');
    for (let i = 0; i < 7; i += 1) {
      const cloud = new THREE.Sprite(new THREE.SpriteMaterial({
        map: cloudTexture,
        color: i % 2 ? 0x52645d : 0x64756c,
        transparent: true,
        opacity: 0.17 + Math.random() * 0.1,
        depthWrite: false,
        fog: false,
      }));
      const angle = Math.random() * TAU;
      const r = 290 + Math.random() * 190;
      cloud.position.set(Math.cos(angle) * r, 80 + Math.random() * 120, Math.sin(angle) * r - 80);
      cloud.scale.set(180 + Math.random() * 130, 45 + Math.random() * 50, 1);
      this.skyGroup.add(cloud);
    }
    this.scene.add(this.skyGroup);
  }

  buildGround() {
    const groundGroup = new THREE.Group();
    const pieces = [
      { x: 0, z: 275, w: 1000, d: 450 },
      { x: 0, z: -275, w: 1000, d: 450 },
      { x: -257.5, z: 0, w: 485, d: 100 },
      { x: 257.5, z: 0, w: 485, d: 100 },
    ];
    for (const piece of pieces) {
      const material = groundPlaneMaterial(this.textures.ground, piece.w, piece.d, 17);
      const mesh = makePlane(piece.w, piece.d, material, piece.x, -0.045, piece.z);
      mesh.receiveShadow = true;
      groundGroup.add(mesh);
    }
    // Deck around the pool.
    const deckPieces = [
      { x: 0, z: 56, w: 50, d: 12 },
      { x: 0, z: -56, w: 50, d: 12 },
      { x: -20, z: 0, w: 10, d: 100 },
      { x: 20, z: 0, w: 10, d: 100 },
    ];
    for (const piece of deckPieces) {
      const map = setRepeat(this.textures.concrete, piece.w / 7, piece.d / 7);
      const material = new THREE.MeshStandardMaterial({
        map,
        color: 0x9aa393,
        roughness: 0.83,
        metalness: 0.04,
      });
      const deck = makePlane(piece.w, piece.d, material, piece.x, 0.005, piece.z);
      deck.receiveShadow = true;
      groundGroup.add(deck);
    }
    // Deep sea-green stain patches and broken slabs.
    for (let i = 0; i < 10; i += 1) {
      const radius = 2 + Math.random() * 5;
      const material = new THREE.MeshBasicMaterial({
        map: this.textures.stain,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        color: 0x425044,
      });
      const stain = makePlane(radius * 2, radius * 2, material, rand(-38, 38), 0.02, rand(-59, 59));
      groundGroup.add(stain);
    }
    this.scene.add(groundGroup);
    this.groundGroup = groundGroup;
  }

  buildPool() {
    const group = new THREE.Group();
    // Inner walls, facing the water.
    const wallHeight = -POOL_FLOOR;
    const wallCenterY = POOL_FLOOR + wallHeight / 2;
    const north = makePlane(POOL_HALF_W * 2, wallHeight, this.materials.mosaicWall, 0, wallCenterY, -POOL_HALF_L + 0.02);
    north.rotation.set(0, 0, 0);
    const south = north.clone();
    south.position.z = POOL_HALF_L - 0.02;
    south.rotation.y = Math.PI;
    const west = makePlane(POOL_HALF_L * 2, wallHeight, this.materials.mosaicWall.clone(), -POOL_HALF_W + 0.02, wallCenterY, 0);
    west.rotation.set(0, Math.PI / 2, 0);
    west.material.map = setRepeat(this.textures.mosaicPool, 31.2, 0.5);
    const east = west.clone();
    east.position.x = POOL_HALF_W - 0.02;
    east.rotation.y = -Math.PI / 2;
    [north, south, west, east].forEach(wall => {
      wall.receiveShadow = true;
      group.add(wall);
    });

    const floor = makePlane(POOL_HALF_W * 2, POOL_HALF_L * 2, this.materials.mosaicPoolFloor, 0, POOL_FLOOR, 0);
    floor.receiveShadow = true;
    group.add(floor);
    // A thin blue veil dims the mosaic toward the deep end.
    const veil = makePlane(POOL_HALF_W * 2 - 0.2, POOL_HALF_L * 2 - 0.2, new THREE.MeshBasicMaterial({
      color: 0x0c4556,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }), 0, POOL_FLOOR + 0.008, 0);
    group.add(veil);

    this.causticMaterial = new THREE.MeshBasicMaterial({
      map: setRepeat(this.textures.caustic, 4.0, 12.0),
      color: 0x8dfff0,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.causticPlane = makePlane(POOL_HALF_W * 2 - 0.7, POOL_HALF_L * 2 - 0.7, this.causticMaterial, 0, POOL_FLOOR + 0.02, 0);
    group.add(this.causticPlane);

    // Coping and the white mosaic border around the water.
    const copingMat = this.materials.mosaic.clone();
    copingMat.map = setRepeat(this.textures.mosaic, 12, 1.2);
    const northCoping = makeBox(POOL_HALF_W * 2 + 2.4, 0.1, 1.2, copingMat, 0, 0.025, POOL_HALF_L + 0.6);
    const southCoping = northCoping.clone();
    southCoping.position.z = -POOL_HALF_L - 0.6;
    const westCoping = makeBox(1.2, 0.1, POOL_HALF_L * 2, this.materials.mosaic.clone(), -POOL_HALF_W - 0.6, 0.025, 0);
    westCoping.material.map = setRepeat(this.textures.mosaic, 3, 28);
    const eastCoping = westCoping.clone();
    eastCoping.position.x = POOL_HALF_W + 0.6;
    [northCoping, southCoping, westCoping, eastCoping].forEach(item => {
      item.receiveShadow = true;
      item.castShadow = true;
      group.add(item);
    });

    // White curb lip catches the wet light.
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xcfddd2,
      roughness: 0.22,
      metalness: 0.04,
      emissive: 0x1b332f,
      emissiveIntensity: 0.25,
    });
    const lipN = makeBox(POOL_HALF_W * 2 + 2.2, 0.07, 0.14, trimMat, 0, 0.04, POOL_HALF_L);
    const lipS = lipN.clone();
    lipS.position.z = -POOL_HALF_L;
    const lipW = makeBox(0.14, 0.07, POOL_HALF_L * 2, trimMat, -POOL_HALF_W, 0.04, 0);
    const lipE = lipW.clone();
    lipE.position.x = POOL_HALF_W;
    group.add(lipN, lipS, lipW, lipE);

    // Water surface custom shader.
    this.waterUniforms = {
      uTime: { value: 0 },
      uNormalMap: { value: this.textures.waterNormal },
      uDeep: { value: new THREE.Color(0x0a3e50) },
      uShallow: { value: new THREE.Color(0x1f8690) },
      uSpec: { value: new THREE.Color(0xe8ffe4) },
      uFogColor: { value: new THREE.Color(0x091514) },
      uFogNear: { value: 42 },
      uFogFar: { value: 260 },
    };
    const waterGeometry = new THREE.PlaneGeometry(POOL_HALF_W * 2 - 0.08, POOL_HALF_L * 2 - 0.08, 32, 100);
    this.waterMaterial = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec3 vWorld;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uNormalMap;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSpec;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec3 vWorld;
        varying vec2 vUv;
        void main() {
          vec2 baseUv = vWorld.xz * 0.055;
          vec3 n1 = texture2D(uNormalMap, baseUv * 1.3 + vec2(uTime * 0.006, uTime * 0.003)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalMap, baseUv * 2.7 - vec2(uTime * 0.004, -uTime * 0.007)).xyz * 2.0 - 1.0;
          vec3 N = normalize(vec3((n1.x + n2.x) * 0.35, 1.0, (n1.y + n2.y) * 0.35));
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
          vec3 lightDir = normalize(vec3(-0.45, 0.8, -0.25));
          vec3 halfDir = normalize(lightDir + V);
          float spec = pow(max(dot(N, halfDir), 0.0), 120.0);
          float broadSpec = pow(max(dot(N, halfDir), 0.0), 18.0);
          vec3 color = mix(uDeep, uShallow, 0.25 + fres * 0.7);
          color += uSpec * spec * 1.8;
          color += vec3(0.3, 0.65, 0.58) * broadSpec * 0.18;
          // Long, soft reflections from the pool lights.
          float shimmer = sin(vWorld.z * 1.7 + sin(vWorld.x * 1.1 + uTime * 0.7) * 2.3 + uTime * 0.55);
          color += vec3(0.035, 0.18, 0.17) * smoothstep(0.88, 1.0, shimmer);
          // White foam collar at the tiled edges.
          float edge = min(min(vWorld.x + ${POOL_HALF_W.toFixed(1)}, ${POOL_HALF_W.toFixed(1)} - vWorld.x), min(vWorld.z + ${POOL_HALF_L.toFixed(1)}, ${POOL_HALF_L.toFixed(1)} - vWorld.z));
          float foam = smoothstep(0.75, 0.04, edge) * (0.24 + 0.12 * sin(uTime * 1.6 + vWorld.z * 0.32 + vWorld.x * 0.45));
          color += vec3(0.38, 0.68, 0.64) * foam;
          float fogFactor = smoothstep(uFogNear, uFogFar, length(cameraPosition - vWorld));
          color = mix(color, uFogColor, fogFactor);
          gl_FragColor = vec4(color, 0.73 + fres * 0.14 + foam * 0.06);
        }
      `,
    });
    this.water = new THREE.Mesh(waterGeometry, this.waterMaterial);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = WATER_LEVEL;
    this.water.renderOrder = 2;
    group.add(this.water);

    // Wet edge catches around the waterline.
    const waterlineMat = new THREE.MeshBasicMaterial({ color: 0x88d5ca, transparent: true, opacity: 0.24, depthWrite: false });
    const waterlineN = makeBox(POOL_HALF_W * 2, 0.025, 0.08, waterlineMat, 0, WATER_LEVEL + 0.01, POOL_HALF_L - 0.04);
    const waterlineS = waterlineN.clone();
    waterlineS.position.z = -POOL_HALF_L + 0.04;
    const waterlineW = makeBox(0.08, 0.025, POOL_HALF_L * 2, waterlineMat, -POOL_HALF_W + 0.04, WATER_LEVEL + 0.01, 0);
    const waterlineE = waterlineW.clone();
    waterlineE.position.x = POOL_HALF_W - 0.04;
    group.add(waterlineN, waterlineS, waterlineW, waterlineE);

    // Underwater lights and their glows.
    this.underwaterLights = [];
    const lightPositions = [
      [-POOL_HALF_W + 0.35, -0.72, 24],
      [POOL_HALF_W - 0.35, -0.72, -18],
      [-POOL_HALF_W + 0.35, -0.72, -38],
    ];
    for (let i = 0; i < lightPositions.length; i += 1) {
      const [x, y, z] = lightPositions[i];
      const housing = makeBox(0.24, 0.55, 0.9, this.materials.darkMetal, x, y, z);
      housing.rotation.y = Math.PI / 2;
      group.add(housing);
      const lens = makeBox(0.05, 0.36, 0.64, new THREE.MeshBasicMaterial({ color: 0x9afff2 }), x + (x < 0 ? 0.14 : -0.14), y, z);
      lens.rotation.y = Math.PI / 2;
      group.add(lens);
      const light = new THREE.PointLight(0x72ffee, 12, 20, 2.1);
      light.position.set(x + (x < 0 ? 1.2 : -1.2), y + 0.6, z);
      group.add(light);
      this.underwaterLights.push(light);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.pooledLight,
        color: 0x6effe8,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      glow.position.set(x + (x < 0 ? 2.1 : -2.1), -0.12, z);
      glow.scale.set(5.5, 2.4, 1);
      group.add(glow);
    }

    // Pool ladder at the near edge.
    const ladderGroup = new THREE.Group();
    const railMat = simpleMetalMaterial(0x667a73, 0.3);
    for (const dx of [-0.32, 0.32]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.05, 8), railMat);
      rail.position.set(dx, -0.85, 0);
      ladderGroup.add(rail);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 12, Math.PI), railMat);
      curl.position.set(dx, 0.17, 0.22);
      curl.rotation.y = Math.PI / 2;
      ladderGroup.add(curl);
    }
    for (let i = 0; i < 4; i += 1) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.64, 6), railMat);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, -1.55 + i * 0.38, 0);
      ladderGroup.add(rung);
    }
    ladderGroup.position.set(-13.62, 0, 45.3);
    ladderGroup.rotation.y = 0.02;
    group.add(ladderGroup);

    // Fine floating debris on the surface.
    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x2d3a2d, roughness: 1, side: THREE.DoubleSide });
    for (let i = 0; i < 18; i += 1) {
      const leaf = new THREE.Mesh(new THREE.CircleGeometry(rand(0.06, 0.16), 5), debrisMat);
      leaf.rotation.x = -Math.PI / 2;
      leaf.rotation.z = Math.random() * TAU;
      leaf.position.set(rand(-14, 14), WATER_LEVEL + 0.015, rand(-49, 49));
      leaf.scale.y = rand(0.4, 0.85);
      group.add(leaf);
    }

    this.poolGroup = group;
    this.scene.add(group);
  }

  buildPlatforms() {
    this.platformGroup = new THREE.Group();
    const randGen = mulberry32(77);
    const sideMat = this.materials.mosaic.clone();
    sideMat.map = setRepeat(this.textures.mosaic, 1.3, 0.22);
    const topMatBase = this.materials.mosaic.clone();
    const topMat = new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.mosaic, 1.28, 1.28),
      roughness: 0.28,
      metalness: 0.03,
      color: 0xf0f4e9,
      emissive: 0x0c2924,
      emissiveIntensity: 0.65,
    });
    this.platformTopMaterial = topMat;
    const topGuideMat = new THREE.MeshBasicMaterial({
      color: 0x6bc9b9,
      transparent: true,
      opacity: 0.62,
      toneMapped: false,
    });
    const trimMat = this.materials.glowTeal;
    const floatMat = new THREE.MeshStandardMaterial({ color: 0x263833, roughness: 0.6, metalness: 0.36 });
    const pontoonMat = new THREE.MeshStandardMaterial({ color: 0x5b3a20, roughness: 0.8, metalness: 0.2 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd79c });
    const glowMap = makeGlowTexture(128, 'rgba(255,209,145,0.9)', 'rgba(255,124,33,0)');

    for (let i = 0; i < PLATFORM_ROUTE_X.length; i += 1) {
      const x = PLATFORM_ROUTE_X[i];
      const z = PLATFORM_ROUTE_Z - i * PLATFORM_SPACING;
      const width = 3.0;
      const depth = 3.0;
      const top = PLATFORM_TOP + (i % 4) * 0.035;
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const base = makeBox(width, 0.34, depth, sideMat, 0, top - 0.18, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);
      const cap = makePlane(width, depth, topMat, 0, top + 0.006, 0);
      cap.receiveShadow = true;
      group.add(cap);
      // Soft rubber edges and a faint luminous trim make the safe route readable in the dark.
      const edgeColor = i % 3 === 0 ? 0x2ac6b5 : 0x1a7f77;
      const edgeMat = new THREE.MeshStandardMaterial({
        color: edgeColor,
        emissive: edgeColor,
        emissiveIntensity: i % 3 === 0 ? 0.55 : 0.28,
        roughness: 0.55,
      });
      group.add(makeBox(width + 0.04, 0.035, 0.05, edgeMat, 0, top - 0.018, depth / 2 + 0.01));
      group.add(makeBox(width + 0.04, 0.035, 0.05, edgeMat, 0, top - 0.018, -depth / 2 - 0.01));
      group.add(makeBox(0.05, 0.035, depth, edgeMat, width / 2 + 0.01, top - 0.018, 0));
      group.add(makeBox(0.05, 0.035, depth, edgeMat, -width / 2 - 0.01, top - 0.018, 0));
      // A flat painted safety guide remains legible from above, even when lamp light is scarce.
      group.add(makeBox(width - 0.24, 0.008, 0.035, topGuideMat, 0, top + 0.012, depth / 2 - 0.07));
      group.add(makeBox(width - 0.24, 0.008, 0.035, topGuideMat, 0, top + 0.012, -depth / 2 + 0.07));
      group.add(makeBox(0.035, 0.008, depth - 0.24, topGuideMat, width / 2 - 0.07, top + 0.012, 0));
      group.add(makeBox(0.035, 0.008, depth - 0.24, topGuideMat, -width / 2 + 0.07, top + 0.012, 0));

      // Two weathered floats under each tile.
      for (const dz of [-0.92, 0.92]) {
        const float = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 2.6, 10), pontoonMat);
        float.rotation.z = Math.PI / 2;
        float.position.set(0, top - 0.53, dz);
        group.add(float);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 6, 12), this.materials.darkMetal);
        band.rotation.y = Math.PI / 2;
        band.position.set(0.55, top - 0.53, dz);
        group.add(band);
      }
      // Mooring cleat and rope loop.
      const cleat = makeBox(0.13, 0.11, 0.28, this.materials.metal, width / 2 - 0.32, top + 0.055, depth / 2 - 0.35);
      group.add(cleat);
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.038, 6, 14), new THREE.MeshStandardMaterial({ color: 0x88754c, roughness: 1 }));
      rope.rotation.x = Math.PI / 2;
      rope.position.set(width / 2 - 0.32, top + 0.04, depth / 2 - 0.35);
      group.add(rope);

      // A tiny navigation lamp on some platforms.
      if (true) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.83, 5), this.materials.darkMetal);
        pole.position.set(-width / 2 + 0.24, top + 0.41, -depth / 2 + 0.24);
        group.add(pole);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), lampMat);
        orb.position.set(-width / 2 + 0.24, top + 0.87, -depth / 2 + 0.24);
        group.add(orb);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowMap,
          color: 0xffbd78,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }));
        glow.position.copy(orb.position);
        glow.scale.set(1.25, 1.25, 1);
        group.add(glow);
        this.lampMaterials.push(lampMat);
      }

      // Code marker, inactive until this platform is selected.
      const marker = this.createDigitMarker(top, i);
      group.add(marker.group);

      const platform = {
        index: i,
        x,
        z,
        width,
        depth,
        top,
        group,
        marker,
        activeDigit: null,
        collected: false,
      };
      this.platforms.push(platform);
      this.digitMarkers.push(marker);
      this.platformGroup.add(group);
    }

    // A thin web of guide ropes between a few platforms — decoration, not collision.
    const ropeMaterial = new THREE.LineBasicMaterial({ color: 0x5c5b43, transparent: true, opacity: 0.38 });
    for (let i = 0; i < this.platforms.length - 1; i += 3) {
      const a = this.platforms[i];
      const b = this.platforms[i + 1];
      const points = [];
      for (let j = 0; j <= 10; j += 1) {
        const t = j / 10;
        points.push(new THREE.Vector3(
          THREE.MathUtils.lerp(a.x + 1.2, b.x - 1.2, t),
          THREE.MathUtils.lerp(a.top - 0.3, b.top - 0.3, t) - Math.sin(t * Math.PI) * 0.26,
          THREE.MathUtils.lerp(a.z, b.z, t),
        ));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(points);
      this.platformGroup.add(new THREE.Line(geo, ropeMaterial));
    }
    this.scene.add(this.platformGroup);
  }

  createDigitMarker(top, index) {
    const group = new THREE.Group();
    group.position.y = top;
    const glowMap = makeGlowTexture(256, 'rgba(255,213,146,0.92)', 'rgba(255,105,24,0)');
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowMap,
      color: 0xffae4e,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    halo.position.set(0, 1.55, 0);
    halo.scale.set(3.8, 3.8, 1);
    halo.material.opacity = 0.42;
    group.add(halo);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.018, 6, 32), new THREE.MeshBasicMaterial({
      color: 0xffbd70,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.08;
    group.add(ring);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.008, 4, 32), new THREE.MeshBasicMaterial({
      color: 0xffd193,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.03;
    group.add(ring2);

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffb35f,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.46, 2.15, 10, 1, true), beamMat);
    beam.position.y = 1.06;
    beamMat.opacity = 0.14;
    group.add(beam);

    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshStandardMaterial({
        color: 0x2a1006,
        roughness: 0.35,
        metalness: 0.28,
        emissive: 0xff6b1a,
        emissiveIntensity: 0.35,
        flatShading: true,
      }),
    );
    shard.position.set(0.42, 1.16, 0.1);
    shard.scale.set(0.6, 1.45, 0.6);
    group.add(shard);

    const digitMaterial = new THREE.SpriteMaterial({
      map: makeGlyphTexture('?', { color: '#ffe8bb', glow: '#ff7b20' }),
      transparent: true,
      depthWrite: false,
      color: 0xffffff,
    });
    const digit = new THREE.Sprite(digitMaterial);
    digit.position.set(0, 1.67, 0);
    digit.scale.set(1.0, 1.25, 1);
    digit.material.opacity = 1;
    group.add(digit);

    group.visible = false;
    return {
      group,
      halo,
      digit,
      ring,
      ring2,
      beam,
      shard,
      index,
      active: false,
      baseY: top,
      collected: false,
    };
  }

  buildGate() {
    const group = new THREE.Group();
    const facade = new THREE.Group();
    facade.position.set(0, 0, -58.6);
    // Side piers leave a 4.3m-wide doorway.
    const leftPier = makeBox(10.1, 8.6, 2.0, this.materials.concrete, -7.35, 4.3, 0);
    const rightPier = makeBox(10.1, 8.6, 2.0, this.materials.concrete, 7.35, 4.3, 0);
    const header = makeBox(24, 4.3, 2.0, this.materials.concrete, 0, 6.55, 0);
    const upperTower = makeBox(13, 1.4, 2.3, this.materials.concrete, 0, 8.05, 0.05);
    [leftPier, rightPier, header, upperTower].forEach(mesh => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      facade.add(mesh);
    });
    // Tile the lower facade in broad lanes.
    const tileMat = new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.mosaic, 4, 4),
      color: 0xb9c6bb,
      roughness: 0.54,
      metalness: 0.03,
    });
    for (let i = 0; i < 6; i += 1) {
      const strip = makePlane(2.2, 3.2, this.materials.mosaic.clone(), -9.2 + i * 3.65, 2.25, 1.02);
      strip.material.map = setRepeat(this.textures.mosaic, 3.6, 5.2);
      strip.material.color.setHex(0x9eada1);
      facade.add(strip);
    }
    const dado = makeBox(24.4, 1.1, 0.14, this.materials.concreteDark || this.materials.concrete, 0, 0.58, 1.02);
    dado.material = this.materials.concreteDark || this.materials.concrete;
    facade.add(dado);
    // Soiled bands and rust streaks below the windows.
    for (let i = 0; i < 9; i += 1) {
      const streak = makePlane(rand(0.12, 0.4), rand(0.8, 3.5), new THREE.MeshBasicMaterial({
        color: 0x243029,
        transparent: true,
        opacity: rand(0.12, 0.3),
        depthWrite: false,
      }), rand(-11.7, 11.7), rand(4.4, 7.9), 1.09);
      facade.add(streak);
    }
    const lintel = makeBox(5.4, 0.36, 0.45, this.materials.metal, 0, 4.46, 1.35);
    facade.add(lintel);
    const threshold = makeBox(4.8, 0.1, 1.1, this.materials.metal, 0, 0.06, 1.75);
    facade.add(threshold);

    // Door frame.
    const frameMat = this.materials.darkMetal;
    facade.add(makeBox(0.4, 4.55, 0.6, frameMat, -2.35, 2.26, 1.64));
    facade.add(makeBox(0.4, 4.55, 0.6, frameMat, 2.35, 2.26, 1.64));
    facade.add(makeBox(5.1, 0.36, 0.6, frameMat, 0, 4.42, 1.64));
    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 0.06), new THREE.MeshStandardMaterial({
      map: this.textures.hazard,
      roughness: 0.8,
      metalness: 0.15,
    }));
    hazardBar.position.set(0, 0.2, 1.98);
    facade.add(hazardBar);

    // Double sliding door, on its own pivot/group so it can rise into the wall.
    this.doorGroup = new THREE.Group();
    this.doorGroup.position.set(0, 0, 0.85);
    const doorMat = new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.rust, 1.4, 2.6),
      color: 0x7f7c6d,
      roughness: 0.72,
      metalness: 0.34,
    });
    const doorTrim = new THREE.MeshStandardMaterial({ color: 0x3a3f36, roughness: 0.54, metalness: 0.48 });
    const portMat = new THREE.MeshStandardMaterial({
      color: 0x0a1815,
      roughness: 0.17,
      metalness: 0.55,
      emissive: 0x0d332d,
      emissiveIntensity: 0.25,
    });
    for (const side of [-1, 1]) {
      const panel = makeBox(2.15, 4.14, 0.22, doorMat, side * 1.075, 2.07, 0);
      panel.castShadow = true;
      panel.receiveShadow = true;
      this.doorGroup.add(panel);
      const seam = makeBox(0.06, 4.14, 0.25, doorTrim, side * 0.02, 2.07, 0.01);
      this.doorGroup.add(seam);
      for (const y of [0.7, 1.8, 2.9, 3.7]) {
        this.doorGroup.add(makeBox(2.15, 0.055, 0.26, doorTrim, side * 1.075, y, 0.01));
      }
      const port = new THREE.Mesh(new THREE.CircleGeometry(0.22, 18), portMat);
      port.position.set(side * 1.075, 3.34, 0.13);
      this.doorGroup.add(port);
      const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.035, 6, 24), doorTrim);
      portRing.position.copy(port.position);
      this.doorGroup.add(portRing);
      for (let i = 0; i < 10; i += 1) {
        const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.028, 5, 4), doorTrim);
        const row = Math.floor(i / 5);
        bolt.position.set(side * (0.28 + (i % 5) * 0.37), 0.4 + row * 2.9, 0.13);
        this.doorGroup.add(bolt);
      }
    }
    this.doorGroup.add(makeBox(0.1, 4.14, 0.27, doorTrim, 0, 2.07, 0.01));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.026, 5, 16, Math.PI * 1.4), this.materials.metal);
    handle.rotation.z = -0.5;
    handle.position.set(-0.26, 1.03, 0.16);
    this.doorGroup.add(handle);
    facade.add(this.doorGroup);

    // Glowing access strip around the door.
    this.doorGlowMaterial = new THREE.MeshBasicMaterial({
      color: 0xff5f2a,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.doorGlowMaterials.push(this.doorGlowMaterial);
    const glowLeft = makeBox(0.055, 4.1, 0.04, this.doorGlowMaterial, -2.56, 2.06, 1.97);
    const glowRight = glowLeft.clone();
    glowRight.position.x = 2.56;
    const glowTop = makeBox(5.12, 0.055, 0.04, this.doorGlowMaterial, 0, 4.2, 1.97);
    facade.add(glowLeft, glowRight, glowTop);

    // Large industrial plaque above the lintel.
    const plaqueTex = makePlaqueTexture({
      title: 'P-01',
      sub: '排水闸门 · DRAIN CONTROL',
      accent: '#d2bd7a',
      dark: '#1b2521',
    });
    const plaqueMat = new THREE.MeshBasicMaterial({
      map: plaqueTex,
      color: 0xcdbb87,
      toneMapped: true,
    });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.8), plaqueMat);
    plaque.position.set(0, 5.6, 1.03);
    facade.add(plaque);
    const plaqueFrame = makeBox(5.9, 2.1, 0.12, this.materials.darkMetal, 0, 5.6, 0.95);
    facade.add(plaqueFrame);
    facade.add(plaque);

    // Exposed pipes and a big valve wheel.
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x3d4941, roughness: 0.56, metalness: 0.65 });
    for (const side of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 7.2, 9), pipeMat);
      pipe.position.set(side * 10.4, 3.8, 1.65);
      facade.add(pipe);
      for (let y = 1.1; y < 6.8; y += 1.6) {
        const clamp = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.04, 5, 12), this.materials.rust);
        clamp.rotation.x = Math.PI / 2;
        clamp.position.set(side * 10.4, y, 1.65);
        facade.add(clamp);
      }
    }
    const valveGroup = new THREE.Group();
    valveGroup.position.set(-6.0, 3.2, 1.8);
    const valveRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 6, 24), this.materials.rust);
    valveGroup.add(valveRing);
    for (let i = 0; i < 5; i += 1) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5), this.materials.rust);
      spoke.rotation.z = (i / 5) * Math.PI;
      valveGroup.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8), this.materials.darkMetal);
    hub.rotation.x = Math.PI / 2;
    valveGroup.add(hub);
    facade.add(valveGroup);

    // Wall lamps.
    this.gateLampMaterials = [];
    for (const side of [-1, 1]) {
      const cage = new THREE.Group();
      cage.position.set(side * 2.95, 4.78, 1.88);
      const bracket = makeBox(0.07, 0.55, 0.4, this.materials.darkMetal, 0, 0.33, 0.1);
      cage.add(bracket);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 8, 1, true), this.materials.darkMetal);
      shade.position.y = 0.04;
      cage.add(shade);
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffc879 });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), bulbMat);
      bulb.position.y = -0.08;
      cage.add(bulb);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.warmLight,
        color: 0xffb763,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      glow.position.y = -0.08;
      glow.scale.set(1.2, 1.2, 1);
      cage.add(glow);
      this.gateLampMaterials.push(bulbMat);
      facade.add(cage);
    }

    // Keypad assembly.
    const keypadGroup = new THREE.Group();
    keypadGroup.position.set(DOOR_KEYPAD_WORLD.x, DOOR_KEYPAD_WORLD.y, 1.4);
    const keypadBody = makeBox(0.56, 0.84, 0.2, this.materials.darkMetal, 0, 0, 0);
    keypadGroup.add(keypadBody);
    const keypadFace = makeBox(0.46, 0.74, 0.025, new THREE.MeshStandardMaterial({
      color: 0x1c2521,
      roughness: 0.42,
      metalness: 0.55,
    }), 0, 0, 0.11);
    keypadGroup.add(keypadFace);
    this.keypadScreenTexture = makeKeypadScreenTexture('', { status: 'LOCKED' });
    this.keypadScreenMaterial = new THREE.MeshBasicMaterial({
      map: this.keypadScreenTexture,
      transparent: false,
      toneMapped: false,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.19), this.keypadScreenMaterial);
    screen.position.set(0, 0.22, 0.128);
    keypadGroup.add(screen);
    this.keypadScreen = screen;
    this.keypadButtons = [];
    const buttonMat = new THREE.MeshStandardMaterial({ color: 0x56635b, roughness: 0.5, metalness: 0.4 });
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        const btn = makeBox(0.09, 0.055, 0.018, buttonMat, -0.13 + col * 0.13, -0.13 - row * 0.075, 0.13);
        this.keypadButtons.push(btn);
        keypadGroup.add(btn);
      }
    }
    const keypadGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.pooledLight,
      color: 0x67ffc6,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    keypadGlow.position.set(0, 0.22, 0.18);
    keypadGlow.scale.set(0.9, 0.5, 1);
    keypadGroup.add(keypadGlow);
    this.keypadGlow = keypadGlow;
    this.keypadLight = new THREE.PointLight(0x7dffd1, 2.5, 3.4, 2);
    this.keypadLight.position.set(0, 0.25, 0.32);
    keypadGroup.add(this.keypadLight);
    facade.add(keypadGroup);

    // A red warning lamp above the door.
    const warningMat = new THREE.MeshBasicMaterial({ color: 0xff3f24 });
    const warningLamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), warningMat);
    warningLamp.position.set(0, 4.75, 1.86);
    facade.add(warningLamp);
    this.gateWarningMaterial = warningMat;
    const warningGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xff3a22,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    warningGlow.position.copy(warningLamp.position);
    warningGlow.scale.set(0.8, 0.8, 1);
    facade.add(warningGlow);

    // Floodlight over the door.
    // A tall guide light above the pump station can be seen from the start deck.
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 6), this.materials.darkMetal);
    mast.position.set(-11.5, 10.2, 0);
    facade.add(mast);
    const mastLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb45e }));
    mastLamp.position.set(-11.5, 12.35, 0);
    facade.add(mastLamp);
    this.gateBeaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xffa851,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    this.gateBeaconGlow.position.set(-11.5, 12.35, 0.2);
    this.gateBeaconGlow.scale.set(3.4, 3.4, 1);
    facade.add(this.gateBeaconGlow);
    const floodHousing = makeBox(0.9, 0.32, 0.45, this.materials.darkMetal, 0, 7.35, 2.0);
    facade.add(floodHousing);
    const floodLens = makeBox(0.7, 0.14, 0.04, new THREE.MeshBasicMaterial({ color: 0xffe3b4 }), 0, 7.18, 2.24);
    facade.add(floodLens);
    this.gateFloodGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xffcf8b,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    this.gateFloodGlow.position.set(0, 7.15, 2.35);
    this.gateFloodGlow.scale.set(3.2, 1.8, 1);
    facade.add(this.gateFloodGlow);
    group.add(facade);

    // The corridor beyond the door.
    const interior = new THREE.Group();
    interior.position.set(0, 0, -58.45);
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x18221e, roughness: 0.86, metalness: 0.04, side: THREE.DoubleSide });
    // A hollow service corridor. It is only visible once the doors rise.
    const corridorLength = 9.0;
    for (const side of [-1, 1]) {
      const wall = makeBox(0.25, 5.4, corridorLength, innerMat, side * 3.4, 2.7, -corridorLength / 2);
      interior.add(wall);
    }
    interior.add(makeBox(7.0, 0.25, corridorLength, innerMat, 0, 5.4, -corridorLength / 2));
    const backWall = makeBox(7.0, 5.4, 0.25, innerMat, 0, 2.7, -corridorLength);
    interior.add(backWall);
    const floor = makePlane(6.7, corridorLength, this.materials.metal, 0, 0.035, -corridorLength / 2);
    interior.add(floor);
    // A cool green emergency strip and a bright vanishing point.
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x8effc2, transparent: true, opacity: 0.5, toneMapped: false });
    for (const side of [-1, 1]) {
      interior.add(makeBox(0.06, 0.06, corridorLength - 0.4, stripMat, side * 3.18, 0.15, -corridorLength / 2));
    }
    this.escapeLightMat = new THREE.MeshBasicMaterial({
      color: 0xd9ffd2,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    const lightPanel = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.4), this.escapeLightMat);
    lightPanel.position.set(0, 2.4, -corridorLength + 0.14);
    interior.add(lightPanel);
    this.escapeWall = lightPanel;
    this.escapeRoomLight = new THREE.PointLight(0xd3ffcf, 0, 14, 2);
    this.escapeRoomLight.position.set(0, 2.8, -6.6);
    interior.add(this.escapeRoomLight);
    this.escapeLight = this.escapeRoomLight;
    group.add(interior);

    // Side railings around the far deck, but never across the doorway.
    const railMat = this.materials.metal;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.05, 6), railMat);
        post.position.set(side * (5 + i * 1.7), 0.525, -55.2);
        group.add(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 5.4, 6), railMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(side * 7.55, 1.0, -55.2);
      group.add(bar);
    }
    group.add(facade);
    this.scene.add(group);
    this.gateGroup = group;
  }

  buildSetDressing() {
    const group = new THREE.Group();
    this.propsGroup = group;

    // Poolside warning signs.
    this.makeWarningSign(group, -7.0, 53.2, 0, 0.9);
    this.makeWarningSign(group, -17.2, 36.0, Math.PI / 2, 1.0);
    this.makeWarningSign(group, 17.2, -29.0, -Math.PI / 2, 0.92);
    this.makeWarningSign(group, -17.2, -44.0, Math.PI / 2, 0.86);

    // Depth plaques on the coping.
    const depthTex = makePlaqueTexture({
      title: '1.5 m',
      sub: '水深 · WATER DEPTH',
      accent: '#95d8d0',
      dark: '#152723',
      seed: 17,
    });
    const depthMat = new THREE.MeshStandardMaterial({ map: depthTex, roughness: 0.4, metalness: 0.25 });
    for (const [x, z, ry] of [[-15.8, 36, Math.PI / 2], [15.8, -36, -Math.PI / 2], [5.2, 50.7, 0]]) {
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.6), depthMat);
      plaque.position.set(x, 0.55, z);
      plaque.rotation.y = ry;
      group.add(plaque);
      const back = makeBox(1.9, 0.7, 0.05, this.materials.darkMetal, x, 0.55, z);
      back.rotation.y = ry;
      back.position.add(new THREE.Vector3(-Math.sin(ry) * 0.035, 0, -Math.cos(ry) * 0.035));
      group.add(back);
      group.add(plaque);
    }

    this.buildKiosk(group);
    this.buildChangingRooms(group);
    this.buildLifeguardChair(group);
    this.buildBenches(group);
    this.buildLampPosts(group);
    this.buildEntranceArch(group);
    this.buildWaterslide(group);
    this.buildFerrisWheel(group);
    this.buildWaterTower(group);
    this.buildLifebuoys(group);
    this.buildClawMarks(group);
    this.buildVegetation(group);

    // A blood-red keep-out warning painted on the pump house.
    const graffiti = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 3.05), new THREE.MeshBasicMaterial({
      map: this.textures.graffiti,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }));
    graffiti.position.set(-7.2, 2.7, -57.5);
    graffiti.rotation.z = -0.015;
    group.add(graffiti);

    this.scene.add(group);
  }

  makeWarningSign(parent, x, z, rotationY = 0, scale = 1) {
    const signGroup = new THREE.Group();
    signGroup.position.set(x, 0, z);
    signGroup.rotation.y = rotationY;
    signGroup.scale.setScalar(scale);
    const postMat = this.materials.wood;
    for (const dx of [-0.72, 0.72]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.55, 6), postMat);
      post.position.set(dx, 1.27, 0);
      post.castShadow = true;
      signGroup.add(post);
    }
    const boardMat = new THREE.MeshStandardMaterial({
      map: this.textures.poster,
      roughness: 0.92,
      metalness: 0.01,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.25), boardMat);
    mesh.position.set(0, 1.48, 0.055);
    mesh.rotation.x = -0.03;
    signGroup.add(mesh);
    const back = makeBox(1.92, 2.37, 0.065, new THREE.MeshStandardMaterial({ color: 0x5b5743, roughness: 1 }), 0, 1.48, 0);
    back.rotation.x = -0.03;
    signGroup.add(back);
    signGroup.add(mesh);
    const bracket = makeBox(1.2, 0.06, 0.08, this.materials.darkMetal, 0, 0.35, 0.02);
    signGroup.add(bracket);
    parent.add(signGroup);
  }

  buildKiosk(parent) {
    const group = new THREE.Group();
    group.position.set(29.5, 0, 47.5);
    group.rotation.y = -Math.PI / 2 + 0.08;
    const base = makeBox(7.2, 3.2, 4.6, this.materials.concrete, 0, 1.6, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    const roof = makeBox(7.8, 0.24, 5.0, this.materials.rust, 0, 3.3, 0);
    roof.castShadow = true;
    group.add(roof);
    const awning = makeBox(6.8, 0.12, 1.8, new THREE.MeshStandardMaterial({ color: 0x4b5d52, roughness: 0.8, metalness: 0.12 }), 0, 2.9, 2.8);
    awning.rotation.x = -0.14;
    group.add(awning);
    // Closed metal shutter.
    const shutterMat = new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.metal, 3, 1.5),
      color: 0x68706a,
      roughness: 0.68,
      metalness: 0.46,
    });
    const shutter = makeBox(4.4, 1.9, 0.12, shutterMat, 0.2, 1.55, 2.35);
    group.add(shutter);
    for (let i = 0; i < 13; i += 1) {
      group.add(makeBox(4.3, 0.018, 0.04, this.materials.darkMetal, 0.2, 0.65 + i * 0.14, 2.43));
    }
    const counter = makeBox(4.7, 0.18, 0.7, this.materials.wood, 0.2, 0.94, 2.6);
    group.add(counter);
    const signCanvas = makeSignTexture({
      width: 512,
      height: 256,
      title: '水枪租赁',
      subtitle: 'RENTALS · CLOSED',
      lines: ['今日不营业', '水里有东西'],
      accent: '#a94721',
      bg: '#bfb79c',
      seed: 27,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 2.05), new THREE.MeshStandardMaterial({
      map: signCanvas,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }));
    sign.position.set(0.1, 2.45, 2.46);
    group.add(sign);
    // A dim, buzzing service lamp.
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc477 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 7, 5), lampMat);
    bulb.position.set(2.2, 3.0, 2.46);
    group.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xffad55,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    glow.position.copy(bulb.position);
    glow.scale.set(1.4, 1.4, 1);
    group.add(glow);
    this.kioskLight = new THREE.PointLight(0xffa55a, 9, 9, 2);
    this.kioskLight.position.set(2.2, 2.8, 2.9);
    group.add(this.kioskLight);
    // Crates.
    group.add(makeBox(1.2, 0.65, 1.2, this.materials.wood, -3.1, 0.33, 2.7));
    group.add(makeBox(0.8, 0.45, 0.9, this.materials.wood, -2.5, 0.87, 2.8));
    parent.add(group);
    this.kioskGroup = group;
  }

  buildChangingRooms(parent) {
    const group = new THREE.Group();
    group.position.set(-28.4, 0, 48.0);
    group.rotation.y = Math.PI / 2 + 0.06;
    const shell = makeBox(7.4, 2.8, 4.1, this.materials.concrete, 0, 1.4, 0);
    shell.castShadow = true;
    shell.receiveShadow = true;
    group.add(shell);
    const roof = makeBox(8.0, 0.2, 4.7, this.materials.rust, 0, 2.9, 0);
    group.add(roof);
    const doorMat = new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.rust, 0.7, 1.4),
      color: 0x7d7062,
      roughness: 0.8,
      metalness: 0.25,
    });
    for (let i = 0; i < 3; i += 1) {
      const stall = new THREE.Group();
      stall.position.set(-2.25 + i * 2.25, 0, 2.08);
      const door = makeBox(1.7, 2.2, 0.1, doorMat, 0, 1.1, 0);
      stall.add(door);
      for (let j = 0; j < 5; j += 1) {
        stall.add(makeBox(1.53, 0.03, 0.02, this.materials.darkMetal, 0, 0.3 + j * 0.4, 0.06));
      }
      stall.add(makeBox(0.08, 0.08, 0.1, this.materials.metal, 0.65, 1.15, 0.09));
      group.add(stall);
    }
    const signTex = makeSignTexture({
      width: 640,
      height: 256,
      title: '更衣室',
      subtitle: 'CHANGING ROOMS',
      lines: ['请勿在池内嬉水'],
      accent: '#5b7f75',
      bg: '#b6b4a0',
      seed: 12,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.84), new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.92,
      side: THREE.DoubleSide,
    }));
    sign.position.set(0, 2.3, 2.12);
    group.add(sign);
    // Exposed lockers.
    for (let i = 0; i < 3; i += 1) {
      const locker = makeBox(0.9, 1.75, 0.52, this.materials.rust, -1.0 + i * 0.98, 0.875, 3.0);
      group.add(locker);
      const handle = makeBox(0.05, 0.2, 0.03, this.materials.metal, -0.65 + i * 0.98, 0.95, 3.28);
      group.add(handle);
    }
    parent.add(group);
  }

  buildLifeguardChair(parent) {
    const group = new THREE.Group();
    group.position.set(-19.3, 0, 10.5);
    group.rotation.y = Math.PI / 2 - 0.25;
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a6950, roughness: 0.9, metalness: 0.02 });
    for (const x of [-0.7, 0.7]) {
      for (const z of [-0.7, 0.7]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.35, 5), wood);
        leg.position.set(x * (z > 0 ? 1 : 0.7), 1.68, z * 0.7);
        leg.rotation.z = x * 0.055;
        leg.rotation.x = z * 0.04;
        group.add(leg);
      }
    }
    const deck = makeBox(2.2, 0.18, 2.0, wood, 0, 3.3, 0);
    deck.castShadow = true;
    group.add(deck);
    const chairBack = makeBox(1.5, 0.12, 0.9, wood, 0, 3.9, -0.48);
    chairBack.rotation.x = -0.2;
    group.add(chairBack);
    const seat = makeBox(1.4, 0.12, 0.7, wood, 0, 3.55, 0.35);
    group.add(seat);
    for (const x of [-0.6, 0.6]) {
      const arm = makeBox(0.1, 0.1, 0.8, wood, x, 3.7, 0.1);
      group.add(arm);
    }
    // Torn umbrella skeleton.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 3.2, 6), this.materials.metal);
    pole.position.set(0, 5.0, 0);
    group.add(pole);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x7a4938, roughness: 0.85, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i += 1) {
      if (i === 2 || i === 6) continue;
      const rib = new THREE.Mesh(new THREE.ConeGeometry(1.8, 0.42, 3, 1, true), canopyMat);
      rib.position.set(0, 6.35, 0);
      rib.rotation.y = (i / 8) * TAU;
      rib.rotation.z = 0.3;
      rib.scale.set(1, 1, 0.14);
      group.add(rib);
    }
    parent.add(group);
  }

  buildBenches(parent) {
    const benchWood = new THREE.MeshStandardMaterial({ color: 0x594a37, roughness: 0.92 });
    for (const [x, z, ry] of [[-20.8, -13, Math.PI / 2], [19.8, 36, -Math.PI / 2], [18.5, -48, -Math.PI / 2]]) {
      const bench = new THREE.Group();
      bench.position.set(x, 0, z);
      bench.rotation.y = ry;
      for (const dx of [-0.9, 0.9]) {
        const leg = makeBox(0.08, 0.45, 0.65, this.materials.darkMetal, dx, 0.225, 0);
        bench.add(leg);
      }
      const seat = makeBox(2.4, 0.09, 0.68, benchWood, 0, 0.48, 0);
      seat.rotation.z = 0.005;
      bench.add(seat);
      const back = makeBox(2.4, 0.56, 0.08, benchWood, 0, 0.86, -0.3);
      back.rotation.x = -0.1;
      bench.add(back);
      parent.add(bench);
    }
  }

  buildLampPosts(parent) {
    const poleMat = this.materials.darkMetal;
    this.lampPostBulbs = [];
    const positions = [
      [-22.0, 43, 1.0], [22.0, 34, -1.0], [-22.0, -12, 1.0], [22.0, -40, -1.0],
    ];
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffc57d });
    this.lampPostGlowMat = new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xffa85d,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let p = 0; p < positions.length; p += 1) {
      const [x, z, dir] = positions[p];
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.36, 0.34, 8), this.materials.concrete);
      base.position.y = 0.17;
      group.add(base);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 4.6, 7), poleMat);
      pole.position.y = 2.45;
      group.add(pole);
      const arm = makeBox(1.15, 0.06, 0.06, poleMat, 0.45 * dir, 4.62, 0);
      group.add(arm);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 8, 1, true), poleMat);
      shade.position.set(0.95 * dir, 4.54, 0);
      shade.rotation.z = Math.PI;
      group.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), bulbMat.clone());
      bulb.position.set(0.95 * dir, 4.42, 0);
      group.add(bulb);
      const glow = new THREE.Sprite(this.lampPostGlowMat.clone());
      glow.position.copy(bulb.position);
      glow.scale.set(2.0, 2.0, 1);
      group.add(glow);
      this.lampPostBulbs.push({ bulb, glow, baseOpacity: glow.material.opacity, flicker: 0.2 + Math.random() * 1.2 });
      if (p === 0) {
        this.startLamp = new THREE.PointLight(0xffbd80, 28, 28, 2);
        this.startLamp.position.set(x + 0.9, 4.35, z);
        group.add(this.startLamp);
      }
      parent.add(group);
    }
    // One warm light by the far door helps the destination read through the fog.
    const farLampLight = new THREE.PointLight(0xffd19b, 60, 22, 2);
    farLampLight.position.set(0, 6.6, -54.4);
    farLampLight.castShadow = false;
    parent.add(farLampLight);
    this.gateLight = farLampLight;
  }

  buildEntranceArch(parent) {
    const group = new THREE.Group();
    group.position.set(0, 0, 65.5);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x4b4d40, roughness: 0.83, metalness: 0.18 });
    for (const x of [-6.2, 6.2]) {
      const base = makeBox(1.0, 0.7, 1.0, this.materials.concrete, x, 0.35, 0);
      group.add(base);
      const post = makeBox(0.65, 7.4, 0.65, postMat, x, 4.2, 0);
      group.add(post);
      const cap = makeBox(0.9, 0.2, 0.9, this.materials.rust, x, 7.98, 0);
      group.add(cap);
    }
    const header = makeBox(14.2, 1.25, 0.85, this.materials.darkMetal, 0, 7.1, 0);
    group.add(header);
    const textTex = makeGraffitiTexture('静水池', 'STILL WATER · LEVEL 01', { width: 1024, height: 256 });
    const text = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 2.3), new THREE.MeshBasicMaterial({
      map: textTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      color: 0xd4b177,
    }));
    text.position.set(0, 7.1, 0.46);
    group.add(text);
    parent.add(group);
    this.entranceArch = group;
  }

  buildWaterslide(parent) {
    const group = new THREE.Group();
    const towerX = -32.0;
    const towerZ = 23.0;
    const metal = this.materials.metal;
    const postGeo = new THREE.CylinderGeometry(0.14, 0.2, 17, 7);
    for (const dx of [-2.4, 2.4]) {
      for (const dz of [-2.4, 2.4]) {
        const post = new THREE.Mesh(postGeo, metal);
        post.position.set(towerX + dx, 8.5, towerZ + dz);
        group.add(post);
      }
    }
    // Cross-bracing.
    for (let level = 1; level < 5; level += 1) {
      const y = level * 3.5;
      group.add(makeBox(5.2, 0.1, 0.1, metal, towerX, y, towerZ - 2.4));
      group.add(makeBox(0.1, 0.1, 5.2, metal, towerX - 2.4, y, towerZ));
    }
    const platform = makeBox(6.0, 0.25, 6.0, this.materials.concrete, towerX, 17.1, towerZ);
    platform.castShadow = true;
    group.add(platform);
    const roof = makeBox(6.8, 0.22, 6.8, this.materials.rust, towerX, 19.7, towerZ);
    group.add(roof);
    for (const dx of [-3.1, 3.1]) {
      for (const dz of [-3.1, 3.1]) {
        group.add(makeBox(0.11, 2.5, 0.11, metal, towerX + dx, 18.4, towerZ + dz));
      }
    }
    // Ladder up the tower.
    for (const dx of [-0.5, 0.5]) {
      group.add(makeBox(0.06, 16.5, 0.06, metal, towerX + 2.9 + dx, 8.25, towerZ + 2.9));
    }
    for (let i = 0; i < 22; i += 1) {
      group.add(makeBox(1.05, 0.035, 0.035, metal, towerX + 2.9, 0.55 + i * 0.73, towerZ + 2.9));
    }
    // The flume itself: a long weathered slide descending toward the deck.
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(towerX + 1.3, 17.0, towerZ + 1.6),
      new THREE.Vector3(towerX + 4.6, 15.2, towerZ + 1.0),
      new THREE.Vector3(towerX + 5.2, 12.4, towerZ - 3.8),
      new THREE.Vector3(towerX + 1.0, 9.4, towerZ - 7.8),
      new THREE.Vector3(towerX - 3.2, 6.4, towerZ - 10.8),
      new THREE.Vector3(towerX - 1.4, 3.5, towerZ - 15.2),
      new THREE.Vector3(towerX + 2.0, 1.2, towerZ - 18.0),
      new THREE.Vector3(towerX + 4.3, 0.32, towerZ - 19.4),
    ]);
    const slideMat = new THREE.MeshStandardMaterial({
      color: 0x476c62,
      roughness: 0.58,
      metalness: 0.2,
      side: THREE.DoubleSide,
      emissive: 0x102a22,
      emissiveIntensity: 0.35,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 110, 0.78, 10, false), slideMat);
    tube.castShadow = true;
    group.add(tube);
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x17241f, roughness: 0.95, side: THREE.DoubleSide });
    const inner = new THREE.Mesh(new THREE.TubeGeometry(curve, 110, 0.68, 8, false), innerMat);
    inner.scale.set(1, 1, 1);
    group.add(inner);
    // Support struts for the flume.
    for (let t = 0.18; t < 0.95; t += 0.14) {
      const point = curve.getPoint(t);
      const support = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, Math.max(0.2, point.y - 0.1), 5), metal);
      support.position.set(point.x, point.y / 2, point.z);
      group.add(support);
    }
    // Rusted landing and warning sign at the bottom.
    const signTex = makeSignTexture({
      title: '滑道关闭',
      subtitle: 'SLIDE CLOSED',
      lines: ['设备腐蚀', '严禁攀爬'],
      accent: '#a34e25',
      bg: '#bbb39b',
      seed: 72,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.25), new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.9,
      side: THREE.DoubleSide,
    }));
    sign.position.set(towerX + 4.0, 1.45, towerZ - 17.8);
    sign.rotation.y = 0.4;
    group.add(sign);
    parent.add(group);
    this.waterslideGroup = group;
  }

  buildFerrisWheel(parent) {
    const group = new THREE.Group();
    group.position.set(-82, 0, -146);
    const wheelAssembly = new THREE.Group();
    wheelAssembly.position.y = 36;
    const wheelGeos = [];
    for (const z of [-2.0, 2.0]) {
      const ring = new THREE.TorusGeometry(26, 0.16, 5, 56);
      ring.translate(0, 0, z);
      wheelGeos.push(ring);
    }
    for (let i = 0; i < 20; i += 1) {
      const angle = (i / 20) * TAU;
      const spoke = new THREE.CylinderGeometry(0.055, 0.075, 26, 5);
      spoke.translate(0, 13, 0);
      const matrix = new THREE.Matrix4().makeRotationZ(angle);
      spoke.applyMatrix4(matrix);
      wheelGeos.push(spoke);
      if (i % 2 === 0) {
        const cross = new THREE.CylinderGeometry(0.035, 0.035, 18.4, 4);
        cross.translate(0, 9.2, 0);
        const m2 = new THREE.Matrix4().makeRotationZ(angle + 0.15);
        cross.applyMatrix4(m2);
        cross.translate(0, 0, 1.3);
        wheelGeos.push(cross);
      }
    }
    const wheelGeo = mergeGeometries(wheelGeos);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x242c28, roughness: 0.7, metalness: 0.54 });
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheelAssembly.add(wheel);
    // Cabins hang around the rim.
    const cabinGeos = [];
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * TAU + 0.12;
      const x = Math.cos(angle) * 25.5;
      const y = Math.sin(angle) * 25.5;
      const cabin = new THREE.BoxGeometry(2.3, 1.7, 2.2);
      cabin.translate(x, y - 1.0, 0);
      cabinGeos.push(cabin);
    }
    const cabins = new THREE.Mesh(mergeGeometries(cabinGeos), new THREE.MeshStandardMaterial({
      color: 0x5d3b31,
      roughness: 0.8,
      metalness: 0.12,
    }));
    wheelAssembly.add(cabins);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4.8, 10), wheelMat);
    hub.rotation.x = Math.PI / 2;
    wheelAssembly.add(hub);
    group.add(wheelAssembly);
    this.ferrisWheel = wheelAssembly;
    // A-frame supports.
    for (const dir of [-1, 1]) {
      for (const z of [-3.5, 3.5]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.55, 39, 6), wheelMat);
        leg.position.set(dir * 8.5, 18.7, z);
        leg.rotation.z = -dir * 0.19;
        group.add(leg);
      }
    }
    for (const z of [-3.5, 3.5]) {
      const brace = makeBox(15, 0.3, 0.3, wheelMat, 0, 12.0, z);
      group.add(brace);
    }
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4a2a });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), beaconMat);
    beacon.position.set(0, 62.4, 0);
    group.add(beacon);
    this.ferrisBeacon = beacon;
    this.ferrisBeaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xff3c21,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    this.ferrisBeaconGlow.position.copy(beacon.position);
    this.ferrisBeaconGlow.scale.set(2.5, 2.5, 1);
    group.add(this.ferrisBeaconGlow);
    group.traverse(child => {
      if (child.isMesh) child.castShadow = false;
    });
    parent.add(group);
    this.ferrisGroup = group;
  }

  buildWaterTower(parent) {
    const group = new THREE.Group();
    group.position.set(64, 0, -112);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x3b4139, roughness: 0.78, metalness: 0.35 });
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * TAU + 0.35;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 24, 6), legMat);
      leg.position.set(Math.cos(angle) * 3.0, 12, Math.sin(angle) * 3.0);
      leg.rotation.z = Math.cos(angle) * 0.09;
      leg.rotation.x = Math.sin(angle) * 0.09;
      group.add(leg);
    }
    for (let level = 5; level < 23; level += 5.5) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.08, 4, 16), legMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = level;
      group.add(ring);
    }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.5, 6.2, 18), new THREE.MeshStandardMaterial({
      map: setRepeat(this.textures.metal, 3, 2),
      color: 0x69746a,
      roughness: 0.64,
      metalness: 0.3,
    }));
    tank.position.y = 26.5;
    tank.castShadow = false;
    group.add(tank);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.2, 2.2, 18), this.materials.rust);
    roof.position.y = 30.7;
    group.add(roof);
    const ladder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 24, 5), this.materials.metal);
    ladder.position.set(-2.7, 12, 2.7);
    group.add(ladder);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff3f22 }));
    beacon.position.set(0, 32.1, 0);
    group.add(beacon);
    this.waterTowerBeacon = beacon;
    parent.add(group);
    this.waterTowerGroup = group;
  }

  buildLifebuoys(parent) {
    const orange = new THREE.MeshStandardMaterial({ color: 0xd26922, roughness: 0.6, metalness: 0.04 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xd8d7bc, roughness: 0.62 });
    const positions = [
      [17.6, 48.0, -Math.PI / 2],
      [-17.6, 6.0, Math.PI / 2],
      [17.6, -47.2, -Math.PI / 2],
      [-17.6, -47.2, Math.PI / 2],
    ];
    for (const [x, z, rotationY] of positions) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = rotationY;
      const board = makeBox(1.45, 1.6, 0.12, this.materials.wood, 0, 1.3, 0);
      group.add(board);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.4, 5), this.materials.wood);
      post.position.set(0, 0.7, -0.09);
      group.add(post);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.14, 8, 22), orange);
      ring.position.set(0, 1.35, 0.11);
      group.add(ring);
      for (let i = 0; i < 4; i += 1) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.145, 8, 8, Math.PI / 6), cream);
        band.position.copy(ring.position);
        band.rotation.z = i * (Math.PI / 2);
        group.add(band);
      }
      parent.add(group);
    }
  }

  buildClawMarks(parent) {
    const trackMat = new THREE.MeshBasicMaterial({ color: 0x0b1310, transparent: true, opacity: 0.48, depthWrite: false });
    const trackPositions = [
      [-17.3, 43.2, 0.3], [-18.0, 41.5, -0.2], [-19.0, 39.4, 0.5], [17.8, -43.8, 2.8], [18.6, -45.8, 2.6],
      [0.3, -53.0, 0.2], [-1.0, -54.5, 0.4], [1.4, -55.2, -0.4],
    ];
    for (const [x, z, ry] of trackPositions) {
      for (let i = 0; i < 3; i += 1) {
        const claw = makePlane(0.09, 0.75, trackMat, x + (i - 1) * 0.18, 0.023, z);
        claw.rotation.z = ry + (i - 1) * 0.1;
        parent.add(claw);
      }
      const print = makePlane(0.6, 0.9, trackMat, x, 0.022, z - 0.3);
      print.rotation.z = ry;
      parent.add(print);
    }
    // Wet footprints leading to the gate.
    for (let i = 0; i < 9; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const print = makePlane(0.45, 0.78, new THREE.MeshBasicMaterial({
        color: 0x0b1512,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }), side * 1.0, 0.022, -51.7 - i * 1.2);
      parent.add(print);
    }
  }

  buildVegetation(parent) {
    const random = mulberry32(149);
    // Dead forest rings.
    const treeVariants = [makeDeadTreeGeometry(11), makeDeadTreeGeometry(37), makeDeadTreeGeometry(73)];
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x2b2c26, roughness: 1, metalness: 0 });
    for (let v = 0; v < treeVariants.length; v += 1) {
      const count = 105;
      const mesh = new THREE.InstancedMesh(treeVariants[v], treeMat, count);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const dummy = new THREE.Object3D();
      const color = new THREE.Color();
      for (let i = 0; i < count; i += 1) {
        let x = 0;
        let z = 0;
        let attempts = 0;
        do {
          const angle = random() * TAU;
          const radius = 58 + Math.pow(random(), 0.65) * 400;
          x = Math.cos(angle) * radius;
          z = Math.sin(angle) * radius;
          attempts += 1;
        } while ((Math.abs(x) < 52 && z > -78 && z < 82) && attempts < 20);
        const scale = 0.7 + random() * 1.1;
        dummy.position.set(x, -0.04, z);
        dummy.rotation.y = random() * TAU;
        dummy.rotation.z = (random() - 0.5) * 0.045;
        dummy.scale.set(scale * (0.8 + random() * 0.3), scale, scale * (0.8 + random() * 0.3));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.09, 0.05 + random() * 0.06, 0.12 + random() * 0.08);
        mesh.setColorAt(i, color);
      }
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      parent.add(mesh);
    }

    // Reeds and tall grass around the concrete apron.
    const reedGeo = makeReedTuftGeometry(23);
    const reedMat = new THREE.MeshStandardMaterial({ color: 0x4b5035, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    const reedCount = 260;
    const reeds = new THREE.InstancedMesh(reedGeo, reedMat, reedCount);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < reedCount; i += 1) {
      const side = random() < 0.5 ? -1 : 1;
      let x;
      let z;
      if (random() < 0.6) {
        x = side * (26 + random() * 19);
        z = -64 + random() * 128;
      } else {
        x = -46 + random() * 92;
        z = (random() < 0.5 ? -1 : 1) * (63 + random() * 17);
      }
      dummy.position.set(x, -0.02, z);
      dummy.rotation.y = random() * TAU;
      dummy.scale.setScalar(0.75 + random() * 1.1);
      dummy.updateMatrix();
      reeds.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.15, 0.16 + random() * 0.1, 0.15 + random() * 0.12);
      reeds.setColorAt(i, color);
    }
    reeds.castShadow = false;
    reeds.receiveShadow = false;
    reeds.frustumCulled = false;
    reeds.instanceMatrix.needsUpdate = true;
    if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;
    parent.add(reeds);

    // Small stones scattered on the ground.
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x3c4038, roughness: 0.96, metalness: 0.02, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 170);
    for (let i = 0; i < 170; i += 1) {
      let x = 0;
      let z = 0;
      let attempts = 0;
      do {
        const angle = random() * TAU;
        const radius = 28 + random() * 178;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius;
        attempts += 1;
      } while (Math.abs(x) < 28 && Math.abs(z) < 66 && attempts < 20);
      dummy.position.set(x, 0.0, z);
      dummy.rotation.set(random() * 0.4, random() * TAU, random() * 0.4);
      dummy.scale.set(0.3 + random() * 1.4, 0.2 + random() * 0.65, 0.3 + random() * 1.2);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.castShadow = false;
    rocks.frustumCulled = false;
    rocks.instanceMatrix.needsUpdate = true;
    parent.add(rocks);
  }

  buildLights() {
    this.scene.fog = new THREE.Fog(0x091615, 42, 260);
    this.ambient = new THREE.HemisphereLight(0x546d76, 0x0a0d09, 0.92);
    this.scene.add(this.ambient);
    this.moonLight = new THREE.DirectionalLight(0xa8c0e4, 2.2);
    this.moonLight.position.set(-72, 112, -35);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(2048, 2048);
    this.moonLight.shadow.camera.left = -78;
    this.moonLight.shadow.camera.right = 78;
    this.moonLight.shadow.camera.top = 78;
    this.moonLight.shadow.camera.bottom = -78;
    this.moonLight.shadow.camera.near = 10;
    this.moonLight.shadow.camera.far = 260;
    this.moonLight.shadow.bias = -0.0005;
    this.moonLight.shadow.normalBias = 0.035;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);
    this.moonLight.target.position.set(0, 0, -5);

    this.fillLight = new THREE.DirectionalLight(0x2b4d4e, 0.65);
    this.fillLight.position.set(70, 35, 80);
    this.scene.add(this.fillLight);

    this.lightningLight = new THREE.DirectionalLight(0xc4ddff, 0);
    this.lightningLight.position.set(20, 130, 60);
    this.scene.add(this.lightningLight);

    // The gate's own sodium work light.
    this.gateSpot = new THREE.SpotLight(0xffc383, 520, 42, 0.78, 0.68, 1.35);
    this.gateSpot.position.set(0, 7.2, -54.8);
    this.gateSpot.target.position.set(0, 0.4, -56.8);
    this.gateSpot.castShadow = false;
    this.scene.add(this.gateSpot);
    this.scene.add(this.gateSpot.target);

    // A soft, cold wash in the middle of the pool.
    this.poolFill = new THREE.PointLight(0x4f9b9d, 26, 38, 2.1);
    this.poolFill.position.set(0, 3.6, 8);
    this.scene.add(this.poolFill);
    this.farPoolFill = new THREE.PointLight(0x4f9b9d, 18, 34, 2.1);
    this.farPoolFill.position.set(0, 3.3, -34);
    this.scene.add(this.farPoolFill);
    this.doorFill = new THREE.PointLight(0xffc78f, 70, 22, 1.8);
    this.doorFill.position.set(0, 3.4, -54.9);
    this.scene.add(this.doorFill);
  }

  buildAmbientLife() {
    const group = new THREE.Group();
    this.ambientLifeGroup = group;
    const random = mulberry32(93);
    // Mist banks.
    const mistTexture = makeGlowTexture(256, 'rgba(181,203,190,0.26)', 'rgba(72,98,87,0)');
    for (let i = 0; i < 16; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: mistTexture,
        color: i % 3 === 0 ? 0x6b8579 : 0x788d82,
        transparent: true,
        opacity: 0.055 + random() * 0.045,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const sprite = new THREE.Sprite(material);
      const onWater = random() < 0.55;
      sprite.position.set(
        onWater ? (random() - 0.5) * 28 : (random() < 0.5 ? -1 : 1) * (17 + random() * 16),
        0.55 + random() * 1.2,
        -52 + random() * 108,
      );
      sprite.scale.set(13 + random() * 17, 2.3 + random() * 3.0, 1);
      group.add(sprite);
      this.mistSprites.push({
        sprite,
        baseX: sprite.position.x,
        baseZ: sprite.position.z,
        speed: 0.16 + random() * 0.24,
        phase: random() * TAU,
        baseOpacity: material.opacity,
      });
    }

    // Airborne dust and drifting ash.
    const dustCount = 460;
    const positions = new Float32Array(dustCount * 3);
    const colors = new Float32Array(dustCount * 3);
    const color = new THREE.Color();
    for (let i = 0; i < dustCount; i += 1) {
      positions[i * 3] = (random() - 0.5) * 190;
      positions[i * 3 + 1] = random() * 22 + 0.15;
      positions[i * 3 + 2] = (random() - 0.5) * 210 - 10;
      color.setHSL(0.13 + random() * 0.12, 0.2, 0.37 + random() * 0.33);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      map: makeGlowTexture(64, 'rgba(238,229,195,0.8)', 'rgba(238,229,195,0)'),
      alphaTest: 0.01,
    });
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    group.add(this.dust);

    // Fireflies near the reeds.
    const flyCount = 72;
    const flyPositions = new Float32Array(flyCount * 3);
    for (let i = 0; i < flyCount; i += 1) {
      const angle = random() * TAU;
      const radius = 25 + random() * 30;
      flyPositions[i * 3] = Math.cos(angle) * radius;
      flyPositions[i * 3 + 1] = 0.4 + random() * 3.4;
      flyPositions[i * 3 + 2] = Math.sin(angle) * radius * 0.8;
    }
    const flyGeo = new THREE.BufferGeometry();
    flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPositions, 3));
    const flyMat = new THREE.PointsMaterial({
      size: 0.18,
      color: 0xffd28a,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      map: makeGlowTexture(64, 'rgba(255,221,149,1)', 'rgba(255,142,36,0)'),
      alphaTest: 0.01,
    });
    this.fireflies = new THREE.Points(flyGeo, flyMat);
    this.fireflies.frustumCulled = false;
    group.add(this.fireflies);
    this.scene.add(group);
  }

  prepareLevel() {
    this.collectedDigits.clear();
    this.codeSlots = [];
    this.doorTarget = 0;
    this.doorOpenAmount = 0;
    if (this.doorGroup) this.doorGroup.position.y = 0;
    if (this.escapeLight) this.escapeLight.intensity = 0;
    if (this.escapeLightMat) this.escapeLightMat.opacity = 0;
    if (this.escapeWall) this.escapeWall.material.opacity = 0;
    if (this.doorGlowMaterial) {
      this.doorGlowMaterial.color.setHex(0xff5f2a);
      this.doorGlowMaterial.opacity = 0.5;
    }
    if (this.gateWarningMaterial) this.gateWarningMaterial.color.setHex(0xff3f24);
    this.effects.clear();
    this.projectiles.forEach(projectile => this.scene.remove(projectile.mesh));
    this.projectiles.length = 0;
    // Clear old stones.
    for (const stone of this.stones) {
      this.scene.remove(stone.group);
    }
    this.stones.length = 0;
    for (const platform of this.platforms) {
      platform.activeDigit = null;
      platform.collected = false;
      platform.marker.active = false;
      platform.marker.collected = false;
      platform.marker.group.visible = false;
      platform.marker.halo.material.color.setHex(0xffae4e);
      platform.marker.halo.material.opacity = 0.42;
      platform.marker.ring.material.color.setHex(0xffbd70);
      platform.marker.ring2.material.color.setHex(0xffd193);
    }
    const quarters = [
      [2, 3, 4, 5],
      [6, 7, 8, 9],
      [10, 11, 12, 13],
      [14, 15, 16, 17],
    ];
    const chosen = [];
    for (const quarter of quarters) {
      const options = shuffle(quarter).filter(index => !chosen.includes(index));
      chosen.push(options[0]);
    }
    chosen.sort((a, b) => a - b);
    const digits = [];
    for (let i = 0; i < 4; i += 1) digits.push(randInt(0, 9));
    this.code = digits.join('');
    for (let i = 0; i < chosen.length; i += 1) {
      const platformIndex = chosen[i];
      const platform = this.platforms[platformIndex];
      const digit = digits[i];
      const slot = {
        slot: i,
        platformIndex,
        digit,
        collected: false,
      };
      this.codeSlots.push(slot);
      platform.activeDigit = digit;
      const marker = platform.marker;
      marker.active = true;
      marker.group.visible = true;
      marker.digit.material.map?.dispose();
      marker.digit.material.map = makeGlyphTexture(String(digit), {
        color: '#ffe6ac',
        glow: '#ff7b20',
        width: 256,
        height: 320,
      });
      marker.digit.material.needsUpdate = true;
      marker.digit.visible = false;
    }
    this.spawnStonesInitial();
    this.stoneSpawnTimer = 20 + Math.random() * 10;
    this.nextIdleRipple = 0.9;
    this.setKeypadDisplay('', 'LOCKED');
    if (this.keypadLight) this.keypadLight.intensity = 2.5;
    this.lightningNext = 18 + Math.random() * 25;
  }

  spawnStonesInitial() {
    const candidates = shuffle(this.platforms.filter((p, i) => i > 0 && i < this.platforms.length - 1 && !p.activeDigit));
    for (let i = 0; i < Math.min(7, candidates.length); i += 1) {
      this.spawnStone(candidates[i].index, false);
    }
  }

  spawnStone(platformIndex = null, allowEffects = true) {
    if (this.stones.length >= 8) return false;
    let platform = platformIndex === null ? null : this.platforms[platformIndex];
    if (!platform) {
      const occupied = new Set(this.stones.map(stone => stone.platformIndex));
      const candidates = this.platforms.filter((p, i) => i > 0 && i < this.platforms.length - 1 && !p.activeDigit && !occupied.has(i));
      if (!candidates.length) return false;
      platform = candidates[Math.floor(Math.random() * candidates.length)];
    }
    if (this.stones.some(stone => stone.platformIndex === platform.index)) return false;
    const group = new THREE.Group();
    group.position.set(platform.x + rand(-0.5, 0.55), platform.top + 0.03, platform.z + rand(-0.4, 0.45));
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7c817a, roughness: 0.95, metalness: 0.02, flatShading: true });
    for (let i = 0; i < 3; i += 1) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.065, 0.13), 0), stoneMat);
      rock.position.set(rand(-0.16, 0.16), 0.06 + i * 0.025, rand(-0.12, 0.12));
      rock.rotation.set(rand(0, 2), rand(0, TAU), rand(0, 2));
      rock.castShadow = true;
      group.add(rock);
    }
    const glint = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmLight,
      color: 0xffd39d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    glint.position.set(0, 0.32, 0);
    glint.scale.set(0.85, 0.85, 1);
    group.add(glint);
    this.scene.add(group);
    const stone = {
      id: this.nextStoneId++,
      platformIndex: platform.index,
      group,
      glint,
      phase: Math.random() * TAU,
    };
    this.stones.push(stone);
    if (allowEffects) this.effects.glowPulse(group.position.clone().add(new THREE.Vector3(0, 0.15, 0)), 0xffcb7e, 0.8, 0.8, 0.3);
    return true;
  }

  findNearbyStone(playerPosition, maxDistance = 2.4) {
    let best = null;
    let bestDistance = maxDistance;
    for (const stone of this.stones) {
      const dx = playerPosition.x - stone.group.position.x;
      const dz = playerPosition.z - stone.group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < bestDistance) {
        best = stone;
        bestDistance = dist;
      }
    }
    return best;
  }

  takeStone(stone) {
    if (!stone) return false;
    const index = this.stones.indexOf(stone);
    if (index === -1) return false;
    this.scene.remove(stone.group);
    this.stones.splice(index, 1);
    this.stoneSpawnTimer = Math.min(this.stoneSpawnTimer, 3 + Math.random() * 4);
    this.effects.glowPulse(stone.group.position.clone().add(new THREE.Vector3(0, 0.35, 0)), 0xffd291, 0.8, 0.7, 0.35);
    return true;
  }

  throwStone(origin, direction, charge = 0.5) {
    const mesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.12, 0),
      new THREE.MeshStandardMaterial({ color: 0x8a8e85, roughness: 0.9, metalness: 0.02, flatShading: true }),
    );
    mesh.position.copy(origin);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const speed = 16 + charge * 21;
    const velocity = direction.clone().normalize().multiplyScalar(speed);
    velocity.y += 1.1;
    const projectile = {
      mesh,
      velocity,
      life: 8,
      prev: origin.clone(),
      lastWater: false,
    };
    this.projectiles.push(projectile);
    this.effects.sparkle(origin, 0xffcf86, 5, 0.5);
    return projectile;
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const projectile = this.projectiles[i];
      projectile.life -= dt;
      const steps = 3;
      let impacted = null;
      for (let s = 0; s < steps && !impacted; s += 1) {
        const sub = dt / steps;
        projectile.prev.copy(projectile.mesh.position);
        projectile.velocity.y -= 18 * sub;
        projectile.mesh.position.addScaledVector(projectile.velocity, sub);
        projectile.mesh.rotation.x += dt * 15;
        projectile.mesh.rotation.z += dt * 11;
        const pos = projectile.mesh.position;
        const prev = projectile.prev;
        // Pool surface.
        if (pos.y <= WATER_LEVEL && prev.y > WATER_LEVEL
          && Math.abs(pos.x) < POOL_HALF_W && Math.abs(pos.z) < POOL_HALF_L) {
          pos.y = WATER_LEVEL;
          impacted = { position: pos.clone(), inWater: true };
          break;
        }
        // Platform tops.
        for (const platform of this.platforms) {
          if (Math.abs(pos.x - platform.x) <= platform.width / 2 && Math.abs(pos.z - platform.z) <= platform.depth / 2
            && prev.y >= platform.top && pos.y <= platform.top) {
            pos.y = platform.top + 0.04;
            impacted = { position: pos.clone(), inWater: false, platform };
            break;
          }
        }
        if (impacted) break;
        // Gate wall.
        if (pos.z <= -56.2 && Math.abs(pos.x) < 12.0 && pos.y < 9) {
          pos.z = -56.2;
          impacted = { position: pos.clone(), inWater: false };
          break;
        }
        // Dry ground.
        if (!(Math.abs(pos.x) < POOL_HALF_W && Math.abs(pos.z) < POOL_HALF_L) && pos.y <= 0.06) {
          pos.y = 0.06;
          impacted = { position: pos.clone(), inWater: false };
          break;
        }
        if (pos.y < POOL_FLOOR - 1) {
          impacted = { position: pos.clone(), inWater: true };
          break;
        }
      }
      if (impacted) {
        this.effects.stoneImpact(impacted.position, impacted.inWater, 1 + Math.min(0.8, projectile.velocity.length() / 40));
        if (impacted.inWater) {
          this.effects.ripple(new THREE.Vector3(impacted.position.x, WATER_LEVEL, impacted.position.z), 0.2, 1.4);
        }
        this.onStoneImpact?.({
          position: impacted.position,
          inWater: impacted.inWater,
          platform: impacted.platform || null,
        });
        this.scene.remove(projectile.mesh);
        projectile.mesh.geometry.dispose();
        projectile.mesh.material.dispose();
        this.projectiles.splice(i, 1);
        continue;
      }
      if (projectile.life <= 0) {
        this.scene.remove(projectile.mesh);
        projectile.mesh.geometry.dispose();
        projectile.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  setKeypadDisplay(entered = '', status = 'LOCKED') {
    if (!this.keypadScreenMaterial) return;
    const previous = this.keypadScreenTexture;
    this.keypadScreenTexture = makeKeypadScreenTexture(entered, { status });
    this.keypadScreenMaterial.map = this.keypadScreenTexture;
    this.keypadScreenMaterial.needsUpdate = true;
    if (previous) previous.dispose();
  }

  collectDigit(platformIndex) {
    const slot = this.codeSlots.find(item => item.platformIndex === platformIndex);
    if (!slot || slot.collected) return null;
    slot.collected = true;
    this.collectedDigits.add(slot.slot);
    const platform = this.platforms[platformIndex];
    platform.collected = true;
    platform.marker.collected = true;
    platform.marker.digit.visible = false;
    platform.marker.halo.material.color.setHex(0x4ad6bb);
    platform.marker.halo.material.opacity = 0.13;
    platform.marker.ring.material.color.setHex(0x4ad6bb);
    platform.marker.ring2.material.color.setHex(0x4ad6bb);
    this.effects.sparkle(platform.marker.group.position.clone().add(new THREE.Vector3(0, 1.7, 0)), 0xffd089, 34, 1.5);
    const all = this.collectedDigits.size >= 4;
    return {
      slot: slot.slot,
      digit: slot.digit,
      platformIndex,
      allCollected: all,
      code: this.code,
    };
  }

  openGate() {
    if (this.doorTarget >= 1) return false;
    this.doorTarget = 1;
    this.setKeypadDisplay(this.code, 'OPEN');
    this.doorGlowMaterial.color.setHex(0x75ffbf);
    this.doorGlowMaterial.opacity = 0.8;
    this.gateWarningMaterial.color.setHex(0x66ffb0);
    this.escapeLightMat.opacity = 0.38;
    this.escapeWall.material.opacity = 0.92;
    this.audio?.doorOpen();
    this.effects.glowPulse(new THREE.Vector3(0, 2.2, -57.0), 0xb6ffd0, 4.0, 1.8, 0.8);
    return true;
  }

  isNearKeypad(playerPosition, radius = 3.0) {
    const dx = playerPosition.x - DOOR_KEYPAD_WORLD.x;
    const dz = playerPosition.z - DOOR_KEYPAD_WORLD.z;
    return Math.hypot(dx, dz) <= radius;
  }

  getPlatform(index) {
    return this.platforms[index] || null;
  }

  getRespawnPlatform() {
    return this.platforms.filter((p, i) => i > 0 && i < this.platforms.length - 1 && !p.activeDigit);
  }

  update(dt, player, camera) {
    const safeDt = Math.min(dt, 0.05);
    this.time += safeDt;
    this.waterUniforms.uTime.value = this.time;
    this.causticMaterial.map.offset.x += safeDt * 0.006;
    this.causticMaterial.map.offset.y += safeDt * 0.0024;
    this.causticMaterial.opacity = 0.18 + Math.sin(this.time * 0.7) * 0.035;
    if (camera) {
      this.skyGroup.position.x = camera.position.x;
      this.skyGroup.position.z = camera.position.z;
      this.sky.uTime && (this.sky.material.uniforms.uTime.value = this.time);
    }
    this.sky.material.uniforms.uTime.value = this.time;

    // Markers: distant platforms show an orange beacon, digits resolve up close.
    if (player) {
      const px = player.position.x;
      const pz = player.position.z;
      for (const platform of this.platforms) {
        const marker = platform.marker;
        if (!platform.activeDigit) continue;
        const distance = Math.hypot(px - platform.x, pz - platform.z);
        marker.ring.rotation.z += safeDt * 0.32;
        marker.ring2.rotation.z -= safeDt * 0.18;
        marker.shard.rotation.y += safeDt * 0.8;
        marker.digit.position.y = 1.67 + Math.sin(this.time * 1.5 + platform.index) * 0.075;
        marker.halo.position.y = 1.55 + Math.sin(this.time * 1.1 + platform.index) * 0.03;
        marker.halo.scale.setScalar(3.8 + Math.sin(this.time * 1.8 + platform.index) * 0.24);
        if (!marker.collected) {
          marker.digit.visible = distance < 9.6;
          marker.digit.material.opacity = 0.88 + Math.sin(this.time * 2.2 + platform.index) * 0.12;
          marker.halo.material.opacity = 0.32 + Math.sin(this.time * 1.7 + platform.index) * 0.08;
        } else {
          marker.digit.visible = false;
        }
      }
    }
    for (const stone of this.stones) {
      stone.phase += safeDt;
      stone.group.position.y = stone.baseY + Math.sin(stone.phase * 1.6) * 0.025;
      stone.glint.material.opacity = 0.22 + Math.sin(stone.phase * 2.1) * 0.1;
      stone.glint.scale.setScalar(0.56 + Math.sin(stone.phase * 1.7) * 0.06);
    }

    this.updateProjectiles(safeDt);
    this.effects.update(safeDt);

    // Stone replenishment, but never more than the cap.
    this.stoneSpawnTimer -= safeDt;
    if (this.stoneSpawnTimer <= 0) {
      this.stoneSpawnTimer = 22 + Math.random() * 15;
      if (this.stones.length < 7) this.spawnStone(null, true);
    }

    // Ambient motion.
    if (this.dust) {
      this.dust.rotation.y += safeDt * 0.007;
      this.dust.position.y = Math.sin(this.time * 0.11) * 0.32;
      this.dust.material.opacity = 0.34 + Math.sin(this.time * 0.27) * 0.08;
    }
    if (this.fireflies) {
      this.fireflies.rotation.y += safeDt * 0.015;
      this.fireflies.material.opacity = 0.55 + Math.sin(this.time * 1.1) * 0.12;
    }
    for (const mist of this.mistSprites) {
      mist.sprite.position.x = mist.baseX + Math.sin(this.time * 0.035 + mist.phase) * 8.0;
      mist.sprite.position.z = mist.baseZ + Math.cos(this.time * 0.03 + mist.phase) * 5.0;
      mist.sprite.material.opacity = mist.baseOpacity * (0.7 + Math.sin(this.time * 0.13 + mist.phase) * 0.3);
    }

    // Idle ripples keep the surface alive.
    this.nextIdleRipple -= safeDt;
    if (this.nextIdleRipple <= 0) {
      this.nextIdleRipple = 2.4 + Math.random() * 4.5;
      const x = rand(-14, 14);
      const z = rand(-49, 49);
      this.effects.ripple(new THREE.Vector3(x, WATER_LEVEL, z), 0.15, 0.8 + Math.random() * 0.8, 0x8ee9df);
    }

    // Gate machinery and status lights.
    const oldDoor = this.doorOpenAmount;
    this.doorOpenAmount = damp(this.doorOpenAmount, this.doorTarget, 1.6, safeDt);
    if (Math.abs(this.doorOpenAmount - this.doorTarget) < 0.002) this.doorOpenAmount = this.doorTarget;
    if (this.doorGroup) this.doorGroup.position.y = this.doorOpenAmount * 4.32;
    if (oldDoor !== this.doorOpenAmount) {
      if (this.escapeLight) this.escapeLight.intensity = this.doorOpenAmount * 90;
      if (this.escapeWall) this.escapeWall.material.opacity = this.doorOpenAmount * 0.92;
    }
    if (this.keypadGlow) {
      this.keypadGlow.material.opacity = 0.15 + Math.sin(this.time * 2.5) * 0.055 + this.doorOpenAmount * 0.3;
      this.keypadLight.intensity = 2.5 + Math.sin(this.time * 2.5) * 0.6;
    }
    if (this.gateWarningMaterial) {
      const blink = 0.55 + Math.max(0, Math.sin(this.time * 1.6)) * 0.9;
      this.gateWarningMaterial.color.setRGB(blink, 0.07, 0.03);
    }
    if (this.gateWarningMaterial && this.doorTarget > 0.5) {
      this.gateWarningMaterial.color.setRGB(0.2, 0.9, 0.55);
    }

    // Flickering sodium lamps.
    for (const lamp of this.lampPostBulbs) {
      const flicker = Math.sin(this.time * 9.0 * lamp.flicker + lamp.flicker * 8.0) > 0.975 ? 0.1 : 1;
      lamp.glow.material.opacity = lamp.baseOpacity * flicker;
      lamp.bulb.material.color.setRGB(1 * (0.8 + 0.2 * flicker), 0.73 * (0.8 + 0.2 * flicker), 0.4 * (0.8 + 0.2 * flicker));
    }
    if (this.startLamp) this.startLamp.intensity = 28 * (0.95 + Math.sin(this.time * 0.9) * 0.05);
    if (this.kioskLight) this.kioskLight.intensity = 9 * (Math.sin(this.time * 7.1) > 0.94 ? 0.3 : 1);
    if (this.gateBeaconGlow) {
      this.gateBeaconGlow.material.opacity = 0.52 + Math.max(0, Math.sin(this.time * 2.1)) * 0.35;
    }
    if (this.ferrisBeacon) {
      this.ferrisBeacon.visible = Math.sin(this.time * 1.1) > -0.3;
      this.ferrisBeaconGlow.material.opacity = Math.sin(this.time * 1.1) > 0.2 ? 0.45 : 0.06;
    }
    if (this.waterTowerBeacon) this.waterTowerBeacon.visible = Math.sin(this.time * 0.72 + 1.3) > 0.1;
    if (this.ferrisWheel) this.ferrisWheel.rotation.z = Math.sin(this.time * 0.018) * 0.06 + this.time * 0.003;

    // Underwater lights breathe.
    for (let i = 0; i < this.underwaterLights.length; i += 1) {
      this.underwaterLights[i].intensity = 11 + Math.sin(this.time * 0.65 + i * 2.3) * 2.5;
    }

    // Lightning.
    this.lightningNext -= safeDt;
    if (this.lightningNext <= 0) {
      this.lightningNext = 20 + Math.random() * 30;
      this.lightningPower = 1;
      this.audio?.thunder(0.7 + Math.random() * 1.6);
    }
    this.lightningPower = damp(this.lightningPower, 0, 3.2, safeDt);
    if (this.lightningPower > 0.01) {
      const flash = this.lightningPower * (0.55 + Math.random() * 0.45);
      this.lightningLight.intensity = flash * 7.0;
      this.sky.material.uniforms.uFlash.value = flash * 0.9;
      this.moonLight.intensity = 2.2 + flash * 2.8;
      this.ambient.intensity = 0.92 + flash * 0.45;
    } else {
      this.lightningLight.intensity = 0;
      this.sky.material.uniforms.uFlash.value = 0;
      this.moonLight.intensity = 2.2;
      this.ambient.intensity = 0.92;
    }
  }

  getStoneTargetForPlayer(player) {
    const stone = this.findNearbyStone(player.position, 2.3);
    if (!stone) return null;
    const direction = new THREE.Vector3(stone.group.position.x - player.camera.position.x, 0, stone.group.position.z - player.camera.position.z);
    if (direction.lengthSq() < 0.001) return stone;
    direction.normalize();
    const forward = player.getForward();
    const dot = direction.dot(forward);
    if (dot < 0.12) return null;
    return stone;
  }
}

function branchGeometry(base, direction, length, baseRadius, tipRadius, segments = 5) {
  const dir = direction.clone().normalize();
  const geometry = new THREE.CylinderGeometry(tipRadius, baseRadius, length, segments, 1, false);
  geometry.translate(0, length / 2, 0);
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  geometry.applyQuaternion(quaternion);
  geometry.translate(base.x, base.y, base.z);
  return geometry;
}

function makeDeadTreeGeometry(seed) {
  const random = mulberry32(seed);
  const geos = [];
  const height = 8.5 + random() * 5.2;
  const trunk = new THREE.CylinderGeometry(0.11, 0.36, height, 6, 1, false);
  trunk.translate(0, height / 2, 0);
  geos.push(trunk);
  // Sparse, crooked branches.
  const branchCount = 6 + Math.floor(random() * 5);
  for (let i = 0; i < branchCount; i += 1) {
    const baseHeight = height * (0.34 + random() * 0.6);
    const base = new THREE.Vector3((random() - 0.5) * 0.28, baseHeight, (random() - 0.5) * 0.28);
    const angle = random() * TAU;
    const reach = 1.2 + random() * 3.4;
    const dir = new THREE.Vector3(Math.cos(angle) * reach, 1.0 + random() * 2.6, Math.sin(angle) * reach).normalize();
    const length = 1.6 + random() * 3.9;
    geos.push(branchGeometry(base, dir, length, 0.06 + random() * 0.1, 0.015, 5));
    const tip = base.clone().addScaledVector(dir, length);
    if (random() < 0.75) {
      const forkAngle = angle + (random() - 0.5) * 2.0;
      const forkDir = new THREE.Vector3(Math.cos(forkAngle) * 1.4, 0.6 + random() * 1.2, Math.sin(forkAngle) * 1.4).normalize();
      geos.push(branchGeometry(tip, forkDir, 1.0 + random() * 2.2, 0.03, 0.008, 4));
    }
  }
  // Exposed roots around the base.
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * TAU + random() * 0.7;
    const dir = new THREE.Vector3(Math.cos(angle), -0.24, Math.sin(angle)).normalize();
    geos.push(branchGeometry(new THREE.Vector3(0, 0.12, 0), dir, 0.7 + random() * 1.2, 0.13, 0.015, 4));
  }
  return mergeGeometries(geos);
}

function makeReedTuftGeometry(seed) {
  const random = mulberry32(seed);
  const geos = [];
  const blades = 7;
  for (let i = 0; i < blades; i += 1) {
    const height = 0.55 + random() * 1.15;
    const width = 0.025 + random() * 0.035;
    const blade = new THREE.PlaneGeometry(width, height, 1, 2);
    blade.translate(0, height / 2, 0);
    const angle = random() * TAU;
    const lean = (random() - 0.5) * 0.35;
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(lean, angle, (random() - 0.5) * 0.25));
    blade.applyMatrix4(matrix);
    blade.translate((random() - 0.5) * 0.16, 0, (random() - 0.5) * 0.16);
    geos.push(blade);
  }
  return mergeGeometries(geos);
}
