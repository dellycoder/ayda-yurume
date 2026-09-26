// Ay gökyüzü: atmosfer olmadığı için gündüz bile gök siyahtır (Rayleigh saçılması yok).
// Güneş 0.53°, Dünya 1.9° açısal çapta görünür. Dünya'nın evresi, aynı güneş yönüyle aydınlatıldığı
// için otomatik olarak doğru çıkar (Ay'dan görülen Dünya evresi = 180° − Dünya'dan görülen Ay evresi).

import * as THREE from 'three';
import { noise2, rng } from './noise.js';
import { EARTH_ANGULAR_DIAMETER_DEG, SUN } from './constants.js';

const SKY_R = 1000;

export function dirFromAzEl(azDeg, elDeg, target = new THREE.Vector3()) {
  // Kuzey = -Z, Doğu = +X
  const az = THREE.MathUtils.degToRad(azDeg);
  const el = THREE.MathUtils.degToRad(elDeg);
  return target.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

function earthTexture() {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - y / H) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2;
      const px = Math.cos(lat) * Math.cos(lon), py = Math.sin(lat), pz = Math.cos(lat) * Math.sin(lon);
      // 3B'den türetilmiş gürültü (kutuplarda dikiş olmasın)
      const n = (a, b, s) => noise2(a, b, s);
      let land = 0, amp = 1, f = 1.3;
      for (let o = 0; o < 6; o++) {
        land += (n(px * f + pz * 0.7 * f, py * f, 10 + o) + n(pz * f, py * f + px * 0.3 * f, 20 + o)) * amp;
        amp *= 0.5; f *= 2.1;
      }
      let cloud = 0; amp = 1; f = 2.2;
      for (let o = 0; o < 5; o++) {
        cloud += (n(px * f + 3, pz * f + py * 2 * f, 40 + o) + n(py * f * 1.6, px * f - pz * f, 50 + o)) * amp;
        amp *= 0.55; f *= 2.2;
      }
      const alat = Math.abs(lat);
      // bulut kuşakları: ITCZ ve orta enlem cepheleri
      const band = 0.35 * Math.exp(-((lat / 0.12) ** 2)) + 0.3 * Math.exp(-(((alat - 0.95) / 0.2) ** 2));
      let r, g, b;
      if (land > 0.18) {
        const desert = Math.exp(-(((alat - 0.42) / 0.15) ** 2)) * (0.5 + land);
        r = 60 + 110 * desert; g = 85 + 65 * desert; b = 45 + 40 * desert;
      } else {
        const deep = Math.min(1, Math.max(0, 0.18 - land) * 3);
        r = 10 + 10 * (1 - deep); g = 40 + 25 * (1 - deep); b = 95 + 30 * (1 - deep);
      }
      if (alat > 1.2) { r = g = b = 235; }
      let cl = Math.min(1, Math.max(0, (cloud + band) * 1.6 - 0.25));
      cl = cl * cl;
      r = r * (1 - cl) + 245 * cl; g = g * (1 - cl) + 248 * cl; b = b * (1 - cl) + 252 * cl;
      const i = (y * W + x) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, `rgba(255,255,255,${inner})`);
  g.addColorStop(0.08, `rgba(255,252,245,${inner * 0.9})`);
  g.addColorStop(0.2, `rgba(255,245,230,${outer})`);
  g.addColorStop(1, 'rgba(255,240,220,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Sky {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(60, 1, 1, 5000);
    this.sunDir = new THREE.Vector3();
    this.earthDir = new THREE.Vector3();

    // --- yıldızlar (parlaklık kadir dağılımı)
    const R = rng(1969);
    const count = 6000;
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = R() * 2 - 1, th = R() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = s * Math.cos(th) * SKY_R * 0.95;
      pos[i * 3 + 1] = u * SKY_R * 0.95;
      pos[i * 3 + 2] = s * Math.sin(th) * SKY_R * 0.95;
      const mag = -1 + 7.5 * Math.pow(R(), 0.35);
      const lum = Math.pow(10, -0.4 * mag) * 1.6;
      const temp = R();
      const c = temp < 0.15 ? [0.75, 0.82, 1] : temp < 0.7 ? [1, 1, 0.97] : temp < 0.9 ? [1, 0.92, 0.8] : [1, 0.8, 0.65];
      col[i * 3] = c[0] * Math.min(1, lum); col[i * 3 + 1] = c[1] * Math.min(1, lum); col[i * 3 + 2] = c[2] * Math.min(1, lum);
      size[i] = 1.0 + Math.min(2.5, lum * 1.2);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uBright: { value: 0 }, uPix: { value: 1 } },
      vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC; uniform float uPix;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = size*uPix; }`,
      fragmentShader: `varying vec3 vC; uniform float uBright;
        void main(){ vec2 d = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(d)); gl_FragColor = vec4(vC*a*uBright,1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.stars = new THREE.Points(sg, this.starMat);
    this.scene.add(this.stars);

    // --- Güneş: disk + parlama (atmosfersiz ortamda hale yok, sadece optik parlama)
    const sunSize = SKY_R * Math.tan(THREE.MathUtils.degToRad(SUN.angularDiameterDeg / 2)) * 2;
    this.sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(sunSize / 2, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 7.8, 7.5), depthWrite: false, toneMapped: true })
    );
    this.scene.add(this.sunDisc);
    this.sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(1, 0.25), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      color: new THREE.Color(1.6, 1.55, 1.45),
    }));
    this.sunGlow.scale.setScalar(sunSize * 14);
    this.scene.add(this.sunGlow);

    // --- Dünya
    const earthR = SKY_R * 0.9 * Math.tan(THREE.MathUtils.degToRad(EARTH_ANGULAR_DIAMETER_DEG / 2));
    this.earthMat = new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 0.75, metalness: 0 });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(earthR, 64, 32), this.earthMat);
    this.earth.rotation.z = THREE.MathUtils.degToRad(23.4);
    this.scene.add(this.earth);
    // İnce atmosfer kenarı (Dünya'nın kendi atmosferi — Ay'dan mavi bir hale olarak görülür)
    const atm = new THREE.Mesh(
      new THREE.SphereGeometry(earthR * 1.025, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uSun: { value: this.sunDir } },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`,
        fragmentShader: `varying vec3 vN; varying vec3 vV; uniform vec3 uSun;
          void main(){ float rim = pow(1.0 - max(dot(vN, vV), 0.0), 3.0); float lit = smoothstep(-0.2, 0.4, dot(vN, uSun));
            gl_FragColor = vec4(vec3(0.35,0.6,1.0)*rim*lit*1.6, rim*lit); }`,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
      })
    );
    this.earth.add(atm);
    this.sunLight = new THREE.DirectionalLight(0xffffff, 3.2);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  setSun(azDeg, elDeg) {
    dirFromAzEl(azDeg, elDeg, this.sunDir);
    this.sunDisc.position.copy(this.sunDir).multiplyScalar(SKY_R * 0.97);
    this.sunDisc.lookAt(0, 0, 0);
    this.sunGlow.position.copy(this.sunDir).multiplyScalar(SKY_R * 0.96);
    this.sunLight.position.copy(this.earth.position).addScaledVector(this.sunDir, 50);
  }

  setEarth(azDeg, elDeg) {
    dirFromAzEl(azDeg, elDeg, this.earthDir);
    this.earth.position.copy(this.earthDir).multiplyScalar(SKY_R * 0.9);
    this.sunLight.target.position.copy(this.earth.position);
    this.sunLight.position.copy(this.earth.position).addScaledVector(this.sunDir, 50);
  }

  setStars(on, pixelRatio) {
    this.starMat.uniforms.uBright.value = on ? 1 : 0;
    this.starMat.uniforms.uPix.value = pixelRatio;
  }

  render(renderer, mainCamera, dt) {
    this.camera.quaternion.copy(mainCamera.quaternion);
    this.camera.fov = mainCamera.fov;
    this.camera.aspect = mainCamera.aspect;
    this.camera.updateProjectionMatrix();
    this.earth.rotation.y += dt * (2 * Math.PI / 86164); // yıldız günü
    renderer.render(this.scene, this.camera);
  }
}
