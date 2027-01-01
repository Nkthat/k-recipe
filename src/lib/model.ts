import { google } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";

export function resolveLocalModelSettings(env: NodeJS.ProcessEnv) {
  const accessClientId = env.CLOUDFLARE_ACCESS_CLIENT_ID?.trim();
  const accessClientSecret = env.CLOUDFLARE_ACCESS_CLIENT_SECRET?.trim();
  if (Boolean(accessClientId) !== Boolean(accessClientSecret)) {
    return { ok: false as const, error: "Cloudflare AccessのクライアントIDとシークレットを両方設定してください。" };
  }
  const baseURL = env.VLLM_BASE_URL?.trim() || env.LLM_BASE_URL?.trim() || "http://127.0.0.1:8000/v1";
  try {
    const parsedURL = new URL(baseURL);
    if (parsedURL.protocol !== "http:" && parsedURL.protocol !== "https:") throw new Error("invalid protocol");
    if (env.NODE_ENV === "production" && parsedURL.protocol !== "https:") throw new Error("production requires HTTPS");
    const path = parsedURL.pathname.replace(/\/+$/, "");
    if (!/\/v\d+$/i.test(path)) parsedURL.pathname = `${path}/v1`;
    const configuredModel = (env.AI_MODEL?.trim() || env.LLM_MODEL_NAME?.trim())?.replace(/^Qwen2\.5-7B-Instruct-AWQ$/, "Qwen/Qwen2.5-7B-Instruct-AWQ");
    const placeholderModels = new Set(["vllm_model_name", "your-model-name", "model-name"]);
    const modelId = configuredModel && !placeholderModels.has(configuredModel.toLowerCase())
      ? configuredModel
      : "Qwen/Qwen2.5-7B-Instruct-AWQ";
    return {
      ok: true as const,
      baseURL: parsedURL.toString().replace(/\/$/, ""),
      modelId,
      apiKey: env.VLLM_API_KEY?.trim() || env.LLM_API_KEY?.trim() || "local-vllm",
      headers: accessClientId && accessClientSecret ? {
        "CF-Access-Client-Id": accessClientId,
        "CF-Access-Client-Secret": accessClientSecret,
      } : undefined,
    };
  } catch {
    return { ok: false as const, error: "VLLM_BASE_URL は有効なHTTP(S) URLで指定してください。" };
  }
}

/** Local vLLM is the default. Remote providers require an explicit AI_PROVIDER choice. */
export function resolveModel() {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "local";
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const googleKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  const modelId = process.env.AI_MODEL?.trim();

  if (provider === "google") {
    if (!googleKey) {
      return {
        ok: false as const,
        error:
          "Google の APIキーがありません。.env.local に GOOGLE_GENERATIVE_AI_API_KEY を入れて、開発サーバーを再起動してください。",
      };
    }
    // 2.5 Flash は新しいAPIキーだと 404 になるため、現行の軽量モデルを使う。
    return { ok: true as const, model: google(modelId || "gemini-3.5-flash-lite"), provider, modelId: modelId || "gemini-3.5-flash-lite", endpointHost: "generativelanguage.googleapis.com" };
  }

  if (provider === "openai" && !openaiKey) {
    return {
      ok: false as const,
      error:
        "APIキーが設定されていません。.env.local に OPENAI_API_KEY を入れるか、GOOGLE_GENERATIVE_AI_API_KEY と AI_PROVIDER=google を設定して、開発サーバーを再起動してください。",
    };
  }

  if (provider !== "local" && provider !== "openai") {
    return { ok: false as const, error: "AI_PROVIDER は local、openai、google のいずれかを指定してください。" };
  }

  if (provider === "local") {
    const settings = resolveLocalModelSettings(process.env);
    if (!settings.ok) return settings;
    return {
      ok: true as const,
      model: createOpenAI({ baseURL: settings.baseURL, apiKey: settings.apiKey, headers: settings.headers }).chat(settings.modelId),
      provider,
      modelId: settings.modelId,
      endpointHost: new URL(settings.baseURL).host,
    };
  }

  const customOpenai = createOpenAI({
    baseURL: process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
    apiKey: openaiKey,
  });

  const baseURL = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
  return { ok: true as const, model: customOpenai(modelId || "gpt-4o-mini"), provider, modelId: modelId || "gpt-4o-mini", endpointHost: new URL(baseURL).host };
}
