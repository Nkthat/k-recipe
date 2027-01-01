# K-recipe Stage 3.12.3–3.14 統合検証報告
作成日: 2026-12-16

## 実測結果

| 項目 | Stage 3.12.2 | Stage 3.12.3–3.14 Offline | Mock |
|---|---:|---:|---:|
| 固定75操作の一致 | 15/75 (20.0%) | 65/75 (86.7%) | 65/75 (86.7%) |
| 45工程の完全一致（操作集合） | 7 | 32 | 32 |
| 期待外操作 | 0 | 5 | 5 |
| 構造整合性エラー | 0 | 0 | 0 |
| ロールバック | — | 0 | 0 |
| 固定参照（既存メタデータ） | 182 | 182 | 182 |
| 一意参照（既存メタデータ） | 158 | 158 | 158 |
| レシピ / 工程 | 13 / 139 | 13 / 139 | 13 / 139 |
| 未解決候補 | — | 33 | 33 |
| 条件付き分岐 | — | 5 | 5 |
| 新規合成レシピの評価（非盲検） | — | 25/25 | 25/25 |
| AI呼び出し・採用 | — | 0 / 0 | 29 / 0 |

旧基準の数値ゲートは達成。+50操作、+66.7ポイント。新規18テストPASS、復元した過去パッチを含む537テストPASS（旧519 + 新18）。Node v24.24.0、Linux。数値ゲートは本番安全性とは別。

## 実装
- scripts/world-food-stage314-core.mjs: 新規独立状態管理。旧エンジンの import・実行なし。入力の食材メタデータと工程原文から順序どおりに状態を生成。食材ID、容器、内容物、混合物、処理指示、部分割当、条件分岐を扱う。工程前後のスナップショット、出典と引用位置、未解決理由を保存。操作ごとのドラフトを整合性検査し、採用時のみ確定台帳へ追加。
- scripts/world-food-stage314-client.mjs: OpenAI互換 vLLMのJSON候補。候補引用、位置、操作名、既知の食材ID、根拠・現在文脈をチェックし、同一状態更新関数に通す。条件未確定、存在しない対象、偽引用、失敗時は採用しない。Mockは実AIではない。単体テストでは妥当な根拠を持つ候補の採用も確認。
- scripts/world-food-stage314.mjs: 独立解析の新規入口。既存の旧スクリプトは従来の回帰試験・比較のため保持。旧エンジン呼び出しではなく、固定入力の投影を使用。
- fixtures/world-food-stage3113-gold.json: 元の45工程/75操作フィクスチャ（バイト不変）。
- scripts/world-food-stage314-fixed-evaluate.mjs: Stage 3.12.2 の評価器とバイト一致。stage3122_state は評価互換用の出力名であり、旧状態の読み込みではない。
- fixtures/world-food-stage314-input.json: Stage 3.12.2 の検証結果から原文、原典revision、初期食材情報、固定参照のみを抽出。旧状態・旧台帳・旧解析操作は含まない。139原文をSnapshotの保存済み原典と照合。182参照/158一意参照は既存参照ラベルを維持した値であって、再参照解決精度の新規測定ではない。
- fixtures/world-food-stage314-holdout.json: 固定評価外のオリジナル合成レシピ6件、25期待値（操作・対象・条件付き・否定・未解決）。新規ケースだが開発者作成、盲検・外部独立データではない。
- stage314-web/index.html: 実データ埋め込み型のダッシュボード。インターネット不要。Offline/Mockの切替、工程検索、期待/実際/不足、工程前後の容器・食材状態、根拠、未解決を表示。管理プレビューのChromeで表示・機能確認済み。別の検証用ホスティングへの同期はTLS証明書エラーで失敗したため未公開。
- Apply-Stage314.ps1: 事前にハッシュ照合、ファイル衝突検査、上書き時バックアップ。既存gold異なる場合は中断。
- scripts/world-food-stage314-review.ps1: 自動検証、全ログとマニフェストのZIP作成、任意のLive実行・ローカルブラウザー起動。
- stage314-review: 実行ログ、詳細マニフェスト、工程別結果JSON、旧比較結果、ソース来歴。
- PATCH-MANIFEST.json: 配布ファイルのSHA-256。

## ローカルでの反映（Windows PowerShell）
ZIPをプロジェクト外で展開。Node.js 20以降（検証はv24）。
```powershell
cd C:\path\to\K-recipe
$zip = "$HOME\Downloads\k-recipe-stage314-integration-patch.zip"
$dest = Join-Path $env:TEMP ("k-recipe-stage314-" + (Get-Date -Format yyyyMMdd-HHmmss))
Expand-Archive -LiteralPath $zip -DestinationPath $dest
powershell -NoProfile -ExecutionPolicy Bypass -File "$dest\Apply-Stage314.ps1" -ProjectRoot (Get-Location).Path
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\world-food-stage314-review.ps1 -OpenDashboard
```
検証結果は stage314-local-review-<timestamp>.zip にまとめる。チャットに長いログを貼らず、そのZIPを添付してください。

実AIも試す場合（APIキーは既存環境変数を使用するか、入力画面で非表示入力）:
```powershell
$env:STAGE310_MODEL = "Qwen/Qwen2.5-7B-Instruct-AWQ"
$env:STAGE310_ENDPOINT = "http://127.0.0.1:8000/v1/chat/completions"
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\world-food-stage314-review.ps1 -Live -OpenDashboard
```
PowerShell実行環境がこのLinux環境には無いため、PS1の実機動作は未検証。Nodeの検証コマンド自体は実行済み。

## 未達成・既知の限界
- 75操作評価は操作タイプ（集合）の一致率で、対象・量・容器・最終状態の完全精度は未測定。5件の期待外操作、10件の不足が残る。条件付き操作は意図的に未確定として計上しない。
- 代名詞、複数候補の食材、代替選択、複数容器、混合物の部分移動（割当量が不明）、分量の質量保存、対象の過不足は引き続き不完全。量の分割・消費の厳密な実数量計算は未実装。構造整合性0件は意味的正しさや質量保存を保証しない。
- 合成データ25/25は開発用検証であり、未知の実レシピでの一般化は未確認。
- Live vLLMは現在環境から利用不可（127.0.0.1:8000 ECONNREFUSED）。Mockでは採用0件、独立単体テストの妥当候補で採用1件を確認。本物のAIによる精度向上、速度、安定性は未確認。
- 本番のNext.js献立生成UI/APIへの統合、npm build、Supabase、GitHub mainへのpush、デプロイは未実施。本番反映保留。
- 次の品質ゲート: 独立人手ラベル付き実レシピ、工程ごとの対象/容器/前後状態、数量保存の評価; Live Qwen比較; 本番統合・E2E。
