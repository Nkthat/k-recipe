"use client";

import { Check, ChevronDown, Heart, Loader2 } from "lucide-react";
import { useState } from "react";

import { AISLES } from "@/lib/constants";
import { pantryCoverage } from "@/lib/pantry-domain";
import type { Dish, PantryItem, SavedRecipe, StoredPlan } from "@/lib/types";
import { PantryManager } from "@/components/pantry-manager";

function toggleId(current: string[], id: string) {
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

function DishBody({
  dish,
  servings,
  mealPrep,
}: {
  dish: Dish;
  servings: number;
  mealPrep: boolean;
}) {
  return (
    <div className="border-t border-orange-100 px-3 py-3">
      <p className="text-sm leading-relaxed text-stone-600">{dish.summary}</p>
      <h4 className="mt-3 text-sm font-bold">材料（{servings}人分）</h4>
      <ul className="mt-1">
        {dish.ingredients.map((item) => (
          <li key={`${item.name}-${item.amount}`} className="flex justify-between gap-3 py-1.5 text-sm">
            <span>{item.name}</span>
            <span className="shrink-0 text-stone-500">{item.amount}</span>
          </li>
        ))}
      </ul>
      <h4 className="mt-3 text-sm font-bold">手順</h4>
      <ol className="mt-1 space-y-2">
        {dish.steps.map((step, stepIndex) => (
          <li key={`${stepIndex}-${step.slice(0, 8)}`} className="flex gap-2 text-sm leading-relaxed">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-orange-600 text-xs font-bold text-white">
              {stepIndex + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      {mealPrep && dish.storage.method !== "当日" ? (
        <p className="mt-3 rounded-xl bg-white px-3 py-2 text-sm leading-relaxed text-stone-700">
          {`${dish.storage.method}で約${dish.storage.days}日${dish.storage.note ? `。${dish.storage.note}` : ""}`}
        </p>
      ) : null}
    </div>
  );
}

export function MealCards({
  plan,
  savedKeys,
  onToggleSave,
  onRegenerateMeal,
  onToggleConfirm,
  regeneratingMealNumber,
}: {
  plan: StoredPlan;
  savedKeys: Set<string>;
  onToggleSave: (dish: Dish, sourceKey: string) => void;
  onToggleConfirm?: (mealNumber: number) => void;
  onRegenerateMeal?: (mealNumber: number) => void;
  regeneratingMealNumber?: number | null;
}) {
  const [openIds, setOpenIds] = useState<string[]>([]);
  const meals = [...plan.meals].sort((a, b) => a.mealNumber - b.mealNumber);

  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-orange-100">
      <p className="text-sm font-medium text-orange-700">{plan.servings}人分</p>
      <h2 className="mt-1 text-2xl font-bold leading-snug">{plan.title}</h2>
      <p className="mt-2 text-base leading-relaxed text-stone-600">{plan.summary}</p>
      <div className="mt-4 flex flex-col gap-4">
        {meals.map((meal) => {
          const isRegenerating = regeneratingMealNumber === meal.mealNumber;
          return (
            <article key={`${plan.id}-${meal.mealNumber}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold">{Math.round(meal.mealNumber)}食目</h3>
                  {onToggleConfirm && <button type="button" className="rounded-xl bg-orange-100 px-2 py-1 text-xs font-bold" disabled={regeneratingMealNumber != null} onClick={() => onToggleConfirm(meal.mealNumber)}>{plan.confirmedMealNumbers?.includes(meal.mealNumber) ? "確定解除" : "確定"}</button>}
                  {onRegenerateMeal ? (
                    <button
                      type="button"
                      disabled={regeneratingMealNumber != null || plan.confirmedMealNumbers?.includes(meal.mealNumber)}
                      onClick={() => onRegenerateMeal(meal.mealNumber)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-orange-50 px-2.5 text-xs font-bold text-orange-700 ring-1 ring-orange-200 hover:bg-orange-100 disabled:opacity-60"
                      aria-label={`${Math.round(meal.mealNumber)}食目を再抽選`}
                    >
                      {isRegenerating ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      ) : (
                        <span aria-hidden>🔄</span>
                      )}
                      <span>{isRegenerating ? "再抽選中..." : "この1食だけ再抽選"}</span>
                    </button>
                  ) : null}
                </div>
                <p className={`text-sm font-bold ${plan.calorieLimit != null && meal.totalCalories > plan.calorieLimit ? "text-amber-700" : "text-stone-500"}`}>
                  約{Math.round(meal.totalCalories)}kcal / 約{Math.round(meal.mealEstimatedCost ?? 500)}円
                  {plan.calorieLimit != null && meal.totalCalories > plan.calorieLimit ? "・目安超え" : ""}
                </p>
              </div>
              <ul className="mt-2 flex flex-col gap-2">
                {meal.dishes.map((dish, dishIndex) => {
                  const id = `${meal.mealNumber}-${dishIndex}`;
                  const sourceKey = `${plan.id}:${meal.mealNumber}:${dishIndex}:${dish.name}`;
                  const open = openIds.includes(id);
                  const saved = savedKeys.has(sourceKey);
                  return (
                    <li key={id} className="overflow-hidden rounded-2xl bg-orange-50/70">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenIds((prev) => toggleId(prev, id))}
                        className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left"
                      >
                        <span className="w-10 shrink-0 text-xs font-bold text-orange-700">{dish.role}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold leading-snug">{dish.name}</span>
                          <span className="mt-0.5 block text-xs text-stone-500">
                            約{Math.round(dish.calories)}kcal ・ 約{Math.round(dish.estimatedCost ?? 250)}円
                            {plan.mealPrep && dish.storage.method !== "当日"
                              ? ` ・ ${dish.storage.method}${Math.round(dish.storage.days)}日`
                              : ""}
                          </span>
                        </span>
                        <ChevronDown className={`size-5 shrink-0 text-stone-400 ${open ? "rotate-180" : ""}`} aria-hidden />
                      </button>
                      {open ? (
                        <>
                          <DishBody dish={dish} servings={plan.servings} mealPrep={plan.mealPrep} />
                          <div className="px-3 pb-3">
                            <button
                              type="button"
                              aria-pressed={saved}
                              onClick={() => onToggleSave(dish, sourceKey)}
                              className="inline-flex min-h-11 w-full scroll-mb-36 items-center justify-center gap-2 rounded-2xl bg-white text-base font-bold text-rose-600 ring-1 ring-rose-100"
                            >
                              <Heart className={`size-5 ${saved ? "fill-rose-500 text-rose-500" : ""}`} aria-hidden />
                              {saved ? "保存済み" : "保存する"}
                            </button>
                          </div>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function ShoppingList({ plan, onToggleCheck }: { plan: StoredPlan; onToggleCheck: (id: string) => void }) {
  const [pantryItems, setPantryItems] = useState<PantryItem[]>([]);

  const isItemChecked = (itemId: string, itemName: string) => {
    if (plan.checkedIds.includes(itemId)) return true;
    const item = plan.shopping.find((candidate) => candidate.id === itemId);
    return item ? pantryCoverage(itemName, item.amount, pantryItems).covered : false;
  };

  if (plan.shopping.length === 0) {
    return (
      <div className="space-y-3">
        <PantryManager onChange={setPantryItems} />
        <p className="rounded-3xl bg-white px-4 py-8 text-center text-stone-600 ring-1 ring-orange-100">買い物リストはまだありません。</p>
      </div>
    );
  }

  const remaining = plan.shopping.filter((item) => !isItemChecked(item.id, item.name)).length;

  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-orange-100">
      <PantryManager onChange={setPantryItems} />
      <div className="mb-3 rounded-2xl bg-orange-50 px-4 py-3">
        <p className="text-sm font-bold text-orange-900">お買い物合計目安：約{Math.round(plan.totalEstimatedCost ?? 2500)}円</p>
      </div>
      <h2 className="text-lg font-bold">お買い物リスト</h2>
      <p className="mt-1 text-sm text-stone-600">
        {remaining === 0 ? "全部チェックしました。" : `残り${remaining}品。タップで買えた印が付きます。`}
      </p>
      <div className="mt-3 flex flex-col gap-4">
        {AISLES.map((aisle) => {
          const items = plan.shopping.filter((item) => item.aisle === aisle);
          if (items.length === 0) return null;
          return (
            <div key={aisle}>
              <h3 className="text-xs font-bold tracking-wider text-orange-700">{aisle}</h3>
              <ul className="mt-1.5 divide-y divide-stone-100">
                {items.map((item) => {
                  const coverage = pantryCoverage(item.name, item.amount, pantryItems);
                  const checked = plan.checkedIds.includes(item.id) || coverage.covered;
                  const inPantry = coverage.stockAmount !== "";
                  const displayAmount = !plan.checkedIds.includes(item.id) && inPantry && coverage.amountToBuy
                    ? `${coverage.amountToBuy}（在庫 ${coverage.stockAmount}）`
                    : inPantry && coverage.covered && !plan.checkedIds.includes(item.id)
                      ? "在庫で足ります"
                      : item.amount;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onToggleCheck(item.id)}
                        className="flex min-h-11 w-full items-center gap-3 py-2 text-left"
                      >
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-lg border ${
                            checked ? "border-orange-600 bg-orange-600 text-white" : "border-stone-300 bg-white"
                          }`}
                        >
                          {checked ? <Check className="size-4" aria-hidden /> : null}
                        </span>
                        <span className={`flex-1 text-sm font-medium ${checked ? "text-stone-400 line-through" : "text-stone-800"}`}>{item.name}{inPantry ? (<span className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 no-underline">家にあるかも</span>) : null}</span>
                        <span className="shrink-0 text-xs text-stone-500">{displayAmount}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SavedRecipes({
  saved,
  servings,
  onRemove,
}: {
  saved: SavedRecipe[];
  servings: number;
  onRemove: (sourceKey: string) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);

  if (saved.length === 0) {
    return (
      <p className="rounded-3xl bg-white px-4 py-8 text-center text-stone-600 ring-1 ring-orange-100">
        保存したレシピはまだありません。献立の料理を開いて「保存する」を押すとここに並びます。
      </p>
    );
  }

  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-orange-100">
      <h2 className="text-lg font-bold">保存したレシピ（{saved.length}品）</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {saved.map((entry) => {
          const open = openKey === entry.sourceKey;
          return (
            <li key={entry.sourceKey} className="overflow-hidden rounded-2xl bg-orange-50/70">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenKey(open ? null : entry.sourceKey)}
                className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left"
              >
                <span className="w-10 shrink-0 text-xs font-bold text-orange-700">{entry.role}</span>
                <span className="min-w-0 flex-1 font-bold leading-snug">{entry.name}</span>
                <ChevronDown className={`size-5 shrink-0 text-stone-400 ${open ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {open ? (
                <>
                  <DishBody dish={entry} servings={servings} mealPrep={true} />

                  <div className="px-3 pb-3">
                    <button
                      type="button"
                      onClick={() => onRemove(entry.sourceKey)}
                      className="inline-flex min-h-11 w-full items-center justify-center rounded-2xl bg-white text-sm font-bold text-stone-600 ring-1 ring-stone-200"
                    >
                      保存を解除する
                    </button>
                  </div>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

