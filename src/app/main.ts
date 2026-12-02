import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GodotProject } from "../project/project.js";
import { GodotRunner, versionMatchesTarget, TARGET_GODOT } from "../godot/runner.js";

const here = dirname(fileURLToPath(import.meta.url));
let project: GodotProject | null = null;
let stopAutosave: (() => void) | null = null;

function requireProject(): GodotProject {
  if (!project) throw new Error("Open a project first");
  return project;
}

ipcMain.handle("project:open", async () => {
  const r = await dialog.showOpenDialog({ properties: ["openDirectory"], title: "Select the Godot project folder (the one containing project.godot)" });
  if (r.canceled || !r.filePaths[0]) return null;
  stopAutosave?.();
  stopAutosave = null;
  project = GodotProject.open(r.filePaths[0]);
  return {
    dir: project.dir,
    name: project.settings.name ?? null,
    scenes: project.scenes(),
    scripts: project.scripts(),
    recoveries: project.pendingRecoveries(),
  };
});

ipcMain.handle("scene:load", (_e, resPath: string) => {
  const o = requireProject().loadScene(resPath);
  return o.scene.nodes().map((n) => ({ path: n.path, name: n.name, type: n.type ?? null, parent: n.parent ?? null }));
});

ipcMain.handle("scene:save", (_e, resPath: string) => {
  requireProject().saveScene(resPath);
  return true;
});

/** seconds null/boş ise kapalı. Aralığı kullanıcı verir, Studio kendisi seçmez. */
ipcMain.handle("autosave:set", (_e, seconds: number | null) => {
  stopAutosave?.();
  stopAutosave = null;
  if (seconds && seconds > 0) stopAutosave = requireProject().startAutosave(seconds * 1000);
  return true;
});

ipcMain.handle("godot:version", async (_e, binaryPath: string, timeoutSeconds: number) => {
  const runner = new GodotRunner({ binaryPath, timeoutMs: timeoutSeconds * 1000 });
  const v = await runner.version();
  return v ? { raw: v.raw, matchesTarget: versionMatchesTarget(v), target: `${TARGET_GODOT.major}.${TARGET_GODOT.minor}.${TARGET_GODOT.patch}` } : null;
});

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    title: "AiGodot Studio",
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  void win.loadFile(join(here, "renderer", "index.html"));
});

app.on("window-all-closed", () => app.quit());
