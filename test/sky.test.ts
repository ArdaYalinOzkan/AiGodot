import { describe, expect, it } from "vitest";
import {
  GODOT_PROCEDURAL_SKY, proceduralSkyColor, filteredRadiance, radianceAt, godotFilterSampleCount,
  environmentLight, ROUGHNESS_LAYERS, type EnvironmentModel,
} from "../src/render/godot-sky.js";
import { srgbToLinear } from "../src/render/godot-shading.js";
import { normalize, type Vec3 } from "../src/render/vec.js";

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const lum = (c: Vec3) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const sky = (d: Vec3) => proceduralSkyColor(d, GODOT_PROCEDURAL_SKY);

describe("ProceduralSky gölgelendiricisi", () => {
  it("tepe noktasında sky_top_color, ufukta horizon rengi", () => {
    const top = sky([0, 1, 0]);
    const t = srgbToLinear(GODOT_PROCEDURAL_SKY.skyTopColor);
    for (let i = 0; i < 3; i++) close(top[i]!, t[i]!, 1e-9);
    const hor = sky([1, 0, 0]); // y=0 → step(0,0)=1 → gökyüzü tarafı, v_angle=0 → horizon rengi
    const h = srgbToLinear(GODOT_PROCEDURAL_SKY.skyHorizonColor);
    for (let i = 0; i < 3; i++) close(hor[i]!, h[i]!, 1e-9);
  });
  it("dipte ground_bottom_color, ufkun hemen altında ground horizon", () => {
    const bot = sky([0, -1, 0]);
    const g = srgbToLinear(GODOT_PROCEDURAL_SKY.groundBottomColor);
    for (let i = 0; i < 3; i++) close(bot[i]!, g[i]!, 1e-9);
    const justBelow = sky(normalize([1, -1e-9, 0]));
    const gh = srgbToLinear(GODOT_PROCEDURAL_SKY.groundHorizonColor);
    for (let i = 0; i < 3; i++) close(justBelow[i]!, gh[i]!, 1e-6);
  });
  it("enerji çarpanı uygulanır", () => {
    const c = proceduralSkyColor([0, 1, 0], { ...GODOT_PROCEDURAL_SKY, energyMultiplier: 3 });
    close(c[0], 3 * srgbToLinear(GODOT_PROCEDURAL_SKY.skyTopColor)[0]);
  });
  it("gökyüzü yukarıda yerden daha parlak", () => {
    expect(lum(sky([0, 1, 0]))).toBeGreaterThan(lum(sky([0, -1, 0])));
  });
});

describe("radiance filtresi", () => {
  it("sabit gökyüzünde her pürüzlülükte aynı sabiti verir", () => {
    const flat = (): Vec3 => [0.3, 0.5, 0.7];
    for (const r of [0, 0.3, 1]) {
      const v = filteredRadiance(flat, [0.3, 0.9, 0.1].map((x) => x / Math.hypot(0.3, 0.9, 0.1)) as Vec3, r, 256);
      close(v[0], 0.3, 1e-9);
      close(v[2], 0.7, 1e-9);
    }
  });
  it("pürüzlülük 0 → doğrudan gökyüzü örneği", () => {
    const d = normalize([0.2, 0.7, -0.4]);
    expect(filteredRadiance(sky, d, 0, 128)).toEqual(sky(d));
  });
  it("pürüzlülük arttıkça ufuk yönü yukarı-aşağı karışır (ufuk radiance'ı değişir)", () => {
    const horiz: Vec3 = [1, 0, 0];
    const sharp = lum(filteredRadiance(sky, horiz, 0, 64));
    const blurry = lum(filteredRadiance(sky, horiz, 1, 2048));
    expect(Math.abs(sharp - blurry)).toBeGreaterThan(1e-3);
  });
  it("tamamen bulanık katmanda yukarı bakan normal aşağıya bakandan aydınlık (ambient yönlülüğü)", () => {
    const up = lum(filteredRadiance(sky, [0, 1, 0], 1, 2048));
    const down = lum(filteredRadiance(sky, [0, -1, 0], 1, 2048));
    expect(up).toBeGreaterThan(down);
  });
  it("deterministik (aynı girdi, aynı sonuç)", () => {
    const a = filteredRadiance(sky, normalize([1, 1, 0]), 0.6, 512);
    const b = filteredRadiance(sky, normalize([1, 1, 0]), 0.6, 512);
    expect(a).toEqual(b);
  });
  it("Godot'un örnek sayısı formülü: max(32*4*r,4) → 64'ün katı", () => {
    expect(godotFilterSampleCount(0.1)).toBe(64);
    expect(godotFilterSampleCount(0.5)).toBe(64);
    // tamsayı bölmesi: 96/64 = 1 → 64 örnek (Godot'un shader'ı aynen böyle yuvarlıyor)
    expect(godotFilterSampleCount(0.75)).toBe(64);
    expect(godotFilterSampleCount(1)).toBe(128); // 128/64 = 2 → 128
  });
  it("radianceAt: lod = sqrt(roughness)*7, komşu katmanlar arasında karışır", () => {
    const d = normalize([0.3, 0.6, 0.2]);
    const s = () => 256;
    const maxLod = ROUGHNESS_LAYERS - 1;
    // roughness=1 → lod=7 → tam son katman
    const full = radianceAt(sky, d, 1, s);
    const layer7 = filteredRadiance(sky, d, 1, 256);
    for (let i = 0; i < 3; i++) close(full[i]!, layer7[i]!, 1e-12);
    // roughness = (3.5/7)² → lod=3.5 → 3. ve 4. katmanın ortası
    const r = (3.5 / maxLod) ** 2;
    const mid = radianceAt(sky, d, r, s);
    const a = filteredRadiance(sky, d, 3 / maxLod, 256);
    const b = filteredRadiance(sky, d, 4 / maxLod, 256);
    for (let i = 0; i < 3; i++) close(mid[i]!, (a[i]! + b[i]!) / 2, 1e-9);
  });
});

describe("ortam modeli (environment_bake_panorama mantığı)", () => {
  const base: EnvironmentModel = {
    background: "clear_color", bgColor: [0, 0, 0], bgEnergyMultiplier: 1, clearColor: [0.3, 0.3, 0.3],
    ambientSource: "bg", ambientColor: [0, 0, 0], ambientEnergy: 1, ambientSkyContribution: 1,
    reflectionSource: "bg",
  };
  const samples = () => 128;

  it("arka plan = clear color, ambient kaynağı BG → ambient clear color'ın lineer hâli", () => {
    const e = environmentLight(base, samples);
    const lin = srgbToLinear([0.3, 0.3, 0.3])[0];
    close(e.ambient([0, 1, 0])[0], lin, 1e-9);
    close(e.radiance([0, 1, 0], 0.5)[0], lin, 1e-9);
  });
  it("sky_contribution=0 → düz ambient rengi, 0.5 → karışım", () => {
    const withColor = { ...base, ambientColor: [1, 1, 1] as Vec3, ambientEnergy: 0.5 };
    const zero = environmentLight({ ...withColor, ambientSkyContribution: 0 }, samples).ambient([0, 1, 0])[0];
    close(zero, 0.5, 1e-9); // lineer(1)=1 × enerji 0.5
    const half = environmentLight({ ...withColor, ambientSkyContribution: 0.5 }, samples).ambient([0, 1, 0])[0];
    close(half, 0.5 * 0.5 + 0.5 * srgbToLinear([0.3, 0.3, 0.3])[0], 1e-9);
  });
  it("bg_energy_multiplier arka plan rengine uygulanır", () => {
    const e = environmentLight({ ...base, bgEnergyMultiplier: 2 }, samples);
    close(e.ambient([0, 1, 0])[0], 2 * srgbToLinear([0.3, 0.3, 0.3])[0], 1e-9);
  });
  it("gökyüzü arka planı: ambient yönlü, yukarı > aşağı", () => {
    const e = environmentLight({ ...base, background: "sky", sky: GODOT_PROCEDURAL_SKY }, () => 1024);
    expect(lum(e.ambient([0, 1, 0]))).toBeGreaterThan(lum(e.ambient([0, -1, 0])));
  });
  it("ambient kaynağı 'disabled' ve BG clear color: yine de panorama arka plan rengi (Godot koduna göre)", () => {
    // use_ambient_light=false → panorama_color doğrudan arka plan rengi
    const e = environmentLight({ ...base, ambientSource: "disabled" }, samples);
    close(e.ambient([0, 1, 0])[0], srgbToLinear([0.3, 0.3, 0.3])[0], 1e-9);
  });
});
