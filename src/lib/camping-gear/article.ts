import { formatJstDate, formatJstMonthDay } from "@/lib/camping-gear/dates";
import type { AmazonPick, BlogDraft, GearProduct } from "@/lib/camping-gear/types";
import {
  AMAZON_POST_TITLE_MARK,
  GEAR_POST_TITLE_MARK,
} from "@/lib/camping-gear/types";
import { officialImageMarkup } from "@/lib/camping-gear/media";
import { hasumiCommentMarkup } from "@/lib/camping-gear/hasumi";
import { clipDescription } from "@/lib/seo";
import { escapeHtml } from "@/lib/camping-gear/text";

function kindLabel(kind: GearProduct["kind"]): string {
  return kind === "manufacturer"
    ? "キャンプメーカー"
    : "ホームセンターのプライベートブランド";
}

function quotedName(title: string): string | null {
  return title.match(/[「『]([^」』]{2,32})[」』]/)?.[1] ?? null;
}

const BRAND_ALIASES: Record<string, string[]> = {
  "キャプテンスタッグ": ["CAPTAIN STAG", "Captain Stag"],
  "スノーピーク": ["Snow Peak", "snow peak"],
  "コールマン": ["Coleman"],
  "ユニフレーム": ["UNIFLAME"],
};

const GENERIC_PRODUCT_LABELS = new Set([
  "新商品",
  "新製品",
  "お知らせ",
  "発売日決定",
  "コラボレーション",
  "コラボ",
]);

function normalizedLabel(value: string): string {
  return value.replace(/\s+/g, "").replace(/[「『」』【】:：|｜/／・]/g, "").toLowerCase();
}

function cleanProductCandidate(value: string, brand: string): string {
  let candidate = value.replace(/\s+/g, " ").trim();
  for (const alias of [brand, ...(BRAND_ALIASES[brand] ?? [])]) {
    candidate = candidate.replaceAll(alias, " ");
  }
  candidate = candidate
    .replace(/^\d{4}年\d{1,2}月\d{1,2}日\s*/, "")
    .replace(/^\d{1,2}月\d{1,2}日\s*/, "")
    .replace(/コラボレーション第[一二三四五六七八九十\d]+弾/g, "コラボ")
    .replace(/(?:を|が)?\d{1,2}月\d{1,2}日(?:に)?(?:新発売|発売).*$/g, "")
    .replace(/(?:を|が)?(?:新発売|発売|登場|リリース|発売開始|販売開始).*$/g, "")
    .replace(/(?:発売日)?決定(?:のお知らせ)?$/g, "")
    .replace(/のお知らせ$/g, "")
    .replace(/^[\s×xX・:：|｜/／-]+|[\s×xX・:：|｜/／-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return candidate;
}

function validProductLabel(candidate: string, brand: string): boolean {
  const normalized = normalizedLabel(candidate);
  return (
    candidate.length >= 2 &&
    candidate.length <= 32 &&
    normalized !== normalizedLabel(brand) &&
    ![brand, ...(BRAND_ALIASES[brand] ?? [])].some(
      (alias) => normalized === normalizedLabel(alias),
    ) &&
    !GENERIC_PRODUCT_LABELS.has(normalized) &&
    !/お知らせ$/.test(candidate)
  );
}

/**
 * 冒頭リスト用の実際の商品名を、見出し→発表文の順に取り直す。
 * ブランド名だけ、空、または「新商品」などの汎用語は採用しない。
 */
export function resolveProductLabel(
  product: Pick<GearProduct, "brand" | "title"> & { summary?: string },
): string {
  const candidates: string[] = [];
  const add = (value: string | null | undefined) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };

  add(quotedName(product.title));
  if (product.summary) add(quotedName(product.summary));

  const titleSegments = product.title.split(/[|｜]/).map((segment) => segment.trim());
  for (const segment of [...titleSegments].reverse()) {
    add(cleanProductCandidate(segment, product.brand));
  }
  add(cleanProductCandidate(product.title.replace(/[|｜]/g, " "), product.brand));

  if (product.summary) {
    const named = product.summary.match(/(?:商品名|製品名)[:：]\s*([^\s。]{2,32})/)?.[1];
    add(named ? cleanProductCandidate(named, product.brand) : null);
    const launched = product.summary.match(/(.{2,36}?)(?:を|が)(?:新発売|発売|登場)/)?.[1];
    add(launched ? cleanProductCandidate(launched, product.brand) : null);
    add(cleanProductCandidate(product.summary.split(/[。！？]/)[0] ?? "", product.brand));
  }

  return (
    candidates.find((candidate) => validProductLabel(candidate, product.brand)) ??
    `${product.brand}の新商品`
  );
}

function productLabel(
  product: Pick<GearProduct, "brand" | "title"> & { summary?: string },
): string {
  return resolveProductLabel(product);
}

function uniqueLabels(
  items: Array<{ brand: string; title: string; summary?: string }>,
): string[] {
  const labels: string[] = [];
  for (const item of items) {
    const label = productLabel(item);
    if (!labels.includes(label)) {
      labels.push(label);
    }
  }
  return labels;
}

function fitIntro(base: string, labels: string[]): string {
  let text = `${base}公式の情報をもとに紹介しています。`;
  const picked: string[] = [];

  for (const label of labels) {
    const next = [...picked, label];
    const rest = labels.length > next.length ? "など" : "";
    const candidate = `${base}取り上げるのは${next.join("、")}${rest}です。`;
    if (candidate.length > 120) {
      break;
    }
    picked.push(label);
    text = candidate;
  }

  return clipDescription(text, 120);
}

function gearTitle(products: GearProduct[], now: Date): string {
  const base = `【${GEAR_POST_TITLE_MARK}】${formatJstMonthDay(now)}の新商品${products.length}点`;
  const brands = [...new Set(products.map((product) => product.brand))].slice(0, 3);
  const titled = `${base}｜${brands.join("・")}`;
  return titled.length <= 48 ? titled : base;
}

function imageAlt(product: GearProduct): string {
  const label = productLabel(product);
  return label === product.brand ? product.brand : `${product.brand}の${label}`;
}

export function buildGearPost(products: GearProduct[], now: Date): BlogDraft {
  const title = gearTitle(products, now);
  const intro = fitIntro(
    `${formatJstMonthDay(now)}時点で、直近2週間に発売が見つかったキャンプギアの新商品${products.length}点です。`,
    uniqueLabels(products),
  );
  const sections = products.map((product, index) => {
    const whenLabel = product.releaseDate ? "発売日" : "発表日";
    const when = formatJstDate(product.releaseDate ?? product.publishedAt);
    const summary = product.summary
      ? `<p>${escapeHtml(product.summary)}</p>`
      : "";
    const image = product.imageUrl
      ? officialImageMarkup(product.imageUrl, imageAlt(product))
      : "";
    const hasumi = hasumiCommentMarkup({
      title: product.title,
      summary: product.summary,
      index,
    });

    return [
      `<h2>${escapeHtml(product.title)}</h2>`,
      image,
      "<ul>",
      `<li>ブランド: ${escapeHtml(product.brand)}（${kindLabel(product.kind)}）</li>`,
      `<li>${whenLabel}: ${when}</li>`,
      "</ul>",
      summary,
      hasumi,
      `<p><a href="${escapeHtml(product.url)}" target="_blank" rel="noopener noreferrer">公式の発表を見る</a></p>`,
      `<p>参照URL: ${escapeHtml(product.url)}</p>`,
    ]
      .filter(Boolean)
      .join("");
  });

  const content = [
    `<p>${escapeHtml(intro)}</p>`,
    "<ul>",
    ...products.map(
      (product) =>
        `<li>${escapeHtml(product.brand)}：${escapeHtml(productLabel(product))}</li>`,
    ),
    "</ul>",
    ...sections,
    "<p>価格や仕様、発売日は予告なく変わることがあります。購入前に公式の情報を確認してください。</p>",
  ].join("");

  return { title, content };
}

export function buildAmazonBestsellersPost(
  picks: AmazonPick[],
  now: Date,
): BlogDraft {
  const title = `【${AMAZON_POST_TITLE_MARK}】${formatJstMonthDay(now)}のアウトドア売れ筋`;
  const intro = fitIntro(
    `${formatJstMonthDay(now)}時点のAmazon.co.jpアウトドア用品で、売れ筋から画像とレビュー要約が確認できた${picks.length}件です。`,
    uniqueLabels(
      picks.map((pick) => ({
        brand: pick.title.replace(/\s+/g, " ").trim().slice(0, 18),
        title: pick.title,
      })),
    ),
  );
  const sections = picks.map((pick, index) => {
    const images = pick.images
      .slice(0, 3)
      .map(
        (image, index) =>
          `<p><img src="${escapeHtml(image)}" alt="${escapeHtml(pick.title)}の商品画像${index + 1}"></p>`,
      )
      .join("");
    const rating = pick.ratingText
      ? `<li>評価: ${escapeHtml(pick.ratingText)}</li>`
      : "";

    return [
      `<h2>${pick.rank}位 ${escapeHtml(pick.title)}</h2>`,
      "<ul>",
      "<li>販売: Amazon.co.jp アウトドア用品の売れ筋ランキング</li>",
      rating,
      "</ul>",
      images,
      "<p>画像引用: Amazon.co.jp の商品ページ</p>",
      "<h3>レビュー要約</h3>",
      `<p>${escapeHtml(pick.summary)}</p>`,
      "<p>出典: Amazon.co.jp に掲載されたカスタマーレビューの要約</p>",
      hasumiCommentMarkup({
        title: pick.title,
        summary: pick.summary,
        index,
      }),
      `<p><a href="${escapeHtml(pick.url)}" target="_blank" rel="noopener noreferrer sponsored" class="amazon-button">Amazonで見る</a></p>`,
    ]
      .filter(Boolean)
      .join("");
  });

  const content = [
    `<p>${escapeHtml(intro)}</p>`,
    ...sections,
    "<p>順位、価格、在庫は変わります。購入前にAmazonの商品ページで確認してください。</p>",
  ].join("");

  return { title, content };
}
