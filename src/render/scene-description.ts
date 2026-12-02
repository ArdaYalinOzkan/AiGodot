import { Scene, type NodeInfo } from "../core/tscn/scene.js";
import { parseValue, numbersOf, type Value } from "../core/tscn/values.js";
import { unquote } from "../core/tscn/scan.js";
import { type Vec3 } from "./vec.js";
import { GODOT_STANDARD_MATERIAL, GODOT_LIGHT, GODOT_ENVIRONMENT, GODOT_DEFAULT_MESH_MATERIAL, GODOT_DEFAULT_CLEAR_COLOR_SRGB } from "./godot-defaults.js";
import { GODOT_PROCEDURAL_SKY, type ProceduralSky, type EnvironmentModel, type AmbientSource, type BackgroundMode, type ReflectionSource } from "./godot-sky.js";
import type { Tonemapper } from "./godot-tonemap.js";

/**
 * .tscn → çizilebilir sahne tanımı. Studio'nun görüntüsü SAHNENİN içeriğine göre belirlenir.
 * Anlamadığımız/çizemediğimiz her şey `warnings`'e yazılır: sessizce atlanmaz.
 * Dosyada yazılmayan özelliklerde Godot'un KENDİ değerleri kullanılır (godot-defaults.ts).
 */

/** 3x3 satır-öncelikli matris + öteleme. Godot: p' = M·p + o. */
export interface Xform {
  m: number[]; // 9, satır-öncelikli
  o: Vec3;
}
export const IDENTITY: Xform = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], o: [0, 0, 0] };

export function compose(p: Xform, c: Xform): Xform {
  const m = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) m[3 * i + j]! += p.m[3 * i + k]! * c.m[3 * k + j]!;
  const o: Vec3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) o[i] = p.m[3 * i]! * c.o[0] + p.m[3 * i + 1]! * c.o[1] + p.m[3 * i + 2]! * c.o[2] + p.o[i]!;
  return { m, o };
}

/** Godot'un -Z "ileri" ekseni (ışık yönü, kamera yönü): dünya uzayında. */
export function forwardOf(x: Xform): Vec3 {
  return [-x.m[2]!, -x.m[5]!, -x.m[8]!];
}

export interface RenderMaterial {
  /** LİNEER albedo (sRGB dosya değeri dönüştürülmüş ya da varsayılan gölgelendirici değeri). */
  albedo: Vec3;
  alpha: number;
  metallic: number;
  roughness: number;
  specular: number;
  emission: Vec3 | null; // LİNEER, enerji uygulanmış
  source: "standard_material" | "engine_default";
}

export type Geometry =
  | { kind: "box"; size: Vec3 }
  | { kind: "sphere"; radius: number; height: number; hemisphere: boolean }
  | { kind: "cylinder"; topRadius: number; bottomRadius: number; height: number }
  | { kind: "capsule"; radius: number; height: number }
  | { kind: "plane"; size: [number, number] }
  | { kind: "quad"; size: [number, number] }
  | { kind: "unsupported"; type: string };

export interface RenderMesh {
  path: string;
  world: Xform;
  geometry: Geometry;
  material: RenderMaterial;
}

export interface RenderLight {
  path: string;
  kind: "directional" | "omni" | "spot";
  world: Xform;
  color: Vec3; // sRGB
  energy: number;
  specular: number;
  range: number;
  attenuation: number;
  spotAngleDeg: number;
  spotAngleAttenuation: number;
  shadow: boolean;
}

export interface RenderCamera {
  path: string;
  world: Xform;
  fovDeg: number;
  near: number;
  far: number;
}

export interface TonemapChoice {
  mode: Tonemapper;
  exposure: number;
  white: number;
  agxWhite: number;
  agxContrast: number;
}

export interface RenderScene {
  meshes: RenderMesh[];
  lights: RenderLight[];
  cameras: RenderCamera[];
  /** WorldEnvironment yoksa undefined: Godot'ta bu durumda ambient/ortam ışığı YOKTUR, sadece arka plan temizleme rengi. */
  environment?: EnvironmentModel;
  tonemap?: TonemapChoice;
  /** Sahnede var ama henüz çizemediğimiz şeyler. */
  warnings: string[];
}

// ---------- değer yardımcıları ----------
type Props = Map<string, Value>;

function propsOf(section: { props(): { key: string; value: string }[] }): Props {
  const m: Props = new Map();
  for (const p of section.props()) m.set(p.key, parseValue(p.value));
  return m;
}

const num = (v: Value | undefined, d: number): number => (v && (v.kind === "int" || v.kind === "float") ? v.v : d);
const bool = (v: Value | undefined, d: boolean): boolean => (v && v.kind === "bool" ? v.v : d);
const int = (v: Value | undefined, d: number): number => (v && (v.kind === "int" || v.kind === "float") ? Math.trunc(v.v) : d);

function vec3Of(v: Value | undefined, d: Vec3): Vec3 {
  const n = v ? numbersOf(v) : null;
  return n && n.length === 3 && v!.kind === "call" && v!.name === "Vector3" ? [n[0]!, n[1]!, n[2]!] : d;
}
function vec2Of(v: Value | undefined, d: [number, number]): [number, number] {
  const n = v ? numbersOf(v) : null;
  return n && n.length === 2 ? [n[0]!, n[1]!] : d;
}
function colorOf(v: Value | undefined, d: [number, number, number, number]): [number, number, number, number] {
  const n = v ? numbersOf(v) : null;
  return n && v!.kind === "call" && v!.name === "Color" && n.length >= 3 ? [n[0]!, n[1]!, n[2]!, n[3] ?? 1] : d;
}
function xformOf(v: Value | undefined): Xform {
  const n = v ? numbersOf(v) : null;
  if (n && v!.kind === "call" && v!.name === "Transform3D" && n.length === 12) return { m: n.slice(0, 9), o: [n[9]!, n[10]!, n[11]!] };
  return IDENTITY;
}
function refId(v: Value | undefined, fn: "SubResource" | "ExtResource"): string | null {
  if (v && v.kind === "call" && v.name === fn && v.args[0]?.kind === "string") return v.args[0].v;
  return null;
}

// ---------- okuyucu ----------
export function describeScene(scene: Scene): RenderScene {
  const warnings: string[] = [];
  const subs = new Map<string, { type: string; props: Props }>();
  for (const s of scene.doc.find("sub_resource")) {
    const id = unquote(s.getAttr("id") ?? "") ?? "";
    subs.set(id, { type: unquote(s.getAttr("type") ?? "") ?? "", props: propsOf(s) });
  }

  const out: RenderScene = { meshes: [], lights: [], cameras: [], warnings };
  const nodes = scene.nodes();
  const byPath = new Map<string, NodeInfo>(nodes.map((n) => [n.path, n]));
  const worldOf = new Map<string, Xform>();
  const hidden = new Set<string>();

  const props = (n: NodeInfo): Props => propsOf(n.section);

  for (const n of nodes) {
    const p = props(n);
    const parentPath = n.parent === undefined ? undefined : n.parent;
    const parentWorld = parentPath === undefined ? IDENTITY : (worldOf.get(parentPath) ?? IDENTITY);
    const t = n.type ?? "";
    const is3D = /3D$/.test(t) || p.has("transform");
    if (n.section.getAttr("instance") !== undefined) warnings.push(`${n.path}: instance edilmiş sahne henüz çizilmiyor`);
    worldOf.set(n.path, is3D ? compose(parentWorld, xformOf(p.get("transform"))) : parentWorld);
    const parentHidden = parentPath !== undefined && hidden.has(parentPath);
    if (parentHidden || !bool(p.get("visible"), true)) hidden.add(n.path);
    if (hidden.has(n.path)) continue;
    const world = worldOf.get(n.path)!;

    switch (t) {
      case "MeshInstance3D":
        out.meshes.push(readMesh(n.path, world, p, subs, warnings));
        break;
      case "DirectionalLight3D":
      case "OmniLight3D":
      case "SpotLight3D": {
        const kind = t === "DirectionalLight3D" ? "directional" : t === "OmniLight3D" ? "omni" : "spot";
        const rangeKey = kind === "omni" ? "omni_range" : "spot_range";
        const attKey = kind === "omni" ? "omni_attenuation" : "spot_attenuation";
        if (p.has("light_intensity_lumens") || p.has("light_intensity_lux") || p.has("light_temperature"))
          warnings.push(`${n.path}: fiziksel ışık birimleri/sıcaklık henüz desteklenmiyor`);
        if (p.has("light_projector")) warnings.push(`${n.path}: ışık projektörü dokusu henüz desteklenmiyor`);
        out.lights.push({
          path: n.path,
          kind,
          world,
          color: (() => { const c = colorOf(p.get("light_color"), [1, 1, 1, 1]); return [c[0], c[1], c[2]] as Vec3; })(),
          energy: num(p.get("light_energy"), GODOT_LIGHT.energy),
          specular: num(p.get("light_specular"), GODOT_LIGHT.specular),
          range: kind === "directional" ? 0 : num(p.get(rangeKey), GODOT_LIGHT.range),
          attenuation: kind === "directional" ? 0 : num(p.get(attKey), GODOT_LIGHT.attenuation),
          spotAngleDeg: num(p.get("spot_angle"), GODOT_LIGHT.spotAngleDeg),
          spotAngleAttenuation: num(p.get("spot_angle_attenuation"), GODOT_LIGHT.spotAngleAttenuation),
          shadow: bool(p.get("shadow_enabled"), false),
        });
        break;
      }
      case "Camera3D":
        out.cameras.push({ path: n.path, world, fovDeg: num(p.get("fov"), 75), near: num(p.get("near"), 0.05), far: num(p.get("far"), 4000) });
        break;
      case "WorldEnvironment": {
        const envId = refId(p.get("environment"), "SubResource");
        const env = envId ? subs.get(envId) : undefined;
        if (env) readEnvironment(env.props, subs, out, warnings);
        else warnings.push(`${n.path}: environment kaynağı okunamadı (harici .tres olabilir)`);
        break;
      }
      default:
        break;
    }
  }
  void byPath;
  return out;
}

const MATERIAL_SUPPORTED = new Set(["albedo_color", "metallic", "metallic_specular", "roughness", "emission_enabled", "emission", "emission_energy_multiplier", "resource_name", "resource_local_to_scene"]);

function readMaterial(id: string | null, subs: Map<string, { type: string; props: Props }>, who: string, warnings: string[]): RenderMaterial {
  const sub = id ? subs.get(id) : undefined;
  if (!sub) {
    const d = GODOT_DEFAULT_MESH_MATERIAL;
    return { albedo: [...d.albedoLinear], alpha: 1, metallic: d.metallic, roughness: d.roughness, specular: d.specular, emission: null, source: "engine_default" };
  }
  if (sub.type !== "StandardMaterial3D") {
    warnings.push(`${who}: ${sub.type} malzemesi henüz desteklenmiyor (varsayılan malzeme ile çiziliyor)`);
    return readMaterial(null, subs, who, warnings);
  }
  for (const k of sub.props.keys()) if (!MATERIAL_SUPPORTED.has(k)) warnings.push(`${who}: malzeme özelliği "${k}" henüz çizilmiyor`);
  const p = sub.props;
  const [r, g, b, a] = colorOf(p.get("albedo_color"), [...GODOT_STANDARD_MATERIAL.albedo, GODOT_STANDARD_MATERIAL.alpha] as [number, number, number, number]);
  const emissionOn = bool(p.get("emission_enabled"), false);
  const [er, eg, eb] = colorOf(p.get("emission"), [0, 0, 0, 1]);
  const ee = num(p.get("emission_energy_multiplier"), 1);
  return {
    albedo: srgb3([r, g, b]),
    alpha: a,
    metallic: num(p.get("metallic"), GODOT_STANDARD_MATERIAL.metallic),
    roughness: num(p.get("roughness"), GODOT_STANDARD_MATERIAL.roughness),
    specular: num(p.get("metallic_specular"), GODOT_STANDARD_MATERIAL.specular),
    emission: emissionOn ? (srgb3([er, eg, eb]).map((x) => x * ee) as Vec3) : null,
    source: "standard_material",
  };
}

function srgb3(c: [number, number, number]): Vec3 {
  const f = (x: number) => (x < 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  return [f(c[0]), f(c[1]), f(c[2])];
}

function readMesh(path: string, world: Xform, p: Props, subs: Map<string, { type: string; props: Props }>, warnings: string[]): RenderMesh {
  const meshId = refId(p.get("mesh"), "SubResource");
  const mesh = meshId ? subs.get(meshId) : undefined;
  let geometry: Geometry = { kind: "unsupported", type: meshId ? "?" : "(mesh yok)" };
  let meshMaterialId: string | null = null;
  if (mesh) {
    const mp = mesh.props;
    meshMaterialId = refId(mp.get("material"), "SubResource");
    switch (mesh.type) {
      case "BoxMesh": geometry = { kind: "box", size: vec3Of(mp.get("size"), [1, 1, 1]) }; break;
      case "SphereMesh": geometry = { kind: "sphere", radius: num(mp.get("radius"), 0.5), height: num(mp.get("height"), 1), hemisphere: bool(mp.get("is_hemisphere"), false) }; break;
      case "CylinderMesh": geometry = { kind: "cylinder", topRadius: num(mp.get("top_radius"), 0.5), bottomRadius: num(mp.get("bottom_radius"), 0.5), height: num(mp.get("height"), 2) }; break;
      case "CapsuleMesh": geometry = { kind: "capsule", radius: num(mp.get("radius"), 0.5), height: num(mp.get("height"), 2) }; break;
      case "PlaneMesh": geometry = { kind: "plane", size: vec2Of(mp.get("size"), [2, 2]) }; break;
      case "QuadMesh": geometry = { kind: "quad", size: vec2Of(mp.get("size"), [1, 1]) }; break;
      default:
        geometry = { kind: "unsupported", type: mesh.type };
        warnings.push(`${path}: ${mesh.type} geometrisi henüz çizilmiyor`);
    }
  } else if (p.get("mesh") && refId(p.get("mesh"), "ExtResource")) {
    geometry = { kind: "unsupported", type: "ExtResource mesh" };
    warnings.push(`${path}: harici mesh dosyası henüz çizilmiyor`);
  }
  // öncelik: material_override > surface_material_override/0 > mesh.material > motor varsayılanı
  const matId = refId(p.get("material_override"), "SubResource") ?? refId(p.get("surface_material_override/0"), "SubResource") ?? meshMaterialId;
  return { path, world, geometry, material: readMaterial(matId, subs, path, warnings) };
}

const BG: BackgroundMode[] = ["clear_color", "color", "sky"];
const AMB: AmbientSource[] = ["bg", "disabled", "color", "sky"];
const REF: ReflectionSource[] = ["bg", "disabled", "sky"];
const TONEMAP: Tonemapper[] = ["linear", "reinhard", "filmic", "aces", "agx"];
const UNSUPPORTED_ENV_FLAGS: [string, string][] = [
  ["fog_enabled", "sis"], ["volumetric_fog_enabled", "hacimsel sis"], ["glow_enabled", "glow"], ["ssao_enabled", "SSAO"],
  ["ssil_enabled", "SSIL"], ["ssr_enabled", "SSR"], ["sdfgi_enabled", "SDFGI"], ["adjustment_enabled", "renk ayarı (adjustment)"],
];

function readEnvironment(p: Props, subs: Map<string, { type: string; props: Props }>, out: RenderScene, warnings: string[]): void {
  const bgMode = int(p.get("background_mode"), 0);
  if (bgMode > 2) warnings.push(`background_mode=${bgMode} (canvas/keep/camera feed) desteklenmiyor, clear color gibi ele alınıyor`);
  const skyId = refId(p.get("sky"), "SubResource");
  let sky: ProceduralSky | undefined;
  if (skyId) {
    const skySub = subs.get(skyId);
    const matId = skySub ? refId(skySub.props.get("sky_material"), "SubResource") : null;
    const mat = matId ? subs.get(matId) : undefined;
    if (mat?.type === "ProceduralSkyMaterial") sky = readProceduralSky(mat.props);
    else warnings.push(`gökyüzü malzemesi ${mat ? mat.type : "okunamadı"}: yalnızca ProceduralSkyMaterial destekleniyor`);
  } else if (bgMode === 2) warnings.push("background_mode=Sky ama sky kaynağı yok");

  const bgColor = colorOf(p.get("background_color"), [0, 0, 0, 1]);
  const ambColor = colorOf(p.get("ambient_light_color"), [0, 0, 0, 1]);
  out.environment = {
    background: BG[Math.min(bgMode, 2)]!,
    bgColor: [bgColor[0], bgColor[1], bgColor[2]],
    bgEnergyMultiplier: num(p.get("background_energy_multiplier"), 1),
    clearColor: [...GODOT_DEFAULT_CLEAR_COLOR_SRGB],
    ambientSource: AMB[int(p.get("ambient_light_source"), 0)] ?? "bg",
    ambientColor: [ambColor[0], ambColor[1], ambColor[2]],
    ambientEnergy: num(p.get("ambient_light_energy"), GODOT_ENVIRONMENT.ambientLightEnergy),
    ambientSkyContribution: num(p.get("ambient_light_sky_contribution"), 1),
    reflectionSource: REF[int(p.get("reflected_light_source"), 0)] ?? "bg",
    sky,
  };
  out.tonemap = {
    mode: TONEMAP[int(p.get("tonemap_mode"), 0)] ?? "linear",
    exposure: num(p.get("tonemap_exposure"), GODOT_ENVIRONMENT.tonemapExposure),
    white: num(p.get("tonemap_white"), GODOT_ENVIRONMENT.tonemapWhite),
    agxWhite: num(p.get("tonemap_agx_white"), GODOT_ENVIRONMENT.tonemapAgxWhite),
    agxContrast: num(p.get("tonemap_agx_contrast"), GODOT_ENVIRONMENT.tonemapAgxContrast),
  };
  for (const [key, label] of UNSUPPORTED_ENV_FLAGS) if (bool(p.get(key), false)) warnings.push(`Environment: ${label} açık ama henüz çizilmiyor`);
}

function readProceduralSky(p: Props): ProceduralSky {
  const d = GODOT_PROCEDURAL_SKY;
  const c = (k: string, def: Vec3): Vec3 => { const v = colorOf(p.get(k), [def[0], def[1], def[2], 1]); return [v[0], v[1], v[2]]; };
  return {
    skyTopColor: c("sky_top_color", d.skyTopColor),
    skyHorizonColor: c("sky_horizon_color", d.skyHorizonColor),
    skyCurve: num(p.get("sky_curve"), d.skyCurve),
    skyEnergyMultiplier: num(p.get("sky_energy_multiplier"), d.skyEnergyMultiplier),
    groundBottomColor: c("ground_bottom_color", d.groundBottomColor),
    groundHorizonColor: c("ground_horizon_color", d.groundHorizonColor),
    groundCurve: num(p.get("ground_curve"), d.groundCurve),
    groundEnergyMultiplier: num(p.get("ground_energy_multiplier"), d.groundEnergyMultiplier),
    energyMultiplier: num(p.get("energy_multiplier"), d.energyMultiplier),
  };
}
