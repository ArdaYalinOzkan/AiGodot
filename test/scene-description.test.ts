import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Scene } from "../src/core/tscn/scene.js";
import { describeScene, forwardOf, compose, IDENTITY } from "../src/render/scene-description.js";
import { GODOT_DEFAULT_MESH_MATERIAL, GODOT_STANDARD_MATERIAL } from "../src/render/godot-defaults.js";

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const d = describeScene(Scene.parse(readFileSync("test/fixtures/render/lit_scene.tscn", "utf8")));

describe("sahne okuyucu: geometri ve dönüşümler", () => {
  it("görünmez alt ağaç atlanır (ebeveyn visible=false)", () => {
    expect(d.meshes.map((m) => m.path).sort()).toEqual(["Rig/Ball", "Rig/Box", "Ring"]);
  });
  it("dünya dönüşümü ebeveyn zincirini uygular (Y ekseninde +90°, öteleme 10)", () => {
    const box = d.meshes.find((m) => m.path === "Rig/Box")!;
    // M = [[0,0,1],[0,1,0],[-1,0,0]], yerel (2,0,0) → (0,0,-2) + (10,0,0)
    expect(box.world.o).toEqual([10, 0, -2]);
  });
  it("kutu boyutu okunur, kutuda olmayan alanlar Godot varsayılanı", () => {
    const box = d.meshes.find((m) => m.path === "Rig/Box")!;
    expect(box.geometry).toEqual({ kind: "box", size: [2, 1, 3] });
    const ball = d.meshes.find((m) => m.path === "Rig/Ball")!;
    expect(ball.geometry).toEqual({ kind: "sphere", radius: 0.5, height: 1, hemisphere: false });
  });
  it("compose ve forwardOf", () => {
    expect(compose(IDENTITY, IDENTITY)).toEqual(IDENTITY);
    const sun = d.lights.find((l) => l.kind === "directional")!;
    const f = forwardOf(sun.world);
    close(f[0], -0.433);
    close(f[1], -0.5);
    close(f[2], -0.75);
  });
});

describe("sahne okuyucu: malzemeler", () => {
  it("StandardMaterial3D: sRGB → lineer, metal/pürüz okunur", () => {
    const box = d.meshes.find((m) => m.path === "Rig/Box")!;
    expect(box.material.source).toBe("standard_material");
    close(box.material.albedo[0], 0.60383, 1e-4); // lineer(0.8)
    close(box.material.albedo[1], 0.01002, 1e-4); // lineer(0.1)
    expect(box.material.metallic).toBe(0.3);
    expect(box.material.roughness).toBe(0.4);
    expect(box.material.specular).toBe(GODOT_STANDARD_MATERIAL.specular);
  });
  it("malzemesiz mesh: motorun yerleşik malzemesi (lineer 0.6, roughness 0.8), StandardMaterial3D varsayılanı değil", () => {
    const ball = d.meshes.find((m) => m.path === "Rig/Ball")!;
    expect(ball.material.source).toBe("engine_default");
    expect(ball.material.albedo).toEqual([...GODOT_DEFAULT_MESH_MATERIAL.albedoLinear]);
    expect(ball.material.roughness).toBe(0.8);
  });
});

describe("sahne okuyucu: ışıklar, ortam, kamera", () => {
  it("directional: enerji, gölge, menzil yok", () => {
    const sun = d.lights.find((l) => l.kind === "directional")!;
    expect(sun.energy).toBe(1.5);
    expect(sun.shadow).toBe(true);
    expect(sun.specular).toBe(0.5);
  });
  it("omni: renk, menzil okunur; sönümleme Godot varsayılanı 1", () => {
    const o = d.lights.find((l) => l.kind === "omni")!;
    expect(o.color).toEqual([1, 0.5, 0.2]);
    expect(o.range).toBe(8);
    expect(o.attenuation).toBe(1);
    expect(o.world.o).toEqual([0, 3, 0]);
  });
  it("spot: koni açısı ve koni sönümlemesi", () => {
    const s = d.lights.find((l) => l.kind === "spot")!;
    expect(s.spotAngleDeg).toBe(30);
    expect(s.spotAngleAttenuation).toBe(2);
    expect(s.range).toBe(5);
  });
  it("ortam: sky arka planı, ProceduralSky parametreleri, tonemap=ACES", () => {
    expect(d.environment?.background).toBe("sky");
    expect(d.environment?.sky?.skyTopColor).toEqual([0.2, 0.4, 0.9]);
    expect(d.environment?.sky?.skyCurve).toBe(0.15); // yazılmamış → Godot varsayılanı
    expect(d.tonemap?.mode).toBe("aces");
  });
  it("kamera", () => {
    expect(d.cameras).toHaveLength(1);
    expect(d.cameras[0]).toMatchObject({ fovDeg: 60, near: 0.05, far: 4000 });
  });
  it("WorldEnvironment yoksa ortam tanımsız (Godot'ta ambient yok)", () => {
    const r = describeScene(Scene.parse('[gd_scene format=3]\n\n[node name="R" type="Node3D"]\n'));
    expect(r.environment).toBeUndefined();
    expect(r.tonemap).toBeUndefined();
  });
});

describe("sahne okuyucu: sessizce atlamaz, uyarır", () => {
  it("çizilemeyen şeyler warnings'te", () => {
    const w = d.warnings.join("\n");
    expect(w).toContain("normal_enabled");
    expect(w).toContain("TorusMesh");
    expect(w).toContain("glow");
    expect(w).toContain("instance edilmiş sahne");
  });
  it("desteklenen malzeme özellikleri için uyarı vermez", () => {
    expect(d.warnings.join("\n")).not.toContain('"roughness"');
    expect(d.warnings.join("\n")).not.toContain('"albedo_color"');
  });
});
