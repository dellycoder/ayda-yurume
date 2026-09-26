// Apollo Ay Modülü (LM): iniş katı (altın/siyah kapton folyo) + çıkış katı, 4 bacak, merdiven.
// Ölçüler: iniş katı genişliği 4.2 m, bacak açıklığı 9.4 m (köşegen), toplam yükseklik ~7 m.

import * as THREE from 'three';
import { terrainHeight } from './heightfield.js';

function foilTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b8862e';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    const x = Math.random() * 256, y = Math.random() * 256, w = 10 + Math.random() * 60, h = 4 + Math.random() * 30;
    const l = 40 + Math.random() * 40;
    ctx.fillStyle = `hsla(40, 65%, ${l}%, 0.35)`;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + w, y + Math.random() * 8); ctx.lineTo(x + w * 0.8, y + h); ctx.lineTo(x - 5, y + h * 0.8);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 380; c.height = 200;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 13; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#b22234';
    ctx.fillRect(0, (i * 200) / 13, 380, 200 / 13 + 1);
  }
  ctx.fillStyle = '#3c3b6e';
  ctx.fillRect(0, 0, 152, 108);
  ctx.fillStyle = '#fff';
  for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) {
    ctx.beginPath();
    ctx.arc(13 + k * 25 + (r % 2 ? 12 : 0), 7 + r * 11.5, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Lander {
  constructor(x, z) {
    this.x = x;
    this.z = z;
    const g = new THREE.Group();
    this.group = g;
    const foil = new THREE.MeshStandardMaterial({ map: foilTexture(), roughness: 0.35, metalness: 0.9 });
    const black = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6, metalness: 0.2 });
    const gray = new THREE.MeshStandardMaterial({ color: 0x9c9c98, roughness: 0.5, metalness: 0.4 });
    const silver = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.25, metalness: 0.9 });
    const add = (geo, m, px, py, pz, parent = g) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, py, pz);
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };

    const base = 1.55; // iniş katının alt yüksekliği
    // İniş katı: sekizgen prizma
    const body = add(new THREE.CylinderGeometry(2.25, 2.25, 1.65, 8), foil, 0, base + 0.82, 0);
    body.rotation.y = Math.PI / 8;
    add(new THREE.CylinderGeometry(2.3, 2.3, 0.08, 8), black, 0, base + 1.68, 0).rotation.y = Math.PI / 8;
    // Motor çanı
    add(new THREE.CylinderGeometry(0.35, 0.8, 1.0, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide }), 0, base - 0.3, 0);

    // Bacaklar
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      const top = new THREE.Vector3(dx * 1.9, base + 1.3, dz * 1.9);
      const foot = new THREE.Vector3(dx * 4.2, 0.12, dz * 4.2);
      const strut = (p0, p1, r, m) => {
        const d = new THREE.Vector3().subVectors(p1, p0);
        const s = add(new THREE.CylinderGeometry(r, r, d.length(), 10), m, 0, 0, 0);
        s.position.copy(p0).addScaledVector(d, 0.5);
        s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
        return s;
      };
      strut(top, foot, 0.09, foil);
      strut(new THREE.Vector3(dx * 2.1, base + 0.1, dz * 2.1).add(new THREE.Vector3(dz, 0, -dx).multiplyScalar(0.9)), foot.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.04, silver);
      strut(new THREE.Vector3(dx * 2.1, base + 0.1, dz * 2.1).add(new THREE.Vector3(-dz, 0, dx).multiplyScalar(0.9)), foot.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.04, silver);
      const pad = add(new THREE.CylinderGeometry(0.47, 0.3, 0.14, 20), foil, foot.x, 0.07, foot.z);
      pad.userData.pad = true;
      if (i === 0) {
        // Merdiven (ön bacak, +Z)
        for (let r = 0; r < 9; r++) {
          const t = r / 9;
          add(new THREE.BoxGeometry(0.55, 0.03, 0.04), silver, 0, 0.5 + t * (base + 0.6), 2.3 + (1 - t) * 1.6);
        }
      }
    }

    // Çıkış katı (Apollo 15-17 dönemi)
    const asc = new THREE.Group();
    asc.position.y = base + 1.72;
    g.add(asc);
    add(new THREE.CylinderGeometry(1.4, 1.5, 1.6, 12), gray, 0, 0.9, -0.2, asc);
    add(new THREE.BoxGeometry(2.0, 1.2, 1.4), gray, 0, 0.9, 0.5, asc);
    add(new THREE.BoxGeometry(1.0, 0.9, 0.2), black, 0, 0.9, 1.25, asc);           // ön kapak (hatch) paneli
    add(new THREE.BoxGeometry(0.35, 0.3, 0.05), black, -0.55, 1.35, 1.2, asc).rotation.y = 0.5; // pencereler
    add(new THREE.BoxGeometry(0.35, 0.3, 0.05), black, 0.55, 1.35, 1.2, asc).rotation.y = -0.5;
    add(new THREE.BoxGeometry(0.9, 0.2, 0.9), black, 0, 1.8, -0.2, asc);
    add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 20), silver, 0.9, 2.2, -0.6, asc).rotation.x = 0.7; // rendezvous radar
    for (const [x, z] of [[1.6, 0.6], [-1.6, 0.6], [1.6, -0.9], [-1.6, -0.9]]) {
      add(new THREE.BoxGeometry(0.3, 0.3, 0.3), black, x, 1.1, z, asc); // RCS itici kümeleri
    }
    add(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), silver, -0.8, 2.2, 0.2, asc);

    // Bayrak (üst yatay çubukla gerili — vakumda rüzgar yoktur, bayrak dalgalanmaz)
    const flag = new THREE.Group();
    flag.position.set(5.5, 0, 6.5);
    g.add(flag);
    this.flag = flag;
    add(new THREE.CylinderGeometry(0.018, 0.018, 2.4, 8), silver, 0, 1.2, 0, flag);
    add(new THREE.CylinderGeometry(0.012, 0.012, 1.55, 8), silver, 0.77, 2.33, 0, flag).rotation.z = Math.PI / 2;
    const cloth = new THREE.PlaneGeometry(1.52, 0.8, 24, 8);
    const pa = cloth.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setZ(i, Math.sin(pa.getX(i) * 9) * 0.025 * (0.6 + pa.getY(i)));
    cloth.computeVertexNormals();
    add(cloth, new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.9, side: THREE.DoubleSide }), 0.78, 1.9, 0, flag);

    this.baseY = 0;
    this.place();
  }

  place() {
    // İniş katını ayak yastıklarının ortalama zemin yüksekliğine oturt
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      s += terrainHeight(this.x + Math.sin(a) * 4.2, this.z + Math.cos(a) * 4.2);
    }
    this.baseY = s / 4 - 0.05;
    this.group.position.set(this.x, this.baseY, this.z);
    this.flag.position.y = terrainHeight(this.x + 5.5, this.z + 6.5) - this.baseY - 0.2;
  }

  obstacles() {
    const o = [{ x: this.x, z: this.z, r: 2.3, top: this.baseY + 7, bottom: this.baseY + 1.2 }];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      o.push({ x: this.x + Math.sin(a) * 4.2, z: this.z + Math.cos(a) * 4.2, r: 0.45, top: this.baseY + 0.2, bottom: this.baseY - 1 });
      o.push({ x: this.x + Math.sin(a) * 3.0, z: this.z + Math.cos(a) * 3.0, r: 0.15, top: this.baseY + 3, bottom: this.baseY - 1 });
    }
    o.push({ x: this.x + 5.5, z: this.z + 6.5, r: 0.05, top: this.baseY + 3, bottom: this.baseY - 1 });
    return o;
  }
}
