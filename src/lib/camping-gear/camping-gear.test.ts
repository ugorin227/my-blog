import assert from "node:assert/strict";
import test from "node:test";
import {
  parseAspectSummaries,
  parseBestsellerItems,
  parseProductImages,
  readAmazonProduct,
  summarizeReviews,
} from "./amazon";
import {
  buildAmazonBestsellersPost,
  buildGearPost,
  resolveProductLabel,
} from "./article";
import { extractReleaseDate, jstDate, parseFlexibleDate } from "./dates";
import { qualifyProduct } from "./filter";
import {
  extractMediaUrls,
  listMicrocmsMediaUrls,
  mediaUrlMatchesFilename,
  renderWeeklyEyecatch,
  resolveWeeklyEyecatchUrl,
  weeklyEyecatchFilename,
  weeklyEyecatchPatternIndex,
  weeklyEyecatchTitle,
  WEEKLY_EYECATCH_BACKGROUNDS,
} from "./eyecatch";
import {
  buildHasumiComment,
  hasFoodDrinkForbiddenClosing,
  hasFoodDrinkGearPhrase,
  hasumiCommentMarkup,
  hasumiDrinkKind,
  hasumiIconKeyForIndex,
  hostHasumiIcons,
  isHasumiCommentClosingAllowed,
  isHasumiCommentOpeningGrounded,
} from "./hasumi";
import { buildCampingGearPayload } from "./publish";
import { pickFeaturedImage } from "./images";
import {
  cleanAnnouncementText,
  clipAnnouncementSummary,
  extractAnnouncementSummary,
  isUsableSummary,
  validateAnnouncementSummary,
} from "./summary";
import {
  hostOfficialImages,
  MediaPermissionError,
  officialImageMarkup,
  sniffImage,
} from "./media";
import {
  parseCainzNews,
  parseCampalNews,
  parseCaptainStagNews,
  parseColemanNews,
  parseDcmNews,
  parseLogosNews,
} from "./html";
import { parseRssItems } from "./rss";
import { runWeeklyCampingGearPost } from "./run";
import { extractPostedGearUrls, selectProducts } from "./select";
import type { AmazonPick, GearProduct, RawItem, SourceDefinition } from "./types";

const now = new Date("2026-09-29T00:00:00+09:00");

function source(
  overrides: Partial<SourceDefinition> = {},
): SourceDefinition {
  return {
    id: "snow-peak",
    brand: "スノーピーク",
    kind: "manufacturer",
    listUrl: "https://example.com/news",
    parse: () => [],
    ...overrides,
  };
}

function raw(overrides: Partial<RawItem> = {}): RawItem {
  return {
    title: "エアーフレームシェルターを9月19日に新発売",
    url: "https://example.com/products/shelter",
    dateText: "2026-09-14",
    summary: "約5分で立ち上がる大型シェルターです。",
    categories: ["製品情報"],
    ...overrides,
  };
}

function product(overrides: Partial<GearProduct> = {}): GearProduct {
  return {
    sourceId: "snow-peak",
    brand: "スノーピーク",
    kind: "manufacturer",
    title: "シェルター",
    url: "https://example.com/a",
    summary: "",
    publishedAt: "2026-09-20T00:00:00.000Z",
    releaseDate: "2026-09-20T15:00:00.000Z",
    sortTime: new Date("2026-09-21T00:00:00+09:00").getTime(),
    imageUrl: null,
    ...overrides,
  };
}

test("発売日は発表日より優先し、2週間の窓で判定する", () => {
  const publishedAt = parseFlexibleDate("Mon, 14 Sep 2026 03:00:00 +0000");
  assert.ok(publishedAt);
  const release = extractReleaseDate(
    "エアーフレームシェルターを9月19日に新発売",
    publishedAt,
  );
  assert.equal(release?.toISOString(), jstDate(2026, 9, 19)?.toISOString());

  const included = qualifyProduct(source(), raw(), now);
  assert.equal(included?.releaseDate, jstDate(2026, 9, 19)?.toISOString());

  const tooOld = qualifyProduct(
    source(),
    raw({
      title: "9/12（土）発売　新商品のご案内",
      dateText: "2026-09-01",
      summary: "新商品を発売しました。",
    }),
    now,
  );
  assert.equal(tooOld, null);

  const future = qualifyProduct(
    source(),
    raw({
      title: "11月1日に新発売するテント",
      dateText: "2026-09-28",
    }),
    now,
  );
  assert.equal(future, null);
});

test("キャンプギア以外と案内だけのニュースは落とす", () => {
  assert.equal(
    qualifyProduct(
      source(),
      raw({
        title: "焚火をテーマにしたウイスキーを数量限定で発売",
        categories: ["食/FOOD"],
      }),
      now,
    ),
    null,
  );
  assert.equal(
    qualifyProduct(
      source(),
      raw({ title: "価格改定のお知らせ", summary: "", categories: ["お知らせ"] }),
      now,
    ),
    null,
  );
  assert.equal(
    qualifyProduct(
      source(),
      raw({ title: "「ノガテーブル」発売日決定のお知らせ", summary: "" }),
      now,
    ),
    null,
  );
  assert.equal(
    qualifyProduct(
      source(),
      raw({
        title: "新商品の発売時期変更に関するお詫びとお知らせ",
        summary: "",
        dateText: "2026-09-18",
      }),
      now,
    ),
    null,
  );
  assert.equal(
    qualifyProduct(
      source({ kind: "home-center", brand: "ワークマン", id: "workman" }),
      raw({
        title: "高機能インナーの新製品が登場",
        summary: "作業服の新作です。",
        dateText: "2026-09-28",
      }),
      now,
    ),
    null,
  );

  const homeCenterGear = qualifyProduct(
    source({ kind: "home-center", brand: "カインズ", id: "cainz" }),
    raw({
      title: "オリジナルソロテントを9月20日に新発売",
      summary: "ホームセンターのキャンプギアです。",
      dateText: "2026-09-20",
      categories: ["商品情報"],
    }),
    now,
  );
  assert.equal(homeCenterGear?.brand, "カインズ");
  assert.equal(homeCenterGear?.kind, "home-center");
});

test("ブランドを散らして最大5件にし、投稿済みURLは除く", () => {
  const products = ["A", "B", "C"].flatMap((brand, brandIndex) =>
    [1, 2, 3].map((n) =>
      product({
        brand,
        title: `${brand}-${n}`,
        url: `https://example.com/${brand}/${n}`,
        sortTime: new Date(`2026-09-${20 + brandIndex}T00:00:00+09:00`).getTime() - n,
      }),
    ),
  );

  const selected = selectProducts(products, new Set());
  assert.equal(selected.length, 5);
  assert.equal(new Set(selected.map((item) => item.brand)).size, 3);

  const posted = selectProducts(
    products,
    new Set(products.map((item) => item.url)),
  );
  assert.deepEqual(posted, []);
});

test("記事本文に参照URLを残し、外部テキストはエスケープする", () => {
  const draft = buildGearPost(
    [
      product({
        title: `<script>alert("x")</script>`,
        url: "https://example.com/gear",
        summary: "A & B",
      }),
    ],
    now,
  );

  assert.match(draft.title, /今週の新キャンプギア/);
  assert.match(draft.title, /9月29日の新商品1点/);
  assert.match(draft.content, /href="https:\/\/example.com\/gear"/);
  assert.match(draft.content, /参照URL: https:\/\/example.com\/gear/);
  assert.doesNotMatch(draft.content, /<script>/);
  assert.match(draft.content, /A &amp; B/);
  // 商品写真は無く、ハスミのアイコンだけが入る。
  assert.equal((draft.content.match(/<img /g) ?? []).length, 1);
  assert.match(draft.content, /hasumi-icon-smile\.png/);

  const withPhoto = buildGearPost(
    [
      product({
        imageUrl: "https://example.com/shelter.jpg",
      }),
    ],
    now,
  );
  // 公式写真1枚＋ハスミのアイコン1枚。
  assert.equal((withPhoto.content.match(/<img /g) ?? []).length, 2);
  assert.match(
    withPhoto.content,
    /<figure><img src="https:\/\/example.com\/shelter.jpg" alt="スノーピークのシェルター"><figcaption>画像は公式サイトより<\/figcaption><\/figure>/,
  );
  assert.match(withPhoto.content, /^<p>.{40,120}<\/p>/);
  assert.doesNotMatch(withPhoto.content, /<p>画像は公式サイトより<\/p>/);
});

test("公式画像はmicroCMSへ置き、失敗した画像はキャプションごと省く", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const sniffed = sniffImage(png, "https://example.com/files/shelter%20photo.png");
  assert.equal(sniffed?.mime, "image/png");
  assert.equal(sniffed?.filename, "shelter-photo.png");
  assert.equal(sniffImage(Buffer.from("not-an-image"), "https://example.com/a.jpg"), null);

  const html = [
    officialImageMarkup("https://example.com/shelter.jpg?w=1&h=2", "スノーピークのシェルター"),
    officialImageMarkup(
      "https://images.microcms-assets.io/assets/service/kept.jpg",
      "掲載済み",
    ),
    officialImageMarkup("https://example.com/missing.jpg", "取得できない写真"),
  ].join("");

  const downloaded: string[] = [];
  const hosted = await hostOfficialImages(html, {
    download: async (url) => {
      downloaded.push(url);
      if (url.includes("missing")) {
        throw new Error("404");
      }
      return {
        bytes: png,
        mime: "image/png",
        filename: "shelter.jpg",
      };
    },
    upload: async () =>
      "https://images.microcms-assets.io/assets/service/shelter.jpg",
  });

  assert.match(
    hosted,
    /<figure><img src="https:\/\/images\.microcms-assets\.io\/assets\/service\/shelter\.jpg" alt="スノーピークのシェルター"><figcaption>画像は公式サイトより<\/figcaption><\/figure>/,
  );
  assert.match(hosted, /assets\/service\/kept\.jpg/);
  assert.equal((hosted.match(/<img /g) ?? []).length, 2);
  assert.doesNotMatch(hosted, /missing\.jpg/);
  assert.doesNotMatch(hosted, /<p>画像は公式サイトより<\/p>/);
  assert.deepEqual(downloaded, [
    "https://example.com/shelter.jpg?w=1&h=2",
    "https://example.com/missing.jpg",
  ]);

  await assert.rejects(
    () =>
      hostOfficialImages(officialImageMarkup("https://example.com/a.jpg", "写真"), {
        download: async () => ({
          bytes: png,
          mime: "image/png",
          filename: "a.png",
        }),
        upload: async () => {
          throw new MediaPermissionError("権限がありません。");
        },
      }),
    MediaPermissionError,
  );
});

test("週次投稿はキャンプカテゴリーとアイキャッチを付けて保存する", () => {
  const eyecatch =
    "https://images.microcms-assets.io/assets/service/yurutto-weekly-eyecatch.jpg";
  const payload = buildCampingGearPayload(
    { title: "今週のギア", content: "<p>本文</p>" },
    "t39sasn8v",
    eyecatch,
  );

  assert.equal(payload.category, "t39sasn8v");
  assert.equal(payload.title, "今週のギア");
  assert.equal(payload.eyecatch, eyecatch);
  assert.match(payload.content, /本文/);
});

test("週次アイキャッチのタイトルは今週のキャンプギアと日付", () => {
  const date = new Date("2026-10-12T00:00:00+09:00");
  assert.equal(weeklyEyecatchTitle(date), "今週のキャンプギア　10月12日");
  assert.equal(
    weeklyEyecatchFilename(date),
    "yurutto-weekly-eyecatch-20261012.jpg",
  );
});

test("週次アイキャッチの背景は週替わりで5種を一巡する", () => {
  assert.equal(WEEKLY_EYECATCH_BACKGROUNDS.length, 5);
  // 2026-10-12は月曜日。以後の月曜日で指数が1つずつ進み、5週で一巡する。
  const mondays = [
    "2026-10-12",
    "2026-10-19",
    "2026-10-26",
    "2026-11-02",
    "2026-11-09",
    "2026-11-16",
  ].map((day) => new Date(`${day}T09:00:00+09:00`));
  const indexes = mondays.map((date) => weeklyEyecatchPatternIndex(date));
  assert.equal(new Set(indexes.slice(0, 5)).size, 5);
  assert.equal(indexes[5], indexes[0]);
  // 同じ週内（月曜と日曜）では同じパターンになる。
  const monday = new Date("2026-10-12T09:00:00+09:00");
  const sunday = new Date("2026-10-18T09:00:00+09:00");
  assert.equal(weeklyEyecatchPatternIndex(monday), weeklyEyecatchPatternIndex(sunday));
});

test("週次アイキャッチは同名のメディアを再利用し、無ければアップロードする", async () => {
  const hosted =
    "https://images.microcms-assets.io/assets/service/yurutto-weekly-eyecatch-20261012.jpg";
  const file = {
    bytes: new Uint8Array([1]),
    mime: "image/jpeg",
    filename: weeklyEyecatchFilename(new Date("2026-10-12T00:00:00+09:00")),
  };

  assert.equal(mediaUrlMatchesFilename(hosted, file.filename), true);
  assert.equal(
    mediaUrlMatchesFilename(
      "https://images.microcms-assets.io/assets/service/other.jpg",
      file.filename,
    ),
    false,
  );
  assert.deepEqual(
    extractMediaUrls({
      media: [{ url: hosted }],
      contents: [{ url: "https://images.microcms-assets.io/assets/service/other.jpg" }],
    }),
    [hosted, "https://images.microcms-assets.io/assets/service/other.jpg"],
  );

  const reused = await resolveWeeklyEyecatchUrl({
    read: () => file,
    listUrls: async () => [
      "https://example.com/yurutto-weekly-eyecatch.jpg",
      hosted,
    ],
    upload: async () => {
      throw new Error("アップロードしない");
    },
  });
  assert.equal(reused, hosted);

  let uploaded = "";
  const created = await resolveWeeklyEyecatchUrl({
    read: () => file,
    listUrls: async () => {
      throw new Error("一覧に失敗");
    },
    upload: async (image) => {
      uploaded = image.filename;
      return hosted;
    },
  });
  assert.equal(uploaded, file.filename);
  assert.equal(created, hosted);

  await assert.rejects(
    () =>
      resolveWeeklyEyecatchUrl({
        read: () => file,
        listUrls: async () => [],
        upload: async () => "https://example.com/a.jpg",
      }),
    /画像URLを取得できませんでした/,
  );

  const pages = [
    {
      urls: Array.from({ length: 100 }, (_, index) => `https://images.microcms-assets.io/a/${index}.jpg`),
      totalCount: 101,
    },
    { urls: [hosted], totalCount: 101 },
  ];
  const listed = await listMicrocmsMediaUrls(async () => pages.shift() ?? { urls: [], totalCount: 0 });
  assert.equal(listed.at(-1), hosted);
  assert.equal(new Set(listed).size, listed.length);
});

test("週次アイキャッチは日付入りの5MB未満のJPEGになる", async () => {
  const date = new Date("2026-10-12T00:00:00+09:00");
  const file = await renderWeeklyEyecatch(date);
  assert.equal(file.filename, "yurutto-weekly-eyecatch-20261012.jpg");
  assert.equal(file.mime, "image/jpeg");
  assert.ok(file.bytes.byteLength < 5 * 1024 * 1024);
  assert.ok(sniffImage(file.bytes, `https://example.com/${file.filename}`));
});

test("見出しの商品名がある写真を1枚選び、複数商品なら最初の紹介を使う", () => {
  const named = pickFeaturedImage(
    `
      <meta property="og:title" content="新作テーブル「マジカルテーブル」が登場">
      <meta property="og:image" content="https://www.dod.camp/file/table.jpg">
      <img src="https://www.dod.camp/file/sidebar-banner.jpg" alt="別企画">
      <h1>新作テーブル「マジカルテーブル」が登場</h1>
      <img src="https://www.dod.camp/file/table.jpg" alt="マジカルテーブル">
      <img src="https://www.dod.camp/file/parts.jpg">
    `,
    "https://www.dod.camp/news/release/1",
    "新作テーブル「マジカルテーブル」が登場",
  );
  assert.equal(named.imageUrl, "https://www.dod.camp/file/table.jpg");

  const lineup = pickFeaturedImage(
    `
      <meta property="og:image" content="https://www.logos.ne.jp/assets/img/brand-site/common/ogp.png">
      <h2>【9月24日発売】2027モデル製品をリリース！</h2>
      <img src="data:image/jpeg;base64,AAAA" data-filename="27E4web_w1440h640b.jpg">
      <p>ピクニックにぴったりなスヌーピーから、スモーカーまで。</p>
      <img src="data:image/jpeg;base64,BBBB" data-filename="SNOOPY.jpg">
      <a href="https://www.logos.ne.jp/special/199">CAMP with SNOOPYシリーズ</a>
      <img src="https://www.logos.ne.jp/storage/ec/products/smoker.jpg" data-filename="スモーク.jpg">
      <a href="https://www.logos.ne.jp/products/info/11910">ちょっとスモークするCANCAN</a>
      <p>上記以外にも新製品多数</p>
    `,
    "https://www.logos.ne.jp/news/1679",
    "【9月24日発売】2027モデル製品をリリース！",
  );
  assert.equal(
    lineup.imageUrl,
    "https://www.logos.ne.jp/storage/ec/products/smoker.jpg",
  );
  assert.equal(
    lineup.productPageUrl,
    "https://www.logos.ne.jp/products/info/11910",
  );
});

test("公式ページの一覧とRSSから商品候補を読む", () => {
  const rss = parseRssItems(`
    <rss><channel>
      <item>
        <title><![CDATA[軽量テーブルを新発売]]></title>
        <link>https://www.dod.camp/news/release/1/</link>
        <pubDate>Thu, 17 Sep 2026 03:24:34 +0000</pubDate>
        <description><![CDATA[重さ約1.9kgのテーブル&#8230;]]></description>
        <category><![CDATA[プレスリリース]]></category>
      </item>
    </channel></rss>
  `);
  assert.equal(rss[0]?.title, "軽量テーブルを新発売");
  assert.equal(rss[0]?.summary?.includes("…"), true);

  const logos = parseLogosNews(
    `<article><a href="https://www.logos.ne.jp/news/1679"><p class="cat">製品情報</p><h2>【9月24日（木）発売】2027モデル</h2><time>2026.09.10</time></a></article>`,
    "https://www.logos.ne.jp/news-list",
  );
  assert.equal(logos[0]?.dateText, "2026.09.10");

  const captain = parseCaptainStagNews(
    `<a href="/"><span>ホーム</span></a><ul class="news_entry_list"><li><a href="https://www.captainstag.net/news/012721.html"><span class="ico_cate">商品情報</span><span class="news_pic"><img src="https://www.captainstag.net/news/stove.jpg"></span><span class="news_date">2026.10.07</span><span class="news_title">石油ストーブに50周年記念モデル登場</span></a></li></ul>`,
    "https://www.captainstag.net/news/",
  );
  assert.equal(captain[0]?.categories?.[0], "商品情報");
  assert.equal(captain[0]?.url, "https://www.captainstag.net/news/012721.html");
  assert.equal(captain[0]?.title, "石油ストーブに50周年記念モデル登場");

  const coleman = parseColemanNews(
    `<span class="date-cate date-cate--green">お知らせ</span><span class="date-txt">2026/9/24</span><div class="news-list-ttl"><a href="20260924">価格改定のお知らせ</a></div>`,
    "https://www.coleman.co.jp/news/",
  );
  assert.equal(coleman[0]?.url, "https://www.coleman.co.jp/news/20260924");

  const campal = parseCampalNews(
    `<li><a href="/news/2026/09/post-70.html"><p class="date">2026.09.10</p><h2>新テントを<br>発売</h2><p>ソロ向けです。</p></a></li>`,
    "https://www.campal.co.jp/news/",
  );
  assert.equal(campal[0]?.title, "新テントを 発売");
  assert.equal(campal[0]?.url, "https://www.campal.co.jp/news/2026/09/post-70.html");

  const cainz = parseCainzNews(
    `<a class="m-newsList__item--block" href="https://www.cainz.co.jp/news/1/"><div class="m-newsList__item--content js-text-length">オリジナルチェアを新発売</div><div class="m-newsList__item--date">2026.09.20</div><span>商品情報</span></a>`,
    "https://www.cainz.co.jp/news/",
  );
  assert.equal(cainz[0]?.title, "オリジナルチェアを新発売");

  const dcm = parseDcmNews(
    `<li class="mod-newsList-item"><span class="mod-newsList-item-day rt_cf_n_date">2026.09.20</span><span class="rt_cf_n_category_name_ja">商品情報</span><a href="/news/products/1.html"><span class="rt_cf_n_title">DCMブランドのキャンプテーブルを新発売</span></a></li>`,
    "https://www.dcm-hc.co.jp/news/",
  );
  assert.equal(
    dcm[0]?.url,
    "https://www.dcm-hc.co.jp/news/products/1.html",
  );
});

function amazonPick(rank: number): AmazonPick {
  return {
    rank,
    asin: `B00EXAMPLE${rank}`,
    title: `キャンプチェア ${rank}`,
    url: `https://www.amazon.co.jp/dp/B00EXAMPLE${rank}?tag=erogemusou-22`,
    images: [
      `https://m.media-amazon.com/images/I/61IMAGE${rank}A._AC_SL1500_.jpg`,
      `https://m.media-amazon.com/images/I/61IMAGE${rank}B._AC_SL1500_.jpg`,
      `https://m.media-amazon.com/images/I/61IMAGE${rank}C._AC_SL1500_.jpg`,
    ],
    summary: "あ".repeat(220),
    ratingText: "5つ星のうち4.4（120件）",
  };
}

test("新商品がなければAmazon売上TOP5をアフィリエイト付きで投稿する", async () => {
  const picks = [1, 2, 3, 4, 5].map(amazonPick);
  let published = 0;
  const posted = await runWeeklyCampingGearPost({
    now,
    sources: [
      source({
        parse: () => [raw({ title: "価格改定のお知らせ", summary: "" })],
      }),
    ],
    fetchText: async () => "<html></html>",
    loadAmazonBestsellers: async () => picks,
    publish: async (draft) => {
      published += 1;
      assert.match(draft.title, /Amazon売上TOP5/);
      assert.match(draft.content, /tag=erogemusou-22/);
      assert.doesNotMatch(draft.content, /参照URL:/);
      const links = [...draft.content.matchAll(/<a\b[^>]*>/g)];
      assert.equal(links.length, picks.length);
      for (const [link] of links) {
        assert.match(link, /target="_blank"/);
        assert.match(link, /rel="noopener noreferrer sponsored"/);
        assert.match(link, /class="amazon-button"/);
      }
      assert.equal(
        (draft.content.match(/>Amazonで見る<\/a>/g) ?? []).length,
        picks.length,
      );
      assert.doesNotMatch(
        draft.content,
        /直近2週間の新商品が見つからなかったため|Amazonアソシエイトの紹介リンク|紹介料を受け取ることがあります/,
      );
      assert.equal((draft.content.match(/<img /g) ?? []).length, 20);
      assert.match(draft.content, /画像引用: Amazon.co.jp/);
      for (const pick of picks) {
        assert.ok(pick.summary.length >= 200 && pick.summary.length <= 300);
        assert.match(draft.content, new RegExp(pick.summary));
      }
      return { id: "amazon-1" };
    },
  });

  assert.equal(posted.reason, "posted");
  assert.equal(posted.contentId, "amazon-1");
  assert.equal(published, 1);

  const skipped = await runWeeklyCampingGearPost({
    now,
    sources: [
      source({
        parse: () => [raw({ title: "価格改定のお知らせ", summary: "" })],
      }),
    ],
    fetchText: async () => "<html></html>",
    loadAmazonBestsellers: async () => [],
    publish: async () => {
      published += 1;
      return { id: "unused" };
    },
  });
  assert.equal(skipped.reason, "amazon_bestsellers_unavailable");
  assert.equal(published, 1);
});

test("該当する新商品があれば5件まで公開する", async () => {
  const shelter = source({
    parse: () => [raw()],
  });
  let published = 0;
  const posted = await runWeeklyCampingGearPost({
    now,
    sources: [shelter],
    fetchText: async (url) => {
      if (url.includes("shelter")) {
        return `
          <meta property="og:title" content="エアーフレームシェルター「エアロシェル」を新発売">
          <meta property="og:image" content="https://example.com/aero.jpg">
          <h1>エアーフレームシェルター「エアロシェル」を新発売</h1>
        `;
      }
      return "<html></html>";
    },
    loadPostedUrls: async () => new Set<string>(),
    publish: async (draft, postedAt) => {
      published += 1;
      assert.equal(postedAt.toISOString(), now.toISOString());
      assert.equal(weeklyEyecatchTitle(postedAt), "今週のキャンプギア　9月29日");
      assert.match(draft.content, /example.com\/products\/shelter/);
      // 公式写真1枚＋ハスミのアイコン1枚。
      assert.equal((draft.content.match(/<img /g) ?? []).length, 2);
      assert.match(
        draft.content,
        /<figcaption>画像は公式サイトより<\/figcaption>/,
      );
      assert.match(draft.content, /alt="[^"]*エアーフレームシェルター/);
      assert.doesNotMatch(draft.content, /alt="[^"]*画像は公式サイトより/);
      assert.match(draft.content, /src="https:\/\/example.com\/aero.jpg"/);
      return { id: "post-1" };
    },
  });
  assert.equal(posted.reason, "posted");
  assert.equal(posted.contentId, "post-1");
  assert.equal(published, 1);

  const urls = extractPostedGearUrls(buildGearPost(posted.products.map((item) => product({
    title: item.title,
    url: item.url,
    brand: item.brand,
    kind: item.kind,
    releaseDate: item.releaseDate,
    publishedAt: item.publishedAt,
  })), now).content);
  assert.ok(urls.includes("https://example.com/products/shelter"));
});

test("情報源が全滅した週は投稿しない", async () => {
  const result = await runWeeklyCampingGearPost({
    now,
    sources: [source(), source({ id: "dod", listUrl: "https://example.com/dod" })],
    fetchText: async () => {
      throw new Error("timeout");
    },
    publish: async () => {
      throw new Error("should not publish");
    },
  });

  assert.equal(result.reason, "all_sources_failed");
  assert.deepEqual(
    result.sourceErrors.map((error) => error.sourceId),
    ["snow-peak", "dod"],
  );
});

test("ドライランは本文を返し、microCMSへは書かない", async () => {
  const result = await runWeeklyCampingGearPost({
    now,
    dryRun: true,
    sources: [source({ parse: () => [raw()] })],
    fetchText: async () => "<html></html>",
    publish: async () => {
      throw new Error("should not publish");
    },
  });

  assert.equal(result.reason, "dry_run");
  assert.equal(result.posted, false);
  assert.match(result.content ?? "", /シェルター/);
});

test("Amazonのランキング、画像、レビュー要約を商品ページから読む", () => {
  const list = `
    <div id="gridItemRoot"><div data-asin="B0BGRVM9FV"><span class="zg-bdg-text">#1</span>
      <div class="_cDEzb_p13n-sc-css-line-clamp-3_g3dy1">撥水リュックカバー</div></div></div>
    <div id="gridItemRoot"><div data-asin="B000000002"><span class="zg-bdg-text">#2</span>
      <img alt="ロゴス(LOGOS) 保冷剤"></div></div>
  `;
  const ranked = parseBestsellerItems(list);
  assert.deepEqual(
    ranked.map((item) => item.asin),
    ["B0BGRVM9FV", "B000000002"],
  );
  assert.equal(ranked[1]?.title, "ロゴス(LOGOS) 保冷剤");

  const productHtml = `
    <span id="productTitle">撥水リュックカバー</span>
    <span id="acrPopover" title="5つ星のうち4.4"></span>
    <span id="acrCustomerReviewText">(764)</span>
    'colorImages': { 'initial': A.$.parseJSON('[{"hiRes":"https://m.media-amazon.com/images/I/61AYuQOpwbL._AC_SL1500_.jpg"},{"hiRes":"https://m.media-amazon.com/images/I/71YWp9sQUSL._AC_SL1500_.jpg"},{"hiRes":"https://m.media-amazon.com/images/I/61AYuQOpwbL._AC_SL1500_.jpg"},{"hiRes":"https://m.media-amazon.com/images/I/818-ErxmOBL._AC_SL1500_.jpg"}]') }
    <span data-testid="aspect-summary">お客様はこの製品の防水性を高く評価しています。しっかり防水してくれるため、ぬれず、リュックの中へ雨水の侵入がなく威力抜群だと感じています。また、撥水性も抜群で、自転車通勤や雨の日に安心できると好評です。</span>
    <span data-testid="aspect-summary">お客様はこの製品の携帯性を高く評価しています。軽量で持ち運びが便利だと感じており、通勤や通学時に重宝していると報告されています。雨粒を振り払えばカバンへしまえる点も好評です。自転車通学にも使えるという声があります。</span>
  `;
  const images = parseProductImages(productHtml);
  assert.deepEqual(images, [
    "https://m.media-amazon.com/images/I/61AYuQOpwbL._AC_SL1500_.jpg",
    "https://m.media-amazon.com/images/I/71YWp9sQUSL._AC_SL1500_.jpg",
    "https://m.media-amazon.com/images/I/818-ErxmOBL._AC_SL1500_.jpg",
  ]);

  const aspects = parseAspectSummaries(productHtml);
  const summary = summarizeReviews(aspects);
  assert.ok(summary);
  assert.ok(summary.length >= 200 && summary.length <= 300);

  const pick = readAmazonProduct(ranked[0], productHtml, "erogemusou-22");
  assert.equal(pick?.url, "https://www.amazon.co.jp/dp/B0BGRVM9FV?tag=erogemusou-22");
  assert.equal(pick?.images.length, 3);
  assert.equal(pick?.ratingText, "5つ星のうち4.4（764件）");

  const draft = buildAmazonBestsellersPost(
    [1, 2, 3, 4, 5].map(amazonPick),
    now,
  );
  // 商品画像15枚＋ハスミのアイコン5枚。
  assert.equal((draft.content.match(/<img /g) ?? []).length, 20);
});

test("同じ日のAmazon紹介は二重投稿しない", async () => {
  const draft = buildAmazonBestsellersPost([1, 2, 3, 4, 5].map(amazonPick), now);
  let published = 0;
  const result = await runWeeklyCampingGearPost({
    now,
    sources: [source({ parse: () => [] })],
    fetchText: async () => "<html></html>",
    loadPostedHistory: async () => ({ urls: new Set(), titles: [draft.title] }),
    loadAmazonBestsellers: async () => [1, 2, 3, 4, 5].map(amazonPick),
    publish: async () => {
      published += 1;
      return { id: "dup" };
    },
  });
  assert.equal(result.reason, "already_posted");
  assert.equal(published, 0);
});

test("ハスミのひとことはカテゴリと特徴を拾い、体験は作らない", () => {
  const tent = buildHasumiComment({
    title: "ワンタッチテント アルファ",
    summary: "ワンタッチで設営できてコンパクトに収納できるテントです。",
    index: 0,
  });
  assert.match(tent, /テント|設営/);
  assert.match(tent, /簡単そう|コンパクト/);
  assert.ok(tent.length >= 80 && tent.length <= 220);

  // サンシェードを含むテントも車中泊ではなくテントとして拾い、文が途中で切れない。
  const shadeTent = buildHasumiComment({
    title: "ワンタッチテント サンシェードフルクローズ",
    summary: "ワンタッチで設営できてコンパクトに収納できるテントです。",
    index: 0,
  });
  assert.match(shadeTent, /デイキャンプ|サイト/);
  assert.ok(shadeTent.length >= 100);
  assert.doesNotMatch(tent, /使ってみたら|使ったところ|実際に使/);

  const lantern = buildHasumiComment({
    title: "LEDランタン ルーメン",
    summary: "USB充電式で明るさ調整ができるランタンです。",
    index: 1,
  });
  assert.match(lantern, /明かり|充電/);

  const unknown = buildHasumiComment({
    title: "謎の新商品",
    summary: "詳細は近日公開です。",
    index: 2,
  });
  assert.ok(unknown.length >= 80);
});

test("食品・飲料の判定はお酒、飲み物、食べ物を分ける", () => {
  assert.equal(
    hasumiDrinkKind({
      title: "岩の原葡萄園コラボ 50周年記念ワインを発売",
      summary: "自社畑で栽培されたマスカット・ベーリーAを100％使用した赤ワインです。",
    }),
    "alcohol",
  );
  assert.equal(
    hasumiDrinkKind({
      title: "新潟4酒蔵とコラボした100mlパウチ日本酒を発売",
      summary: "地元新潟県内の4つの酒蔵とコラボレーションした日本酒です。",
    }),
    "alcohol",
  );
  // 度数表記だけでもお酒と判定する。
  assert.equal(
    hasumiDrinkKind({
      title: "クラフトドリンクを新発売",
      summary: "アルコール分5%の爽やかな味わいです。",
    }),
    "alcohol",
  );
  assert.equal(
    hasumiDrinkKind({
      title: "ドリップコーヒーを新発売",
      summary: "焙煎したての豆の香りが楽しめるコーヒーです。",
    }),
    "drink",
  );
  // 甘酒はノンアルコールの飲み物として扱う。
  assert.equal(
    hasumiDrinkKind({
      title: "米麹の甘酒を新発売",
      summary: "米麹だけで作った甘酒です。砂糖は使っていません。",
    }),
    "drink",
  );
  assert.equal(
    hasumiDrinkKind({
      title: "レトルトカレーを新発売",
      summary: "温めるだけで食べられるレトルトカレーです。",
    }),
    "food",
  );
  assert.equal(
    hasumiDrinkKind({
      title: "ワンタッチテント アルファ",
      summary: "ワンタッチで設営できるテントです。",
    }),
    null,
  );
});

test("お酒のハスミコメントは飲んでみたい願望と飲酒運転NGを添える", () => {
  const wine = {
    title: "岩の原葡萄園コラボ 50周年記念ワインを発売",
    summary:
      "自社畑で栽培されたマスカット・ベーリーAを100％使用し、29か月の樽熟成を経て仕上げた、深みのあるフルボディの赤ワインです。",
    index: 0,
  };
  const wineComment = buildHasumiComment(wine);
  assert.match(wineComment, /飲んでみた|飲みたく/);
  assert.match(wineComment, /飲酒運転は(絶対)?(に)?ダメ/);
  assert.equal(isHasumiCommentOpeningGrounded(wineComment, wine), true);
  // 飲んだ体験は作らない。
  assert.doesNotMatch(wineComment, /飲んだ|飲んでみたら|飲んでみたところ/);

  const sake = {
    title: "新潟4酒蔵とコラボした100mlパウチ日本酒を発売",
    summary:
      "地元新潟県内の4つの酒蔵とコラボレーション。「福顔」「麒麟山」「津南」「北雪」の日本酒を、アウトドアにも持ち運びやすい100mlパウチで発売します。",
    index: 4,
  };
  const sakeComment = buildHasumiComment(sake);
  assert.match(sakeComment, /飲んでみた|飲みたく/);
  assert.match(sakeComment, /飲酒運転は(絶対)?(に)?ダメ/);
  assert.equal(isHasumiCommentOpeningGrounded(sakeComment, sake), true);
});

test("ノンアルコール飲料と食べ物は試してみたい願望だけを使い、飲酒運転には触れない", () => {
  const coffee = buildHasumiComment({
    title: "ドリップコーヒーを新発売",
    summary: "焙煎したての豆の香りが楽しめるドリップコーヒーです。深煎りのコクとすっきりした後味が特徴です。",
    index: 0,
  });
  assert.match(coffee, /飲んでみた|飲みたく/);
  assert.doesNotMatch(coffee, /飲酒運転/);

  const curry = buildHasumiComment({
    title: "レトルトカレーを新発売",
    summary: "温めるだけで食べられるレトルトカレーです。スパイスの香りと野菜の旨みが特徴です。",
    index: 1,
  });
  assert.match(curry, /食べてみた|食べたく/);
  assert.doesNotMatch(curry, /飲酒運転/);

  const tent = buildHasumiComment({
    title: "ワンタッチテント アルファ",
    summary: "ワンタッチで設営できてコンパクトに収納できるテントです。",
    index: 0,
  });
  assert.doesNotMatch(tent, /飲んでみた|食べてみた|飲酒運転/);
});

test("食品・飲料のハスミコメントには店頭・実物・サイズ確認の締めを入れない", () => {
  const forbidden = /店頭|実物を見|サイズを[^。！？]*(?:確認|見|チェック)|サイズ[^。！？]*確認/;
  const products = [
    {
      title: "岩の原葡萄園コラボ 50周年記念ワインを発売",
      summary:
        "自社畑で栽培されたマスカット・ベーリーAを100％使用し、29か月の樽熟成を経て仕上げた、深みのあるフルボディの赤ワインです。",
    },
    {
      title: "新潟4酒蔵とコラボした100mlパウチ日本酒を発売",
      summary:
        "地元新潟県内の4つの酒蔵とコラボレーション。「福顔」「麒麟山」「津南」「北雪」の日本酒を、アウトドアにも持ち運びやすい100mlパウチで発売します。",
    },
    {
      title: "ドリップコーヒーを新発売",
      summary: "焙煎したての豆の香りが楽しめるドリップコーヒーです。深煎りのコクとすっきりした後味が特徴です。",
    },
    {
      title: "レトルトカレーを新発売",
      summary: "温めるだけで食べられるレトルトカレーです。スパイスの香りと野菜の旨みが特徴です。",
    },
  ];
  // 締めの候補はシードで変わるため、複数インデックスで確かめる。
  for (const product of products) {
    for (let index = 0; index < 10; index += 1) {
      const comment = buildHasumiComment({ ...product, index });
      assert.doesNotMatch(comment, forbidden, `${product.title} #${index}: ${comment}`);
      assert.equal(hasFoodDrinkForbiddenClosing(comment), false);
      assert.equal(isHasumiCommentClosingAllowed(comment, product), true);
    }
  }
});

test("食品・飲料のハスミコメントはギア向け表現を使わず、飲む・食べる締めになる", () => {
  const gearPhrases = /使う場面|使う前に|使ってみたい|使い方|検討したい|道具|サイズと重さ/;
  const products = [
    {
      title: "岩の原葡萄園コラボ 50周年記念ワインを発売",
      summary:
        "自社畑で栽培されたマスカット・ベーリーAを100％使用し、29か月の樽熟成を経て仕上げた、深みのあるフルボディの赤ワインです。",
    },
    {
      title: "新潟4酒蔵とコラボした100mlパウチ日本酒を発売",
      summary:
        "地元新潟県内の4つの酒蔵とコラボレーション。「福顔」「麒麟山」「津南」「北雪」の日本酒を、アウトドアにも持ち運びやすい100mlパウチで発売します。",
    },
    {
      title: "ドリップコーヒーを新発売",
      summary: "焙煎したての豆の香りが楽しめるドリップコーヒーです。深煎りのコクとすっきりした後味が特徴です。",
    },
    {
      title: "レトルトカレーを新発売",
      summary: "温めるだけで食べられるレトルトカレーです。スパイスの香りと野菜の旨みが特徴です。",
    },
  ];
  for (const product of products) {
    for (let index = 0; index < 10; index += 1) {
      const comment = buildHasumiComment({ ...product, index });
      assert.doesNotMatch(comment, gearPhrases, `${product.title} #${index}: ${comment}`);
      assert.equal(hasFoodDrinkGearPhrase(comment), false);
      assert.equal(isHasumiCommentClosingAllowed(comment, product), true);
    }
  }
  // 締めは飲む・食べる行為に合った自然な言い回しで終わる。
  const wineComment = buildHasumiComment({ ...products[0], index: 0 });
  assert.match(wineComment, /飲んでみようかな？$|飲んでみたいな。$/);
  const sakeComment = buildHasumiComment({ ...products[1], index: 4 });
  assert.match(sakeComment, /飲んでみようかな？$|飲んでみたいな。$/);
  const curryComment = buildHasumiComment({ ...products[3], index: 1 });
  assert.match(curryComment, /食べてみようかな？$|食べてみたいな。$/);
  // ギアの商品では従来どおりギア向けの締めも使われる。
  const tentComment = buildHasumiComment({
    title: "ワンタッチテント アルファ",
    summary: "ワンタッチで設営できてコンパクトに収納できるテントです。",
    index: 0,
  });
  assert.match(tentComment, /試してみたい|使いたい|練習したい/);
});

test("締めのゲートは食品・飲料だけを対象にし、他カテゴリには適用しない", () => {
  const wine = {
    title: "岩の原葡萄園コラボ 50周年記念ワインを発売",
    summary: "自社畑で栽培されたマスカット・ベーリーAを100％使用した赤ワインです。",
  };
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。まずは店頭で実物を見てみたいな。",
      wine,
    ),
    false,
  );
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。使う前に、サイズと使い方をもう一回確認しておこうっと。",
      wine,
    ),
    false,
  );
  // ギア向けの定型表現（使う場面・検討したい）も食品・飲料では不可。
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。次のキャンプで使う場面を想像しながら、じっくり検討したい。",
      wine,
    ),
    false,
  );
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。こういう道具が増えると楽しいよね。",
      wine,
    ),
    false,
  );
  // 飲む行為に合った自然な締めは可。
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。次のキャンプで私も飲んでみようかな？",
      wine,
    ),
    true,
  );
  // テントなど他カテゴリでは、店頭で実物を見る締めも従来どおり許される。
  const tent = {
    title: "ワンタッチテント アルファ",
    summary: "ワンタッチで設営できてコンパクトに収納できるテントです。",
  };
  assert.equal(
    isHasumiCommentClosingAllowed(
      "気になるなぁ。まずは店頭で実物を見てみたいな。",
      tent,
    ),
    true,
  );
});

test("発表文の引用は約200文字に整い、発表ページからも補える", () => {
  const long = Array.from(
    { length: 12 },
    (_, index) => `特徴その${index + 1}として細部まで工夫を凝らした作りになっています`,
  ).join("。") + "。";
  const clipped = clipAnnouncementSummary(long);
  assert.ok(clipped.length >= 150 && clipped.length <= 240, `長さ: ${clipped.length}`);
  assert.ok(clipped.endsWith("。"));

  const short = clipAnnouncementSummary("短い発表文です。このまま載せます。");
  assert.equal(short, "短い発表文です。このまま載せます。");

  const fromMeta = extractAnnouncementSummary(
    `<meta property="og:description" content="${"ページの説明文です。".repeat(10)}">`,
  );
  assert.ok(fromMeta.length >= 60);

  const fromParagraphs = extractAnnouncementSummary(
    `<p>メニュー</p><p>${"本文の段落から拾う説明文です。".repeat(6)}</p>`,
  );
  assert.ok(fromParagraphs.includes("本文の段落"));
});

test("挨拶文や途中で切れた要約は使えない扱いにし、定型文を除いて整える", () => {
  assert.equal(
    isUsableSummary(
      "平素は、ユニフレーム製品をご愛顧いただき誠にありがとうございます。新商品の発売日決定につきまして、下記の通りご案内いたします。",
    ),
    false,
  );
  assert.equal(
    isUsableSummary("ビーズ株式会社が展開するブランドは、火回りカテゴリーの待望の新作として、卓上で本格的な調理が楽"),
    false,
  );
  assert.equal(
    isUsableSummary(
      "全方向から炎を楽しめる薪ストーブです。本体はステンレス製で重量は約12kg、大きな薪もそのまま入ります。冬キャンプの暖房と調理を1台でまかなえます。",
    ),
    true,
  );
  const cleaned = cleanAnnouncementText(
    "平素はご愛顧いただき誠にありがとうございます。新しいテントが登場しました。詳しくは https://example.com/news/1 をご覧ください。The post 新商品 appeared first on Example.",
  );
  assert.doesNotMatch(cleaned, /平素は|https?:|The post/);
  assert.match(cleaned, /新しいテントが登場しました/);
});

test("引用ゲートは他商品の混入・切断・見出し繰り返しを却下する", () => {
  const own = { brand: "DOD", title: "チェア「スゴイッス」を新発売" };
  const other = {
    brand: "DOD",
    title: "ピンバッジ「ギアピンバッジセット」を新発売",
  };
  const clean =
    "スゴイッスは4段階の高さ調整ができるアウトドアチェアです。火の粉に強いコットン生地を使っていて、薄型に収納できます。使う場面に合わせて姿勢を変えられます。";
  assert.deepEqual(
    validateAnnouncementSummary(clean, { ...own, otherProducts: [other] }),
    [],
  );
  assert.ok(
    validateAnnouncementSummary(
      `人気ギアを再現した「ギアピンバッジセット」を新発売しました。${clean}`,
      { ...own, otherProducts: [other] },
    ).includes("cross_product_contamination"),
  );
  assert.ok(
    validateAnnouncementSummary("ギアピンバッジセット：アツマレピョンズ：", {
      ...other,
      otherProducts: [own],
    }).includes("missing_sentence_ending"),
  );
  assert.ok(
    validateAnnouncementSummary(
      "ギアピンバッジセット。ギアピンバッジセット。",
      { ...other, otherProducts: [own] },
    ).includes("headline_repetition"),
  );
});

test("混入した引用はその商品の発表ページから取り直す", async () => {
  const chairSummary =
    "スゴイッスは4段階の高さ調整ができるアウトドアチェアです。火の粉に強いコットン生地を使っていて、薄型に収納できます。焚き火から星空観賞まで幅広く使えます。";
  const badgeSummary =
    "ギアピンバッジセットは人気ギアを細部まで再現したミニチュアピンバッジです。本体は約2センチから3.6センチで、バッグや服に付けられます。";
  const result = await runWeeklyCampingGearPost({
    now,
    dryRun: true,
    sources: [
      source({
        id: "dod-chair",
        brand: "DOD",
        parse: () => [
          raw({
            title: "チェア「スゴイッス」を新発売",
            url: "https://example.com/products/chair",
            dateText: "2026-09-25",
            summary: `人気ギアを再現した「ギアピンバッジセット」を新発売しました。${chairSummary}`,
          }),
        ],
      }),
      source({
        id: "dod-badge",
        brand: "DOD",
        parse: () => [
          raw({
            title: "ピンバッジ「ギアピンバッジセット」を新発売",
            url: "https://example.com/products/badge",
            dateText: "2026-09-25",
            summary: badgeSummary,
          }),
        ],
      }),
    ],
    fetchText: async (url) => {
      if (url.includes("/chair")) {
        return `<meta property="og:description" content="${chairSummary}">`;
      }
      if (url.includes("/badge")) {
        return `<meta property="og:description" content="${badgeSummary}">`;
      }
      return "<html></html>";
    },
    loadPostedUrls: async () => new Set<string>(),
  });

  assert.equal(result.reason, "dry_run");
  assert.match(result.content ?? "", /4段階の高さ調整/);
  assert.doesNotMatch(
    result.content ?? "",
    /人気ギアを再現した「ギアピンバッジセット」を新発売しました。スゴイッス/,
  );
});

test("ハスミコメントの冒頭は商品固有の引用で検証できる", () => {
  const input = {
    title: "KIYORA MOKUタオル",
    summary:
      "抗菌機能と備長炭の糸による消臭機能を備えたタオルです。薄くて軽く、乾きやすい使いやすさも特徴です。",
    index: 0,
  };
  const comment = buildHasumiComment(input);
  assert.equal(isHasumiCommentOpeningGrounded(comment, input), true);
  assert.match(comment, /^紹介文の「/);
  assert.equal(
    isHasumiCommentOpeningGrounded(
      "火を囲む時間って、キャンプのハイライトだと思うんだよね。タオルは毎日使います。",
      input,
    ),
    false,
  );
});

test("冒頭リストはブランド名だけにせず実際の商品名を取り直す", () => {
  assert.equal(
    resolveProductLabel({
      brand: "キャプテンスタッグ",
      title: "キャプテンスタッグ",
      summary:
        "岩の原葡萄園コラボ 50周年記念ワインを発売します。葡萄の香りを楽しめる限定商品です。",
    }),
    "岩の原葡萄園コラボ 50周年記念ワイン",
  );
  assert.equal(
    resolveProductLabel({
      brand: "DOD",
      title: "DOD",
      summary:
        "人気ギアを再現した『ギアピンバッジセット』を新発売しました。バッグや服に付けられます。",
    }),
    "ギアピンバッジセット",
  );

  const draft = buildGearPost(
    [
      product({
        brand: "キャプテンスタッグ",
        title: "キャプテンスタッグ",
        summary:
          "岩の原葡萄園コラボ 50周年記念ワインを発売します。葡萄の香りを楽しめる限定商品です。",
      }),
    ],
    now,
  );
  assert.match(
    draft.content,
    /<li>キャプテンスタッグ：岩の原葡萄園コラボ 50周年記念ワイン<\/li>/,
  );
  assert.doesNotMatch(
    draft.content,
    /<li>キャプテンスタッグ：キャプテンスタッグ<\/li>/,
  );
});

test("PDFのプレスリリースからも引用を補える", async () => {
  const sentence =
    "広げるだけで設営できる収束型ベッドです。耐荷重は約120kgで大人もゆったり横になれます。地面から約40cmの高さがあり、冷気の影響を受けにくい仕様です。収納バッグ付きで持ち運びにも便利で、災害への備えとしても活用できます。";
  const chars = [...new Set(sentence)];
  const hexOf = (value: string) =>
    [...value]
      .map((char) => char.codePointAt(0)!.toString(16).padStart(4, "0"))
      .join("");
  const bfchar = chars
    .map(
      (char) =>
        `<${char.codePointAt(0)!.toString(16).padStart(4, "0")}> <${char
          .codePointAt(0)!
          .toString(16)
          .padStart(4, "0")}>`,
    )
    .join("\n");
  const pdf = [
    "1 0 obj<</Type /Page /Resources <</Font <</F4 4 0 R>>>> /Contents 6 0 R>>endobj",
    "4 0 obj<</Type /Font /Subtype /Type0 /ToUnicode 5 0 R>>endobj",
    `5 0 obj<</Length ${bfchar.length + 30}>>stream\n/CIDInit /ProcSet findresource begin 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar\n${bfchar}\nendbfchar end endstream endobj`,
    `6 0 obj<</Length 60>>stream\nBT /F4 12 Tf <${hexOf(sentence)}> Tj ET\nendstream endobj`,
    "",
  ].join("\n");
  const bytes = new TextEncoder().encode(pdf);

  const result = await runWeeklyCampingGearPost({
    now,
    dryRun: true,
    sources: [
      source({
        parse: () => [
          raw({
            title: "ハイコット「クイックベッド」を新発売",
            url: "https://example.com/news/press.pdf",
            dateText: "2026-09-25",
            summary: "",
          }),
        ],
      }),
    ],
    fetchText: async () => "<html></html>",
    fetchBinary: async () => bytes,
    loadPostedUrls: async () => new Set<string>(),
  });

  assert.equal(result.reason, "dry_run");
  assert.match(result.content ?? "", /広げるだけで設営できる収束型ベッドです/);
  assert.match(result.content ?? "", /紹介文の「/);
});

test("ハスミのひとことは発表文の具体的な2点を拾う", () => {
  const comment = buildHasumiComment({
    title: "軽量アルミテーブル",
    summary:
      "アルミ天板で軽量に仕上げたテーブルです。重量は約850gで、収納時は厚さ5cmまで薄くなります。高さは2段階に調整できます。",
    index: 0,
  });
  assert.match(comment, /紹介文の「/);
  assert.match(comment, /あと「/);
  assert.match(comment, /850g|5cm|軽量/);
});

test("要約のない商品は発表ページから引用を補い、コメントも内容に即す", async () => {
  const description =
    "全方向から炎を楽しめる薪ストーブです。本体はステンレス製で重量は約12kg、大きな薪もそのまま入ります。冬キャンプの暖房と調理を1台でまかなえる設計で、煙突は分割式のためコンパクトに収納できます。テントの外で使う際も火の粉が飛びにくい構造を採用しました。";
  const result = await runWeeklyCampingGearPost({
    now,
    dryRun: true,
    sources: [
      source({
        parse: () => [
          raw({
            title: "薪ストーブ「アルマ」を新発売",
            url: "https://example.com/products/stove",
            dateText: "2026-09-25",
            summary: "",
          }),
        ],
      }),
    ],
    fetchText: async (url) => {
      if (url.includes("stove")) {
        return `<meta property="og:description" content="${description}"><h1>薪ストーブ</h1>`;
      }
      return "<html></html>";
    },
    loadPostedUrls: async () => new Set<string>(),
  });

  assert.equal(result.reason, "dry_run");
  const content = result.content ?? "";
  // 引用が入り、ハスミのひとことより前に置かれる。
  const quoteIndex = content.indexOf("全方向から炎を楽しめる");
  const hasumiIndex = content.indexOf("泊ハスミ");
  assert.ok(quoteIndex >= 0 && hasumiIndex > quoteIndex);
  // コメントは発表文の具体的な一節を引用している。
  assert.match(content, /紹介文の「/);
});

test("ハスミのアイコンは笑顔・大笑い・ウインクを順に回す", () => {
  assert.equal(hasumiIconKeyForIndex(0), "smile");
  assert.equal(hasumiIconKeyForIndex(1), "laugh");
  assert.equal(hasumiIconKeyForIndex(2), "wink");
  assert.equal(hasumiIconKeyForIndex(3), "smile");

  const markup = hasumiCommentMarkup({
    title: "ローチェア",
    summary: "軽量で折りたたみできるチェアです。",
    index: 1,
  });
  assert.match(markup, /hasumi-comment/);
  assert.match(markup, /hasumi-icon-laugh\.png/);
  assert.match(markup, /泊ハスミ/);
});

test("ギア記事とAmazon記事の両方にハスミのひとことが入る", () => {
  const gear = buildGearPost(
    [
      product({ title: "ワンタッチテント", summary: "設営が簡単なテントです。" }),
      product({ title: "LEDランタン", summary: "充電式ランタンです。" }),
    ],
    now,
  );
  assert.equal((gear.content.match(/hasumi-comment__bubble/g) ?? []).length, 2);
  assert.match(gear.content, /hasumi-icon-smile\.png/);
  assert.match(gear.content, /hasumi-icon-laugh\.png/);

  const amazon = buildAmazonBestsellersPost(
    [1, 2, 3, 4, 5].map(amazonPick),
    now,
  );
  assert.equal((amazon.content.match(/hasumi-comment__bubble/g) ?? []).length, 5);
});

test("ハスミのアイコンは同名メディアを再利用し、無ければ一度だけ上げる", async () => {
  const markup = hasumiCommentMarkup({
    title: "ローチェア",
    summary: "軽量なチェアです。",
    index: 0,
  });
  const kept = await hostHasumiIcons(markup, {
    listUrls: async () => [
      "https://images.microcms-assets.io/assets/service/hasumi-icon-smile.png",
    ],
    upload: async () => {
      throw new Error("再利用できる週はアップロードしない");
    },
  });
  assert.match(
    kept,
    /src="https:\/\/images\.microcms-assets\.io\/assets\/service\/hasumi-icon-smile\.png"/,
  );

  let uploads = 0;
  const doubled = `${markup}${markup}`;
  const hosted = await hostHasumiIcons(doubled, {
    read: async (filename) => ({
      bytes: new Uint8Array([1, 2, 3]),
      mime: "image/jpeg",
      filename,
    }),
    listUrls: async () => [],
    upload: async (file) => {
      uploads += 1;
      return `https://images.microcms-assets.io/assets/service/${file.filename}`;
    },
  });
  assert.equal(uploads, 1);
  assert.equal(
    (hosted.match(/images\.microcms-assets\.io/g) ?? []).length,
    2,
  );

  const dropped = await hostHasumiIcons(markup, {
    read: async (filename) => ({
      bytes: new Uint8Array([1]),
      mime: "image/jpeg",
      filename,
    }),
    listUrls: async () => [],
    upload: async () => {
      throw new Error("ネットワーク失敗");
    },
  });
  assert.doesNotMatch(dropped, /<img class="hasumi-comment__icon"/);
  assert.match(dropped, /hasumi-comment__bubble/);
});
