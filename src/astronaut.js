// Astronot: fizik (yürüme, seke seke koşma, sıçrama, kayma) ve A7L-B giysili görsel model.

import * as THREE from 'three';
import { ASTRONAUT, MOON } from './constants.js';
import { terrainNormal } from './heightfield.js';
import { groundHeight, forEachRockNear } from './rocks.js';
import { astronautMass, jumpTakeoffSpeed, walkSpeed, runSpeed, maxGroundAccel } from './physics.js';

const _n = new THREE.Vector3();
const STEP_UP = 0.4;         // m — üstüne basılabilecek en yüksek kaya
const MAX_CHARGE_T = 0.45;   // s — tam çömelme süresi

export class Astronaut {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.onGround = true;
    this.yaw = 0;                 // gövde yönü
    this.charging = false;
    this.chargeT = 0;
    this.stanceT = 0;
    this.distSinceStep = 0;
    this.footSide = 1;
    this.phase = 0;               // yürüyüş animasyonu
    this.stumbleT = 0;
    this.sliding = false;
    this.flight = { active: false, t: 0, startY: 0, maxY: 0, lastHeight: 0, lastTime: 0, lastDist: 0, sx: 0, sz: 0 };
    this.lastImpact = 0;
    this.events = { footprint: () => {}, dust: () => {}, land: () => {}, step: () => {} };
    this.model = new AstronautModel();
  }

  place(x, z) {
    this.pos.set(x, groundHeight(x, z), z);
    this.vel.set(0, 0, 0);
    this.onGround = true;
  }

  get mass() { return astronautMass(this.suit); }

  update(dt, input, world) {
    const g = world.g;
    this.suit = world.suit;
    const p = this.pos, v = this.vel;
    const vW = walkSpeed(g), vR = runSpeed(g);

    if (this.onGround) {
      terrainNormal(p.x, p.z, _n, 0.3);
      const cosT = _n.y;
      // yerçekiminin eğim boyunca yatay bileşeni
      const sx = g * _n.y * _n.x, sz = g * _n.y * _n.z;
      let tvx = 0, tvz = 0;
      const canControl = this.stumbleT <= 0 && !this.charging;
      if (canControl && (input.x !== 0 || input.z !== 0)) {
        const target = input.run ? vR : vW;
        tvx = input.x * target;
        tvz = input.z * target;
      }
      // İstenen ivme + eğimi dengelemek için gereken sürtünme
      const tau = 0.2;
      let ax = (tvx - v.x) / tau - sx;
      let az = (tvz - v.z) / tau - sz;
      const amax = maxGroundAccel(g, this.suit, cosT) * (this.stumbleT > 0 ? 0.6 : 1);
      const al = Math.hypot(ax, az);
      this.sliding = false;
      if (al > amax) {
        ax *= amax / al; az *= amax / al;
        // Eğim sürtünme sınırını aşıyorsa (tanθ > μ) astronot kayar
        if (Math.hypot(sx, sz) > amax * 0.98) this.sliding = true;
      }
      v.x += (ax + sx) * dt;
      v.z += (az + sz) * dt;

      const hs = Math.hypot(v.x, v.z);
      if (hs > 0.05 && canControl && (input.x || input.z)) {
        const targetYaw = Math.atan2(v.x, v.z);
        let dy = targetYaw - this.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * Math.min(1, dt * 6);
      }

      // Sıçrama: basılı tut → çömel, bırak → it
      if (input.jump && this.stumbleT <= 0) {
        this.charging = true;
        this.chargeT = Math.min(MAX_CHARGE_T, this.chargeT + dt);
      } else if (this.charging) {
        const charge = Math.max(0.3, this.chargeT / MAX_CHARGE_T);
        const v0 = jumpTakeoffSpeed(g, this.suit, charge);
        this.charging = false;
        this.chargeT = 0;
        if (v0 > 0) {
          v.y = v0;
          if (input.x || input.z) {
            // Öne doğru sıçrama: itme vektörü ~35° öne eğik
            v.x += input.x * v0 * 0.55;
            v.z += input.z * v0 * 0.55;
          }
          this.takeoff('jump');
        } else {
          this.events.land(0, 'cant');
        }
      }

      // Seke seke koşma (lope): yeterli hızda her adım kısa bir uçuş fazı içerir
      this.stanceT += dt;
      if (this.onGround && input.run && hs > vW * 1.05 && canControl) {
        const stance = 0.16;
        if (this.stanceT > stance) {
          v.y = Math.max(v.y, 0.28 + 0.34 * Math.min(1, hs / vR));
          this.takeoff('lope');
        }
      }

      // Yürüyüş adımları → ayak izi
      if (this.onGround) {
        this.distSinceStep += hs * dt;
        const stride = 0.45 + 0.35 * Math.min(1, hs / vW);
        this.phase += (hs * dt) / stride * Math.PI;
        if (this.distSinceStep > stride && hs > 0.08) {
          this.distSinceStep = 0;
          this.footSide *= -1;
          this.events.footprint(p.x, p.z, this.yaw, this.footSide);
          this.events.dust(p.x, p.y, p.z, v.x, v.z, 0.5);
          this.events.step(0.35);
        }
      }
    } else {
      // Serbest düşüş: hava yok → sürüklenme yok, havada yön değiştirmek imkânsız
      v.y -= g * dt;
      const f = this.flight;
      f.t += dt;
      if (p.y > f.maxY) f.maxY = p.y;
      this.phase += dt * 1.2;
    }

    if (this.stumbleT > 0) this.stumbleT -= dt;

    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;

    this.collide(world.obstacles);

    const gh = groundHeight(p.x, p.z);
    if (p.y <= gh) {
      if (!this.onGround) this.land(gh, g);
      p.y = gh;
      terrainNormal(p.x, p.z, _n, 0.3);
      // Zemin boyunca hareket: dikey hız eğimi izler
      v.y = -(_n.x * v.x + _n.z * v.z) / _n.y;
    } else if (this.onGround) {
      // Tümsek tepesinde yerçekiminin çekebileceğinden hızlı alçalan zemin → havalanma
      if (p.y - gh < 0.035 && v.y <= 0.05) {
        p.y = gh;
      } else {
        this.takeoff('ballistic');
      }
    }
  }

  takeoff(kind) {
    this.onGround = false;
    this.stanceT = 0;
    const f = this.flight;
    f.active = true;
    f.kind = kind;
    f.t = 0;
    f.startY = this.pos.y;
    f.maxY = this.pos.y;
    f.sx = this.pos.x;
    f.sz = this.pos.z;
    if (kind === 'jump') this.events.dust(this.pos.x, this.pos.y, this.pos.z, this.vel.x * 0.3, this.vel.z * 0.3, 1.2);
  }

  land(gh, g) {
    const v = this.vel;
    const impact = Math.max(0, -v.y);
    this.lastImpact = impact;
    this.onGround = true;
    this.stanceT = 0;
    const f = this.flight;
    if (f.active && f.kind === 'ballistic' && f.t < 0.3) {
      // Küçük tümsekten kısa havalanma: normal adım gibi davran
      f.active = false;
      return;
    }
    if (f.active) {
      if (f.kind !== 'lope' || f.maxY - f.startY > 0.25) {
        f.lastHeight = f.maxY - f.startY;
        f.lastTime = f.t;
        f.lastDist = Math.hypot(this.pos.x - f.sx, this.pos.z - f.sz);
        f.lastKind = f.kind;
      }
      f.active = false;
    }
    // Ayak izi: sıçramada iki ayak yan yana, koşmada tek ayak
    if (f.kind === 'lope') {
      this.footSide *= -1;
      this.events.footprint(this.pos.x, this.pos.z, this.yaw, this.footSide);
    } else {
      this.events.footprint(this.pos.x, this.pos.z, this.yaw, 1);
      this.events.footprint(this.pos.x, this.pos.z, this.yaw, -1);
    }
    const dustAmt = Math.min(3, 0.4 + impact * 0.8);
    this.events.dust(this.pos.x, gh, this.pos.z, v.x, v.z, dustAmt);
    this.events.step(Math.min(1, 0.3 + impact * 0.3));
    // Eşdeğer düşme yüksekliği (Dünya): h = v²/(2·9.81). ~0.6 m'den sert iniş dengesizlik yaratır.
    if (impact > 3.4) {
      this.stumbleT = Math.min(2.5, 0.6 + (impact - 3.4) * 0.5);
      this.events.land(impact, 'hard');
    }
  }

  collide(obstacles) {
    const p = this.pos, v = this.vel;
    const feet = p.y;
    forEachRockNear(p.x, p.z, 2.5, (r) => {
      const top = r.cy + r.ky * r.r;
      if (top - feet < STEP_UP) return;
      if (r.cy - r.ky * r.r > feet + 1.8) return;
      const dx = p.x - r.x, dz = p.z - r.z;
      const d = Math.hypot(dx, dz);
      const minD = r.r + 0.18;
      if (d < minD && d > 1e-6) {
        const nx = dx / d, nz = dz / d;
        p.x = r.x + nx * minD;
        p.z = r.z + nz * minD;
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) { v.x -= vn * nx * 1.2; v.z -= vn * nz * 1.2; }
      }
    });
    for (const o of obstacles) {
      if (feet > o.top || feet + 1.8 < o.bottom) continue;
      const dx = p.x - o.x, dz = p.z - o.z;
      const d = Math.hypot(dx, dz);
      const minD = o.r + ASTRONAUT.radius;
      if (d < minD && d > 1e-6) {
        const nx = dx / d, nz = dz / d;
        p.x = o.x + nx * minD;
        p.z = o.z + nz * minD;
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) { v.x -= vn * nx * 1.2; v.z -= vn * nz * 1.2; }
      }
    }
  }

  syncModel(dt, world) {
    this.model.pose(this, dt, world);
  }
}

// ------------------------------------------------------------------ görsel model

function mat(color, rough = 0.85, metal = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}

export class AstronautModel {
  constructor() {
    const suit = mat(0xe9e6de, 0.9);
    const suitDark = mat(0xb9b5ac, 0.9);
    const gray = mat(0x6e6e6e, 0.7, 0.2);
    const red = mat(0xb02020, 0.8);
    const blue = mat(0x2b3d6b, 0.7);
    const visor = new THREE.MeshStandardMaterial({ color: 0xd4a53a, roughness: 0.08, metalness: 1.0 });
    const helmetShell = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3, metalness: 0.1 });
    const boot = mat(0xd8d4ca, 0.95);

    const g = new THREE.Group();
    this.group = g;
    const body = new THREE.Group();
    this.body = body;
    g.add(body);
    const add = (parent, geo, material, x, y, z) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Gövde (pelvis pivotu 0.95 m)
    const pelvis = new THREE.Group();
    pelvis.position.y = 0.95;
    body.add(pelvis);
    this.pelvis = pelvis;
    add(pelvis, new THREE.CapsuleGeometry(0.2, 0.12, 6, 12), suit, 0, 0.05, 0).scale.set(1.15, 1, 0.85);
    const torso = new THREE.Group();
    torso.position.y = 0.12;
    pelvis.add(torso);
    this.torso = torso;
    add(torso, new THREE.CapsuleGeometry(0.24, 0.32, 6, 14), suit, 0, 0.3, 0).scale.set(1.12, 1, 0.82);
    // Göğüs kontrol ünitesi (RCU)
    add(torso, new THREE.BoxGeometry(0.26, 0.16, 0.1), gray, 0, 0.36, 0.23);
    add(torso, new THREE.BoxGeometry(0.08, 0.04, 0.02), blue, -0.06, 0.4, 0.285);
    // PLSS sırt çantası + OPS
    add(torso, new THREE.BoxGeometry(0.5, 0.64, 0.24), suit, 0, 0.36, -0.27);
    add(torso, new THREE.BoxGeometry(0.46, 0.16, 0.2), suitDark, 0, 0.75, -0.25);
    add(torso, new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), gray, 0.2, 0.9, -0.32);
    // Kask
    const head = new THREE.Group();
    head.position.y = 0.72;
    torso.add(head);
    this.head = head;
    add(head, new THREE.CylinderGeometry(0.2, 0.22, 0.06, 20), gray, 0, -0.02, 0);
    add(head, new THREE.SphereGeometry(0.2, 24, 18), helmetShell, 0, 0.18, 0);
    const vis = add(head, new THREE.SphereGeometry(0.205, 24, 18, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.2, Math.PI * 0.45), visor, 0, 0.18, 0);
    this.visorMesh = vis;

    // Kollar
    const mkArm = (side) => {
      const sh = new THREE.Group();
      sh.position.set(side * 0.3, 0.52, 0);
      torso.add(sh);
      add(sh, new THREE.SphereGeometry(0.1, 12, 10), suit, 0, 0, 0);
      add(sh, new THREE.CapsuleGeometry(0.075, 0.2, 4, 10), suit, 0, -0.17, 0);
      if (side < 0) add(sh, new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12), red, 0, -0.08, 0);
      const el = new THREE.Group();
      el.position.y = -0.32;
      sh.add(el);
      add(el, new THREE.CapsuleGeometry(0.068, 0.2, 4, 10), suit, 0, -0.14, 0);
      add(el, new THREE.CylinderGeometry(0.07, 0.07, 0.04, 12), gray, 0, -0.27, 0);
      add(el, new THREE.SphereGeometry(0.065, 10, 8), blue, 0, -0.33, 0).scale.set(1, 1.3, 0.8);
      return { sh, el };
    };
    this.armL = mkArm(-1);
    this.armR = mkArm(1);

    // Bacaklar (kalça pivotları pelvis'te)
    const mkLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.12, -0.05, 0);
      pelvis.add(hip);
      add(hip, new THREE.CapsuleGeometry(0.1, 0.26, 4, 10), suit, 0, -0.21, 0);
      const knee = new THREE.Group();
      knee.position.y = -0.44;
      hip.add(knee);
      add(knee, new THREE.CapsuleGeometry(0.09, 0.26, 4, 10), suit, 0, -0.2, 0);
      // Ay botu (overshoe)
      const foot = new THREE.Group();
      foot.position.y = -0.42;
      knee.add(foot);
      add(foot, new THREE.BoxGeometry(0.15, 0.12, 0.32), boot, 0, -0.03, 0.05);
      add(foot, new THREE.BoxGeometry(0.155, 0.03, 0.33), gray, 0, -0.09, 0.05);
      return { hip, knee, foot };
    };
    this.legL = mkLeg(-1);
    this.legR = mkLeg(1);
    this.crouch = 0;
    this.lean = 0;
  }

  // LRV koltuğunda oturma pozu
  seated(worldPos, quat, steer) {
    this.group.position.copy(worldPos);
    this.group.quaternion.copy(quat);
    this.pelvis.position.y = 0.95;
    this.pelvis.rotation.x = 0;
    this.torso.rotation.x = -0.12;
    for (const leg of [this.legL, this.legR]) {
      leg.hip.rotation.x = -1.45;
      leg.knee.rotation.x = 1.25;
      leg.foot.rotation.x = 0.2;
    }
    // Sağ el (araç ortasına bakan) T-kolunda
    this.armL.sh.rotation.set(-0.7, 0, -0.35 - steer * 0.15);
    this.armL.el.rotation.x = -0.9;
    this.armR.sh.rotation.set(-0.3, 0, 0.3);
    this.armR.el.rotation.x = -0.9;
  }

  pose(a, dt, world) {
    const g = this.group;
    g.quaternion.identity();
    g.position.copy(a.pos);
    g.rotation.y = a.yaw;
    const hs = Math.hypot(a.vel.x, a.vel.z);
    const k = Math.min(1, dt * 10);

    let crouchT = 0;
    if (a.charging) crouchT = Math.min(1, a.chargeT / 0.45) * (a.suit ? 0.16 : 0.32);
    if (a.onGround && a.stanceT < 0.12 && a.lastImpact > 0.8) crouchT = Math.max(crouchT, Math.min(0.2, a.lastImpact * 0.05) * (1 - a.stanceT / 0.12));
    this.crouch += (crouchT - this.crouch) * k;

    // Öne eğilme: ivmelenirken gövde öne yatar (Apollo astronotlarının "ileri eğik" duruşu)
    const leanT = Math.min(0.35, hs * 0.12) + (a.stumbleT > 0 ? 0.25 * Math.sin(a.stumbleT * 9) : 0);
    this.lean += (leanT - this.lean) * k;

    const ph = a.phase;
    let swing = Math.min(0.55, hs * 0.35);
    if (!a.onGround && a.flight.kind === 'jump') swing = 0.05;
    const sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
    const bend = (s) => Math.max(0, -Math.cos(s)) * 0.5 * swing * 1.6;
    const c = this.crouch;
    const kneeC = c * 5.2;

    this.pelvis.position.y = 0.95 - c - (a.onGround ? 0 : -0.02);
    this.pelvis.rotation.x = this.lean * 0.4;
    this.torso.rotation.x = this.lean * 0.6 + c * 0.9;
    this.legL.hip.rotation.x = -(sL * swing) - kneeC * 0.5 - this.lean * 0.4;
    this.legR.hip.rotation.x = -(sR * swing) - kneeC * 0.5 - this.lean * 0.4;
    this.legL.knee.rotation.x = bend(ph) + kneeC;
    this.legR.knee.rotation.x = bend(ph + Math.PI) + kneeC;
    this.legL.foot.rotation.x = -kneeC * 0.5;
    this.legR.foot.rotation.x = -kneeC * 0.5;
    // Basınçlı giysi kolları gövdeden uzak tutar
    const armSwing = swing * 0.5;
    this.armL.sh.rotation.set(sR * armSwing - 0.15, 0, -0.28);
    this.armR.sh.rotation.set(sL * armSwing - 0.15, 0, 0.28);
    this.armL.el.rotation.x = -0.55;
    this.armR.el.rotation.x = -0.55;
    if (!a.onGround && a.flight.kind === 'jump') {
      this.armL.sh.rotation.z = -0.55;
      this.armR.sh.rotation.z = 0.55;
    }
  }
}
