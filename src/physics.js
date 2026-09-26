// Saf fizik hesapları (three.js'e bağımlı değil — test edilebilir).

import { ASTRONAUT, GAIT, MOON } from './constants.js';

export function astronautMass(suit) {
  return ASTRONAUT.bodyMass + (suit ? ASTRONAUT.suitMass : 0);
}

/**
 * Sıçrama kalkış hızı: bacaklar d mesafesi boyunca F kuvvetiyle iter.
 * İş-enerji teoremi: ½·m·v0² = (F_net − m·g)·d  →  v0 = √(2·(F_net/m − g)·d)
 * charge: 0..1 — ne kadar çömelindiği (itme mesafesi oranı)
 */
export function jumpTakeoffSpeed(g, suit, charge = 1) {
  const m = astronautMass(suit);
  const F = ASTRONAUT.legForce - (suit ? ASTRONAUT.suitJointResistance : 0);
  const d = (suit ? ASTRONAUT.pushDistanceSuit : ASTRONAUT.pushDistanceFree) * charge;
  const a = F / m - g;
  if (a <= 0) return 0;
  return Math.sqrt(2 * a * d);
}

export const apexHeight = (v0, g) => (v0 * v0) / (2 * g);
export const airTime = (v0, g) => (2 * v0) / g;

// Froude benzerliği: v = √(Fr·g·L)
export const walkSpeed = (g) => Math.sqrt(GAIT.walkToRunFroude * g * ASTRONAUT.legLength);
export const runSpeed = (g) => Math.sqrt(GAIT.maxRunFroude * g * ASTRONAUT.legLength);

/**
 * Yatay ivme sınırı: sürtünme (μ·g·cosθ) ve bacak kas kuvveti (≈0.3·F_bacak / m) arasındaki küçüğü.
 * Ay'da μ·g ≈ 1.06 m/s² — bu yüzden hızlanmak, durmak ve dönmek zordur.
 */
export function maxGroundAccel(g, suit, cosSlope = 1, mu = MOON.regolithFriction) {
  const friction = mu * g * cosSlope;
  const muscle = (0.3 * ASTRONAUT.legForce) / astronautMass(suit);
  return Math.min(friction, muscle);
}

// Düz yerde v hızından durma mesafesi
export const stoppingDistance = (v, a) => (v * v) / (2 * a);

// Eğri bir küre üzerinde ufuk mesafesi (göz yüksekliği h)
export const horizonDistance = (h, R) => Math.sqrt(2 * R * h + h * h);
