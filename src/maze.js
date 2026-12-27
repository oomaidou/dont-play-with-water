import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeCausticTexture, makeConcreteTexture, makeGlowTexture, makeGlyphTexture,
  makeMetalTexture, makeMosaicTexture, makePlaqueTexture, makeSignTexture,
  makeStainTexture, makeWaterNormalTexture, makeHazardTexture,
} from './textures.js';
import {
  clamp, damp, dampAngle, mulberry32, rand, setRepeat, shuffle, TAU,
} from './utils.js';
import { Effects } from './effects.js';

export const MAZE = {
  GRID: 13,
  CELL: 6,
  WALL_THICKNESS: 0.46,
  WALL_HEIGHT: 2.35,
  FLOOR_Y: -0.9,
  INITIAL_DEPTH: 0.9,
  EYE_HEIGHT: 1.64,
  START_DEPTH: 0,
};

const DIRS = [
  { key: 'n', dx: 0, dz: -1, opposite: 's' },
  { key: 'e', dx: 1, dz: 0, opposite: 'w' },
  { key: 's', dx: 0, dz: 1, opposite: 'n' },
  { key: 'w', dx: -1, dz: 0, opposite: 'e' },
];
const DIR_BY_KEY = Object.fromEntries(DIRS.map(dir => [dir.key, dir]));

function makeBox(width, height, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function makeFlatPlane(width, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

function cellCenter(i, j) {
  const half = (MAZE.GRID * MAZE.CELL) / 2;
  return {
    x: -half + MAZE.CELL * (i + 0.5),
    z: -half + MAZE.CELL * (j + 0.5),
  };
}

function generateLayout(seed) {
  const N = MAZE.GRID;
  const random = mulberry32(seed);
  const cells = Array.from({ length: N }, () => Array.from({ length: N }, () => ({
    i: 0,
    j: 0,
    open: { n: false, e: false, s: false, w: false },
    neighbors: [],
    degree: 0,
  })));
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      cells[i][j].i = i;
      cells[i][j].j = j;
    }
  }
  const visited = new Set();
  const startStack = [{ i: Math.floor(random() * N), j: Math.floor(random() * N) }];
  visited.add(`${startStack[0].i},${startStack[0].j}`);
  const stack = [startStack[0]];
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = [];
    for (const dir of DIRS) {
      const ni = current.i + dir.dx;
      const nj = current.j + dir.dz;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      if (visited.has(`${ni},${nj}`)) continue;
      options.push({ dir, ni, nj });
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const pick = options[Math.floor(random() * options.length)];
    const a = cells[current.i][current.j];
    const b = cells[pick.ni][pick.nj];
    a.open[pick.dir.key] = true;
    b.open[pick.dir.opposite] = true;
    visited.add(`${pick.ni},${pick.nj}`);
    stack.push({ i: pick.ni, j: pick.nj });
  }
  // Braid a handful of walls back open so the maze loops and does not become a
  // single tedious tree. This also makes the half-corpse much harder to predict.
  const braidCandidates = [];
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      if (i < N - 1 && !cells[i][j].open.e) braidCandidates.push({ a: cells[i][j], b: cells[i + 1][j], dir: 'e', opposite: 'w', ni: i + 1 });
      if (j < N - 1 && !cells[i][j].open.s) braidCandidates.push({ a: cells[i][j], b: cells[i][j + 1], dir: 's', opposite: 'n', ni: j + 1 });
    }
  }
  shuffle(braidCandidates, random);
  for (let i = 0; i < Math.min(7, braidCandidates.length); i += 1) {
    const pair = braidCandidates[i];
    pair.a.open[pair.dir] = true;
    pair.b.open[pair.opposite] = true;
  }
  // Compute degrees and neighbor lists.
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const cell = cells[i][j];
      cell.neighbors = [];
      for (const dir of DIRS) {
        if (!cell.open[dir.key]) continue;
        const ni = i + dir.dx;
        const nj = j + dir.dz;
        if (ni >= 0 && nj >= 0 && ni < N && nj < N) {
          cell.neighbors.push({ i: ni, j: nj, dir: dir.key });
        }
      }
      cell.degree = cell.neighbors.length;
    }
  }
  return cells;
}

function bfs(start, cells, N) {
  const dist = Array.from({ length: N }, () => Array(N).fill(Infinity));
  const queue = [start];
  dist[start.i][start.j] = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    for (const neighbor of cell.neighbors) {
      const target = cells[neighbor.i][neighbor.j];
      if (dist[neighbor.i][neighbor.j] > dist[cell.i][cell.j] + 1) {
        dist[neighbor.i][neighbor.j] = dist[cell.i][cell.j] + 1;
        queue.push(target);
      }
    }
  }
  return dist;
}

function generateMaze(seed) {
  let layout = null;
  let deadEnds = [];
  let attempts = 0;
  while (attempts < 30) {
    const cells = generateLayout(seed + attempts * 7919);
    const ends = [];
    for (let j = 0; j < MAZE.GRID; j += 1) {
      for (let i = 0; i < MAZE.GRID; i += 1) {
        if (cells[i][j].degree === 1) ends.push(cells[i][j]);
      }
    }
    if (ends.length >= 7) {
      layout = cells;
      deadEnds = ends;
      break;
    }
    attempts += 1;
  }
  if (!layout) {
    layout = generateLayout(seed);
    deadEnds = [];
    for (let j = 0; j < MAZE.GRID; j += 1) {
      for (let i = 0; i < MAZE.GRID; i += 1) {
        if (layout[i][j].degree === 1) deadEnds.push(layout[i][j]);
      }
    }
  }
  return { cells: layout, deadEnds, seed };
}

export class MazeWorld {
  constructor(audio, options = {}) {
    this.audio = audio;
    this.scene = new THREE.Scene();
    this.scene.name = 'maze-scene';
    this.effects = new Effects(this.scene);
    this.time = 0;
    this.floorY = MAZE.FLOOR_Y;
    this.initialDepth = MAZE.INITIAL_DEPTH;
    this.currentDepth = this.initialDepth;
    this.waterY = this.floorY + this.currentDepth;
    this.targetDepth = this.initialDepth;
    this.waterTargetY = this.waterY;
    this.gates = [];
    this.openedGateCount = 0;
    this.cabinets = [];
    this.walls = [];
    this.monsterSpawn = { x: 0, z: 0 };
    this.exitUnlocked = false;
    this.exitOpened = false;
    this.started = false;
    this.lastDrainBubble = 0;
    this.nextDrip = 3;
    this.noiseHintCooldown = 0;
    this.seed = options.seed ?? Math.floor(Math.random() * 900000) + 1000;
    this.random = mulberry32(this.seed);
    this.mazeN = MAZE.GRID;
    this.generate();
    this.buildMaterials();
    this.buildScene();
    this.buildMaze();
    this.buildGates();
    this.buildCabinets();
    this.buildExit();
    this.buildAtmosphere();
    this.reset();
  }

  generate() {
    const generated = generateMaze(this.seed);
    this.cells = generated.cells;
    this.deadEnds = generated.deadEnds;
    const N = this.mazeN;
    const random = this.random;

    // Start in a dead end near the north-west corner.
    const cornerDistance = cell => Math.hypot(cell.i - 0, cell.j - 0);
    const startCandidates = this.deadEnds
      .slice()
      .sort((a, b) => cornerDistance(a) - cornerDistance(b));
    this.startCell = startCandidates[0] || this.cells[0][0];
    const distFromStart = bfs(this.startCell, this.cells, N);

    // Exit: the most remote boundary dead end.
    const boundaryCells = [];
    for (let j = 0; j < N; j += 1) {
      for (let i = 0; i < N; i += 1) {
        if (i === 0 || j === 0 || i === N - 1 || j === N - 1) boundaryCells.push(this.cells[i][j]);
      }
    }
    boundaryCells.sort((a, b) => {
      const da = distFromStart[a.i][a.j];
      const db = distFromStart[b.i][b.j];
      return db - da;
    });
    this.exitCell = boundaryCells.find(cell => cell !== this.startCell && cell.degree === 1)
      || boundaryCells.find(cell => cell !== this.startCell)
      || this.cells[N - 2][N - 2];

    // Pick five gate rooms from distant dead ends, spread across the maze.
    const gateCandidates = this.deadEnds.filter(cell => cell !== this.startCell && cell !== this.exitCell);
    const chosenGates = [];
    while (chosenGates.length < 5 && gateCandidates.length) {
      let best = null;
      let bestScore = -Infinity;
      for (const cell of gateCandidates) {
        if (chosenGates.includes(cell)) continue;
        const p = cellCenter(cell.i, cell.j);
        const s = cellCenter(this.startCell.i, this.startCell.j);
        const e = cellCenter(this.exitCell.i, this.exitCell.j);
        const dStart = Math.hypot(p.x - s.x, p.z - s.z);
        const dExit = Math.hypot(p.x - e.x, p.z - e.z);
        let separation = chosenGates.length ? Infinity : dStart;
        for (const gate of chosenGates) {
          const q = cellCenter(gate.i, gate.j);
          separation = Math.min(separation, Math.hypot(p.x - q.x, p.z - q.z));
        }
        const score = separation * 1.4 + Math.min(dStart, dExit) * 0.55 + dStart * 0.2;
        if (score > bestScore) {
          bestScore = score;
          best = cell;
        }
      }
      if (!best) break;
      chosenGates.push(best);
    }
    // Very small chance the maze has too few leaves; supplement with remote normal cells.
    if (chosenGates.length < 5) {
      const supplement = [];
      for (let j = 0; j < N; j += 1) {
        for (let i = 0; i < N; i += 1) {
          const cell = this.cells[i][j];
          if (cell !== this.startCell && cell !== this.exitCell && !chosenGates.includes(cell)) supplement.push(cell);
        }
      }
      supplement.sort((a, b) => distFromStart[b.i][b.j] - distFromStart[a.i][a.j]);
      while (chosenGates.length < 5 && supplement.length) chosenGates.push(supplement.shift());
    }
    this.gateCells = chosenGates.slice(0, 5);

    // The half-corpse starts near the middle, away from the immediate start room.
    const centerTarget = { i: (N - 1) / 2, j: (N - 1) / 2 };
    let monsterCell = null;
    let monsterScore = -Infinity;
    for (let j = 0; j < N; j += 1) {
      for (let i = 0; i < N; i += 1) {
        const cell = this.cells[i][j];
        if (cell === this.startCell || cell === this.exitCell || this.gateCells.includes(cell)) continue;
        const central = Math.hypot(cell.i - centerTarget.i, cell.j - centerTarget.j);
        const dStart = distFromStart[cell.i][cell.j];
        const score = -central * 1.4 + Math.min(dStart, 12) * 0.3;
        if (score > monsterScore) {
          monsterScore = score;
          monsterCell = cell;
        }
      }
    }
    this.monsterCell = monsterCell || this.cells[Math.floor(N / 2)][Math.floor(N / 2)];
    const monsterPos = cellCenter(this.monsterCell.i, this.monsterCell.j);
    this.monsterSpawn = { x: monsterPos.x, z: monsterPos.z };

    // The player faces the only open passage from the start dead end.
    const startCenter = cellCenter(this.startCell.i, this.startCell.j);
    const startNeighbor = this.startCell.neighbors[0];
    const startDir = DIR_BY_KEY[startNeighbor?.dir || 'e'];
    this.startSpawn = {
      x: startCenter.x,
      z: startCenter.z,
      yaw: startDir ? Math.atan2(-startDir.dx, -startDir.dz) : 0,
    };

    // Gate metadata: one wall slot per gate, two cabinets flanking it.
    this.gateData = this.gateCells.map((cell, index) => {
      const center = cellCenter(cell.i, cell.j);
      const openDir = DIR_BY_KEY[cell.neighbors[0]?.dir || 'e'];
      const modelYaw = Math.atan2(openDir.dx, openDir.dz);
      const backDir = { x: -openDir.dx, z: -openDir.dz };
      const wallInner = MAZE.CELL / 2 - MAZE.WALL_THICKNESS / 2;
      const base = {
        x: center.x + backDir.x * wallInner,
        z: center.z + backDir.z * wallInner,
      };
      const side = { x: Math.cos(modelYaw), z: -Math.sin(modelYaw) };
      return {
        id: index + 1,
        cell,
        center,
        openDir,
        backDir,
        modelYaw,
        centerOffset: wallInner,
        base,
        side,
        cabinetSlots: [-1.65, 1.65].map((offset, cabinetIndex) => ({
          x: base.x + side.x * offset,
          z: base.z + side.z * offset,
          modelYaw,
          number: index * 2 + cabinetIndex + 1,
        })),
      };
    });

    // The eleventh cabinet is in the starting room, against a non-open wall.
    const startWall = DIRS.find(dir => !this.startCell.open[dir.key]);
    const startWallDir = startWall || DIR_BY_KEY.n;
    const startFront = { x: -startWallDir.dx, z: -startWallDir.dz };
    const startModelYaw = Math.atan2(startFront.x, startFront.z);
    const startInner = MAZE.CELL / 2 - MAZE.WALL_THICKNESS / 2 - 0.44;
    this.starterCabinetSlot = {
      x: startCenter.x + startWallDir.dx * startInner,
      z: startCenter.z + startWallDir.dz * startInner,
      modelYaw: startModelYaw,
      number: 11,
    };

    // Exit outer face.
    const exitCenter = cellCenter(this.exitCell.i, this.exitCell.j);
    let outerDir = { x: 0, z: -1 };
    if (this.exitCell.i === 0) outerDir = { x: -1, z: 0 };
    else if (this.exitCell.i === N - 1) outerDir = { x: 1, z: 0 };
    else if (this.exitCell.j === 0) outerDir = { x: 0, z: -1 };
    else if (this.exitCell.j === N - 1) outerDir = { x: 0, z: 1 };
    const exitFront = { x: -outerDir.x, z: -outerDir.z };
    this.exitData = {
      cell: this.exitCell,
      center: exitCenter,
      outerDir,
      front: exitFront,
      modelYaw: Math.atan2(exitFront.x, exitFront.z),
      base: {
        x: exitCenter.x + outerDir.x * (MAZE.CELL / 2 - MAZE.WALL_THICKNESS / 2),
        z: exitCenter.z + outerDir.z * (MAZE.CELL / 2 - MAZE.WALL_THICKNESS / 2),
      },
    };
    this.bfsFromStart = distFromStart;
  }

  buildMaterials() {
    this.textures = {
      wallMosaic: makeMosaicTexture({ base: [213, 224, 216], grout: [95, 116, 109], seed: 33 }),
      floorMosaic: makeMosaicTexture({ base: [184, 203, 196], grout: [67, 93, 89], seed: 41, stain: 'rgba(26, 57, 50, 0.2)' }),
      metal: makeMetalTexture({ seed: 67, base: '#36423d' }),
      rust: makeMetalTexture({ seed: 82, base: '#4c3528' }),
      concrete: makeConcreteTexture({ seed: 12, base: '#303b36' }),
      waterNormal: makeWaterNormalTexture(512),
      caustic: makeCausticTexture(512),
      glow: makeGlowTexture(256, 'rgba(255,255,238,1)', 'rgba(120,220,210,0)'),
      tealGlow: makeGlowTexture(256, 'rgba(139,255,228,0.9)', 'rgba(26,130,118,0)'),
      warmGlow: makeGlowTexture(256, 'rgba(255,205,130,0.95)', 'rgba(167,63,18,0)'),
      stain: makeStainTexture(256, 'rgba(17,29,24,0.55)'),
      hazard: makeHazardTexture({ label: '' }),
    };
    this.materials = {
      wall: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.wallMosaic, 2.4, 1.2),
        color: 0xd9e3d8,
        roughness: 0.42,
        metalness: 0.03,
        emissive: 0x0a211b,
        emissiveIntensity: 0.3,
      }),
      wallCap: new THREE.MeshStandardMaterial({
        color: 0x27453d,
        emissive: 0x2ebfa8,
        emissiveIntensity: 0.5,
        roughness: 0.42,
        metalness: 0.22,
      }),
      floor: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.floorMosaic, 28, 28),
        color: 0xa8bdb6,
        roughness: 0.27,
        metalness: 0.05,
        emissive: 0x081b16,
        emissiveIntensity: 0.27,
      }),
      outerWall: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.concrete, 7, 3),
        color: 0x53615a,
        roughness: 0.85,
        metalness: 0.08,
      }),
      ceiling: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.concrete, 12, 12),
        color: 0x252e2a,
        roughness: 0.92,
        metalness: 0.03,
        side: THREE.DoubleSide,
      }),
      metal: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.metal, 1.5, 1.5),
        color: 0x7b8a7f,
        roughness: 0.56,
        metalness: 0.55,
      }),
      rust: new THREE.MeshStandardMaterial({
        map: setRepeat(this.textures.rust, 1.4, 1.4),
        color: 0x9a7b67,
        roughness: 0.82,
        metalness: 0.26,
      }),
      darkMetal: new THREE.MeshStandardMaterial({ color: 0x1c2824, roughness: 0.64, metalness: 0.52 }),
      hazard: new THREE.MeshStandardMaterial({ map: this.textures.hazard, roughness: 0.75, metalness: 0.2 }),
      redLight: new THREE.MeshBasicMaterial({ color: 0xff3a24 }),
      greenLight: new THREE.MeshBasicMaterial({ color: 0x79ffc2 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xc99742, emissive: 0x4a2a08, emissiveIntensity: 0.24, roughness: 0.34, metalness: 0.74 }),
      blackGlass: new THREE.MeshStandardMaterial({ color: 0x07110e, roughness: 0.16, metalness: 0.58, emissive: 0x0a2520, emissiveIntensity: 0.25 }),
      lockerShell: new THREE.MeshStandardMaterial({ color: 0x4c5d53, roughness: 0.72, metalness: 0.35, side: THREE.DoubleSide }),
      lockerDark: new THREE.MeshStandardMaterial({ color: 0x1c2621, roughness: 0.8, metalness: 0.24, side: THREE.DoubleSide }),
    };
  }

  buildScene() {
    this.scene.background = new THREE.Color(0x030908);
    this.scene.fog = new THREE.Fog(0x06110f, 12, 62);
    const half = (MAZE.GRID * MAZE.CELL) / 2;
    const span = MAZE.GRID * MAZE.CELL;
    const floorSize = span + 9;
    const floor = makeFlatPlane(floorSize, floorSize, this.materials.floor, 0, this.floorY, 0);
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floor = floor;

    // Wet floor decals.
    for (let i = 0; i < 12; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        map: this.textures.stain,
        color: 0x263f38,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const stain = makeFlatPlane(rand(2.5, 8), rand(2.5, 8), material, rand(-half + 4, half - 4), this.floorY + 0.012, rand(-half + 4, half - 4));
      this.scene.add(stain);
    }

    // The high chamber around the maze.
    const outerSpan = span + 10;
    const outerHeight = 9.2;
    const wallMat = this.materials.outerWall;
    const outer = new THREE.Group();
    const north = makeBox(outerSpan, outerHeight, 1.2, wallMat, 0, outerHeight / 2 - 1, -outerSpan / 2);
    const south = north.clone();
    south.position.z = outerSpan / 2;
    const west = makeBox(1.2, outerHeight, outerSpan, wallMat, -outerSpan / 2, outerHeight / 2 - 1, 0);
    const east = west.clone();
    east.position.x = outerSpan / 2;
    [north, south, west, east].forEach(mesh => {
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      outer.add(mesh);
    });
    // Deep overhead darkness and beams.
    const ceiling = makeFlatPlane(outerSpan, outerSpan, this.materials.ceiling, 0, outerHeight - 1, 0);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.receiveShadow = true;
    outer.add(ceiling);
    const beamGeos = [];
    for (let i = -4; i <= 4; i += 1) {
      const beamX = new THREE.BoxGeometry(outerSpan, 0.32, 0.32);
      beamX.translate(0, outerHeight - 1.6, i * 10);
      beamGeos.push(beamX);
      const beamZ = new THREE.BoxGeometry(0.32, 0.32, outerSpan);
      beamZ.translate(i * 10, outerHeight - 2.1, 0);
      beamGeos.push(beamZ);
    }
    const beamMesh = new THREE.Mesh(mergeGeometries(beamGeos), this.materials.darkMetal);
    beamMesh.castShadow = false;
    outer.add(beamMesh);
    // Vertical industrial pipes at the chamber corners.
    for (const [x, z] of [[-39, -39], [39, -39], [-39, 39], [39, 39]]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, outerHeight, 10), this.materials.rust);
      pipe.position.set(x, outerHeight / 2 - 1.1, z);
      outer.add(pipe);
    }
    this.scene.add(outer);
    this.outerBounds = outerSpan / 2;

    // Overhead work lamps. Their glow and faint light pools are enough to read
    // the maze silhouette without turning the flooded corridors into daylight.
    this.ceilingLamps = [];
    const lampPositions = [
      [-22, -16], [20, -20], [-18, 20], [22, 22], [0, 0],
    ];
    const lampGlowMat = makeGlowTexture(256, 'rgba(255,237,188,0.95)', 'rgba(255,132,52,0)');
    for (let i = 0; i < lampPositions.length; i += 1) {
      const [x, z] = lampPositions[i];
      const cage = makeBox(1.3, 0.16, 1.3, this.materials.darkMetal, x, 7.6, z);
      outer.add(cage);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05), new THREE.MeshBasicMaterial({
        color: 0xffe0a0,
        toneMapped: false,
      }));
      panel.rotation.x = Math.PI / 2;
      panel.position.set(x, 7.5, z);
      outer.add(panel);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lampGlowMat,
        color: 0xffc879,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      glow.position.set(x, 7.3, z);
      glow.scale.set(5.0, 5.0, 1);
      outer.add(glow);
      const light = new THREE.PointLight(0xffc487, i === 4 ? 24 : 16, 22, 2);
      light.userData.baseIntensity = i === 4 ? 24 : 16;
      light.position.set(x, 6.7, z);
      outer.add(light);
      this.ceilingLamps.push(light);
    }
    // A few hanging chains.
    for (let i = 0; i < 18; i += 1) {
      const x = rand(-36, 36);
      const z = rand(-36, 36);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, rand(0.5, 2.2), 4), this.materials.darkMetal);
      chain.position.set(x, 7.1 - chain.geometry.parameters.height / 2, z);
      outer.add(chain);
    }

    // Water surface shader.
    this.waterUniforms = {
      uTime: { value: 0 },
      uNormal: { value: this.textures.waterNormal },
      uDeep: { value: new THREE.Color(0x0a3542) },
      uShallow: { value: new THREE.Color(0x287d80) },
      uSpec: { value: new THREE.Color(0xd5f5de) },
      uFogColor: { value: new THREE.Color(0x06110f) },
      uFogNear: { value: 10 },
      uFogFar: { value: 60 },
      uDepth: { value: 1 },
      uOpacity: { value: 0.87 },
    };
    const waterGeometry = new THREE.PlaneGeometry(span + 0.4, span + 0.4);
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
        uniform sampler2D uNormal;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSpec;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uDepth;
        uniform float uOpacity;
        varying vec3 vWorld;
        varying vec2 vUv;
        void main() {
          vec2 baseUv = vWorld.xz * 0.055;
          vec3 n1 = texture2D(uNormal, baseUv * 1.3 + vec2(uTime * 0.007, uTime * 0.003)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormal, baseUv * 2.7 - vec2(uTime * 0.005, -uTime * 0.008)).xyz * 2.0 - 1.0;
          vec3 N = normalize(vec3((n1.x + n2.x) * 0.32, 1.0, (n1.y + n2.y) * 0.32));
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
          vec3 lightDir = normalize(vec3(-0.4, 0.85, -0.2));
          vec3 halfDir = normalize(lightDir + V);
          float spec = pow(max(dot(N, halfDir), 0.0), 110.0);
          float broad = pow(max(dot(N, halfDir), 0.0), 18.0);
          vec3 color = mix(uDeep, uShallow, 0.25 + fres * 0.65);
          color += uSpec * spec * 1.4 + vec3(0.28, 0.62, 0.55) * broad * 0.14;
          // Slow, soft light reflections rather than painted contour lines.
          float shimmer = sin(vWorld.z * 1.8 + sin(vWorld.x * 1.05 + uTime * 0.65) * 2.1 + uTime * 0.5);
          color += vec3(0.025, 0.11, 0.1) * smoothstep(0.9, 1.0, shimmer);
          float fogFactor = smoothstep(uFogNear, uFogFar, length(cameraPosition - vWorld));
          color = mix(color, uFogColor, fogFactor);
          float depthFade = smoothstep(0.0, 0.22, uDepth);
          gl_FragColor = vec4(color, uOpacity * depthFade + fres * 0.12);
        }
      `,
    });
    this.water = new THREE.Mesh(waterGeometry, this.waterMaterial);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = this.waterY;
    this.water.renderOrder = 3;
    this.scene.add(this.water);

    this.causticMaterial = new THREE.MeshBasicMaterial({
      map: setRepeat(this.textures.caustic, 9, 9),
      color: 0x67d8c9,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.causticPlane = makeFlatPlane(span - 1, span - 1, this.causticMaterial, 0, this.floorY + 0.02, 0);
    this.scene.add(this.causticPlane);

    // A narrow, dark rim around the maze lets the eye read the outer boundary.
    const rim = makeBox(span + 4.8, 0.18, 1.4, this.materials.darkMetal, 0, this.floorY + 0.06, -half - 1.8);
    const rim2 = rim.clone();
    rim2.position.z = half + 1.8;
    const rim3 = makeBox(1.4, 0.18, span + 4.8, this.materials.darkMetal, -half - 1.8, this.floorY + 0.06, 0);
    const rim4 = rim3.clone();
    rim4.position.x = half + 1.8;
    this.scene.add(rim, rim2, rim3, rim4);

    // Main lights.
    this.hemi = new THREE.HemisphereLight(0x708f84, 0x0a1610, 1.05);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0xa9c6ce, 1.7);
    this.moon.position.set(-36, 52, 22);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.camera.left = -48;
    this.moon.shadow.camera.right = 48;
    this.moon.shadow.camera.top = 48;
    this.moon.shadow.camera.bottom = -48;
    this.moon.shadow.camera.near = 10;
    this.moon.shadow.camera.far = 150;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.03;
    this.scene.add(this.moon);
    this.moon.target.position.set(0, 0, 0);
    this.scene.add(this.moon.target);
    this.fill = new THREE.DirectionalLight(0x4e786c, 0.6);
    this.fill.position.set(30, 20, -30);
    this.scene.add(this.fill);
    this.waterLight = new THREE.PointLight(0x48b9b2, 16, 32, 2.1);
    this.waterLight.position.set(0, 2.4, 0);
    this.scene.add(this.waterLight);
    // A soft wet-light aura follows the player so the maze is readable between
    // the sparse overhead fixtures without turning it into daylight.
    this.playerGlow = new THREE.PointLight(0x83d8ca, 5.0, 11, 2.0);
    this.scene.add(this.playerGlow);
    // The starting room gets one dedicated service lamp.
    const sx = this.startSpawn.x;
    const sz = this.startSpawn.z;
    this.startLamp = new THREE.PointLight(0x9ce8d4, 14, 15, 1.8);
    this.startLamp.position.set(sx, this.floorY + 2.8, sz);
    this.scene.add(this.startLamp);
    const startFixture = makeBox(0.7, 0.06, 0.7, new THREE.MeshBasicMaterial({ color: 0xc1fff0, toneMapped: false }), sx, this.floorY + 2.9, sz);
    this.scene.add(startFixture);
  }

  buildMaze() {
    const N = this.mazeN;
    const half = (N * MAZE.CELL) / 2;
    const T = MAZE.WALL_THICKNESS;
    const H = MAZE.WALL_HEIGHT;
    const cell = MAZE.CELL;
    const wallGeos = [];
    const capGeos = [];
    this.walls = [];
    const addWall = (axis, bx, bz, length) => {
      let width;
      let depth;
      if (axis === 'x') {
        width = length;
        depth = T;
      } else {
        width = T;
        depth = length;
      }
      const geo = new THREE.BoxGeometry(width, H, depth);
      geo.translate(bx, this.floorY + H / 2, bz);
      wallGeos.push(geo);
      const cap = new THREE.BoxGeometry(width + 0.06, 0.045, depth + 0.06);
      cap.translate(bx, this.floorY + H + 0.025, bz);
      capGeos.push(cap);
      this.walls.push({
        minX: bx - width / 2,
        maxX: bx + width / 2,
        minZ: bz - depth / 2,
        maxZ: bz + depth / 2,
      });
    };
    // Horizontal wall boundaries between rows.
    for (let j = 0; j <= N; j += 1) {
      const z = -half + j * cell;
      for (let i = 0; i < N; i += 1) {
        const above = j > 0 ? this.cells[i][j - 1] : null;
        const below = j < N ? this.cells[i][j] : null;
        let hasWall = !above || !below;
        if (above && below) hasWall = !(above.open.s && below.open.n);
        if (!hasWall) continue;
        addWall('x', -half + i * cell + cell / 2, z, cell);
      }
    }
    // Vertical wall boundaries between columns.
    for (let i = 0; i <= N; i += 1) {
      const x = -half + i * cell;
      for (let j = 0; j < N; j += 1) {
        const left = i > 0 ? this.cells[i - 1][j] : null;
        const right = i < N ? this.cells[i][j] : null;
        let hasWall = !left || !right;
        if (left && right) hasWall = !(left.open.e && right.open.w);
        if (!hasWall) continue;
        addWall('z', x, -half + j * cell + cell / 2, cell);
      }
    }
    const wallMesh = new THREE.Mesh(mergeGeometries(wallGeos), this.materials.wall);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    this.scene.add(wallMesh);
    this.wallMesh = wallMesh;
    const capMesh = new THREE.Mesh(mergeGeometries(capGeos), this.materials.wallCap);
    capMesh.castShadow = false;
    this.scene.add(capMesh);
    this.capMesh = capMesh;

    // A handful of wall fixtures: emergency strips and depth plaques along the
    // outer corridors. They also make the white tile feel less sterile.
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x62d6c4, transparent: true, opacity: 0.46, toneMapped: false });
    for (let i = 0; i < 20; i += 1) {
      const angle = (i / 20) * TAU;
      const bx = Math.cos(angle) * (half - 0.9);
      const bz = Math.sin(angle) * (half - 0.9);
      const strip = makeBox(0.04, 0.28, 0.7, stripMat, bx, this.floorY + 1.05, bz);
      strip.rotation.y = angle + Math.PI / 2;
      this.scene.add(strip);
    }
    // Drain grates in the floor.
    for (let i = 0; i < 10; i += 1) {
      const grate = makeBox(1.2, 0.025, 0.7, this.materials.darkMetal, rand(-half + 5, half - 5), this.floorY + 0.015, rand(-half + 5, half - 5));
      this.scene.add(grate);
    }
  }

  buildGates() {
    const wallTop = this.floorY + MAZE.WALL_HEIGHT;
    for (const data of this.gateData) {
      const group = new THREE.Group();
      group.position.set(data.base.x, this.floorY, data.base.z);
      group.rotation.y = data.modelYaw;
      const backMat = this.materials.darkMetal;
      const body = makeBox(1.92, 1.9, 0.16, this.materials.rust, 0, 1.0, 0.12);
      group.add(body);
      const face = makeBox(1.55, 1.48, 0.08, this.materials.metal, 0, 1.08, 0.23);
      group.add(face);
      const lower = makeBox(1.8, 0.26, 0.12, this.materials.hazard, 0, 0.25, 0.22);
      group.add(lower);
      // Vertical feed pipes and a gauge.
      for (const side of [-1, 1]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 1.62, 8), this.materials.metal);
        pipe.position.set(side * 0.87, 0.93, 0.3);
        group.add(pipe);
        const flange = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 5, 12), this.materials.rust);
        flange.rotation.x = Math.PI / 2;
        flange.position.set(side * 0.87, 1.53, 0.3);
        group.add(flange);
      }
      const gaugeBack = makeBox(0.13, 1.05, 0.07, this.materials.darkMetal, -0.62, 1.28, 0.31);
      group.add(gaugeBack);
      const gaugeFill = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1, 0.075), new THREE.MeshBasicMaterial({
        color: 0x7bffe0,
        toneMapped: false,
      }));
      gaugeFill.position.set(-0.62, 1.28, 0.35);
      gaugeFill.scale.y = this.initialDepth / this.initialDepth;
      group.add(gaugeFill);
      // Valve wheel.
      const wheel = new THREE.Group();
      wheel.position.set(0.1, 1.08, 0.4);
      const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.045, 6, 26), this.materials.rust);
      wheel.add(wheelRing);
      for (let i = 0; i < 5; i += 1) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.78, 5), this.materials.rust);
        spoke.rotation.z = (i / 5) * Math.PI;
        wheel.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 8), this.materials.darkMetal);
      hub.rotation.x = Math.PI / 2;
      wheel.add(hub);
      group.add(wheel);
      // Indicator lamp + light.
      const indicatorMat = new THREE.MeshBasicMaterial({ color: 0xff3a22 });
      const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), indicatorMat);
      indicator.position.set(0.68, 1.82, 0.3);
      group.add(indicator);
      const indicatorGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.warmGlow,
        color: 0xff3a22,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      indicatorGlow.position.copy(indicator.position);
      indicatorGlow.scale.set(0.9, 0.9, 1);
      group.add(indicatorGlow);
      const light = new THREE.PointLight(0xff7d3b, 24, 13, 1.9);
      light.position.set(0.1, 1.7, 0.9);
      group.add(light);
      // Number plaque over the valve.
      const plaqueTexture = makePlaqueTexture({
        width: 512,
        height: 200,
        title: `闸门 ${data.id}`,
        sub: `SLUICE GATE / ${String(data.id).padStart(2, '0')}`,
        accent: '#e6c37b',
        dark: '#15231e',
        seed: 100 + data.id,
      });
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.6), new THREE.MeshBasicMaterial({
        map: plaqueTexture,
        color: 0xd4c08a,
        transparent: false,
      }));
      plaque.position.set(0, 2.12, 0.27);
      group.add(plaque);
      const plaqueBack = makeBox(1.67, 0.69, 0.12, this.materials.darkMetal, 0, 2.12, 0.2);
      group.add(plaqueBack);
      group.add(plaque);
      // Beacon shaft rising above the wall.
      const beaconMat = new THREE.MeshBasicMaterial({
        color: 0xffa24e,
        transparent: true,
        opacity: 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.18, 1.4, 8, 1, true), beaconMat);
      beacon.position.set(0, MAZE.WALL_HEIGHT + 0.68, 0.12);
      group.add(beacon);
      const beaconOrb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb766 }));
      beaconOrb.position.set(0, MAZE.WALL_HEIGHT + 1.42, 0.12);
      group.add(beaconOrb);
      const beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.textures.warmGlow,
        color: 0xffb86d,
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      beaconGlow.position.copy(beaconOrb.position);
      beaconGlow.scale.set(2.2, 2.2, 1);
      group.add(beaconGlow);
      // A floor drain ring framed by wet tile.
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.72, 0.04, 4, 32),
        new THREE.MeshBasicMaterial({ color: 0x273b35, transparent: true, opacity: 0.7 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.02, 1.2);
      group.add(ring);

      this.scene.add(group);
      const front = new THREE.Vector3(Math.sin(data.modelYaw), 0, Math.cos(data.modelYaw));
      this.gates.push({
        id: data.id,
        data,
        group,
        wheel,
        indicator,
        indicatorGlow,
        indicatorMat,
        light,
        beacon,
        beaconMat,
        beaconOrb,
        beaconGlow,
        gaugeFill,
        opened: false,
        openTime: 0,
        point: new THREE.Vector3(
          group.position.x + front.x * 1.1,
          this.floorY + 0.8,
          group.position.z + front.z * 1.1,
        ),
        front,
      });
    }
  }

  createCabinet(number, x, z, modelYaw) {
    const group = new THREE.Group();
    group.position.set(x, this.floorY, z);
    group.rotation.y = modelYaw;
    const W = 1.16;
    const H = 2.12;
    const D = 0.82;
    const shell = this.materials.lockerShell;
    const dark = this.materials.lockerDark;
    // Hollow shell, rendered from both sides so the hiding viewpoint sees the
    // interior rather than clipping through the walls.
    group.add(makeBox(W, H, 0.07, shell, 0, H / 2, -D / 2 + 0.035));
    group.add(makeBox(0.07, H, D, shell, -W / 2 + 0.035, H / 2, 0));
    group.add(makeBox(0.07, H, D, shell, W / 2 - 0.035, H / 2, 0));
    group.add(makeBox(W, 0.07, D, shell, 0, H - 0.035, 0));
    group.add(makeBox(W, 0.05, D, this.materials.darkMetal, 0, 0.025, 0));
    // Feet / rusted base.
    const base = makeBox(W + 0.12, 0.12, D + 0.1, this.materials.rust, 0, 0.06, 0);
    group.add(base);
    // Front frame.
    const frontZ = D / 2;
    group.add(makeBox(W, 0.08, 0.08, this.materials.darkMetal, 0, H - 0.08, frontZ));
    group.add(makeBox(W, 0.08, 0.08, this.materials.darkMetal, 0, 0.09, frontZ));
    group.add(makeBox(0.06, H, 0.08, this.materials.darkMetal, -W / 2 + 0.05, H / 2, frontZ));
    group.add(makeBox(0.06, H, 0.08, this.materials.darkMetal, W / 2 - 0.05, H / 2, frontZ));
    // Solid panels below and above the ventilation slot.
    group.add(makeBox(W - 0.14, 1.38, 0.045, shell, 0, 0.79, frontZ));
    group.add(makeBox(W - 0.14, 0.22, 0.045, shell, 0, 1.98, frontZ));
    // Horizontal vent slit at eye level (also the hiding sight-line).
    const slitY = 1.59;
    const slitHeight = 0.32;
    group.add(makeBox(W - 0.14, 0.05, 0.09, dark, 0, slitY - slitHeight / 2, frontZ - 0.01));
    group.add(makeBox(W - 0.14, 0.05, 0.09, dark, 0, slitY + slitHeight / 2, frontZ - 0.01));
    for (const barX of [-0.34, 0, 0.34]) {
      group.add(makeBox(0.028, slitHeight, 0.06, this.materials.rust, barX, slitY, frontZ - 0.015));
    }
    // Centre seam and latch.
    group.add(makeBox(0.025, H - 0.2, 0.05, this.materials.darkMetal, 0, H / 2, frontZ + 0.03));
    const latch = makeBox(0.08, 0.22, 0.08, this.materials.metal, 0.42, 1.06, frontZ + 0.08);
    group.add(latch);
    // Number placard.
    const numberTexture = makeGlyphTexture(String(number).padStart(2, '0'), {
      width: 128,
      height: 128,
      font: '900 72px "Courier New", monospace',
      color: '#d8ecd4',
      glow: '#5be3c1',
    });
    const numberPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshBasicMaterial({
      map: numberTexture,
      transparent: true,
      toneMapped: false,
    }));
    numberPanel.position.set(0, 1.9, frontZ + 0.04);
    group.add(numberPanel);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.tealGlow,
      color: 0x64e0c3,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    lamp.position.set(0, 2.22, 0.06);
    lamp.scale.set(0.8, 0.8, 1);
    group.add(lamp);
    this.scene.add(group);
    const front = new THREE.Vector3(Math.sin(modelYaw), 0, Math.cos(modelYaw));
    const hideWorld = group.localToWorld(new THREE.Vector3(0, 1.63, -0.07));
    const exitWorld = new THREE.Vector3(
      group.position.x + front.x * (D / 2 + 0.8),
      this.floorY,
      group.position.z + front.z * (D / 2 + 0.8),
    );
    const interactWorld = new THREE.Vector3(
      group.position.x + front.x * (D / 2 + 0.4),
      this.floorY + 1.0,
      group.position.z + front.z * (D / 2 + 0.4),
    );
    const corners = [
      new THREE.Vector3(-W / 2, 0, -D / 2),
      new THREE.Vector3(W / 2, 0, -D / 2),
      new THREE.Vector3(-W / 2, 0, D / 2),
      new THREE.Vector3(W / 2, 0, D / 2),
    ].map(corner => group.localToWorld(corner.clone()));
    const minX = Math.min(...corners.map(c => c.x));
    const maxX = Math.max(...corners.map(c => c.x));
    const minZ = Math.min(...corners.map(c => c.z));
    const maxZ = Math.max(...corners.map(c => c.z));
    return {
      id: number,
      group,
      x,
      z,
      modelYaw,
      lookYaw: modelYaw + Math.PI,
      hideCamera: hideWorld,
      exitPosition: exitWorld,
      interactPosition: interactWorld,
      aabb: { minX, maxX, minZ, maxZ },
      front,
      used: false,
      lamp,
    };
  }

  buildCabinets() {
    for (const data of this.gateData) {
      for (const slot of data.cabinetSlots) {
        this.cabinets.push(this.createCabinet(slot.number, slot.x, slot.z, slot.modelYaw));
      }
    }
    const starter = this.starterCabinetSlot;
    this.cabinets.push(this.createCabinet(starter.number, starter.x, starter.z, starter.modelYaw));
    // Register cabinet footprints as solid obstacles.
    for (const cabinet of this.cabinets) this.walls.push(cabinet.aabb);
  }

  createTrophy(scale = 1) {
    const group = new THREE.Group();
    const gold = this.materials.gold;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * scale, 0.18 * scale, 0.35 * scale, 12, 1, true), gold);
    cup.position.y = 0.58 * scale;
    group.add(cup);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27 * scale, 0.026 * scale, 5, 20), gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.755 * scale;
    group.add(rim);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * scale, 0.07 * scale, 0.3 * scale, 8), gold);
    stem.position.y = 0.25 * scale;
    group.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.2 * scale, 0.08 * scale, 12), gold);
    base.position.y = 0.06 * scale;
    group.add(base);
    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.16 * scale, 0.025 * scale, 5, 16, Math.PI), gold);
      handle.rotation.z = side * Math.PI / 2;
      handle.rotation.y = Math.PI / 2;
      handle.position.set(side * 0.26 * scale, 0.58 * scale, 0);
      group.add(handle);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmGlow,
      color: 0xffd277,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    glow.position.y = 0.58 * scale;
    glow.scale.set(2.2 * scale, 2.2 * scale, 1);
    group.add(glow);
    group.userData.glow = glow;
    return group;
  }

  buildExit() {
    const data = this.exitData;
    const group = new THREE.Group();
    group.position.set(data.base.x, this.floorY, data.base.z);
    group.rotation.y = data.modelYaw;
    const back = makeBox(3.4, 2.9, 0.22, this.materials.darkMetal, 0, 1.45, 0.16);
    group.add(back);
    const door = makeBox(2.45, 2.15, 0.16, this.materials.rust, 0, 1.16, 0.28);
    group.add(door);
    const hazard = makeBox(2.52, 0.23, 0.05, this.materials.hazard, 0, 0.22, 0.39);
    group.add(hazard);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.055, 7, 30), this.materials.metal);
    ring.position.set(0, 1.47, 0.4);
    group.add(ring);
    const wheel = new THREE.Group();
    wheel.position.set(0, 1.47, 0.44);
    for (let i = 0; i < 4; i += 1) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.25, 5), this.materials.metal);
      spoke.rotation.z = (i / 4) * Math.PI;
      wheel.add(spoke);
    }
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.05, 6, 28), this.materials.metal));
    group.add(wheel);
    group.add(makeBox(0.24, 0.24, 0.34, this.materials.darkMetal, 0, 1.47, 0.48));
    const signTexture = makePlaqueTexture({
      width: 640,
      height: 220,
      title: '出口 / EXIT',
      sub: 'SURFACE ACCESS · B-02',
      accent: '#9df1c9',
      dark: '#10211c',
      seed: 311,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 0.95), new THREE.MeshBasicMaterial({
      map: signTexture,
      color: 0x566b5b,
      toneMapped: true,
    }));
    sign.position.set(0, 2.7, 0.28);
    group.add(sign);
    const indicatorMat = new THREE.MeshBasicMaterial({ color: 0xff3a22 });
    const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), indicatorMat);
    indicator.position.set(1.35, 2.1, 0.35);
    group.add(indicator);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmGlow,
      color: 0xff4a30,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    glow.position.copy(indicator.position);
    glow.scale.set(1.1, 1.1, 1);
    group.add(glow);
    // Exit beacon above the wall.
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xff4a2a,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.21, 1.8, 8, 1, true), beaconMat);
    beacon.position.set(0, MAZE.WALL_HEIGHT + 0.9, 0.1);
    group.add(beacon);
    const beaconOrb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5938 }));
    beaconOrb.position.set(0, MAZE.WALL_HEIGHT + 1.72, 0.1);
    group.add(beaconOrb);
    const beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.textures.warmGlow,
      color: 0xff4a2a,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    beaconGlow.position.copy(beaconOrb.position);
    beaconGlow.scale.set(2.6, 2.6, 1);
    group.add(beaconGlow);
    const light = new THREE.PointLight(0xff4a2a, 8, 10, 2);
    light.position.set(0, 1.8, 1.2);
    group.add(light);
    const trophy = this.createTrophy(1.0);
    trophy.position.set(1.45, 0.15, 0.9);
    trophy.visible = false;
    group.add(trophy);
    const podiumMat = new THREE.MeshStandardMaterial({ color: 0x414d46, roughness: 0.88, metalness: 0.08 });
    const trophyPedestal = makeBox(0.8, 1.0, 0.8, podiumMat, 1.45, 0.5, 0.9);
    trophyPedestal.visible = false;
    group.add(trophyPedestal);
    this.scene.add(group);
    const front = new THREE.Vector3(data.front.x, 0, data.front.z);
    this.exit = {
      group,
      data,
      wheel,
      indicator,
      indicatorMat,
      glow,
      beacon,
      beaconMat,
      beaconOrb,
      beaconGlow,
      light,
      trophy,
      trophyPedestal,
      unlocked: false,
      opened: false,
      point: new THREE.Vector3(
        group.position.x + front.x * 1.2,
        this.floorY + 1.0,
        group.position.z + front.z * 1.2,
      ),
      front,
    };
    this.exitBaseColor = new THREE.Color(0xff4a2a);
    this.exitOpenColor = new THREE.Color(0x4fbf92);
  }

  buildAtmosphere() {
    const half = (MAZE.GRID * MAZE.CELL) / 2;
    // Dust motes.
    const random = mulberry32(77);
    const count = 420;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (random() - 0.5) * (half * 2 + 4);
      positions[i * 3 + 1] = this.floorY + 0.3 + random() * 6.8;
      positions[i * 3 + 2] = (random() - 0.5) * (half * 2 + 4);
      color.setHSL(0.38 + random() * 0.08, 0.16, 0.36 + random() * 0.25);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.065,
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      map: makeGlowTexture(64, 'rgba(239,236,204,0.8)', 'rgba(220,230,210,0)'),
      alphaTest: 0.01,
    });
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);

    // Low mist banks hugging the water.
    this.mistSprites = [];
    const mistTexture = makeGlowTexture(256, 'rgba(170,205,191,0.26)', 'rgba(58,93,78,0)');
    for (let i = 0; i < 16; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: mistTexture,
        color: i % 3 === 0 ? 0x688f80 : 0x80a393,
        transparent: true,
        opacity: 0.045 + random() * 0.035,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      const r = 8 + random() * 31;
      const angle = random() * TAU;
      sprite.position.set(Math.cos(angle) * r, this.floorY + 0.55, Math.sin(angle) * r);
      sprite.scale.set(10 + random() * 14, 2.5 + random() * 2.0, 1);
      this.scene.add(sprite);
      this.mistSprites.push({ sprite, phase: random() * TAU, baseX: sprite.position.x, baseZ: sprite.position.z, baseOpacity: material.opacity });
    }

    // Floating algae / paper scraps on the water.
    const paperMat = new THREE.MeshStandardMaterial({ color: 0x43533d, roughness: 0.95, side: THREE.DoubleSide });
    for (let i = 0; i < 28; i += 1) {
      const leaf = new THREE.Mesh(new THREE.CircleGeometry(rand(0.04, 0.16), 5), paperMat);
      leaf.rotation.x = -Math.PI / 2;
      leaf.rotation.z = random() * TAU;
      leaf.position.set(rand(-half + 1, half - 1), this.waterY + 0.012, rand(-half + 1, half - 1));
      leaf.scale.y = rand(0.4, 0.85);
      leaf.userData.isDebris = true;
      this.debris = this.debris || [];
      this.debris.push(leaf);
      this.scene.add(leaf);
    }
    this.nextDrip = 2 + Math.random() * 5;
  }

  reset() {
    this.effects.clear();
    this.openedGateCount = 0;
    this.currentDepth = this.initialDepth;
    this.targetDepth = this.initialDepth;
    this.waterY = this.floorY + this.currentDepth;
    this.targetY = this.waterY;
    this.allGatesOpen = false;
    this.exitUnlocked = false;
    this.exitOpened = false;
    this.time = 0;
    this.lastDrainBubble = 0;
    this.nextDrip = 2 + Math.random() * 4;
    this.water.visible = true;
    this.water.position.y = this.waterY;
    this.waterUniforms.uDepth.value = 1;
    this.waterUniforms.uOpacity.value = 0.87;
    this.waterUniforms.uTime.value = 0;
    this.causticMaterial.opacity = 0.22;
    for (const gate of this.gates) {
      gate.opened = false;
      gate.openTime = 0;
      gate.wheel.rotation.z = 0;
      gate.indicatorMat.color.setHex(0xff3a22);
      gate.indicatorGlow.material.color.setHex(0xff3a22);
      gate.indicatorGlow.material.opacity = 0.38;
      gate.light.color.setHex(0xff7d3b);
      gate.light.intensity = 22;
      gate.beaconMat.color.setHex(0xffa24e);
      gate.beaconOrb.material.color.setHex(0xffb766);
      gate.beaconGlow.material.color.setHex(0xffb86d);
      gate.beaconGlow.material.opacity = 0.56;
    }
    if (this.exit) {
      this.exit.unlocked = false;
      this.exit.opened = false;
      this.exit.indicatorMat.color.copy(this.exitBaseColor);
      this.exit.glow.material.color.copy(this.exitBaseColor);
      this.exit.glow.material.opacity = 0.4;
      this.exit.light.color.copy(this.exitBaseColor);
      this.exit.light.intensity = 6;
      this.exit.beaconMat.color.copy(this.exitBaseColor);
      this.exit.beaconOrb.material.color.copy(this.exitBaseColor);
      this.exit.beaconGlow.material.color.copy(this.exitBaseColor);
      this.exit.beaconGlow.material.opacity = 0.5;
      this.exit.trophy.visible = false;
      this.exit.trophyPedestal.visible = false;
      this.exit.wheel.rotation.z = 0;
    }
    if (this.debris) {
      for (const leaf of this.debris) {
        leaf.visible = true;
        leaf.position.y = this.waterY + 0.012;
      }
    }
    this.updateWaterGauges();
  }

  openGate(gateOrId) {
    const gate = typeof gateOrId === 'number' ? this.gates.find(item => item.id === gateOrId) : gateOrId;
    if (!gate || gate.opened) return false;
    gate.opened = true;
    gate.openTime = 0;
    this.openedGateCount += 1;
    this.targetDepth = this.initialDepth * (1 - this.openedGateCount / 5);
    this.targetY = this.floorY + this.targetDepth;
    gate.indicatorMat.color.setHex(0x6bffc0);
    gate.indicatorGlow.material.color.setHex(0x6bffc0);
    gate.indicatorGlow.material.opacity = 0.72;
    gate.light.color.setHex(0x67ffc1);
    gate.light.intensity = 30;
    gate.beaconMat.color.setHex(0x58ffc1);
    gate.beaconOrb.material.color.setHex(0x7dffd0);
    gate.beaconGlow.material.color.setHex(0x68ffc4);
    gate.beaconGlow.material.opacity = 0.78;
    this.allGatesOpen = this.gates.every(item => item.opened);
    this.effects.glowPulse(gate.point.clone().add(new THREE.Vector3(0, 0.2, 0)), 0x84ffd0, 3.2, 1.6, 0.7);
    this.effects.sparkle(gate.point.clone().add(new THREE.Vector3(0, 0.4, 0)), 0x9affd5, 22, 1.2);
    this.effects.ripple(new THREE.Vector3(gate.data.center.x, this.waterY, gate.data.center.z), 0.4, 3.6, 0x93f3de);
    return true;
  }

  updateWaterGauges() {
    const ratio = clamp(this.currentDepth / this.initialDepth, 0, 1);
    for (const gate of this.gates) {
      gate.gaugeFill.scale.y = Math.max(0.02, ratio);
      gate.gaugeFill.position.y = 0.755 + 0.52 * ratio;
    }
  }

  unlockExit() {
    if (!this.exit || this.exit.unlocked) return false;
    this.exit.unlocked = true;
    this.exitUnlocked = true;
    this.exit.indicatorMat.color.copy(this.exitOpenColor);
    this.exit.glow.material.color.copy(this.exitOpenColor);
    this.exit.glow.material.opacity = 0.34;
    this.exit.light.color.setHex(0xffdfb4);
    this.exit.light.intensity = 3;
    this.exit.beaconMat.color.copy(this.exitOpenColor);
    this.exit.beaconOrb.material.color.copy(this.exitOpenColor);
    this.exit.beaconGlow.material.color.copy(this.exitOpenColor);
    this.exit.beaconGlow.material.opacity = 0.56;
    this.exit.trophy.visible = true;
    this.exit.trophyPedestal.visible = true;
    this.effects.glowPulse(this.exit.point.clone().add(new THREE.Vector3(0, 0.3, 0)), 0x76ffbe, 4.0, 2.2, 0.75);
    return true;
  }

  openExit() {
    if (!this.exit || !this.exit.unlocked) return false;
    this.exit.opened = true;
    this.exitOpened = true;
    this.exit.trophy.visible = true;
    this.effects.sparkle(this.exit.point.clone(), 0xffd985, 40, 1.8);
    return true;
  }

  update(dt, player, camera) {
    const safeDt = Math.min(dt, 0.05);
    this.time += safeDt;
    this.waterUniforms.uTime.value = this.time;
    this.causticMaterial.map.offset.x += safeDt * 0.006;
    this.causticMaterial.map.offset.y += safeDt * 0.0022;
    // Drain the basin gradually after each sluice gate is opened.
    if (Math.abs(this.currentDepth - this.targetDepth) > 0.001) {
      this.currentDepth = damp(this.currentDepth, this.targetDepth, 0.85, safeDt);
      if (Math.abs(this.currentDepth - this.targetDepth) < 0.005) this.currentDepth = this.targetDepth;
      this.waterY = this.floorY + this.currentDepth;
      this.water.position.y = this.waterY;
      this.waterUniforms.uDepth.value = this.currentDepth / this.initialDepth;
      this.waterUniforms.uOpacity.value = 0.64 + 0.22 * (this.currentDepth / this.initialDepth);
      this.updateWaterGauges();
      if (this.currentDepth < 0.015) {
        this.water.visible = false;
        this.causticMaterial.opacity = 0.04;
      }
    }
    if (this.water.visible) {
      this.waterUniforms.uDepth.value = Math.max(0.025, this.currentDepth / this.initialDepth);
      this.waterUniforms.uOpacity.value = 0.56 + 0.26 * (this.currentDepth / this.initialDepth);
    }
    this.causticMaterial.opacity = this.currentDepth > 0.02
      ? 0.08 + Math.sin(this.time * 0.8) * 0.022 + this.currentDepth * 0.035
      : 0.025;
    if (this.debris) {
      for (const leaf of this.debris) {
        leaf.visible = this.water.visible && this.currentDepth > 0.03;
        if (leaf.visible) {
          leaf.position.y = this.waterY + 0.012 + Math.sin(this.time * 0.45 + leaf.position.x) * 0.004;
          leaf.rotation.z += safeDt * 0.025;
        }
      }
    }

    // Gate animation, pulsing beacon and indicator.
    for (const gate of this.gates) {
      if (gate.opened) {
        gate.openTime += safeDt;
        gate.wheel.rotation.z = Math.min(TAU * 2.5, gate.wheel.rotation.z + safeDt * 2.5);
        const pulse = 0.5 + Math.sin(this.time * 3.2 + gate.id) * 0.18;
        gate.beaconGlow.material.opacity = pulse;
        gate.beaconMat.opacity = 0.1 + pulse * 0.18;
      } else {
        const pulse = 0.35 + Math.sin(this.time * 1.6 + gate.id) * 0.1;
        gate.beaconGlow.material.opacity = pulse;
        gate.indicatorGlow.material.opacity = 0.28 + Math.sin(this.time * 2.4 + gate.id) * 0.08;
      }
    }
    if (this.exit) {
      const pulse = 0.5 + Math.sin(this.time * 2.0) * 0.2;
      if (this.exit.unlocked) {
        this.exit.beaconGlow.material.opacity = 0.55 + pulse * 0.3;
        if (this.exit.trophy.visible) {
          this.exit.trophy.position.y = 1.0 + Math.sin(this.time * 1.4) * 0.05;
          this.exit.trophy.rotation.y += safeDt * 0.3;
        }
      } else {
        this.exit.beaconGlow.material.opacity = 0.3 + pulse * 0.12;
      }
      this.exit.wheel.rotation.z += safeDt * (this.exit.opened ? 1.8 : 0.08);
    }

    // Mist drift, dust, debris.
    this.dust.rotation.y += safeDt * 0.003;
    this.dust.material.opacity = 0.28 + Math.sin(this.time * 0.21) * 0.06;
    for (const mist of this.mistSprites) {
      mist.sprite.position.x = mist.baseX + Math.sin(this.time * 0.045 + mist.phase) * 2.8;
      mist.sprite.position.z = mist.baseZ + Math.cos(this.time * 0.037 + mist.phase) * 2.2;
      mist.sprite.material.opacity = mist.baseOpacity * (0.7 + Math.sin(this.time * 0.18 + mist.phase) * 0.28);
      mist.sprite.position.y = this.waterY + 0.55;
    }
    for (const lamp of this.ceilingLamps) {
      lamp.intensity = (lamp.userData.baseIntensity || 22) * (0.92 + Math.sin(this.time * 0.7 + lamp.position.x) * 0.05);
    }
    this.waterLight.intensity = 15 + Math.sin(this.time * 0.6) * 2.5;
    this.waterLight.position.y = this.waterY + 1.2;
    if (player) {
      this.playerGlow.position.set(player.position.x, this.waterY + 1.25, player.position.z);
      this.playerGlow.intensity = 5.0 + Math.sin(this.time * 0.9) * 0.8;
    }
    if (this.startLamp) this.startLamp.intensity = 13 + Math.sin(this.time * 1.1) * 2;

    // Low bubbles and ripples while water drains.
    this.lastDrainBubble -= safeDt;
    if (this.currentDepth > this.targetDepth + 0.01 && this.lastDrainBubble <= 0) {
      this.lastDrainBubble = 0.22 + Math.random() * 0.4;
      const half = (MAZE.GRID * MAZE.CELL) / 2 - 2;
      const p = new THREE.Vector3(rand(-half, half), this.waterY, rand(-half, half));
      this.effects.ripple(p, 0.15, 0.7 + Math.random() * 0.6, 0x92eee1);
      this.effects.spawnParticles(new THREE.Vector3(p.x, this.waterY, p.z), {
        count: 1 + Math.floor(Math.random() * 3),
        color: 0xc8fff3,
        speed: 0.2,
        spread: 0.1,
        gravity: -0.1,
        size: 0.045,
        life: 0.7,
        additive: true,
        upward: 0.8,
      });
    }

    // Quiet dripping in the cistern.
    this.nextDrip -= safeDt;
    if (this.nextDrip <= 0) {
      this.nextDrip = 4 + Math.random() * 8;
      const half = (MAZE.GRID * MAZE.CELL) / 2 - 2;
      const x = rand(-half, half);
      const z = rand(-half, half);
      this.audio?.mazeDrip?.(x, z);
    }
    this.effects.update(safeDt);
  }

  finishDrain() {
    this.currentDepth = 0;
    this.targetDepth = 0;
    this.waterY = this.floorY;
    this.targetY = this.floorY;
    this.water.position.y = this.waterY;
    this.water.visible = false;
    this.causticMaterial.opacity = 0.03;
    this.updateWaterGauges();
  }

  getWaterDepth() {
    return Math.max(0, this.waterY - this.floorY);
  }

  getWaterRatio() {
    return clamp(this.getWaterDepth() / this.initialDepth, 0, 1);
  }

  getNearestGate(position, radius = 3.2) {
    let best = null;
    let bestDistance = radius;
    for (const gate of this.gates) {
      if (gate.opened) continue;
      const dist = Math.hypot(position.x - gate.point.x, position.z - gate.point.z);
      if (dist < bestDistance) {
        best = gate;
        bestDistance = dist;
      }
    }
    return best;
  }

  getGateByPosition(position, radius = 3.2) {
    return this.getNearestGate(position, radius);
  }

  getNearestCabinet(position, radius = 2.3) {
    let best = null;
    let bestDistance = radius;
    for (const cabinet of this.cabinets) {
      const dist = Math.hypot(position.x - cabinet.interactPosition.x, position.z - cabinet.interactPosition.z);
      if (dist < bestDistance) {
        best = cabinet;
        bestDistance = dist;
      }
    }
    return best;
  }

  getNearbyExit(position, radius = 3.1) {
    if (!this.exit) return null;
    const dist = Math.hypot(position.x - this.exit.point.x, position.z - this.exit.point.z);
    return dist <= radius ? this.exit : null;
  }

  getTargetForPlayer(position) {
    const unopened = this.gates.filter(gate => !gate.opened);
    const candidates = unopened.length ? unopened : [this.exit];
    let best = null;
    let bestDistance = Infinity;
    for (const item of candidates) {
      if (!item) continue;
      const point = item.point;
      const dist = Math.hypot(position.x - point.x, position.z - point.z);
      if (dist < bestDistance) {
        best = item;
        bestDistance = dist;
      }
    }
    if (!best) return null;
    return {
      object: best,
      point: best.point,
      distance: bestDistance,
      kind: unopened.length ? 'gate' : 'exit',
      label: unopened.length ? `最近的水闸 ${best.id}` : '出口',
    };
  }

  getAllWalls() {
    return this.walls;
  }

  cellAt(x, z) {
    const half = (this.mazeN * MAZE.CELL) / 2;
    const i = clamp(Math.floor((x + half) / MAZE.CELL), 0, this.mazeN - 1);
    const j = clamp(Math.floor((z + half) / MAZE.CELL), 0, this.mazeN - 1);
    return { i, j, cell: this.cells[i][j] };
  }

  cellPosition(i, j) {
    return cellCenter(i, j);
  }

  findCellPath(start, goal) {
    if (!start || !goal) return [];
    if (start.i === goal.i && start.j === goal.j) return [];
    const N = this.mazeN;
    const queue = [start];
    const parents = new Map();
    const visited = new Set([`${start.i},${start.j}`]);
    let found = false;
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current.i === goal.i && current.j === goal.j) {
        found = true;
        break;
      }
      for (const neighbor of current.neighbors) {
        const key = `${neighbor.i},${neighbor.j}`;
        if (visited.has(key)) continue;
        visited.add(key);
        parents.set(key, current);
        queue.push(this.cells[neighbor.i][neighbor.j]);
      }
    }
    if (!found) {
      // If the target cell is a wall-adjacent outer cell, fall back to the
      // nearest reachable cell to avoid the creature freezing underground.
      return [];
    }
    const path = [];
    let cell = goal;
    while (cell && (cell.i !== start.i || cell.j !== start.j)) {
      path.push(cell);
      cell = parents.get(`${cell.i},${cell.j}`);
    }
    path.reverse();
    return path;
  }

  lineBlocked(a, b) {
    const x1 = a.x;
    const z1 = a.z;
    const x2 = b.x;
    const z2 = b.z;
    for (const wall of this.walls) {
      if (segmentIntersectsAABB(x1, z1, x2, z2, wall)) return true;
    }
    return false;
  }

  collidesCircle(x, z, radius) {
    for (const wall of this.walls) {
      const cx = clamp(x, wall.minX, wall.maxX);
      const cz = clamp(z, wall.minZ, wall.maxZ);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  resolveMovement(prevX, prevZ, nextX, nextZ, radius = 0.32) {
    let x = prevX;
    let z = prevZ;
    if (!this.collidesCircle(nextX, z, radius)) x = nextX;
    if (!this.collidesCircle(x, nextZ, radius)) z = nextZ;
    return { x, z };
  }

  getCellCenterForPosition(position) {
    const { i, j } = this.cellAt(position.x, position.z);
    return cellCenter(i, j);
  }
}

function segmentIntersectsAABB(x1, z1, x2, z2, box) {
  // Liang–Barsky clipping against an axis-aligned rectangle.
  const dx = x2 - x1;
  const dz = z2 - z1;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, x1 - box.minX],
    [dx, box.maxX - x1],
    [-dz, z1 - box.minZ],
    [dz, box.maxZ - z1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}
