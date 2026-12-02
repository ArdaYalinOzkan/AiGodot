import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, watch, type FSWatcher } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { Scene } from "../core/tscn/scene.js";
import { parseProjectGodot, walkProject, type ProjectSettings } from "./godot-project.js";

export class ProjectError extends Error {}

/** Dosya Studio dışında (ör. Godot'ta) değiştirilmişse kaydetme reddedilir. */
export class ConflictError extends ProjectError {
  constructor(public readonly resPath: string) {
    super(`"${resPath}" was changed outside Studio. Nothing was overwritten.`);
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export interface OpenScene {
  resPath: string;
  scene: Scene;
  /** Diskten okunduğu andaki içerik özeti; çakışma denetimi için. */
  baseHash: string;
  dirty: boolean;
}

export class GodotProject {
  readonly settings: ProjectSettings;
  private readonly open = new Map<string, OpenScene>();
  private readonly selfWrites = new Set<string>();
  private watching = 0;

  private constructor(public readonly dir: string) {
    this.settings = parseProjectGodot(readFileSync(join(dir, "project.godot"), "utf8"));
  }

  static open(dir: string): GodotProject {
    const abs = resolve(dir);
    if (!existsSync(join(abs, "project.godot"))) throw new ProjectError(`project.godot not found in: ${abs}`);
    return new GodotProject(abs);
  }

  // ---------- dosyalar ----------

  scenes(): string[] {
    return walkProject(this.dir, [".tscn"]);
  }

  scripts(): string[] {
    return walkProject(this.dir, [".gd"]);
  }

  /** res://a/b.tscn → mutlak yol. Proje dışına çıkan yolları reddeder. */
  absPath(resPath: string): string {
    if (!resPath.startsWith("res://")) throw new ProjectError(`Path must start with res://: ${resPath}`);
    const p = resolve(this.dir, resPath.slice("res://".length));
    if (p !== this.dir && !p.startsWith(this.dir + sep)) throw new ProjectError(`Path is outside the project: ${resPath}`);
    return p;
  }

  // ---------- sahne aç / kaydet ----------

  loadScene(resPath: string): OpenScene {
    const text = readFileSync(this.absPath(resPath), "utf8");
    const o: OpenScene = { resPath, scene: Scene.parse(text), baseHash: sha(text), dirty: false };
    this.open.set(resPath, o);
    return o;
  }

  getOpen(resPath: string): OpenScene | undefined {
    return this.open.get(resPath);
  }

  markDirty(resPath: string): void {
    const o = this.open.get(resPath);
    if (o) o.dirty = true;
  }

  /**
   * Kaydeder: önce diskteki dosya hâlâ yüklediğimizle aynı mı bakar, değilse ConflictError.
   * Yazma atomiktir (geçici dosya + rename).
   */
  saveScene(resPath: string): void {
    const o = this.open.get(resPath);
    if (!o) throw new ProjectError(`Scene is not open: ${resPath}`);
    const abs = this.absPath(resPath);
    if (existsSync(abs) && sha(readFileSync(abs, "utf8")) !== o.baseHash) throw new ConflictError(resPath);
    const text = o.scene.serialize();
    this.atomicWrite(abs, text);
    o.baseHash = sha(text);
    o.dirty = false;
    this.discardRecovery(resPath);
  }

  /** Diskteki sürümü kabul edip sahneyi yeniden yükler (çakışma çözümü: "Godot'unkini al"). */
  reloadScene(resPath: string): OpenScene {
    return this.loadScene(resPath);
  }

  /** Çakışmada kullanıcı "Studio'nunkini yaz" derse. */
  forceSaveScene(resPath: string): void {
    const o = this.open.get(resPath);
    if (!o) throw new ProjectError(`Scene is not open: ${resPath}`);
    o.baseHash = existsSync(this.absPath(resPath)) ? sha(readFileSync(this.absPath(resPath), "utf8")) : "";
    this.saveScene(resPath);
  }

  /** AI'ın yazdığı script gibi düz metin dosyaları (kullanıcıya içerik gösterilmez; sadece yazılır). */
  writeTextFile(resPath: string, text: string): void {
    this.atomicWrite(this.absPath(resPath), text);
  }

  private atomicWrite(abs: string, text: string): void {
    mkdirSync(dirname(abs), { recursive: true });
    const tmp = `${abs}.aistudio-tmp`;
    if (this.watching > 0) this.selfWrites.add(abs);
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, abs);
  }

  // ---------- otomatik kaydet / kurtarma ----------

  private recoveryDir(): string {
    return join(this.dir, ".aistudio", "recovery");
  }

  private recoveryFile(resPath: string): string {
    return join(this.recoveryDir(), resPath.slice("res://".length).split("/").join("__"));
  }

  /** Gerçek dosyaya DOKUNMAZ; kurtarma kopyası yazar. */
  autosaveRecovery(resPath: string): boolean {
    const o = this.open.get(resPath);
    if (!o || !o.dirty) return false;
    mkdirSync(this.recoveryDir(), { recursive: true });
    const f = this.recoveryFile(resPath);
    writeFileSync(f, o.scene.serialize(), "utf8");
    writeFileSync(f + ".meta.json", JSON.stringify({ resPath, baseHash: o.baseHash, savedAt: new Date().toISOString() }));
    return true;
  }

  /**
   * Açık, değiştirilmiş sahneleri her `intervalMs` ms'de kurtarma kopyasına yazar.
   * Aralık ZORUNLU: kullanıcı belirler. Durdurmak için dönen fonksiyonu çağır.
   */
  startAutosave(intervalMs: number): () => void {
    if (!(intervalMs > 0)) throw new ProjectError("Autosave interval was not provided");
    const t = setInterval(() => {
      for (const p of this.open.keys()) this.autosaveRecovery(p);
    }, intervalMs);
    return () => clearInterval(t);
  }

  /** Kurtarılabilir kopyalar ve her birinin diske göre durumu. */
  pendingRecoveries(): { resPath: string; savedAt: string; baseStillCurrent: boolean }[] {
    const d = this.recoveryDir();
    if (!existsSync(d)) return [];
    const out: { resPath: string; savedAt: string; baseStillCurrent: boolean }[] = [];
    for (const f of readdirSync(d)) {
      if (!f.endsWith(".meta.json")) continue;
      const meta = JSON.parse(readFileSync(join(d, f), "utf8")) as { resPath: string; baseHash: string; savedAt: string };
      const abs = this.absPath(meta.resPath);
      const current = existsSync(abs) ? sha(readFileSync(abs, "utf8")) : "";
      out.push({ resPath: meta.resPath, savedAt: meta.savedAt, baseStillCurrent: current === meta.baseHash });
    }
    return out;
  }

  /** Kurtarma kopyasını açık sahne olarak yükler (kaydedilene kadar diske yazılmaz). */
  restoreRecovery(resPath: string): OpenScene {
    const f = this.recoveryFile(resPath);
    if (!existsSync(f)) throw new ProjectError(`No recovery copy for: ${resPath}`);
    const abs = this.absPath(resPath);
    const o: OpenScene = {
      resPath,
      scene: Scene.parse(readFileSync(f, "utf8")),
      baseHash: existsSync(abs) ? sha(readFileSync(abs, "utf8")) : "",
      dirty: true,
    };
    this.open.set(resPath, o);
    return o;
  }

  discardRecovery(resPath: string): void {
    const f = this.recoveryFile(resPath);
    rmSync(f, { force: true });
    rmSync(f + ".meta.json", { force: true });
  }

  // ---------- dosya izleyici ----------

  /**
   * .tscn/.gd değişikliklerini bildirir. Kendi yazmalarımızı yok sayar.
   * debounceMs ZORUNLU (kullanıcı belirler).
   */
  watch(debounceMs: number, onChange: (resPath: string) => void): () => void {
    if (!(debounceMs >= 0)) throw new ProjectError("Watcher delay was not provided");
    const timers = new Map<string, NodeJS.Timeout>();
    this.watching++;
    const w: FSWatcher = watch(this.dir, { recursive: true }, (_ev, filename) => {
      if (!filename) return;
      const name = filename.toString();
      if (name.split(sep).some((s) => s.startsWith("."))) return;
      if (!name.endsWith(".tscn") && !name.endsWith(".gd")) return;
      const abs = join(this.dir, name);
      clearTimeout(timers.get(abs));
      timers.set(
        abs,
        setTimeout(() => {
          timers.delete(abs);
          if (this.selfWrites.delete(abs)) return; // kendi yazmamız
          onChange("res://" + name.split(sep).join("/"));
        }, debounceMs),
      );
    });
    return () => {
      w.close();
      this.watching--;
      if (this.watching === 0) this.selfWrites.clear();
      for (const t of timers.values()) clearTimeout(t);
    };
  }
}

