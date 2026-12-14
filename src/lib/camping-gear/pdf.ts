import { inflateSync } from "node:zlib";

/**
 * プレスリリースPDFから本文テキストを取り出す軽量抽出。
 * フォントごとの ToUnicode CMap で CID を復号する（フォントを混ぜると
 * 文字化けするため、ページの /Font 対応表どおりに切り替える）。
 * 対応できない形式では空文字を返し、呼び出し側は要約なしとして扱う。
 */

type PdfObject = {
  dict: string;
  stream: Uint8Array | null;
};

function parseObjects(bytes: Uint8Array): Map<number, PdfObject> {
  const text = new TextDecoder("latin1").decode(bytes);
  const objects = new Map<number, PdfObject>();
  const pattern = /(\d+) 0 obj\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const num = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const end = text.indexOf("endobj", bodyStart);
    if (end < 0) {
      break;
    }
    const streamMarker = text.indexOf("stream", bodyStart);
    let dict = text.slice(bodyStart, end);
    let stream: Uint8Array | null = null;
    if (streamMarker >= 0 && streamMarker < end) {
      dict = text.slice(bodyStart, streamMarker);
      let start = streamMarker + "stream".length;
      if (text[start] === "\r") start += 1;
      if (text[start] === "\n") start += 1;
      const streamEnd = text.indexOf("endstream", start);
      if (streamEnd >= 0) {
        const raw = bytes.subarray(start, streamEnd);
        try {
          stream = inflateSync(raw);
        } catch {
          stream = raw;
        }
      }
    }
    objects.set(num, { dict, stream });
    pattern.lastIndex = end + "endobj".length;
  }
  return objects;
}

function parseCMap(text: string, map: Map<number, string>): void {
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,
    )) {
      const cid = parseInt(pair[1], 16);
      const hex = pair[2];
      let value = "";
      for (let i = 0; i + 4 <= hex.length; i += 4) {
        value += String.fromCodePoint(parseInt(hex.slice(i, i + 4), 16));
      }
      if (value) {
        map.set(cid, value);
      }
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,
    )) {
      const from = parseInt(range[1], 16);
      const to = parseInt(range[2], 16);
      const base = parseInt(range[3], 16);
      if (to - from > 0x2fff) {
        continue;
      }
      for (let cid = from; cid <= to; cid += 1) {
        map.set(cid, String.fromCodePoint(base + (cid - from)));
      }
    }
    for (const range of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/g,
    )) {
      const from = parseInt(range[1], 16);
      const values = [...range[3].matchAll(/<([0-9A-Fa-f]+)>/g)];
      values.forEach((value, index) => {
        const hex = value[1];
        let decoded = "";
        for (let i = 0; i + 4 <= hex.length; i += 4) {
          decoded += String.fromCodePoint(parseInt(hex.slice(i, i + 4), 16));
        }
        if (decoded) {
          map.set(from + index, decoded);
        }
      });
    }
  }
}

function decodeHex(
  hex: string,
  map: Map<number, string> | undefined,
): string {
  if (!map) {
    return "";
  }
  let out = "";
  const clean = hex.replace(/\s+/g, "");
  for (let i = 0; i + 4 <= clean.length; i += 4) {
    out += map.get(parseInt(clean.slice(i, i + 4), 16)) ?? "";
  }
  return out;
}

export function extractPdfText(bytes: Uint8Array): string {
  const objects = parseObjects(bytes);
  if (objects.size === 0) {
    return "";
  }

  // フォントオブジェクト番号 → ToUnicode CMap
  const fontCmaps = new Map<number, Map<number, string>>();
  for (const [num, object] of objects) {
    const toUnicode = object.dict.match(/\/ToUnicode (\d+) 0 R/);
    if (!toUnicode) {
      continue;
    }
    const cmapObject = objects.get(Number(toUnicode[1]));
    if (!cmapObject?.stream) {
      continue;
    }
    const map = new Map<number, string>();
    parseCMap(new TextDecoder("latin1").decode(cmapObject.stream), map);
    if (map.size > 0) {
      fontCmaps.set(num, map);
    }
  }
  if (fontCmaps.size === 0) {
    return "";
  }

  // ページ本体とフォームXObjectのうち、フォント対応表を持つものを
  // コンテンツ単位として順に復号する（1文字ずつ描かれるPDFもあるため、
  // 単位内は区切らずにつなげる）。
  const units: string[] = [];
  for (const [, object] of objects) {
    const isPage = /\/Type\s*\/Page[^s]/.test(object.dict);
    const fonts = new Map<string, Map<number, string>>();
    for (const fontRef of object.dict.matchAll(
      /\/(F\d+) (\d+) 0 R/g,
    )) {
      const cmap = fontCmaps.get(Number(fontRef[2]));
      if (cmap) {
        fonts.set(fontRef[1], cmap);
      }
    }
    if (fonts.size === 0) {
      continue;
    }

    const contentStreams: Uint8Array[] = [];
    if (isPage) {
      const contentsMatch = object.dict.match(/\/Contents\s+(\d+) 0 R/);
      const contentsArray = object.dict.match(/\/Contents\s*\[([^\]]*)\]/);
      const refs: number[] = [];
      if (contentsMatch) {
        refs.push(Number(contentsMatch[1]));
      } else if (contentsArray) {
        for (const ref of contentsArray[1].matchAll(/(\d+) 0 R/g)) {
          refs.push(Number(ref[1]));
        }
      }
      for (const ref of refs) {
        const stream = objects.get(ref)?.stream;
        if (stream) {
          contentStreams.push(stream);
        }
      }
    } else if (object.stream) {
      const probe = new TextDecoder("latin1").decode(
        object.stream.subarray(0, 4096),
      );
      if (probe.includes("BT")) {
        contentStreams.push(object.stream);
      }
    }

    let unit = "";
    for (const content of contentStreams) {
      const text = new TextDecoder("latin1").decode(content);
      let current: Map<number, string> | undefined;
      const tokenPattern =
        /\/(F\d+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f\s]+)>\s*Tj|\[([^\]]*)\]\s*TJ/g;
      let token: RegExpExecArray | null;
      while ((token = tokenPattern.exec(text)) !== null) {
        if (token[1]) {
          current = fonts.get(token[1]) ?? current;
        } else if (token[2]) {
          unit += decodeHex(token[2], current);
        } else if (token[3]) {
          for (const hex of token[3].matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
            unit += decodeHex(hex[1], current);
          }
        }
      }
    }
    if (unit.trim()) {
      units.push(unit);
    }
  }

  return units
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** 抽出テキストが引用に使える品質か（日本語の文として読めるか）を判定する。 */
export function looksLikeJapaneseText(text: string): boolean {
  if (text.length < 80) {
    return false;
  }
  const japanese = (text.match(/[ぁ-んァ-ヶ一-龠]/g) ?? []).length;
  const sentences = (text.match(/。/g) ?? []).length;
  return japanese / text.length >= 0.35 && sentences >= 2;
}
