# K-recipe Stage 3.14.1 — Live診断・状態解析修正
2026-12-17

## 添付のWindows検証ログで確認できた事実

- Stage 3.14: 自動18件、回帰537件、Offline/Mock 65/75、整合性エラー0件。
- Live: AI呼び出し29件・エラー29件・採用0件、解析本体70.2391ms、quality_gate=false。
- 旧クライアントは例外内容を破棄して件数のみ記録していた。ログから特定の根本原因（接続拒否・認証・モデル不一致・HTTP等）は確定できない。
- 実際のvLLMはユーザーのWindows/WSL/Docker環境にあり、この開発環境からアクセスできない。

## 修正内容

- /v1/models事前確認、設定モデル完全一致を確認。モデル未指定かつ1モデルのみの場合のみ自動選択。
- /v1、/v1/chat/completions、ルートURLを正規化。Bearer認証。無効URLやURL埋込資格情報を拒否。TLS検証を無効化しない。
- HTTPステータス、ネットワークエラー、タイムアウト、JSON/スキーマ不正、出力切断を分類。
- 接続/認証/HTTP等の障害が起きた時点で実HTTPリクエストを打ち切り、従来の決定論的結果にフォールバック。ただしLiveゲートはFAIL。
- 正常応答のJSONと全体がコードフェンスのJSONを受理。候補ID・原文・状態・条件の既存検証を維持。
- ログにAPIキー、Authorizationヘッダー、サーバー生応答、要求内容、例外の生メッセージを保存しない。
- タイムアウトの初期値60秒（STAGE3141_TIMEOUT_MSで1000〜300000ミリ秒指定可）。自動再試行なし。
- 火加減の操作「put/place over low heat」を食材移動と誤認しない。
- 明示された混合物の移動元を、現在のアクティブ容器より優先する。
- 実HTTP通信回数とエンジンの論理的AI呼び出し件数を区別。固定評価と合成評価の通信エラーをともにLiveゲートへ反映。
- Stage 3.14の既存結果を保持し、新しいstage3141-reviewへ出力。新ダッシュボードは最新のLive結果が存在する場合のみ比較に表示。

## 実測（開発環境: Node v24）

| 項目 | Stage 3.14実測 | 3.14.1 Offline | 3.14.1 Mock |
|---|---:|---:|---:|
| 操作一致 | 65/75 | 66/75 | 66/75 |
| 期待外操作 | 5 | 2 | 2 |
| 完全一致工程 | 32/45 | 35/45 | 35/45 |
| 整合性エラー | 0 | 0 | 0 |
| 参照/一意参照 | 182/158 | 182/158 | 182/158 |
| 合成ケース期待 | 25/25 | 25/25 | 25/25 |

追加テスト15件、現Stageテスト33件、全回帰552件PASS。
固定原文・正解フィクスチャ・評価器は元のSHA-256と一致。
ローカル模擬HTTPサーバーで正常応答、認証401、モデル不一致、途中503による打ち切りをE2E確認。正常経路は固定29、合成2、モデル確認1の計32回成功。これは実Qwenの結果ではない。正常模擬応答は空候補を返す。別のHTTP単体テストでは適切な候補採用1件と不正対象拒否1件も確認。
実AI検証はユーザー環境で再実施が必要。状態全体の精度・数量保存・未知の実レシピ評価は未達。PowerShellはWindows実機未検証。Git push/本番反映なし。

## 適用・検証

Stage 3.14適用済みのK-recipeにのみ適用する差分パッチ。
既存コアの旧SHA-256および依存ファイルを検証、旧コアはバックアップする。他の既存ファイルが違う場合は適用前に中断。

```powershell
cd C:\path\to\K-recipe
$zip = "$HOME\Downloads\k-recipe-stage3141-live-fix-patch.zip"
$dest = Join-Path $env:TEMP ("k-recipe-stage3141-" + (Get-Date -Format yyyyMMdd-HHmmss-fff))
Expand-Archive -LiteralPath $zip -DestinationPath $dest
powershell -NoProfile -ExecutionPolicy Bypass -File "$dest\Apply-Stage3141.ps1" -ProjectRoot (Get-Location).Path
if ($LASTEXITCODE -ne 0) { throw "Patch application failed" }

$env:STAGE310_ENDPOINT = "http://127.0.0.1:8000/v1/chat/completions"
$env:STAGE310_MODEL = "Qwen/Qwen2.5-7B-Instruct-AWQ"
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\world-food-stage3141-review.ps1 -Live -OpenDashboard
```

ユーザーの既存APIキーを安全に入力。生成される stage3141-local-review-日時.zip を添付（成功時も失敗時も、ログ貼り付け不要）。

## 診断コードの意味

- CONNECTION_REFUSED / ECONNREFUSED: 指定ホスト・ポートへ接続できない。vLLMコンテナ、ポート転送、起動状態を確認。
- AUTHENTICATION_FAILED (401/403): APIキー/認証設定を確認。
- MODEL_NOT_FOUND: available_modelsのモデルIDとSTAGE310_MODELを照合。
- MODEL_SELECTION_REQUIRED: 複数/ゼロモデル。利用するモデルのIDを指定。
- ENDPOINT_NOT_FOUND (404): APIパス確認。
- REQUEST_REJECTED (400/422): chatリクエスト・モデルの対応設定を確認。
- TIMEOUT: サーバー負荷、GPU、推論時間を確認。
- SERVER_ERROR / RATE_LIMITED: サーバー状態を確認。自動再試行なし。
- INVALID_MODEL_JSON / INVALID_PROPOSAL_SCHEMA / MODEL_OUTPUT_TRUNCATED: 実モデルの応答形式を改善する必要あり。
- CIRCUIT_OPEN: 同一実行内で後続実HTTPリクエストを打たない。原因はtransport.last_errorに保持。

## 次工程

Liveの通信成功と固定評価の結果を確認した後、実AI候補採用の改善・独立正解データの拡充へ進む。Liveの通信成功と実AIによる精度向上は別評価。
