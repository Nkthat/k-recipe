import { createHmac, timingSafeEqual } from "node:crypto";

export const PASSCODE_COOKIE = "k-recipe-session";

function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sessionToken(passcode: string): string {
  return createHmac("sha256", passcode).update("k-recipe-session:v1").digest("hex");
}

export function isPasscodeConfigured(): boolean {
  return Boolean(process.env.APP_PASSCODE?.trim());
}

export function isLocalDevelopmentRequest(request: Request): boolean {
  if (process.env.NODE_ENV === "production") return false;
  try {
    const host = new URL(request.url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

export function verifyPasscode(passcode: string): boolean {
  const expected = process.env.APP_PASSCODE?.trim();
  return Boolean(expected && constantTimeEqual(passcode, expected));
}

export function hasValidPasscodeSession(request: Request): boolean {
  const expected = process.env.APP_PASSCODE?.trim();
  if (!expected) return isLocalDevelopmentRequest(request);
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${PASSCODE_COOKIE}=`))?.slice(PASSCODE_COOKIE.length + 1);
  return Boolean(token && constantTimeEqual(token, sessionToken(expected)));
}

export function passcodeSessionCookie(): string {
  const passcode = process.env.APP_PASSCODE?.trim();
  if (!passcode) throw new Error("APP_PASSCODE is not configured");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${PASSCODE_COOKIE}=${sessionToken(passcode)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secure}`;
}
