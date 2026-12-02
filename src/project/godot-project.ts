import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { unquote } from "../core/tscn/scan.js";

/** project.godot (INI benzeri) için salt-okunur okuyucu. Yazma Aşama 1'de yok. */
export interface ProjectSettings {
  name?: string;
  mainScene?: string;
  features: string[];
  configVersion?: number;
}

export function parseProjectGodot(text: string): ProjectSettings {
  const settings: ProjectSettings = { features: [] };
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith(";")) continue;
    const sec = /^\[(.+)\]$/.exec(t);
    if (sec) {
      section = sec[1]!;
      continue;
    }
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    const key = t.slice(0, eq).trim();
    const val = t.slice(eq + 1).trim();
    if (section === "" && key === "config_version") settings.configVersion = Number(val);
    if (section === "application" && key === "config/name") settings.name = unquote(val) ?? undefined;
    if (section === "application" && key === "run/main_scene") settings.mainScene = unquote(val) ?? undefined;
    if (section === "application" && key === "config/features") {
      settings.features = [...val.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
    }
  }
  return settings;
}

/** Proje klasörünü gezer; '.' ile başlayan klasörleri (.godot, .git, .aistudio) atlar. */
export function walkProject(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  const visit = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith(".")) continue;
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) visit(p);
      else if (exts.some((e) => name.endsWith(e))) out.push("res://" + relative(dir, p).split(sep).join("/"));
    }
  };
  if (existsSync(dir)) visit(dir);
  return out.sort();
}
