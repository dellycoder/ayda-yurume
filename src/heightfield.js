// Ay yüzeyi yükseklik alanı.
// - Kraterler: güç yasası boyut dağılımı (küçük krater çok, büyük az), derinlik/çap ≈ 0.2 (taze) … 0.05 (aşınmış),
//   kenar yüksekliği ≈ 0.036·D (Pike 1977), dış ejekta örtüsü h ∝ (r/R)^-3 (McGetchin 1973).
// - Regolit dalgalanması: çok ölçekli gradyan gürültü (fraktal, Hurst ~0.9).
// - Uzak dağ kütleleri (Taurus-Littrow vadisindeki gibi 1–2 km yükseklikte masifler).
//
// Her örnek iki yükseklik döndürür: hf (verilen ayrıntı ölçeğinde) ve hc (2x kaba ölçekte).
// Görsel LOD halkaları bu ikisini kenarlarda harmanlayarak dikişsiz geçiş yapar.

import { hash, noise2, smoothstep } from './noise.js';

export const FINEST_SCALE = 0.25; // m — fizik ve en ince görsel seviyenin çözünürlüğü

const NOISE_OCTAVES = [
  // [dalga boyu (m), genlik (m)]
  [1800, 18], [800, 8], [340, 3.2], [150, 1.3], [66, 0.55], [29, 0.24],
  [13, 0.11], [5.6, 0.05], [2.5, 0.024], [1.1, 0.012], [0.5, 0.006],
];

const CRATER_LEVELS = [
  // hücre boyutu, olasılık, min/max yarıçap, tohum
  { cell: 1100, p: 0.30, rmin: 70, rmax: 330, seed: 11 },
  { cell: 330, p: 0.42, rmin: 20, rmax: 105, seed: 23 },
  { cell: 110, p: 0.55, rmin: 6, rmax: 35, seed: 37 },
  { cell: 38, p: 0.55, rmin: 2.0, rmax: 12, seed: 41 },
  { cell: 13, p: 0.55, rmin: 0.8, rmax: 4.2, seed: 53 },
  { cell: 4.5, p: 0.45, rmin: 0.35, rmax: 1.45, seed: 67 },
];

// Elle yerleştirilmiş, keşfedilecek kraterler (x, z, yarıçap, tazelik 0..1)
export const LANDMARK_CRATERS = [
  { x: 230, z: -320, r: 140, fresh: 0.75, name: 'Büyük Krater' },
  { x: -95, z: 120, r: 32, fresh: 1.0, name: 'Taze Krater' },
  { x: 60, z: 70, r: 11, fresh: 0.6, name: 'Küçük Krater' },
  { x: -420, z: -260, r: 75, fresh: 0.35, name: 'Eski Krater' },
];

const SPAWN_CLEAR = 70; // m — iniş alanı çevresinde büyük rastgele krater olmasın

function featureWeight(size, minScale) {
  // size < minScale → 0, size > 2·minScale → 1 (örnekleme teoremi: dalga boyunun yarısı ≥ ızgara aralığı)
  const t = size / minScale - 1;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

function craterProfile(x, depth, rim) {
  // x = mesafe / yarıçap
  if (x < 1) {
    // Kase: tabanı hafif düzleşmiş parabol
    const s = x * x;
    return -depth + (depth + rim) * (0.85 * s + 0.15 * s * s);
  }
  if (x > 3) return 0;
  const e = rim / (x * x * x);
  return e * smoothstep(3, 2.2, x);
}

function craterParams(r, fresh) {
  const D = 2 * r;
  const depth = D * (0.05 + 0.13 * Math.pow(fresh, 1.4));
  const rim = D * 0.036 * (0.25 + 0.75 * fresh);
  return [depth, rim];
}

const out = { hf: 0, hc: 0, alb: 1 };

/**
 * minScale: ızgara aralığı (m). hf bu ölçekte, hc 2·minScale ölçeğinde hesaplanır.
 * Sonuç `out` nesnesine yazılır ve döndürülür (bellek tahsisi yok).
 */
export function sample(x, z, minScale) {
  const coarse = minScale * 2;
  let hf = 0, hc = 0, alb = 1;

  // --- fraktal regolit dalgalanması
  for (let i = 0; i < NOISE_OCTAVES.length; i++) {
    const wl = NOISE_OCTAVES[i][0];
    const wf = featureWeight(wl * 0.5, minScale);
    if (wf === 0) break;
    const wc = featureWeight(wl * 0.5, coarse);
    const n = noise2(x / wl + i * 17.3, z / wl - i * 9.1, 100 + i) * NOISE_OCTAVES[i][1];
    hf += n * wf;
    hc += n * wc;
  }

  // --- uzak masifler (ufkun ötesinden yükselir)
  const rr = Math.sqrt(x * x + z * z);
  if (rr > 2600) {
    const ang = Math.atan2(z, x);
    const dirMask = 0.55 + 0.45 * Math.sin(ang * 3 + 0.8) + 0.25 * noise2(ang * 2.2, 0.5, 7);
    const mask = smoothstep(2600, 6500, rr) * Math.max(0, dirMask);
    if (mask > 0) {
      let m = 0, amp = 1, f = 1 / 2600, norm = 0;
      for (let o = 0; o < 5; o++) {
        const wf = featureWeight(0.5 / f, minScale);
        if (wf === 0) break;
        const r = 1 - Math.abs(noise2(x * f + 3.1, z * f - 7.7, 300 + o) * 1.4);
        m += r * r * amp * wf;
        norm += amp;
        amp *= 0.45;
        f *= 2.1;
      }
      const hm = mask * 1500 * (m / Math.max(norm, 1e-6));
      hf += hm;
      hc += hm;
    }
  }

  // --- rastgele kraterler (hücre başına en fazla bir krater, 3x3 komşuluk)
  for (let L = 0; L < CRATER_LEVELS.length; L++) {
    const lv = CRATER_LEVELS[L];
    if (lv.rmax < minScale) break;
    const cell = lv.cell;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ix = cx + dx, iz = cz + dz;
        if (hash(ix, iz, lv.seed) > lv.p) continue;
        const ccx = (ix + 0.1 + 0.8 * hash(ix, iz, lv.seed + 1)) * cell;
        const ccz = (iz + 0.1 + 0.8 * hash(ix, iz, lv.seed + 2)) * cell;
        const u = hash(ix, iz, lv.seed + 3);
        let r = lv.rmin * Math.pow(lv.rmax / lv.rmin, u * u);
        const ddx = x - ccx, ddz = z - ccz;
        const d2 = ddx * ddx + ddz * ddz;
        const reach = Math.min(3 * r, cell);
        if (d2 > reach * reach) continue;
        if (L < 3 && ccx * ccx + ccz * ccz < (r + SPAWN_CLEAR) * (r + SPAWN_CLEAR)) continue;
        const fresh = Math.pow(hash(ix, iz, lv.seed + 4), 2.2);
        const [depth, rim] = craterParams(r, fresh);
        const xr = Math.sqrt(d2) / r;
        const h = craterProfile(xr, depth, rim);
        hf += h * featureWeight(r, minScale);
        hc += h * featureWeight(r, coarse);
        // Taze kraterlerin çevresi olgunlaşmamış (daha parlak) regolitle kaplı
        if (fresh > 0.5 && xr < 2.5) alb += (fresh - 0.5) * 0.5 * smoothstep(2.5, 0.9, xr);
      }
    }
  }

  // --- simge kraterler
  for (let i = 0; i < LANDMARK_CRATERS.length; i++) {
    const c = LANDMARK_CRATERS[i];
    const ddx = x - c.x, ddz = z - c.z;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 > 9 * c.r * c.r) continue;
    const [depth, rim] = craterParams(c.r, c.fresh);
    const xr = Math.sqrt(d2) / c.r;
    const h = craterProfile(xr, depth, rim);
    hf += h;
    hc += h;
    if (c.fresh > 0.5 && xr < 2.8) alb += (c.fresh - 0.5) * 0.55 * smoothstep(2.8, 0.9, xr);
  }

  // Büyük ölçekli albedo değişimi (±%8)
  alb *= 1 + 0.08 * noise2(x / 400, z / 400, 900) + 0.04 * noise2(x / 60, z / 60, 901);

  out.hf = hf;
  out.hc = hc;
  out.alb = alb;
  return out;
}

export function terrainHeight(x, z) {
  return sample(x, z, FINEST_SCALE).hf;
}

// Yüzey normali (merkezi farklar)
export function terrainNormal(x, z, target, eps = 0.25) {
  const hx1 = terrainHeight(x + eps, z), hx0 = terrainHeight(x - eps, z);
  const hz1 = terrainHeight(x, z + eps), hz0 = terrainHeight(x, z - eps);
  let nx = -(hx1 - hx0) / (2 * eps), ny = 1, nz = -(hz1 - hz0) / (2 * eps);
  const l = Math.hypot(nx, ny, nz);
  target.x = nx / l; target.y = ny / l; target.z = nz / l;
  return target;
}
