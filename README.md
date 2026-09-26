# Ayda Yürüme — Gerçekçi Ay Yüzeyi Simülasyonu

Tarayıcıda çalışan, gerçek fizik değerleriyle hesaplanan bir Ay yüzeyi simülasyonu. Apollo
astronotu olarak Ay Modülü'nün yanından başlayıp yürüyebilir, seke seke koşabilir, zıplayabilir,
Ay Aracı'nı (LRV) sürebilir ve kraterlerin etrafında dolaşabilirsiniz.

## Çalıştırma

Kurulum gerekmez (three.js `vendor/` klasöründe). ES modülleri dosyadan (`file://`) açılamadığı
için basit bir yerel sunucu yeterlidir:

```bash
npx http-server -p 8080 -c-1 .     # veya: python3 -m http.server 8080
# tarayıcıda: http://localhost:8080
```

Zayıf cihazlarda `http://localhost:8080/?q=low` kullanın (daha küçük gölge haritası, 1x çözünürlük).

## Kontroller

| Tuş | İşlev |
| --- | --- |
| `W A S D` / oklar | Yürü (kameraya göre) |
| `Shift` | Seke seke koşu (lope) |
| `Boşluk` | Basılı tut: çömel, bırak: zıpla (ne kadar çömelirsen o kadar yüksek) |
| Fare / tekerlek | Etrafa bak / yakınlaş |
| `E` | LRV'ye bin / in |
| LRV'de `W/S`, `A/D`, `Boşluk` | Gaz · fren-geri, direksiyon, fren |
| `R` | Devrilen LRV'yi düzelt |
| `V` | 1. / 3. şahıs kamera |
| `B` | Altın güneş vizörü (1. şahısta) |
| `G` | Ay ↔ Dünya yerçekimi karşılaştırması |
| `F` | Uzay giysisini aç/kapat (varsayımsal karşılaştırma) |
| `H` | Yıldızları göster (göz karanlığa uyum sağlamış gibi) |
| `T` / `Y` | Güneş yüksekliğini azalt / artır |
| `M` | Mini harita · `I` fizik notları · `N` ses |

Dokunmatik cihazlarda sol alt joystick, sağda bakma ve düğmeler çıkar.

## Neler gerçeğe uygun?

**Astronot**
- Yerçekimi 1.625 m/s². Kütle 75 kg astronot + 91 kg A7L-B giysi ve PLSS = 166 kg; Ay'daki ağırlık 270 N.
- Sıçrama iş-enerji teoreminden hesaplanır: ½mv₀² = (F − mg)·d. Bacak kuvveti, Dünya'da giysisiz
  0.5 m sıçrayan bir insana göre ayarlandı; giysinin diz bükülmesini kısıtlaması ve eklem direnci
  eklendi. Sonuç: Ay'da giysiyle ~0.49 m tepe, ~1.56 s havada kalma. Apollo 16'da John Young'ın
  "zıplayarak selam" görüntüsüyle uyumludur. Giysisiz Ay'da ~5 m; Dünya'da giysiyle zıplanamaz.
- Uçuş tamamen balistiktir: hava yok, sürüklenme yok, havada yön değiştirmek mümkün değil.
- Yürümeden koşmaya geçiş Froude sayısıyla (Fr = v²/gL ≈ 0.5) belirlenir → Ay'da 0.86 m/s.
  Daha hızlı giderken her adım bir uçuş fazı içerir (Apollo'daki "lope").
- Yatay ivme regolit sürtünmesiyle sınırlıdır (μ·g ≈ 1.06 m/s²): hızlanmak, durmak ve dönmek
  zordur; kaymadan duramazsın. tanθ > μ olan eğimlerde (≈33°) aşağı kayarsın.
- Yüksekten sert inişlerde denge kaybı (çarpma hızının Dünya'daki eşdeğer düşüş yüksekliği gösterilir).

**Ay Aracı (LRV)**
- 210 kg boş kütle, dört tekerlekte 190 W motor, ~13 km/h hız sınırı, 2.29 m dingil mesafesi,
  1.83 m iz genişliği, önden ve arkadan yönlendirme.
- 6 serbestlik dereceli rijit gövde, her tekerlekte yay-sönümleyici süspansiyon, sürtünme dairesiyle
  sınırlı lastik kuvvetleri, yuvarlanma direnci. Düşük yerçekimi az tutunma demektir: araç virajda
  kolayca savrulur, tümseklerde havalanır, devrilebilir.

**Çevre**
- Gökyüzü gündüz siyahtır (atmosfer yok). Gölgeler keskindir; gölge içi yalnızca çevredeki regolitten
  yansıyan ışıkla hafifçe aydınlanır.
- Güneş 0.53°, Dünya 1.9° açısal çapta; Dünya'nın evresi Güneş'in yönüne göre doğru hesaplanır.
- Ay'ın eğriliği gerçektir (R = 1737.4 km): ufuk 1.6 m göz yüksekliğinden ~2.4 km uzaktadır,
  uzaktaki dağ kütleleri ufkun arkasından yükselir.
- Kraterler güç yasası boyut dağılımıyla üretilir; taze kraterlerde derinlik/çap ≈ 0.2, kenar
  yüksekliği ≈ 0.036·D, dışarıda (r/R)⁻³ ejekta örtüsü, çevrelerinde daha parlak regolit ve bloklar.
- Toz taneleri kusursuz paraboller çizer ve anında düşer (bulut oluşmaz). LRV tekerlekleri
  "horoz kuyruğu" yayları bırakır.
- Ayak izleri ve tekerlek izleri kalıcıdır (rüzgar yok). Bayrak dalgalanmaz, üst çubukla gerilidir.
- Regolitin "karşıt konum etkisi" (Güneş arkandayken gölgenin çevresindeki parlama) modellenmiştir.
- Vakumda ses yoktur; yalnızca giysi içinden iletilen boğuk adım sesleri duyulur.

## Yapı

```
index.html, style.css       arayüz
src/constants.js            fiziksel sabitler (NASA, Apollo verileri)
src/physics.js              saf fizik formülleri (sıçrama, Froude, sürtünme, ufuk)
src/heightfield.js          krater + regolit + dağ yükseklik alanı
src/terrainMesh.js          kamerayı izleyen LOD halkaları, eğrilik shader'ı
src/rocks.js                kaya dağılımı ve çarpışma
src/astronaut.js            astronot fiziği ve modeli
src/rover.js                LRV rijit gövde fiziği ve modeli
src/lander.js               Ay Modülü ve bayrak
src/sky.js                  Güneş, Dünya, yıldızlar
src/effects.js              toz parçacıkları, ayak ve tekerlek izleri
tests/                      fizik testleri (node --test)
```

## Testler

```bash
npm test
```

Testler; sıçrama yüksekliği ve süresinin analitik değerlerle eşleştiğini, yatay ivmenin sürtünme
sınırını aşmadığını, koşunun uçuş fazları ürettiğini ve LRV'nin kararlı biçimde hız sınırında
gittiğini doğrular.
