import { type Vec3, add, scale, mixV, mix, clamp, cross, normalize } from "./vec.js";
import { srgbToLinear } from "./godot-shading.js";
import { GODOT_DEFAULT_CLEAR_COLOR_SRGB } from "./godot-defaults.js";

/**
 * Godot'un gökyüzü ve ortam ışığı modeli.
 * Kaynak:
 *  - scene/resources/3d/sky_material.cpp  (ProceduralSkyMaterial gölgelendiricisi ve parametre dönüşümleri)
 *  - servers/rendering/renderer_rd/shaders/effects/octmap_roughness*.glsl  (radiance filtresi)
 *  - servers/rendering/renderer_rd/renderer_scene_render_rd.cpp  (environment_bake_panorama: ambient kaynağı mantığı)
 *  - forward_clustered/scene_forward_clustered.glsl  (radiance örnekleme: lod = sqrt(roughness) * MAX_ROUGHNESS_LOD)
 *
 * EKSİK (bilinçli): gökyüzündeki güneş diski (LIGHT0..3), sky_cover dokusu, PhysicalSky/Panorama gökyüzü, debanding.
 */

/** ProceduralSkyMaterial'ın kullanıcı parametreleri (Godot'un kendi özellik adları/birimleri). */
export interface ProceduralSky {
  skyTopColor: Vec3; // sRGB
  skyHorizonColor: Vec3;
  skyCurve: number;
  skyEnergyMultiplier: number;
  groundBottomColor: Vec3;
  groundHorizonColor: Vec3;
  groundCurve: number;
  groundEnergyMultiplier: number;
  energyMultiplier: number; // "exposure" uniform'u
}

/** Godot'un ProceduralSkyMaterial varsayılanları (sky_material.cpp kurucusu). Dosyada yazılmayan özellikler için. */
export const GODOT_PROCEDURAL_SKY: ProceduralSky = {
  skyTopColor: [0.385, 0.454, 0.55],
  skyHorizonColor: [0.6463, 0.6558, 0.6708],
  skyCurve: 0.15,
  skyEnergyMultiplier: 1,
  groundBottomColor: [0.2, 0.169, 0.133],
  groundHorizonColor: [0.6463, 0.6558, 0.6708],
  groundCurve: 0.02,
  groundEnergyMultiplier: 1,
  energyMultiplier: 1,
};

/** EYEDIR: dünya uzayı, Y yukarı. Dönen değer LİNEER radiance. */
export function proceduralSkyColor(dir: Vec3, p: ProceduralSky): Vec3 {
  const invSkyCurve = 0.6 / p.skyCurve;
  const invGroundCurve = 0.6 / p.groundCurve;
  const top = scale(srgbToLinear(p.skyTopColor), p.skyEnergyMultiplier);
  const skyH = scale(srgbToLinear(p.skyHorizonColor), p.skyEnergyMultiplier);
  const groundB = scale(srgbToLinear(p.groundBottomColor), p.groundEnergyMultiplier);
  const groundH = scale(srgbToLinear(p.groundHorizonColor), p.groundEnergyMultiplier);

  const vAngle = clamp(dir[1], -1, 1);
  const sky = mixV(top, skyH, clamp(Math.pow(1.0 - vAngle, invSkyCurve), 0, 1));
  const ground = mixV(groundB, groundH, clamp(Math.pow(1.0 + vAngle, invGroundCurve), 0, 1));
  const c = dir[1] >= 0 ? sky : ground; // mix(ground, sky, step(0.0, EYEDIR.y))
  return scale(c, p.energyMultiplier);
}

// ---------- radiance filtresi ----------
export const ROUGHNESS_LAYERS = 8; // rendering/reflections/sky_reflections/roughness_layers (Godot'un proje ayarı varsayılanı)
export const GGX_SAMPLES = 32; // rendering/reflections/sky_reflections/ggx_samples

function radicalInverse(bits: number): number {
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits * 2.3283064365386963e-10;
}

/** Godot'un shader'ındaki örnek sayısı: max(uint(sample_count*4*roughness), 4), 64'ün katına yuvarlanır. */
export function godotFilterSampleCount(layerRoughness: number, sampleCount = GGX_SAMPLES): number {
  const scaled = Math.max(Math.floor(sampleCount * 4 * layerRoughness), 4);
  return Math.max(1, Math.floor(scaled / 64)) * 64;
}

/**
 * Bir katmanın (layerRoughness = l/(N-1)) N yönündeki filtrelenmiş radiance'ı.
 * L, GGX ile örneklenen H etrafında yansıtılır, N·L ile ağırlıklanır (octmap_roughness.glsl).
 * `totalSamples` çağıranın seçimidir (Godot'un değeri için godotFilterSampleCount).
 */
export function filteredRadiance(skyFn: (d: Vec3) => Vec3, N: Vec3, layerRoughness: number, totalSamples: number): Vec3 {
  if (layerRoughness <= 0) return skyFn(N);
  const r2 = layerRoughness * layerRoughness;
  const roughness4 = r2 * r2;
  const up: Vec3 = Math.abs(N[1]) < 0.99999 ? [0, 1, 0] : [0, 0, 1];
  const T0 = normalize(cross(up, N));
  const T1 = cross(N, T0);
  let sum: Vec3 = [0, 0, 0];
  let wsum = 0;
  for (let i = 0; i < totalSamples; i++) {
    const xi: [number, number] = [i / totalSamples, radicalInverse(i)];
    const phi = 2.0 * Math.PI * xi[0];
    const cosTheta = Math.sqrt((1.0 - xi[1]) / (1.0 + (roughness4 - 1.0) * xi[1]));
    const sinTheta = Math.sqrt(1.0 - cosTheta * cosTheta);
    const H: Vec3 = [sinTheta * Math.cos(phi), sinTheta * Math.sin(phi), cosTheta];
    const ndotl = 2.0 * H[2] * H[2] - 1.0; // L_local.z
    if (ndotl <= 0) continue;
    const Ll: Vec3 = [2.0 * H[2] * H[0], 2.0 * H[2] * H[1], ndotl];
    const Lw: Vec3 = [
      T0[0] * Ll[0] + T1[0] * Ll[1] + N[0] * Ll[2],
      T0[1] * Ll[0] + T1[1] * Ll[1] + N[1] * Ll[2],
      T0[2] * Ll[0] + T1[2] * Ll[1] + N[2] * Ll[2],
    ];
    sum = add(sum, scale(skyFn(Lw), ndotl));
    wsum += ndotl;
  }
  return wsum > 0 ? scale(sum, 1 / wsum) : skyFn(N);
}

/** Shader'daki örnekleme: lod = sqrt(roughness) * MAX_LOD, iki komşu katman arasında doğrusal karışım. */
export function radianceAt(skyFn: (d: Vec3) => Vec3, dir: Vec3, roughness: number, samplesPerLayer: (layerRoughness: number) => number): Vec3 {
  const maxLod = ROUGHNESS_LAYERS - 1;
  const lod = Math.sqrt(roughness) * maxLod;
  const a = Math.min(Math.floor(lod), maxLod);
  const b = Math.min(a + 1, maxLod);
  const blend = lod - Math.floor(lod);
  const la = filteredRadiance(skyFn, dir, a / maxLod, samplesPerLayer(a / maxLod));
  if (a === b || blend === 0) return la;
  const lb = filteredRadiance(skyFn, dir, b / maxLod, samplesPerLayer(b / maxLod));
  return mixV(la, lb, blend);
}

// ---------- ortam modeli ----------
export type BackgroundMode = "clear_color" | "color" | "sky";
export type AmbientSource = "bg" | "disabled" | "color" | "sky";
export type ReflectionSource = "bg" | "disabled" | "sky";

/** Godot Environment'ın ışık ile ilgili özellikleri. Alanların hiçbirine Studio varsayılan atamaz: çağıran verir. */
export interface EnvironmentModel {
  background: BackgroundMode;
  bgColor: Vec3; // sRGB
  bgEnergyMultiplier: number;
  clearColor: Vec3; // proje ayarı (varsayılan GODOT_DEFAULT_CLEAR_COLOR_SRGB)
  ambientSource: AmbientSource;
  ambientColor: Vec3; // sRGB
  ambientEnergy: number;
  ambientSkyContribution: number;
  reflectionSource: ReflectionSource;
  sky?: ProceduralSky;
}

export interface EnvironmentLight {
  /** Yüzey normali yönünden gelen yaygın ışık (albedo ile çarpılmamış). */
  ambient(normal: Vec3): Vec3;
  /** Yansıma yönünden, pürüzlülüğe göre filtrelenmiş ışık (horizon² ve ambient enerji çarpanı çağıranda). */
  radiance(reflectDir: Vec3, roughness: number): Vec3;
}

/**
 * Environment → ambient/radiance fonksiyonları (environment_bake_panorama mantığı).
 * `layerSamples`: katman başına örnek sayısı (godotFilterSampleCount ya da daha yüksek bir doğruluk).
 */
export function environmentLight(env: EnvironmentModel, layerSamples: (layerRoughness: number) => number): EnvironmentLight {
  const bg = env.background;
  const src = env.ambientSource;
  let useAmbientLight = false;
  let useOctmap = false;
  if (src === "bg" && (bg === "clear_color" || bg === "color")) useAmbientLight = true;
  else {
    useOctmap = (src === "bg" && bg === "sky") || src === "sky";
    useAmbientLight = useOctmap || src === "color";
  }
  useOctmap = useOctmap || (bg === "sky" && !!env.sky);

  const ambientColor = scale(srgbToLinear(env.ambientColor), env.ambientEnergy);
  const mixAmt = useAmbientLight ? env.ambientSkyContribution : 0;

  if (useOctmap && env.sky) {
    const sky = env.sky;
    const skyFn = (d: Vec3) => scale(proceduralSkyColor(d, sky), env.bgEnergyMultiplier);
    const lerpAmbient = (c: Vec3) => (useAmbientLight ? mixV(ambientColor, c, mixAmt) : c);
    return {
      ambient: (n) => lerpAmbient(filteredRadiance(skyFn, n, 1, layerSamples(1))),
      radiance: (r, rough) => lerpAmbient(radianceAt(skyFn, r, rough, layerSamples)),
    };
  }

  const bgLinear = scale(srgbToLinear(bg === "clear_color" ? env.clearColor : env.bgColor), env.bgEnergyMultiplier);
  const flat = useAmbientLight ? mixV(ambientColor, bgLinear, mixAmt) : bgLinear;
  return { ambient: () => flat, radiance: () => flat };
}

export { GODOT_DEFAULT_CLEAR_COLOR_SRGB, mix };
