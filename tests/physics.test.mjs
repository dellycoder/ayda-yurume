import test from 'node:test';
import assert from 'node:assert/strict';
import { MOON, EARTH } from '../src/constants.js';
import { jumpTakeoffSpeed, apexHeight, airTime, walkSpeed, maxGroundAccel, horizonDistance } from '../src/physics.js';
import { terrainHeight } from '../src/heightfield.js';
import { Astronaut } from '../src/astronaut.js';
import { Rover } from '../src/rover.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b} (±${tol})`);

test('giysili Ay sıçraması Apollo gözlemleriyle uyumlu (~0.5 m, ~1.5 s)', () => {
  const v0 = jumpTakeoffSpeed(MOON.g, true);
  near(apexHeight(v0, MOON.g), 0.49, 0.08);
  near(airTime(v0, MOON.g), 1.55, 0.2);
});

test('giysisiz Dünya sıçraması kalibrasyonu 0.5 m', () => {
  near(apexHeight(jumpTakeoffSpeed(EARTH.g, false), EARTH.g), 0.5, 0.02);
});

test('Ay ufku 1.6 m göz yüksekliğinden ~2.4 km', () => {
  near(horizonDistance(1.6, MOON.radius), 2358, 20);
});

test('yürüme-koşu geçiş hızı Ay’da ~0.86 m/s', () => {
  near(walkSpeed(MOON.g), 0.86, 0.02);
});

function sim(obj, secs, input, world, dt = 1 / 240, each) {
  for (let t = 0; t < secs; t += dt) { obj.update(dt, input, world); each?.(obj, t); }
}

test('simüle edilmiş sıçrama balistik: tepe yüksekliği ve süre analitik değere eşit', () => {
  const a = new Astronaut();
  const world = { g: MOON.g, suit: true, obstacles: [] };
  a.place(1.2, 6.5);
  sim(a, 0.5, { x: 0, z: 0, run: false, jump: false }, world);
  sim(a, 0.6, { x: 0, z: 0, run: false, jump: true }, world); // tam çömelme
  sim(a, 3.0, { x: 0, z: 0, run: false, jump: false }, world);
  const v0 = jumpTakeoffSpeed(MOON.g, true);
  near(a.flight.lastHeight, apexHeight(v0, MOON.g), 0.05);
  near(a.flight.lastTime, airTime(v0, MOON.g), 0.1);
});

test('Ay’da yatay ivme sürtünmeyle sınırlı: 2 s yürümede hız ≤ a·t', () => {
  const a = new Astronaut();
  const world = { g: MOON.g, suit: true, obstacles: [] };
  a.place(1.2, 6.5);
  let maxAcc = 0, pv = 0;
  sim(a, 0.8, { x: 0, z: -1, run: true, jump: false }, world, 1 / 240, (o) => {
    if (o.onGround) { const v = Math.hypot(o.vel.x, o.vel.z); maxAcc = Math.max(maxAcc, (v - pv) * 240); pv = v; } else pv = Math.hypot(o.vel.x, o.vel.z);
  });
  assert.ok(maxAcc <= maxGroundAccel(MOON.g, true) * 1.35, `ivme ${maxAcc}`);
});

test('koşu (lope) uçuş fazları üretir ve ~2.2 m/s hıza ulaşır', () => {
  const a = new Astronaut();
  const world = { g: MOON.g, suit: true, obstacles: [] };
  a.place(1.2, 6.5);
  let air = 0;
  sim(a, 6, { x: 0, z: -1, run: true, jump: false }, world, 1 / 240, (o) => { if (!o.onGround) air++; });
  assert.ok(air > 240, 'uçuş fazı yok');
  near(Math.hypot(a.vel.x, a.vel.z), 2.19, 0.35);
});

test('LRV yerde durur, düz gider ve hız sınırına uyar', () => {
  const r = new Rover();
  const world = { g: MOON.g };
  r.place(-8, 6, 0.4);
  r.occupied = true;
  sim(r, 3, { throttle: 0, steer: 0, brake: true }, world);
  near(r.speed, 0, 0.05);
  assert.ok(r.upright > 0.95);
  const y0 = r.pos.y - terrainHeight(r.pos.x, r.pos.z);
  assert.ok(y0 > 0.3 && y0 < 1.2, `gövde yüksekliği ${y0}`);
  let vmax = 0;
  sim(r, 15, { throttle: 1, steer: 0, brake: false }, world, 1 / 240, (o) => { vmax = Math.max(vmax, o.speed); });
  assert.ok(vmax > 2.5 && vmax < 4.6, `azami hız ${vmax}`);
  assert.ok(r.upright > 0.5, 'devrildi');
});
