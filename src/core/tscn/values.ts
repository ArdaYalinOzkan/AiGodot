import { quote, unquote } from "./scan.js";

/**
 * Godot Variant metin değerlerinin küçük bir alt kümesi için okuyucu/biçimlendirici.
 * Tanımadığımız değer { kind: "raw" } olarak kalır ve metni aynen korunur.
 */
export type Value =
  | { kind: "int"; v: number }
  | { kind: "float"; v: number }
  | { kind: "bool"; v: boolean }
  | { kind: "null" }
  | { kind: "string"; v: string }
  | { kind: "call"; name: string; args: Value[] } // Vector3(1,2,3), ExtResource("x"), Color(...)
  | { kind: "array"; items: Value[] }
  | { kind: "raw"; text: string };

export function parseValue(text: string): Value {
  const t = text.trim();
  if (t === "true") return { kind: "bool", v: true };
  if (t === "false") return { kind: "bool", v: false };
  if (t === "null") return { kind: "null" };
  if (/^[+-]?\d+$/.test(t)) return { kind: "int", v: Number(t) };
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return { kind: "float", v: Number(t) };
  if (/^[+-]?(inf|nan)$/.test(t)) return { kind: "raw", text: t };
  const s = unquote(t);
  if (s !== null && !hasUnescapedQuoteInside(t)) return { kind: "string", v: s };
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*)\)$/.exec(t);
  if (m) {
    const args = splitTopLevel(m[2]!);
    if (args) return { kind: "call", name: m[1]!, args: args.map(parseValue) };
  }
  if (t.startsWith("[") && t.endsWith("]")) {
    const items = splitTopLevel(t.slice(1, -1));
    if (items) return { kind: "array", items: items.map(parseValue) };
  }
  return { kind: "raw", text: t };
}

function hasUnescapedQuoteInside(t: string): boolean {
  for (let i = 1; i < t.length - 1; i++) {
    if (t[i] === "\\") i++;
    else if (t[i] === '"') return true;
  }
  return false;
}

/** Üst seviye virgüllere böler (tırnak ve parantez derinliğini sayar). Boş içerik → []. */
function splitTopLevel(s: string): string[] | null {
  if (s.trim() === "") return [];
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  if (depth !== 0) return null;
  out.push(s.slice(start));
  return out;
}

export function formatValue(v: Value): string {
  switch (v.kind) {
    case "int": return String(v.v);
    case "float": return fmtFloat(v.v);
    case "bool": return v.v ? "true" : "false";
    case "null": return "null";
    case "string": return quote(v.v);
    case "call": return `${v.name}(${v.args.map(formatValue).join(", ")})`;
    case "array": return `[${v.items.map(formatValue).join(", ")}]`;
    case "raw": return v.text;
  }
}

/** Özellik değeri olarak yazılan float: tam sayı bile olsa "1.0" (Godot gibi). */
export function fmtFloat(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return n.toFixed(1);
  return String(n);
}

/** Yapıcı içinde kullanılan sayı: Godot 1.0 yerine 1 yazar (Vector3(1, 0, 0)). */
export function fmtBare(n: number): string {
  return String(n);
}

export const vec2 = (x: number, y: number) => `Vector2(${fmtBare(x)}, ${fmtBare(y)})`;
export const vec3 = (x: number, y: number, z: number) => `Vector3(${fmtBare(x)}, ${fmtBare(y)}, ${fmtBare(z)})`;
export const color = (r: number, g: number, b: number, a = 1) =>
  `Color(${fmtBare(r)}, ${fmtBare(g)}, ${fmtBare(b)}, ${fmtBare(a)})`;

/** Transform3D(b00, b01, b02, b10, ..., ox, oy, oz) — Godot'un yazım sırası: Basis sütun değil SATIR sırası. */
export function transform3D(basis: number[], origin: [number, number, number]): string {
  if (basis.length !== 9) throw new Error("basis must have 9 numbers");
  return `Transform3D(${[...basis, ...origin].map(fmtBare).join(", ")})`;
}

/** Düz sayı dizisi çıkarır (call argümanları sayıysa). */
export function numbersOf(v: Value): number[] | null {
  if (v.kind !== "call") return null;
  const out: number[] = [];
  for (const a of v.args) {
    if (a.kind !== "int" && a.kind !== "float") return null;
    out.push(a.v);
  }
  return out;
}
