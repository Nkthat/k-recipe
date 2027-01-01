import type { GenerateRequest } from "./schema";

export type IngredientLine = { name: string; amount: string };

export type MealDish = {
  name: string;
  ingredients: IngredientLine[];
  steps?: string[];
  calories?: number;
  estimatedCost?: number;
};

export type Meal = {
  mealNumber: number;
  dishes: MealDish[];
  totalCalories: number;
  mealEstimatedCost: number;
};

export type MealPlanTotals = {
  meals: Meal[];
  totalEstimatedCost: number;
};

export function normalizeFoodName(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .toLocaleLowerCase("ja-JP")
    .replace(/[\s\p{P}\p{S}]/gu, "")
    .replace(/(?:風|ふう|式|スタイル)$/u, "");
  const aliases: Record<string, string> = {
    人参: "にんじん",
    玉葱: "たまねぎ",
    たまねぎ: "たまねぎ",
    玉ねぎ: "たまねぎ",
    醤油: "しょうゆ",
    しょう油: "しょうゆ",
    食塩: "塩",
    長葱: "ねぎ",
    長ねぎ: "ねぎ",
    じゃが芋: "じゃがいも",
    馬鈴薯: "じゃがいも",
    豚挽肉: "豚ひき肉",
    豚ひき肉: "豚ひき肉",
    鶏挽肉: "鶏ひき肉",
    鶏ひき肉: "鶏ひき肉",
    牛挽肉: "牛ひき肉",
    牛ひき肉: "牛ひき肉",
  };
  return aliases[normalized] ?? normalized;
}

export function namesReferToSameDish(left: string, right: string): boolean {
  const a = normalizeFoodName(left);
  const b = normalizeFoodName(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  return bigramSimilarity(a, b) >= 0.82;
}

function bigramSimilarity(left: string, right: string): number {
  if (left.length < 3 || right.length < 3) return 0;
  const grams = (value: string) => {
    const result = new Set<string>();
    for (let index = 0; index < value.length - 1; index += 1) {
      result.add(value.slice(index, index + 2));
    }
    return result;
  };
  const leftGrams = grams(left);
  const rightGrams = grams(right);
  const intersection = [...leftGrams].filter((gram) => rightGrams.has(gram)).length;
  return (2 * intersection) / (leftGrams.size + rightGrams.size);
}

export type RequestedDish = { name: string; count: number };

/** Parse count constraints once, keeping unrelated preferences intact. */
function parseDishPreferences(preferences: string) {
  const requests = new Map<string, RequestedDish>();
  const remaining: string[] = [];
  for (const raw of preferences.normalize("NFKC").split(/[、,。;；\n]/u)) {
    const clause = raw.trim();
    if (!clause) continue;
    const reverse = clause.match(/^(.+?)(?:を|は)\s*(?:いずれか(?:の)?\s*)?(\d{1,2})\s*食(?:分)?\s*(?:は|に)?\s*(?:含め(?:る|て(?:ほしい|欲しい|ください)?)|入れ(?:る|て(?:ほしい|欲しい|ください)?)|食べたい|希望(?:する)?)$/u);
    const forward = clause.match(/^(\d{1,2})\s*食(目)?(?:分(?:の)?)?\s*(?:は|に|で|を)?\s*(.+)$/u);
    const count = reverse ? Number(reverse[2]) : forward ? (forward[2] ? 1 : Number(forward[1])) : 0;
    const name = (reverse?.[1] ?? forward?.[3] ?? "").split(/を/u, 1)[0]
      .replace(/(?:にしたい|にして|にする|指定|希望|お願いします|ください|が食べたい|食べたい|が好き|がいい|が良い)$/u, "").trim();
    if (!name || count < 1 || /^(?:含め|入れ|とも|ずつ|分け|違う|同じ|全部|それぞれ|目)/u.test(name)) {
      remaining.push(clause);
      continue;
    }
    const key = normalizeFoodName(name);
    requests.set(key, { name, count: (requests.get(key)?.count ?? 0) + count });
  }
  return { requests: [...requests.values()], remaining: remaining.join("、") };
}

export function extractRequestedDishes(preferences: string): RequestedDish[] {
  return parseDishPreferences(preferences).requests;
}

export function stripRequestedDishPreferences(preferences: string): string {
  return parseDishPreferences(preferences).remaining;
}

export function getRemainingRequestedDishes(preferences: string, preservedMeals: Meal[]): RequestedDish[] {
  return extractRequestedDishes(preferences).map((request) => ({
    ...request,
    count: Math.max(0, request.count - preservedMeals.filter((meal) =>
      meal.dishes.some((dish) => namesReferToSameDish(dish.name, request.name)),
    ).length),
  })).filter((request) => request.count > 0);
}

/** Keep required dishes, but never return the same complete meal on reroll. */
export function sameMealDishes(left: { dishes: { name: string }[] }, right: { dishes: { name: string }[] }): boolean {
  return left.dishes.length === right.dishes.length && left.dishes.every((dish) =>
    right.dishes.some((other) => namesReferToSameDish(dish.name, other.name)));
}

export function rerollExclusions(target: { dishes: { name: string; role?: string }[] }, required: RequestedDish[]): string[] {
  const optional = target.dishes.filter((dish) => dish.role !== "主食" &&
    !required.some((request) => namesReferToSameDish(dish.name, request.name)));
  const mains = optional.filter((dish) => dish.role === "主菜");
  return (mains.length ? mains : optional).map((dish) => dish.name);
}

export function getSavedRecipeReuseIngredients(
  recipes: Array<{ ingredients: Array<{ name: string }> }>,
): string[] {
  return [...new Set(recipes.flatMap((recipe) => recipe.ingredients
    .map((ingredient) => ingredient.name.trim())
    .filter(Boolean)))].slice(0, 100);
}

export function selectGeneratedMeals<T extends { mealNumber: number; dishes: Array<{ name: string }> }>(
  meals: T[],
  expectedMealCount: number,
  requestedDishes: RequestedDish[] = [],
): T[] | null {
  if (meals.length < expectedMealCount) return null;
  const ranked = meals
    .map((meal, index) => ({
      meal,
      index,
      score: requestedDishes.reduce((score, request) => score + (meal.dishes.some((dish) => namesReferToSameDish(dish.name, request.name)) ? 1 : 0), 0),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, expectedMealCount)
    .sort((left, right) => left.index - right.index);
  return ranked.map(({ meal }, index) => ({ ...meal, mealNumber: index + 1 }));
}
export function validateMealConstraints(input: {
  meals: Meal[];
  expectedMealCount: number;
  excludedDishes?: string[];
  requestedDishes?: RequestedDish[];
  allergens?: string[];
}): string | null {
  const { meals, expectedMealCount, excludedDishes = [], requestedDishes = [], allergens = [] } = input;
  if (meals.length !== expectedMealCount || meals.some((meal, index) => meal.mealNumber !== index + 1 || meal.dishes.length === 0)) {
    return "食数または料理数が条件に一致しません。";
  }

  for (const meal of meals) {
    const names: string[] = [];
    for (const dish of meal.dishes) {
      if (names.some((name) => namesReferToSameDish(name, dish.name))) {
        return "同じ食事の中に料理名が重複しています。";
      }
      names.push(dish.name);
      if (excludedDishes.some((name) => namesReferToSameDish(name, dish.name))) {
        return "再抽選対象外の料理が含まれています。";
      }
      const ingredientText = normalizeFoodName([
        dish.name,
        ...dish.ingredients.map((ingredient) => ingredient.name),
        ...(dish.steps ?? []),
      ].join(" "));
      if (allergens.some((allergen) => allergenTerms(allergen).some((term) => ingredientText.includes(term)))) {
        return "アレルギー対象の食材が含まれている可能性があります。";
      }
    }
  }

  const allDishes = meals.flatMap((meal) => meal.dishes.map((dish) => dish.name));
  for (const request of requestedDishes) {
    const actualCount = allDishes.filter((name) => namesReferToSameDish(name, request.name)).length;
    if (actualCount !== request.count) {
      return `指定料理「${request.name}」の回数が条件に一致しません。`;
    }
  }
  return null;
}

export function buildConstraintRetryInput(
  input: GenerateRequest,
  rejectedDishNames: string[],
  constraintError: string,
): GenerateRequest {
  const requested = input.requestedDishes ?? [];
  const retryExclusions = rejectedDishNames.filter((name) =>
    !requested.some((item) => namesReferToSameDish(name, item.name)),
  );
  const retryNotice = `前回の出力は制約違反です（${constraintError}）。条件を再確認して作り直してください。`;
  return {
    ...input,
    profile: {
      ...input.profile,
      preferences: [retryNotice, input.profile.preferences].filter(Boolean).join("\n").slice(0, 300),
    },
    excludedDishes: [...new Set([...input.excludedDishes, ...retryExclusions])],
  };
}

function allergenTerms(allergen: string): string[] {
  const key = normalizeFoodName(allergen);
  const aliases: Record<string, string[]> = {
    卵: ["卵", "鶏卵", "マヨネーズ"],
    乳: ["乳製品", "牛乳", "乳糖", "バター", "チーズ", "ヨーグルト", "生クリーム", "ホエイ", "カゼイン"],
    小麦: ["小麦", "小麦粉", "パン", "パン粉", "麺", "パスタ", "うどん", "そば", "醤油", "しょうゆ", "しょう油"],
    大豆: ["大豆", "豆腐", "豆乳", "みそ", "味噌", "納豆", "しょうゆ", "醤油"],
    魚: ["魚", "魚介", "鮭", "サーモン", "かつお", "さば", "いわし", "だし汁"],
    ごま: ["ごま", "ゴマ", "胡麻"],
    えび: ["えび", "海老", "shrimp"],
    かに: ["かに", "蟹", "crab"],
    そば: ["そば", "蕎麦"],
    落花生: ["落花生", "ピーナッツ", "peanut"],
  };
  return [...new Set((aliases[key] ?? [key]).map(normalizeFoodName).filter(Boolean))];
}

type ParsedAmount = { value: number; unit: string; originalUnit: string };

function parseAmount(amount: string): ParsedAmount | null {
  const valueText = amount.trim();
  const prefixMatch = valueText.match(/^(大さじ|小さじ)\s*(\d+\/\d+|\d+(?:\.\d+)?)$/u);
  const match = prefixMatch
    ? [valueText, prefixMatch[2], prefixMatch[1]] as RegExpMatchArray
    : valueText.match(/^(\d+\/\d+|\d+(?:\.\d+)?)\s*(kg|g|ml|l|個|本|枚|袋|パック|大さじ|小さじ|合|丁|束|かけ)?$/iu);
  if (!match) return null;
  const originalUnit = (match[2] ?? "").toLocaleLowerCase("ja-JP");
  const numeric = match[1].includes("/")
    ? Number(match[1].split("/")[0]) / Number(match[1].split("/")[1])
    : Number(match[1]);
  if (!Number.isFinite(numeric)) return null;
  if (originalUnit === "kg") return { value: numeric * 1000, unit: "g", originalUnit };
  if (originalUnit === "l") return { value: numeric * 1000, unit: "ml", originalUnit };
  return { value: numeric, unit: originalUnit, originalUnit };
}
export function sumIngredientAmounts(amounts: string[]): string {
  const parsed = amounts.map(parseAmount);
  if (parsed.some((amount) => amount === null)) return amounts.map((amount) => amount.trim()).join(" + ");
  const values = parsed as ParsedAmount[];
  const unit = values[0]?.unit ?? "";
  if (values.some((amount) => amount.unit !== unit)) return amounts.map((amount) => amount.trim()).join(" + ");
  const total = values.reduce((sum, amount) => sum + amount.value, 0);
  const displayUnit = unit === "g" && values.every((amount) => amount.originalUnit === "kg") ? "kg"
    : unit === "ml" && values.every((amount) => amount.originalUnit === "l") ? "l"
      : unit;
  const displayValue = displayUnit === "kg" || displayUnit === "l" ? total / 1000 : total;
  const formattedValue = Number(displayValue.toFixed(2));
  return displayUnit === "大さじ" || displayUnit === "小さじ" ? displayUnit + formattedValue : formattedValue + displayUnit;
}

export function aggregateShoppingIngredients(dishes: MealDish[]): Array<{ aisle: "野菜" | "肉魚" | "乳製品卵" | "調味料" | "その他"; name: string; amount: string }> {
  const grouped = new Map<string, { name: string; amounts: string[] }>();
  for (const dish of dishes) {
    for (const ingredient of dish.ingredients) {
      const name = ingredient.name.trim();
      const key = normalizeFoodName(name);
      if (!key) continue;
      const current = grouped.get(key) ?? { name, amounts: [] };
      current.amounts.push(ingredient.amount.trim());
      grouped.set(key, current);
    }
  }
  return [...grouped.values()].map(({ name, amounts }) => ({
    aisle: aisleForIngredient(name),
    name,
    amount: sumIngredientAmounts(amounts),
  }));
}

export function canReplaceMeal(input: { currentPlanId: string; expectedPlanId: string; targetMealNumber: number; confirmedMealNumbers?: number[] }): boolean {
  return input.currentPlanId === input.expectedPlanId
    && !input.confirmedMealNumbers?.includes(input.targetMealNumber);
}

type ReplaceablePlan<TMeal extends Meal> = {
  id: string;
  meals: TMeal[];
  shopping: Array<{ id: string; name: string; amount: string; aisle: "野菜" | "肉魚" | "乳製品卵" | "調味料" | "その他" }>;
  checkedIds: string[];
  confirmedMealNumbers?: number[];
  totalEstimatedCost?: number;
};

export function replaceMealInPlan<TMeal extends Meal, TPlan extends ReplaceablePlan<TMeal>>(
  plan: TPlan,
  targetMealNumber: number,
  replacement: TMeal,
  pantry: string[] = [],
): TPlan | null {
  if (plan.confirmedMealNumbers?.includes(targetMealNumber) || !plan.meals.some((meal) => meal.mealNumber === targetMealNumber)) return null;
  const meals = plan.meals
    .map((meal) => meal.mealNumber === targetMealNumber ? replacement : meal)
    .sort((left, right) => left.mealNumber - right.mealNumber);
  const checkedNames = new Set(plan.shopping.filter((item) => plan.checkedIds.includes(item.id)).map((item) => normalizeFoodName(item.name)));
  const normalizedPantry = pantry.map(normalizeFoodName).filter(Boolean);
  const shopping = aggregateShoppingIngredients(meals.flatMap((meal) => meal.dishes)).map((item) => {
    const id = `ingredient:${normalizeFoodName(item.name)}`;
    return { ...item, id };
  });
  const checkedIds = shopping
    .filter((item) => checkedNames.has(normalizeFoodName(item.name)) || normalizedPantry.some((name) => normalizeFoodName(item.name).includes(name)))
    .map((item) => item.id);
  const totals = calculatePlanTotals({ ...plan, meals, totalEstimatedCost: plan.totalEstimatedCost ?? 0 });
  return { ...plan, ...totals, shopping, checkedIds };
}

function aisleForIngredient(name: string): "野菜" | "肉魚" | "乳製品卵" | "調味料" | "その他" {
  if (/鶏|豚|牛|ひき肉|肉|魚|鮭|さば|鯖|まぐろ|ツナ|えび|いか|たこ/u.test(name)) return "肉魚";
  if (/卵|牛乳|チーズ|バター|ヨーグルト|生クリーム/u.test(name)) return "乳製品卵";
  if (/醤油|しょうゆ|味噌|みそ|みりん|料理酒|酒|砂糖|塩|酢|油|だし|コンソメ|小麦粉|片栗粉|カレー粉|ごま油/u.test(name)) return "調味料";
  if (/野菜|玉ねぎ|たまねぎ|ねぎ|にんじん|人参|じゃがいも|キャベツ|白菜|大根|トマト|きのこ|しめじ|えのき|ピーマン|ほうれん草|レタス|もやし|なす|ブロッコリー/u.test(name)) return "野菜";
  return "その他";
}

export function calculatePlanTotals<T extends MealPlanTotals>(plan: T): T {
  const meals = plan.meals.map((meal) => ({
    ...meal,
    totalCalories: meal.dishes.reduce((sum, dish) => sum + (Number.isFinite(dish.calories) ? dish.calories! : 0), 0),
    mealEstimatedCost: meal.dishes.reduce((sum, dish) => sum + (Number.isFinite(dish.estimatedCost) ? dish.estimatedCost! : 0), 0),
  }));
  return { ...plan, meals, totalEstimatedCost: meals.reduce((sum, meal) => sum + meal.mealEstimatedCost, 0) };
}
