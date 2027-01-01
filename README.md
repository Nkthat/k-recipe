# K-recipe

[![CI](https://github.com/Nkthat/k-recipe/actions/workflows/ci.yml/badge.svg)](https://github.com/Nkthat/k-recipe/actions/workflows/ci.yml)

人数・期間・予算・カロリー・アレルギー・在庫・好みを条件に、複数日分の献立を生成するAI献立アプリです。主菜・副菜・汁物の組み合わせ、材料と手順、売り場別の買い物リストまで出します。確定した献立は再生成しても変わらず、希望料理は必ず取り込みます。

> Status: 個人開発プロジェクト（Stage 3.14.1時点の公開準備版）。ローカルLLM（vLLM）でのLive検証には未解決の認証課題があり、クラウドAPI利用が最も簡単な起動方法です。

## Features

- 複数日・複数食の献立生成（栄養・価格・在庫・好み・アレルギー・食材の使い回しを考慮）
- 主菜・副菜・汁物の構成、レシピ、買い物リスト、在庫管理
- 献立の確定／解除と、確定分を除いた再生成
- 重複料理の抑止（違反時は再生成）
- 世界各国の料理候補カタログ（Wikidata / Wikibooks由来、出典・ライセンスは `THIRD_PARTY_NOTICES.md`）
- 調理手順の構造化解析（操作対象・分量・容器／食材／混合物の状態管理）と、独立正解による評価テスト
- Supabaseによるアカウント保存（任意）

## Tech stack

Next.js 16 / React 19 / TypeScript / Tailwind CSS 4 / Vercel AI SDK / Zod / Supabase / vLLM（OpenAI互換API）

## Getting started

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
npm run dev
```

ブラウザで http://localhost:3000 を開きます。

### AI provider

`.env.local` でいずれか1つを設定します。キーを変えたら開発サーバーを再起動してください。

| Provider | 設定 |
| --- | --- |
| OpenAI | `AI_PROVIDER=openai` と `OPENAI_API_KEY` |
| Google | `AI_PROVIDER=google` と `GOOGLE_GENERATIVE_AI_API_KEY` |
| Local LLM (vLLM) | `AI_PROVIDER=local`（既定）と `VLLM_BASE_URL`（例: `http://127.0.0.1:8001/v1`）。必要なら `VLLM_API_KEY` と `AI_MODEL` |

`APP_PASSCODE` は現在のパスコードゲート用です。ランダムな値をサーバー側だけに設定してください。

Supabaseを使う場合は `NEXT_PUBLIC_SUPABASE_URL` と `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` を設定し、`supabase/migrations/` を適用してください。service-role keyはブラウザ用変数に入れないでください。

## Tests

```bash
npm test
```

献立ドメイン、在庫差引、料理カタログ、調理手順解析の固定評価（独立正解75件）などを含みます。一部の歴史的なStageスクリプトは、生成済みレビュー結果やスナップショット（リポジトリに含めていない生成物）を前提とするため、そのままでは実行できません。

## Repository layout

- `src/` — Next.jsアプリ本体（API routes、components、lib）
- `scripts/` — 料理候補収集・調理手順解析・評価スクリプト
- `tests/` / `fixtures/` — 自動テストと固定評価フィクスチャ
- `supabase/` — マイグレーションとリリース手順
- `docs/` — Stage 3.14 / 3.14.1 の検証レポート

## License

MIT License（`LICENSE`）。ただし `fixtures/` 等に含まれる第三者コンテンツは対象外です。詳細は `THIRD_PARTY_NOTICES.md` を参照してください。
