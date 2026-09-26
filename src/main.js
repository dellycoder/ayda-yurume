import * as THREE from 'three';
import { MOON, EARTH, ASTRONAUT, LRV, PHYS_HZ, EARTH_ANGULAR_DIAMETER_DEG } from './constants.js';
import { terrainHeight, terrainNormal, sample, LANDMARK_CRATERS } from './heightfield.js';
import { Terrain, curvatureUniforms } from './terrainMesh.js';
import { RockField, groundHeight } from './rocks.js';
import { Sky } from './sky.js';
import { Astronaut } from './astronaut.js';
import { Rover } from './rover.js';
import { Lander } from './lander.js';
import { Dust, Prints } from './effects.js';
import { regolithTextures } from './textures.js';
import {
  jumpTakeoffSpeed, apexHeight, airTime, walkSpeed, runSpeed, maxGroundAccel, stoppingDistance,
  horizonDistance, astronautMass,
} from './physics.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
async function progress(p, msg) {
  $('loadbar').style.width = `${p * 100}%`;
  if (msg) $('loadmsg').textContent = msg;
  await nextFrame();
}

// ------------------------------------------------------------------ durum
const state = {
  gravity: 'moon',
  suit: true,
  mode: 'walk',       // 'walk' | 'drive'
  cam: 'third',       // 'third' | 'first'
  camYaw: Math.PI,    // kamera -z'ye bakar (kuzey)
  camPitch: -0.12,
  camDist: 5,
  driveYaw: 0,
  stars: false,
  gold: false,
  sunAz: 95,
  sunEl: 14,
  earthAz: 205,
  earthEl: 52,
  minimap: true,
  paused: true,
  sound: true,
};
const world = { g: MOON.g, suit: true, obstacles: [] };

// ------------------------------------------------------------------ oluşturucu
// Kalite: ?q=low (zayıf cihazlar), varsayılan yüksek
const QUALITY = new URLSearchParams(location.search).get('q') === 'low' ? 'low' : 'high';
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: QUALITY === 'high', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY === 'high' ? 2 : 1));
renderer.shadowMap.enabled = new URLSearchParams(location.search).get('shadows') !== '0';
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.06, 24000);
scene.add(camera);

// Işık: Güneş (atmosfer yok → doğrudan, keskin gölgeli). Gölge içindeki hafif aydınlık,
// çevredeki güneşli regolitten yansıyan ışıktır (Ay albedosu ~0.12).
const sunLight = new THREE.DirectionalLight(0xfff8f0, 5.2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.setScalar(QUALITY === 'high' ? 4096 : 1024);
const SH = 60;
Object.assign(sunLight.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 800 });
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.03;
scene.add(sunLight, sunLight.target);
const bounce = new THREE.HemisphereLight(0x000000, 0x8c8a86, 0.55);
scene.add(bounce);
const earthshine = new THREE.AmbientLight(0x9fb6ff, 0.015);
scene.add(earthshine);

const sky = new Sky();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  sky.setStars(state.stars, renderer.getPixelRatio());
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ dünya
let terrain, rocks, astronaut, rover, lander, dust, prints;
const REGOLITH = new THREE.Color(0x8b8884);

async function init() {
  await progress(0.05, 'Regolit dokuları üretiliyor…');
  const tex = regolithTextures();
  tex.map.anisotropy = tex.normal.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const terrainMat = new THREE.MeshStandardMaterial({
    color: REGOLITH, map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(1.1, 1.1),
    vertexColors: true, roughness: 1, metalness: 0,
  });
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

  await progress(0.2, 'Kraterler ve arazi hesaplanıyor…');
  terrain = new Terrain(scene, terrainMat, depthMat);
  for (let i = 0; i < terrain.levels.length; i++) {
    terrain.levels[i].update(4, 9, true);
    if (i % 2 === 1) await progress(0.2 + (0.5 * i) / terrain.levels.length);
  }
  terrain.updateInner();

  await progress(0.72, 'Kayalar yerleştiriliyor…');
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7a7672, roughness: 0.95, normalMap: tex.normal, normalScale: new THREE.Vector2(2, 2) });
  rocks = new RockField(scene, rockMat);
  rocks.update(4, 9);

  await progress(0.82, 'Ay Modülü ve LRV hazırlanıyor…');
  lander = new Lander(0, 0);
  scene.add(lander.group);

  rover = new Rover();
  rover.place(-8, 6, 0.4);
  scene.add(rover.model.group);

  astronaut = new Astronaut();
  astronaut.place(1.2, 6.5);
  astronaut.yaw = Math.PI;
  scene.add(astronaut.model.group);

  dust = new Dust(scene);
  prints = new Prints(scene, REGOLITH);
  astronaut.events.footprint = (x, z, yaw, side) => prints.footprint(x, z, yaw, side);
  astronaut.events.dust = (x, y, z, vx, vz, amt) => dust.kick(x, y, z, vx, vz, amt);
  astronaut.events.land = (impact, kind) => {
    if (kind === 'hard') toast(`Sert iniş! Çarpma hızı ${impact.toFixed(1)} m/s — Dünya'da ${(impact * impact / (2 * EARTH.g)).toFixed(2)} m'den düşmeye eşdeğer`);
    if (kind === 'cant') toast('Bu yerçekiminde giysiyle zıplanamıyor: bacak kuvveti ağırlığı yenemiyor');
  };
  astronaut.events.step = (v) => thud(v);
  rover.events.track = (x, z, yaw) => prints.track(x, z, yaw);
  rover.events.dust = (x, y, z, fx, fz, vLong, slip, n) => dust.roosterTail(x, y, z, fx, fz, vLong, slip, n);

  await progress(0.9, 'Gökyüzü: Güneş, Dünya…');
  applySun();
  sky.setEarth(state.earthAz, state.earthEl);
  buildInfo();
  await progress(1, 'Hazır');
  $('loading').classList.add('hidden');
  $('start').classList.remove('hidden');
  last = performance.now();
  requestAnimationFrame(frame);
}

function applySun() {
  sky.setSun(state.sunAz, state.sunEl);
  sky.setEarth(state.earthAz, state.earthEl);
}

// ------------------------------------------------------------------ giriş
const keys = new Set();
const touch = { x: 0, z: 0, jump: false, run: false, active: false };
let mouseDX = 0, mouseDY = 0;

window.addEventListener('keydown', (e) => {
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (state.paused) return;
  switch (e.code) {
    case 'KeyE': toggleVehicle(); break;
    case 'KeyV': toggleCam(); break;
    case 'KeyG':
      state.gravity = state.gravity === 'moon' ? 'earth' : 'moon';
      toast(state.gravity === 'moon' ? 'Ay yerçekimi: 1.625 m/s²' : 'Karşılaştırma: Dünya yerçekimi 9.81 m/s² (6 kat)');
      buildInfo();
      break;
    case 'KeyF':
      state.suit = !state.suit;
      toast(state.suit ? `Uzay giysisi (A7L-B + PLSS): toplam kütle ${astronautMass(true)} kg` : `Varsayımsal: giysisiz (${astronautMass(false)} kg) — Ay'da vakumda hayatta kalınamaz!`);
      buildInfo();
      break;
    case 'KeyH': state.stars = !state.stars; sky.setStars(state.stars, renderer.getPixelRatio());
      toast(state.stars ? 'Yıldızlar: göz karanlığa uyum sağlamış gibi (gerçekte güneşli yüzeyde görülmez)' : 'Yıldızlar gizli: güneşli yüzeyin parlaklığı yıldızları bastırır (Apollo fotoğraflarındaki gibi)');
      break;
    case 'KeyB': state.gold = !state.gold; updateVisor(); break;
    case 'KeyT': state.sunEl = Math.max(2, state.sunEl - 4); applySun(); toast(`Güneş yüksekliği ${state.sunEl}°`); break;
    case 'KeyY': state.sunEl = Math.min(85, state.sunEl + 4); applySun(); toast(`Güneş yüksekliği ${state.sunEl}°`); break;
    case 'KeyM': state.minimap = !state.minimap; $('mini').classList.toggle('hidden', !state.minimap); break;
    case 'KeyI': showInfo(true); break;
    case 'KeyN': state.sound = !state.sound; toast(state.sound ? 'Giysi içi sesler açık' : 'Ses kapalı'); break;
    case 'KeyR':
      if (state.mode === 'drive' || rover.pos.distanceTo(astronaut.pos) < 6) { rover.rightUp(); toast('LRV düzeltildi'); }
      break;
    case 'Escape': showInfo(false); break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
canvas.addEventListener('click', () => {
  if (!state.paused && !touch.active && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) { mouseDX += e.movementX; mouseDY += e.movementY; }
});
window.addEventListener('wheel', (e) => {
  state.camDist = THREE.MathUtils.clamp(state.camDist * (e.deltaY > 0 ? 1.1 : 0.9), 2, 40);
}, { passive: true });

$('go').addEventListener('click', () => {
  $('start').classList.add('hidden');
  $('hud').classList.remove('hidden');
  state.paused = false;
  initAudio();
  if (touch.active) $('touch').classList.remove('hidden');
  else canvas.requestPointerLock?.();
  toast('Ay yüzeyindesin. Gökyüzü gündüz de siyah: atmosfer yok.');
});
$('infoclose').addEventListener('click', () => showInfo(false));

function showInfo(on) {
  $('info').classList.toggle('hidden', !on);
  if (on) { buildInfo(); document.exitPointerLock?.(); }
}

// Dokunmatik kontroller
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  touch.active = true;
  const stick = $('stick'), knob = $('knob');
  let sid = null, sx = 0, sy = 0;
  stick.addEventListener('pointerdown', (e) => { sid = e.pointerId; sx = e.clientX; sy = e.clientY; stick.setPointerCapture(sid); });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return;
    let dx = e.clientX - sx, dy = e.clientY - sy;
    const l = Math.hypot(dx, dy), m = 50;
    if (l > m) { dx *= m / l; dy *= m / l; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    touch.x = dx / m; touch.z = dy / m;
  });
  const end = () => { sid = null; knob.style.transform = ''; touch.x = touch.z = 0; };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
  let lid = null, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { lid = e.pointerId; lx = e.clientX; ly = e.clientY; } });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lid) return;
    mouseDX += (e.clientX - lx) * 2; mouseDY += (e.clientY - ly) * 2;
    lx = e.clientX; ly = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => { if (e.pointerId === lid) lid = null; });
  for (const b of document.querySelectorAll('#tbtns button')) {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (k === 'jump') touch.jump = true;
      if (k === 'run') { touch.run = !touch.run; b.classList.toggle('on', touch.run); }
      if (k === 'use') toggleVehicle();
      if (k === 'cam') toggleCam();
    });
    b.addEventListener('pointerup', () => { if (k === 'jump') touch.jump = false; });
    b.addEventListener('pointercancel', () => { if (k === 'jump') touch.jump = false; });
  }
}

function toggleCam() {
  state.cam = state.cam === 'third' ? 'first' : 'third';
  updateVisor();
}
function updateVisor() {
  const v = $('visor');
  v.classList.toggle('on', state.cam === 'first');
  v.classList.toggle('gold', state.gold);
}

function toggleVehicle() {
  if (state.mode === 'walk') {
    const d = Math.hypot(rover.pos.x - astronaut.pos.x, rover.pos.z - astronaut.pos.z);
    if (d > 3.5) { toast(`LRV çok uzakta (${d.toFixed(0)} m). Yaklaşıp E'ye bas.`); return; }
    if (rover.upright < 0.6) { toast('LRV devrik — önce R ile düzelt'); return; }
    if (!astronaut.onGround) return;
    state.mode = 'drive';
    rover.occupied = true;
    state.camDist = Math.max(state.camDist, 8);
    state.driveYaw = state.camYaw - roverYaw();
    state.driveYaw = Math.atan2(Math.sin(state.driveYaw), Math.cos(state.driveYaw));
    toast(`LRV: ${LRV.mass} kg + astronot ${astronautMass(true)} kg. Azami hız ~${(LRV.maxSpeed * 3.6).toFixed(0)} km/h`);
  } else {
    const sp = rover.speed;
    state.mode = 'walk';
    rover.occupied = false;
    // Aracın solundan in; araçla birlikte hareket eden astronot aynı hızı korur
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(rover.quat);
    left.y = 0; left.normalize();
    const x = rover.pos.x + left.x * 1.6, z = rover.pos.z + left.z * 1.6;
    astronaut.place(x, z);
    astronaut.vel.set(rover.vel.x, 0, rover.vel.z);
    astronaut.yaw = Math.atan2(left.x, left.z) + Math.PI / 2;
    state.camDist = Math.min(state.camDist, 6);
    if (sp > 1) toast(`Hareket hâlindeki araçtan indin: ${sp.toFixed(1)} m/s hızın korunur, sürtünme seni ~${stoppingDistance(sp, maxGroundAccel(world.g, true)).toFixed(1)} m'de durdurur`);
  }
}

function readInput() {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - touch.z;
  const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touch.x;
  return { f: THREE.MathUtils.clamp(f, -1, 1), r: THREE.MathUtils.clamp(r, -1, 1) };
}

// ------------------------------------------------------------------ ses (sadece giysi içinden iletilen)
let audio = null;
function initAudio() {
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
  } catch { audio = null; }
}
// Vakumda ses yayılmaz; adım sesleri yalnızca bot → gövde → giysi yoluyla, boğuk olarak duyulur
function thud(v) {
  if (!audio || !state.sound || state.paused) return;
  const t = audio.currentTime;
  const len = 0.12;
  const buf = audio.createBuffer(1, Math.floor(audio.sampleRate * len), audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const src = audio.createBufferSource();
  src.buffer = buf;
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 180;
  const g = audio.createGain();
  g.gain.value = 0.35 * v;
  src.connect(lp).connect(g).connect(audio.destination);
  src.start(t);
}

// ------------------------------------------------------------------ arayüz
let toastT = 0;
function toast(msg, dur = 3.5) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  toastT = dur;
}

function row(k, v, cls = '') {
  return `<div class="row"><span class="k">${k}</span><span class="${cls}">${v}</span></div>`;
}

function slopeAt(x, z) {
  const n = terrainNormal(x, z, new THREE.Vector3(), 0.5);
  return THREE.MathUtils.radToDeg(Math.acos(n.y));
}

function compass(dx, dz) {
  const ang = (THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360;
  const names = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
  return `${names[Math.round(ang / 45) % 8]} ${ang.toFixed(0)}°`;
}

function updateHud() {
  const g = world.g;
  const a = astronaut;
  let h = '';
  if (state.mode === 'walk') {
    const hs = Math.hypot(a.vel.x, a.vel.z);
    const agl = a.pos.y - groundHeight(a.pos.x, a.pos.z);
    let mode = 'Ayakta';
    if (!a.onGround) mode = a.flight.kind === 'jump' ? 'Havada (sıçrama)' : a.flight.kind === 'lope' ? 'Seke seke koşu' : 'Havada';
    else if (a.sliding) mode = '<span class="warn">Kayıyor (eğim > sürtünme)</span>';
    else if (a.charging) mode = 'Çömeliyor';
    else if (a.stumbleT > 0) mode = '<span class="warn">Dengesini topluyor</span>';
    else if (hs > walkSpeed(g) * 1.05) mode = 'Seke seke koşu';
    else if (hs > 0.05) mode = 'Yürüyüş';
    const m = astronautMass(state.suit);
    h += '<div class="t">Astronot</div>';
    h += row('Durum', mode);
    h += row('Hız', `${hs.toFixed(2)} m/s · ${(hs * 3.6).toFixed(1)} km/h`);
    h += row('Dikey hız', `${a.vel.y.toFixed(2)} m/s`);
    h += row('Yerden yükseklik', `${Math.max(0, agl).toFixed(2)} m`);
    h += row('Zemin eğimi', `${slopeAt(a.pos.x, a.pos.z).toFixed(1)}°`);
    h += row('Kütle', `${m} kg`);
    h += row('Ağırlık', `${(m * g).toFixed(0)} N (${(m * g / EARTH.g).toFixed(1)} kg-kuvvet)`);
    h += row('Maks. yatay ivme', `${maxGroundAccel(g, state.suit).toFixed(2)} m/s²`);
  } else {
    const r = rover;
    const e = new THREE.Euler().setFromQuaternion(r.quat, 'YXZ');
    h += '<div class="t">Ay Aracı (LRV)</div>';
    h += row('Hız', `${r.speed.toFixed(2)} m/s · ${(r.speed * 3.6).toFixed(1)} km/h`);
    h += row('Yunuslama / Yatış', `${THREE.MathUtils.radToDeg(e.x).toFixed(0)}° / ${THREE.MathUtils.radToDeg(e.z).toFixed(0)}°`);
    const contacts = r.wheels.filter((w) => w.contact).length;
    h += row('Yere değen tekerlek', `${contacts}/4`, contacts === 0 ? 'warn' : '');
    h += row('Süspansiyon', r.wheels.map((w) => (w.comp * 100).toFixed(0)).join(' ') + ' cm');
    const slip = Math.max(...r.wheels.map((w) => w.slip));
    h += row('Patinaj / kayma', `${(slip * 100).toFixed(0)}%`, slip > 0.2 ? 'warn' : '');
    h += row('En uzun havada kalma', `${r.maxAir.toFixed(2)} s`);
    h += row('Kilometre sayacı', `${r.odometer < 1000 ? r.odometer.toFixed(0) + ' m' : (r.odometer / 1000).toFixed(2) + ' km'}`);
    h += row('Kütle', `${r.mass} kg · ağırlık ${(r.mass * g).toFixed(0)} N`);
  }
  const p = state.mode === 'walk' ? a.pos : rover.pos;
  const dl = Math.hypot(p.x - lander.x, p.z - lander.z);
  h += '<div class="t" style="margin-top:6px">Ortam</div>';
  h += row('Yerçekimi', `${g.toFixed(3)} m/s² ${state.gravity === 'moon' ? '(Ay)' : '<span class="warn">(Dünya)</span>'}`);
  h += row("LM'ye uzaklık", `${dl.toFixed(0)} m · ${compass(lander.x - p.x, lander.z - p.z)}`);
  h += row('Ufuk mesafesi', `${(horizonDistance(p.y - terrainHeight(p.x, p.z) + ASTRONAUT.eyeHeight, MOON.radius) / 1000).toFixed(2)} km`);
  h += row('Güneş', `yükseklik ${state.sunEl}°`);
  $('tele').innerHTML = h;

  // Sıçrama bilgisi
  const v0 = jumpTakeoffSpeed(g, state.suit, 1);
  const f = a.flight;
  let j = '<div class="t">Sıçrama (tam güç)</div>';
  if (v0 > 0) {
    j += row('Kalkış hızı', `${v0.toFixed(2)} m/s`);
    j += row('Tepe yüksekliği', `${apexHeight(v0, g).toFixed(2)} m`);
    j += row('Havada kalma', `${airTime(v0, g).toFixed(2)} s`);
  } else j += '<div class="warn">Giysiyle zıplanamaz</div>';
  j += row('Yürüme→koşu', `${walkSpeed(g).toFixed(2)} m/s`);
  j += row('Koşu (lope)', `${runSpeed(g).toFixed(2)} m/s`);
  if (f.lastTime > 0) {
    j += '<div class="t" style="margin-top:6px">Son uçuş</div>';
    j += row('Yükseklik', `${f.lastHeight.toFixed(2)} m`);
    j += row('Süre', `${f.lastTime.toFixed(2)} s`);
    j += row('Mesafe', `${f.lastDist.toFixed(2)} m`);
  }
  if (!a.onGround && f.active) j += row('Şu an havada', `${f.t.toFixed(2)} s`, 'ok');
  $('jumpinfo').innerHTML = j;
  $('jumpinfo').style.display = state.mode === 'walk' ? '' : 'none';

  const near = state.mode === 'walk' && Math.hypot(rover.pos.x - a.pos.x, rover.pos.z - a.pos.z) < 3.5;
  $('hint').textContent = state.mode === 'drive'
    ? 'W/S gaz-fren · A/D direksiyon · Boşluk fren · E in · R düzelt · V kamera'
    : near ? "E: LRV'ye bin" : 'WASD yürü · Shift koş · Boşluk (basılı tut) zıpla · E araç · G yerçekimi · I fizik notları';
}

function buildInfo() {
  const gM = MOON.g, gE = EARTH.g;
  const rowsJ = [[gM, true], [gM, false], [gE, true], [gE, false]].map(([g, s]) => {
    const v = jumpTakeoffSpeed(g, s);
    return `<tr><td>${g === gM ? 'Ay' : 'Dünya'}</td><td>${s ? 'Giysili' : 'Giysisiz'}</td><td class="num">${astronautMass(s)} kg</td>
      ${v > 0 ? `<td class="num">${v.toFixed(2)} m/s</td><td class="num">${apexHeight(v, g).toFixed(2)} m</td><td class="num">${airTime(v, g).toFixed(2)} s</td>` : '<td class="num" colspan="3">zıplayamaz — bacak kuvveti yetmez</td>'}</tr>`;
  }).join('');
  $('infocontent').innerHTML = `
  <p><b>Yerçekimi.</b> Ay yüzeyinde g = ${MOON.g} m/s², Dünya'nın yaklaşık 1/6'sı. Kütle değişmez, ağırlık değişir: giysili astronot (${astronautMass(true)} kg) Ay'da ${(astronautMass(true) * gM).toFixed(0)} N ağırlığındadır — Dünya'da ${(astronautMass(true) * gM / gE).toFixed(1)} kg'lık bir yük gibi.</p>
  <p><b>Sıçrama.</b> Bacaklar itme mesafesi d boyunca F kuvvetiyle iter: ½mv₀² = (F − mg)·d. Basınçlı giysi dizlerin bükülmesini kısıtlar ve eklem direnci kuvvetin bir kısmını tüketir. Uçuş tamamen balistiktir: h = v₀²/2g, t = 2v₀/g. Havada yön değiştirilemez.</p>
  <table><tr><th>Ortam</th><th>Durum</th><th>Kütle</th><th>Kalkış hızı</th><th>Tepe</th><th>Havada</th></tr>${rowsJ}</table>
  <p><b>Yürüyüş.</b> Yürümeden koşmaya geçiş Froude sayısıyla belirlenir (Fr = v²/gL ≈ 0.5). Ay'da bu ${walkSpeed(gM).toFixed(2)} m/s'ye düşer; bu yüzden Apollo astronotları "seke seke" (lope) koşmayı tercih etti. Her adımda kısa bir uçuş fazı vardır ve bu faz Ay'da ~6 kat uzun sürer.</p>
  <p><b>Sürtünme ve çekiş.</b> Yatay itme kuvveti zemin tepkisiyle sınırlıdır: a ≤ μ·g·cosθ = ${maxGroundAccel(gM, true).toFixed(2)} m/s² (μ = ${MOON.regolithFriction}). Dünya'da ${maxGroundAccel(gE, false).toFixed(2)} m/s². Hızlanmak, durmak ve dönmek bu yüzden zordur: ${runSpeed(gM).toFixed(1)} m/s'den durma mesafesi ${stoppingDistance(runSpeed(gM), maxGroundAccel(gM, true)).toFixed(1)} m. Eğim tanθ > μ olduğunda (≈${THREE.MathUtils.radToDeg(Math.atan(MOON.regolithFriction)).toFixed(0)}°) regolit üzerinde kayarsın — taze krater iç duvarları bu kadar dik olabilir.</p>
  <p><b>Toz.</b> Hava olmadığı için toz bulutu oluşmaz ve asılı kalmaz: her tane kusursuz bir parabol çizip hemen düşer. LRV tekerlekleri bu yüzden keskin "horoz kuyruğu" yayları bırakır. Rüzgar yoktur; ayak izleri milyonlarca yıl kalır, bayrak dalgalanmaz.</p>
  <p><b>LRV.</b> ${LRV.mass} kg boş kütle, 4 × ${LRV.motorPower} W elektrik motoru, dört tekerlekten yönlendirme, tel örgü tekerlekler. Düşük yerçekimi tekerleklerin yere basma kuvvetini azaltır: virajda yanal tutunma yalnızca ~${(LRV.wheelFriction * gM).toFixed(1)} m/s², bu yüzden ${LRV.maxSpeed} m/s'de en küçük güvenli dönüş yarıçapı ≈ ${(LRV.maxSpeed ** 2 / (LRV.wheelFriction * gM)).toFixed(0)} m. Yumuşak süspansiyon ve 1/6 g ile araç tümseklerde havalanır.</p>
  <p><b>Gökyüzü ve ışık.</b> Atmosfer yok: gökyüzü gündüz siyahtır, gölgeler keskindir ve yalnızca çevredeki aydınlık regolitten yansıyan ışıkla hafifçe aydınlanır. Güneş ${0.53}°, Dünya ${EARTH_ANGULAR_DIAMETER_DEG.toFixed(2)}° açısal çapta görünür; Dünya gökte neredeyse sabittir (Ay Dünya'ya hep aynı yüzünü gösterir) ve evresi Güneş'in yönüyle belirlenir. Güneş tam arkandayken yüzeyin parladığı "karşıt konum etkisi" (gölgenin etrafındaki hale) de modellenmiştir.</p>
  <p><b>Eğrilik ve ufuk.</b> Ay yarıçapı ${(MOON.radius / 1000).toFixed(1)} km. 1.6 m göz yüksekliğinden ufuk yalnızca ${(horizonDistance(1.6, MOON.radius) / 1000).toFixed(2)} km uzaktadır (Dünya'da ~4.5 km). Arazi gerçek eğrilikle aşağı bükülür; uzak dağlar ufkun arkasından yükselir. Hava perspektifi (pusla uzaklaşan tepeler) yoktur, bu yüzden Ay'da mesafe tahmin etmek zordur.</p>
  <p><b>Kraterler.</b> Boyut dağılımı güç yasasına uyar (küçük krater çok, büyük az). Taze kraterlerde derinlik/çap ≈ 0.2, kenar yüksekliği ≈ 0.036·D; eski kraterler aşınmış ve sığdır. Taze kraterlerin çevresi olgunlaşmamış, daha parlak regolit ve bloklarla kaplıdır. Simge kraterler: ${LANDMARK_CRATERS.map((c) => `${c.name} (Ø${c.r * 2} m)`).join(', ')}.</p>
  <p class="sub">Yerçekimi şu an: ${state.gravity === 'moon' ? 'Ay' : 'Dünya'} · Giysi: ${state.suit ? 'var' : 'yok'} · <kbd>G</kbd> ve <kbd>F</kbd> ile karşılaştır.</p>`;
}

// ------------------------------------------------------------------ mini harita (gölgeli kabartma)
const mini = $('mini');
const mctx = mini.getContext('2d');
const MINI_RES = 64, MINI_SPAN = 700;
let miniImg = null, miniCx = NaN, miniCz = NaN;
const trail = [];
function rebuildMini(cx, cz) {
  const img = mctx.createImageData(MINI_RES, MINI_RES);
  const step = MINI_SPAN / MINI_RES;
  const hs = new Float32Array((MINI_RES + 1) * (MINI_RES + 1));
  for (let j = 0; j <= MINI_RES; j++) for (let i = 0; i <= MINI_RES; i++) {
    hs[j * (MINI_RES + 1) + i] = sample(cx + (i - MINI_RES / 2) * step, cz + (j - MINI_RES / 2) * step, step).hf;
  }
  const s = sky.sunDir;
  for (let j = 0; j < MINI_RES; j++) for (let i = 0; i < MINI_RES; i++) {
    const h = hs[j * (MINI_RES + 1) + i];
    const dx = (hs[j * (MINI_RES + 1) + i + 1] - h) / step, dz = (hs[(j + 1) * (MINI_RES + 1) + i] - h) / step;
    const l = Math.hypot(dx, 1, dz);
    const lam = Math.max(0, (-dx * s.x + s.y - dz * s.z) / l);
    const v = Math.min(255, 20 + lam * 210);
    const k = (j * MINI_RES + i) * 4;
    img.data[k] = v; img.data[k + 1] = v; img.data[k + 2] = v * 0.97; img.data[k + 3] = 255;
  }
  miniImg = document.createElement('canvas');
  miniImg.width = miniImg.height = MINI_RES;
  miniImg.getContext('2d').putImageData(img, 0, 0);
  miniCx = cx; miniCz = cz;
}
function drawMini(px, pz, heading) {
  if (!state.minimap) return;
  if (!(Math.abs(px - miniCx) < 120 && Math.abs(pz - miniCz) < 120)) rebuildMini(Math.round(px / 50) * 50, Math.round(pz / 50) * 50);
  const W = mini.width, sc = W / MINI_SPAN;
  const toX = (x) => W / 2 + (x - px) * sc, toY = (z) => W / 2 + (z - pz) * sc;
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, W, W);
  mctx.imageSmoothingEnabled = true;
  mctx.drawImage(miniImg, toX(miniCx - MINI_SPAN / 2), toY(miniCz - MINI_SPAN / 2), W, W);
  mctx.strokeStyle = 'rgba(242,181,68,0.55)';
  mctx.lineWidth = 1.5;
  mctx.beginPath();
  trail.forEach((t, i) => (i ? mctx.lineTo(toX(t.x), toY(t.z)) : mctx.moveTo(toX(t.x), toY(t.z))));
  mctx.stroke();
  mctx.font = '10px system-ui';
  mctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (const c of LANDMARK_CRATERS) {
    const x = toX(c.x), y = toY(c.z);
    if (x > -50 && x < W + 50 && y > -50 && y < W + 50) mctx.fillText(c.name, x - 24, y + 3);
  }
  // LM
  mctx.fillStyle = '#f2b544';
  mctx.fillRect(toX(lander.x) - 3, toY(lander.z) - 3, 6, 6);
  mctx.fillText('LM', toX(lander.x) + 5, toY(lander.z) + 3);
  // LRV
  mctx.fillStyle = '#7fb3ff';
  mctx.fillRect(toX(rover.pos.x) - 2.5, toY(rover.pos.z) - 2.5, 5, 5);
  // oyuncu
  mctx.save();
  mctx.translate(W / 2, W / 2);
  mctx.rotate(-heading);
  mctx.fillStyle = '#fff';
  mctx.beginPath(); mctx.moveTo(0, 7); mctx.lineTo(4.5, -5); mctx.lineTo(-4.5, -5); mctx.closePath(); mctx.fill();
  mctx.restore();
  mctx.fillStyle = 'rgba(255,255,255,0.7)';
  mctx.fillText('K', W / 2 - 3, 11);
  mctx.fillText(`${MINI_SPAN} m`, 6, W - 6);
}

// ------------------------------------------------------------------ kamera
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const seatWorld = new THREE.Vector3();

function roverYaw() {
  const f = tmpV.set(0, 0, 1).applyQuaternion(rover.quat);
  return Math.atan2(f.x, f.z);
}

function updateCamera(dt) {
  const sens = 0.0022;
  const moved = mouseDX !== 0 || mouseDY !== 0;
  state.camPitch = THREE.MathUtils.clamp(state.camPitch - mouseDY * sens, -1.35, 1.3);
  if (state.mode === 'drive') {
    // Sürüşte kamera aracın yönüne bağlıdır; fareyle bakılan açı yavaşça ortalanır
    state.driveYaw -= mouseDX * sens;
    if (!moved) state.driveYaw *= 1 - Math.min(1, dt * 0.8);
    state.camYaw = roverYaw() + state.driveYaw;
  } else {
    state.camYaw -= mouseDX * sens;
  }
  mouseDX = mouseDY = 0;

  if (state.cam === 'first') {
    if (state.mode === 'walk') {
      const crouch = astronaut.model.crouch;
      camPos.copy(astronaut.pos).y += ASTRONAUT.eyeHeight - crouch;
    } else {
      camPos.copy(rover.model.seatOffset).add(tmpV.set(0, 1.05, 0.05)).applyQuaternion(rover.quat).add(rover.pos);
    }
    camera.position.copy(camPos);
    camera.quaternion.setFromEuler(new THREE.Euler(state.camPitch, state.camYaw + Math.PI, 0, 'YXZ'));
    camera.fov = 70;
  } else {
    if (state.mode === 'walk') camTarget.copy(astronaut.pos).y += 1.35;
    else camTarget.copy(rover.pos).y += 1.0;
    const d = state.camDist;
    const cp = Math.cos(state.camPitch);
    camPos.set(
      camTarget.x - Math.sin(state.camYaw) * cp * d,
      camTarget.y - Math.sin(state.camPitch) * d,
      camTarget.z - Math.cos(state.camYaw) * cp * d
    );
    const gh = terrainHeight(camPos.x, camPos.z) + 0.35;
    if (camPos.y < gh) camPos.y = gh;
    camera.position.copy(camPos);
    camera.lookAt(camTarget);
    camera.fov = 60;
  }
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ ana döngü
let last = 0, acc = 0, hudT = 0, trailT = 0;
const DT = 1 / PHYS_HZ;
const sunView = new THREE.Vector3();

function step(dt) {
  world.g = state.gravity === 'moon' ? MOON.g : EARTH.g;
  world.suit = state.suit;
  const { f, r } = readInput();
  const jump = keys.has('Space') || touch.jump;
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.run;

  if (state.mode === 'walk') {
    // Kamera yönüne göre hareket
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    let x = fx * f - fz * r, z = fz * f + fx * r;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    world.obstacles = lander.obstacles().concat(rover.obstacles());
    astronaut.update(dt, { x, z, run, jump }, world);
    rover.update(dt, { throttle: 0, steer: 0, brake: true }, world);
  } else {
    rover.update(dt, { throttle: f, steer: -r, brake: jump }, world);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.paused || !$('info').classList.contains('hidden')) dt = 0;

  acc += dt;
  let n = 0;
  while (acc >= DT && n < 60) { step(DT); acc -= DT; n++; }
  if (n === 60) acc = 0;

  // Görsel senkronizasyon
  if (state.mode === 'walk') astronaut.syncModel(dt, world);
  else {
    seatWorld.copy(rover.model.seatOffset).add(tmpV.set(0, -0.85, 0)).applyQuaternion(rover.quat).add(rover.pos);
    astronaut.model.seated(seatWorld, rover.quat, rover.steer);
    astronaut.pos.copy(seatWorld);
  }
  rover.syncModel();
  astronaut.model.group.visible = !(state.cam === 'first');
  dust.update(dt, world.g);
  dust.material.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  dust.refineFloors();
  updateCamera(dt);

  // Uzaktaki nesneler için Ay eğriliği (arazi ile aynı düşüş)
  const inv2R = 1 / (2 * MOON.radius);
  const drop = (x, z) => ((x - camera.position.x) ** 2 + (z - camera.position.z) ** 2) * inv2R;
  lander.group.position.y = lander.baseY - drop(lander.x, lander.z);
  rover.model.group.position.y -= drop(rover.pos.x, rover.pos.z);

  // Arazi LOD + kayalar
  curvatureUniforms.uCam.value.copy(camera.position);
  terrain.update(camera.position.x, camera.position.z, 3);
  const focus = state.mode === 'walk' ? astronaut.pos : rover.pos;
  rocks.update(focus.x, focus.z);

  // Gölge kamerası odak noktasını izler (doku pikseline hizalı → titreme yok)
  const texel = (2 * SH) / sunLight.shadow.mapSize.x;
  const sd = sky.sunDir;
  const lightRot = new THREE.Matrix4().lookAt(new THREE.Vector3(), sd.clone().negate(), new THREE.Vector3(0, 1, 0));
  const inv = lightRot.clone().invert();
  const fl = focus.clone().applyMatrix4(inv);
  fl.x = Math.round(fl.x / texel) * texel;
  fl.y = Math.round(fl.y / texel) * texel;
  fl.applyMatrix4(lightRot);
  sunLight.target.position.copy(fl);
  sunLight.position.copy(fl).addScaledVector(sd, 400);
  sunLight.target.updateMatrixWorld();

  camera.updateMatrixWorld();
  sunView.copy(sd).transformDirection(camera.matrixWorldInverse);
  curvatureUniforms.uSunView.value.copy(sunView);

  // HUD
  hudT -= dt;
  if (hudT <= 0 && !state.paused) { updateHud(); hudT = 0.1; }
  if (toastT > 0) { toastT -= dt || 0.016; if (toastT <= 0) $('toast').classList.remove('show'); }
  const ch = $('charge');
  ch.classList.toggle('on', astronaut.charging);
  if (astronaut.charging) $('chargebar').style.width = `${Math.min(100, (astronaut.chargeT / 0.45) * 100)}%`;
  trailT -= dt;
  if (trailT <= 0) {
    trailT = 1;
    const lt = trail[trail.length - 1];
    if (!lt || Math.hypot(lt.x - focus.x, lt.z - focus.z) > 2) { trail.push({ x: focus.x, z: focus.z }); if (trail.length > 2000) trail.shift(); }
  }
  if (!state.paused) {
    const heading = state.mode === 'walk' ? state.camYaw : new THREE.Euler().setFromQuaternion(rover.quat, 'YXZ').y;
    drawMini(focus.x, focus.z, heading);
  }

  // Çizim: önce gökyüzü (sonsuz uzaklık), sonra yüzey
  renderer.clear();
  sky.render(renderer, camera, dt);
  renderer.clearDepth();
  renderer.render(scene, camera);
}

init().catch((e) => {
  console.error(e);
  $('loadmsg').textContent = 'Hata: ' + e.message;
});

// Hata ayıklama/test için
window.__moon = { renderer, get rocks() { return rocks; }, state, get astronaut() { return astronaut; }, get rover() { return rover; }, toggleVehicle, keys, advance(sec) { for (let t = 0; t < sec; t += DT) step(DT); } };
