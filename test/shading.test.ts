import { describe, expect, it } from "vitest";
import {
  PI, dGGX, vGGX, f0, lightColor, lightCompute, linearToSrgb, srgbToLinear, omniAttenuation, spotAttenuation,
  schlickFresnel, energyCompensation, shade,
} from "../src/render/godot-shading.js";
import { applyTonemap, tonemapParams, environmentWhite, type TonemapSettings } from "../src/render/godot-tonemap.js";
import { integrateBrdf, buildDfgLut } from "../src/render/dfg.js";
import { normalize, reflect, type Vec3 } from "../src/render/vec.js";

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const N: Vec3 = [0, 0, 1];
const white: Vec3 = [1, 1, 1];
const surf = (over: Partial<{ metallic: number; roughness: number; specular: number }> = {}) => ({
  albedo: white, metallic: 0, roughness: 0.5, specular: 0.5, ...over,
});

describe("renk uzayı ve ışık enerjisi", () => {
  it("sRGB gidiş-dönüş", () => {
    for (const v of [0, 0.001, 0.04, 0.2, 0.5, 0.9, 1]) close(linearToSrgb(srgbToLinear([v, v, v]))[0], v, 1e-9);
  });
  it("0.5 sRGB ≈ 0.2140 lineer (Godot'un eğrisi)", () => {
    close(srgbToLinear([0.5, 0.5, 0.5])[0], 0.21404114, 1e-6);
  });
  it("enerji π ile çarpılır (fiziksel birim kapalı)", () => {
    const c = lightColor([1, 1, 1], 2);
    close(c[0], 2 * PI);
  });
});

describe("Burley diffuse + GGX specular", () => {
  it("N=V=L, beyaz ışık enerji 1 → diffuse tam 1.0 (π × 1/π, Lambert'e denk)", () => {
    const c = lightColor([1, 1, 1], 1);
    const r = lightCompute(N, N, N, c, true, 1, surf({ roughness: 1 }), 0.5, [1, 1, 1]);
    close(r.diffuse[0], 1.0, 1e-9);
  });

  it("ışık yüzeye dik değilken diffuse azalır, teğetsel ışıkta 0 olur", () => {
    const c = lightColor([1, 1, 1], 1);
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return lightCompute(N, normalize([Math.sin(a), 0, Math.cos(a)]), N, c, true, 1, surf(), 0.5, [1, 1, 1]).diffuse[0];
    };
    expect(at(0)).toBeGreaterThan(at(30));
    expect(at(30)).toBeGreaterThan(at(60));
    expect(at(60)).toBeGreaterThan(at(85));
    close(at(90), 0, 1e-9);
    const d60 = at(60);
    expect(d60).toBeGreaterThan(0.4);
    expect(d60).toBeLessThan(0.65);
  });

  it("metallic=1 → diffuse yok; specular var", () => {
    const c = lightColor([1, 1, 1], 1);
    const r = lightCompute(N, N, N, c, true, 1, { ...surf({ metallic: 1 }), albedo: [1, 0.8, 0.2] }, 0.5, [1, 1, 1]);
    expect(r.diffuse).toEqual([0, 0, 0]);
    expect(r.specular[0]).toBeGreaterThan(0);
    expect(r.specular[0]).toBeGreaterThan(r.specular[2]); // altın rengi: kırmızı > mavi
  });

  it("yansıma yönünde specular tepe yapar", () => {
    const c = lightColor([1, 1, 1], 1);
    const L = normalize([0.5, 0, 0.8]);
    const Vmirror = normalize(reflect([-L[0], -L[1], -L[2]], N)); // V = L'nin aynası
    const Voff = normalize([-0.6, 0.3, 0.7]);
    const peak = lightCompute(N, L, Vmirror, c, true, 1, surf({ roughness: 0.3 }), 0.5, [1, 1, 1]).specular[0];
    const off = lightCompute(N, L, Voff, c, true, 1, surf({ roughness: 0.3 }), 0.5, [1, 1, 1]).specular[0];
    expect(peak).toBeGreaterThan(off * 3);
  });

  it("roughness düşünce specular tepesi keskinleşir (D_GGX)", () => {
    expect(dGGX(1, 0.05 * 0.05)).toBeGreaterThan(dGGX(1, 0.5 * 0.5));
    expect(vGGX(1, 1, 0.25)).toBeGreaterThan(0);
  });

  it("F0: dielektrik 0.16·spec² = 0.04, metal albedo'ya gider", () => {
    close(f0(0, 0.5, white)[0], 0.04);
    expect(f0(1, 0.5, [0.9, 0.5, 0.1])).toEqual([0.9, 0.5, 0.1]);
  });

  it("Schlick Fresnel uçları", () => {
    close(schlickFresnel(1), 0);
    close(schlickFresnel(0), 1);
  });
});

describe("ışık sönümleme", () => {
  it("omni: menzilde 0, yakında büyük, ara değer formüle uyar", () => {
    close(omniAttenuation(5, 1 / 5, 1), 0);
    close(omniAttenuation(2.5, 1 / 5, 1), Math.pow(1 - Math.pow(0.5, 4), 2) / 2.5, 1e-9);
    expect(omniAttenuation(0.5, 1 / 5, 1)).toBeGreaterThan(omniAttenuation(2, 1 / 5, 1));
  });
  it("spot: eksen üstünde ≈ tam, koni kenarında 0", () => {
    const dir: Vec3 = [0, 0, -1];
    const cosA = Math.cos((45 * Math.PI) / 180);
    const on = spotAttenuation(1, 1 / 5, 1, dir, dir, cosA, 1);
    const edge = spotAttenuation(1, 1 / 5, 1, normalize([Math.sin(Math.PI / 4), 0, -Math.cos(Math.PI / 4)]), dir, cosA, 1);
    close(on, omniAttenuation(1, 1 / 5, 1) * (1 - 1e-4), 1e-9);
    close(edge, 0, 1e-9);
  });
});

describe("DFG tablosu ve enerji telafisi", () => {
  it("ayna gibi yüzeyde y≈1, x≈0", () => {
    const [x, y] = integrateBrdf(0.99, 0.05, 512);
    expect(y).toBeGreaterThan(0.9);
    expect(x).toBeLessThan(0.1);
  });
  it("değişmezler: y (toplam yansıma, F=1) ≤ 1 ve 0 ≤ x (Fresnel ağırlıklı) ≤ y", () => {
    for (const r of [0.1, 0.3, 0.6, 1.0]) for (const v of [0.1, 0.5, 0.9]) {
      const [x, y] = integrateBrdf(v, r, 512);
      expect(y).toBeLessThan(1.08); // Monte Carlo hata payı
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(y + 1e-9);
    }
  });
  it("f0=0.04 dielektrik için toplam yansıma 0..1 arasında kalır", () => {
    const [x, y] = integrateBrdf(0.7, 0.4, 512);
    const f0v = 0.04;
    const total = (1 - f0v) * x + f0v * y; // f90=1: (f90-f0)*x + f0*y
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(1);
  });
  it("tablo boyutu ve içerik mantıklı", () => {
    const lut = buildDfgLut(8, 64);
    expect(lut.length).toBe(8 * 8 * 2);
    expect(lut.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });
  it("enerji telafisi ≥ 1", () => {
    const e = energyCompensation([0.04, 0.04, 0.04], 0.8);
    expect(e[0]).toBeGreaterThanOrEqual(1);
  });
});

describe("shade(): birleştirme sırası", () => {
  const ambientOnly = (s: ReturnType<typeof surf>, amb: Vec3, rad: Vec3, env: [number, number]) =>
    shade(s, N, N, [], { ambient: amb, radiance: rad, envBRDF: env, NdotV: 1 });

  it("ışık yok, ortam yok → siyah", () => {
    expect(ambientOnly(surf(), [0, 0, 0], [0, 0, 0], [0, 1]).color).toEqual([0, 0, 0]);
  });
  it("metal: ambient diffuse yok, sadece yansıma", () => {
    const r = ambientOnly({ ...surf({ metallic: 1, roughness: 0.2 }), albedo: [1, 0.8, 0.2] }, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.05, 0.9]);
    expect(r.parts.ambient).toEqual([0, 0, 0]);
    expect(r.parts.indirectSpecular[0]).toBeGreaterThan(0);
  });
  it("dielektrik: ambient = ambient × albedo", () => {
    const r = ambientOnly({ ...surf(), albedo: [0.5, 0.25, 1] }, [0.4, 0.4, 0.4], [0, 0, 0], [0, 1]);
    close(r.parts.ambient[0], 0.2);
    close(r.parts.ambient[1], 0.1);
    close(r.parts.ambient[2], 0.4);
  });
  it("direkt ışık ile Lambert denkliği: beyaz, enerji 1, N=L → renk ≈ 1 (+ küçük specular)", () => {
    const c = lightColor([1, 1, 1], 1);
    const r = shade(surf({ roughness: 1 }), N, N, [{ L: N, color: c, attenuation: 1, isDirectional: true, specularAmount: 0.5 }], {
      ambient: [0, 0, 0], radiance: [0, 0, 0], envBRDF: [0, 1], NdotV: 1,
    });
    expect(r.parts.diffuse[0]).toBeCloseTo(1.0, 6);
  });
  it("gölge 0 → direkt katkı yok", () => {
    const c = lightColor([1, 1, 1], 1);
    const r = shade(surf(), N, N, [{ L: N, color: c, attenuation: 1, isDirectional: false, specularAmount: 0.5, shadow: 0 }], {
      ambient: [0, 0, 0], radiance: [0, 0, 0], envBRDF: [0, 1], NdotV: 1,
    });
    expect(r.color).toEqual([0, 0, 0]);
  });
});

describe("tonemap", () => {
  const base: TonemapSettings = { mode: "linear", exposure: 1, white: 1, agxContrast: 1.25 };
  const s = (mode: TonemapSettings["mode"], extra: Partial<TonemapSettings> = {}): TonemapSettings => ({ ...base, mode, ...extra });

  it("linear: aynen döner", () => {
    expect(applyTonemap([0.3, 2.5, 0.01], s("linear"))).toEqual([0.3, 2.5, 0.01]);
  });
  it("reinhard (white=1, SDR): Godot'un formülüne göre kimlik dönüşümü", () => {
    // color*(1+c/w²)/(1+c/max), w²=1, max=1 → c
    const out = applyTonemap([0.3, 2.5, 0.01], s("reinhard"));
    close(out[0], 0.3, 1e-9);
    close(out[1], 2.5, 1e-9);
  });
  it("reinhard (white=4): parlak değerleri sıkıştırır, beyaz noktası 1'e gider", () => {
    const set = s("reinhard", { white: 4 });
    const p = tonemapParams(set);
    close(p.x, 16);
    close(applyTonemap([4, 4, 4], set, p)[0], 1.0, 1e-9);
  });
  it("filmic: white=1 → 1", () => {
    close(applyTonemap([1, 1, 1], s("filmic"))[0], 1.0, 1e-9);
    const big = applyTonemap([10, 10, 10], s("filmic"))[0];
    // white=1 için f(1)=0.578 olur; sonsuzdaki sınır 0.967/0.578 ≈ 1.671 (Godot'un eğrisi, kırpma yok)
    expect(big).toBeGreaterThan(1);
    expect(big).toBeLessThan(1.671);
  });
  it("aces: white=1 → ≈1, nötr gri nötr kalır", () => {
    const o = applyTonemap([1, 1, 1], s("aces"));
    close(o[0], 1.0, 2e-4);
    close(o[0], o[1], 2e-4);
    close(o[1], o[2], 2e-4);
  });
  it("agx: çapraz nokta 0.18 → 0.18, gri nötr kalır, tekdüze artar", () => {
    const set = s("agx", { white: 16.29 });
    const o = applyTonemap([0.18, 0.18, 0.18], set);
    close(o[0], 0.18, 1e-4);
    close(o[0], o[1], 1e-6);
    let prev = -1;
    for (const v of [0.01, 0.05, 0.18, 0.5, 1, 4, 16]) {
      const t = applyTonemap([v, v, v], set)[0];
      expect(t).toBeGreaterThan(prev);
      prev = t;
    }
  });
  it("beyaz hesabı Godot'un environment_get_white'ına uyar", () => {
    expect(environmentWhite("linear", 8)).toBe(1);
    expect(environmentWhite("filmic", 0.2)).toBe(1);
    expect(environmentWhite("filmic", 6)).toBe(6);
    expect(environmentWhite("agx", 1)).toBe(2);
    expect(environmentWhite("agx", 16.29)).toBeCloseTo(16.29);
    expect(environmentWhite("reinhard", 0.5)).toBe(1);
  });
  it("negatif girdiyi 0'a kırpar (linear hariç)", () => {
    expect(applyTonemap([-1, 0.5, 0.5], s("filmic"))[0]).toBeCloseTo(applyTonemap([0, 0.5, 0.5], s("filmic"))[0], 12);
  });
});
