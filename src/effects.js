import * as THREE from 'three';
import { makeGlowTexture } from './textures.js';
import { clamp } from './utils.js';

let sharedDropTexture = null;
let sharedGlowTexture = null;

function getDropTexture() {
  if (!sharedDropTexture) sharedDropTexture = makeGlowTexture(64, 'rgba(215,255,250,1)', 'rgba(95,220,220,0)');
  return sharedDropTexture;
}

function getGlowTexture() {
  if (!sharedGlowTexture) sharedGlowTexture = makeGlowTexture(128, 'rgba(255,230,175,1)', 'rgba(255,155,55,0)');
  return sharedGlowTexture;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.bursts = [];
    this.rings = [];
    this.sprites = [];
    this.temp = new THREE.Vector3();
  }

  spawnParticles(position, {
    count = 24,
    color = 0xbfe8df,
    color2 = null,
    speed = 3,
    spread = 0.4,
    gravity = 9,
    size = 0.08,
    life = 0.8,
    additive = false,
    upward = 1,
    direction = null,
  } = {}) {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const base = new THREE.Color(color);
    const alt = color2 ? new THREE.Color(color2) : null;
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = position.x + (Math.random() - 0.5) * spread;
      positions[i * 3 + 1] = position.y + (Math.random() - 0.5) * spread * 0.35;
      positions[i * 3 + 2] = position.z + (Math.random() - 0.5) * spread;
      let vx = (Math.random() - 0.5) * speed;
      let vy = Math.random() * speed * 0.9 * upward + speed * 0.18;
      let vz = (Math.random() - 0.5) * speed;
      if (direction) {
        vx = direction.x * speed * (0.5 + Math.random() * 0.9) + vx * 0.3;
        vy = direction.y * speed * (0.5 + Math.random() * 0.9) + vy * 0.3;
        vz = direction.z * speed * (0.5 + Math.random() * 0.9) + vz * 0.3;
      }
      velocities[i * 3] = vx;
      velocities[i * 3 + 1] = vy;
      velocities[i * 3 + 2] = vz;
      const c = alt && Math.random() < 0.4 ? alt : base;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size,
      map: getDropTexture(),
      vertexColors: true,
      transparent: true,
      opacity: additive ? 0.92 : 0.8,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      alphaTest: 0.01,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 4;
    this.scene.add(points);
    this.bursts.push({
      points, positions, velocities, count, life, maxLife: life, gravity, baseOpacity: material.opacity,
    });
  }

  splash(position, power = 1, tint = 0xbcefe9) {
    const p = new THREE.Vector3(position.x, Math.max(position.y, -0.16), position.z);
    this.spawnParticles(p, {
      count: Math.round(22 + power * 22),
      color: tint,
      color2: 0x7fd9db,
      speed: 2.4 + power * 2.4,
      spread: 0.55 + power * 0.5,
      gravity: 11,
      size: 0.07 + power * 0.02,
      life: 0.72 + power * 0.3,
      additive: false,
      upward: 1.1,
    });
    this.spawnParticles(p, {
      count: Math.round(12 + power * 12),
      color: 0x8bb7ad,
      speed: 0.9 + power * 0.6,
      spread: 1.0,
      gravity: 0.6,
      size: 0.16,
      life: 1.15,
      additive: true,
      upward: 0.25,
    });
    this.ripple(p, 0.4 + power * 0.35, 1.8 + power * 1.2);
  }

  ripple(position, startScale = 0.5, maxScale = 2.4, color = 0xa6fff2) {
    const geometry = new THREE.RingGeometry(0.86, 1, 48);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x, position.y + 0.006, position.z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.rings.push({ mesh, life: 1.5, maxLife: 1.5, startScale, maxScale });
  }

  dust(position, color = 0x827d68, count = 16, speed = 1.6) {
    this.spawnParticles(position, {
      count,
      color,
      color2: 0x3e443b,
      speed,
      spread: 0.3,
      gravity: 4,
      size: 0.055,
      life: 0.65,
      additive: false,
      upward: 0.45,
    });
  }

  stoneImpact(position, inWater = false, power = 1) {
    if (inWater) {
      this.splash(position, 0.35 * power, 0x92d5d6);
    } else {
      this.dust(position, 0x8f8a79, 12, 1.8);
      this.spawnParticles(position, {
        count: 5,
        color: 0xd7d4a6,
        speed: 2.6,
        spread: 0.15,
        gravity: 12,
        size: 0.045,
        life: 0.42,
        additive: true,
        upward: 1.1,
      });
    }
  }

  sparkle(position, color = 0xffc263, count = 16, speed = 1.3) {
    this.spawnParticles(position, {
      count,
      color,
      color2: 0xff7c24,
      speed,
      spread: 0.2,
      gravity: 0.5,
      size: 0.055,
      life: 0.9,
      additive: true,
      upward: 0.8,
    });
  }

  glowPulse(position, color = 0xffbe69, size = 1.8, life = 1.2, opacity = 0.7) {
    const material = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.setScalar(size);
    sprite.renderOrder = 5;
    this.scene.add(sprite);
    this.sprites.push({ sprite, life, maxLife: life, startSize: size, opacity });
  }

  update(dt) {
    for (let i = this.bursts.length - 1; i >= 0; i -= 1) {
      const burst = this.bursts[i];
      burst.life -= dt;
      const attr = burst.points.geometry.attributes.position;
      const t = clamp(burst.life / burst.maxLife, 0, 1);
      for (let j = 0; j < burst.count; j += 1) {
        const idx = j * 3;
        burst.velocities[idx + 1] -= burst.gravity * dt;
        burst.positions[idx] += burst.velocities[idx] * dt;
        burst.positions[idx + 1] += burst.velocities[idx + 1] * dt;
        burst.positions[idx + 2] += burst.velocities[idx + 2] * dt;
        if (burst.positions[idx + 1] < -1.8) burst.positions[idx + 1] = -1.8;
      }
      attr.needsUpdate = true;
      burst.points.material.opacity = burst.baseOpacity * Math.pow(t, 0.75);
      if (burst.life <= 0) {
        this.scene.remove(burst.points);
        burst.points.geometry.dispose();
        burst.points.material.dispose();
        this.bursts.splice(i, 1);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const ring = this.rings[i];
      ring.life -= dt;
      const t = 1 - clamp(ring.life / ring.maxLife, 0, 1);
      const scale = ring.startScale + (ring.maxScale - ring.startScale) * Math.sqrt(t);
      ring.mesh.scale.setScalar(scale);
      ring.mesh.material.opacity = 0.35 * (1 - t);
      if (ring.life <= 0) {
        this.scene.remove(ring.mesh);
        ring.mesh.geometry.dispose();
        ring.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }
    for (let i = this.sprites.length - 1; i >= 0; i -= 1) {
      const item = this.sprites[i];
      item.life -= dt;
      const t = clamp(item.life / item.maxLife, 0, 1);
      item.sprite.scale.setScalar(item.startSize * (1.6 - t * 0.6));
      item.sprite.material.opacity = item.opacity * t;
      if (item.life <= 0) {
        this.scene.remove(item.sprite);
        item.sprite.material.dispose();
        this.sprites.splice(i, 1);
      }
    }
  }

  clear() {
    for (const burst of this.bursts) {
      this.scene.remove(burst.points);
      burst.points.geometry.dispose();
      burst.points.material.dispose();
    }
    for (const ring of this.rings) {
      this.scene.remove(ring.mesh);
      ring.mesh.geometry.dispose();
      ring.mesh.material.dispose();
    }
    for (const item of this.sprites) {
      this.scene.remove(item.sprite);
      item.sprite.material.dispose();
    }
    this.bursts.length = 0;
    this.rings.length = 0;
    this.sprites.length = 0;
  }
}
