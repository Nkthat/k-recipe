# Supabase・本番リリース準備

## 現在の確認結果

- Dashboard確認結果: 唯一のK-recipe用Supabase project `k-recipe-app`（ref `nxegihbkqezxblsvyjye`）を継続利用する。既存 `recipes` / `reviews` はそれぞれ0件。新設予定7表とDashboard migration履歴は存在しない。
- Supabase CLIでproject link済み。対象は `k-recipe-app` (`nxegihbkqezxblsvyjye`)、Northeast Asia/Tokyo (`ap-northeast-1`)、production。migration `202612040001` / `202612040002` はapplied。
- 適用前にpublic schema/dataの論理backupをrepo外の `%LOCALAPPDATA%\k-recipe-backups\nxegihbkqezxblsvyjye-before-202612040001` へ取得。CLI dumpはAuth/Storage管理schemaを除外するが、今回の変更範囲はpublic schemaのみ。復旧はDashboardのDatabase → Backupsから適用前時刻へPITR（利用可能な場合）を優先。public dumpからの復元は破壊的な上書きにならないよう、新規の隔離projectで行う。
- `20_verify.sql`で新設7表、RLS、policy、seedを確認。食材37・料理7、seedの未登録食材0。全7表RLS enabled、7 policy（ユーザー表own-row CRUD 5、catalog SELECT 2）。anonはユーザーデータを読めず、catalogはanon read-only。Auth settingsはemail support有効、autoconfirm無効。
- `recipes` / `reviews`は適用前後で0件、RLS状態とschema dump内の定義/権限セクションが同一。既存policy数は両方0のまま。今回のmigrationは既存2表を変更していない。
- カタログREST APIはanon keyでingredients 37件、recipes 7件をHTTP 200で返すことを確認。実OTPメール受信、authenticated RLS分離、アカウント同期は未実施。

## 残る手動検証: Authと端末同期

`.env.local`のSupabase接続はこのproduction projectを参照しているため、以下はproduction Auth/DBにテストアカウントとテスト状態を作成します。Vercelへのdeployは不要です。実メールを受信できるテスト用アドレスを使い、既存の個人データは同期しないでください。

1. Dashboard **Authentication → URL Configuration** でRedirect URLsに `http://localhost:3000/**` が登録済みか確認し、未登録なら追加する。production Site URLは変更しない。
2. リポジトリで `npm run dev` を起動し、`http://localhost:3000` を開く。アプリの **アカウント同期** からテスト用メールAへログインリンクを送り、メール内リンクを同じローカルURLで開く。
3. 端末データの選択画面で、既存データを使わないテスト用localStorage状態を選んで移行する。プロフィール条件またはパントリーに一意なテスト値を保存する。同じアカウントAを別のブラウザプロファイル/端末で開き、同じ値が読み戻ることを確認する。
4. 別のブラウザプロファイルでテスト用メールBを登録し、空状態を選ぶ。Aのテスト値が見えないことを確認し、Bだけの値を保存する。Aへ戻り、Bの値が見えないことを確認する。
5. A/Bをそれぞれ再ログインして同期を確認後、Supabase **Authentication → Users** から該当するテストアカウントだけを削除する（Auth user削除はそのuser_idのアプリ状態もcascade削除する）。productionでのテストデータを残す場合はこの操作を省く。
- migrationは2本。1本目は5つのユーザー別データ表、2本目は読み取り専用カタログとseed。アプリ同期はユーザー別データを `user_app_state` のJSON行に保存し、他の4つの正規化表は現行同期コードでは書き込まない。
- seedは食材37件、献立7件。ジャンルごとの候補が少なく、条件によってAIへフォールバックする。カロリー/価格は家庭向け概算。`ingredient_catalog` の基準単位をレシピseedの代表的な量に合わせ、にんじん・トマトはgへ修正した。
- Cloudflare/Vercel連携設定はこの環境に存在しない。アプリはHTTPSのvLLM OpenAI-compatible URLとCloudflare Access service tokenヘッダーを扱える。Vercelの実環境経路はまだ未測定。

## CLI接続・適用記録

再dry-runは承認対象2本だけを提示。初回pushはCLI agent-mode保護で何も変更せず停止した。その後、interactive confirmationで対象refと2本のファイル名を照合し、明示承認に基づいて適用した。remote履歴で両versionがappliedと確認できる。

## migrationと既存データへの影響

1. `202612040001_account_data.sql`
   - `user_profiles`, `meal_plans`, `saved_recipes`, `pantry_items`, `user_app_state` を作る。
   - 各表にRLSを有効化し、`auth.uid() = user_id` をSELECT/INSERT/UPDATE/DELETEの条件にする。
   - `public`, `anon`, `authenticated` の既存権限を外してから、`authenticated` に必要なCRUDだけを付与する。
   - 更新日時用の専用trigger functionとtriggerを作る。別表や既存行を更新/削除しない。
2. `202612040002_recipe_catalog.sql`
   - `ingredient_catalog`, `recipe_catalog` と読み取り用RLSを作る。`anon` と `authenticated` はSELECTだけ。
   - 食材37件、献立7件をID指定でupsertする。同じIDのデータがあれば値を更新するため、適用前にDashboardの `00_preflight.sql` で衝突と既存テーブル構造を確認する。

どちらも対象名の既存テーブルがあれば、そのまま進めないでください。`CREATE TABLE IF NOT EXISTS` は既存列の不足を修復しません。1本目の既存テーブルはポリシー/権限/triggerにも影響し得ます。2本目はseed IDと衝突するレシピ・食材を上書きします。

## 管理画面での適用手順

1. Supabase Dashboardを開き、左上のorganizationとproject nameを確認する。project ref `nxegihbkqezxblsvyjye` が意図したプロジェクトと一致することを確認する。CLIではproduction環境と判定されている。
2. 左メニュー **SQL Editor → New query** を開き、`supabase/release/00_preflight.sql` の全体を貼ってRunする。
3. 7つの対象表がすべて `already_exists = false` であることを確認する。1つでも `true` なら停止し、列情報と既存用途を調べる。public schema内の既存テーブル一覧も確認し、ユーザー作成表と名前衝突がないことを確認する。
4. Authのemail providerはread-only設定確認で有効（email supported=true、autoconfirm=false）。ローカル検証では**Authentication → URL Configuration** のRedirect URLsに `http://localhost:3000/**` があることだけ確認し、production Site URLをlocalhostへ変更しない。`redirectTo` はallowlistに一致する必要がある。詳細は[Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)を参照。
5. **migrationはSQL Editorから直接実行せず、CLIで適用する方法を推奨する。** SQL Editorで実行するとremote migration historyに記録されず、後の`db push`とずれるため。このリポジトリにはCLIをdev dependencyとして導入し、初期化済み。
6. 実施済み。接続先は `k-recipe-app` (`nxegihbkqezxblsvyjye`)、CLI上production。
7. 実施済み。remote migration履歴に両version記録済み。再dry-runは承認対象2本のみを表示した。
8. 明示承認後、確認プロンプトから2本を適用済み。再適用しない。手動SQL適用ではなくCLIを使い、migration ledgerと一致している。
9. `supabase/release/20_verify.sql` を実行する。期待値はingredient 37、recipe 7、ユーザーデータ表は初期状態で0。全ユーザー表でRLSがtrue、カタログ2表はread-only policyのみ、ユーザーデータ表はauthenticated向けown-row CRUD policyのみであることを確認する。未登録材料が0件であることも確認する。
10. 開発環境のPreview URLに開発SupabaseのURLとpublishable keyだけを設定し、Preview deploymentが後日承認された後に検証する。service-role keyは設定しない。2つの別メールアカウントで認証し、Aの端末データ移行・同期を行う。Bの別ブラウザプロファイルではAのデータが見えず、Bのデータを作った後もAから見えないことを確認する。ログアウト後に端末のAデータが残らないことも確認する。
8. 開発Previewで1人/2人それぞれ1/3/5/7食を作る。次にプロフィール要望へ `2食 肉じゃが` のように指定し、必要回数だけ含まれるか確認する。別の未確定食を再抽選して指定料理が余分に増えないこと、確定した食を再抽選できず他の食の再計算でも保持されることを確認する。
9. 1食を確定したあと、他の食でその食材名を優先して使うことを確認する。保存レシピを1件保存し、次回生成でその材料がreuse候補になることを確認する（料理自体の自動挿入ではない）。アレルゲンを指定し、材料と料理手順に含まれないことを確認する。
10. パントリーで `にんじん=200g` を登録し、必要量500gなら買い物リストに300gと出ること、500g以上なら買い物不要、g/mlなど単位が合わない場合は元の必要量を維持することを確認する。
11. AI-onlyの生成条件も数回実行して成功/失敗/時間を記録する。標準カタログ経路の8/8結果をAIの成功率と混ぜない。7食AI-onlyは60秒制限内で通らない可能性がある。
12. OTP、他ユーザー拒否、同期、localStorageからの明示的移行、全生成条件を開発環境で確認してから、本番設定を別途レビューする。本番URL/環境変数/migrationへの反映はこの作業では行わない。

## 認証・RLS検証の注意

SQL Editorは管理権限で実行されるため、そこで他ユーザーの行が見えないことを確かめてもRLS検証にはなりません。必ずアプリから別々のauth userとして操作してください。最小確認は、Aが`user_app_state`を作成、Bが自分の空状態だけを取得、BからAのuser_idを指定した読み書きが拒否されることです。migration後のpolicy定義は `20_verify.sql` でも確認できます。

## seed品質確認

`20_verify.sql` は行数、ジャンル別レシピ数、レシピ材料のマスター漏れ、RLS、policyを出力します。食材の別名と単位は初期値です。7献立のみなので、多食・狭いジャンル・詳細条件ではAIへフォールバックします。価格/カロリー精度は実売価格や栄養DBで校正していません。seedを本番コンテンツとして扱う前に料理監修者が材料・手順・アレルゲン・価格を確認してください。

## VercelとCloudflare Tunnelの設定対応

VercelのPreview/Production environmentにそれぞれ登録します。

| 変数 | Vercelに設定する値/用途 |
| --- | --- |
| `AI_PROVIDER` | `local` |
| `VLLM_BASE_URL` | Cloudflare TunnelのHTTPS URLに `/v1` を付けた値 |
| `LLM_MODEL_NAME` | vLLM `/v1/models` が返すserved model ID |
| `VLLM_API_KEY` | vLLM側 `--api-key` と同じ秘密値 |
| `CLOUDFLARE_ACCESS_CLIENT_ID` / `CLOUDFLARE_ACCESS_CLIENT_SECRET` | Cloudflare Access service token。両方設定するか両方省略。サーバー環境のみ |
| `APP_PASSCODE` | 十分にランダムなサーバー専用値 |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 対応する環境のSupabase URLとpublishable key |

`NEXT_PUBLIC_`の2値はブラウザーへ公開されるためpublishable keyだけを使い、secret/service-role keyは置きません。LLM/Cloudflare Access/APP_PASSCODEは `NEXT_PUBLIC_` を付けずサーバー側だけに設定します。Cloudflare TunnelはvLLMのlocalhost:8000をHTTPS hostnameへ結び、Cloudflare Accessでservice tokenを要求します。アプリのLLM呼び出しが `CF-Access-Client-Id` / `CF-Access-Client-Secret` とvLLM bearer keyを送る構成です。

VercelはProductionとPreviewの環境変数を別々に選べます。値を変更した後は新しいdeploymentが必要で、既存deploymentには反映されません。設定画面のEnvironmentごとに、対応するSupabase projectを使っていることを再確認してください。[Vercel Environment Variables](https://vercel.com/docs/environment-variables)

Vercel側の変数値とTunnel経路は未確認です。開発Previewで `/v1/models` と実際の生成を測り、Cloudflare AccessログとvLLMログで認証済み要求だけが届くことを確認してください。Cloudflareのservice tokenはDashboardの **Zero Trust → Access controls → Service credentials → Service Tokens** で発行します。発行時のIDとSecretは一度だけ安全に保管し、期限/rotationを管理してください。[Cloudflare Service Tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)。Productionはその後に設定します。

生成Routeは `maxDuration = 60` 秒を宣言しています。Vercel Dashboardの**Settings → Functions → Function Max Duration**と契約/Fluid compute上限が60秒を許可することを確認します。AI-onlyの多食は逐次生成で60秒を超える可能性があり、カタログ経路と同じ性能保証はありません。[Vercel Function Duration](https://vercel.com/docs/functions/configuring-functions/duration)

## ロールバック

- 失敗時はまずVercelのDeployment画面から直前の正常デプロイへ戻し、AI環境変数が原因なら直前値に戻して再デプロイする。ユーザー同期が失敗する場合はアプリの同期機能を一時停止し、DB内のユーザーデータ表は保持する。
- catalog seedだけが問題なら、旧アプリへ戻してから `supabase/release/90_disable_seed_catalog.sql` を実行する。seed行を削除せずinactiveにするため、再有効化と調査ができる。
- account migration後にアプリを戻す場合、テーブルやAuth userを削除しない。新旧アプリの読み書き互換を確認し、ユーザーデータを保持したまま修正版を出す。`DROP TABLE` はこのrollback手順に含めない。
- 適用前に対象表がすべて存在しないことを確認できた開発環境に限り、誤適用直後でデータ/ユーザーが一切作られていない場合は、Supabase管理者が依存trigger/policy/functionを確認した上で手動削除できる。通常の戻し方としては推奨しない。

## Gitリリース対象

変更はまだstage/commitしていない。レビュー後はソース、テスト、migration、`supabase/release/*.sql`、この手順書、`.env.example`、`.gitignore` を対象とする。CLI設定の `supabase/config.jsonc` と、CLIをdev dependencyで導入した場合の`package.json`/`package-lock.json`も対象。`.env` / `.env.local`、`.vercel`、`.next`、`node_modules`、`*.tsbuildinfo`、`k-recipe-source.zip` は含めない。`k-recipe-source.zip` は作業ディレクトリに保持したまま `.gitignore` で除外する。

## 未検証項目

- Supabase production migration、public schema、RLS policy、seed、anon catalog読取: 確認済み。実OTPメール受信、authenticatedユーザー分離、実ブラウザ間同期は上記の利用者操作待ち。
- Vercel環境変数の登録とCloudflare Tunnel/Access越しの生成: Vercel/Cloudflare管理者操作待ち。
- AI-only生成成功率: 修正後の実測サンプルが少ないため判定不能。標準カタログ経路の成功率をAI成功率と混同しない。
- 保存レシピは保存され、材料を次回生成のreuse候補に含める。保存した料理自体を献立へ自動挿入する機能はない。
- この設定/権限設計は[Supabase RLS公式ガイド](https://supabase.com/docs/guides/database/postgres/row-level-security)の「各表でRLSを有効化し、クライアントrole権限をrevoke後、必要権限とpolicyのみgrantする」手順に合わせた。実テストは開発DB適用後に実施する。
