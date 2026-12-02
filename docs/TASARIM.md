# AiGodot Studio – Tasarım Belgesi (taslak 2)

## 0. Ürün tanımı

Godot hâlâ Godot: sıfırdan oyun yapma aracı. **Bu Studio Roblox değil ve Roblox'u kopyalamaya çalışmıyor.** Yaptığı iki şey var:
1. Modellemeyi rahatlatan, rahat bir **build mekaniği** (Roblox Studio'dan sadece "rahat his" alınır, özellik eşitliği hedef değil).
2. **Kod yazmayı senden alır:** ne istersen AI'a söylersin, o yapar.

Bu yüzden Roblox'a özgü kalıplar (Toolbox, hazır model pazarı vb.) ürüne dahil edilmez. AI'a ne dersen onu yapar, projeye önceden dayatılmış bir davranış yoktur.

**İki katman, iki ayrı kural.**

1. **Studio'nun kendi kontrolleri: kolaylık önceliklidir, biz tasarlarız.** Editör kamerası, bloğu tutup taşıma/döndürme/boyutlandırma, grid, gruplama, seçim: Roblox Studio'daki rahatlıkta olur. Roblox referansı burada serbesttir, çünkü bunlar oyunun parçası değil, Studio'nun kendi arayüzüdür.
2. **Oyunun içeriği: tercih yok.** Studio hiçbir oyun tasarımı kararı vermez: hazır oyuncu karakteri yok, R6/R15 gibi standart yok, hazır oyun kamerası ya da kontrol şeması yok, hazır fizik/etkileşim kalıbı yok, şablon yok. Kullanıcı gerçek Godot'ta ne kadar özgürse Studio'da da o kadar özgürdür: Godot'un sunduğu seçeneklerin **hiçbiri gizlenmez**.

**Program dili İngilizce.** Arayüzdeki tüm metinler, hata mesajları, ayar adları ve "kolay görünüm" isimleri İngilizcedir. (Bu belge ve bizim konuşmamız Türkçe kalır, program dili ayrıdır.) Aşağıda Türkçe yazılan "kolay isimler" tasarım anlatımıdır, programda karşılıkları İngilizce olur.

**Kolay görünüm + gelişmiş görünüm.** Godot'un teknik terimleri (StaticBody3D, collision layer...) çoğu kişiye zor gelir. Bu yüzden her ayar iki katmanlıdır: *Kolay görünüm* sade (İngilizce) isimler ve tek cümlelik açıklama kullanır, *Gelişmiş görünüm* Godot'un ham adlarını ve tüm seçeneklerini gösterir. Kolay görünüm özgürlüğü azaltmaz, sadece aynı seçeneklere kolay yol açar. Her kolay seçenek hangi Godot ayarına karşılık geldiğini gösterir. Kolay görünümde bile hiçbir seçenek önceden işaretli gelmez (varsayılan yok ilkesi).

**Varsayılan yok ilkesi.** Studio ve geliştirme sürecinde hiçbir şey "varsayılan" diye kendiliğinden seçilmez: etkileşim türü, Godot sürümü, AI izinleri, snap adımı, malzeme, kamera hızı, her şey kullanıcıdan gelir. Değer belirtilmemişse Studio sormak zorundadır ya da özelliği kapalı bırakır. Bir ayarı kullanıcı seçene kadar sessizce dolduran kod yazılmaz. Tek istisna Godot'un kendi dosya biçiminin gerektirdiği zorunlu alanlardır (örn. `format=3`), bunlar kullanıcı ayarı değil, biçimin kuralıdır.

Godot için rahat bir build mekaniği ve AI kodlama programı. Electron uygulaması, Godot arkada çalışır, proje dosyaları (`.tscn`, `.gd`, `project.godot`) tek gerçek kaynaktır.

## 1. Temel ilkeler

1. **Tek gerçek kaynak proje dosyalarıdır.** Studio ayrı bir kayıt tutmaz. Kapatıp Godot'ta açınca her şey orada durur. Dosya izleyici çift yönlü senkron sağlar.
2. **Ortak komut katmanı (Command Bus).** Her işlem bir komuttur (`set_property`, `create_terrain_brush`, `add_particle_emitter`...). Arayüz de AI da aynı komutları çağırır. Her komutun: adı, parametre şeması, undo'su ve "kim çağırabilir" etiketi vardır. AI'ın araç listesi bu şemalardan otomatik çıkar.
3. **Modelleme sende. AI modellemede en fazla öneri sunar.** Parça oluşturma, geometri, boyut, konum, gruplama ve union/subtract işlemlerini AI kendiliğinden yapmaz, sadece öneri yazar ("kapıya çerçeve eklenebilir"). Sen açıkça isteyip izin verdiğin an yapabilir, istemediğin sürece asla yapmaz. Bu kural komut katmanında zorla uygulanır, AI'ın sözüne bırakılmaz.
4. **Scriptler sadece AI içindir ve kodu görmezsin.** Script editörü ve kod görüntüleyici yok. Bir script olduğunu, dosya adını ve istersen konumunu görürsün (örn. "kapi_kontrol.gd, scriptler/ klasöründe"), içeriğini asla. Arayüz AI çıktısındaki kod bloklarını süzer, sadece dosya adı ve "ne yaptı" özeti gösterir. Godot kodu arkada doğrular.
5. **AI kapsamı iki katmanlıdır.**
   - *Bağlamsal:* seçtiğin grup/parça hedef olur ("bu bir kapı, düğmesine basılınca...").
   - *Genel:* tüm projeyi değiştirebilen genel AI menüsü (ışık, arazi, efekt, sahne yapısı, ayarlar). Blok tabanlı değildir.
6. **AI izin matrisi.** Kategori bazında aç/kapa: Özellikler, Ortam/Işık, Arazi, Efekt/Animasyon, Proje/Sahne, Script. Senin kuralın: AI modellemede **en fazla öneri** sunar, sen açıkça isteyip izin vermedikçe yapmaz. Diğer kategorilerin izni de senin seçimin, baştan açık gelmez.
7. **AI'ın her işlemi geri alınabilir** ve "AI ne değiştirdi" listesinde görünür (diff + toplu geri al).
8. **AI motoru bilgisayarında kurulu Claude Code'dur.** API anahtarı ve ayrı bir hesap gerekmez, Linux'ta Studio onu alt süreç olarak çalıştırır (ayrıntı bölüm 3b).
9. **Görsel sadakat öncelik.** Işık motoru Godot'un `light_compute` (Burley + Schlick-GGX) hesabına, sky ambient ve tonemap formüllerine göre yazılır. Aynı sahne Godot'ta headless render edilip piksel farkı testiyle doğrulanır.

## 2. Seçilen özellikler ve kontrol kimde

Kontrol: **K** = kullanıcı arayüzü, **AI** = yalnız AI, **K+AI** = ikisi de. Aşama numarası bölüm 4'te.

### Parça ve malzeme
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 4 | Renk ve malzeme | K+AI | Kolay görünümde sade seçimler (renk, parlaklık, saydamlık, metal...), gelişmiş görünümde Godot'un tüm Material tipleri ve özellikleri. Godot'un kendi kolay malzeme seçenekleri varsa onlar kullanılır | 3 |
| 5 | Transparency, Reflectance | K+AI | alpha ve metallic/specular | 3 |
| 6 | Hareket türü | K+AI | Kolay görünümde 6 sade seçenek (aşağıdaki tablo; İngilizce adlar programda görünen adlardır), gelişmiş görünümde Godot'un ham gövde türleri. AI kodla uyum için değiştirebilir | 3 |
| 7 | Çarpışma ve dokunma | K+AI | Kolay görünümde sade anahtarlar (katı mı, dokunmayı algılar mı, tıklanabilir mi), gelişmiş görünümde collision layer/mask ve shape. AI değiştirebilir | 3 |
| 8 | Massless, yoğunluk, PhysicsMaterial | K+AI | | 5 |
| 9 | Texture ve Decal | K | | 5 |
| 12 | MeshPart (dışarıdan .glb/.obj) | K | Asset Manager ile bağlanır | 5 |
| 13 | Boyut / ofset / pivot düzenleme | K | | 3 |

#### Hareket türü (kolay görünüm → Godot karşılığı)
Hiçbiri önceden seçili gelmez. Kullanıcı seçer.

| Programda görünen ad | Programda görünen tek cümlelik açıklama | Godot karşılığı |
|---|---|---|
| **No collision** | Only visible: nothing can touch it and it can't detect anything (decoration). | Gövdesiz MeshInstance3D |
| **Fixed** | Never moves on its own and blocks everything that hits it (walls, floors). | StaticBody3D |
| **Fixed, but movable** | Doesn't fall or get pushed, but moves when you or code tell it to, carrying and pushing things along (doors, elevators). | AnimatableBody3D |
| **Physics-driven** | Falls, rolls and gets pushed around by real physics (balls, crates). | RigidBody3D |
| **Code-controlled** | Moves only the way code tells it to, but stops at walls and slides along floors (players, enemies, patrol robots). | CharacterBody3D |
| **Trigger zone** | Not solid, things pass through, but it reports when something enters or leaves (pressure plates, checkpoints, pickups). | Area3D |

Bu açıklamalar seçeneğin yanında her zaman görünür. "Hangisi bana uyar?" gibi bir yardımcı soru kutusu **yok** (kullanıcı kararı): kullanıcı kendi seçer ya da AI'a söyler.

**AI bu türleri serbestçe değiştirebilir (kullanıcı izni verildi).** Kullanıcı "bunu kapı gibi yap" dediğinde AI hareket türünü, çarpışma ve dokunma ayarlarını istediği gibi dönüştürebilir. Kolay listeyle sınırlı değildir: Godot'un tüm gövde türlerini kullanabilir ve gerekirse birleştirir (ör. düğme = Fixed gövde + üstünde Trigger zone). Bu, izin matrisinde "Properties" kategorisinin açık olduğu anlamına gelir. Modelleme kategorisi kuralı (sadece öneri) değişmedi.

"Sabit ama hareket edebilir", Roblox'taki Anchored fikrinin Godot'ta doğru karşılığıdır: tamamen sabit görünür ama hareket ettirilebilir.

### Gruplama
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 15 | Grup pivotu ve grup türü | K | Grup sıradan bir Node3D ya da kullanıcının seçtiği başka bir node türü olabilir. "Ana parça" gibi Roblox kavramı yok | 3 |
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
| 38 | Odaklan ve editör kamerası | K | Roblox Studio'daki kolay kamera kontrolleri (Studio'nun kendi arayüzü olduğu için serbest) | 3 |
| 39 | Collisions modu (sürüklerken çarpışma) | K | 4 (Godot fiziğine ihtiyaç duyar, açık risk) |

### Paneller
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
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
| 59 | Gölge kalitesi | K+AI | | 2 |
| 60 | Gökyüzü ve HDRI özelleştirme | K+AI | | 2 |
| 61 | Su ve hava durumu efektleri | K+AI | | 6 |

### Arazi (K+AI) – **ertelendi, acelesi yok**
Tür kararı (voxel / heightmap) sonra verilecek. Aşama 6 yerine "sonra" listesinde.
| # | Özellik | Not | Aşama |
|---|---|---|---|
| 62 | Fırçayla arazi çizme | Godot'ta yerleşik arazi yok, kendi sistemimiz | 6 |
| 63 | Generate (gürültüyle üretme) | AI kolayca çağırabilir | 6 |
| 64 | Heightmap içe/dışa aktarma | | 6 |
| 65 | Su | Shader tabanlı | 6 |
| 66 | Malzeme boyama | Splatmap shader | 6 |

### Animasyon ve efekt (hepsi K+AI: elle düzenleme arayüzü de olacak)
| # | Özellik | Not | Aşama |
|---|---|---|---|
| 67 | Animation Editor | AnimationPlayer, `.tscn` içinde Animation kaynağı | 6 |
| 68 | Tween mantığı | AI script üretir | 4 |
| 69 | ParticleEmitter | GPUParticles3D + ProcessMaterial | 6 |
| 70 | Trail ve Beam | | 6 |
| 71 | Highlight / outline | | 6 |
| 72 | Ses (3D ses, gruplar) | AudioStreamPlayer3D | 6 |
| 73 | Cutscene / kamera yolu | | 6 |

### Karakter ve NPC
**Yok.** Rig Builder, Humanoid ve avatar sistemleri (#74–76) kapsam dışı: Godot'ta karakteri oyunu tasarlarken sen yaparsın. Pathfinding (#77) karakter sistemi olmadığı için ayrı ele alınır: NavigationRegion3D'yi Studio ayarlar, davranışı AI scripti yazar (K+AI, Aşama 6). Karar: kalıyor.

### Test ve proje
| # | Özellik | Kontrol | Not | Aşama |
|---|---|---|---|---|
| 85 | Play / Run / Stop | K | Godot arkadan oyunu başlatır | 4 |
| 86 | Play Here | K | Geçici bir spawn noktası enjekte edilir, `.tscn` kirletilmez | 4 |
| 88 | Cihaz emülatörü | K | Görünüm ve oyun penceresi boyutları | 5 |
| 91 | Proje aç/kaydet, otomatik kaydet/kurtarma | K | | 1 |
| 93 | Çoklu sahne | K+AI | AI sahne oluşturup bağlayabilir | 5 |

## 2b. AI mesaj kutusu: gösterip alıntılama (mentions)

**Sorun:** "Kapının yanındaki iki düğmeden alttakini..." gibi tarifler hem zahmetli hem belirsiz.
**Çözüm:** Mesaj kutusunun altında **iki düğme**.

### Düğme 1: Pick object / asset
1. Mesajı yazarken bir yerde durursun, düğmeye basarsın.
2. Seçim moduna girilir: 3D görünümden bir blok, grup, trigger zone, ışık, herhangi bir node'u ya da Explorer / Asset Manager'dan bir asset'i (model, doku, ses, script dosya adı...) gösterirsin.
3. **Her tıklamadan sonra seçim modu kapanır.** Arka arkaya birden fazla nesne göstermek için **Ctrl basılı tutarak** tıklarsın: Ctrl basılı kaldığı sürece mod açık kalır, Ctrl bırakılınca ya da normal tıklamada kapanır. Esc iptal eder.
4. Seçilen her şey, yarım bıraktığın cümlede **imlecin olduğu yere** etiket (chip) olarak eklenir (ör. `Button_B · Trigger zone`). Yazmaya kaldığın yerden devam edersin.

### Düğme 2: Pick position
Bir nesneyi değil, 3D uzayda bir **koordinatı** göstermek içindir.
1. Düğmeye basarsın, 3D görünümde bir yere tıklarsın: **bir pivot** (üç eksenli taşıma tutacağı) tam o noktaya konur.
2. Pivotu X/Y/Z eksenlerinde fareyle sürükleyerek tam istediğin yere getirirsin (Studio'nun kendi taşıma araçlarındaki gibi, snap ayarı geçerlidir).
3. Bitince **sohbet penceresine döner** ve bir **onay** istenir (Confirm / Cancel). Cancel etiketi eklemeden çıkar.
4. Confirm'de, cümlede imlecin olduğu yere bir **koordinat etiketi** eklenir (ör. `Position (4.5, 0, -2)`). AI'a dünya koordinatı olarak gider.

### Ortak ayrıntılar
- Etiketin üzerine gelince, 3D görünümde o nesne ya da nokta vurgulanır. Etikete tıklayınca kamera ona odaklanır.
- Etiket silinebilir, mesaj içinde başka yere taşınabilir. Aynı mesajda istediğin kadar etiket olabilir.
- AI'a giden mesajda her etiket nesnenin/noktanın kimliğiyle değiştirilir ve sonuna bir **"Referenced objects"** bloğu eklenir: yol, tür, ebeveyn, kardeşler, boyut/konum, bağlı script dosyasının adı (içeriği değil). Böylece AI neyin kastedildiğini belirsizlik olmadan bilir. Koordinat etiketinde sadece koordinat gider.
- Nesne Studio içinde yeniden adlandırılır ya da taşınırsa etiket güncellenir. Godot'ta dışarıdan değişip bulunamıyorsa etiket kırmızı olur ve göndermeden önce uyarır. Koordinat etiketleri sabit kalır (nesneye bağlı değil).
- Aynı kutu hem bağlamsal hem genel AI menüsünde geçerlidir.
- Mesaj modelinde etiket, düz metinle iç içe geçen bir parçadır: `{ type: "node" | "asset" | "position", ... }`.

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

Modüller: `core/tscn` (ayrıştırıcı), `core/commands`, `core/permissions`, `render/` (ışık motoru, CSG, arazi, parçacık önizleme), `ui/` (paneller), `ai/` (Claude Code süreç yönetimi, yerel MCP sunucusu, bağlam üretici, araç şemaları, kod süzgeci), `godot/` (süreç yönetimi, doğrulama, play).

## 3b. Claude Code entegrasyonu (Linux)

Studio, kurulu `claude` komutunu alt süreç olarak başlatır (headless, akış çıktılı). Nasıl:

- **Çalışma klasörü:** Godot proje klasörü. Claude Code dosyaları kendi araçlarıyla okur.
- **Studio'nun yerel MCP sunucusu:** Studio açıkken `localhost`'ta küçük bir MCP sunucusu çalışır. Komut Katmanı'ndaki komutlar (`set_property`, `set_environment`, `add_particles`...) buradan Claude Code'a araç olarak sunulur. İzin matrisi bu sunucuda uygulanır: kilitli kategorinin aracı hiç görünmez.
- **Dosya yazma kısıtı:** Claude Code'un kendi Edit/Write izni sadece `.gd` dosyalarına açılır, `.tscn` ve `project.godot` yazmaya kapatılır (deny kuralları). Sahne değişikliği yalnızca MCP komutlarıyla olur, böylece "modelleme yapmaz" kuralı atlatılamaz.
- **Script doğrulama:** AI `.gd` yazınca Studio Godot'a headless kontrol yaptırır, hata varsa çıktıyı Claude Code'a geri verir, düzeltmesini ister.
- **Kodu gizleme:** Akış çıktısındaki kod blokları ve dosya içerikleri arayüze ulaşmadan süzülür. Kullanıcı sadece "kapi_kontrol.gd yazıldı, scriptler/" ve düz dilde özeti görür.
- **Modlar:** *Anında:* her istek hemen bir Claude Code çağrısı. *Birikmiş:* istekler kuyruğa girer, "çalıştır" deyince tek oturumda toplu işlenir.
- **Maliyet ve limit:** Claude Code abonelik/kullanım limitini kullanır. Studio kullanım yoğunluğunu göstermez, limit hatasını okunur biçimde yüzeye çıkarır.
- **Sağlık denetimi:** Açılışta `claude --version` ve oturum açık mı kontrol edilir, eksikse panel kurulum adımını gösterir.

**Hedef platform: Linux.** Godot süreçleri, dosya izleme ve paketleme (AppImage/.deb) buna göre. Diğer platformlar sonra.

## 4. Aşamalar

1. **Çekirdek:** `.tscn` okuma/yazma ve "bilinmeyeni koru" testi, Godot'u arkadan çağırma, proje aç/kaydet, otomatik kaydet (#91)
2. **Işık motoru:** Burley+GGX, sky ambient, tonemap, gölge, sis, ışık türleri, Godot ile piksel karşılaştırma testi
3. **Modelleme çekirdeği:** viewport, parçalar, gruplar, Explorer, araçlar, malzeme/çarpışma özellikleri, paneller, kısayollar
   - **3b:** Union / Subtract / Intersect / Separate
4. **AI çekirdeği:** Claude Code alt süreci + yerel MCP sunucusu, mesaj kutusu, **Pick object / asset** ve **Pick position** etiketleri (2b), komut katmanı araçları, bağlamsal + genel menü, izin matrisi, kod gizleme süzgeci, script yazma + Godot doğrulama döngüsü, kapı örneği, anında/birikmiş mod, Play / Play Here
5. **Zenginleştirme:** Asset Manager, texture/decal, MeshPart, Export, efektler (#57), emülatör, çoklu sahne
6. **Efektler:** su/hava, animasyon, parçacık, trail, outline, ses, cutscene, pathfinding
7. **Arazi (ertelendi):** tür kararı sonra, fırça, generate, heightmap, su, malzeme boyama

Işık motoru, modellemeden **önce** gelir çünkü sonradan düzeltmesi çok zor.

## 5. Kararlar ve açık noktalar

Verilen kararlar: AI modellemede sadece öneri sunar (izinle açılır) · script kodu gizli, dosya adı ve konum görünür · karakter sistemi yok · arazi ertelendi · performans paneli (#89) çıkarıldı · **Toolbox/model pazarı iptal** · AI motoru Claude Code, Linux · animasyon/efekt için hem AI hem elle arayüz · ürün Roblox kopyası değil, sadece rahat build mekaniği + AI kodlama · **tercih yok: Godot'un özgürlüğü olduğu gibi sunulur, hazır karakter/standart yok**.

Henüz senden gelmemiş, bu yüzden **Studio ilgili özelliği sen karar verene kadar kapalı tutar / sorar**:
1. **Godot sürümü:** Hangi sürümle çalışacağız? (Biçimin sürüme bağlı kısımları buna göre yazılır.)
2. **AI ile konuşma dili:** Arayüz İngilizce ama AI'a istediğin dilde (ör. Türkçe) yazabilirsin. Bunun için ayrı bir kısıtlama koymuyorum, istersen söyle.
