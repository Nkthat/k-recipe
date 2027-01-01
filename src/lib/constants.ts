export const ALLERGENS = ["卵", "乳", "小麦", "えび", "かに", "そば", "落花生"] as const;

export const MEAL_PRESETS = [1, 3, 5, 7] as const;
export const CALORIE_PRESETS = [
  { label: "制限なし", value: null },
  { label: "500kcal以下", value: 500 },
  { label: "600kcal以下", value: 600 },
] as const;

export const BUDGETS = [
  { label: "かなり節約上手（〜200円/食）", value: "かなり節約上手" },
  { label: "節約（200〜300円/食）", value: "節約" },
  { label: "ふつう（300〜500円/食）", value: "ふつう" },
  { label: "ちょっと贅沢（500円〜/食）", value: "ちょっと贅沢" },
] as const;
export const BUDGET_DESCRIPTIONS: Record<string, string> = {
  かなり節約上手: "かなり節約上手（〜200円/食）",
  節約: "節約（200〜300円/食）",
  ふつう: "ふつう（300〜500円/食）",
  ちょっと贅沢: "ちょっと贅沢（500円〜/食）",
};

export const SIDE_DISH_COUNTS = [0, 1, 2, 3] as const;

export const GENRES = ["おまかせ", "和食", "洋食", "中華", "和洋折衷"] as const;
export const PROTEINS = ["鶏肉", "豚肉", "牛肉", "ひき肉", "魚介", "豆腐・卵", "おまかせ"] as const;
export const AISLES = ["野菜", "肉魚", "乳製品卵", "調味料", "その他"] as const;
export const DISH_ROLES = ["主食", "主菜", "副菜", "汁物"] as const;

export const STORAGE_KEY = "k-recipe:kondate:v1";

export const LOADING_MESSAGES = [
  "食ごとの組み合わせを考えています",
  "家庭向けの手順に書き起こしています",
  "売り場ごとの買い物リストにまとめています",
];

export const DEFAULT_PROFILE = {
  servings: 2,
  allergens: [] as string[],
  allergenNote: "",
  preferences: "",
  confirmed: false,
};

export const DEFAULT_CONDITIONS = {
  mealCount: 3,
  budget: "ふつう" as const,
  sideDishCount: 1,
  genre: "おまかせ" as const,
  proteins: ["おまかせ"] as string[],
  mealPrep: false,
  /** null はカロリー制限なし。数値は1人1食の上限。 */
  calorieLimit: null as number | null,
};

