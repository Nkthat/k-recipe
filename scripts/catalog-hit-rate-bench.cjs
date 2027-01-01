#!/usr/bin/env node
// Catalog hit-rate benchmark (local catalog only).
// Supabase env vars are cleared so buildCatalogPlan measures LOCAL_RECIPES only;
// DB catalog contribution is NOT measured here.
// Usage: node scripts/catalog-hit-rate-bench.cjs [--json out.json]
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const outputDir = mkdtempSync(join(tmpdir(), "k-recipe-bench-"));
const tsc = resolve("node_modules/typescript/bin/tsc");
const sources = [
  "src/lib/meal-domain.ts", "src/lib/pantry-domain.ts", "src/lib/model.ts",
  "src/lib/recipe-catalog.ts", "src/lib/supabaseClient.ts", "src/lib/passcode-session.ts",
  "src/lib/http-input.ts", "src/lib/concurrency.ts", "src/lib/constants.ts",
  "src/lib/schema.ts", "src/lib/types.ts", "src/lib/storage.ts",
];
const compile = spawnSync(process.execPath, [tsc, "--target", "ES2022", "--module", "commonjs",
  "--moduleResolution", "node", "--types", "node", "--skipLibCheck",
  "--rootDir", "src/lib", "--outDir", outputDir, ...sources], { stdio: "inherit" });
if (compile.status !== 0) process.exit(compile.status ?? 1);
process.env.NODE_PATH = resolve("node_modules");
require("node:module").Module._initPaths();
const catalog = require(join(outputDir, "recipe-catalog.js"));

const GENRES = ["おまかせ", "和食", "洋食", "中華", "和洋折衷"];
const PROTEINS = ["おまかせ", "鶏肉", "豚肉", "牛肉", "ひき肉", "魚介", "豆腐・卵"];
const base = (over = {}) => ({
  profile: { servings: 2, allergens: [], allergenNote: "", preferences: "", ...(over.profile ?? {}) },
  conditions: { mealCount: 3, budget: "ふつう", sideDishCount: 1, genre: "おまかせ", staple: "おまかせ",
    proteins: ["おまかせ"], mealPrep: false, calorieLimit: null, ...(over.conditions ?? {}) },
  excludedDishes: over.excludedDishes ?? [],
  reuseIngredients: over.reuseIngredients ?? [],
  ...(over.requestedDishes ? { requestedDishes: over.requestedDishes } : {}),
});

function grid() {
  const cases = [];
  for (const genre of GENRES) for (const protein of PROTEINS) for (const mealCount of [1, 3, 5, 7])
    cases.push({ group: "genre×protein×meals", label: `${genre}/${protein}/${mealCount}食`,
      input: base({ conditions: { genre, proteins: [protein], mealCount } }) });
  for (const budget of ["かなり節約上手", "節約", "ふつう", "ちょっと贅沢"])
    for (const mealCount of [1, 3, 7])
      cases.push({ group: "budget", label: `${budget}/${mealCount}食`, input: base({ conditions: { budget, mealCount } }) });
  for (const calorieLimit of [500, 600])
    for (const mealCount of [1, 3, 7])
      cases.push({ group: "calorie", label: `${calorieLimit}kcal/${mealCount}食`, input: base({ conditions: { calorieLimit, mealCount } }) });
  for (const allergen of ["卵", "乳", "小麦", "えび", "大豆"])
    for (const mealCount of [1, 3, 7])
      cases.push({ group: "allergen", label: `${allergen}除去/${mealCount}食`,
        input: base({ profile: { allergens: [allergen] }, conditions: { mealCount } }) });
  for (const sideDishCount of [0, 2, 3])
    for (const mealCount of [1, 3])
      cases.push({ group: "sideDishCount", label: `副菜${sideDishCount}品/${mealCount}食`,
        input: base({ conditions: { sideDishCount, mealCount } }) });
  for (const staple of ["ごはん", "パン", "麺類", "主食なし"])
    cases.push({ group: "staple", label: staple, input: base({ conditions: { staple } }) });
  for (const servings of [1, 4])
    cases.push({ group: "servings", label: `${servings}人`, input: base({ profile: { servings } }) });
  for (const name of ["タコライス", "鶏の照り焼き", "麻婆豆腐", "カレーライス", "ハンバーグ"])
    cases.push({ group: "requested", label: `指定:${name}`,
      input: base({ requestedDishes: [{ name, count: 1 }] }) });
  // realistic combos
  cases.push({ group: "combo", label: "和食/魚介/節約/5食", input: base({ conditions: { genre: "和食", proteins: ["魚介"], budget: "節約", mealCount: 5 } }) });
  cases.push({ group: "combo", label: "洋食/牛肉/3食", input: base({ conditions: { genre: "洋食", proteins: ["牛肉"], mealCount: 3 } }) });
  cases.push({ group: "combo", label: "和食/豆腐・卵/卵除去/3食", input: base({ profile: { allergens: ["卵"] }, conditions: { genre: "和食", proteins: ["豆腐・卵"], mealCount: 3 } }) });
  cases.push({ group: "combo", label: "中華/おまかせ/7食/副菜2", input: base({ conditions: { genre: "中華", mealCount: 7, sideDishCount: 2 } }) });
  cases.push({ group: "combo", label: "おまかせ/14食", input: base({ conditions: { mealCount: 14 } }) });
  cases.push({ group: "combo", label: "おまかせ/21食", input: base({ conditions: { mealCount: 21 } }) });
  return cases;
}

(async () => {
  const origInfo = console.info, origWarn = console.warn;
  console.info = () => {}; console.warn = () => {};
  const results = [];
  for (const c of grid()) {
    const t0 = Date.now();
    let plan = null, diagnosis = null;
    if (typeof catalog.diagnoseCatalogPlan === "function") {
      const r = await catalog.diagnoseCatalogPlan(c.input);
      plan = r.plan; diagnosis = r.diagnosis;
    } else {
      plan = await catalog.buildCatalogPlan(c.input);
    }
    results.push({ group: c.group, label: c.label, hit: plan !== null,
      meals: plan?.meals?.length ?? 0, ms: Date.now() - t0,
      ...(diagnosis ? { diagnosis } : {}) });
  }
  console.info = origInfo; console.warn = origWarn;
  const byGroup = {};
  for (const r of results) {
    byGroup[r.group] ??= { total: 0, hit: 0 };
    byGroup[r.group].total += 1; byGroup[r.group].hit += r.hit ? 1 : 0;
  }
  const total = results.length, hit = results.filter(r => r.hit).length;
  const reasons = {};
  for (const r of results) if (!r.hit && r.diagnosis?.reason) reasons[r.diagnosis.reason] = (reasons[r.diagnosis.reason] ?? 0) + 1;
  const summary = { scope: "local catalog only (Supabase disabled)", total, hit,
    hitRate: Number((hit / total).toFixed(4)), byGroup, missReasons: reasons,
    misses: results.filter(r => !r.hit).map(r => ({ group: r.group, label: r.label, reason: r.diagnosis?.reason ?? null, rejections: r.diagnosis?.rejections ?? null, candidateCount: r.diagnosis?.candidateCount ?? null })) };
  console.log(JSON.stringify(summary, null, 2));
  const jsonIdx = process.argv.indexOf("--json");
  if (jsonIdx >= 0 && process.argv[jsonIdx + 1])
    writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ summary, results }, null, 2));
  rmSync(outputDir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
