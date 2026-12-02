import { type Vec3 } from "./vec.js";

/**
 * Godot tonemapper'ları. Kaynak: servers/rendering/renderer_rd/shaders/effects/tonemap.glsl ve
 * servers/rendering/storage/environment_storage.cpp (environment_get_white / environment_get_tonemap_parameters).
 * SDR çıkış varsayılır: output_max_value = 1.0 (HDR çıkış yok).
 */
export type Tonemapper = "linear" | "reinhard" | "filmic" | "aces" | "agx";

export interface TonemapSettings {
  mode: Tonemapper;
  exposure: number; // Environment.tonemap_exposure
  white: number; // Environment.tonemap_white (agx için tonemap_agx_white)
  agxContrast: number;
}

const OUT_MAX = 1.0;

export interface TonemapParams {
  x: number; // white_squared | white_tonemapped | awp_contrast
  y: number; // awp_toe_a
  z: number; // awp_slope
  w: number; // awp_w
  white: number;
}

export function environmentWhite(mode: Tonemapper, envWhite: number, limitAgxWhite = false): number {
  switch (mode) {
    case "linear":
      return OUT_MAX;
    case "filmic":
    case "aces":
      return Math.max(1.0, envWhite);
    case "agx":
      if (limitAgxWhite) return 2.0;
      return Math.max(2.0, envWhite) * OUT_MAX;
    case "reinhard":
      return Math.max(OUT_MAX, envWhite);
  }
}

const FILMIC = (() => {
  const bias = 2.0;
  return { A: 0.22 * bias * bias, B: 0.3 * bias, C: 0.1, D: 0.2, E: 0.01, F: 0.3 };
})();
const ACES = { bias: 1.8, A: 0.0245786, B: 0.000090537, C: 0.983729, D: 0.432951, E: 0.238081 };

export function tonemapParams(s: TonemapSettings, limitAgxWhite = false): TonemapParams {
  let white = environmentWhite(s.mode, s.white, limitAgxWhite);
  const p: TonemapParams = { x: 0, y: 0, z: 0, w: 0, white };
  if (s.mode === "reinhard") p.x = (white * white) / OUT_MAX;
  else if (s.mode === "filmic") {
    const { A, B, C, D, E, F } = FILMIC;
    p.x = (white * (A * white + C * B) + D * E) / (white * (A * white + B) + D * F) - E / F;
  } else if (s.mode === "aces") {
    white *= ACES.bias;
    p.x = (white * (white + ACES.A) - ACES.B) / (white * (ACES.C * white + ACES.D) + ACES.E);
  } else if (s.mode === "agx") {
    const cross = 0.18;
    const shoulderMax = OUT_MAX - cross;
    const c = s.agxContrast;
    const toeA = (1.0 / cross - 1.0) * Math.pow(cross, c);
    const slopeDenom = Math.pow(cross, c) + toeA;
    const slope = (c * Math.pow(cross, c - 1.0) * toeA) / (slopeDenom * slopeDenom);
    let w = white - cross;
    w = (w * w) / shoulderMax;
    w *= slope;
    p.x = c;
    p.y = toeA;
    p.z = slope;
    p.w = w;
  }
  return p;
}

const mapC = (c: Vec3, f: (x: number, i: number) => number): Vec3 => [f(c[0], 0), f(c[1], 1), f(c[2], 2)];

function allenwpCurve(x: Vec3, p: TonemapParams): Vec3 {
  const cross = 0.18;
  const shoulderMax = OUT_MAX - cross;
  return mapC(x, (v) => {
    let s = v - cross;
    const slopeS = p.z * s;
    s = (slopeS * (1.0 + s / p.w)) / (1.0 + slopeS / shoulderMax);
    s += cross;
    let t = Math.pow(v, p.x);
    t = t / (t + p.y);
    return v < cross ? t : s;
  });
}

/** GLSL: mat3(a,b,c,d,e,f,g,h,i) sütun-öncelikli; `M * v` → out_i = Σ_j col_j[i] * v_j */
const mulColMajor = (cols: number[], v: Vec3): Vec3 => [
  cols[0]! * v[0] + cols[3]! * v[1] + cols[6]! * v[2],
  cols[1]! * v[0] + cols[4]! * v[1] + cols[7]! * v[2],
  cols[2]! * v[0] + cols[5]! * v[1] + cols[8]! * v[2],
];
/** GLSL: `v * M` → out_j = dot(v, col_j) */
const vecMulColMajor = (v: Vec3, cols: number[]): Vec3 => [
  v[0] * cols[0]! + v[1] * cols[1]! + v[2] * cols[2]!,
  v[0] * cols[3]! + v[1] * cols[4]! + v[2] * cols[5]!,
  v[0] * cols[6]! + v[1] * cols[7]! + v[2] * cols[8]!,
];

const AGX_INSET = [0.544814746488245, 0.140416948464053, 0.0888104196149096, 0.373787398372697, 0.754137554567394, 0.178871756420858, 0.0813978551390581, 0.105445496968552, 0.732317823964232];
const AGX_OUTSET = [1.96488741169489, -0.299313364904742, -0.164352742528393, -0.855988495690215, 1.3263979646198, -0.238183969428088, -0.108898916004672, -0.0270845997150571, 1.40253671195648];
const ACES_IN = [0.59719 * ACES.bias, 0.35458 * ACES.bias, 0.04823 * ACES.bias, 0.076 * ACES.bias, 0.90834 * ACES.bias, 0.01566 * ACES.bias, 0.0284 * ACES.bias, 0.13383 * ACES.bias, 0.83777 * ACES.bias];
const ACES_OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];

/** apply_tonemapping: girdi LİNEER, çıktı LİNEER (sRGB dönüşümü ayrı). Pozlama burada UYGULANMAZ; çağıran color*exposure yapar. */
export function applyTonemap(color: Vec3, s: TonemapSettings, params = tonemapParams(s)): Vec3 {
  if (s.mode === "linear") return color;
  const c = mapC(color, (v) => Math.max(0, v));
  switch (s.mode) {
    case "reinhard":
      return mapC(c, (v) => (v * (1.0 + v / params.x)) / (1.0 + v / OUT_MAX));
    case "filmic": {
      const { A, B, C, D, E, F } = FILMIC;
      return mapC(c, (v) => ((v * (A * v + C * B) + D * E) / (v * (A * v + B) + D * F) - E / F) / params.x);
    }
    case "aces": {
      const r = vecMulColMajor(c, ACES_IN);
      const t = mapC(r, (v) => (v * (v + ACES.A) - ACES.B) / (v * (ACES.C * v + ACES.D) + ACES.E));
      const o = vecMulColMajor(t, ACES_OUT);
      return mapC(o, (v) => v / params.x);
    }
    case "agx": {
      let v = mulColMajor(AGX_INSET, c);
      v = allenwpCurve(v, params);
      v = mapC(v, (x) => Math.min(OUT_MAX, x));
      return mulColMajor(AGX_OUTSET, v);
    }
  }
}
