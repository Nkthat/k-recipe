export function POST() {
  return Response.json(
    { error: "認証・RLS・原子的な評価集計が整うまでレビュー投稿は利用できません。" },
    { status: 503 },
  );
}
