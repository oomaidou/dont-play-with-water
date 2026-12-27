import * as THREE from 'three';
import {
  clamp, damp, dampAngle, lerp,
} from './utils.js';
import {
  EYE_HEIGHT, GROUND_Y, PLATFORM_TOP, PLAYER_HEIGHT, PLAYER_RADIUS,
  POOL_FLOOR, POOL_HALF_L, POOL_HALF_W, START_POSITION, WATER_LEVEL,
} from './config.js';

const WALK_SPEED = 3.8;
const SPRINT_SPEED = 6.15;
const WATER_SPEED = 1.55;
const JUMP_SPEED = 6.9;
const GRAVITY = 18.0;
const AIR_CONTROL = 5.2;
const GROUND_ACCEL = 17;
const LANDING_MARGIN = 0.2;

function makeArm(material, skinMaterial, cuffMaterial) {
  const group = new THREE.Group();
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.062, 0.31, 7), material);
  upper.rotation.z = Math.PI / 2;
  upper.rotation.x = -0.25;
  upper.position.set(0.12, 0.02, 0.03);
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.27, 7), skinMaterial);
  lower.rotation.z = Math.PI / 2;
  lower.rotation.x = -0.35;
  lower.position.set(0.37, 0.02, -0.03);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.055, 7), cuffMaterial);
  cuff.rotation.z = Math.PI / 2;
  cuff.position.set(0.27, 0.02, 0);
  const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 1), skinMaterial);
  hand.scale.set(1.2, 0.72, 0.75);
  hand.position.set(0.55, 0.01, -0.09);
  group.add(upper, cuff, lower, hand);
  return { group, hand };
}

export class Player {
  constructor(camera, world, audio, scene, callbacks = {}) {
    this.camera = camera;
    this.world = world;
    this.audio = audio;
    this.scene = scene;
    this.callbacks = callbacks;
    this.position = new THREE.Vector3(START_POSITION.x, GROUND_Y, START_POSITION.z);
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.055;
    this.roll = 0;
    this.onGround = true;
    this.inWater = false;
    this.support = 'deck';
    this.supportPlatform = null;
    this.currentPlatformIndex = -1;
    this.wasInWater = false;
    this.fallStartY = GROUND_Y;
    this.jumpBuffer = 0;
    this.coyote = 0.1;
    this.stepPhase = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.landKick = 0;
    this.splashKick = 0;
    this.shake = 0;
    this.shakeTime = 0;
    this.fov = 72;
    this.enabled = false;
    this.sensitivity = 0.0021;
    this.stoneCount = 0;
    this.charging = false;
    this.charge = 0;
    this.throwAnim = 0;
    this.pickupAnim = 0;
    this.flashlightOn = true;
    this.deathLook = null;
    this.mantleCooldown = 0;
    this.waterEntrySpeed = 0;
    this._supportAtFrameStart = null;
    this._prevY = this.position.y;
    this._lastWaterPrompt = 0;
    this.tmp = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.buildViewModel();
    this.attachCamera();
    this.reset();
  }

  buildViewModel() {
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x5a655c, roughness: 0.92, metalness: 0.01 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x9b9b84, roughness: 0.86, metalness: 0.01 });
    const cuff = new THREE.MeshStandardMaterial({ color: 0x2b3430, roughness: 0.8, metalness: 0.12 });
    this.viewModel = new THREE.Group();
    this.viewModel.name = 'view-model';
    const left = makeArm(sleeve, skin, cuff);
    left.group.scale.set(-0.7, 0.7, 0.7);
    left.group.position.set(-0.46, -0.51, -0.82);
    left.group.rotation.set(-0.15, -0.1, -0.18);
    const right = makeArm(sleeve, skin, cuff);
    right.group.scale.setScalar(0.7);
    right.group.position.set(0.41, -0.47, -0.8);
    right.group.rotation.set(-0.16, 0.08, 0.2);
    this.leftArm = left.group;
    this.rightArm = right.group;
    this.rightHand = right.hand;
    this.leftHand = left.hand;

    this.heldStone = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.105, 1),
      new THREE.MeshStandardMaterial({ color: 0x7b807b, roughness: 0.95, flatShading: true }),
    );
    this.heldStone.scale.set(1.1, 0.8, 1.2);
    this.heldStone.position.set(0.55, 0.055, -0.12);
    this.rightArm.add(this.heldStone);

    // Small warm fill light keeps the first-person arms readable in the dark.
    this.viewLight = new THREE.PointLight(0xffbd83, 0.55, 2.4, 2.0);
    this.viewLight.position.set(0.15, -0.1, -0.3);
    this.viewModel.add(this.leftArm, this.rightArm);
    this.camera.add(this.viewModel);
    this.camera.add(this.viewLight);

    this.flashlight = new THREE.SpotLight(0xffe4ba, 20, 42, 0.42, 0.65, 1.35);
    this.flashlight.position.set(0.17, -0.05, 0);
    this.flashlight.target.position.set(0.03, -0.12, -10);
    this.flashlight.castShadow = false;
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlight.target);
  }

  attachCamera() {
    this.camera.rotation.order = 'YXZ';
    this.camera.position.copy(this.position).add(new THREE.Vector3(0, EYE_HEIGHT, 0));
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  reset(options = {}) {
    this.position.set(START_POSITION.x, GROUND_Y, START_POSITION.z);
    this.velocity.set(0, 0, 0);
    this.yaw = options.yaw ?? 0;
    this.pitch = options.pitch ?? -0.07;
    this.roll = 0;
    this.onGround = true;
    this.inWater = false;
    this.support = 'deck';
    this.supportPlatform = null;
    this.currentPlatformIndex = -1;
    this.wasInWater = false;
    this.fallStartY = this.position.y;
    this.jumpBuffer = 0;
    this.coyote = 0.1;
    this.stepPhase = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.landKick = 0;
    this.splashKick = 0;
    this.shake = 0;
    this.stoneCount = 0;
    this.charging = false;
    this.charge = 0;
    this.throwAnim = 0;
    this.pickupAnim = 0;
    this.deathLook = null;
    this.mantleCooldown = 0;
    this._prevY = this.position.y;
    this.viewModel.visible = false;
    this.flashlight.visible = this.flashlightOn;
    this.updateStoneVisual();
    this.snapCamera(0);
  }

  snapCamera(dt = 0) {
    this.camera.position.set(this.position.x, this.position.y + EYE_HEIGHT, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    // The hands are intentionally hidden: the clean first-person frame reads better
    // against the white tiled route, and the stone HUD communicates the held item.
    this.viewModel.visible = false;
    this.flashlight.visible = enabled && this.flashlightOn;
  }

  handleMouseMovement(dx, dy) {
    if (!this.enabled) return;
    this.yaw -= dx * this.sensitivity;
    this.pitch -= dy * this.sensitivity;
    this.pitch = clamp(this.pitch, -1.36, 1.16);
  }

  isInsidePool(x = this.position.x, z = this.position.z) {
    return Math.abs(x) < POOL_HALF_W && Math.abs(z) < POOL_HALF_L;
  }

  platformContains(platform, x, z, margin = LANDING_MARGIN) {
    return Math.abs(x - platform.x) <= platform.width / 2 + margin
      && Math.abs(z - platform.z) <= platform.depth / 2 + margin;
  }

  getPlatformUnder(x = this.position.x, z = this.position.z, y = this.position.y, margin = LANDING_MARGIN) {
    let best = null;
    for (let i = 0; i < this.world.platforms.length; i += 1) {
      const platform = this.world.platforms[i];
      if (!this.platformContains(platform, x, z, margin)) continue;
      if (y < platform.top - 0.12) continue;
      if (!best || platform.top > best.top) best = platform;
    }
    return best;
  }

  getClosestPlatformForMantle(radius = 2.4) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.world.platforms.length; i += 1) {
      const platform = this.world.platforms[i];
      const dx = Math.max(Math.abs(this.position.x - platform.x) - platform.width / 2, 0);
      const dz = Math.max(Math.abs(this.position.z - platform.z) - platform.depth / 2, 0);
      const dist = Math.hypot(dx, dz);
      if (dist < radius && dist < bestDist) {
        best = platform;
        bestDist = dist;
      }
    }
    return { platform: best, distance: bestDist };
  }

  getPoolEdgeMantle(radius = 1.25) {
    const x = this.position.x;
    const z = this.position.z;
    if (!this.isInsidePool(x, z)) return null;
    const candidates = [
      { edge: 'west', dist: x + POOL_HALF_W, targetX: -POOL_HALF_W - 0.8, targetZ: z },
      { edge: 'east', dist: POOL_HALF_W - x, targetX: POOL_HALF_W + 0.8, targetZ: z },
      { edge: 'north', dist: z + POOL_HALF_L, targetX: x, targetZ: -POOL_HALF_L - 0.8 },
      { edge: 'south', dist: POOL_HALF_L - z, targetX: x, targetZ: POOL_HALF_L + 0.8 },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    if (candidates[0].dist > radius) return null;
    return candidates[0];
  }

  getMantlePrompt() {
    if (!this.inWater || this.onGround === false) return null;
    const platform = this.getClosestPlatformForMantle(2.65);
    if (platform.platform) {
      return {
        type: 'platform',
        label: '爬上平台',
        sub: 'Space',
        target: platform.platform,
      };
    }
    const edge = this.getPoolEdgeMantle(1.6);
    if (edge) return { type: 'edge', label: '爬上岸', sub: 'Space', target: edge };
    return null;
  }

  tryMantle() {
    if (!this.inWater || this.mantleCooldown > 0) return false;
    const closest = this.getClosestPlatformForMantle(2.8);
    if (closest.platform) {
      const p = closest.platform;
      const newX = clamp(this.position.x, p.x - p.width / 2 + 0.48, p.x + p.width / 2 - 0.48);
      const newZ = clamp(this.position.z, p.z - p.depth / 2 + 0.48, p.z + p.depth / 2 - 0.48);
      this.position.set(newX, p.top, newZ);
      this.velocity.set(0, 0, 0);
      this.inWater = false;
      this.onGround = true;
      this.support = 'platform';
      this.supportPlatform = p;
      this.currentPlatformIndex = p.index;
      this.mantleCooldown = 0.5;
      this.jumpBuffer = 0;
      this.landKick = 0.09;
      this.splashKick = 0.15;
      this.callbacks.onClimb?.('platform', p);
      this.audio?.splash(0.35);
      return true;
    }
    const edge = this.getPoolEdgeMantle(1.9);
    if (edge) {
      this.position.set(edge.targetX, GROUND_Y, edge.targetZ);
      this.velocity.set(0, 0, 0);
      this.inWater = false;
      this.onGround = true;
      this.support = 'deck';
      this.supportPlatform = null;
      this.currentPlatformIndex = -1;
      this.mantleCooldown = 0.5;
      this.jumpBuffer = 0;
      this.landKick = 0.09;
      this.splashKick = 0.15;
      this.callbacks.onClimb?.('edge', edge);
      this.audio?.splash(0.35);
      return true;
    }
    return false;
  }

  updateStoneVisual() {
    if (!this.heldStone) return;
    this.viewModel.visible = false;
    this.heldStone.visible = this.stoneCount > 0 && !this.charging && this.throwAnim <= 0.01;
  }

  setStoneCount(count) {
    this.stoneCount = count;
    this.updateStoneVisual();
  }

  setCharging(charging, charge = 0) {
    this.charging = charging;
    this.charge = charge;
    if (this.heldStone) {
      this.heldStone.visible = this.stoneCount > 0 && !this.throwAnim;
      const scale = 1 + charge * 0.28;
      this.heldStone.scale.set(1.1 * scale, 0.8 * scale, 1.2 * scale);
    }
  }

  playThrow() {
    this.throwAnim = 0.36;
    this.charging = false;
    if (this.heldStone) this.heldStone.visible = false;
  }

  playPickup() {
    this.pickupAnim = 0.35;
    this.updateStoneVisual();
  }

  addShake(amount = 0.2) {
    this.shake = Math.max(this.shake, amount);
    this.shakeTime = 0;
  }

  facePoint(point, amount = 1) {
    const dx = point.x - this.position.x;
    const dz = point.z - this.position.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const eyeY = this.position.y + EYE_HEIGHT;
    const targetPitch = Math.atan2(point.y - eyeY, Math.hypot(dx, dz));
    this.yaw = dampAngle(this.yaw, targetYaw, amount * 8, 0.016);
    this.pitch = damp(this.pitch, targetPitch, amount * 8, 0.016);
  }

  update(dt, input, options = {}) {
    const enabled = this.enabled;
    this.mantleCooldown = Math.max(0, this.mantleCooldown - dt);
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = Math.max(0, this.coyote - dt);
    this.throwAnim = Math.max(0, this.throwAnim - dt);
    this.pickupAnim = Math.max(0, this.pickupAnim - dt);
    this.landKick = damp(this.landKick, 0, 10, dt);
    this.splashKick = damp(this.splashKick, 0, 7, dt);

    if (!enabled) {
      this.updateCamera(dt, { speed: 0, moving: false });
      return;
    }

    const moveForward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const moveRight = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const moveLength = Math.hypot(moveForward, moveRight);
    const normalizedForward = moveLength > 1 ? moveForward / moveLength : moveForward;
    const normalizedRight = moveLength > 1 ? moveRight / moveLength : moveRight;
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    let desiredX = forwardX * normalizedForward + rightX * normalizedRight;
    let desiredZ = forwardZ * normalizedForward + rightZ * normalizedRight;
    const desiredLength = Math.hypot(desiredX, desiredZ);
    if (desiredLength > 1) {
      desiredX /= desiredLength;
      desiredZ /= desiredLength;
    }
    const sprinting = enabled && input.sprint && !this.inWater && moveLength > 0;
    let targetSpeed = this.inWater ? WATER_SPEED : (sprinting ? SPRINT_SPEED : WALK_SPEED);
    if (options.slow) targetSpeed *= 0.55;
    const targetVx = desiredX * targetSpeed;
    const targetVz = desiredZ * targetSpeed;
    let accel = GROUND_ACCEL;
    if (!this.onGround) accel = AIR_CONTROL;
    if (this.inWater) accel = 4.4;
    if (moveLength < 0.01) accel *= 1.5;
    this.velocity.x = damp(this.velocity.x, targetVx, accel, dt);
    this.velocity.z = damp(this.velocity.z, targetVz, accel, dt);
    if (this.inWater) {
      this.velocity.x *= Math.exp(-1.3 * dt);
      this.velocity.z *= Math.exp(-1.3 * dt);
    }

    if (input.jumpPressed) {
      this.jumpBuffer = 0.14;
      if (this.inWater) {
        if (!this.tryMantle()) {
          this.splashKick = Math.max(this.splashKick, 0.05);
          this.audio?.waterStep(1);
          this.callbacks.onWaterKick?.();
        }
      }
    }

    if (this.jumpBuffer > 0 && !this.inWater && (this.onGround || this.coyote > 0)) {
      this.velocity.y = JUMP_SPEED;
      this.onGround = false;
      this.support = 'air';
      this.supportPlatform = null;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.audio?.jump();
      this.callbacks.onJump?.();
    }

    this._prevY = this.position.y;
    const oldX = this.position.x;
    const oldZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.clampToWorld();
    const horizontalMoved = Math.hypot(this.position.x - oldX, this.position.z - oldZ);

    const overPool = this.isInsidePool(this.position.x, this.position.z);
    let nextSupport = null;
    let nextGround = false;
    let nextSurface = 'air';
    let nextPlatform = null;

    if (this.onGround && !this.inWater) {
      if (this.support === 'platform' && this.supportPlatform
        && this.platformContains(this.supportPlatform, this.position.x, this.position.z, LANDING_MARGIN + 0.06)) {
        nextSupport = this.supportPlatform;
        nextGround = true;
        nextSurface = 'platform';
        nextPlatform = this.supportPlatform;
      } else if (this.support === 'deck' && !overPool) {
        nextGround = true;
        nextSurface = 'deck';
      }
    }

    if (this.onGround && nextGround) {
      this.velocity.y = 0;
      this.position.y = nextPlatform ? nextPlatform.top : GROUND_Y;
    } else {
      if (this.onGround) {
        this.onGround = false;
        this.coyote = 0.12;
      }
      this.velocity.y -= GRAVITY * (this.inWater ? 0.34 : 1) * dt;
      this.velocity.y = Math.max(this.velocity.y, this.inWater ? -5.5 : -26);
      this.position.y += this.velocity.y * dt;
      this.fallStartY = Math.max(this.fallStartY, this._prevY);
      // Landing on a platform while descending.
      if (this.velocity.y <= 0) {
        const platform = this.getPlatformUnder(this.position.x, this.position.z, this._prevY + 0.05, LANDING_MARGIN);
        if (platform) {
          const top = platform.top;
          if (this._prevY >= top - 0.08 && this.position.y <= top) {
            this.position.y = top;
            const landingImpact = Math.max(0, -this.velocity.y);
            this.velocity.y = 0;
            this.onGround = true;
            this.coyote = 0.1;
            nextSupport = platform;
            nextGround = true;
            nextSurface = 'platform';
            nextPlatform = platform;
            this.onGroundLand(nextSurface, landingImpact);
          }
        }
      }
      // Floor of the pool or the surrounding ground.
      if (!nextGround) {
        if (overPool) {
          if (this.position.y <= WATER_LEVEL && !this.inWater) {
            this.enterWater();
          }
          if (this.position.y <= POOL_FLOOR) {
            this.position.y = POOL_FLOOR;
            this.velocity.y = 0;
            this.onGround = true;
            this.coyote = 0;
            nextGround = true;
            nextSurface = 'water';
            this.waterEntrySpeed = Math.abs(this.velocity.y);
            if (!this.wasInWater) this.enterWater();
          }
        } else if (this.position.y <= GROUND_Y) {
          this.position.y = GROUND_Y;
          this.velocity.y = 0;
          this.onGround = true;
          this.coyote = 0;
          nextSupport = 'deck';
          nextGround = true;
          nextSurface = 'deck';
        }
      }
    }

    if (nextGround) {
      this.support = nextSurface === 'platform' ? 'platform' : nextSurface === 'water' ? 'poolFloor' : 'deck';
      this.supportPlatform = nextPlatform;
      if (this.support === 'platform') {
        this.currentPlatformIndex = nextPlatform.index;
      } else if (!this.inWater) {
        this.currentPlatformIndex = -1;
      }
    } else if (!this.onGround) {
      this.support = this.inWater ? 'water' : 'air';
      this.supportPlatform = null;
    }

    if (this.inWater && !overPool) {
      // Safety: never remain in water mode after mantling onto dry land.
      this.inWater = false;
      this.wasInWater = false;
    }
    this.wasInWater = this.inWater;

    const moving = Math.hypot(this.velocity.x, this.velocity.z) > 0.25 && this.onGround;
    if (this.onGround) {
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      this.stepPhase += speed * dt * (this.inWater ? 1.35 : 1);
      const stepDistance = this.inWater ? 1.05 : (sprinting ? 2.25 : 1.75);
      if (moving && this.stepPhase >= stepDistance) {
        this.stepPhase = 0;
        this.audio?.footstep(this.inWater ? 'water' : this.support === 'platform' ? 'platform' : 'concrete', sprinting);
        this.callbacks.onStep?.(this.support, sprinting);
      }
    }

    if (this.onGround && this.inWater) {
      this.position.y = POOL_FLOOR;
    }

    this.updateCamera(dt, { speed: Math.hypot(this.velocity.x, this.velocity.z), moving: horizontalMoved > 0.0001 });
    this.updateViewModel(dt, { sprinting, moving, speed: Math.hypot(this.velocity.x, this.velocity.z) });
  }

  enterWater() {
    this.inWater = true;
    this.wasInWater = true;
    this.onGround = false;
    this.support = 'water';
    this.supportPlatform = null;
    this.currentPlatformIndex = -1;
    this.velocity.y = Math.min(this.velocity.y, -1.4);
    this.splashKick = 0.24;
    const power = clamp(Math.abs(this.velocity.y) / 8 + 0.3, 0.35, 1.2);
    this.audio?.splash(power);
    this.addShake(0.12 + power * 0.08);
    this.callbacks.onSplash?.(power);
  }

  onGroundLand(surface, impact = 0) {
    this.landKick = Math.min(0.22, 0.035 + impact * 0.012);
    this.audio?.land(surface);
    this.callbacks.onLand?.(surface, impact);
  }

  clampToWorld() {
    const limit = 490;
    this.position.x = clamp(this.position.x, -limit, limit);
    this.position.z = clamp(this.position.z, -limit, limit);
    // Keep the player out of the sealed pump house wall. The door itself is interaction-only.
    if (this.position.z < -56.35 && this.position.x > -11.9 && this.position.x < 11.9) {
      this.position.z = -56.35;
      this.velocity.z = Math.max(0, this.velocity.z);
    }
    // Water is not an exit: the tiled walls are too sheer to walk through.
    const inSubmergedWater = this.inWater || this.position.y < WATER_LEVEL - 0.02;
    if (inSubmergedWater) {
      const margin = 0.26;
      this.position.x = clamp(this.position.x, -POOL_HALF_W + margin, POOL_HALF_W - margin);
      this.position.z = clamp(this.position.z, -POOL_HALF_L + margin, POOL_HALF_L - margin);
    }
  }

  updateCamera(dt, { speed = 0, moving = false } = {}) {
    const grounded = this.onGround;
    const sprintFactor = speed > WALK_SPEED + 0.4 ? 1.2 : 1;
    this.bobPhase += dt * (grounded ? speed * (this.inWater ? 1.4 : 1.9) : 3.2);
    const bobTarget = grounded && moving ? (this.inWater ? 0.025 : 0.028) * sprintFactor : 0;
    this.bobAmount = damp(this.bobAmount, bobTarget, 8, dt);
    const bobY = Math.sin(this.bobPhase * 2) * this.bobAmount;
    const bobX = Math.cos(this.bobPhase) * this.bobAmount * 0.65;
    const breathe = Math.sin(performance.now() * 0.0017) * 0.008;
    const waterBob = this.inWater && this.onGround ? Math.sin(performance.now() * 0.0024) * 0.018 : 0;
    this.shake = damp(this.shake, 0, this.shakeTime > 0.12 ? 4.4 : 8, dt);
    this.shakeTime += dt;
    const shakeX = (Math.random() - 0.5) * this.shake;
    const shakeY = (Math.random() - 0.5) * this.shake * 0.7;
    const eyeY = EYE_HEIGHT + bobY + breathe + waterBob - this.landKick - this.splashKick * 0.36;
    const eyeX = bobX + shakeX;
    const eyeZ = shakeY * 0.15;
    this.camera.position.set(this.position.x + eyeX, this.position.y + eyeY, this.position.z + eyeZ);
    this.roll = damp(this.roll, -bobX * 0.55 + (Math.random() - 0.5) * this.shake * 0.3, 8, dt);
    this.camera.rotation.set(this.pitch, this.yaw, this.roll);
    const targetFov = speed > WALK_SPEED + 0.4 ? 76 : 72;
    this.fov = damp(this.fov, targetFov, 4, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.audio?.setListener(this.position.x, this.position.z, this.yaw);
  }

  updateViewModel(dt, { moving, speed }) {
    if (!this.viewModel.visible) return;
    const walk = this.bobPhase;
    const swing = this.onGround && moving ? Math.sin(walk) * (this.inWater ? 0.012 : 0.022) : 0;
    this.leftArm.position.y = -0.51 + swing - this.landKick * 0.35;
    this.rightArm.position.y = -0.47 - swing - this.landKick * 0.35;
    this.leftArm.rotation.x = -0.15 + Math.sin(walk + 1.2) * 0.035 - this.landKick * 0.28;
    this.rightArm.rotation.x = -0.16 - Math.sin(walk + 1.2) * 0.035 - this.landKick * 0.28;
    if (this.throwAnim > 0) {
      const t = 1 - this.throwAnim / 0.36;
      const arc = Math.sin(clamp(t, 0, 1) * Math.PI);
      this.rightArm.rotation.x = -0.16 - arc * 0.95;
      this.rightArm.rotation.z = 0.2 - arc * 0.45;
      this.rightArm.position.z = -0.8 - arc * 0.14;
    } else if (this.charging) {
      this.rightArm.rotation.x = -0.16 + this.charge * 0.4;
      this.rightArm.rotation.z = 0.2 + this.charge * 0.15;
      this.rightArm.position.z = -0.8 + this.charge * 0.05;
    } else {
      this.rightArm.rotation.z = damp(this.rightArm.rotation.z, 0.2, 12, dt);
      this.rightArm.position.z = damp(this.rightArm.position.z, -0.8, 12, dt);
    }
    if (this.pickupAnim > 0) {
      const t = 1 - this.pickupAnim / 0.35;
      this.leftArm.position.y = -0.51 + Math.sin(t * Math.PI) * 0.08;
      this.leftArm.rotation.x = -0.15 - Math.sin(t * Math.PI) * 0.35;
    }
    if (this.heldStone) {
      this.heldStone.position.x = 0.55;
      this.heldStone.rotation.x += dt * 0.2;
      this.heldStone.visible = this.stoneCount > 0 && this.throwAnim <= 0.01;
    }
  }


  resetForMaze(spawn, floorY) {
    this.position.set(spawn.x, floorY, spawn.z);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw ?? Math.PI;
    this.pitch = -0.035;
    this.roll = 0;
    this.onGround = true;
    this.inWater = true;
    this.support = 'maze';
    this.supportPlatform = null;
    this.currentPlatformIndex = -1;
    this.wasInWater = true;
    this.stepPhase = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.landKick = 0;
    this.splashKick = 0;
    this.shake = 0;
    this.stoneCount = 0;
    this.charging = false;
    this.charge = 0;
    this.throwAnim = 0;
    this.pickupAnim = 0;
    this.jumpBuffer = 0;
    this.mantleCooldown = 0;
    this.viewModel.visible = false;
    this.flashlight.visible = this.flashlightOn;
    this.fov = 72;
    this._prevY = this.position.y;
    this.updateStoneVisual();
    this.snapCamera(0);
  }

  updateMaze(dt, input, maze) {
    const safeDt = Math.min(dt, 0.05);
    this.throwAnim = Math.max(0, this.throwAnim - safeDt);
    this.pickupAnim = Math.max(0, this.pickupAnim - safeDt);
    this.landKick = damp(this.landKick, 0, 10, safeDt);
    this.splashKick = damp(this.splashKick, 0, 7, safeDt);
    if (!this.enabled) {
      this.updateCamera(safeDt, { speed: 0, moving: false });
      return { speed: 0, moving: false, stepped: false };
    }
    const moveForward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const moveRight = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const length = Math.hypot(moveForward, moveRight);
    const normalizedForward = length > 1 ? moveForward / length : moveForward;
    const normalizedRight = length > 1 ? moveRight / length : moveRight;
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    let desiredX = forwardX * normalizedForward + rightX * normalizedRight;
    let desiredZ = forwardZ * normalizedForward + rightZ * normalizedRight;
    const desiredLength = Math.hypot(desiredX, desiredZ);
    if (desiredLength > 1) {
      desiredX /= desiredLength;
      desiredZ /= desiredLength;
    }
    const depthRatio = clamp(maze.currentDepth / maze.initialDepth, 0, 1);
    this.inWater = depthRatio > 0.035;
    const baseSpeed = 3.05 - 1.0 * depthRatio;
    const sprinting = input.sprint && length > 0;
    const targetSpeed = sprinting ? baseSpeed * 1.62 : baseSpeed;
    const targetVx = desiredX * targetSpeed;
    const targetVz = desiredZ * targetSpeed;
    const accel = length > 0 ? 11 : 15;
    this.velocity.x = damp(this.velocity.x, targetVx, accel, safeDt);
    this.velocity.z = damp(this.velocity.z, targetVz, accel, safeDt);
    const prevX = this.position.x;
    const prevZ = this.position.z;
    const nextX = prevX + this.velocity.x * safeDt;
    const nextZ = prevZ + this.velocity.z * safeDt;
    const resolved = maze.resolveMovement(prevX, prevZ, nextX, nextZ, PLAYER_RADIUS);
    if (Math.abs(resolved.x - nextX) > 0.0001) this.velocity.x *= 0.18;
    if (Math.abs(resolved.z - nextZ) > 0.0001) this.velocity.z *= 0.18;
    this.position.x = resolved.x;
    this.position.z = resolved.z;
    this.position.y = maze.floorY;
    this.onGround = true;
    this.velocity.y = 0;
    this.support = 'maze';
    this.supportPlatform = null;
    this.currentPlatformIndex = -1;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const moving = speed > 0.12;
    if (moving) {
      this.stepPhase += speed * safeDt;
      const stride = sprinting ? 2.35 : 1.75;
      if (this.stepPhase >= stride) {
        this.stepPhase = 0;
        this.audio?.footstep(this.inWater ? 'water' : 'concrete', sprinting);
        this.callbacks.onMazeStep?.({ x: this.position.x, z: this.position.z, sprinting, depthRatio, speed });
      }
    }
    this.updateCamera(safeDt, { speed, moving });
    this.updateViewModel(safeDt, { moving, speed });
    return { speed, moving, stepped: false };
  }

  toggleFlashlight() {
    this.flashlightOn = !this.flashlightOn;
    this.flashlight.visible = this.enabled && this.flashlightOn;
    return this.flashlightOn;
  }

  getAimPoint(distance = 50) {
    const direction = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    return this.camera.position.clone().add(direction.multiplyScalar(distance));
  }

  getForward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  getSurface() {
    if (this.inWater) return 'water';
    return this.support === 'platform' ? 'platform' : 'ground';
  }
}
