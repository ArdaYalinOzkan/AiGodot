import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Scene, SceneError } from "../src/core/tscn/scene.js";
import { parseValue, formatValue, transform3D, vec3, numbersOf } from "../src/core/tscn/values.js";

const read = (p: string) => readFileSync(p, "utf8");
const lines = (s: string) => s.split("\n");

/** Eski ve yeni arasında kaç satır farklı (ekleme/silme dahil, basit LCS-siz karşılaştırma). */
function changedLines(a: string, b: string): { removed: string[]; added: string[] } {
  const A = lines(a), B = lines(b);
  const cnt = new Map<string, number>();
  for (const l of A) cnt.set(l, (cnt.get(l) ?? 0) + 1);
  const added: string[] = [];
  for (const l of B) {
    const c = cnt.get(l) ?? 0;
    if (c > 0) cnt.set(l, c - 1);
    else added.push(l);
  }
  const removed: string[] = [];
  for (const [l, c] of cnt) for (let i = 0; i < c; i++) removed.push(l);
  return { removed, added };
}

describe("düzenleme yerelliği", () => {
  it("tek özelliği değiştirmek sadece o satırı değiştirir", () => {
    const text = read("test/fixtures/tricky/multiline.tscn");
    const s = Scene.parse(text);
    s.setNodeProp("Child", "visible", "true");
    const d = changedLines(text, s.serialize());
    expect(d.removed).toEqual(["visible = false"]);
    expect(d.added).toEqual(["visible = true"]);
  });

  it("aynı değeri yazmak hiçbir şeyi değiştirmez", () => {
    const text = read("test/fixtures/tricky/multiline.tscn");
    const s = Scene.parse(text);
    s.setNodeProp("Child", "visible", "false");
    expect(s.serialize()).toBe(text);
  });

  it("çok satırlı değeri bozmadan başka özelliği değiştirir", () => {
    const text = read("test/fixtures/godot/android_main.tscn");
    const s = Scene.parse(text);
    s.setNodeProp("VBoxContainer/PluginToastButton", "layout_mode", "3");
    const d = changedLines(text, s.serialize());
    expect(d.removed).toEqual(["layout_mode = 2"]);
    expect(d.added).toEqual(["layout_mode = 3"]);
    expect(s.getNodeProp("VBoxContainer/PluginToastButton", "text")).toBe('"Plugin Toast\n"');
  });

  it("yeni özellik, bölümün son özelliğinin arkasına eklenir", () => {
    const text = read("test/fixtures/godot/get_node.tscn");
    const s = Scene.parse(text);
    s.setNodeProp("A", "visible", "false");
    const out = s.serialize();
    expect(out).toContain('script = ExtResource("1_ldc4g")\nvisible = false');
    expect(changedLines(text, out).removed).toEqual([]);
  });
});

describe("düğüm ağacı", () => {
  const sample = () => Scene.parse(read("test/fixtures/tricky/multiline.tscn"));

  it("yolları doğru çıkarır", () => {
    expect(sample().nodes().map((n) => n.path)).toEqual([".", "Child"]);
    const g = Scene.parse(read("test/fixtures/godot/get_node.tscn"));
    expect(g.nodes().map((n) => n.path)).toEqual([".", "AnimationPlayer", "UniqueNames", "UniqueNames/UniqueAnimationPlayer", "UniqueNames/UniqueA", "A"]);
  });

  it("addNode ebeveynin alt ağacının sonuna yazar", () => {
    const g = Scene.parse(read("test/fixtures/godot/get_node.tscn"));
    const p = g.addNode({ name: "Kapi", type: "Node3D", parent: "UniqueNames" });
    expect(p).toBe("UniqueNames/Kapi");
    expect(g.nodes().map((n) => n.path)).toEqual([".", "AnimationPlayer", "UniqueNames", "UniqueNames/UniqueAnimationPlayer", "UniqueNames/UniqueA", "UniqueNames/Kapi", "A"]);
    expect(g.serialize()).toMatch(/\[node name="Kapi" type="Node3D" parent="UniqueNames"\]\n\n\[node name="A"/);
  });

  it("aynı adlı kardeşi reddeder", () => {
    expect(() => sample().addNode({ name: "Child", type: "Node", parent: "." })).toThrow(SceneError);
    expect(() => sample().addNode({ name: "a/b", type: "Node", parent: "." })).toThrow(SceneError);
  });

  it("renameNode torunları ve connection/editable yollarını günceller", () => {
    const s = Scene.parse(
      '[gd_scene format=3]\n\n[node name="R" type="Node"]\n\n[node name="A" type="Node" parent="."]\n\n[node name="B" type="Node" parent="A"]\n\n[node name="C" type="Node" parent="A/B"]\n\n[connection signal="x" from="A/B" to="A/B/C" method="m"]\n\n[editable path="A"]\n',
    );
    s.renameNode("A", "Kapi");
    expect(s.nodes().map((n) => n.path)).toEqual([".", "Kapi", "Kapi/B", "Kapi/B/C"]);
    const out = s.serialize();
    expect(out).toContain('from="Kapi/B" to="Kapi/B/C"');
    expect(out).toContain('[editable path="Kapi"]');
  });

  it("removeNode alt ağacı ve bağlı connection'ları siler, kökü silmez", () => {
    const s = Scene.parse(
      '[gd_scene format=3]\n\n[node name="R" type="Node"]\n\n[node name="A" type="Node" parent="."]\n\n[node name="B" type="Node" parent="A"]\n\n[node name="D" type="Node" parent="."]\n\n[connection signal="x" from="A/B" to="D" method="m"]\n',
    );
    s.removeNode("A");
    expect(s.nodes().map((n) => n.path)).toEqual([".", "D"]);
    expect(s.serialize()).not.toContain("[connection");
    expect(() => s.removeNode(".")).toThrow(SceneError);
  });
});

describe("script bağlama (AI'ın işi)", () => {
  it("scripti ext_resource olarak ekler ve düğüme bağlar", () => {
    const s = Scene.parse('[gd_scene format=3]\n\n[node name="Kapi" type="Node3D"]\n');
    s.attachScript(".", "res://scriptler/kapi.gd");
    const out = s.serialize();
    const ext = s.extResources();
    expect(ext).toHaveLength(1);
    expect(ext[0]!.path).toBe("res://scriptler/kapi.gd");
    expect(out).toContain(`script = ExtResource("${ext[0]!.id}")`);
    // ext_resource, düğümlerden ÖNCE gelmeli
    expect(out.indexOf("[ext_resource")).toBeLessThan(out.indexOf("[node"));
  });

  it("aynı scripti ikinci kez eklemez, load_steps'i günceller", () => {
    const s = Scene.parse('[gd_scene load_steps=1 format=3]\n\n[node name="R" type="Node"]\n\n[node name="K" type="Node" parent="."]\n');
    s.attachScript(".", "res://a.gd");
    s.attachScript("K", "res://a.gd");
    expect(s.extResources()).toHaveLength(1);
    expect(s.serialize()).toContain("load_steps=2");
  });

  it("load_steps yoksa eklemez (yeni Godot biçimi)", () => {
    const s = Scene.parse('[gd_scene format=3]\n\n[node name="R" type="Node"]\n');
    s.attachScript(".", "res://a.gd");
    expect(s.serialize()).not.toContain("load_steps");
  });

  it("detachScript sadece script satırını siler", () => {
    const text = read("test/fixtures/godot/get_node.tscn");
    const s = Scene.parse(text);
    s.detachScript("A");
    const d = changedLines(text, s.serialize());
    expect(d.removed).toEqual(['script = ExtResource("1_ldc4g")']);
  });
});

describe("değerler", () => {
  it("ayrıştırır ve biçimlendirir", () => {
    expect(parseValue("68.0")).toEqual({ kind: "float", v: 68 });
    expect(parseValue("25")).toEqual({ kind: "int", v: 25 });
    expect(parseValue('"a\\nb"')).toEqual({ kind: "string", v: "a\nb" });
    const v = parseValue("Vector3(1, 2.5, -3)");
    expect(numbersOf(v)).toEqual([1, 2.5, -3]);
    expect(formatValue({ kind: "float", v: 2 })).toBe("2.0");
    expect(vec3(1, 0, 0.5)).toBe("Vector3(1, 0, 0.5)");
    expect(transform3D([1, 0, 0, 0, 1, 0, 0, 0, 1], [1, 2, 3])).toBe("Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)");
  });

  it("tanımadığı değeri aynen korur", () => {
    // Sözlük gibi tanımadığımız yapı raw kalır, metni aynen döner.
    const dict = '{\n"a": [1, 2],\n"b": "x"\n}';
    expect(parseValue(dict)).toEqual({ kind: "raw", text: dict });
    expect(formatValue(parseValue(dict))).toBe(dict);
    // Bilinmeyen yapıcı: argümanlar korunur.
    expect(formatValue(parseValue('PackedByteArray("AAAA")'))).toBe('PackedByteArray("AAAA")');
    expect(formatValue(parseValue("Color(0.5, 0.25, 1, 1)"))).toBe("Color(0.5, 0.25, 1, 1)");
    // Dengesiz parantez: çökmez, raw olur.
    expect(parseValue("Foo(1, 2").kind).toBe("raw");
  });
});
