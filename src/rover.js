// Apollo Ay Aracı (LRV): 6 serbestlik dereceli rijit gövde + 4 yaylı-sönümlü tekerlek (raycast araç modeli).
// - Dört tekerlekten çekiş, dört tekerlekten yönlendirme (ön ve arka ters yönde → 3.1 m dönüş yarıçapı)
// - Her tekerlekte 190 W DC motor, hız kontrolcüsü ~3.6 m/s ile sınırlar
// - Lastik kuvvetleri sürtünme dairesiyle sınırlı: F ≤ μ·N. Düşük yerçekimi → düşük N → kolay savrulma
// - Yumuşak süspansiyon + 1/6 g → araç tümseklerde havalanır (Apollo 16 "Grand Prix" görüntüleri)

import * as THREE from 'three';
import { LRV, ASTRONAUT } from './constants.js';
import { terrainHeight, terrainNormal } from './heightfield.js';
import { groundHeight } from './rocks.js';

const REST = 0.36;          // süspansiyon serbest uzunluğu (bağlantı → tekerlek merkezi)
const MOUNT_Y = -0.12;
const STEER_MAX = THREE.MathUtils.degToRad(21);
const F_STALL = 115;        // N — tekerlek başına kalkış kuvveti (25° eğim tırmanabilir)
const C_RR = 0.06;          // regolitte yuvarlanma direnci katsayısı

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _r = new THREE.Vector3();
const _up = new THREE.Vector3(), _fw = new THREE.Vector3(), _lw = new THREE.Vector3(), _n = new THREE.Vector3();
const _f = new THREE.Vector3(), _cp = new THREE.Vector3(), _m = new THREE.Vector3(), _t = new THREE.Vector3();
const _m3 = new THREE.Matrix3(), _rot = new THREE.Matrix3(), _q = new THREE.Quaternion();
const _m4 = new THREE.Matrix4(), _bf = new THREE.Vector3();

export class Rover {
  constructor() {
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3();
    this.force = new THREE.Vector3();
    this.torque = new THREE.Vector3();
    this.steer = 0;
    this.throttle = 0;
    this.occupied = false;
    this.wheels = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      this.wheels.push({
        local: new THREE.Vector3(sx * LRV.track / 2, MOUNT_Y, sz * LRV.wheelBase / 2),
        front: sz > 0, side: sx,
        comp: 0, prevComp: 0, contact: false, load: 0, spin: 0, spinVel: 0, slip: 0,
        distSinceTrack: 0, steerAngle: 0,
      });
    }
    this.chassisPts = [];
    for (const x of [-0.95, 0.95]) for (const y of [-0.3, 0.55]) for (const z of [-1.45, 1.45]) this.chassisPts.push(new THREE.Vector3(x, y, z));
    this.events = { track: () => {}, dust: () => {} };
    this.model = new RoverModel();
    this.airborneT = 0;
    this.maxAir = 0;
    this.odometer = 0;
  }

  get mass() { return LRV.mass + (this.occupied ? ASTRONAUT.bodyMass + ASTRONAUT.suitMass : 0); }

  place(x, z, yaw) {
    this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.pos.set(x, terrainHeight(x, z) + LRV.wheelRadius + REST - MOUNT_Y - 0.05, z);
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
  }

  // Devrilirse düzelt
  rightUp() {
    const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    this.place(this.pos.x, this.pos.z, e.y);
  }

  invInertiaWorld(out) {
    const M = this.mass;
    const W = 2.0, H = 0.7, L = 3.0;
    const ix = (M / 12) * (H * H + L * L), iy = (M / 12) * (W * W + L * L), iz = (M / 12) * (W * W + H * H);
    _rot.setFromMatrix4(_m4.makeRotationFromQuaternion(this.quat));
    const R = _rot.elements;
    // R · diag(1/I) · Rᵀ
    const d = [1 / ix, 1 / iy, 1 / iz];
    const o = out.elements;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += R[k * 3 + i] * d[k] * R[k * 3 + j];
      o[j * 3 + i] = s;
    }
    return out;
  }

  applyForceAt(F, point) {
    this.force.add(F);
    _r.subVectors(point, this.pos);
    this.torque.add(_t.crossVectors(_r, F));
  }

  pointVelocity(point, out) {
    _r.subVectors(point, this.pos);
    return out.crossVectors(this.angVel, _r).add(this.vel);
  }

  update(dt, input, world) {
    const g = world.g;
    const M = this.mass;
    const mu = LRV.wheelFriction;
    // Yay: statik yükte ~9 cm çökme (Ay'da). Kritik sönümün ~%35'i.
    const k = ((M * 1.625) / 4) / 0.09;
    const cd = 2 * 0.35 * Math.sqrt(k * M / 4);

    // Sürücü girdisi (T-kolu)
    const tIn = this.occupied ? input.throttle : 0;
    const sIn = this.occupied ? input.steer : 0;
    this.throttle += (tIn - this.throttle) * Math.min(1, dt * 4);
    this.steer += (sIn - this.steer) * Math.min(1, dt * 2.5);
    const brake = this.occupied ? input.brake : true;

    this.force.set(0, -M * g, 0);
    this.torque.set(0, 0, 0);

    _up.set(0, 1, 0).applyQuaternion(this.quat);
    const bodyFwd = _bf.set(0, 0, 1).applyQuaternion(this.quat);
    const fwdSpeed = this.vel.dot(bodyFwd);
    let anyContact = false;

    for (const wh of this.wheels) {
      wh.steerAngle = (wh.front ? 1 : -1) * this.steer * STEER_MAX;
      const mount = _w.copy(wh.local).applyQuaternion(this.quat).add(this.pos);
      const wcx = mount.x - _up.x * REST, wcy = mount.y - _up.y * REST, wcz = mount.z - _up.z * REST;
      const gh = groundHeight(wcx, wcz);
      const bottom = wcy - LRV.wheelRadius;
      let c = (gh - bottom) / Math.max(0.3, _up.y);
      wh.prevComp = wh.comp;
      if (c <= 0) {
        wh.contact = false;
        wh.comp = 0;
        wh.load = 0;
        wh.spinVel *= 0.995;
        wh.spin += wh.spinVel * dt;
        continue;
      }
      anyContact = true;
      wh.contact = true;
      wh.comp = Math.min(c, LRV.suspensionTravel + 0.12);
      _cp.set(wcx, gh, wcz);
      const vp = this.pointVelocity(_cp, _v);
      const dcdt = -vp.dot(_up);
      let Fs = k * c + cd * dcdt;
      if (c > LRV.suspensionTravel) {
        // tampon (bump stop)
        const e = c - LRV.suspensionTravel;
        Fs += k * 25 * e + cd * 4 * Math.max(0, dcdt);
      }
      Fs = Math.max(0, Fs);
      wh.load = Fs;

      terrainNormal(wcx, wcz, _n, 0.3);
      _fw.copy(bodyFwd).applyAxisAngle(_up, wh.steerAngle);
      _fw.addScaledVector(_n, -_fw.dot(_n)).normalize();
      _lw.crossVectors(_n, _fw).normalize();
      const vLong = vp.dot(_fw);
      const vLat = vp.dot(_lw);
      const N = Fs * Math.max(0, _n.dot(_up));

      // Boylamsal: motor, fren, yuvarlanma direnci
      let Fl = 0;
      const wantDir = Math.sign(this.throttle);
      const braking = brake || (Math.abs(this.throttle) > 0.05 && Math.sign(vLong) !== wantDir && Math.abs(vLong) > 0.3);
      if (braking) {
        Fl = -Math.sign(vLong) * Math.min(Math.abs(vLong) * M * 2, mu * N * 0.9);
      } else if (Math.abs(this.throttle) > 0.02) {
        const vAbs = Math.abs(vLong);
        const vmax = LRV.maxSpeed * Math.abs(this.throttle) * (this.throttle < 0 ? 0.4 : 1);
        if (vAbs < vmax || Math.sign(vLong) !== wantDir) {
          Fl = wantDir * Math.min(F_STALL, LRV.motorPower / Math.max(vAbs, 0.3)) * Math.min(1, Math.abs(this.throttle) * 1.5);
          Fl *= Math.min(1, (vmax - vAbs) / 0.3 + 0.1);
        }
      }
      Fl -= Math.tanh(vLong * 4) * C_RR * N;

      // Yanal: kayma açısına orantılı, doygunlukta sürtünme sınırı
      let Ft = -vLat * N * 6 / Math.max(0.6, Math.abs(vLong) * 0.8 + 0.2);
      Ft = Math.max(-mu * N * 1.5, Math.min(mu * N * 1.5, Ft));
      // Sürtünme dairesi
      const tot = Math.hypot(Fl, Ft);
      const lim = mu * N;
      wh.slip = tot > lim ? 1 - lim / tot : 0;
      if (tot > lim && tot > 0) { Fl *= lim / tot; Ft *= lim / tot; }

      _f.copy(_up).multiplyScalar(Fs).addScaledVector(_fw, Fl).addScaledVector(_lw, Ft);
      this.applyForceAt(_f, _cp);

      // Tekerlek dönüşü (görsel) — patinajda daha hızlı döner
      const drivenSpin = vLong / LRV.wheelRadius;
      const target = drivenSpin + (braking ? 0 : wh.slip * Math.sign(this.throttle) * 6);
      wh.spinVel = braking && Math.abs(vLong) < 0.2 ? 0 : target;
      wh.spin += wh.spinVel * dt;

      // Tekerlek izi + toz
      const ds = Math.abs(vLong) * dt;
      wh.distSinceTrack += ds;
      if (wh.distSinceTrack > 0.3) {
        wh.distSinceTrack = 0;
        this.events.track(_cp.x, _cp.z, Math.atan2(_fw.x, _fw.z), wh);
      }
      if (Math.abs(vLong) > 0.4 && Math.random() < dt * 60 * Math.min(1, Math.abs(vLong) / 3)) {
        this.events.dust(_cp.x, gh, _cp.z, _fw.x, _fw.z, vLong, wh.slip, _n);
      }
    }

    // Gövde-zemin teması (devrilme / tampon sürtme)
    for (const lp of this.chassisPts) {
      const wp = _w.copy(lp).applyQuaternion(this.quat).add(this.pos);
      const gh = terrainHeight(wp.x, wp.z);
      const pen = gh - wp.y;
      if (pen > 0) {
        const vp = this.pointVelocity(wp, _v);
        const Fn = Math.max(0, k * 12 * pen - cd * 3 * vp.y);
        _f.set(-vp.x * 0.6 * Fn / Math.max(0.5, Math.hypot(vp.x, vp.z) * 3), Fn, -vp.z * 0.6 * Fn / Math.max(0.5, Math.hypot(vp.x, vp.z) * 3));
        this.applyForceAt(_f, wp);
      }
    }

    // Yarı-örtük Euler entegrasyonu
    this.vel.addScaledVector(this.force, dt / M);
    this.invInertiaWorld(_m3);
    this.angVel.add(_t.copy(this.torque).applyMatrix3(_m3).multiplyScalar(dt));
    // Çok küçük yapısal sönüm (sayısal kararlılık — hava direnci değil)
    this.angVel.multiplyScalar(1 - 0.02 * dt);
    this.pos.addScaledVector(this.vel, dt);
    const wl = this.angVel.length();
    if (wl > 1e-9) {
      _q.setFromAxisAngle(_t.copy(this.angVel).divideScalar(wl), wl * dt);
      this.quat.premultiply(_q).normalize();
    }

    if (!anyContact) {
      this.airborneT += dt;
      this.maxAir = Math.max(this.maxAir, this.airborneT);
    } else this.airborneT = 0;
    this.odometer += Math.abs(fwdSpeed) * dt;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get upright() {
    return _up.set(0, 1, 0).applyQuaternion(this.quat).y;
  }

  // Astronot çarpışması için basit engel daireleri
  obstacles() {
    const f = _m.set(0, 0, 1).applyQuaternion(this.quat);
    const out = [];
    for (const s of [-0.7, 0.7]) {
      out.push({ x: this.pos.x + f.x * s, z: this.pos.z + f.z * s, r: 0.95, top: this.pos.y + 0.5, bottom: this.pos.y - 1 });
    }
    return out;
  }

  syncModel() {
    this.model.sync(this);
  }
}

// ------------------------------------------------------------------ görsel model

function wheelTexture() {
  // Çinko kaplı piyano teli örgü + titanyum çıta (chevron) desen
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#9a9a96';
  ctx.lineWidth = 1.2;
  for (let i = -128; i < 512 + 128; i += 7) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 128, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, 128); ctx.lineTo(i + 128, 0); ctx.stroke();
  }
  ctx.strokeStyle = '#c8c8c2';
  ctx.lineWidth = 5;
  for (let i = 0; i < 512; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 10); ctx.lineTo(i + 14, 64); ctx.lineTo(i, 118); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class RoverModel {
  constructor() {
    const alu = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.45, metalness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.7, metalness: 0.3 });
    const fender = new THREE.MeshStandardMaterial({ color: 0x6f7d92, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x9aa8a0, roughness: 0.9 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a040, roughness: 0.3, metalness: 1 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.6 });
    const mesh = new THREE.MeshStandardMaterial({ map: wheelTexture(), roughness: 0.55, metalness: 0.6 });

    const g = new THREE.Group();
    this.group = g;
    const add = (parent, geo, m, x, y, z) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    // Şasi (katlanır alüminyum çerçeve)
    add(g, new THREE.BoxGeometry(1.2, 0.08, 2.6), alu, 0, 0, 0);
    add(g, new THREE.BoxGeometry(1.25, 0.04, 2.9), dark, 0, -0.06, 0);
    for (const x of [-0.62, 0.62]) add(g, new THREE.BoxGeometry(0.05, 0.12, 2.9), alu, x, 0.02, 0);
    // Koltuklar
    for (const x of [-0.35, 0.35]) {
      add(g, new THREE.BoxGeometry(0.5, 0.05, 0.5), seatMat, x, 0.2, -0.1);
      add(g, new THREE.BoxGeometry(0.5, 0.45, 0.05), seatMat, x, 0.42, -0.36);
      add(g, new THREE.BoxGeometry(0.04, 0.2, 0.04), alu, x - 0.23, 0.1, -0.1);
      add(g, new THREE.BoxGeometry(0.04, 0.2, 0.04), alu, x + 0.23, 0.1, -0.1);
    }
    // Kontrol konsolu + T-kolu
    add(g, new THREE.BoxGeometry(0.35, 0.3, 0.1), dark, 0, 0.48, 0.45);
    add(g, new THREE.BoxGeometry(0.3, 0.2, 0.02), gold, 0, 0.5, 0.505);
    add(g, new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), alu, 0, 0.25, 0.45);
    add(g, new THREE.CylinderGeometry(0.015, 0.015, 0.22, 8), dark, 0, 0.35, 0.18).rotation.x = 0.3;
    // Ön: yüksek kazançlı şemsiye anten, TV kamerası, alçak kazançlı anten
    // Yüksek kazançlı şemsiye anten: Dünya'ya (gökte yüksekte) bakacak şekilde yukarı dönük
    add(g, new THREE.CylinderGeometry(0.02, 0.02, 1.25, 8), alu, -0.55, 0.68, 0.95);
    const dish = add(g, new THREE.ConeGeometry(0.46, 0.16, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xdedcd2, roughness: 0.5, side: THREE.DoubleSide }), -0.55, 1.36, 0.95);
    dish.rotation.x = Math.PI - 0.45;
    add(g, new THREE.CylinderGeometry(0.03, 0.05, 0.9, 8), alu, 0.45, 0.55, 1.1);
    add(g, new THREE.BoxGeometry(0.16, 0.14, 0.26), white, 0.1, 0.52, 1.2);
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10), dark, 0.1, 0.52, 1.36).rotation.x = Math.PI / 2;
    // Arka: alet taşıyıcı palet
    add(g, new THREE.BoxGeometry(1.0, 0.45, 0.5), alu, 0, 0.25, -1.15);
    add(g, new THREE.BoxGeometry(0.9, 0.3, 0.3), white, 0, 0.55, -1.2);
    // Ön elektronik (termal ayna radyatör)
    add(g, new THREE.BoxGeometry(1.0, 0.18, 0.35), white, 0, 0.12, 1.2);
    add(g, new THREE.BoxGeometry(0.4, 0.02, 0.3), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 1 }), 0, 0.22, 1.2);

    // Tekerlekler
    this.wheelGroups = [];
    const wheelGeo = new THREE.CylinderGeometry(LRV.wheelRadius, LRV.wheelRadius, 0.23, 32, 1, true);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.2, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.TorusGeometry(LRV.wheelRadius - 0.02, 0.012, 6, 32);
    rimGeo.rotateY(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const steer = new THREE.Group();
      g.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);
      add(spin, wheelGeo, mesh, 0, 0, 0);
      add(spin, hubGeo, dark, 0, 0, 0);
      add(spin, rimGeo, alu, 0.1, 0, 0);
      add(spin, rimGeo, alu, -0.1, 0, 0);
      for (let s = 0; s < 6; s++) {
        const sp = add(spin, new THREE.BoxGeometry(0.02, LRV.wheelRadius * 1.9, 0.02), alu, 0, 0, 0);
        sp.rotation.x = (s / 6) * Math.PI;
      }
      // Çamurluk (tekerlekle birlikte yönlenir, dönmez)
      const fg = new THREE.CylinderGeometry(LRV.wheelRadius + 0.07, LRV.wheelRadius + 0.07, 0.3, 20, 1, true, 0, Math.PI * 0.85);
      fg.rotateZ(Math.PI / 2);
      const fd = add(steer, fg, fender, 0, 0, 0);
      fd.rotation.x = -Math.PI * 0.42;
      this.wheelGroups.push({ steer, spin });
    }
    // Sürücü (oturan astronot) — ana sahnede ayrıca eklenir
    this.seatOffset = new THREE.Vector3(0.35, 0.2, -0.1); // komutan solda oturur
  }

  sync(r) {
    this.group.position.copy(r.pos);
    this.group.quaternion.copy(r.quat);
    for (let i = 0; i < 4; i++) {
      const wh = r.wheels[i];
      const wg = this.wheelGroups[i];
      wg.steer.position.set(wh.local.x, wh.local.y - (REST - wh.comp), wh.local.z);
      wg.steer.rotation.y = wh.steerAngle;
      wg.spin.rotation.x = wh.spin;
    }
  }
}
