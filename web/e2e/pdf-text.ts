import { inflateSync } from "node:zlib";

// A reader for the PDFs the app writes with jsPDF: Type0 Identity-H fonts, each with a
// ToUnicode map, and Flate-compressed streams. It returns the strings drawn on each page.

type PdfObject = { dict: string; stream: Buffer | null };

function parseObjects(pdf: Buffer): Map<number, PdfObject> {
  const text = pdf.toString("latin1");
  const objects = new Map<number, PdfObject>();
  for (const match of text.matchAll(/(?:^|\n)(\d+) 0 obj\n/g)) {
    const start = match.index! + match[0].length;
    const marker = text.indexOf("stream\n", start);
    const end = text.indexOf("endobj", start);
    let dict = text.slice(start, end);
    let stream: Buffer | null = null;
    if (marker !== -1 && marker < end) {
      dict = text.slice(start, marker);
      const length = Number(/\/Length (\d+)/.exec(dict)?.[1]);
      const raw = pdf.subarray(marker + "stream\n".length, marker + "stream\n".length + length);
      stream = dict.includes("/FlateDecode") ? inflateSync(raw) : raw;
    }
    objects.set(Number(match[1]), { dict, stream });
  }
  return objects;
}

const hexToText = (hex: string) => String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map((unit) => parseInt(unit, 16)));

/** Glyph id to character, from a ToUnicode CMap's bfchar and bfrange sections. */
function parseCMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const section of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, unicode] of section[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(parseInt(code, 16), hexToText(unicode));
  }
  for (const section of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, unicode] of section[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
      for (let code = parseInt(from, 16); code <= parseInt(to, 16); code++) {
        map.set(code, String.fromCharCode(parseInt(unicode, 16) + code - parseInt(from, 16)));
      }
    }
  }
  return map;
}

/** The strings drawn on each page, in drawing order. */
export function pdfPages(pdf: Buffer): string[][] {
  const objects = parseObjects(pdf);
  const resources = [...objects.values()].find((o) => o.dict.includes("/ProcSet"))?.dict ?? "";
  const fonts = new Map<string, Map<number, string>>();
  for (const [, name, id] of resources.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const toUnicode = /\/ToUnicode (\d+) 0 R/.exec(objects.get(Number(id))?.dict ?? "")?.[1];
    if (toUnicode) fonts.set(name, parseCMap(objects.get(Number(toUnicode))!.stream!.toString("latin1")));
  }

  return [...objects.values()]
    .filter((o) => /\/Type \/Page\b/.test(o.dict))
    .map((page) => {
      const content = objects.get(Number(/\/Contents (\d+) 0 R/.exec(page.dict)![1]))!.stream!.toString("latin1");
      const strings: string[] = [];
      let font = new Map<number, string>();
      for (const [, name, hex] of content.matchAll(/\/(F\d+) [\d.]+ Tf|<([0-9a-f]+)> Tj/gi)) {
        if (name) font = fonts.get(name) ?? new Map();
        else if (hex) strings.push((hex.match(/.{4}/g) ?? []).map((unit) => font.get(parseInt(unit, 16)) ?? "?").join(""));
      }
      return strings;
    });
}
