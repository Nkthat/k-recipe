import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const buildDir = process.env.K_RECIPE_TEST_BUILD_DIR;
if (!buildDir) throw new Error("Run tests with npm test so TypeScript helpers are compiled first.");
const { buildCatalogPlan, diagnoseCatalogPlan } = require(join(buildDir, "recipe-catalog.js"));

const base = (over = {}) => ({
  profile: { servings: 2, allergens: [], allergenNote: "", preferences: "", ...(over.profile ?? {}) },
  conditions: { mealCount: 3, budget: "ふつう", sideDishCount: 1, genre: "おまかせ", staple: "おまかせ",
    proteins: ["おまかせ"], mealPrep: false, calorieLimit: null, ...(over.conditions ?? {}) },
  excludedDishes: [], reuseIngredients: [],
  ...(over.requestedDishes ? { requestedDishes: over.requestedDishes } : {}),
});

test("diagnoseCatalogPlan reports hit with candidate counts", async () => {
  const { plan, diagnosis } = await diagnoseCatalogPlan(base());
  assert.ok(plan);
  assert.equal(diagnosis.hit, true);
  assert.equal(diagnosis.reason, "hit");
  assert.ok(diagnosis.candidateCount >= 3);
  assert.ok(diagnosis.localRecipeCount >= 70);
});

test("diagnoseCatalogPlan classifies a miss instead of returning bare null", async () => {
  const { plan, diagnosis } = await diagnoseCatalogPlan(
    base({ conditions: { genre: "和食", proteins: ["牛肉"], mealCount: 21 } }));
  assert.equal(plan, null);
  assert.equal(diagnosis.hit, false);
  assert.equal(diagnosis.reason, "not_enough_unique_candidates");
  assert.ok(diagnosis.rejections.genre > 0);
});

test("every genre x protein cell hits for 3 meals from the local catalog", async () => {
  for (const genre of ["和食", "洋食", "中華", "和洋折衷"]) {
    for (const protein of ["鶏肉", "豚肉", "牛肉", "ひき肉", "魚介", "豆腐・卵"]) {
      const plan = await buildCatalogPlan(base({ conditions: { genre, proteins: [protein], mealCount: 3 } }));
      assert.ok(plan, `${genre}/${protein} should hit`);
      assert.equal(plan.meals.length, 3);
      const mains = plan.meals.map((m) => m.dishes.find((d) => d.role === "主菜")?.name);
      assert.equal(new Set(mains).size, 3, `${genre}/${protein} mains must not repeat`);
    }
  }
});

test("requested dishes including curry rice are covered by the catalog", async () => {
  for (const name of ["タコライス", "カレーライス", "麻婆豆腐"]) {
    const plan = await buildCatalogPlan(base({ requestedDishes: [{ name, count: 1 }] }));
    assert.ok(plan, `${name} should hit`);
    const names = plan.meals.flatMap((m) => m.dishes.map((d) => d.name));
    assert.ok(names.some((n) => n.includes(name)), `${name} must be included`);
  }
});

test("bread and noodle staples swap the staple dish", async () => {
  const bread = await buildCatalogPlan(base({ conditions: { staple: "パン", mealCount: 1 } }));
  assert.ok(bread);
  assert.ok(bread.meals[0].dishes.some((d) => d.role === "主食" && d.name === "食パン"));
  const noodle = await buildCatalogPlan(base({ conditions: { staple: "麺類", mealCount: 1 } }));
  assert.ok(noodle);
  assert.ok(noodle.meals[0].dishes.some((d) => d.role === "主食" && d.name === "うどん"));
});

test("allergen exclusion is not weakened by the larger catalog", async () => {
  const plan = await buildCatalogPlan(base({ profile: { allergens: ["卵"] }, conditions: { mealCount: 7 } }));
  assert.ok(plan);
  const text = plan.meals.flatMap((m) => m.dishes.flatMap((d) => [d.name, ...d.ingredients.map((i) => i.name), ...d.steps])).join(" ");
  assert.ok(!text.includes("卵"), "egg must not appear");
  assert.ok(!text.includes("マヨネーズ"), "mayonnaise must not appear");
  const wheat = await buildCatalogPlan(base({ profile: { allergens: ["小麦"] }, conditions: { staple: "パン", mealCount: 1 } }));
  assert.equal(wheat, null, "bread staple must not bypass wheat exclusion");
});
