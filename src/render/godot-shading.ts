import { type Vec3, add, mul, scale, dot, normalize, clamp, saturate, mix, mixV } from "./vec.js";

/**
 * Godot 4 ileri-kümelenmiş (Forward+) PBR hesabının CPU referansı.
 * Kaynak: godot/servers/rendering/renderer_rd/shaders/scene_forward_lights_inc.glsl (light_compute),
 *         forward_clustered/scene_forward_clustered.glsl (ambient + birleştirme), storage_rd/light_storage.cpp (ışık enerjisi).
 * Kapsam: DIFFUSE_BURLEY + SPECULAR_SCHLICK_GGX (BaseMaterial3D varsayılan modları), fp16 yolu YOK (masaüstü).
 * Dışarıda: clearcoat, anisotropy, rim, backlight, transmittance, toon, bent normal, AO/SSAO, lightmap/GI.
 */

export const PI = Math.PI;
const HALF_FLT_MIN = 1.175494351e-38; // fp16 olmayan yol

// ---------- renk uzayı ----------
export function srgbToLinear(c: Vec3): Vec3 {
  const f = (x: number) => (x < 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  return [f(c[0]), f(c[1]), f(c[2])];
}
export function linearToSrgb(c: Vec3): Vec3 {
  const f = (x: number) => (x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  return [f(c[0]), f(c[1]), f(c[2])];
}

// ---------- BRDF parçaları ----------
export function schlickFresnel(u: number): number {
  const m = 1 - u;
  const m2 = m * m;
  return m2 * m2 * m;
}

export function f0(metallic: number, specular: number, albedo: Vec3): Vec3 {
  const dielectric = 0.16 * specular * specular;
  return mixV([dielectric, dielectric, dielectric], albedo, metallic) as Vec3;
}

/** D_GGX(NoH, alpha): alpha = roughness². (fp16 olmayan yol, kırpma yok.) */
export function dGGX(NoH: number, alpha: number): number {
  const a = NoH * alpha;
  const k = alpha / (1.0 - NoH * NoH + a * a);
  return (k * k) / PI;
}

/** Earl Hammon, Jr. visibility terimi (Godot'un V_GGX'i). */
export function vGGX(NdotL: number, NdotV: number, alpha: number): number {
  return 0.5 / mix(2.0 * NdotL * NdotV, NdotL + NdotV, alpha);
}

// ---------- ışıklar ----------
/** Godot: renk sRGB→lineer, enerji×π (fiziksel birimler kapalıyken). light_storage.cpp. */
export function lightColor(srgbColor: Vec3, energy: number, exposureNormalization = 1): Vec3 {
  return scale(srgbToLinear(srgbColor), energy * PI * exposureNormalization);
}

export function omniAttenuation(dist: number, invRange: number, decay: number): number {
  let nd = dist * invRange;
  nd *= nd;
  nd *= nd; // nd^4
  nd = Math.max(1.0 - nd, 0.0);
  nd *= nd; // nd^2
  return nd * Math.pow(Math.max(dist, 0.0001), -decay);
}

/**
 * Spot koni sönümlemesi. cosSpotAngle = cos(açı), invSpotAttenuation = 1 / spot_attenuation.
 * (scene_forward_lights_inc.glsl, light_process_spot)
 */
export function spotAttenuation(
  dist: number,
  invRange: number,
  decay: number,
  lightToFragDir: Vec3, // ışıktan fragmana, normalize
  spotDir: Vec3, // ışığın baktığı yön, normalize
  cosSpotAngle: number,
  invSpotAttenuation: number,
): number {
  let att = omniAttenuation(dist, invRange, decay);
  const scos = Math.max(dot(lightToFragDir, spotDir), cosSpotAngle);
  const spotRim = Math.max(1e-4, (1.0 - scos) / (1.0 - cosSpotAngle));
  att *= 1.0 - Math.pow(spotRim, invSpotAttenuation);
  return att;
}

export interface SurfaceInput {
  albedo: Vec3; // LİNEER
  metallic: number;
  roughness: number;
  specular: number; // materyal specular (0.5 = Godot'un varsayılanı)
}

export interface LightContribution {
  diffuse: Vec3; // albedo ile ÇARPILMAMIŞ (Godot sonda çarpar)
  specular: Vec3;
}

/** light_compute: tek ışığın katkısı. N, L, V normalize ve aynı uzayda. */
export function lightCompute(
  N: Vec3,
  L: Vec3,
  V: Vec3,
  color: Vec3, // lightColor() çıktısı
  isDirectional: boolean,
  attenuation: number,
  surface: SurfaceInput,
  specularAmount: number,
  energyCompensation: Vec3,
  A = 0, // ışık boyutu (soft shadow) terimi; 0 = nokta ışık
): LightContribution {
  const out: LightContribution = { diffuse: [0, 0, 0], specular: [0, 0, 0] };
  const { roughness, metallic } = surface;
  const NdotL = Math.min(A + dot(N, L), 1.0);
  const cNdotV = Math.max(dot(N, V), 1e-4);

  if (!(isDirectional || attenuation > HALF_FLT_MIN)) return out;

  const cNdotL = Math.max(NdotL, 0.0);
  const H = normalize(add(V, L));
  const cLdotH = clamp(A + dot(L, H), 0.0, 1.0);

  if (metallic < 1.0) {
    // Burley
    const FD90_minus_1 = 2.0 * cLdotH * cLdotH * roughness - 0.5;
    const FdV = 1.0 + FD90_minus_1 * schlickFresnel(cNdotV);
    const FdL = 1.0 + FD90_minus_1 * schlickFresnel(cNdotL);
    const diffuseBrdfNL = (1.0 / PI) * FdV * FdL * cNdotL;
    out.diffuse = scale(color, diffuseBrdfNL * attenuation);
  }

  if (roughness > 0.0) {
    const cNdotH = clamp(A + dot(N, H), 0.0, 1.0);
    const alpha = roughness * roughness;
    const D = dGGX(cNdotH, alpha);
    const G = vGGX(cNdotL, cNdotV, alpha);
    const cLdotH5 = schlickFresnel(cLdotH);
    const f0v = f0(metallic, surface.specular, surface.albedo);
    const f90 = clamp(dot(f0v, [50 * 0.33, 50 * 0.33, 50 * 0.33]), metallic, 1.0);
    const F: Vec3 = [
      f0v[0] + (f90 - f0v[0]) * cLdotH5,
      f0v[1] + (f90 - f0v[1]) * cLdotH5,
      f0v[2] + (f90 - f0v[2]) * cLdotH5,
    ];
    const specBrdfNL = scale(mul(energyCompensation, F), cNdotL * D * G);
    out.specular = scale(mul(specBrdfNL, color), attenuation * specularAmount);
  }
  return out;
}

// ---------- ortam (ambient + yansıma) ----------
export function energyCompensation(f0v: Vec3, env: number): Vec3 {
  const k = 1.0 / env - 1.0;
  return [1.0 + f0v[0] * k, 1.0 + f0v[1] * k, 1.0 + f0v[2] * k];
}

export interface AmbientInput {
  /** Yüzey normali yönünden gelen yaygın ışık (ambient), albedo ile çarpılmamış. */
  ambient: Vec3;
  /** Yansıma yönünden gelen, pürüzlülüğe göre filtrelenmiş ışık (radiance). Zaten horizon² ve ambient enerji ile çarpılmış. */
  radiance: Vec3;
  /** prefiltered_dfg(roughness, NdotV) = (x, y) */
  envBRDF: [number, number];
  NdotV: number;
}

export interface Shaded {
  color: Vec3; // lineer, tonemap ÖNCESİ
  parts: { ambient: Vec3; diffuse: Vec3; directSpecular: Vec3; indirectSpecular: Vec3 };
  energyCompensation: Vec3;
}

/**
 * Tüm ışıkları ve ortamı Godot'un birleştirme sırasıyla toplar (scene_forward_clustered.glsl, satır ~2228–2352 ve ~3141).
 * `lights`, enerji ve sönümleme hesaplanmış hâliyle verilir.
 */
export function shade(
  surface: SurfaceInput,
  N: Vec3,
  V: Vec3,
  lights: {
    L: Vec3;
    color: Vec3;
    attenuation: number;
    isDirectional: boolean;
    specularAmount: number;
    shadow?: number; // 0..1, 1 = gölgesiz
  }[],
  ambientIn: AmbientInput,
  emission: Vec3 = [0, 0, 0],
): Shaded {
  const { albedo, metallic, roughness } = surface;
  const f0v = f0(metallic, surface.specular, albedo);

  // ortam: ambient albedo ile çarpılır, spekülar oklüzyon (bent normal yok)
  let ambient = ambientIn.ambient;
  let specOcc = (ambient[0] * 0.3 + ambient[1] * 0.59 + ambient[2] * 0.11) * 2.0;
  specOcc = Math.min(specOcc * 4.0, 1.0);
  const reflectiveF = (1.0 - roughness) * metallic;
  specOcc = Math.max(Math.min(reflectiveF * specOcc * 10.0, 1.0), specOcc);
  let indirectSpec = scale(ambientIn.radiance, specOcc);
  ambient = mul(ambient, albedo);

  const NdotV = clamp(ambientIn.NdotV, 0.0001, 1.0);
  const ec = energyCompensation(f0v, ambientIn.envBRDF[1]);
  const f90a = clamp(50.0 * f0v[1], metallic, 1.0);
  indirectSpec = mul(indirectSpec, [
    ec[0] * ((f90a - f0v[0]) * ambientIn.envBRDF[0] + f0v[0] * ambientIn.envBRDF[1]),
    ec[1] * ((f90a - f0v[1]) * ambientIn.envBRDF[0] + f0v[1] * ambientIn.envBRDF[1]),
    ec[2] * ((f90a - f0v[2]) * ambientIn.envBRDF[0] + f0v[2] * ambientIn.envBRDF[1]),
  ]);
  void NdotV;

  // doğrudan ışıklar
  let diffuse: Vec3 = [0, 0, 0];
  let directSpec: Vec3 = [0, 0, 0];
  for (const l of lights) {
    const c = lightCompute(N, l.L, V, l.color, l.isDirectional, l.attenuation * (l.shadow ?? 1), surface, l.specularAmount, ec);
    diffuse = add(diffuse, c.diffuse);
    directSpec = add(directSpec, c.specular);
  }

  // sonda: diffuse *= albedo; diffuse *= 1-metallic; ambient *= 1-metallic
  diffuse = scale(mul(diffuse, albedo), 1.0 - metallic);
  ambient = scale(ambient, 1.0 - metallic);

  const color = add(add(add(add(emission, ambient), diffuse), directSpec), indirectSpec);
  return { color, parts: { ambient, diffuse, directSpecular: directSpec, indirectSpecular: indirectSpec }, energyCompensation: ec };
}

export { saturate };
