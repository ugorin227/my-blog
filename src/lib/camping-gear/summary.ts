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

const GREETING_SENTENCE = /平素は|ご愛顧|いつも.{0,12}ご利用|誠にありがとうございます/;
const CORPORATE_SENTENCE = /(株式会社|有限会社).{0,60}(本社|代表取締役)/;
const ENGLISH_BOILERPLATE = /The post|appeared first on|Read more/i;
const SENTENCE_END = /[。！？][」』）)]?$/;
const GENERIC_TITLE_SEGMENTS = new Set([
  "新商品",
  "新製品",
  "お知らせ",
  "発売日決定",
  "発売日決定のお知らせ",
  "コラボレーション",
]);

export type AnnouncementProductRef = {
  brand?: string;
  title: string;
};

export type AnnouncementSummaryContext = {
  brand?: string;
  title?: string;
  otherProducts?: AnnouncementProductRef[];
};

export type AnnouncementSummaryIssue =
  | "empty"
  | "too_short"
  | "boilerplate"
  | "url"
  | "missing_sentence_ending"
  | "headline_repetition"
  | "cross_product_contamination";

/** 商品名や見出しの比較用に、空白と句読点を取り除く。 */
export function normalizeAnnouncementText(value: string): string {
  return value
    .replace(/\s+/g, "")
    .replace(/[。、「」『』【】\[\]()（）:：|｜/／・,，]/g, "")
    .toLowerCase();
}

function quotedTerms(title: string): string[] {
  return [...title.matchAll(/[「『]([^」』]{2,40})[」』]/g)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

function titleCore(product: AnnouncementProductRef): string {
  let title = product.title.replace(/\s+/g, " ").trim();
  if (product.brand) {
    title = title.replaceAll(product.brand, " ");
  }
  return title
    .replace(/\d{4}年\d{1,2}月\d{1,2}日/g, " ")
    .replace(/(?:を)?(?:新発売|発売|登場|リリース)(?:日)?(?:決定)?(?:のお知らせ)?$/g, " ")
    .replace(/(?:発売日決定|新商品|新製品)(?:のお知らせ)?$/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 他商品の商品名・見出しとして識別できる語句を返す。 */
export function distinctiveTitleTerms(
  product: AnnouncementProductRef,
): string[] {
  const terms = new Set<string>();
  const add = (value: string | undefined) => {
    const term = value?.replace(/\s+/g, " ").trim();
    if (!term) return;
    const normalized = normalizeAnnouncementText(term);
    if (normalized.length >= 4 && !GENERIC_TITLE_SEGMENTS.has(normalized)) {
      terms.add(term);
    }
  };

  for (const term of quotedTerms(product.title)) add(term);
  add(product.title);
  add(titleCore(product));
  for (const segment of product.title.split(/[|｜/／:：]/)) {
    add(segment);
    add(titleCore({ ...product, title: segment }));
  }
  return [...terms];
}

function isHeadlineRepetition(
  text: string,
  product: AnnouncementSummaryContext | undefined,
): boolean {
  if (!product?.title) return false;
  const normalizedText = normalizeAnnouncementText(text);
  const normalizedTitle = normalizeAnnouncementText(
    titleCore({ brand: product.brand, title: product.title }),
  );
  if (!normalizedTitle) return false;
  if (normalizedText === normalizedTitle) return true;

  const withoutTitle = normalizedText.split(normalizedTitle).join("");
  const occurrences = normalizedText.split(normalizedTitle).length - 1;
  if (occurrences > 0 && withoutTitle.length < 30) return true;
  if (occurrences >= 2 && withoutTitle.length < 50) return true;

  const sentences = text
    .split(/(?<=[。！？])/)
    .map((sentence) => normalizeAnnouncementText(sentence))
    .filter(Boolean);
  return (
    sentences.length > 0 &&
    sentences.every(
      (sentence) =>
        sentence === normalizedTitle || normalizedTitle.includes(sentence),
    )
  );
}

/**
 * 引用の品質ゲート。問題の種類を返し、空配列なら採用できる。
 * - 文末（。！？）で終わること。読点・コロン・省略記号止まりは不可。
 * - 見出し文そのものの繰り返しだけになっていないこと。
 * - 同じ記事の他商品の商品名・見出し語句が混入していないこと。
 */
export function validateAnnouncementSummary(
  value: string,
  context: AnnouncementSummaryContext = {},
): AnnouncementSummaryIssue[] {
  const text = value.trim();
  const issues = new Set<AnnouncementSummaryIssue>();
  if (!text) {
    return ["empty"];
  }
  if (text.length < SUMMARY_FILL_THRESHOLD) issues.add("too_short");
  if (
    GREETING_SENTENCE.test(text) ||
    ENGLISH_BOILERPLATE.test(text) ||
    stripBoilerplateSentences(text) !== text
  ) {
    issues.add("boilerplate");
  }
  if (/https?:\/\//.test(text)) issues.add("url");
  if (!SENTENCE_END.test(text)) issues.add("missing_sentence_ending");
  if (isHeadlineRepetition(text, context)) {
    issues.add("headline_repetition");
  }

  const normalizedText = normalizeAnnouncementText(text);
  const contaminated = (context.otherProducts ?? []).some((other) =>
    distinctiveTitleTerms(other).some((term) =>
      normalizedText.includes(normalizeAnnouncementText(term)),
    ),
  );
  if (contaminated) issues.add("cross_product_contamination");
  return [...issues];
}

/** 挨拶文・会社概要・英字の定型文など、引用の本文ではない文を取り除く。 */
export function stripBoilerplateSentences(value: string): string {
  const sentences = value
    .split(/(?<=[。！？])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const kept = sentences.filter((sentence, index) => {
    if (GREETING_SENTENCE.test(sentence) && index <= 1) {
      return false;
    }
    if (ENGLISH_BOILERPLATE.test(sentence)) {
      return false;
    }
    const asciiRatio =
      (sentence.match(/[\x20-\x7e]/g) ?? []).length / sentence.length;
    if (asciiRatio >= 0.8 && sentence.length >= 12) {
      return false;
    }
    return true;
  });
  // 会社概要の文は、他に本文が残る場合だけ落とす。
  const withoutCorporate = kept.filter(
    (sentence) => !CORPORATE_SENTENCE.test(sentence),
  );
  const body = withoutCorporate.join("").length >= 60 ? withoutCorporate : kept;
  return body.join("");
}

export function cleanAnnouncementText(value: string): string {
  const withoutUrls = cleanText(value).replace(/https?:\/\/\S+/g, "");
  return stripBoilerplateSentences(
    withoutUrls
      .replace(/\[…\]|\[…\]|…\s*続きを読む.*$/g, "")
      .replace(/\s*続きを読む.*$/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/**
 * 情報源の要約が引用として使える品質かを判定する。
 * 挨拶文や定型文が混ざるもの、文の途中で切れているものは使えない扱いにし、
 * 発表ページ（またはPDF）から取り直す。
 */
export function isUsableSummary(
  value: string,
  context: AnnouncementSummaryContext = {},
): boolean {
  return validateAnnouncementSummary(value, context).length === 0;
}

/**
 * プレスリリースPDFの抽出テキストから引用を作る。
 * 日付・見出し・注記などの定型部分を除き、本文の文を約200文字分つなぐ。
 */
export function extractPdfSummary(text: string): string {
  // PDFの行折り返しで単語の途中に入った空白を取り除く。
  const joined = text
    .replace(/\s+/g, " ")
    .replace(/([ぁ-んァ-ヶ一-龠])\s+(?=[ぁ-んァ-ヶ一-龠])/g, "$1");
  const sentences = stripBoilerplateSentences(joined)
    .split(/(?<=[。！？])/)
    .map((sentence) => sentence.trim().replace(/^[〜～・]\s*/, ""))
    .filter(
      (sentence) =>
        sentence.length >= 15 &&
        !sentence.startsWith("※") &&
        !/^\d{4}[.年]/.test(sentence) &&
        !/プレスリリース/.test(sentence),
    );
  let summary = "";
  for (const sentence of sentences) {
    summary += sentence;
    if (summary.length >= SUMMARY_MIN_LENGTH) {
      break;
    }
  }
  return summary;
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
  if (sentenceEnd >= SUMMARY_FILL_THRESHOLD - 1) {
    return head.slice(0, sentenceEnd + 1);
  }

  // 文末まで切り取れない要約は、読点や省略記号でごまかさず不採用にする。
  // 呼び出し側が発表ページなどから完全な文を取り直す。
  return "";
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
      // 会員特典やログイン案内など、発表本文でない段落は拾わない。
      !/会員|ポイント|クーポン|ログイン|マイページ/.test(text) &&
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

  const cleanedCandidates = candidates
    .map((candidate) => cleanAnnouncementText(candidate))
    .filter((candidate) => candidate.length >= SUMMARY_FILL_THRESHOLD);
  // 文末まで書かれている候補を優先し、途中で切れた説明文は本文に譲る。
  const base =
    cleanedCandidates.find((candidate) => /[。！？]$/.test(candidate)) ??
    cleanedCandidates.sort((a, b) => b.length - a.length)[0] ??
    "";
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
        // 会社概要や会員特典のような定型文は引用に足さない。
        !/株式会社|本社[:：]|プレスリリース|報道関係|会員|ポイント|クーポン|特典/.test(
          sentence,
        ),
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
