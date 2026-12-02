/**
 * Düşük seviye tarayıcı: Godot'un metin biçimindeki (Variant) değerlerin
 * nerede bittiğini bulur. Değerin ne olduğunu ANLAMAZ, sadece sınırlarını bilir:
 * tırnak içi metinler, ( [ { derinliği. Bu sayede bilmediğimiz her şey aynen korunur.
 */

/** i, açılış tırnağında. Kapanış tırnağından sonraki indeksi döndürür. */
export function skipString(src: string, i: number): number {
  const n = src.length;
  i++;
  while (i < n) {
    const c = src[i];
    if (c === "\\") i += 2;
    else if (c === '"') return i + 1;
    else i++;
  }
  return n;
}

const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

/**
 * Bir özellik değerini tarar: derinlik 0 iken satır sonuna kadar.
 * Dönen indeks, değeri bitiren '\n' karakterinin (ya da dosya sonunun) indeksidir.
 */
export function scanValueToEol(src: string, i: number): number {
  const n = src.length;
  let depth = 0;
  let j = i;
  while (j < n) {
    const c = src[j]!;
    if (c === '"') {
      j = skipString(src, j);
      continue;
    }
    if (OPEN.has(c)) depth++;
    else if (CLOSE.has(c)) depth = Math.max(0, depth - 1);
    else if (c === "\n" && depth === 0) return j;
    j++;
  }
  return n;
}

/**
 * Bir başlığı tarar. i, '[' karakterinde. Eşleşen ']' karakterinden SONRAKİ indeksi döndürür
 * (yoksa dosya sonu).
 */
export function scanHeaderEnd(src: string, i: number): number {
  const n = src.length;
  let depth = 0;
  let j = i;
  while (j < n) {
    const c = src[j]!;
    if (c === '"') {
      j = skipString(src, j);
      continue;
    }
    if (OPEN.has(c)) depth++;
    else if (CLOSE.has(c)) {
      depth--;
      if (depth === 0) return j + 1;
    }
    j++;
  }
  return n;
}

/** Başlık içeriğini ("tag key=value key=value") ayırır. */
export function parseHeaderContent(content: string): { tag: string; attrs: { key: string; value: string }[] } {
  const n = content.length;
  let i = 0;
  while (i < n && /\s/.test(content[i]!)) i++;
  const tagStart = i;
  while (i < n && !/\s/.test(content[i]!)) i++;
  const tag = content.slice(tagStart, i);
  const attrs: { key: string; value: string }[] = [];
  while (i < n) {
    while (i < n && /\s/.test(content[i]!)) i++;
    if (i >= n) break;
    const keyStart = i;
    while (i < n && content[i] !== "=" && !/\s/.test(content[i]!)) i++;
    const key = content.slice(keyStart, i);
    if (content[i] !== "=") {
      // değersiz anahtar: olduğu gibi sakla
      attrs.push({ key, value: "" });
      continue;
    }
    i++; // '='
    const valStart = i;
    let depth = 0;
    while (i < n) {
      const c = content[i]!;
      if (c === '"') {
        i = skipString(content, i);
        continue;
      }
      if (OPEN.has(c)) depth++;
      else if (CLOSE.has(c)) depth = Math.max(0, depth - 1);
      else if (/\s/.test(c) && depth === 0) break;
      i++;
    }
    attrs.push({ key, value: content.slice(valStart, i) });
  }
  return { tag, attrs };
}

/** "abc" biçimindeki ham değerden metni çıkarır; tırnaklı değilse null. */
export function unquote(raw: string): string | null {
  const t = raw.trim();
  if (t.length < 2 || t[0] !== '"' || t[t.length - 1] !== '"') return null;
  let out = "";
  for (let i = 1; i < t.length - 1; i++) {
    const c = t[i]!;
    if (c === "\\") {
      const d = t[++i]!;
      if (d === "n") out += "\n";
      else if (d === "t") out += "\t";
      else if (d === "r") out += "\r";
      else if (d === "u") {
        out += String.fromCodePoint(parseInt(t.slice(i + 1, i + 5), 16));
        i += 4;
      } else out += d;
    } else out += c;
  }
  return out;
}

/** Metni Godot'un okuyacağı tırnaklı biçime çevirir. */
export function quote(s: string): string {
  let out = '"';
  for (const ch of s) {
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else out += ch;
  }
  return out + '"';
}
