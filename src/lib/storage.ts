import { DEFAULT_CONDITIONS, DEFAULT_PROFILE, STORAGE_KEY } from "./constants";
import { mealPlanSchema } from "./schema";
import type { AppState, Conditions, Dish, Profile, SavedRecipe, StoredPlan } from "./types";

const STORAGE_WARNING = "この端末に保存できませんでした。ブラウザの保存設定を確認してください。";

export type PersistedSnapshot = AppState & {
  warning: string | null;
};

export function defaultAppState(): AppState {
  return {
    profile: { ...DEFAULT_PROFILE, allergens: [] },
    conditions: { ...DEFAULT_CONDITIONS, proteins: ["おまかせ"] },
    plan: null,
    planHistory: [],
    savedRecipes: [],
  };
}

function readProfile(value: unknown): Profile {
  const base = { ...DEFAULT_PROFILE, allergens: [] as string[] };
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<Profile>;
  const servings =
    typeof raw.servings === "number" && raw.servings >= 1 && raw.servings <= 10
      ? Math.round(raw.servings)
      : base.servings;
  const allergens = Array.isArray(raw.allergens)
    ? raw.allergens.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 12)
    : [];
  return {
    servings,
    allergens,
    allergenNote: typeof raw.allergenNote === "string" ? raw.allergenNote.slice(0, 200) : "",
    preferences: typeof raw.preferences === "string" ? raw.preferences.slice(0, 300) : "",
    confirmed: raw.confirmed === true,
  };
}

function readCalorieLimit(value: unknown): number | null {
  if (typeof value === "number" && value >= 200 && value <= 2000) return Math.round(value);
  if (value === "500kcal以下") return 500;
  if (value === "600kcal以下") return 600;
  return null;
}

function readConditions(value: unknown): Conditions {
  const base: Conditions = { ...DEFAULT_CONDITIONS, proteins: ["おまかせ"], staple: "おまかせ" };
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<Conditions> & { days?: number; calories?: unknown };
  const fromCount = typeof raw.mealCount === "number" ? Math.round(raw.mealCount) : null;
  const fromDays = raw.days === 1 || raw.days === 3 || raw.days === 5 || raw.days === 7 ? raw.days : null;
  const mealCount = fromCount != null && fromCount >= 1 && fromCount <= 21 ? fromCount : (fromDays ?? base.mealCount);
  const sideDishCount =
    typeof raw.sideDishCount === "number" && raw.sideDishCount >= 0 && raw.sideDishCount <= 3
      ? Math.round(raw.sideDishCount)
      : base.sideDishCount;
  const proteins = Array.isArray(raw.proteins)
    ? raw.proteins.filter((item): item is string => typeof item === "string" && item.length > 0).slice(0, 7)
    : base.proteins;
  const staple =
    raw.staple === "おまかせ" ||
    raw.staple === "ごはん" ||
    raw.staple === "パン" ||
    raw.staple === "麺類" ||
    raw.staple === "主食なし"
      ? raw.staple
      : base.staple ?? "おまかせ";
  return {
    mealCount,
    budget:
      raw.budget === "かなり節約上手" || raw.budget === "節約" || raw.budget === "ふつう" || raw.budget === "ちょっと贅沢"
        ? raw.budget
        : base.budget,
    sideDishCount,
    genre:
      raw.genre === "おまかせ" ||
      raw.genre === "和食" ||
      raw.genre === "洋食" ||
      raw.genre === "中華" ||
      raw.genre === "和洋折衷"
        ? raw.genre
        : base.genre,
    proteins: proteins.length > 0 ? proteins : ["おまかせ"],
    staple,
    mealPrep: raw.mealPrep === true,
    calorieLimit: readCalorieLimit(raw.calorieLimit ?? raw.calories),
  };
}

function isDish(value: unknown): value is Dish {
  if (!value || typeof value !== "object") return false;
  const dish = value as Dish;
  return (
    typeof dish.name === "string" &&
    typeof dish.role === "string" &&
    typeof dish.summary === "string" &&
    typeof dish.calories === "number" &&
    Array.isArray(dish.ingredients) &&
    Array.isArray(dish.steps) &&
    !!dish.storage &&
    typeof dish.storage === "object"
  );
}

function readSavedRecipes(value: unknown): SavedRecipe[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is SavedRecipe => {
      if (!isDish(item) || !item || typeof item !== "object") return false;
      const recipe = item as SavedRecipe;
      return typeof recipe.id === "string" && typeof recipe.sourceKey === "string";
    })
    .slice(0, 80);
}

function readPlan(value: unknown): StoredPlan | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<StoredPlan> & { days?: { dishes?: unknown; totalCalories?: unknown }[] };
  const meals = Array.isArray(raw.meals)
    ? raw.meals
    : Array.isArray(raw.days)
      ? raw.days.map((day, index) => ({
          mealNumber: index + 1,
          dishes: day.dishes,
          totalCalories: day.totalCalories,
        }))
      : undefined;
  const parsed = mealPlanSchema.safeParse({
    title: raw.title,
    summary: raw.summary,
    meals,
    shopping: Array.isArray(raw.shopping)
      ? raw.shopping.map((item) => {
          if (!item || typeof item !== "object") return item;
          const { aisle, name, amount } = item as StoredPlan["shopping"][number];
          return { aisle, name, amount };
        })
      : raw.shopping,
  });
  if (!parsed.success || typeof raw.id !== "string") return null;

  const shopping = parsed.data.shopping.map((item, index) => {
    const existing = Array.isArray(raw.shopping) ? raw.shopping[index] : undefined;
    const id =
      existing && typeof existing === "object" && "id" in existing && typeof existing.id === "string"
        ? existing.id
        : `${item.aisle}:${item.name}:${index}`;
    return { ...item, id };
  });
  const known = new Set(shopping.map((item) => item.id));
  const checkedIds = Array.isArray(raw.checkedIds)
    ? raw.checkedIds.filter((id): id is string => typeof id === "string" && known.has(id))
    : [];

  return {
    id: raw.id,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString(),
    mealPrep: raw.mealPrep === true,
    servings: typeof raw.servings === "number" ? raw.servings : 2,
    calorieLimit: readCalorieLimit(raw.calorieLimit),
    title: parsed.data.title,
    summary: parsed.data.summary,
    meals: parsed.data.meals,
    shopping,
    checkedIds,
    totalEstimatedCost: typeof raw.totalEstimatedCost === "number" ? raw.totalEstimatedCost : undefined,
    confirmedMealNumbers: Array.isArray(raw.confirmedMealNumbers) ? raw.confirmedMealNumbers.filter(n => parsed.data.meals.some(m => m.mealNumber === n)) : [],
  };
}

export function loadAppState(): AppState {
  if (typeof window === "undefined") return defaultAppState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultAppState();
    return parseAppState(JSON.parse(raw) as unknown);
  } catch {
    return defaultAppState();
  }
}

export function parseAppState(value: unknown): AppState {
  if (!value || typeof value !== "object") return defaultAppState();
  const data = value as Partial<AppState>;
  const planHistory = Array.isArray(data.planHistory)
    ? data.planHistory.map(readPlan).filter((plan): plan is StoredPlan => plan !== null).slice(0, 20)
    : [];
  return {
    profile: readProfile(data.profile),
    conditions: readConditions(data.conditions),
    plan: readPlan(data.plan),
    planHistory,
    savedRecipes: readSavedRecipes(data.savedRecipes),
  };
}

function saveAppState(state: AppState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

const serverSnapshot: PersistedSnapshot = { ...defaultAppState(), warning: null };
let snapshot: PersistedSnapshot = serverSnapshot;
let hydrated = false;
const listeners = new Set<() => void>();

function ensureHydrated() {
  if (hydrated || typeof window === "undefined") return;
  snapshot = { ...loadAppState(), warning: null };
  hydrated = true;
}

export function getServerSnapshot() {
  return serverSnapshot;
}

export function getPersistedSnapshot() {
  ensureHydrated();
  return snapshot;
}

export function subscribePersisted(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 同じ内容なら書き込まない。変わったときだけ localStorage と画面を更新する。 */
export function updatePersisted(updater: (prev: AppState) => AppState) {
  ensureHydrated();
  const prev: AppState = {
    profile: snapshot.profile,
    conditions: snapshot.conditions,
    plan: snapshot.plan,
    planHistory: snapshot.planHistory,
    savedRecipes: snapshot.savedRecipes,
  };
  const next = updater(prev);
  if (next === prev) return;
  const savedOk = saveAppState(next);
  snapshot = { ...next, warning: savedOk ? null : STORAGE_WARNING };
  listeners.forEach((listener) => listener());
}
