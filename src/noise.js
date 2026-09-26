// Deterministik hash ve gradyan gürültü — dünya her açılışta aynı üretilir.

export function hash(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const GRAD = new Float64Array(512);
for (let i = 0; i < 256; i++) {
  const a = (i / 256) * Math.PI * 2 + 0.37;
  GRAD[i * 2] = Math.cos(a);
  GRAD[i * 2 + 1] = Math.sin(a);
}

function gradIndex(ix, iz, seed) {
  let h = Math.imul(ix | 0, 1619) ^ Math.imul(iz | 0, 31337) ^ Math.imul(seed | 0, 1013);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h & 255) << 1;
}

// 2B Perlin gradyan gürültüsü, yaklaşık [-0.7, 0.7]
export function noise2(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  let g = gradIndex(ix, iz, seed);
  const n00 = GRAD[g] * fx + GRAD[g + 1] * fz;
  g = gradIndex(ix + 1, iz, seed);
  const n10 = GRAD[g] * (fx - 1) + GRAD[g + 1] * fz;
  g = gradIndex(ix, iz + 1, seed);
  const n01 = GRAD[g] * fx + GRAD[g + 1] * (fz - 1);
  g = gradIndex(ix + 1, iz + 1, seed);
  const n11 = GRAD[g] * (fx - 1) + GRAD[g + 1] * (fz - 1);
  const a = n00 + (n10 - n00) * ux;
  const b = n01 + (n11 - n01) * ux;
  return a + (b - a) * uz;
}

export function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// Basit tohumlu rastgele sayı üreteci (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
