import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, accessSync, constants, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/** Studio'nun hedeflediği Godot sürümü (kullanıcı kararı: en son kararlı sürüm). */
export const TARGET_GODOT = { major: 4, minor: 7, patch: 2 } as const;

export interface GodotVersion {
  major: number;
  minor: number;
  patch: number;
  status: string; // "stable", "rc1", "dev"...
  raw: string;
}

/** "4.7.2.stable.official.abcdef" ya da "4.7.stable.official" gibi çıktıları okur. */
export function parseGodotVersion(out: string): GodotVersion | null {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?\.([a-z]+\d*)/.exec(out.trim());
  if (!m) return null;
  return { major: +m[1]!, minor: +m[2]!, patch: m[3] ? +m[3] : 0, status: m[4]!, raw: out.trim() };
}

export function versionMatchesTarget(v: GodotVersion): boolean {
  return v.major === TARGET_GODOT.major && v.minor === TARGET_GODOT.minor && v.patch === TARGET_GODOT.patch && v.status === "stable";
}

/**
 * Bilgisayarda bulunan Godot adaylarını LİSTELER. Hiçbirini kendisi SEÇMEZ:
 * hangisinin kullanılacağı kullanıcıdan gelir.
 */
export function findCandidates(extraDirs: string[] = []): string[] {
  const names = ["godot", "godot4", "Godot", "Godot_v4.7.2-stable_linux.x86_64"];
  const dirs = [
    ...(process.env.PATH ?? "").split(delimiter),
    join(homedir(), ".local", "bin"),
    "/usr/local/bin",
    "/usr/bin",
    "/opt/godot",
    ...extraDirs,
  ].filter(Boolean);
  const found = new Set<string>();
  for (const d of dirs) {
    for (const n of names) {
      const p = join(d, n);
      try {
        if (existsSync(p)) {
          accessSync(p, constants.X_OK);
          found.add(p);
        }
      } catch {
        /* çalıştırılamaz */
      }
    }
  }
  return [...found];
}

export interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
  file?: string; // res://...
  line?: number;
}

export interface GodotRunnerOptions {
  /** Godot çalıştırılabilir dosyasının yolu: ZORUNLU, kullanıcıdan gelir. */
  binaryPath: string;
  /** Her komut için zaman aşımı (ms): ZORUNLU, kullanıcıdan gelir. */
  timeoutMs: number;
}

export class GodotRunner {
  constructor(private readonly opts: GodotRunnerOptions) {
    if (!opts.binaryPath) throw new Error("Godot path was not provided");
    if (!(opts.timeoutMs > 0)) throw new Error("Timeout was not provided");
  }

  run(args: string[], cwd?: string): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      // detached: ayrı süreç grubu; zaman aşımında alt süreçleri de öldürebilelim.
      const child = spawn(this.opts.binaryPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (child.pid) process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }, this.opts.timeoutMs);
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal, stdout, stderr, timedOut });
      });
    });
  }

  async version(): Promise<GodotVersion | null> {
    const r = await this.run(["--version"]);
    return parseGodotVersion(r.stdout || r.stderr);
  }

  /** GDScript'i çalıştırmadan derleme denetimi yapar. */
  async checkScript(projectDir: string, scriptRes: string): Promise<{ ok: boolean; diagnostics: Diagnostic[]; run: RunResult }> {
    const run = await this.run(["--headless", "--path", projectDir, "--check-only", "--script", scriptRes], projectDir);
    const diagnostics = parseDiagnostics(run.stdout + "\n" + run.stderr);
    const failed = run.timedOut || (run.code !== 0 && run.code !== null) || diagnostics.some((d) => d.severity === "error");
    return { ok: !failed, diagnostics, run };
  }

  /** Sahneyi başsız yükleyip örnekler; yüklenemezse hata verir. */
  async validateScene(projectDir: string, sceneRes: string): Promise<{ ok: boolean; diagnostics: Diagnostic[]; run: RunResult }> {
    const dir = mkdtempSync(join(tmpdir(), "aistudio-"));
    const helper = join(dir, "validate_scene.gd");
    writeFileSync(
      helper,
      [
        "extends SceneTree",
        "func _init():",
        `\tvar res = load("${sceneRes}")`,
        "\tif res == null or not (res is PackedScene):",
        '\t\tpush_error("SCENE_LOAD_FAILED")',
        "\t\tquit(1)",
        "\t\treturn",
        "\tvar inst = res.instantiate()",
        "\tif inst == null:",
        '\t\tpush_error("SCENE_INSTANTIATE_FAILED")',
        "\t\tquit(1)",
        "\t\treturn",
        "\tinst.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
    );
    const run = await this.run(["--headless", "--path", projectDir, "--script", helper], projectDir);
    const diagnostics = parseDiagnostics(run.stdout + "\n" + run.stderr);
    const failed = run.timedOut || run.code !== 0 || diagnostics.some((d) => d.severity === "error");
    return { ok: !failed, diagnostics, run };
  }

  /** Oyunu pencereyle başlatır (Play). sceneRes verilmezse projenin ana sahnesi. */
  play(projectDir: string, sceneRes?: string): ChildProcess {
    const args = ["--path", projectDir, ...(sceneRes ? [sceneRes] : [])];
    return spawn(this.opts.binaryPath, args, { cwd: projectDir, stdio: "ignore", detached: false });
  }
}

/**
 * Godot'un konsol çıktısındaki hata/uyarıları ayıklar. Biçimler:
 *   SCRIPT ERROR: Parse Error: <mesaj>
 *      at: GDScript::reload (res://a.gd:12)
 *   ERROR: <mesaj>
 *   WARNING: <mesaj>
 */
const DIAG_HEADER = /^(SCRIPT ERROR|ERROR|WARNING|SCRIPT WARNING):\s*(.*)$/;

export function parseDiagnostics(text: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const m = DIAG_HEADER.exec(l);
    if (!m) continue;
    const severity = m[1]!.includes("WARNING") ? "warning" : "error";
    const d: Diagnostic = { severity, message: m[2]! };
    // konum satırını ara, ama SONRAKİ tanılamanın başladığı yerde dur (yoksa yanlış konum alınır)
    for (let k = i + 1; k < lines.length && !DIAG_HEADER.test(lines[k]!); k++) {
      const at = /^\s*at:\s*.*?\((res:\/\/[^:)]+):(\d+)\)/.exec(lines[k]!);
      if (at) {
        d.file = at[1];
        d.line = Number(at[2]);
        break;
      }
    }
    out.push(d);
  }
  return out;
}
