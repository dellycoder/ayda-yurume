// Fiziksel sabitler — kaynak: NASA Moon Fact Sheet, Apollo LRV Operations Handbook,
// Apollo A7L-B uzay giysisi verileri ve lunar yürüme biyomekaniği çalışmaları.

export const MOON = {
  g: 1.625,               // m/s² — yüzey yerçekimi ivmesi (NASA: 1.62)
  radius: 1737400,        // m — ortalama yarıçap (eğrilik ve ufuk mesafesi için)
  atmosphere: 0,          // vakum: hava direnci yok, ses yok, gökyüzü siyah
  regolithFriction: 0.65, // botlarla regolit arasındaki statik sürtünme katsayısı (~0.6–0.8)
  reposeAngleDeg: 35,     // regolitin doğal şev açısı
  albedo: 0.12,           // ortalama yüzey yansıtıcılığı
};

export const EARTH = {
  g: 9.81,
  radius: 6371000,
  distance: 384400000,    // m — Dünya-Ay ortalama uzaklığı
};

export const SUN = {
  angularDiameterDeg: 0.533,
};

// Dünya'nın Ay'dan görünen açısal çapı: 2*atan(R/d) ≈ 1.90°
export const EARTH_ANGULAR_DIAMETER_DEG =
  (2 * Math.atan(EARTH.radius / EARTH.distance) * 180) / Math.PI;

export const ASTRONAUT = {
  bodyMass: 75,           // kg — astronot
  suitMass: 91,           // kg — A7L-B giysi + PLSS sırt çantası (Apollo 15-17)
  legLength: 0.92,        // m — kalça yüksekliği (Froude hesabı için)
  eyeHeight: 1.62,        // m — kask içindeki göz yüksekliği
  // Bacak itme kuvveti: Dünya'da giysisiz ~0.5 m dikey sıçrama yapan bir insandan türetildi.
  // v0 = sqrt(2·9.81·0.5) = 3.13 m/s, itme mesafesi 0.40 m → net ivme 12.3 m/s²
  // F = m(a+g) = 75·(12.3+9.81) ≈ 1660 N
  legForce: 1660,         // N
  pushDistanceFree: 0.40, // m — giysisiz çömelme/itme mesafesi
  pushDistanceSuit: 0.18, // m — basınçlı giysi dizleri kısıtlar (~%55 daha az bükülme)
  // Basınçlı (0.26 bar) giysinin eklem direnci bacak kuvvetinin bir kısmını tüketir.
  // Bu değerle modelin verdiği sıçrama (~0.5 m, ~1.5 s havada) John Young'ın Apollo 16'daki
  // "zıplayarak selam" görüntüsüyle (≈0.4–0.5 m) uyumludur.
  suitJointResistance: 650, // N
  radius: 0.38,           // m — çarpışma yarıçapı (PLSS dahil)
};

// Yürüyüş biyomekaniği: Froude sayısı Fr = v² / (g·L)
// İnsanlar Fr ≈ 0.5 civarında yürümeden koşmaya geçer (Alexander, 1984; Kram et al., 1997)
export const GAIT = {
  walkToRunFroude: 0.5,
  maxRunFroude: 3.2,      // Apollo videolarındaki "lope" (seke seke koşma) hızları ~2.2 m/s
};

// Apollo Lunar Roving Vehicle (LRV)
export const LRV = {
  mass: 210,              // kg — boş kütle
  wheelBase: 2.29,        // m
  track: 1.83,            // m
  wheelRadius: 0.41,      // m — tel örgü tekerlek (81.8 cm çap)
  motorPower: 190,        // W — her tekerlek için 0.25 hp DC motor
  maxSpeed: 3.6,          // m/s — ~13 km/h (kayıt: Apollo 17'de 18 km/h yokuş aşağı)
  wheelFriction: 0.75,    // tel örgü tekerlek + titanyum çıta — regolit
  suspensionTravel: 0.25, // m
};

export const PHYS_HZ = 240; // sabit fizik adımı
