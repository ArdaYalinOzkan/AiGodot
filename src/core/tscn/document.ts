import { parseHeaderContent, scanHeaderEnd, scanValueToEol, skipString } from "./scan.js";

/**
 * Kayıpsız .tscn/.tres belgesi.
 *
 * İLKE: Ayrıştırdığımız her parça, orijinal metnini (raw) saklar. Biz bir şeyi
 * DEĞİŞTİRMEDİKÇE serialize() orijinal baytları aynen üretir. Bilmediğimiz
 * özellikler, yorumlar, boşluklar, CRLF, dosya sonu newline'ı: hepsi korunur.
 */

export interface Attr {
  key: string;
  value: string; // ham metin, ör. "Door" (tırnaklı) ya da 3
}

export type BodyItem = Prop | Filler;

export class Prop {
  readonly kind = "prop" as const;
  constructor(
    public key: string,
    public value: string,
    /** Orijinal metin (satır sonu dahil). Değer değişince null olur. */
    public raw: string | null,
  ) {}
}

export class Filler {
  readonly kind = "filler" as const;
  constructor(public raw: string) {}
}

export class Section {
  constructor(
    public tag: string,
    public attrs: Attr[],
    public headerRaw: string | null,
    public items: BodyItem[],
  ) {}

  getAttr(key: string): string | undefined {
    return this.attrs.find((a) => a.key === key)?.value;
  }

  setAttr(key: string, value: string): void {
    const a = this.attrs.find((x) => x.key === key);
    if (a) {
      if (a.value === value) return;
      a.value = value;
    } else this.attrs.push({ key, value });
    this.headerRaw = null;
  }

  removeAttr(key: string): void {
    const i = this.attrs.findIndex((a) => a.key === key);
    if (i >= 0) {
      this.attrs.splice(i, 1);
      this.headerRaw = null;
    }
  }

  props(): Prop[] {
    return this.items.filter((x): x is Prop => x.kind === "prop");
  }

  getProp(key: string): string | undefined {
    return this.props().find((p) => p.key === key)?.value;
  }

  hasProp(key: string): boolean {
    return this.props().some((p) => p.key === key);
  }

  /** Değer aynıysa hiçbir şeyi değiştirmez (raw korunur). */
  setProp(key: string, value: string): void {
    const p = this.props().find((x) => x.key === key);
    if (p) {
      if (p.value === value) return;
      p.value = value;
      p.raw = null;
      return;
    }
    // Yeni özellik: son özelliğin hemen arkasına (sondaki boş satırların önüne).
    let at = this.items.length;
    while (at > 0 && this.items[at - 1]!.kind === "filler") at--;
    this.items.splice(at, 0, new Prop(key, value, null));
  }

  removeProp(key: string): void {
    const i = this.items.findIndex((x) => x.kind === "prop" && x.key === key);
    if (i >= 0) this.items.splice(i, 1);
  }
}

export class TscnDocument {
  constructor(
    public preamble: string,
    public sections: Section[],
    public eol: "\n" | "\r\n",
  ) {}

  static parse(text: string): TscnDocument {
    const eol: "\n" | "\r\n" = /\r\n/.test(text) ? "\r\n" : "\n";
    const n = text.length;
    let preamble = "";
    const sections: Section[] = [];
    let cur: Section | null = null;
    let i = 0;

    const lineEnd = (from: number): number => {
      const k = text.indexOf("\n", from);
      return k < 0 ? n : k + 1;
    };

    while (i < n) {
      // satır başındayız (derinlik 0)
      let k = i;
      while (k < n && (text[k] === " " || text[k] === "\t")) k++;
      const c = text[k];

      if (k >= n || c === "\n" || c === "\r" || c === ";") {
        const e = lineEnd(i);
        const raw = text.slice(i, e);
        if (cur) cur.items.push(new Filler(raw));
        else preamble += raw;
        i = e;
        continue;
      }

      if (c === "[") {
        const hEnd = scanHeaderEnd(text, k);
        const e = lineEnd(hEnd);
        const headerRaw = text.slice(i, e);
        const content = text.slice(k + 1, Math.max(k + 1, hEnd - 1));
        const { tag, attrs } = parseHeaderContent(content);
        cur = new Section(tag, attrs, headerRaw, []);
        sections.push(cur);
        i = e;
        continue;
      }

      // özellik satırı: anahtar = değer
      let keyEnd = k;
      let key: string;
      if (c === '"') {
        keyEnd = skipString(text, k);
        key = text.slice(k + 1, keyEnd - 1);
      } else {
        while (keyEnd < n && text[keyEnd] !== "=" && text[keyEnd] !== "\n") keyEnd++;
        key = text.slice(k, keyEnd).trim();
      }
      let eq = keyEnd;
      while (eq < n && text[eq] !== "=" && text[eq] !== "\n") eq++;
      if (text[eq] !== "=") {
        // anlamadığımız satır: aynen koru
        const e = lineEnd(i);
        const raw = text.slice(i, e);
        if (cur) cur.items.push(new Filler(raw));
        else preamble += raw;
        i = e;
        continue;
      }
      let vs = eq + 1;
      while (vs < n && (text[vs] === " " || text[vs] === "\t")) vs++;
      const vEnd = scanValueToEol(text, vs);
      const e = vEnd < n ? vEnd + 1 : n;
      const raw = text.slice(i, e);
      const value = text.slice(vs, vEnd).replace(/\s+$/, "");
      if (cur) cur.items.push(new Prop(key, value, raw));
      else preamble += raw;
      i = e;
    }
    return new TscnDocument(preamble, sections, eol);
  }

  serialize(): string {
    let out = this.preamble;
    const eol = this.eol;
    const add = (s: string, isNew: boolean) => {
      if (isNew && out.length > 0 && !out.endsWith("\n")) out += eol;
      out += s;
    };
    for (const sec of this.sections) {
      if (sec.headerRaw !== null) add(sec.headerRaw, false);
      else add(buildHeader(sec) + eol, true);
      for (const it of sec.items) {
        if (it.kind === "filler") add(it.raw, false);
        else if (it.raw !== null) add(it.raw, false);
        else add(`${formatKey(it.key)} = ${it.value}${eol}`, true);
      }
    }
    return out;
  }

  find(tag: string): Section[] {
    return this.sections.filter((s) => s.tag === tag);
  }

  indexOf(section: Section): number {
    return this.sections.indexOf(section);
  }

  /** Bölümü index'e ekler; bölümler arası boş satır düzenini Godot gibi korur. */
  insertSection(index: number, sec: Section): void {
    const prev = this.sections[index - 1];
    if (prev && !endsWithBlank(prev)) prev.items.push(new Filler(this.eol));
    const hasNext = index < this.sections.length;
    if (hasNext && !endsWithBlank(sec)) sec.items.push(new Filler(this.eol));
    this.sections.splice(index, 0, sec);
  }

  removeSection(sec: Section): void {
    const i = this.sections.indexOf(sec);
    if (i >= 0) this.sections.splice(i, 1);
  }
}

function endsWithBlank(sec: Section): boolean {
  const last = sec.items[sec.items.length - 1];
  return !!last && last.kind === "filler" && last.raw.trim() === "";
}

function formatKey(key: string): string {
  return /^[A-Za-z0-9_/.\-:@]+$/.test(key) || key === "" ? key : `"${key}"`;
}

export function buildHeader(sec: Section): string {
  const parts = [sec.tag, ...sec.attrs.map((a) => (a.value === "" ? a.key : `${a.key}=${a.value}`))];
  return `[${parts.join(" ")}]`;
}

export function newSection(tag: string, attrs: Attr[], props: [string, string][] = []): Section {
  return new Section(
    tag,
    attrs,
    null,
    props.map(([k, v]) => new Prop(k, v, null)),
  );
}
