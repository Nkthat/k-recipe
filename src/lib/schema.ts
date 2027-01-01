import { z } from "zod";

import { AISLES, DISH_ROLES, GENRES, PROTEINS } from "./constants";

/** Gemini の構造化出力は、数値の範囲や配列の長さ制限が多いと拒否する。制約はプロンプト側で伝える。 */
const storageSchema = z.object({
  method: z.enum(["冷蔵", "冷凍", "当日"]),
  days: z.number(),
  note: z.string(),
});

const dishSchema = z.object({
  role: z.string().transform((val) => {
    return (DISH_ROLES as readonly string[]).includes(val)
      ? (val as (typeof DISH_ROLES)[number])
      : DISH_ROLES[0];
  }),
  name: z.string().catch("おすすめの一品"),
  calories: z.coerce.number().catch(0),
  estimatedCost: z.coerce.number().catch(0),
  summary: z.string().catch(""),
  ingredients: z
    .array(
      z.object({
        name: z.string().catch(""),
        amount: z.string().catch("適量"),
      }),
    )
    .catch([]),
  steps: z.array(z.string()).catch(["材料を切って調理します。"]),
  storage: storageSchema.catch({
    method: "当日",
    days: 0,
    note: "",
  }),
});

const mealSchema = z.object({
  mealNumber: z.coerce.number().catch(1),
  dishes: z.array(dishSchema),
  totalCalories: z.coerce.number().catch(0),
  mealEstimatedCost: z.coerce.number().catch(0),
});


/** モデルに返させる献立。買い物項目の id は受け取ったあとで付ける。 */
export const mealPlanSchema = z.object({
  title: z.string().catch("おすすめ献立"),
  summary: z.string().catch(""),
  meals: z.array(mealSchema),
  totalEstimatedCost: z.coerce.number().catch(0),
  shopping: z
    .array(
      z.object({
        aisle: z.string().transform((val) => {
          return (AISLES as readonly string[]).includes(val) ? (val as (typeof AISLES)[number]) : AISLES[0];
        }),
        name: z.string().catch(""),
        amount: z.string().catch(""),
      }),
    )
    .catch([]),
});

const generatedStorageSchema = z.object({
  method: z.enum(["冷蔵", "冷凍", "当日"]),
  days: z.number().int().min(0).max(30),
  note: z.string().max(300),
}).strict();

const generatedDishSchema = z.object({
  role: z.enum(DISH_ROLES),
  name: z.string().trim().min(1).max(100),
  calories: z.number().min(0).max(3000),
  estimatedCost: z.number().min(0).max(100000),
  summary: z.string().max(300),
  ingredients: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    amount: z.string().trim().min(1).max(80),
  }).strict()).min(1).max(30),
  steps: z.array(z.string().trim().min(1).max(500)).min(2).max(8),
  storage: generatedStorageSchema,
}).strict();

/** Strict schema used at the AI boundary. Unlike the persisted-data schema, it never repairs omissions. */
export const generatedMealPlanSchema = z.object({
  title: z.string().trim().min(1).max(120),
  summary: z.string().max(500),
  meals: z.array(z.object({
    mealNumber: z.number().int().min(1).max(21),
    dishes: z.array(generatedDishSchema).min(1).max(10),
  }).strict()).min(1).max(21),
}).strict();


export const generateRequestSchema = z.object({
  profile: z.object({
    servings: z.number().int().min(1).max(10),
    allergens: z.array(z.string().trim().min(1).max(20)).max(12),
    allergenNote: z.string().trim().max(200),
    preferences: z.string().trim().max(300),
  }),
  conditions: z.object({
    mealCount: z.number().int().min(1).max(21),
    budget: z.enum(["かなり節約上手", "節約", "ふつう", "ちょっと贅沢"]),
    sideDishCount: z.number().int().min(0).max(3).default(1),
    genre: z.enum(GENRES),
    staple: z.enum(["おまかせ", "ごはん", "パン", "麺類", "主食なし"]).default("おまかせ"),
    proteins: z.array(z.enum(PROTEINS)).min(1).max(7),
    mealPrep: z.boolean(),
    calorieLimit: z.number().int().min(200).max(2000).nullable(),
  }),
  excludedDishes: z.array(z.string().max(200)).max(150).default([]),
  reuseIngredients: z.array(z.string().max(200)).max(100).default([]),
  requestedDishes: z.array(z.object({ name: z.string().trim().min(1).max(100), count: z.number().int().min(1).max(21) }).strict()).max(21).optional(),
});

export type MealPlan = z.infer<typeof mealPlanSchema>;
export type GenerateRequest = z.infer<typeof generateRequestSchema>;
