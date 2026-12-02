import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConflictError, GodotProject, ProjectError } from "../src/project/project.js";
import { GodotRunner, parseDiagnostics, parseGodotVersion, versionMatchesTarget } from "../src/godot/runner.js";
import { parseProjectGodot } from "../src/project/godot-project.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "aigodot-test-"));
  cpSync("test/fixtures/project", dir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("proje açma", () => {
  it("project.godot okur, sahne ve scriptleri listeler, gizli klasörleri atlar", () => {
    const p = GodotProject.open(dir);
    expect(p.settings).toMatchObject({ name: "Test Oyunu", mainScene: "res://scenes/main.tscn", configVersion: 5 });
    expect(p.settings.features).toEqual(["4.7", "Forward Plus"]);
    expect(p.scenes()).toEqual(["res://scenes/main.tscn"]);
    expect(p.scripts()).toEqual(["res://scripts/a.gd"]);
  });

  it("project.godot yoksa reddeder; proje dışı yolu reddeder", () => {
    expect(() => GodotProject.open(tmpdir())).toThrow(ProjectError);
    const p = GodotProject.open(dir);
    expect(() => p.absPath("res://../etc/passwd")).toThrow(ProjectError);
    expect(() => p.absPath("/etc/passwd")).toThrow(ProjectError);
  });
});

describe("kaydetme", () => {
  it("değişiklik yapmadan kaydetmek dosyayı bayt bayt aynı bırakır", () => {
    const p = GodotProject.open(dir);
    const before = readFileSync(join(dir, "scenes/main.tscn"), "utf8");
    p.loadScene("res://scenes/main.tscn");
    p.saveScene("res://scenes/main.tscn");
    expect(readFileSync(join(dir, "scenes/main.tscn"), "utf8")).toBe(before);
    expect(existsSync(join(dir, "scenes/main.tscn.aistudio-tmp"))).toBe(false);
  });

  it("düzenleyip kaydeder", () => {
    const p = GodotProject.open(dir);
    const o = p.loadScene("res://scenes/main.tscn");
    o.scene.addNode({ name: "Kapi", type: "Node2D", parent: "." });
    p.markDirty(o.resPath);
    p.saveScene(o.resPath);
    expect(readFileSync(join(dir, "scenes/main.tscn"), "utf8")).toContain('[node name="Kapi" type="Node2D" parent="."]');
    expect(o.dirty).toBe(false);
  });

  it("dosya Godot'ta değiştirilmişse ezmez, ConflictError verir", () => {
    const p = GodotProject.open(dir);
    const o = p.loadScene("res://scenes/main.tscn");
    writeFileSync(join(dir, "scenes/main.tscn"), readFileSync(join(dir, "scenes/main.tscn"), "utf8") + "\n; godotta eklendi\n");
    o.scene.addNode({ name: "X", type: "Node", parent: "." });
    expect(() => p.saveScene(o.resPath)).toThrow(ConflictError);
    expect(readFileSync(join(dir, "scenes/main.tscn"), "utf8")).toContain("godotta eklendi");
    p.forceSaveScene(o.resPath); // kullanıcı bilerek ezer
    expect(readFileSync(join(dir, "scenes/main.tscn"), "utf8")).not.toContain("godotta eklendi");
  });
});

describe("otomatik kaydet ve kurtarma", () => {
  it("aralık verilmeden başlamaz", () => {
    expect(() => GodotProject.open(dir).startAutosave(0)).toThrow(ProjectError);
  });

  it("gerçek dosyaya dokunmadan kurtarma kopyası yazar; kaydedince siler", () => {
    const p = GodotProject.open(dir);
    const orig = readFileSync(join(dir, "scenes/main.tscn"), "utf8");
    const o = p.loadScene("res://scenes/main.tscn");
    expect(p.autosaveRecovery(o.resPath)).toBe(false); // değişiklik yok
    o.scene.addNode({ name: "Kapi", type: "Node2D", parent: "." });
    p.markDirty(o.resPath);
    expect(p.autosaveRecovery(o.resPath)).toBe(true);
    expect(readFileSync(join(dir, "scenes/main.tscn"), "utf8")).toBe(orig);
    expect(p.pendingRecoveries()).toMatchObject([{ resPath: "res://scenes/main.tscn", baseStillCurrent: true }]);
    p.saveScene(o.resPath);
    expect(p.pendingRecoveries()).toEqual([]);
  });

  it("çökme sonrası yeni açılışta kurtarma kopyasını geri yükler", () => {
    const a = GodotProject.open(dir);
    const o = a.loadScene("res://scenes/main.tscn");
    o.scene.addNode({ name: "Kapi", type: "Node2D", parent: "." });
    a.markDirty(o.resPath);
    a.autosaveRecovery(o.resPath);
    // "çökme": yeni örnek
    const b = GodotProject.open(dir);
    expect(b.pendingRecoveries()).toHaveLength(1);
    const r = b.restoreRecovery("res://scenes/main.tscn");
    expect(r.scene.findNode("Kapi")).toBeDefined();
    expect(r.dirty).toBe(true);
  });

  it("disk sonradan değişirse baseStillCurrent=false bildirir", () => {
    const p = GodotProject.open(dir);
    const o = p.loadScene("res://scenes/main.tscn");
    o.scene.setNodeProp(".", "x", "1");
    p.markDirty(o.resPath);
    p.autosaveRecovery(o.resPath);
    writeFileSync(join(dir, "scenes/main.tscn"), "; değişti\n[gd_scene format=3]\n");
    expect(p.pendingRecoveries()[0]!.baseStillCurrent).toBe(false);
  });
});

describe("dosya izleyici", () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("dış değişikliği bildirir, kendi kaydımızı bildirmez", async () => {
    const p = GodotProject.open(dir);
    const seen: string[] = [];
    const stop = p.watch(50, (r) => seen.push(r));
    await wait(100);
    const o = p.loadScene("res://scenes/main.tscn");
    o.scene.setNodeProp(".", "x", "1");
    p.markDirty(o.resPath);
    p.saveScene(o.resPath);
    await wait(400);
    expect(seen).toEqual([]);
    writeFileSync(join(dir, "scripts/a.gd"), "extends Node3D\n");
    await wait(400);
    stop();
    expect(seen).toEqual(["res://scripts/a.gd"]);
  });

  it("gecikme verilmeden başlamaz", () => {
    expect(() => GodotProject.open(dir).watch(-1, () => {})).toThrow(ProjectError);
  });
});

describe("project.godot okuyucu", () => {
  it("eksik alanlarda çökmez", () => {
    expect(parseProjectGodot("")).toEqual({ features: [] });
  });
});

// ---------- Godot çalıştırıcı (SAHTE godot ile: gerçek Godot bu ortamda yok) ----------
describe("Godot çalıştırıcı (sahte godot betiğiyle)", () => {
  const fake = () => {
    const f = join(dir, "fake-godot.sh");
    writeFileSync(
      f,
      `#!/bin/sh
case "$*" in
  *--version*) echo "4.7.2.stable.official.deadbeef" ;;
  *"--check-only"*bad.gd*)
    echo "SCRIPT ERROR: Parse Error: Unexpected identifier \\"foo\\" in class body." >&2
    echo "          at: GDScript::reload (res://scripts/bad.gd:3)" >&2
    exit 1 ;;
  *"--check-only"*) exit 0 ;;
  *validate_scene*) exit 0 ;;
  *sleep*) sleep 5 ;;
esac
`,
    );
    chmodSync(f, 0o755);
    return f;
  };

  it("sürümü okur ve hedefle karşılaştırır", async () => {
    const r = new GodotRunner({ binaryPath: fake(), timeoutMs: 5000 });
    const v = (await r.version())!;
    expect(v).toMatchObject({ major: 4, minor: 7, patch: 2, status: "stable" });
    expect(versionMatchesTarget(v)).toBe(true);
    expect(versionMatchesTarget(parseGodotVersion("4.8.rc1.official.x")!)).toBe(false);
  });

  it("yol ve zaman aşımı verilmeden oluşmaz", () => {
    expect(() => new GodotRunner({ binaryPath: "", timeoutMs: 1000 })).toThrow();
    expect(() => new GodotRunner({ binaryPath: "x", timeoutMs: 0 })).toThrow();
  });

  it("hatalı scripti ayrıntılı bildirir, temiz scripti onaylar", async () => {
    const r = new GodotRunner({ binaryPath: fake(), timeoutMs: 5000 });
    const bad = await r.checkScript(dir, "res://scripts/bad.gd");
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics).toEqual([
      { severity: "error", message: 'Parse Error: Unexpected identifier "foo" in class body.', file: "res://scripts/bad.gd", line: 3 },
    ]);
    expect((await r.checkScript(dir, "res://scripts/a.gd")).ok).toBe(true);
  });

  it("zaman aşımında süreci öldürür", async () => {
    const r = new GodotRunner({ binaryPath: fake(), timeoutMs: 200 });
    const res = await r.run(["sleep"]);
    expect(res.timedOut).toBe(true);
  });

  it("sahne doğrulama yardımcı betiği çalıştırır", async () => {
    const r = new GodotRunner({ binaryPath: fake(), timeoutMs: 5000 });
    expect((await r.validateScene(dir, "res://scenes/main.tscn")).ok).toBe(true);
  });
});

describe("tanılama ayrıştırıcı", () => {
  it("uyarı ve hata ayırır", () => {
    const d = parseDiagnostics("WARNING: kullanılmayan değişken\nERROR: bir şey\n   at: f (res://a.gd:7)\nbaşka satır");
    expect(d).toEqual([
      { severity: "warning", message: "kullanılmayan değişken" },
      { severity: "error", message: "bir şey", file: "res://a.gd", line: 7 },
    ]);
  });
});
