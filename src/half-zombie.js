import * as THREE from 'three';
import {
  clamp, damp, dampAngle, lerp, mulberry32, TAU,
} from './utils.js';
import { makeGlowTexture } from './textures.js';
import { MAZE } from './maze.js';

const MONSTER_HEIGHT = 0.98;

function makeBox(width, height, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function makeLimb(material, length, radiusTop, radiusBottom, segments = 6) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, length, segments), material);
  mesh.position.y = -length / 2;
  return mesh;
}

export class HalfZombie {
  constructor(maze, audio) {
    this.maze = maze;
    this.audio = audio;
    this.scene = maze.scene;
    this.effects = maze.effects;
    this.root = new THREE.Group();
    this.root.name = 'half-zombie';
    this.position = new THREE.Vector3(maze.monsterSpawn.x, maze.waterY - 0.03, maze.monsterSpawn.z);
    this.yaw = 0;
    this.state = 'patrol';
    this.active = false;
    this.speed = 0;
    this.animTime = 0;
    this.walkPhase = 0;
    this.stepTimer = 0;
    this.growlTimer = 4;
    this.searchTimer = 0;
    this.lostTimer = 0;
    this.alertTimer = 0;
    this.deathTimer = 0;
    this.onGrabStart = null;
    this.onCaught = null;
    this.onDeathComplete = null;
    this.onSplashNoise = null;
    this.path = [];
    this.pathGoal = null;
    this.repathTimer = 0;
    this.targetPosition = new THREE.Vector3();
    this.lastKnown = new THREE.Vector3(maze.monsterSpawn.x, 0, maze.monsterSpawn.z);
    this.alertPosition = new THREE.Vector3();
    this.hidden = false;
    this.patrolTargetCell = null;
    this.pauseTimer = 0;
    this.grabbed = false;
    this.grabTimer = 0;
    this.random = mulberry32(90210);
    this.tmpA = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();
    this.buildModel();
    this.scene.add(this.root);
    this.reset();
  }

  buildModel() {
    const skin = new THREE.MeshStandardMaterial({
      color: 0x738067,
      roughness: 0.98,
      metalness: 0.01,
      flatShading: true,
    });
    const skinDark = new THREE.MeshStandardMaterial({
      color: 0x45503e,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const bone = new THREE.MeshStandardMaterial({ color: 0xb3aa86, roughness: 0.82, metalness: 0.02 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x273c3a, roughness: 1, metalness: 0.01, side: THREE.DoubleSide });
    const clothDark = new THREE.MeshStandardMaterial({ color: 0x182422, roughness: 1, metalness: 0.01, side: THREE.DoubleSide });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffca62, toneMapped: false });
    const wetMat = new THREE.MeshStandardMaterial({ color: 0x162622, roughness: 0.22, metalness: 0.18, transparent: true, opacity: 0.72 });
    this.eyeMaterial = eyeMat;

    const body = new THREE.Group();
    this.body = body;
    this.root.add(body);

    // Ragged cut-off waist and exposed spine. The lower half is simply gone.
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 7), skinDark);
    waist.position.y = 0.13;
    waist.rotation.x = -0.08;
    body.add(waist);
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * TAU;
      const flap = new THREE.Mesh(new THREE.ConeGeometry(0.05 + this.random() * 0.04, 0.12 + this.random() * 0.1, 3), clothDark);
      flap.position.set(Math.cos(angle) * 0.18, 0.06, Math.sin(angle) * 0.16);
      flap.rotation.x = Math.PI;
      flap.rotation.z = Math.cos(angle) * 0.3;
      body.add(flap);
    }
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.02, 0.42, 5), bone);
    spine.position.set(0.02, -0.12, -0.1);
    spine.rotation.x = 0.22;
    body.add(spine);
    for (let i = 0; i < 4; i += 1) {
      const vertebra = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.06), bone);
      vertebra.position.set(0.02, -0.02 - i * 0.08, -0.1 - i * 0.025);
      vertebra.rotation.x = -0.1;
      body.add(vertebra);
    }

    // Torn torso.
    const belly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.27, 2), skin);
    belly.scale.set(0.82, 0.92, 0.66);
    belly.position.set(0, 0.38, 0);
    belly.castShadow = true;
    body.add(belly);
    const chest = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 2), skin);
    chest.scale.set(1.0, 0.92, 0.7);
    chest.position.set(0, 0.62, 0);
    chest.castShadow = true;
    body.add(chest);
    const bellyHole = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), new THREE.MeshStandardMaterial({
      color: 0x351c17,
      roughness: 0.8,
      metalness: 0.01,
    }));
    bellyHole.scale.set(0.65, 1.1, 0.25);
    bellyHole.position.set(0.03, 0.34, 0.2);
    body.add(bellyHole);
    // Ribs.
    for (let i = 0; i < 3; i += 1) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.19 - i * 0.015, 0.014, 4, 10, Math.PI * 0.9), bone);
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = Math.PI * 0.06;
      rib.position.set(-0.055, 0.67 - i * 0.065, 0.19);
      body.add(rib);
    }
    // Ragged shirt strap and torn collar.
    const shirt = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.52), cloth);
    shirt.position.set(-0.12, 0.54, 0.19);
    shirt.rotation.y = 0.25;
    shirt.rotation.z = -0.18;
    body.add(shirt);
    for (let i = 0; i < 4; i += 1) {
      const rag = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24 + this.random() * 0.2, 3), clothDark);
      rag.position.set(-0.32 + i * 0.11, 0.18 + this.random() * 0.12, 0.16 + this.random() * 0.1);
      rag.rotation.x = Math.PI;
      rag.rotation.z = (this.random() - 0.5) * 0.5;
      body.add(rag);
    }

    // Neck and head. It is deliberately small and low to the water.
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.12, 6), skinDark);
    neck.position.set(0, 0.71, 0.02);
    body.add(neck);
    this.head = new THREE.Group();
    this.head.position.set(0, 0.83, 0.03);
    body.add(this.head);
    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 2), skin);
    skull.scale.set(0.9, 1.02, 0.92);
    skull.castShadow = true;
    this.head.add(skull);
    // Sunken eye sockets and one bright remaining eye.
    for (const side of [-1, 1]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), new THREE.MeshBasicMaterial({ color: 0x090705 }));
      socket.position.set(side * 0.065, 0.015, 0.16);
      socket.scale.set(1, 0.72, 0.5);
      this.head.add(socket);
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), eyeMat);
    eye.position.set(-0.065, 0.017, 0.18);
    this.head.add(eye);
    const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(128, 'rgba(255,213,119,0.95)', 'rgba(255,114,29,0)'),
      color: 0xffbd62,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    eyeGlow.position.set(-0.065, 0.017, 0.22);
    eyeGlow.scale.set(0.22, 0.22, 1);
    this.head.add(eyeGlow);
    // Broken jaw and dark mouth.
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.08, 8, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x070403 }));
    mouth.position.set(0.02, -0.075, 0.168);
    mouth.rotation.z = Math.PI;
    this.head.add(mouth);
    for (const [x, y] of [[-0.04, -0.051], [0.03, -0.042], [0.07, -0.06]]) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.06, 3), bone);
      tooth.position.set(x, y, 0.184);
      this.head.add(tooth);
    }
    // A strip of wet hair / scalp.
    const hair = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), new THREE.MeshStandardMaterial({ color: 0x1a1d16, roughness: 1 }));
    hair.scale.set(0.95, 0.35, 0.9);
    hair.position.set(0.01, 0.15, -0.02);
    this.head.add(hair);
    // Clawed arms, one slightly more intact than the other.
    this.leftArm = this.makeArm(-1, skin, skinDark, bone, wetMat);
    this.rightArm = this.makeArm(1, skin, skinDark, bone, wetMat);
    body.add(this.leftArm.shoulder, this.rightArm.shoulder);
    // Wet rags trailing from the shoulders.
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.5), clothDark);
      strip.position.set(side * 0.24, 0.42, -0.08);
      strip.rotation.z = side * 0.28;
      strip.rotation.x = 0.1;
      body.add(strip);
    }
    // Water wake disc, always just under the torso.
    const wakeGeo = new THREE.RingGeometry(0.18, 0.55, 20);
    wakeGeo.rotateX(-Math.PI / 2);
    this.wake = new THREE.Mesh(wakeGeo, new THREE.MeshBasicMaterial({
      color: 0xb6ffe9,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }));
    this.wake.position.y = -0.015;
    this.root.add(this.wake);
    this.root.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = false;
      }
    });
    this.root.scale.setScalar(0.955);
  }

  makeArm(side, skin, skinDark, bone, wetMat) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.29, 0.61, 0.02);
    const upper = makeLimb(skin, 0.31, 0.088, 0.06, 6);
    upper.position.y = -0.14;
    const shoulderCap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 1), skinDark);
    shoulder.add(shoulderCap, upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    const fore = makeLimb(skin, 0.26, 0.06, 0.04, 6);
    fore.position.y = -0.13;
    elbow.add(fore);
    const hand = new THREE.Group();
    hand.position.y = -0.26;
    const palm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), skinDark);
    palm.scale.set(1.1, 0.65, 1.1);
    hand.add(palm);
    for (let i = 0; i < 3; i += 1) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.1 + i * 0.01, 4), bone);
      claw.position.set((i - 1) * 0.035, -0.03, 0.045);
      claw.rotation.x = Math.PI * 0.62;
      claw.rotation.z = (i - 1) * 0.2;
      hand.add(claw);
    }
    const wristRag = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.13), wetMat);
    wristRag.position.set(0, -0.03, 0.02);
    wristRag.rotation.z = side * 0.3;
    elbow.add(wristRag);
    elbow.add(hand);
    shoulder.add(elbow);
    return { shoulder, elbow, hand, upper, fore };
  }

  reset() {
    this.position.set(this.maze.monsterSpawn.x, this.maze.waterY - 0.03, this.maze.monsterSpawn.z);
    this.yaw = 0;
    this.state = 'patrol';
    this.active = false;
    this.speed = 0;
    this.animTime = 0;
    this.walkPhase = 0;
    this.stepTimer = 0;
    this.growlTimer = 4;
    this.searchTimer = 0;
    this.lostTimer = 0;
    this.alertTimer = 0;
    this.deathTimer = 0;
    this.path = [];
    this.pathGoal = null;
    this.repathTimer = 0;
    this.paused = 0;
    this.pauseTimer = 0;
    this.hidden = false;
    this.grabbed = false;
    this.grabTimer = 0;
    this.root.visible = true;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.root.rotation.z = 0;
    this.root.scale.setScalar(0.955);
    this.eyeMaterial?.color.setHex(0xffca62);
    this.root.traverse(child => {
      if (child.isMesh && child.material) {
        if (child.material.transparent && child.material.opacity !== undefined) child.material.opacity = 1;
      }
    });
    this.lastKnown.set(this.position.x, 0, this.position.z);
    this.alertPosition.set(this.position.x, 0, this.position.z);
    this.patrolTargetCell = this.maze.cellAt(this.position.x, this.position.z).cell;
    this.targetPosition.copy(this.position);
    this.setPoseIdle();
  }

  setActive(active) {
    this.active = active;
    if (!active) this.speed = 0;
  }

  setPoseIdle() {
    this.root.position.y = this.maze.waterY - 0.03;
    this.root.rotation.y = this.yaw;
    this.leftArm.shoulder.rotation.set(-0.2, 0, -0.18);
    this.rightArm.shoulder.rotation.set(-0.2, 0, 0.18);
    this.leftArm.elbow.rotation.x = 0.3;
    this.rightArm.elbow.rotation.x = 0.3;
    this.body.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    this.wake.material.opacity = 0.24;
  }

  getDistanceToPlayer(player) {
    return Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
  }

  getSightRange() {
    if (this.state === 'hunt') return 13;
    return 9.5;
  }

  canSeePlayer(player, hidden) {
    if (hidden || !this.active || this.state === 'dying' || this.state === 'dead') return false;
    const dist = this.getDistanceToPlayer(player);
    if (dist > this.getSightRange()) return false;
    const a = { x: this.position.x, z: this.position.z };
    const b = { x: player.position.x, z: player.position.z };
    return !this.maze.lineBlocked(a, b);
  }

  hearGate(gate) {
    if (!this.active || this.state === 'dying' || this.state === 'dead') return;
    this.alertTimer = 10;
    this.searchTimer = 0;
    this.alertPosition.set(gate.data.center.x, 0, gate.data.center.z);
    this.lastKnown.copy(this.alertPosition);
    this.state = 'investigate';
    this.path = [];
    this.pathGoal = null;
    this.repathTimer = 0;
    this.audio?.halfZombieGrowl?.(this.position.x, this.position.z, 0.7);
    this.pauseTimer = 0;
  }

  hearSplash(position, strength = 1) {
    if (!this.active || this.state === 'dying' || this.state === 'dead' || this.hidden) return;
    const dist = Math.hypot(position.x - this.position.x, position.z - this.position.z);
    if (dist > 18 * strength) return;
    this.lastKnown.set(position.x, 0, position.z);
    if (dist < 12) {
      this.state = 'hunt';
      this.alertTimer = 0;
      this.searchTimer = 0;
      this.path = [];
      this.pathGoal = null;
    } else {
      this.state = 'investigate';
      this.alertTimer = 8;
      this.alertPosition.copy(this.lastKnown);
      this.pauseTimer = 0;
    }
  }

  hearNoise(position, loudness = 1) {
    if (!this.active || this.state === 'dying' || this.state === 'dead' || this.hidden) return;
    const dist = Math.hypot(position.x - this.position.x, position.z - this.position.z);
    if (dist > 18 * loudness) return;
    this.lastKnown.set(position.x, 0, position.z);
    this.alertPosition.copy(this.lastKnown);
    this.alertTimer = 7;
    this.pauseTimer = 0;
    if (this.state !== 'hunt') this.state = 'investigate';
    this.path = [];
    this.pathGoal = null;
    this.repathTimer = 0;
  }

  onPlayerHidden(player, cabinet) {
    if (!this.active) return;
    this.hidden = true;
    this.pauseTimer = 0;
    this.lastKnown.set(cabinet.group.position.x, 0, cabinet.group.position.z);
    if (this.state === 'hunt') {
      this.state = 'search';
      this.searchTimer = 3.6;
      this.alertTimer = 0;
      this.path = [];
      this.pathGoal = null;
    }
    if (this.audio) this.audio.halfZombieConfused?.(this.position.x, this.position.z);
  }

  onPlayerRevealed() {
    this.hidden = false;
  }

  beginDeath() {
    if (this.state === 'dying' || this.state === 'dead') return;
    this.state = 'dying';
    this.deathTimer = 4.2;
    this.path = [];
    this.speed = 0;
    this.audio?.halfZombieDeath?.(this.position.x, this.position.z);
    this.effects?.splash(new THREE.Vector3(this.position.x, this.maze.waterY, this.position.z), 0.8);
  }

  getDangerLevel(player) {
    if (this.state === 'dead' || this.state === 'dying') return 0;
    const dist = this.getDistanceToPlayer(player);
    if (this.hidden) return Math.max(0.05, 0.28 - dist * 0.006);
    if (this.state === 'hunt') return 0.96;
    if (this.state === 'search') return 0.62;
    if (this.state === 'investigate') return clamp(0.55 - dist / 100, 0.1, 0.55);
    return clamp(0.28 - dist / 90, 0.03, 0.27);
  }

  getStateLabel() {
    if (this.state === 'dead') return '它已经干涸';
    if (this.state === 'dying') return '它在干涸';
    if (this.hidden) return '它找不到你';
    if (this.state === 'hunt') return '它盯上你了';
    if (this.state === 'search') return '它在柜子外游荡';
    if (this.state === 'investigate') return '它听见了水声';
    return '半个身子在水里游荡';
  }

  choosePatrolTarget() {
    const N = this.maze.mazeN;
    const current = this.maze.cellAt(this.position.x, this.position.z);
    let chosen = current.cell;
    for (let tries = 0; tries < 12; tries += 1) {
      const i = Math.floor(this.random() * N);
      const j = Math.floor(this.random() * N);
      if (Math.abs(i - current.i) + Math.abs(j - current.j) > 2) {
        chosen = this.maze.cells[i][j];
        break;
      }
    }
    this.patrolTargetCell = chosen;
    this.path = [];
    this.pathGoal = null;
    this.repathTimer = 0;
    this.pauseTimer = 0.5 + this.random() * 1.2;
  }

  updatePaths(player, hidden) {
    const current = this.maze.cellAt(this.position.x, this.position.z);
    let targetCell = null;
    if (this.state === 'hunt') {
      targetCell = this.maze.cellAt(player.position.x, player.position.z).cell;
    } else if (this.state === 'investigate') {
      targetCell = this.maze.cellAt(this.alertPosition.x, this.alertPosition.z).cell;
    } else if (this.state === 'search') {
      targetCell = this.maze.cellAt(this.lastKnown.x, this.lastKnown.z).cell;
    }
    if (!targetCell) {
      if (!this.patrolTargetCell) this.choosePatrolTarget();
      targetCell = this.patrolTargetCell;
    }
    if (!targetCell) return;
    const targetKey = `${targetCell.i},${targetCell.j}`;
    const needPath = this.repathTimer <= 0 || !this.pathGoal || this.pathGoal !== targetKey
      || (this.path.length === 0 && current.cell !== targetCell);
    this.repathTimer = Math.max(0, this.repathTimer - 0.016);
    if (needPath) {
      this.repathTimer = this.state === 'hunt' ? 0.42 : 0.8;
      this.pathGoal = targetKey;
      const cells = this.maze.findCellPath(current.cell, targetCell);
      this.path = cells.map(cell => this.maze.cellPosition(cell.i, cell.j));
    }
  }

  updateMovement(dt, player, hidden) {
    this.updatePaths(player, hidden);
    const currentCell = this.maze.cellAt(this.position.x, this.position.z);
    let targetX = null;
    let targetZ = null;
    let target = null;
    if (this.state === 'hunt') {
      target = this.lastKnown;
    } else if (this.state === 'investigate') {
      target = this.alertPosition;
    } else if (this.state === 'search') {
      target = this.lastKnown;
    }
    if (target) {
      const tcell = this.maze.cellAt(target.x, target.z).cell;
      if (tcell === currentCell.cell) {
        targetX = target.x;
        targetZ = target.z;
      }
    }
    if (targetX === null && this.path.length) {
      while (this.path.length) {
        const point = this.path[0];
        if (Math.hypot(point.x - this.position.x, point.z - this.position.z) < 0.38) this.path.shift();
        else break;
      }
      if (this.path.length) {
        targetX = this.path[0].x;
        targetZ = this.path[0].z;
      }
    }
    if (targetX === null && target && this.maze.cellAt(target.x, target.z).cell === currentCell.cell) {
      targetX = target.x;
      targetZ = target.z;
    }
    if (targetX === null) {
      this.speed = damp(this.speed, 0, 4, dt);
      if (this.state === 'patrol') {
        this.choosePatrolTarget();
      } else if (this.state === 'investigate') {
        this.state = 'search';
        this.searchTimer = 3.2;
        this.lastKnown.copy(this.alertPosition);
        this.path = [];
        this.pathGoal = null;
      }
      return;
    }
    const dx = targetX - this.position.x;
    const dz = targetZ - this.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.3) {
      this.speed = damp(this.speed, 0, 5, dt);
      return;
    }
    const baseSpeed = this.state === 'hunt' ? 3.25
      : this.state === 'investigate' ? 2.15
        : this.state === 'search' ? 1.85 : 1.15;
    const desiredYaw = Math.atan2(dx, dz);
    this.yaw = dampAngle(this.yaw, desiredYaw, 5, dt);
    this.root.rotation.y = this.yaw;
    this.speed = damp(this.speed, baseSpeed, 3.5, dt);
    const move = Math.min(distance, this.speed * dt);
    this.position.x += (dx / distance) * move;
    this.position.z += (dz / distance) * move;
    this.stepTimer -= dt;
    if (this.stepTimer <= 0 && this.speed > 0.5) {
      this.stepTimer = this.state === 'hunt' ? 0.75 : 1.35;
      this.makeWake();
    }
  }

  makeWake() {
    const pos = new THREE.Vector3(this.position.x, this.maze.waterY, this.position.z);
    this.effects?.ripple(pos, 0.3, 0.9 + Math.random() * 0.6, 0xb5ffea);
    if (this.speed > 1.8) {
      this.effects?.spawnParticles(pos.clone().add(new THREE.Vector3(0, 0.05, 0)), {
        count: 5,
        color: 0xc8fff2,
        speed: 0.9,
        spread: 0.3,
        gravity: 5,
        size: 0.04,
        life: 0.55,
        upward: 0.8,
      });
    }
    const distance = 10;
    this.audio?.halfZombiePaddle?.(this.position.x, this.position.z, distance);
  }

  update(dt, player, active = this.active, hidden = false) {
    const safeDt = Math.min(dt, 0.05);
    this.active = active;
    this.hidden = hidden;
    this.animTime += safeDt;
    this.growlTimer -= safeDt;
    if (!active) {
      this.animate(safeDt, 0);
      return;
    }
    if (this.state === 'dead') {
      this.root.visible = false;
      return;
    }
    if (this.state === 'dying') {
      this.deathTimer -= safeDt;
      this.animateDeath(safeDt);
      if (this.deathTimer <= 0) {
        this.state = 'dead';
        this.root.visible = false;
        this.onDeathComplete?.();
      }
      return;
    }
    if (this.state === 'catch') {
      this.grabTimer -= safeDt;
      this.animateCatch(safeDt, player);
      if (this.grabTimer <= 0) {
        this.state = 'caught';
        this.onCaught?.();
      }
      return;
    }
    if (this.pauseTimer > 0) {
      this.pauseTimer -= safeDt;
      this.animate(safeDt, 0);
      this.updateRootHeight(safeDt);
      return;
    }

    const canSee = !hidden && this.canSeePlayer(player, hidden);
    if (hidden && this.state === 'hunt') {
      this.state = 'search';
      this.searchTimer = 3.6;
      this.pauseTimer = 0;
      this.path = [];
      this.pathGoal = null;
    } else if (canSee) {
      this.state = 'hunt';
      this.lastKnown.set(player.position.x, 0, player.position.z);
      this.lostTimer = 0;
      this.alertTimer = 0;
      this.searchTimer = 0;
      this.pauseTimer = 0;
      this.path = [];
      this.pathGoal = null;
    } else if (!hidden && this.state === 'hunt') {
      this.lostTimer += safeDt;
      if (this.lostTimer > 0.9) {
        this.state = 'search';
        this.searchTimer = 3.2;
        this.lostTimer = 0;
        this.path = [];
        this.pathGoal = null;
      }
    }
    // These timers must also run while the player is hidden; otherwise the
    // creature would lurk outside a cabinet forever.
    if (this.state === 'search') {
      this.searchTimer -= safeDt;
      if (this.searchTimer <= 0) {
        this.state = 'patrol';
        this.choosePatrolTarget();
      }
    } else if (this.state === 'investigate') {
      this.alertTimer -= safeDt;
      if (this.alertTimer <= 0) {
        this.state = 'patrol';
        this.choosePatrolTarget();
      }
    }

    if (this.state === 'patrol' && !this.patrolTargetCell) this.choosePatrolTarget();
    this.updateMovement(safeDt, player, hidden);
    if (this.state === 'patrol' && this.path.length === 0) {
      const currentCell = this.maze.cellAt(this.position.x, this.position.z).cell;
      if (this.patrolTargetCell === currentCell) this.choosePatrolTarget();
    }
    if (this.state === 'investigate' && this.path.length === 0) {
      const d = Math.hypot(this.position.x - this.alertPosition.x, this.position.z - this.alertPosition.z);
      if (d < 1.2) {
        this.state = 'search';
        this.searchTimer = 2.8;
        this.lastKnown.copy(this.alertPosition);
      }
    }
    this.updateRootHeight(safeDt);
    this.animate(safeDt, this.speed);

    // Catch the player only when they are outside a cabinet.
    const dist = this.getDistanceToPlayer(player);
    if (!hidden && this.state !== 'dead' && this.state !== 'dying' && this.state !== 'catch'
      && dist < 1.15
      && !this.maze.lineBlocked({ x: this.position.x, z: this.position.z }, { x: player.position.x, z: player.position.z })) {
      this.beginGrab(player);
    }
    if (this.growlTimer <= 0) {
      this.growlTimer = 6 + this.random() * 9;
      const distance = dist;
      if (distance < 28) this.audio?.halfZombieGrowl?.(this.position.x, this.position.z, 0.55);
    }
  }

  updateRootHeight(dt) {
    const targetY = this.maze.waterY - 0.03 + Math.sin(this.animTime * 1.6) * 0.018;
    this.root.position.y = damp(this.root.position.y, targetY, 4, dt);
    this.root.position.x = this.position.x;
    this.root.position.z = this.position.z;
    this.root.rotation.y = this.yaw;
  }

  animate(dt, speed) {
    const moving = speed > 0.2;
    const rate = moving ? (this.state === 'hunt' ? 7.2 : 4.2) : 1.2;
    this.walkPhase += dt * rate;
    const paddle = Math.sin(this.walkPhase);
    const paddle2 = Math.sin(this.walkPhase + Math.PI);
    const amp = moving ? clamp(this.speed / 3.2, 0.25, 1) : 0.15;
    this.leftArm.shoulder.rotation.x = damp(this.leftArm.shoulder.rotation.x, -0.15 + paddle * 0.8 * amp, 8, dt);
    this.rightArm.shoulder.rotation.x = damp(this.rightArm.shoulder.rotation.x, -0.15 + paddle2 * 0.8 * amp, 8, dt);
    this.leftArm.shoulder.rotation.z = damp(this.leftArm.shoulder.rotation.z, -0.2 - Math.abs(paddle) * 0.24 * amp, 6, dt);
    this.rightArm.shoulder.rotation.z = damp(this.rightArm.shoulder.rotation.z, 0.2 + Math.abs(paddle2) * 0.24 * amp, 6, dt);
    this.leftArm.elbow.rotation.x = damp(this.leftArm.elbow.rotation.x, 0.25 + Math.abs(paddle) * 0.25, 7, dt);
    this.rightArm.elbow.rotation.x = damp(this.rightArm.elbow.rotation.x, 0.25 + Math.abs(paddle2) * 0.25, 7, dt);
    this.body.rotation.z = Math.sin(this.walkPhase * 0.5) * 0.06 * amp;
    this.body.rotation.x = 0.04 + Math.sin(this.animTime * 1.2) * 0.025;
    this.head.rotation.y = Math.sin(this.animTime * 0.65) * 0.22;
    this.head.rotation.z = Math.sin(this.animTime * 1.3) * 0.05;
    this.wake.material.opacity = 0.1 + (moving ? 0.18 : 0.06) + Math.sin(this.animTime * 2.4) * 0.03;
    const wakeScale = 0.9 + Math.sin(this.animTime * 1.8) * 0.08 + (moving ? 0.16 : 0);
    this.wake.scale.set(wakeScale, 1, wakeScale);
  }

  beginGrab(player) {
    if (this.state === 'catch' || this.state === 'dying' || this.state === 'dead') return;
    this.state = 'catch';
    this.grabTimer = 1.25;
    this.speed = 0;
    this.grabbed = true;
    this.audio?.halfZombieGrowl?.(this.position.x, this.position.z, 1.4);
    this.onGrabStart?.();
    player.addShake?.(0.22);
    this.effects?.splash(new THREE.Vector3(this.position.x, this.maze.waterY, this.position.z), 0.55);
  }

  animateCatch(dt, player) {
    this.yaw = dampAngle(this.yaw, Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z), 8, dt);
    this.root.rotation.y = this.yaw;
    this.root.position.x = this.position.x;
    this.root.position.z = this.position.z;
    this.root.position.y = this.maze.waterY - 0.03;
    const t = 1 - clamp(this.grabTimer / 1.25, 0, 1);
    this.leftArm.shoulder.rotation.x = damp(this.leftArm.shoulder.rotation.x, -1.4 * Math.sin(t * Math.PI), 10, dt);
    this.rightArm.shoulder.rotation.x = damp(this.rightArm.shoulder.rotation.x, -1.5 * Math.sin(t * Math.PI), 10, dt);
    this.head.rotation.x = -0.2 * Math.sin(t * Math.PI);
    this.eyeMaterial.color.setRGB(1, 0.3, 0.08);
    this.wake.material.opacity = 0.5;
  }

  animateDeath(dt) {
    const progress = clamp(1 - this.deathTimer / 4.2, 0, 1);
    this.root.position.x = this.position.x;
    this.root.position.z = this.position.z;
    const flail = Math.sin(this.animTime * (8 + progress * 8)) * (1 - progress) * 0.16;
    this.root.rotation.z = flail;
    this.root.position.y = damp(this.root.position.y, this.maze.waterY - 0.03 - progress * 0.65, 2.2, dt);
    this.leftArm.shoulder.rotation.x = -1.1 + flail * 4;
    this.rightArm.shoulder.rotation.x = -1.1 - flail * 4;
    this.leftArm.shoulder.rotation.z = -0.8;
    this.rightArm.shoulder.rotation.z = 0.8;
    this.head.rotation.x = -0.3 + flail;
    this.body.rotation.z = flail * 0.3;
    this.eyeMaterial.color.setRGB(1, 0.5 - progress * 0.45, 0.08);
    this.wake.material.opacity = (1 - progress) * 0.45;
    this.deathTimerAccumulator = (this.deathTimerAccumulator || 0) - dt;
    if (this.deathTimerAccumulator <= 0) {
      this.deathTimerAccumulator = 0.3;
      this.effects?.spawnParticles(new THREE.Vector3(this.position.x, this.maze.waterY, this.position.z), {
        count: 4,
        color: 0x9fffe7,
        speed: 0.45,
        spread: 0.3,
        gravity: -0.2,
        size: 0.06,
        life: 1.0,
        additive: true,
        upward: 1,
      });
      this.audio?.halfZombiePaddle?.(this.position.x, this.position.z, 7);
    }
    if (progress > 0.2) {
      this.audio?.halfZombiePaddle?.(this.position.x, this.position.z, 7);
    }
  }

}
