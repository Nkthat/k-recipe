import type { GENRES } from "./constants";
import type { MealPlan } from "./schema";

export type Profile = {
  servings: number;
  allergens: string[];
  allergenNote: string;
  preferences: string;
  /** 一度「はじめる」を押すまでモーダルを出し続ける。 */
  confirmed: boolean;
};

export type Conditions = {
  mealCount: number;
  budget: "かなり節約上手" | "節約" | "ふつう" | "ちょっと贅沢";
  sideDishCount: number;
  genre: (typeof GENRES)[number];
  proteins: string[];
  staple?: "おまかせ" | "ごはん" | "パン" | "麺類" | "主食なし";
  mealPrep: boolean;
  calorieLimit: number | null;
};

export type Dish = MealPlan["meals"][number]["dishes"][number];

export type ShoppingItem = MealPlan["shopping"][number] & {
  id: string;
};

export type PantryItem = {
  name: string;
  /** 空欄は「在庫あり」扱い。単位が不明な在庫は数量差引には使わない。 */
  amount: string;
};

/** 画面に出す献立。チェック状態も一緒に端末へ残す。 */
export type StoredPlan = {
  id: string;
  createdAt: string;
  mealPrep: boolean;
  servings: number;
  calorieLimit: number | null;
  title: string;
  summary: string;
  meals: MealPlan["meals"];
  shopping: ShoppingItem[];
  checkedIds: string[];
  confirmedMealNumbers?: number[];
  totalEstimatedCost?: number;
};

/** ハートで保存した1品。献立を作り直しても残す。 */
export type SavedRecipe = Dish & {
  id: string;
  savedAt: string;
  sourceKey: string;
  servings: number;
  mealPrep: boolean;
};

export type AppState = {
  profile: Profile;
  conditions: Conditions;
  plan: StoredPlan | null;
  planHistory: StoredPlan[];
  savedRecipes: SavedRecipe[];
};
