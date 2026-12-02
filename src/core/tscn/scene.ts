import { TscnDocument, Section, newSection } from "./document.js";
import { quote, unquote } from "./scan.js";

export interface NodeInfo {
  section: Section;
  name: string;
  type: string | undefined; // instance edilen sahnelerde olmayabilir
  /** Kökten itibaren yol: kök ".", çocuk "A", torun "A/B". */
  path: string;
  /** parent özniteliği: kökte undefined, kökün çocuklarında ".", ötekilerde "A/B". */
  parent: string | undefined;
}

export interface ExtResource {
  section: Section;
  id: string;
  type: string;
  path: string;
}

export class SceneError extends Error {}

/** TscnDocument üzerinde düğüm ağacı ve kaynak işlemleri. Belgeyi yerinde değiştirir. */
export class Scene {
  constructor(public readonly doc: TscnDocument) {}

  static parse(text: string): Scene {
    return new Scene(TscnDocument.parse(text));
  }

  serialize(): string {
    return this.doc.serialize();
  }

  // ---------- düğümler ----------

  nodes(): NodeInfo[] {
    return this.doc.find("node").map((section) => {
      const name = unquote(section.getAttr("name") ?? "") ?? "";
      const parentRaw = section.getAttr("parent");
      const parent = parentRaw === undefined ? undefined : (unquote(parentRaw) ?? undefined);
      const typeRaw = section.getAttr("type");
      const type = typeRaw === undefined ? undefined : (unquote(typeRaw) ?? undefined);
      const path = parent === undefined ? "." : parent === "." ? name : `${parent}/${name}`;
      return { section, name, type, path, parent };
    });
  }

  root(): NodeInfo | undefined {
    return this.nodes().find((n) => n.parent === undefined);
  }

  findNode(path: string): NodeInfo | undefined {
    return this.nodes().find((n) => n.path === path);
  }

  childrenOf(path: string): NodeInfo[] {
    return this.nodes().filter((n) => n.parent === path);
  }

  /** path ve altındaki her şey (path dahil), dosya sırasıyla. */
  subtreeOf(path: string): NodeInfo[] {
    return this.nodes().filter((n) => isSelfOrDescendant(n.path, path));
  }

  getNodeProp(path: string, key: string): string | undefined {
    return this.mustFind(path).section.getProp(key);
  }

  setNodeProp(path: string, key: string, valueText: string): void {
    this.mustFind(path).section.setProp(key, valueText);
  }

  removeNodeProp(path: string, key: string): void {
    this.mustFind(path).section.removeProp(key);
  }

  /** Yeni düğüm ekler; ebeveynin alt ağacının sonuna yazar. Yeni düğümün yolunu döndürür. */
  addNode(opts: { name: string; type: string; parent: string; props?: [string, string][] }): string {
    assertValidName(opts.name);
    const parent = this.mustFind(opts.parent);
    if (this.childrenOf(opts.parent).some((c) => c.name === opts.name))
      throw new SceneError(`A node named "${opts.name}" already exists under "${opts.parent}"`);
    const sec = newSection(
      "node",
      [
        { key: "name", value: quote(opts.name) },
        { key: "type", value: quote(opts.type) },
        { key: "parent", value: quote(opts.parent) },
      ],
      opts.props ?? [],
    );
    const last = this.subtreeOf(parent.path).at(-1)!;
    this.doc.insertSection(this.doc.indexOf(last.section) + 1, sec);
    return opts.parent === "." ? opts.name : `${opts.parent}/${opts.name}`;
  }

  /** Düğümü ve altındaki her şeyi siler; bu düğümlere bağlı [connection]/[editable] kayıtlarını da. */
  removeNode(path: string): void {
    const node = this.mustFind(path);
    if (node.parent === undefined) throw new SceneError("The root node cannot be deleted");
    for (const n of this.subtreeOf(path)) this.doc.removeSection(n.section);
    for (const c of this.doc.find("connection")) {
      const from = unquote(c.getAttr("from") ?? "") ?? "";
      const to = unquote(c.getAttr("to") ?? "") ?? "";
      if (isSelfOrDescendant(from, path) || isSelfOrDescendant(to, path)) this.doc.removeSection(c);
    }
    for (const e of this.doc.find("editable")) {
      const p = unquote(e.getAttr("path") ?? "") ?? "";
      if (isSelfOrDescendant(p, path)) this.doc.removeSection(e);
    }
  }

  /** Adı değiştirir; torunların parent yollarını ve connection/editable kayıtlarını günceller. */
  renameNode(path: string, newName: string): string {
    assertValidName(newName);
    const node = this.mustFind(path);
    if (node.name === newName) return path;
    if (node.parent !== undefined && this.childrenOf(node.parent).some((c) => c.name === newName))
      throw new SceneError(`A sibling named "${newName}" already exists`);
    const oldPath = node.path;
    const newPath = node.parent === undefined ? "." : node.parent === "." ? newName : `${node.parent}/${newName}`;
    const subtree = this.subtreeOf(oldPath);
    node.section.setAttr("name", quote(newName));
    if (node.parent === undefined) return "."; // kök adı yolları değiştirmez
    for (const d of subtree) {
      if (d.section === node.section) continue;
      const p = d.parent!;
      d.section.setAttr("parent", quote(replacePrefix(p, oldPath, newPath)));
    }
    const fix = (sec: Section, attr: string) => {
      const v = unquote(sec.getAttr(attr) ?? "");
      if (v !== null && isSelfOrDescendant(v, oldPath)) sec.setAttr(attr, quote(replacePrefix(v, oldPath, newPath)));
    };
    for (const c of this.doc.find("connection")) {
      fix(c, "from");
      fix(c, "to");
    }
    for (const e of this.doc.find("editable")) fix(e, "path");
    return newPath;
  }

  // ---------- harici kaynaklar ----------

  extResources(): ExtResource[] {
    return this.doc.find("ext_resource").map((section) => ({
      section,
      id: unquote(section.getAttr("id") ?? "") ?? "",
      type: unquote(section.getAttr("type") ?? "") ?? "",
      path: unquote(section.getAttr("path") ?? "") ?? "",
    }));
  }

  subResourceIds(): string[] {
    return this.doc.find("sub_resource").map((s) => unquote(s.getAttr("id") ?? "") ?? "");
  }

  /** Aynı yoldaki kaynak varsa onun id'sini döndürür, yoksa ekler. */
  ensureExtResource(type: string, resPath: string): string {
    const existing = this.extResources().find((r) => r.path === resPath && r.type === type);
    if (existing) return existing.id;
    const used = new Set([...this.extResources().map((r) => r.id), ...this.subResourceIds()]);
    const n = this.extResources().length + 1;
    let id = `${n}_${randomSuffix(resPath + n)}`;
    for (let k = 0; used.has(id); k++) id = `${n}_${randomSuffix(resPath + n + k)}`;
    const sec = newSection("ext_resource", [
      { key: "type", value: quote(type) },
      { key: "path", value: quote(resPath) },
      { key: "id", value: quote(id) },
    ]);
    const exts = this.doc.find("ext_resource");
    const after = exts.length ? this.doc.indexOf(exts[exts.length - 1]!) + 1 : this.headerEnd();
    this.doc.insertSection(after, sec);
    this.updateLoadSteps();
    return id;
  }

  /** AI'ın script yazınca yaptığı iş: scripti ext_resource olarak ekle, düğüme bağla. */
  attachScript(nodePath: string, scriptResPath: string): void {
    const id = this.ensureExtResource("Script", scriptResPath);
    this.setNodeProp(nodePath, "script", `ExtResource("${id}")`);
  }

  detachScript(nodePath: string): void {
    this.removeNodeProp(nodePath, "script");
  }

  // ---------- yardımcılar ----------

  private mustFind(path: string): NodeInfo {
    const n = this.findNode(path);
    if (!n) throw new SceneError(`Node not found: "${path}"`);
    return n;
  }

  private headerEnd(): number {
    const i = this.doc.sections.findIndex((s) => s.tag === "gd_scene" || s.tag === "gd_resource");
    return i < 0 ? 0 : i + 1;
  }

  /** load_steps özniteliği varsa kaynak sayısına göre güncelle (yeni Godot sürümleri yazmıyor). */
  private updateLoadSteps(): void {
    const head = this.doc.sections.find((s) => s.tag === "gd_scene" || s.tag === "gd_resource");
    if (!head || head.getAttr("load_steps") === undefined) return;
    const count = this.doc.find("ext_resource").length + this.doc.find("sub_resource").length + 1;
    head.setAttr("load_steps", String(count));
  }
}

function isSelfOrDescendant(p: string, ancestor: string): boolean {
  if (ancestor === ".") return true;
  return p === ancestor || p.startsWith(ancestor + "/");
}

function replacePrefix(p: string, oldPrefix: string, newPrefix: string): string {
  return p === oldPrefix ? newPrefix : newPrefix + p.slice(oldPrefix.length);
}

function assertValidName(name: string): void {
  if (!name || /[./:@%"\n]/.test(name)) throw new SceneError(`Invalid node name: "${name}"`);
}

function randomSuffix(seed: string): string {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 5; i++) {
    s += a[h % a.length];
    h = Math.imul(h, 1103515245) + 12345 >>> 0;
  }
  return s;
}
