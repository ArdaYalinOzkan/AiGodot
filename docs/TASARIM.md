# AiGodot Studio – Tasarım Belgesi (taslak 1)

Godot için Roblox Studio tarzı modelleme programı. Electron uygulaması, Godot arkada çalışır, proje dosyaları (`.tscn`, `.gd`, `project.godot`) tek gerçek kaynaktır.

## 1. Temel ilkeler

1. **Tek gerçek kaynak proje dosyalarıdır.** Studio ayrı bir kayıt tutmaz. Kapatıp Godot'ta açınca her şey orada durur. Dosya izleyici çift yönlü senkron sağlar.
2. **Ortak komut katmanı (Command Bus).** Her işlem bir komuttur (`set_property`, `create_terrain_brush`, `add_particle_emitter`...). Arayüz de AI da aynı komutları çağırır. Her komutun: adı, parametre şeması, undo'su ve "kim çağırabilir" etiketi vardır. AI'ın araç listesi bu şemalardan otomatik çıkar.
3. **Modelleme sende, AI modelleme yapmaz.** AI parça oluşturmaz, parça geometrisini, boyutunu, konumunu, gruplamayı ve union/subtract işlemlerini değiştirmez. Bu kural komut katmanında zorla uygulanır, AI'ın sözüne bırakılmaz.
4. **Scriptler sadece AI içindir.** Kullanıcıya script editörü yok. Script'leri AI yazar, Godot arkada doğrular. Kullanıcı en fazla salt okunur görüntüleyebilir (karar bekliyor).
5. **AI kapsamı iki katmanlıdır.**
   - *Bağlamsal:* seçtiğin grup/parça hedef olur ("bu bir kapı, düğmesine basılınca...").
   - *Genel:* tüm projeyi değiştirebilen genel AI menüsü (ışık, arazi, efekt, sahne yapısı, ayarlar). Blok tabanlı değildir.
6. **AI izin matrisi.** Kategori bazında aç/kapa: Özellikler, Ortam/Işık, Arazi, Efekt/Animasyon, Karakter/NPC, Proje/Sahne, Script. "Modelleme" kategorisi kilitli.
7. **AI'ın her işlemi geri alınabilir** ve "AI ne değiştirdi" listesinde görünür (diff + toplu geri al).
8. **Görsel sadakat öncelik.** Işık motoru Godot'un `light_compute` (Burley + Schlick-GGX) hesabına, sky ambient ve tonemap formüllerine göre yazılır. Aynı sahne Godot'ta headless render edilip piksel farkı testiyle doğrulanır.

## 2. Seçilen özellikler ve kontrol kimde

Kontrol: **K** = kullanıcı arayüzü, **AI** = yalnız AI, **K+AI** = ikisi de. Aşama numarası bölüm 4'te.

### Parça ve malzeme
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 4 | Renk ve Material ön ayarları | K+AI | Roblox malzeme isimleri StandardMaterial3D'ye eşlenir | 3 |
| 5 | Transparency, Reflectance | K+AI | alpha ve metallic/specular | 3 |
| 6 | Anchored | K+AI | StaticBody3D / RigidBody3D seçimi. AI kodla uyum için değiştirebilir | 3 |
| 7 | CanCollide / CanTouch / CanQuery | K+AI | Collision layer/mask. AI değiştirebilir | 3 |
| 8 | Massless, yoğunluk, PhysicsMaterial | AI (+ özellik panelinde okuma) | | 5 |
| 9 | Texture ve Decal | K | | 5 |
| 12 | MeshPart (dışarıdan .glb/.obj) | K | Asset Manager ile bağlanır | 5 |
| 13 | Boyut / ofset / pivot düzenleme | K | | 3 |

### Gruplama
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 15 | Model nesnesi (PrimaryPart, pivot) | K | AI'ın "bu kapının ana parçası" bilgisi için de kullanılır | 3 |
| 17 | Edit Pivot | K | | 3 |
| 19 | Çift tıkla gruba gir, grup/parça geçişi | K | | 3 |

### Birleştirme (CSG)
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 20 | Union | K | **En önemlilerden.** three-bvh-csg ile hesaplanır, sonuç `ArrayMesh` olarak `.tscn`'ye yazılır, Godot'ta aynı görünür | 3b |
| 21 | Negate / Subtract | K | **En önemlilerden** | 3b |
| 22 | Intersect | K | **En önemlilerden** | 3b |
| 23 | Separate | K | Orijinal parçalar ve işlem reçetesi metadata'da saklanır, böylece geri ayrılabilir | 3b |
| 24 | Export Selection (.glb) | K | | 5 |

### Araçlar
| # | Özellik | Kontrol | Aşama |
|---|---|---|---|
| 27 | Local/Global eksen geçişi | K | 3 |
| 30 | Çoklu seçim, kutu seçim, Ctrl+tık | K | 3 |
| 31 | Kopyala / yapıştır / çoğalt | K | 3 |
| 33 | Duplicate/Distribute tool (diziyi çoğalt) | K | 3 |
| 37 | Seçim sınır kutusu ve boyut etiketi | K | 3 |
| 38 | Odaklan (F), Roblox gibi kamera dolaşımı | K | 3 |
| 39 | Collisions modu (sürüklerken çarpışma) | K | 4 (Godot fiziğine ihtiyaç duyar, açık risk) |

### Paneller
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 43 | Toolbox ve model pazarı | K | İlk sürümde yerel kütüphane. Çevrimiçi paylaşım ayrı bir sunucu işi, sonraya | 5 |
| 46 | Asset Manager | K+AI | AI kullanılabilir asset listesini görür | 5 |
| 49 | Attributes editörü | K+AI | Düğüm metadata'sına yazılır, AI scriptleri okur | 3 |
| 50 | Dockable panel düzeni, kaydetme | K | | 3 |
| 51 | Panelleri gizle/göster, sekmeli sahne | K | | 3 |
| 52 | Tema (koyu/açık) | K | | 3 |
| 96 | Kısayol tuşlarını özelleştirme | K | | 3 |

### Dünya, ışık, ortam (AI da değiştirebilir)
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 56 | Atmosphere / sis | K+AI | | 2 |
| 57 | Bloom, Blur, ColorCorrection, SunRays, DoF | K+AI | Environment efektleri. İlk sürümde Godot'a yazılır, önizlemede yaklaşık gösterilir | 5 |
| 58 | Point / Spot / Surface ışık | K+AI | | 2 |
| 59 | Gölge kalitesi | AI | | 2 |
| 60 | Gökyüzü ve HDRI özelleştirme | K+AI | | 2 |
| 61 | Su ve hava durumu efektleri | K+AI | | 6 |

### Arazi (K+AI)
| # | Özellik | Not | Aşama |
|---|---|---|---|
| 62 | Fırçayla arazi çizme | Godot'ta yerleşik arazi yok, kendi sistemimiz | 6 |
| 63 | Generate (gürültüyle üretme) | AI kolayca çağırabilir | 6 |
| 64 | Heightmap içe/dışa aktarma | | 6 |
| 65 | Su | Shader tabanlı | 6 |
| 66 | Malzeme boyama | Splatmap shader | 6 |

### Animasyon ve efekt (hepsi AI, 67–73 için K+AI düzenleme arayüzü ayrıca karar bekliyor)
| # | Özellik | Not | Aşama |
|---|---|---|---|
| 67 | Animation Editor | AnimationPlayer, `.tscn` içinde Animation kaynağı | 6 |
| 68 | Tween mantığı | AI script üretir | 4 |
| 69 | ParticleEmitter | GPUParticles3D + ProcessMaterial | 6 |
| 70 | Trail ve Beam | | 6 |
| 71 | Highlight / outline | | 6 |
| 72 | Ses (3D ses, gruplar) | AudioStreamPlayer3D | 6 |
| 73 | Cutscene / kamera yolu | | 6 |

### Karakter ve NPC (hepsi K+AI)
| # | Özellik | Not | Aşama |
|---|---|---|---|
| 74 | Rig Builder | | 7 |
| 75 | Humanoid (can, hız, zıplama) | CharacterBody3D şablonu, davranışlar AI scripti | 7 |
| 76 | Avatar importer / giysi | **Anlamı netleşmeli**, aşağıda soru | 7 |
| 77 | Pathfinding | NavigationRegion3D + AI scripti | 7 |

### Test ve proje
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 85 | Play / Run / Stop | K | Godot arkadan oyunu başlatır | 4 |
| 86 | Play Here | K | Geçici bir spawn noktası enjekte edilir, `.tscn` kirletilmez | 4 |
| 88 | Cihaz emülatörü | K | Görünüm ve oyun penceresi boyutları | 5 |
| 89 | Performans paneli | K | Play sırasında enjekte edilen küçük debug eklentisi FPS/çizim sayısını Studio'ya yollar | 5 |
| 91 | Proje aç/kaydet, otomatik kaydet/kurtarma | K | | 1 |
| 93 | Çoklu sahne | K+AI | AI sahne oluşturup bağlayabilir | 5 |

## 3. Mimari etkiler

```
┌─────────────── Electron ────────────────┐
│ Arayüz (paneller, viewport, gizmo)       │──┐
│ AI paneli (bağlamsal + genel menü)       │──┤  hepsi aynı
└──────────────────────────────────────────┘  │  komutlarla konuşur
        Komut Katmanı (Command Bus) ◄─────────┘
        - komut şeması, izin matrisi, undo, değişiklik günlüğü
                │
   Sahne Modeli (bellekte)  ⇄  .tscn okuyucu/yazıcı ("bilinmeyeni koru")
                │                        │
      Işık motoru (Godot BRDF)     Proje klasörü ⇄ dosya izleyici
                                          │
                                   Godot (arkada: Play, doğrulama,
                                   referans render, headless komutlar)
```

Modüller: `core/tscn` (ayrıştırıcı), `core/commands`, `core/permissions`, `render/` (ışık motoru, CSG, arazi, parçacık önizleme), `ui/` (paneller), `ai/` (sağlayıcı, bağlam üretici, araç şemaları), `godot/` (süreç yönetimi, doğrulama, play).

## 4. Aşamalar

1. **Çekirdek:** `.tscn` okuma/yazma ve "bilinmeyeni koru" testi, Godot'u arkadan çağırma, proje aç/kaydet, otomatik kaydet (#91)
2. **Işık motoru:** Burley+GGX, sky ambient, tonemap, gölge, sis, ışık türleri, Godot ile piksel karşılaştırma testi
3. **Modelleme çekirdeği:** viewport, parçalar, gruplar, Explorer, araçlar, malzeme/çarpışma özellikleri, paneller, kısayollar
   - **3b:** Union / Subtract / Intersect / Separate
4. **AI çekirdeği:** komut katmanı üzerinden AI araçları, bağlamsal + genel menü, izin matrisi, script yazma + Godot doğrulama döngüsü, kapı örneği, anında/birikmiş mod, Play / Play Here
5. **Zenginleştirme:** Toolbox, Asset Manager, texture/decal, MeshPart, Export, efektler (#57), emülatör, performans paneli, çoklu sahne
6. **Arazi ve efektler:** arazi, su, animasyon, parçacık, trail, outline, ses, cutscene
7. **Karakter ve NPC:** rig, humanoid, pathfinding

Işık motoru, modellemeden **önce** gelir çünkü sonradan düzeltmesi çok zor.

## 5. Açık sorular

1. **Arazi türü:** Roblox gibi voxel (mağara/oyuk yapılabilir ama çok daha zor) mu, yükseklik haritası (heightmap, daha basit ve hızlı, mağara yok) mı?
2. **Kural 3 (AI modelleme yapmaz):** Bu kural sabit mi kalsın, yoksa bir anahtarla açabileceğin bir izin mi olsun?
3. **Script görüntüleme:** AI'ın yazdığı script'i salt okunur görmek ister misin (hatayı anlamak için), yoksa tamamen gizli mi?
4. **#76 Avatar importer / giysi:** Roblox'taki gibi karakter özelleştirme sistemi mi demek istedin (giysi, aksesuar giydirme), yoksa dışarıdan karakter modeli (.glb) içe aktarmak mı?
5. **#43 Toolbox:** İlk sürümde sadece yerel kütüphane yeterli mi? Çevrimiçi paylaşım için ayrıca bir sunucu gerekir.
6. **Animasyon/efekt düzenleme (67-73):** AI yapsın dedin. Bunlar için kullanıcı arayüzünde de elle düzenleme olsun mu (zaman çizelgesi, parçacık ayar paneli)?
7. **Eski sorular:** Godot sürümün, AI sağlayıcısı (Claude API?) ve düğme etkileşimi (E tuşu / temas / tıklama).
