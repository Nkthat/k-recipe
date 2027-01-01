# K-recipe 全体監査と改修計画

## 対象と制約

- 対象ブランチ: `feature/meal-optimization`
- 監査時点: 2026-12-04
- ソース、設定、依存関係、Git 差分を調査した。秘密情報の値は読まず、外部サービス・本番 DB への書き込みは行わない。
- 着手前からの6ファイルの未コミット変更と未追跡の `k-recipe-source.zip` は保持する。

## 改修前に確認した根本課題

1. `src/app/api/generate/route.ts` は最大21食を単一の自由文 JSON LLM 呼び出しに依存し、料理、栄養・価格、材料、手順、材料集計までAIに委ねる。長い入出力と1回の不正出力で全体失敗する構造が、多食での遅延・トークン上限・失敗率の要因。実測ベースラインは未取得。
2. `src/lib/model.ts` は OpenAI/Google の鍵を前提とし、ローカル vLLM が第一選択ではない。カスタム OpenAI base URL の既定値もローカル互換 endpoint ではなく、`.env.example` に vLLM 設定がない。
3. JSONを正規表現で抽出し、Zod `.catch()` で不足値を空値/ゼロへ補正するため、不完全レシピを成功扱いし得る。出力検査は食数・一部重複・主食制約に限られ、アレルゲン材料のサーバー側検査はない。
4. 料理名・回数という明示制約がなく、指定料理回数はモデル指示任せ。クライアントにタコライス固有正規表現が存在する。任意料理の回数保証はできない。
5. 再抽選は一括の自由生成で、料理ID/カテゴリ/類似判定モデルがない。買い物リストの数量を文字列連結するため、数値・単位の集計や購入状態維持が不十分。
6. `src/lib/storage.ts` と pantry UI は localStorage 中心。Supabase は仮URL/キーで初期化するだけで Auth、ユーザーデータ表、RLS、移行は未実装。合言葉APIは秘密値をlocalStorage保存し、未設定時に全要求を許可するため認証ではない。
7. 生成APIにリクエストサイズ/レート制限がなく、一般例外詳細をクライアントへ返す。画像審査は常に承認、レビューAPIは入力検証・認証・原子的集計がない。
8. package.jsonにテスト基盤なし。Docker/Cloudflare/Vercel設定はリポジトリ直下にない。実行ログ、vLLM到達性、GPU構成、Vercel timeoutは未確認。性能原因の確定と目標達成判定には実機測定が必要。

## 改修計画

### Phase 0: ベースライン

監査文書を記録し、未コミット差分を保持したまま型チェック/build/lintとテスト環境を調べる。ローカルvLLMの到達性は秘密値を表示せず確認する。外部送信はしない。

### Phase 1: ドメインロジック

料理/食材の正規化、回数制約、アレルゲン安全ゲート、食数・重複・確定済み保護、献立集計を純粋関数に分離。数量は単位互換時のみ数値合算し、異単位/不明値を安全に保持する。出力スキーマを厳格化し、AIの価格/カロリー値を無条件に信用しない。モックテストを追加する。

### Phase 2: AIパイプライン

vLLM OpenAI-compatible endpoint を既定とするサーバー側環境設定を追加。多食は小さいバッチに分け、GPU競合を避け既定同時数を1に制限し、失敗部分のみ限定リトライする。出力トークンを制限し、構造化出力と厳格な検証を行う。料理カタログ優先はマイグレーション/データ投入前には有効化できないため、空カタログ時はAIへ安全にフォールバックする。

### Phase 3: Supabase Auth/RLS

アカウント用 migration SQL、RLS、Auth session、プロフィール・献立・レシピ・在庫・買い物データ層、重複防止付きlocalStorage移行を追加する。anon keyのみをブラウザーで使用し、service role/keyは公開しない。外部Auth/DB操作は行わない。

### Phase 4: 検証・運用

`npx tsc --noEmit`、`npm run build`、`git diff --check`、追加テストを実行。可能な場合は同一端末・モデル・条件で改修前後の複数回性能を測り、p50/p95と成功率を記録。手動設定と本番反映順を文書化する。

## この作業で実装した項目

- 暗黙のAI provider既定をlocal vLLMにし、`VLLM_*` と既存の `LLM_*` 変数を受け付ける。`.env.local` は `AI_PROVIDER` のみ `local` に変更し、秘密値は出力していない。
- 環境変数の互換性を確認。localは VLLM_BASE_URL→LLM_BASE_URL、LLM_MODEL_NAME→AI_MODEL、VLLM_API_KEY→LLM_API_KEY の順に解決する。OpenAI選択時は OPENAI_BASE_URL / OPENAI_API_KEY と AI_MODEL が引き続き使われる。.env の既存 LLM_* と .env.local の新旧変数が併存しても、Next.jsの優先順位で .env.local が優先される。値自体は記録していない。
- AI SDK構造化出力と厳格なスキーマを使う。不要なJSON見本、買い物リスト/食数ごとの合計のAI出力を除き、サーバーで買い物リストと合計値を作る。出力トークンを上限設定する。
- プロセス内GPUゲートを同時1件・待ち4件に制限し、過負荷・待ち時間超過・キャンセルを処理する。
- 純粋関数で料理名/材料名の正規化と類似判定、自由記述からの汎用料理回数抽出、指定回数の検証、除外料理、食数/連番検証、アレルゲン用語検査、費用/カロリー合計、単位が分かる材料量と買い物リストの集計を行う。
- 再抽選で対象外の全献立料理を除外する。指定料理数は保護された他の食で達成済みの回数を差し引いて再要求する。対象プランIDと確定状態を更新直前に再確認し、既存の確定保護を維持する。買い物のチェック状態と在庫相当のパントリー名を再計算時に維持する。
- パスコードをlocalStorageから除き、HMAC署名済みHttpOnly/SameSite Cookieへ交換。秘密設定がなければ外部ホスト/本番のAPIをfail closedにし、ループバック開発だけ許可。本文サイズ上限、簡易レート制限、エラー詳細の抑制も追加する。
- Supabaseの固定プレースホルダー値を削除し、公開可能URL/キーを環境設定から検証してクライアントを生成する。Auth/RLS前の画像審査・レビューAPIは危険な書き込みを行わないよう一時停止する。
- Supabase AuthのメールOTP UI、RLS保護された `user_app_state` への同期、空アカウントへの明示的ローカル移行/空開始、ログアウト時の端末状態消去を実装した。既存アカウント読込時はデータをローカルバックアップしてから復元する。
- プロフィール、献立/履歴、保存レシピ、買い物チェック、パントリー名を含むアカウント状態用RLS migration SQLを作成した。別端末同期はこの状態JSON行を使う。migrationは未適用。
- 履歴を端末内に最大20件保持し、献立タブから再表示/削除できるようにした。
- Node 20以降で純粋関数を一時ディレクトリへコンパイルして実行する、依存追加なしの `npm test` を追加した。
- パントリー品目へ任意の在庫量を保存できるようにし、旧形式の文字列配列を自動で読み替える。重量/容量/個数など単位が互換する場合だけ在庫量を買い物必要量から差し引き、数量なしは在庫あり扱い、単位不一致は差し引かない。アカウントJSON同期にも数量を含める。

## 未実装/未確認

- migration `202612040002_recipe_catalog.sql` に読み取り専用RLS付き `recipe_catalog` / `ingredient_catalog`、初期食材と7献立を追加済み。生成APIはDBを先に照会して60秒キャッシュし、DB未適用・取得失敗時は内蔵7献立へフォールバックする。Supabase ref `nxegihbkqezxblsvyjye` のAuth healthは応答、migration対象7表はRESTで全て404（DB上にないかREST未公開かは確定できず）。DB用preflightで直接確認する。migration適用後のDB経路、OTPログイン、RLS、同期/移行検証は未実施。ローカル実測は同梱カタログ経路。
- ローカル開発API実測（現コード）: 2人・1/3/7食は各HTTP 200、初回1食850ms、同一プロセスのキャッシュ後3食16ms・7食22ms。DBが未適用のため、この測定はDBの本番性能を示さない。指定料理タコライス1回、除外時0回もAPIで確認。
- vLLM AI-only実測: 1人・1食 HTTP 200 / 12.2秒。2人・3食の一括生成はHTTP 502 / 71.1秒で失敗。食単位の逐次生成へ変更後、カタログ対象外の和食・魚介2人3食はHTTP 200 / 34.0秒、各食869〜956出力トークン。新しいSDKの generateText(Output.object) はvLLM経由で NoObjectGeneratedError になったため、動作実績のある generateObject を維持（AI SDK 7の非推奨警告は残る）。測定条件が異なるため、これは厳密な前後比較ではない。
- AI-only 7食は、1食あたり約11〜12秒の現測定から60秒のRoute上限を超える可能性がある。標準条件の7食はカタログ経路で成功するが、カタログにない制約と料理を組み合わせた7食の成功は未検証。95%成功率はサンプル不足で判断できない。
- 食材マスターの別名をカタログ材料と余剰食材スコアに使い、分数・重量/容量/個数・大さじ/小さじの合算と、互換単位でのパントリー在庫差引を実装。レシピ量から購入パッケージ数への換算や献立の使い切り最適化は未実装。価格・栄養の値は初期カタログの推定値。
- Supabase Auth health は到達するが、user_app_state が404でmigration未適用。OTPログイン、RLSユーザー分離、端末移行、同期の実環境テストは未実施。ユーザーがSupabaseへmigration適用・OTP/redirect設定する必要がある。正規化アカウント表は作成されるが、同期コードはJSON状態表を使用する。
- vLLM GPUの観測値は利用率31%、メモリ10825/12282MiB。余裕が約1.4GiBのため生成ゲートは逐次実行のまま。Vercel複数インスタンス間の排他はない。Cloudflare/Vercelの本番環境変数・timeout・Tunnel経路はリポジトリ外のため未検証。
- 本番ビルドは成功。ローカル next start の保護APIは APP_PASSCODE 未設定時に503を返すことを確認（意図したfail-closed動作）。本番相当APIの生成テストは有効な本番用パスコード設定がないため未完了。

## 追加の失敗再現と修正（2026-12-04）

- ユーザーから環境変数とvLLM接続確認済みとの連絡を受け、稼働中vLLMを使って実際の `/api/generate` AI経路を再試験した。
- 失敗条件: 2人・和食・麺類・1食。HTTP 502、15.5秒。サーバーログと応答から直接原因は同一食内の料理名重複で、生成結果が最終制約検証で拒否されていた。一食ごとの生成後に再試行せず即座に失敗させていた。
- `src/app/api/generate/route.ts` を修正し、一食の生成直後に指定料理・除外料理・重複・アレルゲンを検証するようにした。違反した場合は料理名を再抽選除外に加え、違反内容もプロンプトへ添えて1回だけ再生成する。二度目も不正なら最終検証で拒否する。
- 修正後の同条件AI実測: HTTP 200、10.4秒、1食4品、買い物項目7件、料理名重複0件。別の修正後実行もHTTP 200、36.2秒（初回の構造化出力が不正で形式リトライが発生）。生成は確率的でサンプル数は少なく、成功率の判定には使えない。
- 同じ起動中にカタログ経路もHTTP 200、約0.8秒で応答。日本語レスポンス内容はPowerShellコンソール側の文字コード表示が崩れたため、計測値以外の文字列を証拠として扱っていない。

## Supabase・本番リリース事前確認（2026-12-04）

- Supabase project ref `nxegihbkqezxblsvyjye` のAuth healthは応答した。migration対象7表（5 user data + 2 catalog）のREST問い合わせは全て404。これはDB上で未作成かREST未公開かを区別しない。refから本番/開発区分は判定できず、DB URI・Supabase CLI・Management API tokenも設定されていないため、全public schemaと既存データは直接確認できていない。DashboardのSQL Editor用preflightを作成した。
- 2本のmigrationをレビュー。account migrationは5ユーザー表に `auth.uid() = user_id` のCRUD RLS、カタログmigrationは2表にread-only RLSを設定。account tablesはPUBLIC/anon権限を剥がしauthenticatedの必要権限だけを付与する。既存名との衝突を避ける専用trigger function、policy/triggerの再実行安全性を追加。いずれも外部DBには未適用。
- `ingredient_catalog` seedは37件、`recipe_catalog` seedは7件。にんじん・トマトの基準単位をgへ修正。品質の未解決点は7レシピに限られる候補不足、価格/カロリーの推定値、実データ上でのアレルゲン/材料カタログ整合の未測定。適用後のseed・RLS検証SQLを用意。
- ローカルvLLM URLはremote HTTPS `/v1` と確認。Cloudflare Access service tokenとVercel environmentは未設定。model resolverにCloudflare service token header、production HTTPS必須、片方だけの資格情報を拒否する設定を追加して自動テストした。Cloudflare/Vercel越しのlive接続は未検証。
- API実測: 1人/2人 × 1/3/5/7食のcatalog fallback経路は8/8 HTTP 200。初回945ms、以降8〜17ms。AI-only和食麺類2人1食は14.8秒、HTTP 200。AI生成成功率は少数試行のため算出・判定しない。
- 保存レシピの材料名を次回生成時のreuse候補に渡す処理とテストを追加。保存料理そのものの自動挿入機能はない。
- `supabase/RELEASE-CHECKLIST.md` に初心者向けDashboard手順、OTP/Redirect URL設定、RLSの2ユーザー試験、環境変数、rollbackを整理。`supabase/release/00_preflight.sql` / `20_verify.sql` は読み取り専用、`90_disable_seed_catalog.sql` はseedを削除せず無効化する。
- `k-recipe-source.zip` は保持したまま`.gitignore`へ追加。`.env*`（`.env.example`以外）、`.next`、`node_modules`、`.vercel`、`*.tsbuildinfo`のignoreを確認。変更はstage/commitしていない。

## 検証結果

改修前は `npx tsc --noEmit` と `npm run build` が成功。改修前 `npm run lint` はエラー3件（献立APIのprefer-const 2件、React effect 内setState 1件）と警告10件。

改修後の最終検証:

- npm test: 35 tests passed (domain/schema/localStorage/catalog, aliases, retry input, pantry quantities, servings/meal-count matrix, saved-recipe ingredient reuse, and Vercel/Cloudflare provider configuration). Separate live local API tests exercised the vLLM and catalog paths; Supabase table/RLS/Auth sync integration remains unavailable because migrations are unapplied.
- `npx tsc --noEmit`: passed.
- `npm run build`: 最終変更後にNext.js 16.4.6で成功。
- `npm run lint`: passed.
- `git diff --check`: 最終変更後に成功（Gitの既存LF/CRLF通知のみ）。

| 経路/条件 | 改修前 | 今回の実測 |
|---|---:|---:|
| AI-only 1人・1食 | 14秒（利用者報告） | 12.2秒、HTTP 200 |
| AI一括 2人・3食 | 22秒で失敗（利用者報告） | 71.1秒、HTTP 502 |
| AI分割 2人・3食 | — | 34.0秒、HTTP 200（異なる和食・魚介条件） |
| AI-only 2人・和食麺類1食（修正前） | — | 15.5秒、HTTP 502（同一食内の料理名重複） |
| AI-only 2人・和食麺類1食（修正後） | — | 10.4秒、HTTP 200（4品、重複0件） |
| カタログ標準 2人・1食 | — | 850ms、HTTP 200（DB未適用時のローカルデータ） |
| カタログ標準 2人・3食 | — | 817ms初回 / 16msキャッシュ後、HTTP 200 |
| カタログ標準 2人・7食 | — | 18〜22ms、HTTP 200（キャッシュ後） |
| 1/2人 × 1/3/5/7食API matrix | — | 8/8 HTTP 200、初回945ms、以降8〜17ms（カタログ経路） |
| AI-only和食麺類 2人・1食 | — | 14.8秒、HTTP 200、4品（成功率判定にはサンプル不足） |
| パントリー数量差引 | — | 35 tests内で互換単位・全量充足・単位不一致を確認 |
| 生成成功率 | 未計測 | サンプル不足のため未判定 |

## Supabase実環境確認（2026-12-04）

- 利用者がDashboardで確認した唯一のK-recipe用プロジェクト `k-recipe-app`（ref: `nxegihbkqezxblsvyjye`）を継続利用する。既存の `recipes` / `reviews` は存在し、両方0件、新設予定の7表は存在せず、Dashboardのmigration履歴もない。
- CLIをdev dependencyとして追加し、`supabase init` を実行した。`supabase/config.jsonc` はローカル設定のみで、DBへの変更はない。
- CLI login後に `nxegihbkqezxblsvyjye` をlinkし、CLIは `k-recipe-app` / `production` / Tokyo (`ap-northeast-1`) と確認した。適用前のremote migration履歴は0件、7対象表とCLI履歴表は未作成だった。
- 適用前にpublic schemaとpublic dataの論理バックアップを取得し、repo外の `%LOCALAPPDATA%\k-recipe-backups\nxegihbkqezxblsvyjye-before-202612040001` に保存。`public-schema.sql`、`public-data.sql` と適用後比較用schema dumpを保持。Supabase CLI dumpはauth/storage管理schemaを除外するが、今回のmigrationはpublic schemaだけを変更する。利用者Dashboardで既存recipes/reviewsとも0件、SQLでも0件を確認。
- SQLの影響範囲と既存object名を最終確認後、直前のdry-runで承認対象2本のみを再確認。最初のpushはCLI agent-mode保護で拒否され変更なし。その後、通常確認プロンプトでref/name/2ファイルを照合して実適用した。
- 適用後のremote migration履歴は `202612040001` / `202612040002` ともapplied。5つのユーザーデータ表と2つのカタログ表を確認。RLSは7/7有効、policyは7件（owner-only CRUD 5、catalog SELECT 2）。anonのユーザーデータreadは拒否、カタログreadのみ許可。recipe 7件、ingredient 37件、献立seedが参照する未登録食材0件。REST anon readは両catalogともHTTP 200、件数37/7。
- 既存 `recipes` / `reviews` は適用前後のschema dumpで各DDL/権限/RLS関連セクションが同一（SHA-256 prefix: recipes `154c4ca182053282`、reviews `eaf9b1ae37e6a151`）。row countは引き続き各0、RLS policy数も適用前後0。migration SQLは両表を参照/変更しない。
- `20_verify.sql` 初回は `pg_tables.table_name` の誤記で失敗。read-only SQLを `tablename as table_name` に修正して再実行し成功。別集計でも全値を確認。Auth settings read-only endpointはemail=true、autoconfirm=false。OTP送信/受信、実ユーザーRLS分離、アプリ同期はまだ操作していない。
- migration 2本を確認。作成対象は account data 5表と catalog 2表のみ。`recipes` / `reviews`へのSQL参照、DROP、ALTER、データ変更はない。account表はRLS有効、`auth.uid() = user_id` の行条件、authenticated CRUD。catalogはRLS有効、anon/authenticated SELECTのみ。seedはingredient 37件・recipe 7件のID upsert。
- `npm test`: 35/35 pass。`npx tsc --noEmit`, `npm run lint`, `npm run build`, `git diff --check` もpass。Remote Supabase schema/role/policy/catalog checks pass; OTP mail delivery and authenticated two-user/device sync remain manual verification.

測定はローカルWindows開発環境、同じ稼働vLLMを使用。利用者報告と今回の条件は同一ではない。カタログ経路はSupabase migration未適用のため、ローカル同梱データを使用した。

## 手動設定と本番反映順

1. `.env.local` / Cloudflare Tunnel / Vercel server environmentで `AI_PROVIDER=local`、`LLM_BASE_URL`（または`VLLM_BASE_URL`）、`LLM_MODEL_NAME`（または`AI_MODEL`）、必要ならサーバーだけの `LLM_API_KEY`（または`VLLM_API_KEY`）を確認する。
2. Tunnel/productionで使う場合は十分強い `APP_PASSCODE` を設定する。未設定の外部アクセスは拒否する。ローカルループバック開発ではパスコードなしの生成を許可する。
3. Auth settingsはemail対応、autoconfirm無効を確認。次は開発者が `npm run dev` でローカルアプリを起動し、Supabase **Authentication → URL Configuration** に `http://localhost:3000/**` が許可されているか確認する。テスト用メールアドレスでOTPリンクを受信して本人が開き、端末データ移行と別ブラウザ/端末同期を試す。具体手順は `supabase/RELEASE-CHECKLIST.md` を参照。
4. Vercelへのdeployは未実施。実環境経路は別途確認後に判断する。既存recipes/reviewsのRLSは本承認範囲外のまま維持する。

## 受け入れ基準

## 実ブラウザでの認証・献立生成問題（2026-12-04）

- 修正前にChromiumで実画面を再現。未ログイン状態でもプロフィール確認条件が `!profile.confirmed` だけだったため、初回描画後に「食卓のプロフィール」が出ていた。Auth状態と保存データ取得が画面遷移をゲートしていなかった。
- 修正前の実操作でカタログ経由の3食生成はHTTP 200、API 823ms（Nextログ797ms）、ブラウザ操作全体1,059ms。希望料理を指定した再抽選ではカタログ対象外となりAIへフォールバック、vLLMがHTTP 502、API 766msでエラー表示。サーバーログは `AI_APICallError` / `statusCode: undefined`。この実行は短時間で失敗が表示され無限待機にはならなかったが、ブラウザFetchとAI複数食逐次生成に総合期限がなく、応答が停止した場合はspinnerが解除されない構造だった。
- `AccountGate` をページ全体へ追加。Auth確認中・アカウントデータ復元中はローディング画面、未ログインはOTPログイン、新規/既存データなしは端末データ移行の選択、既存行はremote状態を復元してメイン画面へ進む。別アカウントへ移るときは旧データをバックアップ・同期後に画面を切り替える。ログアウト時のバックアップ削除を廃止し、アカウント別キーを維持。
- プロフィールは初回利用アカウントでのみ自動表示。献立生成と再抽選に45秒のブラウザ期限、取消操作、時間超過メッセージを追加し、API側AI生成にも50秒の総期限を設定。全処理のfinallyでloading/re抽選表示を解除する。
- AI接続失敗ログに原因Error名とNodeの安全なエラーコードを追加し、接続原因を識別できるようにした。URL・キー・エラーメッセージ本文はログに含めない。
- 修正後、Chromiumでページ初期表示と更新を実施。未ログイン画面が表示され、プロフィールモーダル0件、Console error 0件。更新後もログイン画面で、ローカル保存キー `k-recipe:kondate:v1` の存在を確認（値は出力・変更せず）。
- OTPメールを受信してリンクを開く実操作はユーザーのメール操作が必要なため未実施。よってログイン後の初回プロフィール、既存ユーザー復元、別ユーザー切替、実アカウントRLS/端末同期、ログイン状態での全食数ブラウザ行列、および修正後の実ブラウザでのAIタイムアウトUIは未検証。修正前に確認済みのカタログ/AI API実測値は上記。
- `npm test`: 35/35 pass。`npx tsc --noEmit`: pass。`npm run lint`: pass。`npm run build`: pass（Next.js 16.4.6）。Supabase、本番DB、git push、デプロイへの追加変更なし。

秘密情報を含めず、再抽選対象外/確定済み献立を競合更新で上書きしない。指定料理数・アレルゲン禁止・食数はサーバー検証する。不正JSON/AI接続失敗を成功扱いしない。DB変更はユーザーが明示承認した上記2 migrationのみ。既存 `recipes` / `reviews` およびそのRLS policyは変更しない。
