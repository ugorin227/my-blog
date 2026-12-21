# my-blog

microCMS をヘッドレス CMS として使う Next.js ブログサイトです。  
本番公開は **Vercel（無料 Hobby プラン）** を利用します。

## 技術スタック

- Next.js 16（App Router）
- TypeScript
- Tailwind CSS
- [microCMS](https://microcms.io/)
- [Vercel](https://vercel.com/)

## ローカル開発

### 1. microCMS で API を作成

1. [microCMS](https://microcms.io/) でサービスを作成
2. **API 作成** から `blogs` という API ID の API を追加
3. 以下のフィールドを設定

| フィールド ID | 種類           | 必須 |
| ------------- | -------------- | ---- |
| title         | テキストフィールド | ○    |
| content       | リッチエディタ     | ○    |
| eyecatch      | 画像             | -    |

4. テスト記事を 1 件以上公開

### 2. 環境変数を設定

`env.local.example` を `.env.local` にコピーし、値を入力します。

```powershell
copy env.local.example .env.local
```

| 変数名                     | 説明                                              |
| -------------------------- | ------------------------------------------------- |
| `MICROCMS_SERVICE_DOMAIN`  | サービス URL の `https://xxxx.microcms.io` の `xxxx` 部分 |
| `MICROCMS_API_KEY`         | microCMS 管理画面の API キー（GET 権限）              |
| `MICROCMS_WRITE_API_KEY`   | 週次の新商品投稿に使う API キー（POST 権限。後述）      |
| `MICROCMS_WEBHOOK_SECRET`  | microCMS Webhook 用シークレット（後述）               |
| `CRON_SECRET`              | 週次投稿を起動する Cron のシークレット（後述）          |

### 3. 開発サーバーを起動

```powershell
npm install
npm run dev
```

http://localhost:3000 を開いてください。

## ページ構成

| パス           | 内容       |
| -------------- | ---------- |
| `/`            | 記事一覧   |
| `/blog/[id]`   | 記事詳細   |

microCMS の読み取りキーでは下書き（`publishedAt` が無いコンテンツ）も取得できてしまうため、サイト側では公開済みの記事だけを表示します。一覧・記事詳細・サイトマップのすべてで、下書きは除外されます（`src/lib/microcms.ts` の `publishedOnly`）。

## Vercel で WEB 公開（無料）

Next.js の Server Components / ISR をそのまま使える **Vercel Hobby プラン（無料）** で公開します。

リポジトリ: https://github.com/ugorin227/my-blog

### 手順 A: GitHub 連携（おすすめ）

1. [Vercel](https://vercel.com/) に GitHub アカウントでログイン
2. **Add New… > Project** を選択
3. `ugorin227/my-blog` を **Import**
4. フレームワークは **Next.js** が自動検出されます（変更不要）
5. **Environment Variables** に以下を追加

| Name | Value |
| ---- | ----- |
| `MICROCMS_SERVICE_DOMAIN` | `84pn2ga8lc` |
| `MICROCMS_API_KEY` | microCMS の API キー（GET） |
| `MICROCMS_WRITE_API_KEY` | microCMS の API キー（POST。週次投稿を使う場合） |
| `MICROCMS_WEBHOOK_SECRET` | Webhook 用シークレット（任意の長い文字列） |
| `CRON_SECRET` | Cron 用シークレット（16文字以上のランダム文字列） |

6. **Deploy** をクリック

完了後、`https://my-blog-xxxx.vercel.app` のような URL で公開されます。  
`main` ブランチへの push で自動的に再デプロイされます。

### 手順 B: Vercel CLI からデプロイ

```powershell
cd C:\Users\unhap\Projects\my-blog
npm install
npm run vercel:login
npm run vercel:deploy
```

初回はプロジェクト名やスコープの確認があります。環境変数は [Vercel ダッシュボード](https://vercel.com/dashboard) の **Settings > Environment Variables** で設定してください。

### カスタムドメイン

Vercel ダッシュボードの **Settings > Domains** から独自ドメインを追加できます（無料枠で利用可）。

## microCMS 公開時の自動更新

記事を公開・更新・削除したときにサイトへ即時反映するため、**microCMS Webhook → Next.js On-demand Revalidation** を使います。  
Vercel のフル Redeploy より高速で、ビルド時間も消費しません。

### 1. Webhook 用シークレットを決める

任意の長いランダム文字列を生成します（例: `openssl rand -hex 32`）。

### 2. 環境変数を追加

| 場所 | 変数名 | 値 |
| ---- | ------ | -- |
| `.env.local` | `MICROCMS_WEBHOOK_SECRET` | 上で決めたシークレット |
| Vercel ダッシュボード | `MICROCMS_WEBHOOK_SECRET` | 同じ値 |

Vercel に追加後、**Redeploy** してください（`/api/revalidate` を本番に反映するため）。

### 3. microCMS で Webhook を設定

1. microCMS 管理画面 → **サービス設定** → **Webhook**
2. **追加** をクリック
3. 以下を設定

| 項目 | 値 |
| ---- | -- |
| 通知 URL | `https://my-blog-two-amber.vercel.app/api/revalidate` |
| シークレット | 手順 1 と同じ値 |
| トリガー | API「blogs」の **公開・更新・削除** |

4. 保存

### 動作

1. microCMS で記事を公開・更新・削除
2. microCMS が Webhook で `/api/revalidate` に POST
3. 署名を検証後、`/` と `/blog/[id]` のキャッシュを無効化
4. 次のアクセス時に最新内容が表示される

### フル Redeploy が必要な場合（参考）

コード変更時は GitHub への push で Vercel が自動デプロイします。  
コンテンツ更新だけなら Webhook 連携で十分です。

## キャンプギア新商品の週次投稿

毎週月曜 9:00（日本時間）に、Vercel Cron が `/api/cron/new-camping-gear` を呼び出します。  
キャンプメーカーとホームセンターのプライベートブランドの公式ニュースから、**直近2週間に発売が見つかった新商品**を集め、最大5件を1本の記事にして microCMS の `blogs` へ公開します。該当が1件もない週は、Amazon.co.jp のアウトドア用品・売れ筋ランキング上位5件を、アフィリエイトリンク付きで紹介します。

対象の情報源は次のとおりです。

| 区分 | ブランド |
| ---- | -------- |
| キャンプメーカー | スノーピーク、DOD、ユニフレーム、LOGOS、キャプテンスタッグ、コールマン、ogawa |
| ホームセンターPB | ワークマン、カインズ、DCM |

ホームセンターは、キャンプギア（テント、タープ、チェア、ランタンなど）の新商品だけを採用します。店舗の開店・閉店や休業案内は投稿しません。すでに同じ参照URLを載せた記事がある商品は、次の週には入れません。週次投稿のカテゴリーは「キャンプ」です。

週次投稿のアイキャッチは、背景が5種類（星空×山×湖、日中×森林×山、夕焼け×湖、日中×山×湖、夕焼け×山×湖）あり、週替わりでローテーションします。背景ごとに左側の暗幕（ベール）の濃さを変え、文字の影も付けて、白文字の読みやすさをそろえています。大きい文字は「今週のキャンプギア　日付」（例: 今週のキャンプギア　10月12日）で、その下に「ゆるっとソロキャン」を置きます。投稿日ごとに画像を作り、microCMS のメディアへアップロードして `blogs` の `eyecatch` に設定します。同じ日付のファイル名がすでにメディアにある週は、再アップロードせずその URL を使います。

新商品の紹介には、公式サイトの写真を1商品につき1枚載せます。画像の説明は「画像は公式サイトより」です。1本のリリースに複数商品が並ぶ場合は、見出しで名前がある商品、なければ本文で最初に紹介している商品の写真を使います。

各商品には、公式発表文の引用を約200文字に整えて載せます。情報源が要約を持たない場合は発表ページの説明文（og:descriptionなど）や本文から補い、長い要約は文の区切りで約200文字に切り詰めます。情報源の要約に挨拶文や英字の定型文が混ざる場合や、文の途中で切れている場合は引用として使わず、発表ページから取り直します。発表ページに本文が無い案内記事では、ページ内の商品ページリンクを辿って説明文を取り、商品リンクがプレスリリースPDFの場合はPDFのテキストから引用を作ります（対応できない形式のPDFでは引用なしになります）。挨拶文・会社概要・会員特典などの定型文は引用から取り除きます。

各商品の紹介（Amazon 売れ筋の週はレビュー要約）の後には、キャンプ・車中泊初心者の「泊ハスミ」のひとことを吹き出し形式で添えます。文面は商品名と説明文からカテゴリ（テント／チェア／ランタンなど）と特徴（軽量・コンパクト・充電式など）を拾って組み立てるテンプレート方式で、発表文の具体的な売り文句を最大2点まで引用して反応します。実際に使った体験は作らず、所感と使い方の案に留めます。アイコンはポジティブな3種（笑顔・大笑い・ウインク）を商品ごとにローテーションし、画像は microCMS のメディアへ一度だけアップロードして使い回します。

#### 引用・コメント・冒頭リストの品質ゲート

週次投稿では、生成した文章をそのまま採用せず、次のゲートを通します（実装は `src/lib/camping-gear/summary.ts`、`hasumi.ts`、`article.ts`、`run.ts`）。

- **引用の取得元**: 引用候補は、対象商品自身の情報源要約、発表ページ、発表ページから辿る商品ページ、またはプレスリリースPDFだけから作ります。他商品の発表文は候補に入れません。
- **引用の完全性**: `validateAnnouncementSummary` が、60文字以上であること、挨拶文・会社概要・英字定型文・URLが混ざっていないこと、末尾が `。` `！` `？` のいずれかで終わることを確認します。`：` `、` `…` で終わる候補、文の途中で切れた候補は却下します。長文の切り詰めでも読点止めや省略記号でごまかさず、完全な文末まで切り取れない候補は使いません。
- **見出し繰り返しの禁止**: 引用が商品見出しそのもの、または見出しを繰り返しただけの文章になっている場合は `headline_repetition` として却下します。
- **商品間の混入防止**: 同じ記事に入る他商品について、括弧内の商品名、見出し全文、見出しからブランド名と発売表現を除いた中核語句を識別語として持ち、引用に含まれていないか確認します。含まれていれば `cross_product_contamination` として、その商品の引用だけを次の取得元から取り直します。全候補が不合格なら、その商品は引用なしにします。
- **ハスミコメントの冒頭**: コメントは、対象商品の発表文から抜いた売り文句の引用で始めます。引用を抜けない場合だけ商品名で始めます。`isHasumiCommentOpeningGrounded` が、冒頭に発表文の引用または商品名があることを確認し、焚き火・収納などカテゴリ共通の汎用文から始まるコメントは採用しません。
- **冒頭リストの商品名**: `resolveProductLabel` が、見出しの括弧内商品名、発表文の括弧内商品名、見出しの区切り部分、発表文の商品名表記・発売表現の順に実際の商品名を取り直します。ブランド名と同一、空、または「新商品」などの汎用語だけになる候補は採用しません。どうしても取り直せない場合だけ「ブランド名の新商品」とし、公開後確認で個別にチェックします。

#### 公開後の確認と修正手順

自動投稿の成否だけで完了とせず、公開ページの実物で次を確認します。

1. 投稿後に公開ページを開き、記事タイトル、アイキャッチ、商品ごとの見出し・公式写真・引用・ハスミコメント・アイコン、冒頭リストを確認します。取得したページが更新前のキャッシュである可能性がある場合は、再検証や時間をおいた再取得で、新しいコピーを見ているかも確認します。
2. 引用については商品ごとに、対象商品自身の発表だけから構成されているか、他商品の商品名・見出しが混ざっていないか、文末まで完結しているか、見出しの繰り返しになっていないかを見ます。
3. ハスミコメントについては、冒頭がその商品の売り文句の引用または商品名で始まっているか、無関係な汎用文になっていないか、体験を捏造していないかを見ます。
4. 冒頭リストについては、全商品が「ブランド名：実際の商品名」になっているかを見ます。ブランド名だけの重複表記があれば、本文見出しと発表文から商品名を取り直します。
5. 問題があれば、該当商品・該当箇所だけを microCMS の PATCH で修正します。本文全体を作り直したり、無関係な商品まで変更したりしません。PATCH 後は再取得して送信内容と一致することを確かめ、公開ページを再度開いて実物に反映されたことを確認します。
6. 公開ページで新しい内容が確認できるまでは「直った」と報告しません。キャッシュなどで旧文しか取得できない場合は、未確認であることと、取得できたコピーの状態を正直に報告します。

Amazon紹介に切り替わった週は、各商品に商品画像を2〜3点引用し、カスタマーレビューの要約を200〜300文字で載せます。リンクにはアソシエイトID `erogemusou-22` を付けます。変更する場合は `AMAZON_ASSOCIATE_TAG` を設定してください。同じ日付のAmazon紹介がすでにある週は、二重投稿しません。

### 1. microCMS の書き込み用 API キー

既存の `MICROCMS_API_KEY` は取得（GET）専用にしておき、投稿には別キーを使います。

1. microCMS 管理画面 → **API キー**
2. 権限に `blogs` の **POST** を含めたキーを発行
3. その値を `MICROCMS_WRITE_API_KEY` として `.env.local` と Vercel の Environment Variables に追加

`MICROCMS_WRITE_API_KEY` が無い場合は `MICROCMS_API_KEY` に POST 権限があれば、そちらで投稿します。

### 2. Cron シークレット

16文字以上のランダム文字列を `CRON_SECRET` に設定します。Vercel はこの値を `Authorization: Bearer ...` として Cron リクエストに付けます。未設定、または値が違うリクエストは記事を作りません。

### 3. 動作確認

本番の Cron は production デプロイでのみ動きます。投稿せずに中身だけ見る場合は次を実行します。

```powershell
curl -H "Authorization: Bearer <CRON_SECRET>" "https://<your-domain>/api/cron/new-camping-gear?dryRun=1"
```

`reason` が `dry_run` なら、その内容で投稿できます。新商品がない週は、応答のタイトルが `Amazon売上TOP5` になります。`amazon_bestsellers_unavailable` はランキングかレビュー要約を取れなかった週、`already_posted` は同じ日のAmazon紹介がすでにある週です。実際に公開するときは `dryRun=1` を外します。

ローカルの判定ロジックは `npm test` で確認できます。

## Firebase App Hosting（有料・参考）

Blaze プランが必要なため、無料運用には Vercel を推奨します。Firebase を使う場合は `apphosting.yaml` と `firebase.json` を参照してください。

## 参考

- [microCMS 公式ドキュメント](https://document.microcms.io/)
- [Vercel ドキュメント](https://vercel.com/docs)
- [Next.js on Vercel](https://vercel.com/docs/frameworks/nextjs)
