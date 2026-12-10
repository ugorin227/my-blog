import { cleanText, decodeEntities } from "@/lib/camping-gear/text";

/**
 * 公式発表文の「引用」を作るための整形。
 * 情報源ごとに要約の有無や長さがばらばらなため、(1) 発表ページから
 * 説明文を拾い、(2) すべて約200文字にそろえてから記事へ載せる。
 */

export const SUMMARY_TARGET_LENGTH = 200;
const SUMMARY_MIN_LENGTH = 150;
const SUMMARY_MAX_LENGTH = 240;
/** これより短い要約は「引用なし」とみなして発表ページから補う。 */
export const SUMMARY_FILL_THRESHOLD = 60;

const BOILERPLATE =
  /^(トップ|メニュー|ホーム|サイトマップ|プライバシー|お問い合わせ|ニュース一覧|新着情報|製品一覧|商品一覧|カテゴリ|シェア|この記事を)/;

export function cleanAnnouncementText(value: string): string {
  return cleanText(value)
    .replace(/\[…\]|\[…\]|…\s*続きを読む.*$/g, "")
    .replace(/\s*続きを読む.*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 発表文を約200文字に整える。文の途中で切らず、目標付近の文末で止める。
 * 途中で切るしかない場合は読点で切り、「…」を付ける。
 */
export function clipAnnouncementSummary(value: string): string {
  const text = cleanAnnouncementText(value);
  if (text.length <= SUMMARY_MAX_LENGTH) {
    return text;
  }

  const head = text.slice(0, SUMMARY_MAX_LENGTH);
  const sentenceEnd = Math.max(
    head.lastIndexOf("。"),
    head.lastIndexOf("！"),
    head.lastIndexOf("？"),
  );
  if (sentenceEnd >= SUMMARY_MIN_LENGTH - 1) {
    return head.slice(0, sentenceEnd + 1);
  }

  const clauseEnd = head.lastIndexOf("、", SUMMARY_TARGET_LENGTH);
  if (clauseEnd >= SUMMARY_MIN_LENGTH) {
    return `${head.slice(0, clauseEnd)}…`;
  }

  return `${text.slice(0, SUMMARY_TARGET_LENGTH).trim()}…`;
}

function metaContent(html: string, key: string): string {
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
      "i",
    ),
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return decodeEntities(match[1]).trim();
    }
  }

  return "";
}

function jsonLdDescription(html: string): string {
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const block of blocks) {
    try {
      const data = JSON.parse(block[1]) as unknown;
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const description = (item as { description?: unknown })?.description;
        if (typeof description === "string" && description.trim()) {
          return description.trim();
        }
      }
    } catch {
      // 壊れたJSON-LDは読み飛ばす。
    }
  }
  return "";
}

function paragraphText(html: string): string {
  const paragraphs: string[] = [];
  for (const match of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = cleanText(match[1]);
    if (
      text.length >= 30 &&
      !BOILERPLATE.test(text) &&
      !paragraphs.includes(text)
    ) {
      paragraphs.push(text);
    }
    if (paragraphs.join("").length >= SUMMARY_MAX_LENGTH * 2) {
      break;
    }
  }
  return paragraphs.join("");
}

/**
 * 発表ページのHTMLから、引用に使える説明文を取り出す。
 * og:description → meta description → JSON-LD → 本文の段落、の順に探す。
 * 説明文が短い場合は、重ならない本文の文を足して約200文字に近づける。
 */
export function extractAnnouncementSummary(html: string): string {
  const candidates = [
    metaContent(html, "og:description"),
    metaContent(html, "description"),
    jsonLdDescription(html),
    paragraphText(html),
  ];

  let base = "";
  for (const candidate of candidates) {
    const cleaned = cleanAnnouncementText(candidate);
    if (cleaned.length >= SUMMARY_FILL_THRESHOLD) {
      base = cleaned;
      break;
    }
  }
  if (!base || base.length >= SUMMARY_MIN_LENGTH) {
    return base;
  }

  const extraSentences = cleanAnnouncementText(paragraphText(html))
    .split(/(?<=[。！？])/)
    .map((sentence) => sentence.trim())
    .filter(
      (sentence) =>
        sentence.length >= 12 &&
        !base.includes(sentence.slice(0, 12)) &&
        // 会社概要のような定型文は引用に足さない。
        !/株式会社|本社[:：]|プレスリリース|報道関係/.test(sentence),
    );
  let filled = base;
  for (const sentence of extraSentences) {
    if (filled.length >= SUMMARY_MIN_LENGTH) {
      break;
    }
    filled += sentence;
  }
  return filled;
}
