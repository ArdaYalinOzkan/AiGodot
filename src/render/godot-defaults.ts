/**
 * Godot'un KENDİ değerleri: bir .tscn'de bir özellik yazılmamışsa Godot'un uyguladığı değerler.
 * Bunlar Studio'nun tercihi değil, dosya biçiminin anlamıdır (bkz. docs/TASARIM.md, "Varsayılan yok" ilkesi istisnası).
 * Kaynak: godot/scene/resources/material.cpp (BaseMaterial3D ctor), scene/3d/light_3d.cpp, scene/resources/environment.h.
 */
export const GODOT_STANDARD_MATERIAL = {
  albedo: [1, 1, 1] as [number, number, number],
  alpha: 1,
  roughness: 1.0,
  metallic: 0.0,
  specular: 0.5,
} as const;

/**
 * Malzemesi OLMAYAN bir mesh'in Godot'taki görünümü: StandardMaterial3D varsayılanı DEĞİL, motorun yerleşik varsayılan gölgelendiricisi.
 * Kaynak: servers/rendering/renderer_rd/forward_clustered/scene_shader_forward_clustered.cpp (default 3D material shader):
 *   ALBEDO = vec3(0.6); ROUGHNESS = 0.8;   (ALBEDO shader'da LİNEERDİR)
 */
export const GODOT_DEFAULT_MESH_MATERIAL = {
  albedoLinear: [0.6, 0.6, 0.6] as [number, number, number],
  roughness: 0.8,
  metallic: 0.0,
  specular: 0.5, // shader varsayılanı
} as const;

export const GODOT_LIGHT = {
  energy: 1,
  specular: 0.5,
  range: 5,
  attenuation: 1, // omni_attenuation / spot_attenuation: mesafe sönümleme üssü (PARAM_ATTENUATION)
  spotAngleDeg: 45,
  spotAngleAttenuation: 1, // spot_angle_attenuation: koni kenarı sönümleme (PARAM_SPOT_ATTENUATION)
} as const;

export const GODOT_ENVIRONMENT = {
  tonemapExposure: 1.0,
  tonemapWhite: 1.0,
  tonemapAgxWhite: 16.29,
  tonemapAgxContrast: 1.25,
  ambientLightEnergy: 1.0,
} as const;

/** Godot'un sahnede ışık/ortam yoksa kullandığı temizleme rengi (project setting varsayılanı). */
export const GODOT_DEFAULT_CLEAR_COLOR_SRGB = [0.3, 0.3, 0.3] as const;

/** Godot editörünün 3D önizleme ışığı (editör görünümü; sahneye yazılmaz). Kaynak: node_3d_editor_plugin.cpp _load_default_preview_settings. */
export const GODOT_EDITOR_PREVIEW = {
  sunAltitudeDeg: 60,
  sunAzimuthDeg: 30, // kuzeyden saat yönünde (150 = 180 - 30 olarak saklanır)
  sunColor: [1, 1, 1] as [number, number, number],
  sunEnergy: 1.0,
  skyColor: [0.385, 0.454, 0.55] as [number, number, number],
  groundColor: [0.2, 0.169, 0.133] as [number, number, number],
  environmentEnergy: 1.0,
} as const;
