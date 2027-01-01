// Fixed generation benchmark (P1 foundation).
// Runs against a locally running K-recipe app (npm run dev) which in turn
// talks to the local vLLM. Results are written to generation-bench-<ts>.json
// and .log in the current directory so they can be attached as files.
// Usage:
//   node scripts/generation-bench.cjs            # real run
//   node scripts/generation-bench.cjs --dry-run  # mock responses, no server
// Env: K_RECIPE_BENCH_URL (default http://127.0.0.1:3000)
const fs = require("node:fs");
const path = require("node:path");

const CASES = [
  { name: "1meal-omakase", servings: 2, mealCount: 1, genre: "おまかせ", proteins: ["おまかせ"] },
  { name: "3meals-japanese-chicken", servings: 2, mealCount: 3, genre: "和食", proteins: ["鶏肉"] },
  { name: "3meals-chinese-pork", servings: 2, mealCount: 3, genre: "中華", proteins: ["豚肉"] },
  { name: "5meals-western-beef", servings: 4, mealCount: 5, genre: "洋食", proteins: ["牛肉"] },
  { name: "3meals-allergy-egg-milk", servings: 2, mealCount: 3, genre: "おまかせ", proteins: ["おまかせ"], allergens: ["卵", "乳"] },
  { name: "3meals-requested-tacorice", servings: 2, mealCount: 3, genre: "おまかせ", proteins: ["おまかせ"], requestedDishes: [{ name: "タコライス", count: 1 }] },
  { name: "7meals-omakase", servings: 2, mealCount: 7, genre: "おまかせ", proteins: ["おまかせ"] },
];

function requestBody(c) {
  return {
    profile: { servings: c.servings, allergens: c.allergens ?? [], allergenNote: "", preferences: "" },
    conditions: {
      mealCount: c.mealCount, budget: "ふつう", sideDishCount: 1,
      genre: c.genre, staple: "おまかせ", proteins: c.proteins,
      mealPrep: false, calorieLimit: null,
    },
    excludedDishes: [], reuseIngredients: [],
    ...(c.requestedDishes ? { requestedDishes: c.requestedDishes } : {}),
  };
}

async function runCase(c, { baseUrl, fetchImpl }) {
  const started = Date.now();
  try {
    const res = await fetchImpl(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requestBody(c)),
      signal: AbortSignal.timeout(180_000),
    });
    const data = await res.json().catch(() => ({}));
    const elapsedMs = Date.now() - started;
    const meals = data?.plan?.meals?.length ?? 0;
    return {
      name: c.name, mealCount: c.mealCount, ok: res.ok && meals === c.mealCount,
      status: res.status, source: data?.source ?? null, meals,
      elapsedMs, msPerMeal: Math.round(elapsedMs / c.mealCount),
      error: res.ok ? null : (data?.error ?? `HTTP ${res.status}`),
    };
  } catch (e) {
    return { name: c.name, mealCount: c.mealCount, ok: false, status: null, source: null, meals: 0, elapsedMs: Date.now() - started, msPerMeal: null, error: String(e?.message ?? e) };
  }
}

function summarize(results) {
  const ok = results.filter((r) => r.ok);
  return {
    cases: results.length,
    succeeded: ok.length,
    successRate: results.length ? ok.length / results.length : 0,
    catalog: results.filter((r) => r.source === "catalog").length,
    ai: results.filter((r) => r.source === "ai").length,
    totalMs: results.reduce((n, r) => n + r.elapsedMs, 0),
    avgMsPerMeal: ok.length ? Math.round(ok.reduce((n, r) => n + r.msPerMeal, 0) / ok.length) : null,
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const baseUrl = process.env.K_RECIPE_BENCH_URL ?? "http://127.0.0.1:3000";
  const fetchImpl = dryRun
    ? async (_url, init) => {
        const body = JSON.parse(init.body);
        return new Response(JSON.stringify({
          source: "ai",
          plan: { meals: Array.from({ length: body.conditions.mealCount }, (_, i) => ({ mealNumber: i + 1, dishes: [] })) },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
    : fetch;
  const results = [];
  for (const c of CASES) {
    const r = await runCase(c, { baseUrl, fetchImpl });
    results.push(r);
    console.log(`${r.ok ? "OK " : "FAIL"} ${r.name} source=${r.source} ${r.elapsedMs}ms (${r.msPerMeal}ms/meal)${r.error ? " error=" + r.error : ""}`);
  }
  const summary = summarize(results);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = { generatedAt: new Date().toISOString(), dryRun, baseUrl: dryRun ? null : baseUrl, summary, results };
  const jsonPath = path.join(process.cwd(), `generation-bench-${stamp}.json`);
  const logPath = path.join(process.cwd(), `generation-bench-${stamp}.log`);
  fs.writeFileSync(jsonPath, JSON.stringify(out, null, 2));
  fs.writeFileSync(logPath, [
    `generation bench ${out.generatedAt} dryRun=${dryRun}`,
    ...results.map((r) => `${r.ok ? "OK" : "FAIL"} ${r.name} source=${r.source} elapsedMs=${r.elapsedMs} msPerMeal=${r.msPerMeal} error=${r.error ?? ""}`),
    `summary ${JSON.stringify(summary)}`,
    "note: token counts and retry counts are in the dev-server console log (Meal generation part / Retrying ...).",
  ].join("\n") + "\n");
  console.log(`summary ${JSON.stringify(summary)}`);
  console.log(`wrote ${jsonPath}`);
  console.log(`wrote ${logPath}`);
  if (!dryRun && summary.succeeded < summary.cases) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { CASES, requestBody, runCase, summarize };
