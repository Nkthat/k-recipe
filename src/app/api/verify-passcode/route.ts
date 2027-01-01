import { hasValidPasscodeSession, isLocalDevelopmentRequest, isPasscodeConfigured, passcodeSessionCookie, verifyPasscode } from "@/lib/passcode-session";
import { readJsonRequest } from "@/lib/http-input";

const attempts = new Map<string, { start: number; count: number }>();

function isAllowedAttempt(request: Request): boolean {
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? "unknown";
  const now = Date.now();
  const bucket = attempts.get(ip);
  if (attempts.size > 2_000) {
    for (const [key, item] of attempts) if (now - item.start > 60_000) attempts.delete(key);
  }
  if (!bucket || now - bucket.start > 60_000) {
    attempts.set(ip, { start: now, count: 1 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= 10;
}

export function GET(request: Request) {
  if (!isPasscodeConfigured() && !isLocalDevelopmentRequest(request)) {
    return Response.json({ ok: false }, { status: 503 });
  }
  return Response.json({ ok: hasValidPasscodeSession(request) });
}

export async function POST(request: Request) {
  if (!isPasscodeConfigured() && !isLocalDevelopmentRequest(request)) {
    return Response.json({ ok: false, error: "APIのアクセス保護が設定されていません。" }, { status: 503 });
  }
  if (!isPasscodeConfigured() && isLocalDevelopmentRequest(request)) return Response.json({ ok: true });
  if (!isAllowedAttempt(request)) return Response.json({ ok: false, error: "試行回数が多すぎます。しばらく待ってください。" }, { status: 429 });

  const parsedBody = await readJsonRequest(request, 2_000);
  if (!parsedBody.ok) return parsedBody.reason === "too_large"
    ? Response.json({ ok: false, error: "入力が大きすぎます。" }, { status: 413 })
    : Response.json({ ok: false, error: "入力を読み取れませんでした。" }, { status: 400 });
  const body = parsedBody.value;
  const passcode = body && typeof body === "object" && "passcode" in body && typeof body.passcode === "string"
    ? body.passcode.trim()
    : "";
  if (!passcode || passcode.length > 200) return Response.json({ ok: false, error: "合言葉を確認してください。" }, { status: 401 });

  if (!verifyPasscode(passcode)) return Response.json({ ok: false, error: "合言葉が正しくありません" }, { status: 401 });
  return Response.json({ ok: true }, { headers: { "Set-Cookie": passcodeSessionCookie() } });
}
