// Toz parçacıkları ve yüzey izleri.
// Vakumda toz bulut oluşturmaz, havada asılı kalmaz: her tane kusursuz bir parabol çizer ve
// yere değdiği anda durur (Apollo LRV görüntülerindeki "horoz kuyruğu" yayları).
// Rüzgar ve erozyon olmadığı için ayak izleri milyonlarca yıl kalır (burada son N tanesi tutulur).

import * as THREE from 'three';
import { terrainNormal, terrainHeight } from './heightfield.js';
import { footprintTextures, trackTextures } from './textures.js';

export class Dust {
  constructor(scene, capacity = 12000) {
    this.cap = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.floor = new Float32Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.size = new Float32Array(capacity);
    this.head = 0;
    this.active = 0;
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('psize', this.sizeAttr);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 }, uSun: { value: 1 } },
      vertexShader: `attribute float psize; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
          vA = psize > 0.0 ? 1.0 : 0.0; gl_PointSize = max(1.0, psize*uScale/-mv.z); }`,
      fragmentShader: `varying float vA; uniform float uSun;
        void main(){ if(vA < 0.5) discard; vec2 d = gl_PointCoord-0.5; float r = length(d); if(r>0.5) discard;
          gl_FragColor = vec4(vec3(0.62,0.61,0.59)*uSun, 0.85*smoothstep(0.5,0.2,r)); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, floorY, size = 0.012) {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.floor[i] = floorY;
    this.size[i] = size;
    this.alive[i] = 1;
  }

  // Adım/iniş tozu: ayağın itişiyle öne-yukarı fırlayan taneler
  kick(x, y, z, vx, vz, amount) {
    const n = Math.floor(18 * amount);
    const sp = Math.hypot(vx, vz);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.15 + Math.random() * 0.8) * Math.sqrt(amount);
      const up = (0.2 + Math.random() * 0.9) * Math.sqrt(amount);
      this.emit(
        x + (Math.random() - 0.5) * 0.25, y + 0.03, z + (Math.random() - 0.5) * 0.25,
        Math.cos(a) * s + vx * (0.4 + Math.random() * 0.6) + (sp > 0.1 ? vx / sp : 0) * 0.3,
        up,
        Math.sin(a) * s + vz * (0.4 + Math.random() * 0.6) + (sp > 0.1 ? vz / sp : 0) * 0.3,
        y - 0.1, 0.006 + Math.random() * 0.014
      );
    }
  }

  // Tekerlekten fırlatılan regolit: tekerlek yüzey hızıyla geriye ve yukarı
  roosterTail(x, y, z, fx, fz, vLong, slip, n) {
    const count = 3 + Math.floor(Math.abs(vLong) * 1.5 + slip * 8);
    const dir = Math.sign(vLong);
    const s = Math.abs(vLong) * (1 + slip);
    for (let k = 0; k < count; k++) {
      // Çamurluklar yukarı atılan tanelerin çoğunu keser: alçak açılı yaylar kalır
      const el = 0.25 + Math.random() * 0.7;      // kalkış açısı (rad)
      const sp = s * (0.3 + Math.random() * 0.5);
      const lat = (Math.random() - 0.5) * 0.5 * sp;
      const back = -dir * Math.cos(el) * sp;
      // araç hızına göre: tane zeminde duran tekerlek temas noktasından ayrılır
      this.emit(
        x - fx * 0.3 * dir + (Math.random() - 0.5) * 0.2, y + 0.05 + Math.random() * 0.1, z - fz * 0.3 * dir,
        fx * (back + vLong) - fz * lat, Math.sin(el) * sp, fz * (back + vLong) + fx * lat,
        y - 0.3, 0.006 + Math.random() * 0.012
      );
    }
  }

  update(dt, g) {
    const p = this.pos, v = this.vel;
    for (let i = 0; i < this.cap; i++) {
      if (!this.alive[i]) continue;
      v[i * 3 + 1] -= g * dt;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (p[i * 3 + 1] < this.floor[i]) {
        this.alive[i] = 0;
        this.size[i] = 0;
      }
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  // Parçacıklar yere değince sabit zemin tahmini yerine gerçek zemin yüksekliğine göre öldürülür
  refineFloors() {
    for (let k = 0; k < 200; k++) {
      const i = Math.floor(Math.random() * this.cap);
      if (this.alive[i] && this.vel[i * 3 + 1] < 0) this.floor[i] = terrainHeight(this.pos[i * 3], this.pos[i * 3 + 2]);
    }
  }
}

const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _n = new THREE.Vector3();
const _x = new THREE.Vector3(), _z = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

class DecalSet {
  constructor(scene, capacity, w, l, textures, color) {
    const geo = new THREE.PlaneGeometry(w, l);
    geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({
      color, roughness: 1, metalness: 0,
      normalMap: textures.normal, alphaMap: textures.alphaMap, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.mat.normalScale.set(1.4, 1.4);
    this.mesh = new THREE.InstancedMesh(geo, this.mat, capacity);
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.cap = capacity;
    this.head = 0;
    scene.add(this.mesh);
  }

  add(x, z, yaw, groundY) {
    terrainNormal(x, z, _n, 0.15);
    _z.set(Math.sin(yaw), 0, Math.cos(yaw));
    _z.addScaledVector(_n, -_z.dot(_n)).normalize();
    _x.crossVectors(_n, _z).normalize();
    _m.makeBasis(_x, _n, _z);
    _p.set(x, (groundY ?? terrainHeight(x, z)) + 0.004, z);
    _m.setPosition(_p);
    this.mesh.setMatrixAt(this.head, _m);
    this.head = (this.head + 1) % this.cap;
    this.mesh.count = Math.min(this.cap, this.mesh.count + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Prints {
  constructor(scene, regolithColor) {
    this.footSet = new DecalSet(scene, 5000, 0.16, 0.34, footprintTextures(), regolithColor);
    this.trackSet = new DecalSet(scene, 9000, 0.25, 0.32, trackTextures(), regolithColor);
  }

  footprint(x, z, yaw, side) {
    const ox = Math.cos(yaw) * 0.13 * side, oz = -Math.sin(yaw) * 0.13 * side;
    this.footSet.add(x + ox, z + oz, yaw);
  }

  track(x, z, yaw) {
    this.trackSet.add(x, z, yaw);
  }
}
