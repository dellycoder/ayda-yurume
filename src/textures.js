// Prosedürel dokular: regolit (taneler, mikro kraterler), ayak izi, tekerlek izi.
// Normal haritaları yükseklik haritasından (Sobel) türetilir — böylece Güneş'in açısına göre doğru gölgelenir.

import * as THREE from 'three';
import { rng, noise2 } from './noise.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Yükseklik (0..1, Float32Array) → normal haritası dokusu
function heightToNormal(hgt, w, h, strength, wrap = true) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const at = (x, y) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); }
    return hgt[y * w + x];
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * w + x) * 4;
    img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
    img.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
    img.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return t;
}

export function regolithTextures() {
  const S = 512;
  const R = rng(4242);
  const hgt = new Float32Array(S * S);
  const alb = new Float32Array(S * S);
  // taneli yüzey: çok ölçekli, döşenebilir gürültü
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, a = 0;
    for (const [f, amp] of [[4, 0.5], [8, 0.3], [16, 0.2], [32, 0.14], [64, 0.1], [128, 0.07]]) {
      // döşenebilir: çevresel koordinatlar
      const u = (x / S) * f, w = (y / S) * f;
      const n = noise2(u, w, f) * (1 - x / S) * (1 - y / S) + noise2(u - f, w, f) * (x / S) * (1 - y / S)
        + noise2(u, w - f, f) * (1 - x / S) * (y / S) + noise2(u - f, w - f, f) * (x / S) * (y / S);
      v += n * amp; a += noise2(u * 0.5 + 9, w * 0.5, f + 3) * amp;
    }
    hgt[y * S + x] = v * 0.4;
    alb[y * S + x] = a;
  }
  // mikro kraterler ve çakıllar
  const stamp = (cx, cy, r, fn) => {
    for (let y = Math.floor(cy - r * 2); y <= cy + r * 2; y++) for (let x = Math.floor(cx - r * 2); x <= cx + r * 2; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d > 2) continue;
      const i = ((y + S) % S) * S + ((x + S) % S);
      fn(i, d);
    }
  };
  for (let k = 0; k < 90; k++) {
    const r = 3 + Math.pow(R(), 3) * 22;
    stamp(R() * S, R() * S, r, (i, d) => {
      hgt[i] += d < 1 ? (d * d - 1) * r * 0.012 : 0.25 * r * 0.012 / (d * d * d) * (d < 1.8 ? 1 : 0);
    });
  }
  for (let k = 0; k < 900; k++) {
    const r = 0.8 + Math.pow(R(), 4) * 4.5;
    const bright = R();
    stamp(R() * S, R() * S, r, (i, d) => {
      if (d < 1) { hgt[i] += Math.sqrt(1 - d * d) * r * 0.05; alb[i] += (bright - 0.4) * 0.5; }
    });
  }
  const normal = heightToNormal(hgt, S, S, 3.2);
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = Math.max(0, Math.min(255, 188 + alb[i] * 70 + hgt[i] * 50));
    img.data[i * 4] = v; img.data[i * 4 + 1] = v * 0.99; img.data[i * 4 + 2] = v * 0.97; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { map, normal };
}

// Apollo ay botu tabanı: enine kabartmalı (çizgili) silikon taban
export function footprintTextures() {
  const W = 64, H = 160;
  const hgt = new Float32Array(W * H);
  const alpha = canvas(W, H);
  const actx = alpha.getContext('2d');
  actx.fillStyle = '#000';
  actx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W - 0.5, v = (y + 0.5) / H - 0.5;
    // taban silueti: burunda geniş, topukta dar yuvarlatılmış
    const halfW = 0.36 + 0.08 * (-v) - 0.1 * Math.max(0, v - 0.25) * 4;
    const inside = Math.abs(u) < halfW && Math.abs(v) < 0.46;
    const edge = Math.min(halfW - Math.abs(u), 0.46 - Math.abs(v));
    if (!inside) { hgt[y * W + x] = 0.35; continue; }
    const ribs = Math.sin(v * H * 0.55) > 0.1 ? 1 : 0; // enine kabartmalar
    const depth = Math.min(1, edge * 25);
    hgt[y * W + x] = 0.35 - depth * (0.55 + 0.3 * ribs);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W - 0.5, v = (y + 0.5) / H - 0.5;
    const halfW = 0.36 + 0.08 * (-v) - 0.1 * Math.max(0, v - 0.25) * 4;
    const e = Math.min(halfW - Math.abs(u), 0.46 - Math.abs(v));
    const a = Math.max(0, Math.min(1, (e + 0.06) * 12));
    actx.fillStyle = `rgba(${a * 255 | 0},${a * 255 | 0},${a * 255 | 0},1)`;
    actx.fillRect(x, y, 1, 1);
  }
  const normal = heightToNormal(hgt, W, H, 6, false);
  const alphaMap = new THREE.CanvasTexture(alpha);
  return { normal, alphaMap };
}

// LRV tekerlek izi: tel örgünün baklava deseni + titanyum çıtaların V izleri
export function trackTextures() {
  const W = 64, H = 64;
  const hgt = new Float32Array(W * H);
  const alpha = canvas(W, H);
  const actx = alpha.getContext('2d');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W - 0.5, v = y / H;
    const chev = Math.abs(((v * 2 + Math.abs(u) * 1.2) % 1) - 0.5) < 0.12 ? 1 : 0;
    const meshp = (Math.sin((u + v) * 60) * Math.sin((u - v) * 60) > 0.6) ? 0.3 : 0;
    hgt[y * W + x] = -0.4 - chev * 0.6 - meshp;
    const a = Math.max(0, Math.min(1, (0.5 - Math.abs(u)) * 14));
    actx.fillStyle = `rgba(${a * 255 | 0},${a * 255 | 0},${a * 255 | 0},1)`;
    actx.fillRect(x, y, 1, 1);
  }
  const normal = heightToNormal(hgt, W, H, 5, true);
  normal.wrapS = THREE.ClampToEdgeWrapping;
  const alphaMap = new THREE.CanvasTexture(alpha);
  return { normal, alphaMap };
}
