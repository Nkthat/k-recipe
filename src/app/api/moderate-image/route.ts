import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  void request;
  return NextResponse.json(
    { error: "画像審査とユーザー認証が実装されるまで画像アップロードは利用できません。" },
    { status: 503 },
  );
}
