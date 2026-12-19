import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 512;
const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'icon.png');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crcBuf]);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function insideRoundedRect(x, y, size, r) {
  const cx = Math.max(r, Math.min(size - r, x));
  const cy = Math.max(r, Math.min(size - r, y));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));

// Isometric Minecraft-inspired server cube polygons
const topFace = [
  [256, 108],
  [392, 184],
  [256, 260],
  [120, 184],
];
const leftFace = [
  [120, 184],
  [256, 260],
  [256, 404],
  [120, 328],
];
const rightFace = [
  [392, 184],
  [256, 260],
  [256, 404],
  [392, 328],
];

for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (SIZE * 4 + 1);
  raw[rowStart] = 0; // filter none
  for (let x = 0; x < SIZE; x++) {
    const idx = rowStart + 1 + x * 4;
    if (!insideRoundedRect(x, y, SIZE, 108)) {
      raw[idx] = 0;
      raw[idx + 1] = 0;
      raw[idx + 2] = 0;
      raw[idx + 3] = 0;
      continue;
    }

    const tx = x / SIZE;
    const ty = y / SIZE;

    // Charcoal-indigo gradient background
    let r = mix(15, 24, ty);
    let g = mix(18, 29, ty);
    let b = mix(27, 46, ty);

    // Subtle top-left glow
    const gd = Math.hypot(tx - 0.5, ty - 0.36);
    if (gd < 0.45) {
      const k = Math.pow(1 - gd / 0.45, 2) * 0.28;
      r = mix(r, 79, k);
      g = mix(g, 124, k);
      b = mix(b, 255, k);
    }

    // Crisp outer border ring
    if (!insideRoundedRect(x, y, SIZE, 108) || !insideRoundedRect(x - 10, y - 10, SIZE - 20, 98)) {
      r = mix(r, 64, 0.45);
      g = mix(g, 78, 0.45);
      b = mix(b, 112, 0.45);
    }

    // Pixelated block facets
    if (pointInPoly(x, y, topFace)) {
      const gx = Math.floor((x - 120) / 32);
      const gy = Math.floor((y - 108) / 32);
      const checker = (gx + gy) % 2 === 0 ? 1 : 0.92;
      r = 52 * checker;
      g = 211 * checker;
      b = 153 * checker;
    } else if (pointInPoly(x, y, leftFace)) {
      const band = y < 236 + ((x - 120) / 136) * 76;
      const gx = Math.floor((x - 120) / 28);
      const gy = Math.floor((y - 184) / 28);
      const checker = (gx + gy) % 2 === 0 ? 1 : 0.9;
      if (band) {
        r = 16 * checker;
        g = 185 * checker;
        b = 129 * checker;
      } else {
        r = 51 * checker;
        g = 65 * checker;
        b = 98 * checker;
      }
      // LED server slots
      if (y >= 306 && y <= 322 && x >= 158 && x <= 228) {
        r = 96;
        g = 165;
        b = 250;
      }
    } else if (pointInPoly(x, y, rightFace)) {
      const band = y < 236 + ((392 - x) / 136) * 76;
      const gx = Math.floor((x - 256) / 28);
      const gy = Math.floor((y - 184) / 28);
      const checker = (gx + gy) % 2 === 0 ? 1 : 0.9;
      if (band) {
        r = 5 * checker;
        g = 150 * checker;
        b = 105 * checker;
      } else {
        r = 35 * checker;
        g = 45 * checker;
        b = 70 * checker;
      }
      // Amber LED bar
      if (y >= 306 && y <= 322 && x >= 286 && x <= 354) {
        r = 52;
        g = 211;
        b = 153;
      }
    }

    raw[idx] = Math.max(0, Math.min(255, Math.round(r)));
    raw[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
    raw[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
    raw[idx + 3] = 255;
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0)),
]);

fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);
