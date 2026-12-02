import { type Vec3, cross, normalize, dot, saturate } from "./vec.js";

/**
 * Godot'un DFG tablosu (ortam yansıması için). Kaynak: forward_clustered/integrate_dfg.glsl.
 * x = A = Σ Fc·G_Vis (Fresnel ağırlıklı, Karis'in "bias"ı), y = B = Σ G_Vis (F=1 iken toplam yansıma).
 * Shader'da: (f90 - f0) * x + f0 * y  (= bias + f0·scale, scale = y - x).
 */
function radicalInverseVdc(bits: number): number {
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits * 2.3283064365386963e-10;
}

function importanceSampleGGX(xi: [number, number], n: Vec3, roughness: number): Vec3 {
  const a = roughness * roughness;
  const phi = 2.0 * Math.PI * xi[0];
  const cosTheta = Math.sqrt((1.0 - xi[1]) / (1.0 + (a * a - 1.0) * xi[1]));
  const sinTheta = Math.sqrt(1.0 - cosTheta * cosTheta);
  const H: Vec3 = [Math.cos(phi) * sinTheta, Math.sin(phi) * sinTheta, cosTheta];
  const up: Vec3 = Math.abs(n[2]) < 0.999 ? [0, 0, 1] : [1, 0, 0];
  const tangent = normalize(cross(up, n));
  const bitangent = cross(n, tangent);
  return normalize([
    tangent[0] * H[0] + bitangent[0] * H[1] + n[0] * H[2],
    tangent[1] * H[0] + bitangent[1] * H[1] + n[1] * H[2],
    tangent[2] * H[0] + bitangent[2] * H[1] + n[2] * H[2],
  ]);
}

function geometrySchlickGGX(NdotV: number, roughness: number): number {
  const k = (roughness * roughness) / 2.0;
  return NdotV / (NdotV * (1.0 - k) + k);
}

export function integrateBrdf(nDotV: number, roughness: number, sampleCount: number): [number, number] {
  const v: Vec3 = [Math.sqrt(1.0 - nDotV * nDotV), 0, nDotV];
  const n: Vec3 = [0, 0, 1];
  let A = 0;
  let B = 0;
  for (let i = 0; i < sampleCount; i++) {
    const xi: [number, number] = [i / sampleCount, radicalInverseVdc(i)];
    const h = importanceSampleGGX(xi, n, roughness);
    const d = 2.0 * dot(v, h);
    const l = normalize([d * h[0] - v[0], d * h[1] - v[1], d * h[2] - v[2]]);
    const nDotL = saturate(l[2]);
    const nDotH = saturate(h[2]);
    const vDotH = saturate(dot(v, h));
    if (nDotL > 0.0) {
      const G = geometrySchlickGGX(saturate(nDotV), roughness) * geometrySchlickGGX(nDotL, roughness); // geometry_smith
      const gVis = (G * vDotH) / (nDotH * nDotV);
      const Fc = Math.pow(1.0 - vDotH, 5.0);
      A += Fc * gVis;
      B += gVis;
    }
  }
  return [A / sampleCount, B / sampleCount];
}

/** Godot'un 128×128 tablosu: satır y ↔ roughness = (SIZE - y + 0.5)/SIZE, sütun x ↔ NdotV = (x + 0.5)/SIZE. Float32Array [x,y,x,y,...]. */
export function buildDfgLut(size: number, sampleCount: number): Float32Array {
  const out = new Float32Array(size * size * 2);
  for (let y = 0; y < size; y++) {
    const roughness = (size - y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nDotV = (x + 0.5) / size;
      const [a, b] = integrateBrdf(nDotV, roughness, sampleCount);
      const o = (y * size + x) * 2;
      out[o] = a;
      out[o + 1] = b;
    }
  }
  return out;
}
