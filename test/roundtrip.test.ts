import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TscnDocument } from "../src/core/tscn/document.js";

const dirs = ["test/fixtures/godot", "test/fixtures/tricky"];

describe("kayıpsız okuma/yazma", () => {
  for (const d of dirs) {
    for (const f of readdirSync(d)) {
      it(`${d}/${f} aynen geri yazılır`, () => {
        const text = readFileSync(join(d, f), "utf8");
        expect(TscnDocument.parse(text).serialize()).toBe(text);
      });
    }
  }

  it("rastgele üretilmiş 300 belge aynen geri yazılır", () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
    const values = [
      "1", "0.5", "true", "null", '"düz"', '"i\\"ç ] ="', "Vector3(1, 2, 3)",
      'ExtResource("1_x")', '[1, 2, 3]', '{\n"k": [\n[1],\n[2]\n],\n"z": "]"\n}',
      'PackedStringArray("a]", "[b")', '"çok\nsatırlı\n[node name=\\"x\\"]"',
    ];
    for (let n = 0; n < 300; n++) {
      const eol = rnd() < 0.2 ? "\r\n" : "\n";
      let t = "";
      if (rnd() < 0.3) t += `; yorum${eol}`;
      t += `[gd_scene format=3]${eol}${eol}`;
      const count = 1 + Math.floor(rnd() * 6);
      for (let i = 0; i < count; i++) {
        t += `[node name="N${i}" type="Node"${i ? ' parent="."' : ""}]${eol}`;
        const props = Math.floor(rnd() * 5);
        for (let p = 0; p < props; p++) {
          const ws = pick(["", "  ", "\t"]);
          t += `${ws}p${p} = ${pick(values).replace(/\n/g, eol)}${eol}`;
        }
        t += pick(["", eol, eol + eol]);
      }
      if (rnd() < 0.3) t = t.replace(/(\r?\n)+$/, "");
      expect(TscnDocument.parse(t).serialize()).toBe(t);
    }
  });

  it("çok satırlı metin içindeki sahte [node] başlığı bölüm sayılmaz", () => {
    const doc = TscnDocument.parse(readFileSync("test/fixtures/tricky/multiline.tscn", "utf8"));
    const names = doc.find("node").map((s) => s.getAttr("name"));
    expect(names).toEqual(['"Root"', '"Child"']);
  });

  it("dosya sonu newline'ı olmayan dosya korunur", () => {
    const t = readFileSync("test/fixtures/tricky/no_trailing_newline.tscn", "utf8");
    expect(t.endsWith("\n")).toBe(false);
    expect(TscnDocument.parse(t).serialize()).toBe(t);
  });
});
