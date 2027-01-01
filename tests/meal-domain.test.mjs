import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const buildDir = process.env.K_RECIPE_TEST_BUILD_DIR;
if (!buildDir) throw new Error("Run tests with npm test so TypeScript helpers are compiled first.");
const {
  calculatePlanTotals,
  aggregateShoppingIngredients,
  buildConstraintRetryInput,
  canReplaceMeal,
  extractRequestedDishes,
  stripRequestedDishPreferences,
  getRemainingRequestedDishes,
  getSavedRecipeReuseIngredients,
  namesReferToSameDish,
  normalizeFoodName,
  replaceMealInPlan,
  rerollExclusions,
  sameMealDishes,
  selectGeneratedMeals,
  sumIngredientAmounts,
  validateMealConstraints,
} = require(join(buildDir, "meal-domain.js"));
const { hasValidPasscodeSession, isLocalDevelopmentRequest, passcodeSessionCookie, verifyPasscode } = require(join(buildDir, "passcode-session.js"));
const { readJsonRequest } = require(join(buildDir, "http-input.js"));
const { createConcurrencyGate, GenerationQueueFullError } = require(join(buildDir, "concurrency.js"));
const { generatedMealPlanSchema } = require(join(buildDir, "schema.js"));
const { buildCatalogPlan, canonicalizeIngredientName, createIngredientAliasMap, dishFamily } = require(join(buildDir, "recipe-catalog.js"));
const { defaultAppState, loadAppState, updatePersisted } = require(join(buildDir, "storage.js"));
const { parsePantryItems, pantryCoverage } = require(join(buildDir, "pantry-domain.js"));
const { resolveLocalModelSettings } = require(join(buildDir, "model.js"));

function meals(count, servings) {
  return Array.from({ length: count }, (_, index) => ({
    mealNumber: index + 1,
    servings,
    dishes: [{ name: `料理${index + 1}`, ingredients: [{ name: "にんじん", amount: "50g" }], calories: 200, estimatedCost: 100 }],
    totalCalories: 0,
    mealEstimatedCost: 0,
  }));
}

for (const servings of [1, 2]) {
  for (const count of [1, 3, 5, 7]) {
    test(`${servings}人・${count}食の献立を受理する`, () => {
      const result = validateMealConstraints({ meals: meals(count, servings), expectedMealCount: count });
      assert.equal(result, null);
    });
  }
}

test("料理名を全角・空白・記号の違いを越えて正規化する", () => {
  assert.equal(normalizeFoodName(" タコ・ライス "), "タコライス");
  assert.equal(namesReferToSameDish("タコライス", "タコ・ライス風"), true);
});

test("自由記述から料理名と必要回数を抽出する", () => {
  assert.deepEqual(extractRequestedDishes("1食タコライスを希望、ほかはおまかせ"), [{ name: "タコライス", count: 1 }]);
  assert.deepEqual(extractRequestedDishes("２食　肉じゃがにして"), [{ name: "肉じゃが", count: 2 }]);
});

test("指定料理の回数を厳密に確認する", () => {
  const plan = meals(3, 2);
  plan[0].dishes[0].name = "肉じゃが";
  assert.equal(validateMealConstraints({ meals: plan, expectedMealCount: 3, requestedDishes: [{ name: "肉じゃが", count: 1 }] }), null);
  plan[1].dishes[0].name = "肉じゃが風";
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 3, requestedDishes: [{ name: "肉じゃが", count: 1 }] }), /回数/u);
});

test("再抽選で他の食に既にある指定料理の残数だけを要求する", () => {
  const preserved = meals(2, 2);
  preserved[0].dishes[0].name = "タコ・ライス";
  assert.deepEqual(getRemainingRequestedDishes("1食タコライス", preserved), []);
  assert.deepEqual(getRemainingRequestedDishes("1食タコライス", []), [{ name: "タコライス", count: 1 }]);
  assert.deepEqual(getRemainingRequestedDishes("2食分の肉じゃがにしたい", [{ ...preserved[1], dishes: [{ name: "肉じゃが", ingredients: [] }] }]), [{ name: "肉じゃが", count: 1 }]);
});

test("保存レシピの食材を重複なく再利用候補にする", () => {
  assert.deepEqual(getSavedRecipeReuseIngredients([
    { ingredients: [{ name: " 鶏肉 " }, { name: "玉ねぎ" }] },
    { ingredients: [{ name: "鶏肉" }, { name: "しょうゆ" }] },
  ]), ["鶏肉", "玉ねぎ", "しょうゆ"]);
});

test("再抽選の除外料理と1食内の類似料理を拒否する", () => {
  const plan = meals(1, 2);
  plan[0].dishes[0].name = "タコライス";
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 1, excludedDishes: ["タコ・ライス"] }), /対象外/u);
  plan[0].dishes.push({ name: "タコ・ライス風", ingredients: [] });
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 1 }), /重複/u);
});

test("制約違反後の再生成で違反料理を除外し、指定料理は維持する", () => {
  const retry = buildConstraintRetryInput({
    profile: { servings: 2, allergens: [], allergenNote: "", preferences: "少し辛め" },
    conditions: {
      mealCount: 1,
      budget: "ふつう",
      sideDishCount: 1,
      genre: "和食",
      proteins: ["おまかせ"],
      staple: "麺類",
      mealPrep: false,
      calorieLimit: null,
    },
    excludedDishes: ["以前の料理"],
    reuseIngredients: [],
    requestedDishes: [{ name: "タコライス", count: 1 }],
  }, ["タコ・ライス", "肉じゃが", "肉じゃが"], "同じ食事の中に料理名が重複しています。");

  assert.deepEqual(retry.excludedDishes, ["以前の料理", "肉じゃが"]);
  assert.match(retry.profile.preferences, /制約違反/u);
  assert.match(retry.profile.preferences, /少し辛め/u);
});

test("アレルゲンを含む材料を含む献立を拒否する", () => {
  const plan = meals(1, 1);
  plan[0].dishes[0].ingredients.push({ name: "小麦粉", amount: "20g" });
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 1, allergens: ["小麦"] }), /アレルギー/u);
  plan[0].dishes[0].ingredients = [{ name: "鶏肉", amount: "100g" }];
  plan[0].dishes[0].steps = ["バターを加えて炒める"];
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 1, allergens: ["乳"] }), /アレルギー/u);
  plan[0].dishes[0].ingredients = [{ name: "しょうゆ", amount: "小さじ1" }];
  assert.match(validateMealConstraints({ meals: plan, expectedMealCount: 1, allergens: ["小麦"] }), /アレルギー/u);
  plan[0].dishes[0].steps = [];
  plan[0].dishes[0].ingredients = [{ name: "豆乳", amount: "100ml" }];
  assert.equal(validateMealConstraints({ meals: plan, expectedMealCount: 1, allergens: ["乳"] }), null);
});

test("献立の費用・カロリー合計をプログラムで計算する", () => {
  const plan = meals(2, 1);
  plan[0].dishes.push({ name: "汁物", ingredients: [], calories: 40, estimatedCost: 30 });
  const totals = calculatePlanTotals({ meals: plan, totalEstimatedCost: 0 });
  assert.equal(totals.meals[0].totalCalories, 240);
  assert.equal(totals.meals[0].mealEstimatedCost, 130);
  assert.equal(totals.totalEstimatedCost, 230);
});

test("互換する重量・容量・個数を加算する", () => {
  assert.equal(sumIngredientAmounts(["1kg", "250g"]), "1250g");
  assert.equal(sumIngredientAmounts(["100ml", "0.5l"]), "600ml");
  assert.equal(sumIngredientAmounts(["2個", "3個"]), "5個");
  assert.equal(sumIngredientAmounts(["大さじ1", "大さじ1"]), "大さじ2");
  assert.equal(sumIngredientAmounts(["小さじ1/2", "小さじ1"]), "小さじ1.5");
});

test("不明・異なる単位は元の分量を失わず保持する", () => {
  assert.equal(sumIngredientAmounts(["適量", "小さじ1"]), "適量 + 小さじ1");
  assert.equal(sumIngredientAmounts(["1本", "2個"]), "1本 + 2個");
});

test("パントリー数量は互換単位の在庫だけ買い物量から差し引く", () => {
  assert.deepEqual(parsePantryItems(["しょうゆ", { name: "にんじん", amount: "200g" }]), [
    { name: "しょうゆ", amount: "" },
    { name: "にんじん", amount: "200g" },
  ]);
  assert.deepEqual(pantryCoverage("にんじん", "500g", [{ name: "人参", amount: "200g" }]), {
    covered: false,
    amountToBuy: "300g",
    stockAmount: "200g",
  });
  assert.equal(pantryCoverage("にんじん", "300g", [{ name: "にんじん", amount: "0.5kg" }]).covered, true);
  assert.deepEqual(pantryCoverage("牛乳", "300ml", [{ name: "牛乳", amount: "1本" }]), {
    covered: false,
    amountToBuy: "300ml",
    stockAmount: "1本",
  });
  assert.equal(pantryCoverage("ごま油", "20ml", [{ name: "油", amount: "100ml" }]).covered, false);
  assert.equal(pantryCoverage("しょうゆ", "15ml", [{ name: "醤油", amount: "" }]).covered, true);
});

test("Vercel向けvLLM設定はHTTPSとCloudflare Accessの組で解決する", () => {
  const settings = resolveLocalModelSettings({
    NODE_ENV: "production",
    VLLM_BASE_URL: "https://llm.example.com/v1",
    VLLM_API_KEY: "server-only-key",
    LLM_MODEL_NAME: "served-model",
    CLOUDFLARE_ACCESS_CLIENT_ID: "access-id",
    CLOUDFLARE_ACCESS_CLIENT_SECRET: "access-secret",
  });
  assert.equal(settings.ok, true);
  assert.equal(settings.baseURL, "https://llm.example.com/v1");
  assert.equal(settings.modelId, "served-model");
  assert.deepEqual(settings.headers, {
    "CF-Access-Client-Id": "access-id",
    "CF-Access-Client-Secret": "access-secret",
  });
  assert.equal(resolveLocalModelSettings({ NODE_ENV: "production", VLLM_BASE_URL: "http://llm.example.com/v1" }).ok, false);
  assert.equal(resolveLocalModelSettings({ NODE_ENV: "production", VLLM_BASE_URL: "https://llm.example.com/v1", CLOUDFLARE_ACCESS_CLIENT_ID: "only-one" }).ok, false);
  const developmentFallback = resolveLocalModelSettings({ LLM_BASE_URL: "http://localhost:8000", LLM_MODEL_NAME: "vllm_model_name" });
  assert.equal(developmentFallback.baseURL, "http://localhost:8000/v1");
  assert.equal(developmentFallback.modelId, "Qwen/Qwen2.5-7B-Instruct-AWQ");
});

test("食材を正規化した買い物リストへ集約する", () => {
  const items = aggregateShoppingIngredients([
    { name: "鶏肉料理", ingredients: [{ name: " にんじん ", amount: "100g" }, { name: "鶏肉", amount: "200g" }] },
    { name: "スープ", ingredients: [{ name: "人参", amount: "50g" }, { name: "鶏肉", amount: "100g" }] },
  ]);
  assert.deepEqual(items.find((item) => item.name === "にんじん"), { aisle: "野菜", name: "にんじん", amount: "150g" });
  assert.deepEqual(items.find((item) => item.name === "鶏肉"), { aisle: "肉魚", name: "鶏肉", amount: "300g" });
});

test("再抽選は対象食だけを置換し、確定済みと別プランの更新を拒否する", () => {
  const originalMeals = meals(3, 2);
  const plan = {
    id: "plan-1",
    meals: originalMeals,
    shopping: [{ id: "old-carrot", name: "にんじん", amount: "100g", aisle: "野菜" }],
    checkedIds: ["old-carrot"],
    confirmedMealNumbers: [1],
    totalEstimatedCost: 300,
  };
  assert.equal(canReplaceMeal({ currentPlanId: "plan-1", expectedPlanId: "plan-1", targetMealNumber: 1, confirmedMealNumbers: [1] }), false);
  assert.equal(canReplaceMeal({ currentPlanId: "plan-2", expectedPlanId: "plan-1", targetMealNumber: 2 }), false);
  assert.equal(replaceMealInPlan(plan, 1, { ...meals(1, 2)[0], mealNumber: 1 }), null);

  const updated = replaceMealInPlan({ ...plan, confirmedMealNumbers: [] }, 2, {
    ...meals(1, 2)[0], mealNumber: 2, dishes: [{ name: "新しい料理", ingredients: [{ name: "にんじん", amount: "50g" }], calories: 250, estimatedCost: 150 }],
  }, []);
  assert.equal(updated.meals[0].dishes[0].name, "料理1");
  assert.equal(updated.meals[1].dishes[0].name, "新しい料理");
  assert.equal(updated.meals[2].dishes[0].name, "料理3");
  assert.deepEqual(updated.checkedIds, ["ingredient:にんじん"]);
});

test("パスコードを短命なHttpOnly署名セッションに交換し、平文をCookieへ入れない", () => {
  const previous = process.env.APP_PASSCODE;
  process.env.APP_PASSCODE = "unit-test-passcode";
  try {
    assert.equal(verifyPasscode("unit-test-passcode"), true);
    assert.equal(verifyPasscode("wrong"), false);
    const cookie = passcodeSessionCookie();
    assert.match(cookie, /HttpOnly/u);
    assert.match(cookie, /SameSite=Strict/u);
    assert.match(cookie, /Max-Age=604800/u);
    assert.doesNotMatch(cookie, /unit-test-passcode/u);
    const request = new Request("http://localhost", { headers: { cookie: cookie.split(";")[0] } });
    assert.equal(hasValidPasscodeSession(request), true);
    assert.equal(hasValidPasscodeSession(new Request("http://localhost")), false);
  } finally {
    if (previous === undefined) delete process.env.APP_PASSCODE;
    else process.env.APP_PASSCODE = previous;
  }
  assert.equal(hasValidPasscodeSession(new Request("http://localhost")), true);
});

test("未設定のパスコードはローカル開発だけ許可し、外部ホストと本番では拒否する", () => {
  const previous = process.env.NODE_ENV;
  delete process.env.APP_PASSCODE;
  delete process.env.NODE_ENV;
  try {
    assert.equal(isLocalDevelopmentRequest(new Request("http://localhost:3000/api")), true);
    assert.equal(hasValidPasscodeSession(new Request("http://localhost:3000/api")), true);
    assert.equal(hasValidPasscodeSession(new Request("https://tunnel.example/api")), false);
    process.env.NODE_ENV = "production";
    assert.equal(hasValidPasscodeSession(new Request("http://localhost:3000/api")), false);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("不正JSONとサイズ超過を本文読込時に拒否する", async () => {
  assert.deepEqual(await readJsonRequest(new Request("http://localhost", { method: "POST", body: "{" }), 100), { ok: false, reason: "invalid_json" });
  assert.deepEqual(await readJsonRequest(new Request("http://localhost", { method: "POST", body: JSON.stringify({ value: "too long" }) }), 5), { ok: false, reason: "too_large" });
  assert.deepEqual(await readJsonRequest(new Request("http://localhost", { method: "POST", body: JSON.stringify({ ok: true }) }), 100), { ok: true, value: { ok: true } });
});

test("AI出力スキーマが必須項目の欠落と余分なキーを拒否する", () => {
  const valid = {
    title: "家庭の献立",
    summary: "野菜とたんぱく質を組み合わせます。",
    meals: [{ mealNumber: 1, dishes: [{
      role: "主菜", name: "鶏肉の塩焼き", calories: 250, estimatedCost: 200, summary: "香ばしく焼く",
      ingredients: [{ name: "鶏肉", amount: "200g" }],
      steps: ["一口大に切ります。", "中火で中心まで加熱します。"],
      storage: { method: "当日", days: 0, note: "" },
    }] }],
  };
  assert.equal(generatedMealPlanSchema.safeParse(valid).success, true);
  assert.equal(generatedMealPlanSchema.safeParse({ ...valid, meals: [{ ...valid.meals[0], extra: true }] }).success, false);
  assert.equal(generatedMealPlanSchema.safeParse({ ...valid, meals: [{ mealNumber: 1, dishes: [{ ...valid.meals[0].dishes[0], ingredients: [] }] }] }).success, false);
});

test("プロフィール・条件・献立履歴・保存レシピをlocalStorageへ永続化する", () => {
  const previousWindow = globalThis.window;
  const values = new Map();
  globalThis.window = { localStorage: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } };
  try {
    const initial = defaultAppState();
    updatePersisted((previous) => ({
      ...previous,
      profile: { ...previous.profile, preferences: "辛さ控えめ" },
      planHistory: [{ id: "history-1", createdAt: "2026-12-04T00:00:00.000Z", mealPrep: false, servings: 2, calorieLimit: null, title: "履歴", summary: "", meals: [], shopping: [], checkedIds: [] }],
    }));
    const restored = loadAppState();
    assert.equal(restored.profile.preferences, "辛さ控えめ");
    assert.equal(restored.planHistory[0].title, "履歴");
    assert.deepEqual(restored.savedRecipes, initial.savedRecipes);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("GPU生成ゲートが同時実行数を制限し、過負荷キューを拒否する", async () => {
  const gate = createConcurrencyGate(1, 1, 1000);
  let active = 0;
  let maxActive = 0;
  let releaseFirst;
  const first = gate.run(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => { releaseFirst = resolve; });
    active -= 1;
    return "first";
  });
  await new Promise((resolve) => setImmediate(resolve));
  const second = gate.run(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    active -= 1;
    return "second";
  });
  await assert.rejects(gate.run(async () => "overflow"), GenerationQueueFullError);
  releaseFirst();
  assert.deepEqual(await Promise.all([first, second]), ["first", "second"]);
  assert.equal(maxActive, 1);
});

test("GPU生成ゲートの待機中キャンセルを処理する", async () => {
  const gate = createConcurrencyGate(1, 1, 1000);
  let releaseFirst;
  const first = gate.run(() => new Promise((resolve) => { releaseFirst = resolve; }));
  await new Promise((resolve) => setImmediate(resolve));
  const controller = new AbortController();
  const waiting = gate.run(async () => "should not run", controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  releaseFirst("done");
  await first;
});

test("余分な生成食を正規化し、指定料理を含む食を維持する", () => {
  const generated = [{ mealNumber: 1, dishes: [{ name: "焼き魚" }] }, { mealNumber: 2, dishes: [{ name: "タコ・ライス" }] }];
  assert.deepEqual(selectGeneratedMeals(generated, 1, [{ name: "タコライス", count: 1 }]), [{ mealNumber: 1, dishes: [{ name: "タコ・ライス" }] }]);
  assert.equal(selectGeneratedMeals(generated, 3), null);
});

test("DB優先カタログが1・3・5・7食をAIなしで構成し、人数で分量を調整する", async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  for (const mealCount of [1, 3, 5, 7]) {
    const plan = await buildCatalogPlan({ profile: { servings: 1, allergens: [], allergenNote: "", preferences: "" }, conditions: { mealCount, budget: "ふつう", sideDishCount: 1, genre: "おまかせ", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: null }, excludedDishes: [], reuseIngredients: [] });
    assert.equal(plan.meals.length, mealCount);
    assert.deepEqual(plan.meals[0].dishes.map((item) => item.role), ["主食", "主菜", "副菜", "汁物"]);
    assert.ok(plan.shopping.length > 0);
    assert.equal(plan.meals[0].dishes.find((item) => item.name === "ごはん").ingredients[0].amount, "75g");
  }
});
test("カタログは指定料理を優先し、再抽選除外とアレルギーを適用する", async () => {
  const base = { profile: { servings: 2, allergens: [], allergenNote: "", preferences: "1食タコライス" }, conditions: { mealCount: 3, budget: "ふつう", sideDishCount: 1, genre: "おまかせ", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: null }, excludedDishes: [], reuseIngredients: [] };
  const requested = await buildCatalogPlan(base);
  assert.equal(requested.meals.flatMap((meal) => meal.dishes).filter((item) => item.name === "タコライス").length, 1);
  const excluded = await buildCatalogPlan({ ...base, profile: { ...base.profile, preferences: "" }, excludedDishes: ["タコライス"] });
  assert.ok(excluded.meals.every((meal) => meal.dishes.every((item) => item.name !== "タコライス")));
  const allergic = await buildCatalogPlan({ ...base, conditions: { ...base.conditions, mealCount: 1 }, profile: { ...base.profile, allergens: ["乳"], preferences: "" }, excludedDishes: [] });
  assert.ok(allergic.meals.every((meal) => meal.dishes.every((item) => item.name !== "タコライス")));
});

test("余剰食材を使えるカタログ献立を優先する", async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const plan = await buildCatalogPlan({ profile: { servings: 1, allergens: [], allergenNote: "", preferences: "1食タコライス" }, conditions: { mealCount: 1, budget: "ふつう", sideDishCount: 1, genre: "おまかせ", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: null }, excludedDishes: [], reuseIngredients: ["にんじん"] });
  const ingredients = plan.meals[0].dishes.flatMap((item) => item.ingredients);
  assert.equal(ingredients.find((item) => item.name === "玉ねぎ").amount, "0.25個");
  assert.ok(ingredients.some((item) => item.name === "にんじん"));
});

test("食材マスターの別名を買い物用の正規名へ統一する", () => {
  const aliases = createIngredientAliasMap([{ canonical_name: "玉ねぎ", aliases: ["玉葱", "たまねぎ"] }]);
  assert.equal(canonicalizeIngredientName("玉葱", aliases), "玉ねぎ");
});

 test("再抽選は必須料理と主食を維持し、元の副菜を除外する", () => {
   const target = { dishes: [{name:"ごはん",role:"主食"},{name:"タコライス",role:"主菜"},{name:"サラダ",role:"副菜"}] };
   assert.deepEqual(rerollExclusions(target, [{name:"タコライス",count:1}]), ["サラダ"]);
   assert.equal(sameMealDishes(target, {dishes:[...target.dishes].reverse()}), true);
   assert.equal(sameMealDishes(target, {dishes:[...target.dishes.slice(0,2),{name:"おひたし"}]}), false);
 });
 test("食目を料理名に含めない", () => {
   assert.deepEqual(extractRequestedDishes("2食目はオムライス"), [{name:"オムライス",count:1}]);
 });

test("自然な日本語の料理指定を解析し、AI向けの自由記述から除く", () => {
  for (const text of ["タコライスはいずれか1食に含める", "タコライスを1食含める", "タコライスを1食は含めてほしい"]) {
    assert.deepEqual(extractRequestedDishes(text), [{ name: "タコライス", count: 1 }]);
    assert.equal(stripRequestedDishPreferences(text + "、野菜を多めにしたい"), "野菜を多めにしたい");
  }
  assert.deepEqual(extractRequestedDishes("3食とも違う献立にしたい"), []);
  assert.deepEqual(extractRequestedDishes("カレーを2食入れてほしい"), [{ name: "カレー", count: 2 }]);
});

test("中華3食の副菜と汁物は独立して重複を避ける", async () => {
  const plan = await buildCatalogPlan({ profile: { servings: 1, allergens: [], allergenNote: "", preferences: "" }, conditions: { mealCount: 3, budget: "ふつう", sideDishCount: 1, genre: "中華", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: null }, excludedDishes: [], reuseIngredients: [] });
  assert.ok(plan);
  for (const role of ["副菜", "汁物"]) assert.equal(new Set(plan.meals.flatMap(m => m.dishes.filter(d => d.role === role).map(d => d.name))).size, 3);
});

test("2人3食・副菜2品・600kcal・節約の回帰テスト", async () => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const plan = await buildCatalogPlan({ profile: { servings: 2, allergens: [], allergenNote: "", preferences: "" }, conditions: { mealCount: 3, budget: "節約", sideDishCount: 2, genre: "おまかせ", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: 600 }, excludedDishes: [], reuseIngredients: [] });
    assert.ok(plan);
    assert.equal(plan.meals.length, 3);
    const families = plan.meals.flatMap(meal => meal.dishes.filter(d => d.role === "副菜").map(d => dishFamily(d.name)));
    assert.equal(new Set(families).size, 6);
    for (const meal of plan.meals) {
      assert.equal(meal.dishes.filter(d => d.role === "副菜").length, 2);
      assert.ok(meal.totalCalories <= 600);
      assert.ok(meal.mealEstimatedCost / 2 <= 300);
    }
  }
});

test("世界の家庭向け料理をジャンル指定より優先して組み合わせる", async () => {
  const { WORLD_DISH_METADATA } = require(join(buildDir, "recipe-catalog.js"));
  for (const name of Object.keys(WORLD_DISH_METADATA)) {
    const plan = await buildCatalogPlan({ profile: { servings: 2, allergens: [], allergenNote: "", preferences: "" }, conditions: { mealCount: 1, budget: "ふつう", sideDishCount: 2, genre: "中華", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: 600 }, requestedDishes: [{ name, count: 1 }], excludedDishes: [], reuseIngredients: [] });
    assert.ok(plan, name);
    assert.ok(plan.meals[0].dishes.some(d => d.name === name));
    assert.ok(plan.meals[0].totalCalories <= 600);
    assert.equal(plan.meals[0].dishes.filter(d => d.role === "副菜").length, 2);
  }
});

test("5食からの再抽選は除外・副菜数・予算・カロリーを維持する", async () => {
  const base = { profile: { servings: 2, allergens: [], allergenNote: "", preferences: "" }, conditions: { mealCount: 5, budget: "節約", sideDishCount: 2, genre: "おまかせ", staple: "おまかせ", proteins: ["おまかせ"], mealPrep: false, calorieLimit: 600 }, excludedDishes: [], reuseIngredients: [] };
  const plan = await buildCatalogPlan(base);
  assert.ok(plan);
  const excludedDishes = plan.meals.flatMap(m => m.dishes.filter(d => d.role === "主菜").map(d => d.name));
  const reuseIngredients = plan.meals.flatMap(m => m.dishes.flatMap(d => d.ingredients.map(i => i.name)));
  const result = await buildCatalogPlan({ ...base, conditions: { ...base.conditions, mealCount: 1 }, excludedDishes, reuseIngredients });
  assert.ok(result);
  assert.equal(result.meals.length, 1);
  const meal = result.meals[0];
  assert.equal(meal.dishes.filter(d => d.role === "副菜").length, 2);
  assert.ok(meal.totalCalories <= 600);
  assert.ok(meal.mealEstimatedCost <= 600);
  assert.ok(meal.dishes.every(d => !excludedDishes.some(name => namesReferToSameDish(name, d.name))));
});

test("世界料理の地域・調理方法・味付けは文字列で管理する", () => {
  const { WORLD_DISH_METADATA } = require(join(buildDir, "recipe-catalog.js"));
  for (const item of Object.values(WORLD_DISH_METADATA)) {
    for (const key of ["region", "method", "flavor"]) assert.equal(typeof item[key], "string");
    assert.equal(item.verifiedCooking, false);
  }
});
