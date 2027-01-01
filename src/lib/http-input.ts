/** Reads a request body with a hard byte limit, including when Content-Length is absent or false. */
export async function readRequestText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

export async function readJsonRequest(request: Request, maxBytes: number): Promise<
  { ok: true; value: unknown } | { ok: false; reason: "too_large" | "invalid_json" }
> {
  try {
    const text = await readRequestText(request, maxBytes);
    if (text === null) return { ok: false, reason: "too_large" };
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}
