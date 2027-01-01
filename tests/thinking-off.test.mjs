import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const buildDir = process.env.K_RECIPE_TEST_BUILD_DIR;
if (!buildDir) throw new Error("Run tests with npm test so TypeScript helpers are compiled first.");
const { createThinkingOffFetch } = require(join(buildDir, "model.js"));
const bench = require("../scripts/generation-bench.cjs");

function capture() {
  const calls = [];
  const base = async (input, init) => { calls.push({ input, init }); return new Response("{}", { status: 200 }); };
  return { calls, base };
}

test("thinking-off fetch injects chat_template_kwargs into chat completions", async () => {
  const { calls, base } = capture();
  const f = createThinkingOffFetch(base);
  await f("http://127.0.0.1:8001/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer x" },
    body: JSON.stringify({ model: "Qwen/Qwen3-8B-AWQ", messages: [{ role: "user", content: "hi" }] }),
  });
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  assert.equal(body.model, "Qwen/Qwen3-8B-AWQ");
  assert.deepEqual(body.messages, [{ role: "user", content: "hi" }]);
  assert.equal(calls[0].init.headers.authorization, "Bearer x");
});

test("thinking-off fetch preserves existing chat_template_kwargs and forces enable_thinking=false", async () => {
  const { calls, base } = capture();
  const f = createThinkingOffFetch(base);
  await f("http://127.0.0.1:8001/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "m", chat_template_kwargs: { enable_thinking: true, other: 1 } }),
  });
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  assert.equal(body.chat_template_kwargs.other, 1);
});

test("thinking-off fetch leaves other requests untouched", async () => {
  const { calls, base } = capture();
  const f = createThinkingOffFetch(base);
  await f("http://127.0.0.1:8001/v1/models", { method: "GET" });
  await f("http://127.0.0.1:8001/v1/embeddings", { method: "POST", body: JSON.stringify({ model: "m" }) });
  await f("http://127.0.0.1:8001/v1/chat/completions", { method: "POST", body: "not-json" });
  assert.equal(calls[0].init.body, undefined);
  assert.equal(JSON.parse(calls[1].init.body).chat_template_kwargs, undefined);
  assert.equal(calls[2].init.body, "not-json");
});

test("generation bench dry-run cases summarize", async () => {
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    return new Response(JSON.stringify({
      source: "catalog",
      plan: { meals: Array.from({ length: body.conditions.mealCount }, () => ({})) },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const results = [];
  for (const c of bench.CASES) results.push(await bench.runCase(c, { baseUrl: "http://x", fetchImpl }));
  const s = bench.summarize(results);
  assert.equal(s.succeeded, s.cases);
  assert.equal(s.catalog, s.cases);
  assert.equal(bench.requestBody(bench.CASES[0]).conditions.mealCount, 1);
});
