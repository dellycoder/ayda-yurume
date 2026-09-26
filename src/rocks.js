// Kaya ve taşlar: deterministik, hücre tabanlı dağılım. Taze kraterlerin çevresinde yoğunlaşır
// (çarpma ile fırlatılan ejekta blokları). Çarpışma için elipsoid yaklaşımı kullanılır.

import * as THREE from 'three';
import { hash } from './noise.js';
import { terrainHeight, LANDMARK_CRATERS } from './heightfield.js';

const CELL = 12;
const cache = new Map();

function cellRocks(ix, iz) {
  const key = ix * 100003 + iz;
  let list = cache.get(key);
  if (list) return list;
  list = [];
  const x0 = ix * CELL, z0 = iz * CELL;
  const cxm = x0 + CELL / 2, czm = z0 + CELL / 2;
  // Simge kraterlere yakınlık → daha çok ve daha büyük blok
  let boost = 0;
  for (const c of LANDMARK_CRATERS) {
    const d = Math.hypot(cxm - c.x, czm - c.z) / c.r;
    if (d > 0.6 && d < 2.6) boost = Math.max(boost, c.fresh * (1 - Math.abs(d - 1.3) / 1.3));
  }
  const nearSpawn = cxm * cxm + czm * czm < 12 * 12;
  const count = Math.floor(hash(ix, iz, 501) * 3.2 + boost * 7);
  for (let k = 0; k < count; k++) {
    const x = x0 + hash(ix, iz, 510 + k) * CELL;
    const z = z0 + hash(ix, iz, 530 + k) * CELL;
    const u = hash(ix, iz, 550 + k);
    // Boyut dağılımı: kümülatif N(>D) ∝ D^-2.5 → çoğu küçük
    let r = 0.06 * Math.pow(1 - u * 0.985, -1 / 2.5);
    r = Math.min(r, 0.35 + boost * 1.4);
    if (nearSpawn && r > 0.15) continue;
    const ky = 0.5 + 0.45 * hash(ix, iz, 570 + k);
    const ground = terrainHeight(x, z);
    const bury = 0.25 + 0.3 * hash(ix, iz, 590 + k);
    list.push({
      x, z, r, ky,
      cy: ground - bury * r * ky,
      rotY: hash(ix, iz, 610 + k) * Math.PI * 2,
      tilt: (hash(ix, iz, 630 + k) - 0.5) * 0.6,
      shade: 0.8 + 0.35 * hash(ix, iz, 650 + k),
    });
  }
  cache.set(key, list);
  if (cache.size > 20000) cache.clear();
  return list;
}

export function forEachRockNear(x, z, radius, fn) {
  const i0 = Math.floor((x - radius) / CELL), i1 = Math.floor((x + radius) / CELL);
  const j0 = Math.floor((z - radius) / CELL), j1 = Math.floor((z + radius) / CELL);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const list = cellRocks(i, j);
    for (let k = 0; k < list.length; k++) fn(list[k]);
  }
}

// Bir kayanın (x,z) noktasındaki üst yüzey yüksekliği (yoksa -Infinity)
export function rockTopAt(rock, x, z) {
  const dx = x - rock.x, dz = z - rock.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rock.r * rock.r) return -Infinity;
  return rock.cy + rock.ky * Math.sqrt(rock.r * rock.r - d2);
}

let _best = -Infinity;
let _qx = 0, _qz = 0;
function _visit(rock) {
  const t = rockTopAt(rock, _qx, _qz);
  if (t > _best) _best = t;
}

// Arazi + kayalar dahil zemin yüksekliği
export function groundHeight(x, z) {
  const h = terrainHeight(x, z);
  _best = -Infinity; _qx = x; _qz = z;
  forEachRockNear(x, z, 2.2, _visit);
  return Math.max(h, _best);
}

// ---------- görsel ----------

function makeRockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 2) * Math.sin(v.z * 3.3 - seed);
    const n2 = Math.sin(v.x * 7.3 - seed) * Math.sin(v.y * 6.1 + seed) * Math.sin(v.z * 8.9);
    // Köşeli kırık yüzeyler: yarı düzleştirme
    const f = 1 + 0.22 * n + 0.07 * n2;
    v.multiplyScalar(f);
    v.x = Math.round(v.x * 6) / 6 * 0.35 + v.x * 0.65;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export class RockField {
  constructor(scene, material) {
    this.capacity = 7000;
    this.meshes = [];
    for (let s = 0; s < 3; s++) {
      const m = new THREE.InstancedMesh(makeRockGeometry(s * 1.7 + 0.4), material, this.capacity);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
      scene.add(m);
      this.meshes.push(m);
    }
    this.lastCell = null;
    this.radius = 170;
  }

  update(px, pz) {
    const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
    const key = ci + ',' + cj;
    if (key === this.lastCell) return;
    this.lastCell = key;
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sc = new THREE.Vector3();
    const tp = new THREE.Vector3();
    const col = new THREE.Color();
    const counts = [0, 0, 0];
    const R2 = this.radius * this.radius;
    forEachRockNear(px, pz, this.radius, (r) => {
      const dx = r.x - px, dz = r.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) return;
      // Uzakta küçük taşları atla
      if (r.r < 0.1 && d2 > 50 * 50) return;
      if (r.r < 0.2 && d2 > 110 * 110) return;
      const mi = Math.floor(r.shade * 97) % 3;
      if (counts[mi] >= this.capacity) return;
      e.set(r.tilt, r.rotY, r.tilt * 0.5);
      q.setFromEuler(e);
      sc.set(r.r, r.r * r.ky, r.r * (0.85 + 0.3 * ((r.shade * 13) % 1)));
      tp.set(r.x, r.cy, r.z);
      mat.compose(tp, q, sc);
      this.meshes[mi].setMatrixAt(counts[mi], mat);
      col.setScalar(r.shade);
      this.meshes[mi].setColorAt(counts[mi], col);
      counts[mi]++;
    });
    for (let i = 0; i < 3; i++) {
      const m = this.meshes[i];
      m.count = counts[i];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
