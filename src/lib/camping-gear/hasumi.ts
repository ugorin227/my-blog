import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  isMicrocmsImage,
  MediaPermissionError,
  uploadOfficialImage,
  type ImageFile,
} from "@/lib/camping-gear/media";
import {
  listMicrocmsMediaUrls,
  mediaUrlMatchesFilename,
} from "@/lib/camping-gear/eyecatch";
import { escapeHtml } from "@/lib/camping-gear/text";

/**
 * 泊ハスミ（キャンプ・車中泊初心者）のひとこと。
 * 商品名と公式の説明文を読み、カテゴリの所感に加えて、紹介文の中の
 * 具体的な売り文句（特徴やスペックの一節）を引用して「良いと思った点・
 * 欲しくなりそうなポイント」をしゃべる形で組み立てる。
 * 実際に使った体験は作らず、「使ってみたい」「〜そう」という所感に留める。
 * 食品・飲料の商品では「飲んでみたい」「食べてみたい」という試してみたい
 * 願望の表現を使い、お酒の商品では飲酒運転NGの一言も添える。
 * 食品・飲料のコメントの締めには、「店頭で実物を見てみたい」「サイズを
 * 確認したい」の類は入れない（店頭で実物を見たりサイズを確かめたりする
 * 商品ではないため）。他カテゴリの締めは従来どおり。
 * また食品・飲料では、飲み物に「使う」、「検討する」、「道具」といった
 * ギア向けの定型表現も使わず、「次のキャンプで私も飲んでみようかな？」
 * のような、飲む・食べる行為に合った自然な言い回しにする。
 */

export const HASUMI_ICONS = [
  { key: "smile", filename: "hasumi-icon-smile.png", label: "笑顔" },
  { key: "laugh", filename: "hasumi-icon-laugh.png", label: "大笑い" },
  { key: "wink", filename: "hasumi-icon-wink.png", label: "ウインク" },
] as const;

export type HasumiIconKey = (typeof HASUMI_ICONS)[number]["key"];

type Category = {
  id: string;
  keywords: string[];
  impressions: string[];
  usages: string[];
};

const CATEGORIES: Category[] = [
  {
    id: "tent",
    keywords: ["テント", "タープ", "シェルター", "ワンポール", "スクリーン"],
    impressions: [
      "テントまわりは設営のたびにあたふたするから、こういうの気になる…！",
      "拠点がしっかりすると、キャンプ全体が落ち着く気がするんだよね。",
    ],
    usages: [
      "まずは車中泊と組み合わせたデイキャンプで試してみたいな。",
      "最初は広いサイトでのんびり張るところから練習したい。",
    ],
  },
  {
    id: "car",
    keywords: ["車中泊", "車載", "サンシェード", "車内用", "カーテン"],
    impressions: [
      "車中泊ビギナーの私にはドンピシャなやつ…！",
      "車中泊の快適さって、こういう小物で全然変わるらしいよね。",
    ],
    usages: [
      "次の車中泊でさっそく試して、寝心地の変化を比べてみたいな。",
      "週末の車中泊に積んでいって、使い勝手を確かめてみたい。",
    ],
  },
  {
    id: "chair",
    keywords: ["チェア", "椅子", "いす", "ベンチ", "スツール"],
    impressions: [
      "座り心地って、キャンプの満足度に直結すると思うんだよね。",
      "ゆっくり座れる場所があると、サイトが一気に「自分の場所」になる感じがする。",
    ],
    usages: [
      "焚き火のそばに置いて、コーヒー片手にぼーっとする時間に使いたい…！",
      "車中泊の外ごはんスペースに置いて、朝の光の中で使ってみたい。",
    ],
  },
  {
    id: "table",
    keywords: ["テーブル", "ロールトップ", "天板"],
    impressions: [
      "物の置き場が決まるだけで、サイトのごちゃつきが減るんだよね。",
      "作業スペースが安定すると、調理のときの小さなイライラが減りそう。",
    ],
    usages: [
      "車の横に広げて、車中泊のキッチン代わりに使ってみたいな。",
      "ランタンとコップを置いて、夜のまったりスペースを作りたい。",
    ],
  },
  {
    id: "lantern",
    keywords: ["ランタン", "ライト", "ランプ", "照明", "ヘッドライト", "懐中電灯"],
    impressions: [
      "明かりの雰囲気ひとつで、夜のサイトがぐっと落ち着くんだよね。",
      "暗くなってからの安心感って、明かりの準備で全然違うと思う。",
    ],
    usages: [
      "車中泊の夜、車内と外を行き来するときの足元灯にも良さそう。",
      "テントやタープの下に吊るして、夜ごはんの明かりにしたいな。",
    ],
  },
  {
    id: "sleep",
    keywords: [
      "寝袋",
      "シュラフ",
      "マット",
      "コット",
      "ピロー",
      "枕",
      "ブランケット",
      "毛布",
      "エアーベッド",
      "ベッド",
    ],
    impressions: [
      "寝る道具で妥協すると翌日がつらいって、先輩キャンパーに聞いたばかり。",
      "よく眠れるかどうかで、次の日の元気さが全然違うらしいよね。",
    ],
    usages: [
      "車中泊のベッドメイキングにも応用できそうか、サイズを要チェックだね。",
      "まずは家のベランダで寝心地を試すところから始めたいな。",
    ],
  },
  {
    id: "fire",
    keywords: ["焚き火", "焚火", "ファイヤー", "ファイア", "グリル", "バーベキュー", "BBQ", "炭"],
    impressions: [
      "焚き火はまだ少しドキドキするけど、憧れは強い…！",
      "火を囲む時間って、キャンプのハイライトだと思うんだよね。",
    ],
    usages: [
      "最初は小さい火から、安全確認をしながら少しずつ慣れていきたいな。",
      "焚き火で温めた飲み物を片手に、星を見る夜に使ってみたい。",
    ],
  },
  {
    id: "cook",
    keywords: [
      "バーナー",
      "ストーブ",
      "クッカー",
      "コンロ",
      "ケトル",
      "ポット",
      "フライパン",
      "メスティン",
      "ホットサンド",
      "ダッチオーブン",
      "鉄板",
    ],
    impressions: [
      "キャンプごはんのレパートリー、少しずつ増やしていきたいところ。",
      "外で作るごはんって、同じメニューでも特別に感じるんだよね。",
    ],
    usages: [
      "車中泊の朝ごはん作りからデビューさせてみたいな。",
      "まずはコーヒーを淹れるみたいな、簡単なところから試したい。",
    ],
  },
  {
    id: "cooler",
    keywords: ["クーラー", "保冷", "ソフトクーラー", "保冷バッグ"],
    impressions: [
      "保冷がしっかりしていると、買い出しの心配が減って助かる…！",
      "食材が傷む心配が減ると、献立の自由度が上がるんだよね。",
    ],
    usages: [
      "車に積んで、道の駅で買った食材をそのまま持ち帰るのに使いたいな。",
      "普段の買い物にも使えるサイズなら、出番がぐっと増えそう。",
    ],
  },
  {
    id: "storage",
    keywords: ["収納", "コンテナ", "ボックス", "バッグ", "ケース", "ラック", "ハンガー", "ポーチ"],
    impressions: [
      "荷物が散らかるのは、初心者あるあるだと思う…。",
      "定位置が決まると、出発前の確認がすごく楽になるんだよね。",
    ],
    usages: [
      "車内の定位置を決めて積み込めば、忘れ物も減りそう。",
      "家での保管場所も一緒に決めて、積み下ろしを楽にしたいな。",
    ],
  },
  {
    id: "wear",
    keywords: [
      "ジャケット",
      "パンツ",
      "シューズ",
      "ブーツ",
      "サンダル",
      "ウェア",
      "シャツ",
      "帽子",
      "ハット",
      "グローブ",
      "手袋",
    ],
    impressions: [
      "動きやすくて汚れを気にしなくていい服は、それだけで安心感が違う。",
      "天気が変わりやすい場所だと、着るものの備えが大事だって実感してる…。",
    ],
    usages: [
      "車中泊の移動日にもそのまま着ていけそうなのがいいな。",
      "設営で動き回る日に着て、動きやすさを確かめてみたい。",
    ],
  },
];

const GENERIC_CATEGORY: Category = {
  id: "generic",
  keywords: [],
  impressions: [
    "新商品って聞くだけでワクワクしちゃう。",
    "こういう道具が増えると、キャンプの楽しみ方も広がるんだろうな。",
  ],
  usages: [
    "自分のキャンプスタイルに合うか、サイズと重さをまず確認したいな。",
    "次のキャンプで使う場面を想像しながら、じっくり検討したい。",
  ],
};

type Feature = {
  keywords: string[];
  reaction: string;
};

const FEATURES: Feature[] = [
  {
    keywords: ["軽量", "超軽量", "軽い"],
    reaction: "軽いと車への積み込みが楽で、腰の心配が減るのが助かる…！",
  },
  {
    keywords: ["コンパクト", "折りたたみ", "折り畳み", "収納サイズ"],
    reaction: "コンパクトにまとまるなら、ハスラーみたいな軽でも荷室に余裕ができそう。",
  },
  {
    keywords: ["ワンタッチ", "簡単設営", "設営が簡単", "組み立て簡単", "ポップアップ"],
    reaction: "組み立てや設営が簡単そうなのは、初心者には何よりの安心材料だね。",
  },
  {
    keywords: ["保冷", "保温"],
    reaction: "保冷・保温がしっかりしていると、季節を問わず出番が多そう。",
  },
  {
    keywords: ["防水", "耐水", "撥水"],
    reaction: "急な雨でも慌てなくていいのは、天気読みがまだ下手な私には心強い…！",
  },
  {
    keywords: ["USB", "充電式", "充電タイプ", "ソーラー"],
    reaction: "充電式なら電池の買い忘れも心配なし。車のUSBからも充電できそう。",
  },
  {
    keywords: ["大容量", "たっぷり", "広々", "大型"],
    reaction: "たっぷり使えるのは、つい荷物が増えがちな私にはありがたい…。",
  },
  {
    keywords: ["高さ調整", "高さ調節", "角度調整", "リクライニング"],
    reaction: "高さや角度を調整できるなら、使う場所を選ばずに済みそう。",
  },
  {
    keywords: ["2WAY", "2way", "兼用", "マルチ", "両用"],
    reaction: "何通りにも使えるなら、荷物を減らしたい車中泊派にはぴったりかも。",
  },
];

const NO_FEATURE_REACTION =
  "公式の説明を読むと、細かいところまで考えて作ってあるんだなぁって感心しちゃう。";

/**
 * 食品・飲料の種別。お酒は飲酒運転NGの一言を添えるため別扱いにし、
 * ノンアルコールの飲み物と食べ物は「試してみたい」願望の表現だけを使う。
 * 判定は商品名（タイトル）と発表文の両方を見て、お酒を最優先にし、
 * それ以外はタイトルを優先する。
 */
export type HasumiDrinkKind = "alcohol" | "drink" | "food";

const ALCOHOL_KEYWORDS = [
  "ワイン",
  "日本酒",
  "清酒",
  "純米",
  "吟醸",
  "焼酎",
  "ビール",
  "ウイスキー",
  "ウィスキー",
  "ハイボール",
  "サワー",
  "シャンパン",
  "スパークリングワイン",
  "リキュール",
  "ブランデー",
  "梅酒",
  "地酒",
  "お酒",
  "酒蔵",
  "酒造",
  "醸造",
  "ブルワリー",
  "アルコール",
  "度数",
];

// 「アルコール分15%」「5% vol」のような度数表記もお酒の目印にする。
const ALCOHOL_CONTENT_PATTERN =
  /アルコール分?\s*\d+(?:\.\d+)?\s*(?:%|度)|\d+(?:\.\d+)?\s*%\s*vol/i;

const DRINK_KEYWORDS = [
  "コーヒー",
  "珈琲",
  "紅茶",
  "緑茶",
  "お茶",
  "ジュース",
  "炭酸水",
  "炭酸飲料",
  "ソーダ",
  "ドリンク",
  "飲料",
  "飲み物",
  "スープ",
  "牛乳",
  "ミルク",
  "豆乳",
  "甘酒",
];

const FOOD_KEYWORDS = [
  "カレー",
  "ラーメン",
  "レトルト",
  "缶詰",
  "非常食",
  "保存食",
  "フリーズドライ",
  "お菓子",
  "スナック",
  "おつまみ",
  "食品",
  "お米",
  "ごはん",
  "チーズ",
  "ソーセージ",
  "燻製",
  "味噌汁",
];

function matchDrinkKind(text: string): HasumiDrinkKind | null {
  // 甘酒はノンアルコールの飲み物として扱うため、お酒判定からは外す。
  const alcoholText = text.replace(/甘酒/g, "");
  if (
    ALCOHOL_KEYWORDS.some((keyword) => alcoholText.includes(keyword)) ||
    ALCOHOL_CONTENT_PATTERN.test(alcoholText)
  ) {
    return "alcohol";
  }
  if (DRINK_KEYWORDS.some((keyword) => text.includes(keyword))) {
    return "drink";
  }
  if (FOOD_KEYWORDS.some((keyword) => text.includes(keyword))) {
    return "food";
  }
  return null;
}

export function hasumiDrinkKind(input: {
  title: string;
  summary: string;
}): HasumiDrinkKind | null {
  const titleKind = matchDrinkKind(input.title);
  const summaryKind = matchDrinkKind(input.summary);
  // お酒は飲酒運転NGの一言が要るため、タイトルと発表文のどちらで
  // 拾っても最優先にする。それ以外はタイトルを優先する。
  if (titleKind === "alcohol" || summaryKind === "alcohol") {
    return "alcohol";
  }
  return titleKind ?? summaryKind;
}

// 「飲んでみたい」「食べてみたい」は願望の表現で、体験の捏造には当たらない。
// すでに飲んだ・食べたかのような過去形の言い回しは使わない。
const DRINK_WISHES = [
  "どんな味なんだろう、飲んでみたくなっちゃう。",
  "一口飲んでみたいなぁ。",
  "香りや味の話を聞くと、飲んでみたくなる…！",
];

const FOOD_WISHES = [
  "どんな味なんだろう、食べてみたくなっちゃう。",
  "一口食べてみたいなぁ。",
  "外で食べたら、もっとおいしく感じそう…！",
];

// お酒には、車中泊・キャンプの文脈に合う形で飲酒運転NGの一言を添える。
// 毎回同じ文にならないよう、商品ごとに言い回しを変える。
const ALCOHOL_NOTES = [
  "飲むのは車を運転しない夜にゆっくりと。飲酒運転は絶対ダメだよ！",
  "お酒は運転しない日の夜のお楽しみにして、飲酒運転はダメだよ！",
  "車中泊の夜に、運転しない日にゆっくり味わいたいな。飲酒運転は絶対にダメだよ！",
];

const CLOSINGS = [
  "使う前に、サイズと使い方をもう一回確認しておこうっと。",
  "よーし、次のキャンプの候補メモに入れておこう。",
  "買う前に口コミもチェックして、慎重に決めるのが私流だよ。",
  "まずは店頭で実物を見てみたいな。",
];

// 食品・飲料のコメントには入れない締めの表現。「店頭で実物を見たい」
// 「サイズを見たい／確認したい」の類は、食品・飲料にはそぐわない。
const FOOD_DRINK_FORBIDDEN_CLOSING_PATTERNS: RegExp[] = [
  /店頭/,
  /実物を見/,
  /サイズを[^。！？]*(?:確認|見|チェック)/,
  /サイズ[^。！？]*確認/,
];

function matchesFoodDrinkForbiddenClosing(text: string): boolean {
  return FOOD_DRINK_FORBIDDEN_CLOSING_PATTERNS.some((pattern) =>
    pattern.test(text),
  );
}

/** 食品・飲料のコメントに、締めとして禁じられた表現が含まれているか。 */
export function hasFoodDrinkForbiddenClosing(comment: string): boolean {
  return matchesFoodDrinkForbiddenClosing(comment);
}

// 食品・飲料では使わないギア向けの定型表現。飲み物・食べ物を「使う」
// 「検討する」「道具」と扱う言い回しは、飲む・食べる行為にそぐわない。
const FOOD_DRINK_GEAR_PHRASE_PATTERNS: RegExp[] = [
  /使う場面/,
  /使う前に/,
  /使ってみたい/,
  /使い方/,
  /検討したい/,
  /道具/,
  /サイズと重さ/,
];

function matchesFoodDrinkGearPhrase(text: string): boolean {
  return FOOD_DRINK_GEAR_PHRASE_PATTERNS.some((pattern) => pattern.test(text));
}

/** 食品・飲料のコメントに、ギア向けの定型表現が含まれているか。 */
export function hasFoodDrinkGearPhrase(comment: string): boolean {
  return matchesFoodDrinkGearPhrase(comment);
}

// 食品・飲料で避ける表現（締めの禁則とギア向け定型表現）の合算判定。
function matchesFoodDrinkNgPhrase(text: string): boolean {
  return (
    matchesFoodDrinkForbiddenClosing(text) || matchesFoodDrinkGearPhrase(text)
  );
}

/**
 * 食品・飲料のコメントに「店頭で実物を見たい」「サイズを確認したい」の
 * 類や、「使う場面」「検討したい」「道具」などのギア向け定型表現が
 * 含まれていないかを検証する。他カテゴリの商品は対象外（常に可）。
 */
export function isHasumiCommentClosingAllowed(
  comment: string,
  input: { title: string; summary: string },
): boolean {
  if (!hasumiDrinkKind(input)) {
    return true;
  }
  return !matchesFoodDrinkNgPhrase(comment);
}

function stripFoodDrinkForbiddenSentences(comment: string): string {
  return (comment.match(/[^。！？]+[。！？]?/g) ?? [])
    .filter((sentence) => !matchesFoodDrinkNgPhrase(sentence))
    .join("");
}

// 食品・飲料の締めは、飲む・食べる行為に合った自然な言い回しにする。
// ギア向けの使い方案や締め（候補メモ、口コミチェックなど）は使わない。
const DRINK_TAILS = [
  "次のキャンプで私も飲んでみようかな？",
  "キャンプの夜に、まったり飲んでみたいな。",
  "車中泊の夜のお供に飲んでみたいな。",
  "次のキャンプに持って行って飲んでみたいな。",
];

const FOOD_TAILS = [
  "次のキャンプで食べてみようかな？",
  "キャンプごはんのときに食べてみたいな。",
  "次のキャンプのお楽しみに食べてみたいな。",
];

// 食品・飲料で、カテゴリの所感がすべてギア向け表現に触れる場合の受け皿。
const FOOD_DRINK_IMPRESSIONS = [
  "新商品って聞くだけでワクワクしちゃう。",
  "キャンプで味わう一杯や一品って、特別な感じがするんだよね。",
];

function seedOf(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function pick<T>(items: T[], seed: number): T {
  const length = items.length;
  const index = ((Math.floor(seed) % length) + length) % length;
  return items[index];
}

export function hasumiIconKeyForIndex(index: number): HasumiIconKey {
  const icon = HASUMI_ICONS[((index % HASUMI_ICONS.length) + HASUMI_ICONS.length) % HASUMI_ICONS.length];
  return icon.key;
}

export function hasumiIconFilename(key: HasumiIconKey): string {
  return HASUMI_ICONS.find((icon) => icon.key === key)?.filename ?? HASUMI_ICONS[0].filename;
}

const SPEC_PATTERN =
  /\d[\d,.]*\s*(?:g|kg|cm|mm|m|L|W|時間|分|段階|色|人用|人|枚|本|個|ルーメン|lm)/;

function clipClause(clause: string): string {
  const cleaned = clause.replace(/[。！？]$/, "").replace(/(です|ます)$/, "");
  if (cleaned.length <= 34) {
    return cleaned;
  }
  const cut = cleaned.lastIndexOf("、", 34);
  return cut >= 16 ? cleaned.slice(0, cut) : `${cleaned.slice(0, 34)}…`;
}

/**
 * 発表文を熟読して、ハスミが反応する具体的な売り文句を最大2節抜き出す。
 * 1つ目は特徴キーワードかスペックを含む節、2つ目は別の節から拾い、
 * コメントが発表の内容に即したものになるようにする。
 */
function extractHighlights(
  summary: string,
  features: Feature[],
): string[] {
  const clauses = summary
    .replace(/\s+/g, " ")
    .split(/(?<=[。！？])/)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length >= 8);

  const picked: string[] = [];
  const take = (clause: string | undefined) => {
    if (clause && !picked.includes(clause)) {
      picked.push(clause);
    }
  };

  take(
    (features[0]
      ? clauses.find((clause) =>
          features[0].keywords.some((keyword) => clause.includes(keyword)),
        )
      : undefined) ??
      clauses.find((clause) => SPEC_PATTERN.test(clause)) ??
      // 特徴もスペックも拾えないときは、本文らしい一番長い節を拾い、
      // 定型文ではなく発表の内容に触れるコメントにする。
      (features.length === 0
        ? clauses
            .filter(
              (clause) =>
                clause.length >= 12 &&
                !/(株式会社|有限会社|平素は|ご愛顧)/.test(clause),
            )
            .sort((a, b) => b.length - a.length)[0]
        : undefined),
  );
  take(
    (features[1]
      ? clauses.find((clause) =>
          features[1].keywords.some((keyword) => clause.includes(keyword)),
        )
      : undefined) ??
      clauses.find(
        (clause) => !picked.includes(clause) && SPEC_PATTERN.test(clause),
      ) ??
      clauses.find(
        (clause) =>
          !picked.includes(clause) &&
          FEATURES.some((feature) =>
            feature.keywords.some((keyword) => clause.includes(keyword)),
          ),
      ),
  );

  return picked.map(clipClause);
}

function looseText(value: string): string {
  return value
    .replace(/\s+/g, "")
    .replace(/[。、「」『』【】\[\]()（）:：|｜/／・,，…]/g, "")
    .toLowerCase();
}

function titleTerm(title: string): string {
  const quoted = title.match(/[「『]([^」』]{2,32})[」』]/)?.[1];
  if (quoted) return quoted;
  return title
    .replace(/\s+/g, " ")
    .replace(/(?:を)?(?:新発売|発売|登場|リリース)(?:日)?(?:決定)?(?:のお知らせ)?$/g, "")
    .trim()
    .slice(0, 32);
}

/**
 * コメント冒頭が、その商品の発表文の売り文句（引用）または商品名で
 * 始まっているかを検証する。カテゴリだけに当てはまる汎用文は不可。
 */
export function isHasumiCommentOpeningGrounded(
  comment: string,
  input: { title: string; summary: string },
): boolean {
  const opening = comment.match(/^[^。！？]+(?:[。！？]|$)/)?.[0] ?? "";
  const normalizedOpening = looseText(opening);
  const normalizedSummary = looseText(input.summary);

  for (const match of opening.matchAll(/「([^」]{6,})」/g)) {
    const quoted = looseText(match[1].replace(/…$/, ""));
    if (quoted.length >= 6 && normalizedSummary.includes(quoted)) {
      return true;
    }
  }

  const summaryFragments = input.summary
    .split(/[。！？、]/)
    .map((fragment) => looseText(fragment))
    .filter((fragment) => fragment.length >= 8);
  if (
    summaryFragments.some((fragment) => normalizedOpening.includes(fragment))
  ) {
    return true;
  }

  const term = looseText(titleTerm(input.title));
  return term.length >= 2 && normalizedOpening.includes(term);
}

/** 商品名と説明文から、ハスミのひとこと（所感＋使い方の案）を組み立てる。 */
export function buildHasumiComment(input: {
  title: string;
  summary: string;
  index: number;
}): string {
  const haystack = `${input.title} ${input.summary}`;
  // カテゴリはまず商品名（タイトル）で決め、無ければ説明文で補う。
  const category =
    CATEGORIES.find((candidate) =>
      candidate.keywords.some((keyword) => input.title.includes(keyword)),
    ) ??
    CATEGORIES.find((candidate) =>
      candidate.keywords.some((keyword) => input.summary.includes(keyword)),
    ) ??
    GENERIC_CATEGORY;
  const features = FEATURES.filter((candidate) =>
    candidate.keywords.some((keyword) => haystack.includes(keyword)),
  ).slice(0, 2);
  const seed = seedOf(`${input.title}#${input.index}`);

  const drinkKind = hasumiDrinkKind(input);

  const [highlight, secondHighlight] = extractHighlights(input.summary, features);
  // 冒頭は必ず商品固有の引用から始める。発表文から引用できない週だけ、
  // 商品名を冒頭に置き、カテゴリ共通の汎用文から始まる形を避ける。
  const opening = highlight
    ? `紹介文の「${highlight}」ってところが気になるなぁ。`
    : `「${titleTerm(input.title)}」の新商品、気になるなぁ。`;
  // 食品・飲料では、カテゴリの所感からもギア向け表現（「道具」など）を
  // 除く。すべて除かれる場合は食品・飲料向けの所感に差し替える。
  const impressionPool = drinkKind
    ? category.impressions.filter(
        (impression) => !matchesFoodDrinkNgPhrase(impression),
      )
    : category.impressions;
  const parts = [
    opening,
    impressionPool.length > 0
      ? pick(impressionPool, seed)
      : pick(FOOD_DRINK_IMPRESSIONS, seed),
  ];
  if (highlight && features[0]) {
    parts.push(features[0].reaction);
    if (secondHighlight) {
      parts.push(`あと「${secondHighlight}」も気になるところ。`);
    } else if (features[1]) {
      parts.push(features[1].reaction);
    }
  } else if (features[0]) {
    parts.push(features[0].reaction);
    if (features[1]) {
      parts.push(features[1].reaction);
    }
  } else if (highlight) {
    if (secondHighlight) {
      parts.push(`あと「${secondHighlight}」も見逃せないな。`);
    }
  } else {
    parts.push(NO_FEATURE_REACTION);
  }
  // 食品・飲料はカテゴリの使い方案の前に、試してみたい願望を挟む。
  // お酒はそれに加えて飲酒運転NGの一言も添える。
  if (drinkKind === "alcohol") {
    parts.push(pick(DRINK_WISHES, seed / 3), pick(ALCOHOL_NOTES, seed / 5));
  } else if (drinkKind === "drink") {
    parts.push(pick(DRINK_WISHES, seed / 3));
  } else if (drinkKind === "food") {
    parts.push(pick(FOOD_WISHES, seed / 3));
  }
  if (drinkKind) {
    // 食品・飲料の締めはギア向けの使い方案・締めを使わず、飲む・食べる
    // 行為に合った自然な言い回しで終える。
    parts.push(
      pick(drinkKind === "food" ? FOOD_TAILS : DRINK_TAILS, seed / 8),
    );
  } else {
    parts.push(pick(category.usages, seed / 8));
    parts.push(pick(CLOSINGS, seed / 32));
  }

  let comment = parts.join("");
  // 保険：引用など別経由で禁じられた表現が残っていたら、その文を取り除く。
  if (drinkKind && matchesFoodDrinkNgPhrase(comment)) {
    comment = stripFoodDrinkForbiddenSentences(comment);
  }
  if (isHasumiCommentOpeningGrounded(comment, input)) {
    return comment;
  }
  // テンプレート変更時の保険。検証を通らない場合は商品名で始めて作り直す。
  const sentences = comment.match(/[^。！？]+[。！？]?/g) ?? [comment];
  return [
    `「${titleTerm(input.title)}」の新商品、気になるなぁ。`,
    ...sentences.slice(1),
  ].join("");
}

export function hasumiCommentMarkup(input: {
  title: string;
  summary: string;
  index: number;
}): string {
  const iconKey = hasumiIconKeyForIndex(input.index);
  const filename = hasumiIconFilename(iconKey);
  const comment = buildHasumiComment(input);

  return [
    `<div class="hasumi-comment">`,
    `<img class="hasumi-comment__icon" src="${filename}" alt="泊ハスミのアイコン" width="150" height="150">`,
    `<div class="hasumi-comment__bubble">`,
    `<p class="hasumi-comment__name">泊ハスミ｜キャンプ初心者のひとこと</p>`,
    `<p>${escapeHtml(comment)}</p>`,
    `</div></div>`,
  ].join("");
}

const HASUMI_ICON_IMG =
  /<img class="hasumi-comment__icon" src="(hasumi-icon-(?:smile|laugh|wink)\.png)"[^>]*>/g;

function iconAssetPath(filename: string): string {
  return path.join(
    process.cwd(),
    "src/lib/camping-gear/assets",
    filename,
  );
}

async function readIconFile(filename: string): Promise<ImageFile> {
  const bytes = new Uint8Array(await readFile(iconAssetPath(filename)));
  return { bytes, mime: "image/png", filename };
}

/**
 * 本文中のハスミアイコン（ファイル名の仮置き）を microCMS のメディアURLへ差し替える。
 * アイコンは同名メディアがあれば再利用し、無ければ一度だけアップロードする。
 * 権限エラー以外の失敗ではアイコン画像だけを省き、吹き出しの文面は残す。
 */
export async function hostHasumiIcons(
  html: string,
  options: {
    read?: (filename: string) => Promise<ImageFile>;
    listUrls?: () => Promise<string[]>;
    upload?: (file: ImageFile) => Promise<string>;
  } = {},
): Promise<string> {
  const matches = [...html.matchAll(HASUMI_ICON_IMG)];
  if (matches.length === 0) {
    return html;
  }

  const read = options.read ?? readIconFile;
  const listUrls = options.listUrls ?? listMicrocmsMediaUrls;
  const upload = options.upload ?? uploadOfficialImage;

  const filenames = [...new Set(matches.map((match) => match[1]))];
  let existing: string[] = [];
  try {
    existing = await listUrls();
  } catch {
    // 一覧が取れなくても、アップロードでアイコンを付ける。
  }

  const resolved = new Map<string, string | null>();
  for (const filename of filenames) {
    const kept = existing.find(
      (url) => mediaUrlMatchesFilename(url, filename) && isMicrocmsImage(url),
    );
    if (kept) {
      resolved.set(filename, kept);
      continue;
    }

    try {
      const uploaded = await upload(await read(filename));
      resolved.set(filename, isMicrocmsImage(uploaded) ? uploaded : null);
    } catch (error) {
      if (error instanceof MediaPermissionError) {
        throw error;
      }
      resolved.set(filename, null);
    }
  }

  return html.replace(HASUMI_ICON_IMG, (whole, filename: string) => {
    const url = resolved.get(filename);
    if (!url) {
      return "";
    }
    return whole.replace(`src="${filename}"`, `src="${escapeHtml(url)}"`);
  });
}
