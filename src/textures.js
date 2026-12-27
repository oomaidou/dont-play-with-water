import * as THREE from 'three';
import { canvasTexture, makeCanvas, mulberry32 } from './utils.js';

function vary(base, random, amount = 10) {
  const v = (random() - 0.5) * amount;
  return `rgb(${Math.max(0, Math.min(255, base[0] + v))},${Math.max(0, Math.min(255, base[1] + v))},${Math.max(0, Math.min(255, base[2] + v))})`;
}

export function makeMosaicTexture({
  size = 512,
  tiles = 16,
  base = [223, 231, 222],
  grout = [122, 139, 132],
  stain = 'rgba(54, 88, 78, 0.13)',
  tint = null,
  seed = 2,
} = {}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(seed);
  ctx.fillStyle = `rgb(${grout[0]},${grout[1]},${grout[2]})`;
  ctx.fillRect(0, 0, size, size);
  const cell = size / tiles;
  const gap = Math.max(1.1, cell * 0.065);
  for (let y = 0; y < tiles; y += 1) {
    for (let x = 0; x < tiles; x += 1) {
      const shade = (random() - 0.5) * 15;
      const px = x * cell + gap * 0.55;
      const py = y * cell + gap * 0.55;
      const w = cell - gap;
      const h = cell - gap;
      const r = base[0] + shade + (tint ? tint[0] : 0);
      const g = base[1] + shade + (tint ? tint[1] : 0);
      const b = base[2] + shade + (tint ? tint[2] : 0);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(px, py, w, h);
      // Glazed highlight and tiny edge chips keep the mosaic from feeling flat.
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(px + 1, py + 1, w - 2, Math.max(1, h * 0.08));
      if (random() < 0.09) {
        ctx.fillStyle = 'rgba(40,58,52,0.18)';
        ctx.fillRect(px + w * random() * 0.7, py + h * random() * 0.7, w * 0.16, h * 0.16);
      }
    }
  }
  // Grime blooms and hairline grout cracks.
  for (let i = 0; i < 26; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = 12 + random() * 90;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, stain);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
  for (let i = 0; i < 8; i += 1) {
    ctx.beginPath();
    let x = random() * size;
    let y = random() * size;
    ctx.moveTo(x, y);
    for (let j = 0; j < 4; j += 1) {
      x += (random() - 0.5) * 26;
      y += 8 + random() * 20;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(67,84,76,0.25)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function makeConcreteTexture({ size = 512, seed = 8, base = '#77817a', wet = true } = {}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (random() - 0.5) * 19;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n * 0.9;
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < 80; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = 4 + random() * 50;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * (0.2 + random() * 0.5), random() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = wet ? `rgba(21, 40, 35, ${0.015 + random() * 0.06})` : `rgba(32,35,31,${0.02 + random() * 0.05})`;
    ctx.fill();
  }
  // Slab joints.
  ctx.strokeStyle = 'rgba(29,42,37,0.34)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo((size / 4) * i, 0);
    ctx.lineTo((size / 4) * i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, (size / 4) * i);
    ctx.lineTo(size, (size / 4) * i);
    ctx.stroke();
  }
  // Cracks.
  for (let i = 0; i < 7; i += 1) {
    ctx.beginPath();
    let x = random() * size;
    let y = random() * size;
    ctx.moveTo(x, y);
    for (let j = 0; j < 6; j += 1) {
      x += (random() - 0.5) * 34;
      y += 7 + random() * 22;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(20,30,27,0.3)';
    ctx.lineWidth = 1 + random() * 1.2;
    ctx.stroke();
  }
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function makeGroundTexture({ size = 1024, seed = 19 } = {}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(seed);
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, '#1b2117');
  gradient.addColorStop(0.45, '#25271c');
  gradient.addColorStop(1, '#131a14');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 520; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = 3 + random() * 52;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * (0.2 + random()), random() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = random() < 0.22
      ? `rgba(16, 29, 27, ${0.03 + random() * 0.08})`
      : `rgba(83, 79, 46, ${0.012 + random() * 0.045})`;
    ctx.fill();
  }
  // Scattered dry grass strokes.
  for (let i = 0; i < 600; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const height = 2 + random() * 8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (random() - 0.5) * 4, y - height);
    ctx.strokeStyle = random() < 0.5 ? 'rgba(111,107,65,0.28)' : 'rgba(53,66,41,0.42)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  // Wet, oily patches.
  for (let i = 0; i < 13; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 20 + random() * 110;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(20,38,38,0.28)');
    g.addColorStop(0.67, 'rgba(20,38,34,0.1)');
    g.addColorStop(1, 'rgba(20,38,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function makeMetalTexture({ size = 512, seed = 31, base = '#38433f' } = {}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 150; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 8 + random() * 65;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${88 + random() * 30},${48 + random() * 20},${24 + random() * 15},${0.04 + random() * 0.16})`;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(139,151,129,0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 90; i += 1) {
    const y = random() * size;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (random() - 0.5) * 6);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i += 1) {
    const x = random() * size;
    const r = 20 + random() * 70;
    const g = ctx.createRadialGradient(x, random() * size, 0, x, random() * size, r);
    g.addColorStop(0, 'rgba(80,36,16,0.28)');
    g.addColorStop(1, 'rgba(80,36,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = canvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makePumpkinTexture(size = 512) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(77);
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#8f3c13');
  grad.addColorStop(0.28, '#db6b17');
  grad.addColorStop(0.52, '#e88821');
  grad.addColorStop(0.78, '#b94b0d');
  grad.addColorStop(1, '#6d2c0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  // Deep vertical lobes, matching the ridged geometry.
  for (let i = 0; i < 10; i += 1) {
    const x = (i / 10) * size;
    const g = ctx.createLinearGradient(x - 22, 0, x + 22, 0);
    g.addColorStop(0, 'rgba(84,29,4,0)');
    g.addColorStop(0.48, 'rgba(80,25,4,0.42)');
    g.addColorStop(0.52, 'rgba(255,134,37,0.14)');
    g.addColorStop(1, 'rgba(84,29,4,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 24, 0, 48, size);
  }
  for (let i = 0; i < 260; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 1 + random() * 14;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.25 + random() * 0.7), random() * Math.PI, 0, Math.PI * 2);
    const dark = random() < 0.7;
    ctx.fillStyle = dark
      ? `rgba(${74 + random() * 30},${30 + random() * 15},${8},${0.06 + random() * 0.18})`
      : `rgba(239,${134 + random() * 60},38,${0.05 + random() * 0.18})`;
    ctx.fill();
  }
  // Wet black-brown rot near the base.
  for (let i = 0; i < 36; i += 1) {
    const x = random() * size;
    const y = size * (0.58 + random() * 0.42);
    const r = 4 + random() * 25;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.4, random() * 3, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(28,20,9,${0.035 + random() * 0.12})`;
    ctx.fill();
  }
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

export function makeWaterNormalTexture(size = 512) {
  const { canvas, ctx } = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      height[y * size + x] =
        Math.sin(u * 3 + Math.sin(v * 2) * 1.4) * 0.55 +
        Math.sin(v * 5 - u * 2) * 0.3 +
        Math.sin((u + v) * 8) * 0.1;
    }
  }
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const yu = (y - 1 + size) % size;
      const yd = (y + 1) % size;
      const dx = height[y * size + xr] - height[y * size + xl];
      const dy = height[yd * size + x] - height[yu * size + x];
      const len = Math.hypot(dx, dy, 0.35);
      const i = (y * size + x) * 4;
      image.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      image.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      image.data[i + 2] = ((0.35 / len) * 0.5 + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = canvasTexture(canvas, { color: false });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function makeCausticTexture(size = 512, seed = 51) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(seed);
  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 72; i += 1) {
    const yBase = random() * size;
    const amp = 4 + random() * 16;
    const phase = random() * 10;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const y = yBase + Math.sin(x * 0.035 + phase) * amp + Math.sin(x * 0.011 + phase * 2) * 18;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${170 + random() * 60},255,255,${0.026 + random() * 0.07})`;
    ctx.lineWidth = 0.8 + random() * 3.2;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function makeGlowTexture(size = 256, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const { canvas, ctx } = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.16, inner);
  g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvasTexture(canvas);
}

export function makeMoonTexture(size = 512) {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(9);
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.16, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(232,235,210,0)');
  g.addColorStop(0.35, 'rgba(208,220,200,0.03)');
  g.addColorStop(0.58, 'rgba(190,208,188,0.12)');
  g.addColorStop(1, 'rgba(170,190,180,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.21, 0, Math.PI * 2);
  ctx.fillStyle = '#c7c9b1';
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.21, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 46; i += 1) {
    const x = size / 2 + (random() - 0.5) * size * 0.37;
    const y = size / 2 + (random() - 0.5) * size * 0.37;
    const r = 2 + random() * 19;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(84,95,86,${0.05 + random() * 0.18})`;
    ctx.fill();
  }
  ctx.restore();
  return canvasTexture(canvas);
}

export function makeGlyphTexture(text, {
  width = 256,
  height = 320,
  color = '#ffe9b3',
  glow = '#ff8a21',
  font = '900 210px "Arial Black", "PingFang SC", sans-serif',
  sub = '',
  subColor = 'rgba(192,242,230,0.9)',
} = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 40;
  ctx.fillStyle = color;
  ctx.fillText(text, width / 2, height * 0.48);
  ctx.shadowBlur = 16;
  ctx.fillText(text, width / 2, height * 0.48);
  if (sub) {
    ctx.font = '600 26px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = subColor;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillText(sub, width / 2, height * 0.82);
  }
  return canvasTexture(canvas);
}

export function makeSignTexture({
  width = 512,
  height = 640,
  title = '禁止嬉水',
  subtitle = 'NO PLAYING WITH WATER',
  lines = [],
  accent = '#d95621',
  bg = '#d7d3bd',
  seed = 1,
} = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  const random = mulberry32(seed);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  // Aged paper + rust bleed.
  for (let i = 0; i < 90; i += 1) {
    ctx.beginPath();
    ctx.arc(random() * width, random() * height, 2 + random() * 30, 0, Math.PI * 2);
    ctx.fillStyle = random() < 0.48 ? 'rgba(72,59,33,0.06)' : 'rgba(115,57,24,0.06)';
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(39,44,35,0.8)';
  ctx.lineWidth = 12;
  ctx.strokeRect(22, 22, width - 44, height - 44);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(39, 39, width - 78, height - 78);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a62e16';
  ctx.font = '900 76px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(title, width / 2, 145);
  ctx.fillStyle = '#2b332d';
  ctx.font = '700 28px "Trebuchet MS", "PingFang SC", sans-serif';
  ctx.fillText(subtitle, width / 2, 195);
  ctx.strokeStyle = 'rgba(43,51,45,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(70, 228);
  ctx.lineTo(width - 70, 228);
  ctx.stroke();
  ctx.font = '600 34px "PingFang SC", "Microsoft YaHei", sans-serif';
  lines.forEach((line, index) => {
    ctx.fillStyle = index === 0 ? '#9f2b17' : '#30372f';
    ctx.fillText(line, width / 2, 294 + index * 52);
  });
  // Little pictogram: a stick figure underwater, crossed out.
  const cy = height - 150;
  ctx.strokeStyle = '#9f2b17';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(width / 2, cy - 62, 22, 0, Math.PI * 2);
  ctx.moveTo(width / 2, cy - 40);
  ctx.lineTo(width / 2, cy + 10);
  ctx.moveTo(width / 2, cy - 23);
  ctx.lineTo(width / 2 - 40, cy - 2);
  ctx.moveTo(width / 2, cy - 23);
  ctx.lineTo(width / 2 + 38, cy + 2);
  ctx.moveTo(width / 2, cy + 10);
  ctx.lineTo(width / 2 - 30, cy + 52);
  ctx.moveTo(width / 2, cy + 10);
  ctx.lineTo(width / 2 + 28, cy + 50);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(160,44,22,0.9)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(width * 0.3, cy - 108);
  ctx.lineTo(width * 0.7, cy + 92);
  ctx.stroke();
  // Water line.
  ctx.strokeStyle = 'rgba(31,95,105,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = 55; x < width - 55; x += 8) {
    const y = cy + 62 + Math.sin(x * 0.05) * 5;
    if (x === 55) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  return canvasTexture(canvas);
}

export function makeKeypadScreenTexture(code = '', { status = 'LOCKED', width = 256, height = 128 } = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = '#06120e';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(70,122,100,0.7)';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, width - 10, height - 10);
  ctx.textAlign = 'center';
  ctx.fillStyle = status === 'OPEN' ? '#a5ffd2' : '#7dffbc';
  ctx.shadowColor = '#1eff99';
  ctx.shadowBlur = 12;
  ctx.font = '700 54px "Courier New", monospace';
  ctx.fillText((code || '----').split('').join(' '), width / 2, 67);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(140,255,196,0.66)';
  ctx.font = '700 18px "Courier New", monospace';
  ctx.fillText(status === 'OPEN' ? 'ACCESS GRANTED' : 'PUMP STATION P-01', width / 2, 101);
  return canvasTexture(canvas);
}

export function makePosterTexture() {
  return makeSignTexture({
    title: '不要玩水',
    subtitle: 'DON\'T PLAY WITH WATER',
    lines: ['水深 1.50 m', '平台上的你，它看不见', '掉进水里，它会听见'],
    accent: '#c75318',
    bg: '#cfc6a9',
    seed: 5,
  });
}

export function makeStainTexture(size = 256, color = 'rgba(22,24,18,0.5)') {
  const { canvas, ctx } = makeCanvas(size, size);
  const random = mulberry32(18);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 18; i += 1) {
    const x = size / 2 + (random() - 0.5) * size * 0.4;
    const y = size / 2 + (random() - 0.5) * size * 0.4;
    const r = 12 + random() * 55;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return canvasTexture(canvas);
}

export function makePlaqueTexture({ width = 768, height = 256, title = 'P-01', sub = '排水闸门', accent = '#c6a45e', dark = '#202822', seed = 44 } = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  const random = mulberry32(seed);
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 70; i += 1) {
    ctx.beginPath();
    ctx.arc(random() * width, random() * height, 2 + random() * 26, 0, Math.PI * 2);
    ctx.fillStyle = random() < 0.55 ? 'rgba(147,85,41,0.1)' : 'rgba(118,139,112,0.06)';
    ctx.fill();
  }
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(16, 16, width - 32, height - 32);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, width - 12, height - 12);
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.font = '900 102px "Arial Black", "PingFang SC", sans-serif';
  ctx.fillText(title, width / 2, height * 0.54);
  ctx.fillStyle = 'rgba(224,231,207,0.8)';
  ctx.font = '700 34px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(sub, width / 2, height * 0.83);
  return canvasTexture(canvas);
}

export function makeHazardTexture({ width = 256, height = 64, label = '' } = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = '#bf9a2e';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.strokeStyle = '#1b201d';
  ctx.lineWidth = 23;
  for (let x = -height; x < width + height; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + height, 0);
    ctx.stroke();
  }
  ctx.restore();
  if (label) {
    ctx.fillStyle = '#151916';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 26px "PingFang SC", sans-serif';
    ctx.fillText(label, width / 2, height / 2);
  }
  return canvasTexture(canvas);
}

export function makeGraffitiTexture(text = '不要玩水', sub = 'DON\'T PLAY', { width = 1024, height = 512 } = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-0.06);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(178,48,26,0.86)';
  ctx.font = '900 170px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(text, 0, -40);
  ctx.font = '900 48px "Arial Black", sans-serif';
  ctx.fillStyle = 'rgba(189,59,31,0.7)';
  ctx.fillText(sub, 0, 98);
  // Paint runs.
  for (let i = 0; i < 18; i += 1) {
    const x = (Math.random() - 0.5) * width * 0.64;
    const y = 90 + Math.random() * 100;
    ctx.fillStyle = 'rgba(158,44,27,0.5)';
    ctx.fillRect(x, y, 3 + Math.random() * 6, 12 + Math.random() * 48);
  }
  return canvasTexture(canvas);
}
