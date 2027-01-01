export type FoodFact = { name: string; kcalPer100g: number; yenPer100g: number; source: string; priceSource: string; aliases?: string[]; gramsPerUnit?: Record<string, number> };
export type Ingredient = { name: string; amount: string };
const normalize = (value: string) => value.normalize("NFKC").trim();
export function validateFoodFacts(facts: FoodFact[]) {
  const index = new Map<string, FoodFact>();
  for (const fact of facts) {
    if (!normalize(fact.name) || !fact.source.trim() || !fact.priceSource.trim() || !Number.isFinite(fact.kcalPer100g) || fact.kcalPer100g < 0 || !Number.isFinite(fact.yenPer100g) || fact.yenPer100g < 0) throw new Error("Invalid food fact");
    for (const weight of Object.values(fact.gramsPerUnit ?? {})) if (!Number.isFinite(weight) || weight <= 0) throw new Error("Invalid unit weight");
    for (const name of [fact.name, ...(fact.aliases ?? [])]) {
      const key = normalize(name);
      if (!key || (index.has(key) && index.get(key) !== fact)) throw new Error("Duplicate food alias: " + key);
      index.set(key, fact);
    }
  }
  return index;
}
export function ingredientGrams(amount: string, fact: FoodFact): number | null {
  const text = normalize(amount).replace(/^(大さじ|小さじ|カップ)\s*(.+)$/, "$2$1");
  if (fact.name === "水" && text === "適量") return 0;
  if (fact.name === "塩" && text === "少々") return 0.5;
  const match = text.match(/^(?:(\d+(?:\.\d+)?)\s*\/\s*(\d+)|(\d+(?:\.\d+)?))\s*(.+)$/);
  if (!match) return null;
  const quantity = match[3] !== undefined ? Number(match[3]) : Number(match[1]) / Number(match[2]);
  const unit = match[4].trim();
  const weight = unit.toLowerCase() === "g" ? 1 : unit.toLowerCase() === "kg" ? 1000 : fact.gramsPerUnit?.[unit];
  const grams = quantity * (weight ?? NaN);
  return Number.isFinite(grams) && grams >= 0 ? grams : null;
}
export function calculateIngredientTotals(ingredients: Ingredient[], facts: FoodFact[]) {
  const index = validateFoodFacts(facts);
  let calories = 0, cost = 0;
  const missing: string[] = [];
  for (const ingredient of ingredients) {
    const fact = index.get(normalize(ingredient.name));
    const grams = fact ? ingredientGrams(ingredient.amount, fact) : null;
    if (!fact || grams === null) { missing.push(ingredient.name); continue; }
    calories += grams * fact.kcalPer100g / 100;
    cost += grams * fact.yenPer100g / 100;
  }
  return { calories: Math.round(calories), cost: Math.round(cost), complete: ingredients.length > 0 && missing.length === 0, missing };
}
// Catalog calories are per person; ingredient quantities and cost are for the entire recipe.
export function applyFoodFacts<T extends {ingredients: Ingredient[]; calories: number; estimatedCost: number}>(dish: T, servings: number, facts: FoodFact[]): T {
  if (!Number.isFinite(servings) || servings <= 0 || !facts.length) return dish;
  const totals = calculateIngredientTotals(dish.ingredients, facts);
  return totals.complete ? {...dish, calories: Math.ceil(totals.calories / servings), estimatedCost: totals.cost} : dish;
}
export type RecipeKnowledge = { name: string; cuisine: string; ingredients: string[]; steps: string[]; region?: string; method?: string; flavor?: string };
export function retrieveRecipeKnowledge(query: string[], records: RecipeKnowledge[], limit = 3) {
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const terms = [...new Set(query.map(norm).filter(t => t.length >= 2 && !['おまかせ','指定なし'].includes(t)))];
  const seen = new Set<string>();
  return records.map(record => {
    const name = norm(record.name), cuisine = norm(record.cuisine), ingredients = record.ingredients.map(norm);
    const tags = [record.region, record.method, record.flavor].filter((v): v is string => Boolean(v)).map(norm);
    const score = terms.reduce((sum, term) => sum + (name === term ? 30 : name.includes(term) ? 12 : 0) + (cuisine === term ? 3 : 0) + (tags.some(t => t.includes(term)) ? 6 : 0) + (ingredients.some(i => i === term) ? 2 : 0), 0);
    return { record, score };
  }).filter(x => x.score > 0).sort((a,b) => b.score-a.score).filter(({record}) => {
    const key = norm(record.name);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, Math.max(0, Math.min(5, limit))).map(x => x.record);
}
