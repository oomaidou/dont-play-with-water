import * as THREE from 'three';
import { POOL_HALF_L, POOL_HALF_W, WATER_LEVEL } from './config.js';
import { clamp, damp, dampAngle, lerp, mulberry32, TAU } from './utils.js';

class MinHeap {
  constructor() {
    this.items = [];
  }

  push(item) {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].f <= item.f) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }

  pop() {
    if (!this.items.length) return null;
    const root = this.items[0];
    const last = this.items.pop();
    if (this.items.length && last) {
      let i = 0;
      while (true) {
        const left = i * 2 + 1;
        const right = left + 1;
        if (left >= this.items.length) break;
        let child = left;
        if (right < this.items.length && this.items[right].f < this.items[left].f) child = right;
        if (this.items[child].f >= last.f) break;
        this.items[i] = this.items[child];
        i = child;
      }
      this.items[i] = last;
    }
    return root;
  }

  get size() {
    return this.items.length;
  }
}

class PoolNav {
  constructor(platforms) {
    this.platforms = platforms;
    this.minX = -46;
    this.maxX = 46;
    this.minZ = -68;
    this.maxZ = 68;
    this.cell = 1.0;
    this.cols = Math.floor((this.maxX - this.minX) / this.cell) + 1;
    this.rows = Math.floor((this.maxZ - this.minZ) / this.cell) + 1;
  }

  inBounds(cx, cz) {
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows;
  }

  cellToWorld(cx, cz) {
    return {
      x: this.minX + cx * this.cell,
      z: this.minZ + cz * this.cell,
    };
  }

  worldToCell(x, z) {
    return {
      cx: clamp(Math.round((x - this.minX) / this.cell), 0, this.cols - 1),
      cz: clamp(Math.round((z - this.minZ) / this.cell), 0, this.rows - 1),
    };
  }

  isBlocked(cx, cz, allowWater) {
    if (!this.inBounds(cx, cz)) return true;
    const { x, z } = this.cellToWorld(cx, cz);
    // Pump house wall.
    if (x > -12.4 && x < 12.4 && z < -56.9 && z > -61.7) return true;
    // Platforms are unclimbable for the creature.
    for (const platform of this.platforms) {
      if (Math.abs(x - platform.x) < platform.width / 2 + 0.32
        && Math.abs(z - platform.z) < platform.depth / 2 + 0.32) return true;
    }
    if (!allowWater && Math.abs(x) < POOL_HALF_W + 0.8 && Math.abs(z) < POOL_HALF_L + 0.8) return true;
    return false;
  }

  nearestFree(cx, cz, allowWater, radius = 16) {
    if (!this.isBlocked(cx, cz, allowWater)) return { cx, cz };
    for (let r = 1; r <= radius; r += 1) {
      let best = null;
      let bestCost = Infinity;
      for (let dz = -r; dz <= r; dz += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this.inBounds(nx, nz) || this.isBlocked(nx, nz, allowWater)) continue;
          const cost = dx * dx + dz * dz;
          if (cost < bestCost) {
            bestCost = cost;
            best = { cx: nx, cz: nz };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  findPath(sx, sz, tx, tz, allowWater = false) {
    let start = this.worldToCell(sx, sz);
    let goal = this.worldToCell(tx, tz);
    if (this.isBlocked(start.cx, start.cz, allowWater)) {
      start = this.nearestFree(start.cx, start.cz, allowWater, 8);
    }
    goal = this.nearestFree(goal.cx, goal.cz, allowWater, 18);
    if (!start || !goal) return null;
    if (start.cx === goal.cx && start.cz === goal.cz) {
      return [{ x: tx, z: tz }];
    }
    const startIdx = start.cz * this.cols + start.cx;
    const goalIdx = goal.cz * this.cols + goal.cx;
    const open = new MinHeap();
    const gScore = new Map();
    const came = new Map();
    const closed = new Set();
    gScore.set(startIdx, 0);
    open.push({ idx: startIdx, cx: start.cx, cz: start.cz, f: 0 });
    let iterations = 0;
    let found = false;
    const neighbors = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
    ];
    while (open.size && iterations < 14000) {
      iterations += 1;
      const current = open.pop();
      if (!current) break;
      if (closed.has(current.idx)) continue;
      closed.add(current.idx);
      if (current.idx === goalIdx) {
        found = true;
        break;
      }
      for (const [dx, dz, cost] of neighbors) {
        const nx = current.cx + dx;
        const nz = current.cz + dz;
        if (!this.inBounds(nx, nz)) continue;
        const nidx = nz * this.cols + nx;
        if (closed.has(nidx) || this.isBlocked(nx, nz, allowWater)) continue;
        if (dx !== 0 && dz !== 0 && (this.isBlocked(current.cx + dx, current.cz, allowWater) || this.isBlocked(current.cx, current.cz + dz, allowWater))) {
          continue;
        }
        const tentative = (gScore.get(current.idx) ?? Infinity) + cost;
        if (tentative >= (gScore.get(nidx) ?? Infinity)) continue;
        gScore.set(nidx, tentative);
        came.set(nidx, current.idx);
        const hx = Math.abs(nx - goal.cx);
        const hz = Math.abs(nz - goal.cz);
        const h = Math.max(hx, hz) + (Math.SQRT2 - 1) * Math.min(hx, hz);
        open.push({ idx: nidx, cx: nx, cz: nz, f: tentative + h });
      }
    }
    if (!found) return null;
    const path = [];
    let current = goalIdx;
    while (current !== startIdx) {
      const node = this.cellToWorld(current % this.cols, Math.floor(current / this.cols));
      path.push(node);
      const previous = came.get(current);
      if (previous === undefined) break;
      current = previous;
    }
    path.reverse();
    // Add the exact target when it is reachable and lies in the final cell.
    if (path.length) {
      const lastGoal = this.cellToWorld(goal.cx, goal.cz);
      const dGoal = Math.hypot(tx - lastGoal.x, tz - lastGoal.z);
      if (dGoal < this.cell * 1.5) {
        path[path.length - 1] = { x: tx, z: tz };
      }
    }
    return path;
  }
}

function makeShape(points) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

function flatMesh(points, material, z = 0, scale = 1) {
  const shape = makeShape(points);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.scale(scale, scale, scale);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = z;
  return mesh;
}

function makeChain(count, material, spacing = 0.16) {
  const group = new THREE.Group();
  for (let i = 0; i < count; i += 1) {
    const link = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 5, 10), material);
    link.position.y = -i * spacing;
    link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
    link.rotation.x = 0.12;
    group.add(link);
  }
  return group;
}

function makeClaw(material, length = 0.34) {
  const claw = new THREE.Mesh(new THREE.ConeGeometry(0.045, length, 5), material);
  claw.rotation.x = Math.PI * 0.62;
  return claw;
}

function makePumpkinHead(world) {
  const group = new THREE.Group();
  const pumpkinMaterial = new THREE.MeshStandardMaterial({
    map: world.textures.pumpkin,
    color: 0xffffff,
    roughness: 0.7,
    metalness: 0.02,
    emissive: 0x562006,
    emissiveIntensity: 0.34,
  });
  const headGeometry = new THREE.SphereGeometry(1.0, 40, 28);
  const position = headGeometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    let x = position.getX(i);
    let y = position.getY(i);
    let z = position.getZ(i);
    const angle = Math.atan2(x, z);
    const ridge = 1 + Math.sin(angle * 10) * 0.033 + Math.cos(angle * 10 + 0.6) * 0.013;
    const topTaper = 1 - Math.pow(Math.max(0, y), 3) * 0.12;
    x *= ridge * topTaper;
    z *= ridge * topTaper;
    y *= 1.03;
    position.setXYZ(i, x, y, z);
  }
  headGeometry.computeVertexNormals();
  const pumpkin = new THREE.Mesh(headGeometry, pumpkinMaterial);
  pumpkin.scale.set(1.32, 1.08, 1.18);
  pumpkin.castShadow = true;
  group.add(pumpkin);

  // A few ribbed grooves catch the moon.
  const grooveMaterial = new THREE.MeshBasicMaterial({ color: 0x1d0b05, transparent: true, opacity: 0.22 });
  for (let i = -3; i <= 3; i += 1) {
    const groove = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 1.62), grooveMaterial);
    const angle = i * 0.46;
    groove.position.set(Math.sin(angle) * 1.25, 0, Math.cos(angle) * 1.12);
    groove.lookAt(groove.position.x * 2, 0, groove.position.z * 2);
    group.add(groove);
  }

  // Jagged mouth, built from an ember-orange cut and a black void.
  const mouthPoints = [
    [-0.96, 0.12], [-0.8, 0.31], [-0.56, 0.12], [-0.32, 0.26], [-0.05, 0.09],
    [0.24, 0.28], [0.48, 0.1], [0.72, 0.23], [0.96, 0.02], [0.79, -0.14],
    [0.55, -0.07], [0.33, -0.27], [0.06, -0.13], [-0.22, -0.31], [-0.47, -0.16],
    [-0.73, -0.25], [-0.91, -0.08],
  ];
  const mouthRimMaterial = new THREE.MeshBasicMaterial({ color: 0xff4d08, toneMapped: false, side: THREE.DoubleSide });
  const mouthVoidMaterial = new THREE.MeshBasicMaterial({ color: 0x050201, side: THREE.DoubleSide });
  const mouthRim = flatMesh(mouthPoints, mouthRimMaterial, 1.225, 1.06);
  mouthRim.position.y = -0.35;
  const mouth = flatMesh(mouthPoints, mouthVoidMaterial, 1.245, 1.0);
  mouth.position.y = -0.35;
  group.add(mouthRim, mouth);

  // Bone-white broken teeth.
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xc6bd95, roughness: 0.72, metalness: 0.02, emissive: 0x241408, emissiveIntensity: 0.2 });
  const toothPositions = [
    [-0.66, -0.2, 0.13, -0.45], [-0.32, -0.13, 0.1, 0.1], [0.08, -0.08, 0.09, -0.2],
    [0.48, -0.14, 0.12, 0.34], [0.7, -0.2, 0.09, -0.3], [-0.05, -0.52, 0.1, 0.2],
    [0.34, -0.54, 0.08, -0.42], [-0.5, -0.5, 0.08, 0.5],
  ];
  for (const [x, y, size, rot] of toothPositions) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(size, size * 2.8, 3), toothMat);
    tooth.position.set(x, y, 1.258);
    tooth.rotation.z = rot;
    tooth.rotation.x = y < -0.3 ? 0 : Math.PI;
    group.add(tooth);
  }

  // Deep glowing fissure in the throat.
  const emberGeometry = new THREE.PlaneGeometry(0.55, 0.22);
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff7a1b, transparent: true, opacity: 0.58, toneMapped: false });
  const ember = new THREE.Mesh(emberGeometry, emberMat);
  ember.position.set(0.02, -0.48, 1.252);
  ember.rotation.z = 0.06;
  group.add(ember);

  // Angular eye sockets.
  const socketPoints = [
    [-0.44, 0.19], [-0.1, 0.27], [-0.08, -0.08], [-0.34, -0.18], [-0.48, 0.02],
  ];
  const socketMat = new THREE.MeshBasicMaterial({ color: 0x070302, side: THREE.DoubleSide });
  const socketL = flatMesh(socketPoints, socketMat, 1.21, 1.0);
  socketL.position.set(-0.5, 0.46, 0);
  socketL.rotation.z = 0.05;
  const socketR = flatMesh(socketPoints, socketMat, 1.21, 0.88);
  socketR.position.set(0.54, 0.43, 0);
  socketR.rotation.z = -0.12;
  group.add(socketL, socketR);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffb44f, toneMapped: false });
  const eyeL = new THREE.Mesh(new THREE.CircleGeometry(0.055, 8), eyeMat);
  eyeL.position.set(-0.27, 0.48, 1.235);
  eyeL.scale.set(0.6, 1.35, 1);
  const eyeR = new THREE.Mesh(new THREE.CircleGeometry(0.05, 8), eyeMat);
  eyeR.position.set(0.73, 0.47, 1.228);
  eyeR.scale.set(0.6, 1.35, 1);
  group.add(eyeL, eyeR);
  group.userData.eyeMaterial = eyeMat;

  // Hairline fractures leaking cinders.
  const fractureMat = new THREE.MeshBasicMaterial({ color: 0x120603, side: THREE.DoubleSide });
  const fracturePoints = [
    [[-0.14, 0.75], [0.03, 0.62], [-0.06, 0.45], [0.13, 0.32]],
    [[0.55, 0.8], [0.4, 0.63], [0.58, 0.55], [0.49, 0.38]],
    [[-0.95, 0.32], [-0.74, 0.48], [-0.6, 0.38], [-0.48, 0.62]],
    [[0.88, 0.31], [0.76, 0.15], [0.91, 0.02]],
  ];
  for (const points of fracturePoints) {
    const shape = new THREE.Shape();
    Icosahedron0(points, shape);
    const geo = new THREE.ShapeGeometry(shape);
    const crack = new THREE.Mesh(geo, fractureMat);
    crack.position.z = 1.225;
    group.add(crack);
  }

  // Stem, vines and a few dry curls.
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x38451f, roughness: 0.95, metalness: 0.02 });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 0.68, 6), stemMat);
  stem.position.set(0.08, 1.14, -0.02);
  stem.rotation.z = -0.22;
  stem.rotation.x = 0.15;
  group.add(stem);
  const stemTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.3, 5), stemMat);
  stemTip.position.set(0.23, 1.54, -0.06);
  stemTip.rotation.z = -0.38;
  group.add(stemTip);
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x39451f, roughness: 0.98, metalness: 0.01 });
  for (let i = 0; i < 3; i += 1) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.1, 1.24, -0.05),
      new THREE.Vector3(0.55 + i * 0.12, 1.33 - i * 0.12, -0.28),
      new THREE.Vector3(0.95 + i * 0.1, 1.03 - i * 0.24, -0.5),
      new THREE.Vector3(1.28, 0.75 - i * 0.28, -0.34),
      new THREE.Vector3(1.35, 0.35 - i * 0.23, -0.1),
    ]);
    const vine = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.025, 4, false), vineMat);
    group.add(vine);
  }

  const headLight = new THREE.PointLight(0xff781f, 18, 18, 2.0);
  headLight.position.set(0, -0.1, 1.2);
  group.add(headLight);
  const mouthGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: world.textures.warmLight,
    color: 0xff6d1e,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  mouthGlow.position.set(0, -0.25, 1.4);
  mouthGlow.scale.set(2.8, 2.0, 1);
  group.add(mouthGlow);
  group.userData.mouthGlow = mouthGlow;
  group.userData.ember = ember;
  group.userData.headLight = headLight;
  return group;
}

function makeLeg(side, skinMat, clothMat, boneMat) {
  const hip = new THREE.Group();
  hip.position.set(side * 0.74, 2.98, 0);
  const upperCloth = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.26, 1.42, 7), clothMat);
  upperCloth.position.y = -0.68;
  upperCloth.rotation.z = side * 0.02;
  upperCloth.castShadow = true;
  hip.add(upperCloth);
  const knee = new THREE.Group();
  knee.position.y = -1.42;
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.12, 1.5, 6), skinMat);
  lower.position.y = -0.75;
  lower.rotation.z = -side * 0.02;
  lower.castShadow = true;
  knee.add(lower);
  const ankle = new THREE.Group();
  ankle.position.y = -1.5;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, 0.85), skinMat);
  foot.position.set(0, 0.12, 0.22);
  foot.castShadow = true;
  ankle.add(foot);
  for (let i = 0; i < 4; i += 1) {
    const toe = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.27, 5), boneMat);
    toe.rotation.x = Math.PI * 0.58;
    toe.position.set(-0.17 + i * 0.11, 0.06, 0.69);
    ankle.add(toe);
  }
  knee.add(ankle);
  hip.add(knee);
  return { hip, knee, ankle };
}

function makeArm(side, skinMat, clothMat, boneMat, metalMat, world) {
  const shoulder = new THREE.Group();
  shoulder.position.set(side * 1.3, 1.96, 0.06);
  const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.7, 7), clothMat);
  cloth.position.y = -0.28;
  cloth.rotation.z = side * 0.08;
  cloth.castShadow = true;
  shoulder.add(cloth);
  const bicep = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.22, 1.25, 7), skinMat);
  bicep.position.y = -0.98;
  bicep.rotation.z = side * 0.1;
  bicep.castShadow = true;
  shoulder.add(bicep);
  const elbow = new THREE.Group();
  elbow.position.y = -1.58;
  elbow.rotation.x = -0.1;
  const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 1.5, 7), skinMat);
  forearm.position.y = -0.72;
  forearm.castShadow = true;
  elbow.add(forearm);
  for (let i = 0; i < 2; i += 1) {
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.5, 5), boneMat);
    bone.position.set(side * (0.17 + i * 0.05), -0.42 + i * 0.1, 0.02);
    bone.rotation.z = side * 0.22;
    elbow.add(bone);
  }
  const hand = new THREE.Group();
  hand.position.y = -1.5;
  const palm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), skinMat);
  palm.scale.set(1.1, 0.62, 1.25);
  palm.castShadow = true;
  hand.add(palm);
  for (let i = 0; i < 3; i += 1) {
    const claw = makeClaw(boneMat, 0.34 + i * 0.03);
    claw.position.set((i - 1) * 0.13, -0.12, 0.18);
    claw.rotation.z = (i - 1) * 0.24;
    hand.add(claw);
  }
  elbow.add(hand);
  shoulder.add(elbow);
  const chain = makeChain(5, metalMat, 0.12);
  chain.position.set(side * 0.32, -1.25, 0.15);
  chain.rotation.z = side * 0.14;
  shoulder.add(chain);
  return { shoulder, elbow, hand, bicep };
}

export class Monster {
  constructor(scene, world, audio) {
    this.scene = scene;
    this.world = world;
    this.audio = audio;
    this.effects = world.effects;
    this.nav = new PoolNav(world.platforms);
    this.root = new THREE.Group();
    this.root.name = 'pumpkin-monster';
    this.position = new THREE.Vector3(23, 0, -34);
    this.yaw = -0.7;
    this.state = 'patrol';
    this.active = false;
    this.speed = 0;
    this.targetSpeed = 0;
    this.moveTarget = new THREE.Vector3();
    this.lastKnown = new THREE.Vector3();
    this.noiseTarget = new THREE.Vector3();
    this.noiseOverrideTimer = 0;
    this.noiseType = null;
    this.path = [];
    this.repathTimer = 0;
    this.forceRepath = true;
    this.searchTimer = 0;
    this.pauseTimer = 0;
    this.lostTimer = 0;
    this.animTime = 0;
    this.walkPhase = 0;
    this.inWater = false;
    this.baseY = 0;
    this.stepAccumulator = 0;
    this.stepSide = -1;
    this.emberTimer = 0;
    this.growlTimer = 4;
    this.roarTimer = 0;
    this.grabTimer = 0;
    this.grabbed = false;
    this.caught = false;
    this.patrolIndex = 0;
    this.targetKind = 'patrol';
    this.waypoints = [
      { x: -21.5, z: 48.5 }, { x: -22.0, z: 15.0 }, { x: -21.0, z: -32.0 },
      { x: -6.0, z: -54.5 }, { x: 20.0, z: -52.0 }, { x: 22.2, z: -12.0 },
      { x: 20.6, z: 30.0 }, { x: 7.0, z: 55.0 },
    ];
    this.waypointPause = 0;
    this.tmpA = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();
    this.monsterStatus = '巡逻';
    this.onGrabStart = null;
    this.onCaught = null;
    this.buildModel();
    this.scene.add(this.root);
    this.reset();
  }

  buildModel() {
    const rand = mulberry32(404);
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0x59634c,
      roughness: 0.97,
      metalness: 0.01,
      flatShading: true,
    });
    const skinDark = new THREE.MeshStandardMaterial({
      color: 0x3c4737,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0x3c3025, roughness: 0.99, metalness: 0.01, flatShading: true });
    const clothDark = new THREE.MeshStandardMaterial({ color: 0x241d16, roughness: 1, metalness: 0 });
    const boneMat = new THREE.MeshStandardMaterial({ color: 0xa19a78, roughness: 0.8, metalness: 0.01 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x4d5149, roughness: 0.65, metalness: 0.62 });
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x4c5d2f, roughness: 1, metalness: 0, side: THREE.DoubleSide });

    // Foot/contact shadow.
    const shadowMat = new THREE.MeshBasicMaterial({
      map: makeBlobTexture(this.world.textures.stain),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      color: 0x050807,
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.4), shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.04;
    this.root.add(this.shadow);

    this.leftLeg = makeLeg(-1, this.skinMat, clothMat, boneMat);
    this.rightLeg = makeLeg(1, this.skinMat, clothMat, boneMat);
    this.root.add(this.leftLeg.hip, this.rightLeg.hip);

    this.torso = new THREE.Group();
    this.torso.position.y = 3.02;
    this.torso.rotation.x = 0.1;
    this.root.add(this.torso);

    // Torn and rotten pelvis cloth.
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.8, 8), clothDark);
    pelvis.position.y = -0.15;
    pelvis.castShadow = true;
    this.torso.add(pelvis);
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * TAU;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.75 + rand() * 0.5), clothMat);
      strip.position.set(Math.cos(angle) * 0.68, -0.6, Math.sin(angle) * 0.6);
      strip.rotation.y = -angle + Math.PI / 2;
      strip.rotation.x = (rand() - 0.5) * 0.15;
      strip.castShadow = true;
      this.torso.add(strip);
    }

    // Ribcage and belly.
    const belly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.82, 2), this.skinMat);
    belly.scale.set(0.9, 1.15, 0.7);
    belly.position.set(0, 0.68, 0.06);
    belly.castShadow = true;
    this.torso.add(belly);
    const chest = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 2), this.skinMat);
    chest.scale.set(1.14, 1.24, 0.78);
    chest.position.set(0, 1.5, -0.02);
    chest.castShadow = true;
    this.torso.add(chest);
    const chestDark = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 2), skinDark);
    chestDark.scale.set(0.8, 0.9, 0.5);
    chestDark.position.set(0, 1.42, 0.62);
    this.torso.add(chestDark);
    // Exposed rib arcs.
    for (let i = 0; i < 4; i += 1) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.56 - i * 0.045, 0.032, 4, 12, Math.PI * 0.88), boneMat);
      rib.rotation.x = Math.PI * 0.5;
      rib.rotation.z = Math.PI * 0.06;
      rib.position.set(-0.18, 1.88 - i * 0.22, 0.66);
      this.torso.add(rib);
    }
    // Torn shirt over one shoulder.
    for (let i = 0; i < 5; i += 1) {
      const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.2 + rand() * 0.32, 0.7 + rand() * 0.8), clothMat);
      flap.position.set(-0.45 + rand() * 0.8, 1.95 - i * 0.24, 0.7 + rand() * 0.18);
      flap.rotation.z = (rand() - 0.5) * 0.65;
      flap.rotation.x = -0.18;
      flap.castShadow = true;
      this.torso.add(flap);
    }
    // Straps and a rusty chain belt.
    for (const side of [-1, 1]) {
      const strap = makeBoxMesh(0.16, 1.4, 0.08, clothDark);
      strap.position.set(side * 0.5, 1.6, 0.54);
      strap.rotation.z = side * 0.16;
      this.torso.add(strap);
    }
    for (let i = 0; i < 6; i += 1) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 5, 8), metalMat);
      link.position.set(-0.65 + i * 0.26, 0.18, 0.55);
      link.rotation.y = i % 2 === 0 ? 0.2 : 1.1;
      this.torso.add(link);
    }
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, 0.25), clothMat);
    pouch.position.set(0.72, 0.22, 0.3);
    pouch.rotation.z = -0.1;
    this.torso.add(pouch);
    // Moss beards and swamp growth.
    for (let i = 0; i < 8; i += 1) {
      const moss = new THREE.Mesh(new THREE.ConeGeometry(0.07 + rand() * 0.07, 0.35 + rand() * 0.6, 4), mossMat);
      moss.position.set(-0.6 + rand() * 1.2, 0.6 + rand() * 1.3, 0.42 + rand() * 0.2);
      moss.rotation.z = (rand() - 0.5) * 0.6;
      moss.rotation.x = Math.PI;
      this.torso.add(moss);
    }

    // Shoulders, arms, neck.
    const shoulderL = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 1), skinDark);
    shoulderL.scale.set(1.3, 0.75, 0.9);
    shoulderL.position.set(-1.22, 1.96, 0);
    const shoulderR = shoulderL.clone();
    shoulderR.position.x = 1.22;
    shoulderL.castShadow = true;
    shoulderR.castShadow = true;
    this.torso.add(shoulderL, shoulderR);
    this.leftArm = makeArm(-1, this.skinMat, clothMat, boneMat, metalMat, this.world);
    this.rightArm = makeArm(1, this.skinMat, clothMat, boneMat, metalMat, this.world);
    this.torso.add(this.leftArm.shoulder, this.rightArm.shoulder);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 0.55, 7), skinDark);
    neck.position.set(0, 2.42, 0.12);
    neck.rotation.x = 0.12;
    neck.castShadow = true;
    this.torso.add(neck);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.075, 5, 12), metalMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 2.65, 0.16);
    this.torso.add(collar);

    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 3.26, 0.22);
    this.torso.add(this.headPivot);
    this.head = makePumpkinHead(this.world);
    this.head.position.y = 0.02;
    this.headPivot.add(this.head);
    this.headLight = this.head.userData.headLight;
    this.mouthGlow = this.head.userData.mouthGlow;
    this.ember = this.head.userData.ember;
    this.eyeMaterial = this.head.userData.eyeMaterial;

    this.root.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = false;
      }
    });
    this.shadow.castShadow = false;
    // Scale the physical model a touch beyond already-generous proportions.
    this.root.scale.setScalar(1.03);
  }

  reset() {
    this.position.set(23, 0, -34);
    this.yaw = -0.7;
    this.state = 'patrol';
    this.speed = 0;
    this.targetSpeed = 0;
    this.active = false;
    this.inWater = false;
    this.baseY = 0;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.root.visible = true;
    this.path = [];
    this.repathTimer = 0;
    this.forceRepath = true;
    this.noiseOverrideTimer = 0;
    this.noiseType = null;
    this.searchTimer = 0;
    this.pauseTimer = 0;
    this.lostTimer = 0;
    this.animTime = 0;
    this.walkPhase = 0;
    this.stepAccumulator = 0;
    this.stepSide = -1;
    this.emberTimer = 0;
    this.growlTimer = 3;
    this.roarTimer = 0;
    this.grabTimer = 0;
    this.grabbed = false;
    this.caught = false;
    this.waypointPause = 0;
    this.patrolIndex = 0;
    this.targetKind = 'patrol';
    this.moveTarget.set(-21.5, 0, 48.5);
    this.lastKnown.set(0, 0, 50);
    this.noiseTarget.set(0, 0, 0);
    this.setPoseIdle();
    this.monsterStatus = '池边游荡';
    this.headLight.intensity = 15;
    this.mouthGlow.material.opacity = 0.3;
  }

  setActive(active) {
    this.active = active;
    if (!active) {
      this.speed = 0;
    }
  }

  isInPool(x = this.position.x, z = this.position.z) {
    return Math.abs(x) < POOL_HALF_W && Math.abs(z) < POOL_HALF_L;
  }

  setPoseIdle() {
    if (!this.leftLeg) return;
    this.leftLeg.hip.rotation.set(0, 0, 0);
    this.rightLeg.hip.rotation.set(0, 0, 0);
    this.leftLeg.knee.rotation.set(0.05, 0, 0);
    this.rightLeg.knee.rotation.set(0.05, 0, 0);
    this.leftArm.shoulder.rotation.set(-0.06, 0.05, -0.1);
    this.rightArm.shoulder.rotation.set(-0.06, -0.05, 0.1);
    this.leftArm.elbow.rotation.x = -0.12;
    this.rightArm.elbow.rotation.x = -0.12;
    this.torso.rotation.x = 0.1;
    this.torso.rotation.z = 0;
    this.headPivot.rotation.set(0, 0, 0);
  }

  choosePatrolTarget() {
    let index = this.patrolIndex % this.waypoints.length;
    let waypoint = this.waypoints[index];
    let attempts = 0;
    while (THREE.MathUtils.clamp(this.position.distanceTo(new THREE.Vector3(waypoint.x, 0, waypoint.z)), 0, 999) < 11 && attempts < this.waypoints.length) {
      index = (index + 1) % this.waypoints.length;
      waypoint = this.waypoints[index];
      attempts += 1;
    }
    this.patrolIndex = (index + 1) % this.waypoints.length;
    this.moveTarget.set(waypoint.x, 0, waypoint.z);
    this.targetKind = 'patrol';
    this.forceRepath = true;
    this.waypointPause = 0.8 + Math.random() * 1.5;
  }

  beginHunt(player, reason = 'sight') {
    if (this.state === 'catch' || this.state === 'caught') return;
    const wasHunting = this.state === 'hunt';
    this.state = 'hunt';
    this.targetKind = 'player';
    this.lostTimer = 0;
    this.noiseOverrideTimer = 0;
    this.pauseTimer = 0;
    this.lastKnown.set(player.position.x, 0, player.position.z);
    this.moveTarget.copy(this.lastKnown);
    this.forceRepath = true;
    if (!wasHunting) {
      this.roarTimer = reason === 'splash' ? 1.5 : 1.1;
      this.audio?.monsterRoar(this.position.distanceTo(player.position), this.position.x, this.position.z);
      this.monsterStatus = reason === 'splash' ? '循着水声狩猎' : '发现你了';
    }
  }

  hearSplash(player) {
    if (this.state === 'caught') return;
    this.noiseOverrideTimer = 0;
    this.noiseType = null;
    this.beginHunt(player, 'splash');
    if (this.state !== 'catch') {
      this.state = 'hunt';
      this.lastKnown.set(player.position.x, 0, player.position.z);
      this.moveTarget.copy(this.lastKnown);
      this.forceRepath = true;
    }
  }

  hearStone(position, inWater = false) {
    if (this.state === 'catch' || this.state === 'caught') return;
    this.noiseTarget.set(position.x, 0, position.z);
    this.lastKnown.copy(this.noiseTarget);
    this.noiseOverrideTimer = 8.0;
    this.noiseType = inWater ? 'stone-water' : 'stone';
    this.state = 'investigate';
    this.targetKind = 'noise';
    this.moveTarget.copy(this.noiseTarget);
    this.forceRepath = true;
    this.searchTimer = 0;
    this.pauseTimer = 0;
    this.roarTimer = 0.65;
    this.audio?.monsterGrowl(this.position.distanceTo(position) * 0.4, this.position.x, this.position.z);
    this.monsterStatus = '被石子吸引';
  }

  getDangerLevel(player) {
    const distance = this.position.distanceTo(player.position);
    if (this.state === 'catch' || this.state === 'caught') return 1;
    if (this.state === 'hunt') return 0.96;
    if (this.state === 'investigate') return clamp(0.72 - distance / 150, 0.3, 0.65);
    if (this.state === 'search') return 0.45;
    return clamp(0.3 - distance / 180, 0.03, 0.3);
  }

  canSeePlayer(player) {
    const safe = player.isInsidePool(player.position.x, player.position.z) && !player.inWater;
    if (safe) return false;
    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    const maxDist = this.state === 'hunt' ? 46 : 33;
    if (distance > maxDist) return false;
    if (distance < 8) return true;
    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const dot = (dx * forwardX + dz * forwardZ) / Math.max(0.001, distance);
    return dot > 0.14;
  }

  update(dt, player, active = this.active) {
    const safeDt = Math.min(dt, 0.05);
    this.active = active;
    this.animTime += safeDt;
    this.roarTimer = Math.max(0, this.roarTimer - safeDt);
    this.noiseOverrideTimer = Math.max(0, this.noiseOverrideTimer - safeDt);
    this.growlTimer -= safeDt;
    this.repathTimer -= safeDt;
    if (!player) {
      this.animate(safeDt, 0);
      return;
    }
    const playerDistance = Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
    if (!active) {
      this.speed = damp(this.speed, 0, 5, safeDt);
      this.animate(safeDt, 0);
      if (this.growlTimer <= 0) {
        this.growlTimer = 8 + Math.random() * 10;
        if (playerDistance < 45) this.audio?.monsterGrowl(playerDistance, this.position.x, this.position.z);
      }
      return;
    }
    if (this.state === 'caught') {
      this.animate(safeDt, 0);
      return;
    }
    if (this.state === 'catch') {
      this.grabTimer -= safeDt;
      this.speed = damp(this.speed, 0, 10, safeDt);
      this.faceToward(player.position.x, player.position.z, safeDt, 8);
      this.animateCatch(safeDt, player);
      if (this.grabTimer <= 0) {
        this.state = 'caught';
        this.caught = true;
        this.onCaught?.();
      }
      return;
    }

    const playerSafe = player.isInsidePool(player.position.x, player.position.z) && !player.inWater;
    const canSee = this.noiseOverrideTimer <= 0 && this.canSeePlayer(player);

    if (this.noiseOverrideTimer <= 0) {
      if (player.inWater) {
        if (this.state !== 'hunt' || this.targetKind !== 'player') this.beginHunt(player, 'splash');
        else {
          this.lastKnown.set(player.position.x, 0, player.position.z);
          this.moveTarget.copy(this.lastKnown);
          this.lostTimer = 0;
        }
      } else if (canSee) {
        if (this.state !== 'hunt' || this.targetKind !== 'player') this.beginHunt(player, 'sight');
        this.lastKnown.set(player.position.x, 0, player.position.z);
        this.moveTarget.copy(this.lastKnown);
        this.targetKind = 'player';
        this.lostTimer = 0;
      } else if (this.state === 'hunt') {
        this.lostTimer += safeDt;
        if (this.lostTimer > 1.1) {
          this.state = playerSafe ? 'search' : 'investigate';
          this.targetKind = 'lastKnown';
          this.moveTarget.copy(this.lastKnown);
          this.forceRepath = true;
          this.searchTimer = 3.4;
          this.lostTimer = 0;
          this.monsterStatus = playerSafe ? '跟丢了你' : '在最后的动静处搜寻';
          this.audio?.monsterGrowl(playerDistance * 0.7, this.position.x, this.position.z);
        }
      }
    }

    if (this.noiseOverrideTimer > 0) {
      this.state = 'investigate';
      this.targetKind = 'noise';
      this.moveTarget.copy(this.noiseTarget);
      this.monsterStatus = '被石子吸引';
    } else if (this.state === 'hunt') {
      if (!playerSafe && (player.inWater || canSee)) {
        this.lastKnown.set(player.position.x, 0, player.position.z);
      }
      this.moveTarget.copy(this.lastKnown);
      this.targetKind = 'player';
      this.monsterStatus = player.inWater ? '循着水声狩猎' : '正在追你';
    } else if (this.state === 'search') {
      this.searchTimer -= safeDt;
      this.moveTarget.copy(this.lastKnown);
      this.targetKind = 'lastKnown';
      this.monsterStatus = '在最后的位置搜寻';
      if (this.searchTimer <= 0) {
        this.enterPatrol();
      }
    } else if (this.state === 'investigate') {
      this.monsterStatus = '循声赶来';
      if (this.pauseTimer > 0) {
        this.pauseTimer -= safeDt;
        this.speed = damp(this.speed, 0, 6, safeDt);
        if (this.pauseTimer <= 0) this.enterPatrol();
      } else if (this.distanceToTarget() < 2.6) {
        this.pauseTimer = 2.3;
        this.speed = 0;
        this.audio?.monsterGrowl(this.position.distanceTo(player.position) * 0.8, this.position.x, this.position.z);
      }
    } else {
      // Patrol.
      this.monsterStatus = '池边游荡';
      if (this.pauseTimer > 0) {
        this.pauseTimer -= safeDt;
        this.speed = damp(this.speed, 0, 5, safeDt);
        if (this.pauseTimer <= 0) this.choosePatrolTarget();
      } else if (this.distanceToTarget() < 1.7) {
        this.pauseTimer = 1.2 + Math.random() * 2.0;
        this.speed = damp(this.speed, 0, 5, safeDt);
      }
    }

    // Pathfinding and movement.
    if (this.state !== 'catch' && this.state !== 'caught') {
      this.updateMovement(safeDt, player);
    }

    // A catch is impossible while the player is over the pool without touching water.
    const onSafePlatform = player.isInsidePool(player.position.x, player.position.z) && !player.inWater;
    const canCatch = this.noiseOverrideTimer <= 0 && this.state === 'hunt'
      && !onSafePlatform
      && !(player.onGround && player.support === 'platform');
    const catchReach = player.inWater ? 5.1 : 3.45;
    if (canCatch && playerDistance < catchReach) {
      this.beginGrab(player);
    }

    // Ambient embers from the mouth.
    this.emberTimer -= safeDt;
    if (this.emberTimer <= 0) {
      this.emberTimer = 0.42 + Math.random() * 0.8;
      const headPos = new THREE.Vector3();
      this.head.getWorldPosition(headPos);
      this.effects?.spawnParticles(headPos.clone().add(new THREE.Vector3(0, -0.35, 1.2)), {
        count: 2,
        color: 0xff9b3c,
        speed: 0.45,
        spread: 0.18,
        gravity: -0.15,
        size: 0.055,
        life: 1.2,
        additive: true,
        upward: 0.8,
      });
    }
    if (this.growlTimer <= 0) {
      this.growlTimer = 7 + Math.random() * 10;
      if (playerDistance < 38) this.audio?.monsterGrowl(playerDistance, this.position.x, this.position.z);
    }
    this.animate(safeDt, this.speed);
    this.updateHeadAim(player, safeDt);
    this.updateAudioEnvironment(player);
  }

  distanceToTarget() {
    return Math.hypot(this.position.x - this.moveTarget.x, this.position.z - this.moveTarget.z);
  }

  enterPatrol() {
    this.state = 'patrol';
    this.targetKind = 'patrol';
    this.searchTimer = 0;
    this.noiseOverrideTimer = 0;
    this.monsterStatus = '池边游荡';
    this.choosePatrolTarget();
    this.forceRepath = true;
  }

  faceToward(x, z, dt, speed = 3.5) {
    const targetYaw = Math.atan2(x - this.position.x, z - this.position.z);
    this.yaw = dampAngle(this.yaw, targetYaw, speed, dt);
    this.root.rotation.y = this.yaw;
  }

  updateMovement(dt, player) {
    if (this.pauseTimer > 0 && this.state !== 'hunt') {
      this.speed = damp(this.speed, 0, 6, dt);
      this.updateWaterState(dt);
      return;
    }
    let desiredSpeed = 0;
    if (this.state === 'hunt') desiredSpeed = 5.35;
    else if (this.state === 'investigate') desiredSpeed = 4.35;
    else if (this.state === 'search') desiredSpeed = 3.1;
    else desiredSpeed = 2.0;
    if (this.inWater) desiredSpeed *= 0.66;
    if (this.distanceToTarget() < 0.9) desiredSpeed = 0;
    this.targetSpeed = desiredSpeed;

    const needRepath = this.forceRepath || this.repathTimer <= 0;
    if (needRepath) {
      this.repathTimer = this.state === 'hunt' ? 0.55 : 0.85;
      this.forceRepath = false;
      const allowWater = this.state !== 'patrol' || this.inWater;
      const path = this.nav.findPath(
        this.position.x, this.position.z,
        this.moveTarget.x, this.moveTarget.z,
        allowWater,
      );
      if (path && path.length) {
        this.path = path;
      } else if (this.path.length === 0) {
        this.path = [];
      }
    }

    while (this.path.length > 0) {
      const point = this.path[0];
      const d = Math.hypot(point.x - this.position.x, point.z - this.position.z);
      if (d < 0.55) this.path.shift();
      else break;
    }
    if (this.path.length === 0) {
      this.speed = damp(this.speed, 0, 7, dt);
      this.updateWaterState(dt);
      return;
    }
    const next = this.path[0];
    const dx = next.x - this.position.x;
    const dz = next.z - this.position.z;
    const len = Math.hypot(dx, dz);
    const desiredYaw = Math.atan2(dx, dz);
    this.yaw = dampAngle(this.yaw, desiredYaw, this.state === 'hunt' ? 5.0 : 2.7, dt);
    this.root.rotation.y = this.yaw;
    this.speed = damp(this.speed, this.targetSpeed, this.state === 'hunt' ? 3.8 : 2.2, dt);
    const step = Math.min(len, this.speed * dt);
    if (len > 0.0001) {
      this.position.x += (dx / len) * step;
      this.position.z += (dz / len) * step;
    }
    this.updateWaterState(dt);
    this.stepAccumulator += step;
    const stride = this.inWater ? 3.4 : 2.9;
    if (this.stepAccumulator > stride && this.speed > 0.5) {
      this.stepAccumulator = 0;
      this.doFootstep(player);
    }
  }

  updateWaterState(dt) {
    const wasInWater = this.inWater;
    this.inWater = this.isInPool(this.position.x, this.position.z);
    this.baseY = this.inWater ? -1.36 : 0;
    this.root.position.y = damp(this.root.position.y, this.baseY, 4.5, dt);
    this.root.position.x = this.position.x;
    this.root.position.z = this.position.z;
    if (this.inWater !== wasInWater) {
      this.stepAccumulator = 0;
      if (this.inWater) {
        this.effects?.splash(new THREE.Vector3(this.position.x, WATER_LEVEL, this.position.z), 0.9);
        this.audio?.splash(0.7);
      }
    }
    if (this.shadow) {
      this.shadow.visible = !this.inWater;
    }
  }

  doFootstep(player) {
    const side = this.stepSide;
    this.stepSide *= -1;
    const footX = this.position.x + Math.cos(this.yaw) * side * 0.6;
    const footZ = this.position.z - Math.sin(this.yaw) * side * 0.6;
    if (this.inWater) {
      this.effects?.splash(new THREE.Vector3(footX, WATER_LEVEL, footZ), 0.7);
    } else {
      this.effects?.dust(new THREE.Vector3(footX, 0.05, footZ), 0x5d5d4b, 8, 1.2);
    }
    const distance = Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
    this.audio?.monsterStep(distance, this.position.x, this.position.z, this.inWater);
    if (distance < 24) {
      const strength = (1 - distance / 24) * 0.16;
      player.addShake?.(strength);
    }
  }

  beginGrab(player) {
    if (this.state === 'catch' || this.state === 'caught') return;
    this.state = 'catch';
    this.grabTimer = 1.35;
    this.grabbed = true;
    this.path = [];
    this.speed = 0;
    this.faceToward(player.position.x, player.position.z, 1, 10);
    this.roarTimer = 2.0;
    this.audio?.monsterRoar(2, this.position.x, this.position.z);
    this.audio?.lose();
    this.onGrabStart?.();
    player.addShake?.(0.38);
  }

  animateCatch(dt, player) {
    this.animate(Math.min(dt, 0.05), 0);
    const t = 1 - clamp(this.grabTimer / 1.35, 0, 1);
    const lunge = Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5);
    this.leftArm.shoulder.rotation.x = lerp(this.leftArm.shoulder.rotation.x, -1.25 * lunge, 0.35);
    this.rightArm.shoulder.rotation.x = lerp(this.rightArm.shoulder.rotation.x, -1.38 * lunge, 0.35);
    this.leftArm.elbow.rotation.x = lerp(this.leftArm.elbow.rotation.x, -0.75, 0.3);
    this.rightArm.elbow.rotation.x = lerp(this.rightArm.elbow.rotation.x, -0.85, 0.3);
    this.headPivot.rotation.x = -0.24 * lunge;
    this.headPivot.rotation.z = Math.sin(this.animTime * 24) * 0.06;
    this.torso.rotation.x = 0.1 + lunge * 0.15;
    this.headLight.intensity = 24 + Math.sin(this.animTime * 18) * 8;
    this.mouthGlow.material.opacity = 0.45 + Math.sin(this.animTime * 18) * 0.15;
    if (this.grabTimer > 0.9) {
      player.addShake?.(0.03);
    }
  }

  updateHeadAim(player, dt) {
    if (this.state === 'hunt' || this.state === 'catch') {
      const dx = player.position.x - this.position.x;
      const dz = player.position.z - this.position.z;
      const targetYaw = Math.atan2(dx, dz) - this.yaw;
      const wrapped = Math.atan2(Math.sin(targetYaw), Math.cos(targetYaw));
      this.headPivot.rotation.y = damp(this.headPivot.rotation.y, clamp(wrapped, -0.7, 0.7), 4.5, dt);
      this.headPivot.rotation.z = damp(this.headPivot.rotation.z, Math.sin(this.animTime * 1.3) * 0.04, 2, dt);
    } else {
      this.headPivot.rotation.y = damp(this.headPivot.rotation.y, Math.sin(this.animTime * 0.43) * 0.16, 1.3, dt);
      this.headPivot.rotation.z = damp(this.headPivot.rotation.z, Math.sin(this.animTime * 0.7 + 0.4) * 0.06, 1.3, dt);
    }
  }

  updateAudioEnvironment(player) {
    // Head light and mouth glow pulse with the creature's breathing.
    const breath = 0.5 + Math.sin(this.animTime * 1.8) * 0.5;
    this.headLight.intensity = 13 + breath * 8 + (this.roarTimer > 0 ? 14 : 0);
    this.mouthGlow.material.opacity = 0.22 + breath * 0.12 + (this.roarTimer > 0 ? 0.25 : 0);
    this.eyeMaterial.color.setRGB(1, 0.48 + breath * 0.25, 0.15 + breath * 0.15);
  }

  animate(dt, speed) {
    const moving = speed > 0.2;
    const walkRate = moving ? (this.inWater ? 1.1 : 1.8) : 0.55;
    this.walkPhase += dt * (speed * walkRate + (moving ? 2.2 : 0.5));
    const amp = moving ? clamp(speed / 5.3, 0.25, 1) : 0.22;
    const phase = this.walkPhase;
    const sin = Math.sin(phase);
    const cos = Math.cos(phase);
    const roar = this.roarTimer > 0 ? clamp(this.roarTimer / 1.5, 0, 1) : 0;
    const crouch = this.state === 'hunt' ? 1 : 0;

    this.leftLeg.hip.rotation.x = sin * 0.42 * amp + crouch * 0.08;
    this.rightLeg.hip.rotation.x = -sin * 0.42 * amp + crouch * 0.08;
    this.leftLeg.knee.rotation.x = 0.03 + Math.max(0, -cos) * 0.5 * amp + (this.inWater ? 0.14 : 0);
    this.rightLeg.knee.rotation.x = 0.03 + Math.max(0, cos) * 0.5 * amp + (this.inWater ? 0.14 : 0);
    this.leftLeg.hip.rotation.z = 0.02 + sin * 0.03 * amp;
    this.rightLeg.hip.rotation.z = -0.02 + sin * 0.03 * amp;

    const bob = moving ? Math.abs(Math.sin(phase)) * (this.inWater ? 0.06 : 0.12) * amp : Math.sin(this.animTime * 1.2) * 0.03;
    this.root.position.y = damp(this.root.position.y, this.baseY + bob, 6, dt);
    this.root.position.x = this.position.x;
    this.root.position.z = this.position.z;
    this.root.rotation.y = this.yaw;

    this.torso.rotation.x = 0.1 + crouch * 0.12 + Math.sin(phase * 2) * (moving ? 0.025 : 0.01) - roar * 0.25;
    this.torso.rotation.z = sin * 0.035 * amp;
    this.torso.position.y = 3.02 + Math.abs(cos) * 0.04 * amp;

    const armSwing = moving ? sin * 0.18 * amp : Math.sin(this.animTime * 1.1) * 0.025;
    const baseArm = -0.06 - crouch * 0.2 - roar * 0.55;
    this.leftArm.shoulder.rotation.x = damp(this.leftArm.shoulder.rotation.x, baseArm + armSwing, 8, dt);
    this.rightArm.shoulder.rotation.x = damp(this.rightArm.shoulder.rotation.x, baseArm - armSwing, 8, dt);
    this.leftArm.shoulder.rotation.z = damp(this.leftArm.shoulder.rotation.z, -0.1 - roar * 0.55 - crouch * 0.12, 5, dt);
    this.rightArm.shoulder.rotation.z = damp(this.rightArm.shoulder.rotation.z, 0.1 + roar * 0.55 + crouch * 0.12, 5, dt);
    this.leftArm.elbow.rotation.x = damp(this.leftArm.elbow.rotation.x, -0.12 - crouch * 0.35 - roar * 0.3, 6, dt);
    this.rightArm.elbow.rotation.x = damp(this.rightArm.elbow.rotation.x, -0.12 - crouch * 0.35 - roar * 0.3, 6, dt);

    if (roar > 0) {
      this.headPivot.rotation.x = damp(this.headPivot.rotation.x, -0.35 * roar, 7, dt);
      this.headPivot.rotation.z = Math.sin(this.animTime * 8) * 0.02 * roar;
    } else if (this.state !== 'catch') {
      this.headPivot.rotation.x = damp(this.headPivot.rotation.x, 0.03 + Math.sin(this.animTime * 1.3) * 0.03, 3, dt);
    }
    this.ember.rotation.z = Math.sin(this.animTime * 2) * 0.04;
    this.mouthGlow.scale.x = 2.7 + Math.sin(this.animTime * 1.8) * 0.18;
    this.shadow.position.y = 0.04 - this.root.position.y * 0; // keep blob at local ground
  }

  getStateLabel() {
    switch (this.state) {
      case 'hunt': return '它看见你了';
      case 'investigate': return '它被声音吸引';
      case 'search': return '它跟丢了你';
      case 'catch': return '它抓住了你';
      case 'caught': return '你被抓住了';
      default: return '它在池边游荡';
    }
  }

  getDistanceToPlayer(player) {
    return Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
  }
}

function makeBoxMesh(width, height, depth, material) {
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
}

function makeBlobTexture(fromTexture) {
  return fromTexture;
}

function safeDtForAnimation(dt) {
  return Math.min(dt, 0.05);
}

function Icosahedron0(points, shape) {
  // Builds the jagged hairline cracks from a polyline, thickening them slightly.
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const nx = (-dy / len) * 0.018;
    const ny = (dx / len) * 0.018;
    shape.moveTo(x1 + nx, y1 + ny);
    shape.lineTo(x2 + nx, y2 + ny);
    shape.lineTo(x2 - nx, y2 - ny);
    shape.lineTo(x1 - nx, y1 - ny);
    shape.closePath();
  }
}
