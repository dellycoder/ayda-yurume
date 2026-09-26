// Kamerayı izleyen iç içe geçmiş LOD halkaları (geometry clipmap).
// Seviye L'nin ızgara aralığı 0.25·2^L m; 10 seviye ile ~8 km yarıçapa kadar arazi çizilir.
// Ay'ın eğriliği vertex shader'da uygulanır: düşüş = d² / (2R) — ufuk ~2.4 km'de.

import * as THREE from 'three';
import { sample, FINEST_SCALE } from './heightfield.js';
import { MOON } from './constants.js';

const N = 128;          // seviye başına kare sayısı
const M = N + 3;        // önbellek (1 hücre kenar payı, normaller için)
export const LEVELS = 10;

export const curvatureUniforms = {
  uCam: { value: new THREE.Vector3() },
  uInvTwoR: { value: 1 / (2 * MOON.radius) },
  uSunView: { value: new THREE.Vector3(0, 1, 0) },
};

function patchCurvature(shader, withDiscard) {
  shader.uniforms.uCam = curvatureUniforms.uCam;
  shader.uniforms.uInvTwoR = curvatureUniforms.uInvTwoR;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform vec3 uCam;\nuniform float uInvTwoR;\nvarying vec2 vWorldXZ;'
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWorldXZ = transformed.xz;
      { vec2 dcv = transformed.xz - uCam.xz; transformed.y -= dot(dcv, dcv) * uInvTwoR; }`
    );
  shader.uniforms.uSunView = curvatureUniforms.uSunView;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;\nuniform vec4 uInner;\nuniform vec3 uSunView;')
    // Karşıt konum etkisi (opposition surge): Güneş tam arkadayken regolit belirgin şekilde parlar
    // (gölge saklanması + tutarlı geri saçılma; Hapke modeli). Astronotların gölgelerinin etrafındaki hale.
    .replace(
      '#include <opaque_fragment>',
      `{ float cph = max(dot(normalize(vViewPosition), uSunView), 0.0);
         outgoingLight *= 1.0 + 0.35 * pow(cph, 12.0) + 0.45 * pow(cph, 300.0); }
      #include <opaque_fragment>`
    );
  if (withDiscard) {
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `void main() {
      if (vWorldXZ.x > uInner.x && vWorldXZ.x < uInner.z && vWorldXZ.y > uInner.y && vWorldXZ.y < uInner.w) discard;`
    );
  }
}

class ClipLevel {
  constructor(level, material, depthMaterial) {
    this.level = level;
    this.s = FINEST_SCALE * Math.pow(2, level);
    this.half = (N * this.s) / 2;
    this.cx = NaN;
    this.cz = NaN;
    // Önbellek: global ızgara indeksine göre toroidal
    this.cacheHf = new Float32Array(M * M);
    this.cacheHc = new Float32Array(M * M);
    this.cacheAlb = new Float32Array(M * M);
    this.cacheKeyX = new Int32Array(M * M).fill(0x7fffffff);
    this.cacheKeyZ = new Int32Array(M * M).fill(0x7fffffff);
    this.blend = new Float32Array(M * M);

    const vcount = (N + 1) * (N + 1);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(vcount * 3);
    this.nor = new Float32Array(vcount * 3);
    this.uv = new Float32Array(vcount * 2);
    this.col = new Float32Array(vcount * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint32Array(N * N * 6);
    let k = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
        // Köşegen yönünü değiştirerek (dama tahtası) yapay çizgilenmeyi azalt
        if ((i + j) & 1) { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
        else { idx[k++] = a; idx[k++] = c; idx[k++] = d; idx[k++] = a; idx[k++] = d; idx[k++] = b; }
      }
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geo = geo;

    this.inner = { value: new THREE.Vector4(1, 1, -1, -1) };
    this.material = material.clone();
    this.material.onBeforeCompile = (shader) => {
      patchCurvature(shader, level > 0);
      shader.uniforms.uInner = this.inner;
    };
    this.material.customProgramCacheKey = () => 'terrain' + (level > 0 ? 'D' : '');
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = level <= 6;
    if (depthMaterial) {
      const dm = depthMaterial.clone();
      dm.onBeforeCompile = (shader) => {
        patchCurvature(shader, level > 0);
        shader.uniforms.uInner = this.inner;
      };
      dm.customProgramCacheKey = () => 'terrainDepth' + (level > 0 ? 'D' : '');
      this.mesh.customDepthMaterial = dm;
    }
    this.mesh.renderOrder = level;
  }

  // Yeni merkez gerekiyorsa günceller; güncelleme yapıldıysa true döner.
  update(px, pz, force) {
    const step = this.s * 2;
    const cx = Math.round(px / step) * step;
    const cz = Math.round(pz / step) * step;
    if (!force && cx === this.cx && cz === this.cz) return false;
    this.cx = cx;
    this.cz = cz;
    const s = this.s;
    const gx0 = Math.round(cx / s) - N / 2 - 1;
    const gz0 = Math.round(cz / s) - N / 2 - 1;
    const { cacheHf, cacheHc, cacheAlb, cacheKeyX, cacheKeyZ, blend } = this;
    const outer = this.level === LEVELS - 1;
    const b0 = this.half * 0.62, b1 = this.half * 0.94;

    // 1) önbellekte olmayan örnekleri hesapla, harmanlanmış yükseklikleri çıkar
    for (let j = 0; j < M; j++) {
      const gz = gz0 + j;
      const sj = ((gz % M) + M) % M;
      const z = gz * s;
      for (let i = 0; i < M; i++) {
        const gx = gx0 + i;
        const si = ((gx % M) + M) % M;
        const ci = sj * M + si;
        if (cacheKeyX[ci] !== gx || cacheKeyZ[ci] !== gz) {
          const r = sample(gx * s, z, s);
          cacheHf[ci] = r.hf;
          cacheHc[ci] = r.hc;
          cacheAlb[ci] = r.alb;
          cacheKeyX[ci] = gx;
          cacheKeyZ[ci] = gz;
        }
        let t = 0;
        if (!outer) {
          const d = Math.max(Math.abs(gx * s - cx), Math.abs(z - cz));
          t = d <= b0 ? 0 : d >= b1 ? 1 : (d - b0) / (b1 - b0);
        }
        blend[j * M + i] = cacheHf[ci] + (cacheHc[ci] - cacheHf[ci]) * t;
      }
    }

    // 2) kenar T-birleşimlerini kapat: kenardaki tek indeksli köşeler komşularının ortalaması
    if (!outer) {
      for (let k = 2; k <= N; k += 2) {
        // i veya j = 1 ve M-2 kenar satırları (1 kenar payı nedeniyle)
        const a = 1, b = N + 1;
        blend[a * M + k] = 0.5 * (blend[a * M + k - 1] + blend[a * M + k + 1]);
        blend[b * M + k] = 0.5 * (blend[b * M + k - 1] + blend[b * M + k + 1]);
        blend[k * M + a] = 0.5 * (blend[(k - 1) * M + a] + blend[(k + 1) * M + a]);
        blend[k * M + b] = 0.5 * (blend[(k - 1) * M + b] + blend[(k + 1) * M + b]);
      }
    }

    // 3) konum, normal, uv, renk
    const { pos, nor, uv, col } = this;
    const inv2s = 1 / (2 * s);
    let v = 0;
    for (let j = 0; j <= N; j++) {
      const bj = j + 1;
      const gz = gz0 + bj;
      const sj = ((gz % M) + M) % M;
      for (let i = 0; i <= N; i++) {
        const bi = i + 1;
        const gx = gx0 + bi;
        const h = blend[bj * M + bi];
        pos[v * 3] = gx * s;
        pos[v * 3 + 1] = h;
        pos[v * 3 + 2] = gz * s;
        const dx = (blend[bj * M + bi + 1] - blend[bj * M + bi - 1]) * inv2s;
        const dz = (blend[(bj + 1) * M + bi] - blend[(bj - 1) * M + bi]) * inv2s;
        const il = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
        nor[v * 3] = -dx * il;
        nor[v * 3 + 1] = il;
        nor[v * 3 + 2] = -dz * il;
        uv[v * 2] = gx * s * 0.4;
        uv[v * 2 + 1] = gz * s * 0.4;
        const si = ((gx % M) + M) % M;
        const a = cacheAlb[sj * M + si];
        col[v * 3] = a;
        col[v * 3 + 1] = a * 0.985;
        col[v * 3 + 2] = a * 0.965;
        v++;
      }
    }
    const g = this.geo;
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
    g.attributes.uv.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    return true;
  }
}

export class Terrain {
  constructor(scene, material, depthMaterial) {
    this.levels = [];
    this.group = new THREE.Group();
    for (let L = 0; L < LEVELS; L++) {
      const lv = new ClipLevel(L, material, depthMaterial);
      this.levels.push(lv);
      this.group.add(lv.mesh);
    }
    scene.add(this.group);
  }

  // Tüm seviyeleri hazırla (açılış)
  build(px, pz) {
    for (const lv of this.levels) lv.update(px, pz, true);
    this.updateInner();
  }

  // Kare başına: en fazla `budget` seviye güncelle (ince seviyeler öncelikli)
  update(px, pz, budget = 3) {
    let n = 0;
    for (const lv of this.levels) {
      if (n >= budget) break;
      if (lv.update(px, pz, false)) n++;
    }
    if (n > 0) this.updateInner();
  }

  updateInner() {
    for (let L = 1; L < LEVELS; L++) {
      const f = this.levels[L - 1];
      const m = f.s * 0.5;
      this.levels[L].inner.value.set(f.cx - f.half + m, f.cz - f.half + m, f.cx + f.half - m, f.cz + f.half - m);
    }
  }
}
