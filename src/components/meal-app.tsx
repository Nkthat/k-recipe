"use client";

import { AlertCircle, ChefHat, Heart, Loader2, Settings, ShoppingBasket, Sparkles, UtensilsCrossed } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { MealCards, SavedRecipes, ShoppingList } from "@/components/plan-view";
import { AccountSync } from "@/components/account-sync";
import { useAccount } from "@/components/account-gate";
import { ProfileModal } from "@/components/profile-modal";
import { BUDGETS, CALORIE_PRESETS, GENRES, LOADING_MESSAGES, MEAL_PRESETS, PROTEINS, SIDE_DISH_COUNTS } from "@/lib/constants";
import { mealPlanSchema } from "@/lib/schema";
import { canReplaceMeal, extractRequestedDishes, getRemainingRequestedDishes, getSavedRecipeReuseIngredients, namesReferToSameDish, replaceMealInPlan, rerollExclusions, sameMealDishes } from "@/lib/meal-domain";
import { parsePantryItems, pantryCoverage } from "@/lib/pantry-domain";
import { getPersistedSnapshot, getServerSnapshot, subscribePersisted, updatePersisted } from "@/lib/storage";
import type { Conditions, Dish, PantryItem, Profile, StoredPlan } from "@/lib/types";

function subscribeClient() {
  return () => {};
}

const chipClass = (active: boolean) =>
  `inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold ${
    active ? "bg-orange-600 text-white" : "bg-white text-stone-700 ring-1 ring-orange-200"
  }`;

const STAPLES = ["おまかせ", "ごはん", "パン", "麺類", "主食なし"] as const;

export function MealApp() {
  const account = useAccount();
  const persisted = useSyncExternalStore(subscribePersisted, getPersistedSnapshot, getServerSnapshot);
  const isClient = useSyncExternalStore(subscribeClient, () => true, () => false);
  const { profile, conditions, plan, planHistory, savedRecipes, warning } = persisted;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<"create" | "shop" | "saved">("create");
  const [conditionsChoice, setConditionsChoice] = useState<boolean | null>(null);
  const conditionsOpen = conditionsChoice ?? (plan === null);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState(LOADING_MESSAGES[0]);
  const [regeneratingMealNumber, setRegeneratingMealNumber] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const showProfile = isClient && (settingsOpen || (account.firstUse && !profile.confirmed));

  const [passcodeInput, setPasscodeInput] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [checkingPasscode, setCheckingPasscode] = useState(true);

  const PANTRY_DEFAULT = [
    "醤油",
    "みりん",
    "料理酒",
    "砂糖",
    "塩",
    "こしょう",
    "サラダ油",
    "ごま油",
    "にんにくチューブ",
    "しょうがチューブ",
    "顆粒だし",
    "コンソメ",
  ];

  const [pantryItems] = useState<PantryItem[]>(() => {
    if (typeof window === "undefined") return parsePantryItems(PANTRY_DEFAULT);
    try {
      const saved = window.localStorage.getItem("k_recipe_pantry") || window.localStorage.getItem("k-recipe:pantry");
      if (saved) {
        const parsed = JSON.parse(saved);
        const normalized = parsePantryItems(parsed);
        if (normalized.length) return normalized;
      }
    } catch {}
    return parsePantryItems(PANTRY_DEFAULT);
  });

  function getInitialCheckedIds(shoppingItems: { id: string; name: string; amount: string }[], pantry: PantryItem[]) {
    const checked: string[] = [];
    for (const item of shoppingItems) {
      if (pantryCoverage(item.name, item.amount, pantry).covered) {
        checked.push(item.id);
      }
    }
    return checked;
  }

  function readCurrentPantryItems(): PantryItem[] {
    if (typeof window === "undefined") return pantryItems;
    try {
      const saved = window.localStorage.getItem("k_recipe_pantry") || window.localStorage.getItem("k-recipe:pantry");
      return saved ? parsePantryItems(JSON.parse(saved)) : pantryItems;
    } catch {
      return pantryItems;
    }
  }

async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setPasscodeError("合言葉を入力してください");
      return;
    }

    try {
      const response = await fetch("/api/verify-passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: trimmed }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setPasscodeError(data?.error || "合言葉が正しくありません");
        return;
      }

      setPasscodeError(null);
      setUnlocked(true);
      setPasscodeInput("");
    } catch {
      setPasscodeError("通信エラーが発生しました。もう一度お試しください");
    }
  }
  useEffect(() => {
    let active = true;
    window.localStorage.removeItem("k-recipe:passcode");
    fetch("/api/verify-passcode", { method: "GET", cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (active) setUnlocked(payload?.ok === true); })
      .catch(() => { if (active) setUnlocked(false); })
      .finally(() => { if (active) setCheckingPasscode(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!loading) return;
    let index = 0;
    const timer = window.setInterval(() => {
      index = (index + 1) % LOADING_MESSAGES.length;
      setLoadingMessage(LOADING_MESSAGES[index]);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [loading]);

  function patchProfile(next: Profile) {
    updatePersisted((prev) => ({ ...prev, profile: next }));
  }

  function patchConditions(next: Conditions) {
    updatePersisted((prev) => ({ ...prev, conditions: next }));
  }

  function toggleProtein(name: string) {
    const current = conditions.proteins;
    if (name === "おまかせ") {
      patchConditions({ ...conditions, proteins: ["おまかせ"] });
      return;
    }
    const without = current.filter((item) => item !== "おまかせ" && item !== name);
    const next = current.includes(name) ? without : [...without, name];
    patchConditions({ ...conditions, proteins: next.length > 0 ? next : ["おまかせ"] });
  }

  function toggleSave(dish: Dish, sourceKey: string) {
    updatePersisted((prev) => {
      const exists = prev.savedRecipes.some((recipe) => recipe.sourceKey === sourceKey);
      if (exists) {
        return { ...prev, savedRecipes: prev.savedRecipes.filter((recipe) => recipe.sourceKey !== sourceKey) };
      }
      return {
        ...prev,
        savedRecipes: [
          {
            ...dish,
            id: crypto.randomUUID(),
            savedAt: new Date().toISOString(),
            sourceKey,
            servings: prev.profile.servings,
            mealPrep: prev.plan?.mealPrep ?? prev.conditions.mealPrep,
          },
          ...prev.savedRecipes,
        ].slice(0, 80),
      };
    });
  }

  function toggleCheck(id: string) {
    updatePersisted((prev) => {
      if (!prev.plan) return prev;
      const checkedIds = prev.plan.checkedIds.includes(id)
        ? prev.plan.checkedIds.filter((item) => item !== id)
        : [...prev.plan.checkedIds, id];
      return { ...prev, plan: { ...prev.plan, checkedIds } };
    });
  }

  function cancelGeneration() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setRegeneratingMealNumber(null);
    setError("献立生成をキャンセルしました。");
  }

  async function handleRegenerateMeal(targetMealNumber: number) {
    if (!profile.confirmed) {
      setSettingsOpen(true);
      return;
    }
    if (!plan || plan.confirmedMealNumbers?.includes(targetMealNumber) || loading || regeneratingMealNumber !== null) return;
    const others = plan.meals.filter(m => m.mealNumber !== targetMealNumber);
    const specifiedDishes = extractRequestedDishes(profile.preferences);
    const otherExclusions = others.flatMap((meal) => meal.dishes
      .filter((dish) => dish.role === "主菜" || specifiedDishes.some((request) => namesReferToSameDish(dish.name, request.name)))
      .map((dish) => dish.name));
    const reuseIngredients = [...new Set(others.flatMap(m => m.dishes.flatMap(d => d.ingredients.map(i => i.name))))].slice(0, 100);
    const requestedDishes = getRemainingRequestedDishes(profile.preferences, others);
    const target = plan.meals.find((meal) => meal.mealNumber === targetMealNumber);
    if (!target) return;
    const excludedDishes = [...new Set([...rerollExclusions(target, requestedDishes), ...otherExclusions.filter((name) => !requestedDishes.some((request) => namesReferToSameDish(name, request.name)))])].slice(0, 150);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const generationTimer = window.setTimeout(() => controller.abort(new DOMException("Generation timed out", "TimeoutError")), 45_000);
    setRegeneratingMealNumber(targetMealNumber);
    setError(null);

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          profile: {
            servings: plan.servings,
            allergens: profile.allergens,
            allergenNote: profile.allergenNote,
            preferences: profile.preferences,
          },
          conditions: {
            ...conditions,
            mealCount: 1,
          },
          excludedDishes,
          reuseIngredients,
          requestedDishes,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      const message =
        payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
          ? payload.error
          : null;
      const parsed = mealPlanSchema.safeParse(
        payload && typeof payload === "object" && "plan" in payload ? payload.plan : null,
      );
      if (response.status === 401) {
        setUnlocked(false);
        setPasscodeError("合言葉が正しくありません");
        setError(null);
        return;
      }
      if (!response.ok || !parsed.success) {
        setError(message ?? "1食の再抽選に失敗しました。通信環境を確認してもう一度お試しください。");
        return;
      }

      if (!plan) return;

      const newMeal = {
        ...parsed.data.meals[0],
        mealNumber: targetMealNumber,
      };

      if (sameMealDishes(target, newMeal)) {
        setError("異なる献立を生成できませんでした。条件を変更してお試しください。");
        return;
      }

      const pantryNamesWithoutQuantities = readCurrentPantryItems().filter((item) => !item.amount).map((item) => item.name);
      const nextPlan = replaceMealInPlan(plan, targetMealNumber, newMeal, pantryNamesWithoutQuantities);
      if (!nextPlan) return;
      updatePersisted((prev) => prev.plan && canReplaceMeal({
        currentPlanId: prev.plan.id,
        expectedPlanId: plan.id,
        targetMealNumber,
        confirmedMealNumbers: prev.plan.confirmedMealNumbers,
      }) ? { ...prev, plan: { ...nextPlan, confirmedMealNumbers: prev.plan.confirmedMealNumbers } } : prev);
    } catch (caught) {
      if (controller.signal.aborted && controller.signal.reason instanceof DOMException && controller.signal.reason.name === "TimeoutError") setError("献立の再抽選が45秒でタイムアウトしました。通信状態を確認して、もう一度お試しください。");
      else if (!(caught instanceof DOMException && caught.name === "AbortError")) setError("通信に失敗しました。ネットワークを確認して、もう一度お試しください。");
    } finally {
      window.clearTimeout(generationTimer);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRegeneratingMealNumber(null);
      }
    }
  }

  function startFresh() {
    if (loading || regeneratingMealNumber !== null) return;
    if (plan && !window.confirm("現在の献立を履歴に移して、新しく始めますか？保存済みレシピ・食材・プロフィールは保持されます。")) return;
    updatePersisted((prev) => ({
      ...prev,
      plan: null,
      planHistory: prev.plan ? [prev.plan, ...prev.planHistory.filter((item) => item.id !== prev.plan?.id)].slice(0, 20) : prev.planHistory,
    }));
    setError(null);
    setTab("create");
    setConditionsChoice(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function generate() {
    if (!profile.confirmed) {
      setSettingsOpen(true);
      return;
    }
    if (plan?.confirmedMealNumbers?.length) {
      setError("確定済み献立があります。全体を作り直すには確定を解除してください。");
      return;
    }
    if (regeneratingMealNumber !== null) return;
    if (conditions.mealCount < 1 || conditions.mealCount > 21) {
      setError("食数は1〜21にしてください。");
      return;
    }
    if (conditions.proteins.length === 0) {
      setError("メイン食材を1つ以上選んでください。");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const generationTimer = window.setTimeout(() => controller.abort(new DOMException("Generation timed out", "TimeoutError")), 45_000);
    setLoading(true);
    setLoadingMessage(LOADING_MESSAGES[0]);
    setError(null);
    setTab("create");
      window.scrollTo({ top: 0, behavior: "smooth" });

    const savedRecipeIngredients = getSavedRecipeReuseIngredients(savedRecipes);


    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          profile: {
            servings: profile.servings,
            allergens: profile.allergens,
            allergenNote: profile.allergenNote,
            preferences: profile.preferences,
          },
          conditions,
          reuseIngredients: savedRecipeIngredients,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      const message =
        payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
          ? payload.error
          : null;
      const parsed = mealPlanSchema.safeParse(
        payload && typeof payload === "object" && "plan" in payload ? payload.plan : null,
      );
      if (response.status === 401) {
        setUnlocked(false);
        setPasscodeError("合言葉が正しくありません");
        setError(null);
        return;
      }
      if (!response.ok || !parsed.success) {
        setError(message ?? "献立を取得できませんでした。通信環境を確認してもう一度お試しください。");
        return;
      }

      const mappedShopping = parsed.data.shopping.map((item, index) => ({
        ...item,
        id: `${item.aisle}:${item.name}:${index}`,
      }));
      const nextPlan: StoredPlan = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        mealPrep: conditions.mealPrep,
        servings: profile.servings,
        calorieLimit: conditions.calorieLimit,
        title: parsed.data.title,
        summary: parsed.data.summary,
        meals: [...parsed.data.meals].sort((a, b) => a.mealNumber - b.mealNumber),
        shopping: mappedShopping,
        checkedIds: getInitialCheckedIds(mappedShopping, readCurrentPantryItems()),
      };
      updatePersisted((prev) => ({
        ...prev,
        plan: nextPlan,
        planHistory: prev.plan
          ? [prev.plan, ...prev.planHistory.filter((history) => history.id !== prev.plan?.id)].slice(0, 20)
          : prev.planHistory,
      }));
      setConditionsChoice(false);
      window.setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    } catch (caught) {
      if (controller.signal.aborted && controller.signal.reason instanceof DOMException && controller.signal.reason.name === "TimeoutError") setError("献立の生成が45秒でタイムアウトしました。条件を減らして再試行してください。");
      else if (!(caught instanceof DOMException && caught.name === "AbortError")) setError("通信に失敗しました。ネットワークを確認して、もう一度お試しください。");
    } finally {
      window.clearTimeout(generationTimer);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }

  const mealLabel = `${conditions.mealCount}食`;
  const calorieLabel = conditions.calorieLimit == null ? "制限なし" : `${conditions.calorieLimit}kcal以下`;
  const savedKeys = new Set(savedRecipes.map((recipe) => recipe.sourceKey));

  if (isClient && checkingPasscode) {
    return <div className="flex min-h-dvh items-center justify-center" role="status"><Loader2 className="size-6 animate-spin" aria-label="確認中" /></div>;
  }

  if (isClient && !unlocked) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-orange-50 px-4 text-stone-900">
        <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-sm ring-1 ring-orange-100">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-orange-600 text-white">
            <ChefHat className="size-7" aria-hidden />
          </div>
          <h1 className="mt-4 text-center text-xl font-bold">K-recipe</h1>
          <p className="mt-1 text-center text-sm text-stone-600">合言葉を入力してはじめてください</p>

          <form onSubmit={handleUnlock} className="mt-6 flex flex-col gap-4">
            <div>
              <label htmlFor="lock-passcode" className="block text-sm font-bold text-stone-700">
                合言葉（パスコード）
              </label>
              <input
                id="lock-passcode"
                type="password"
                placeholder="パスコードを入力"
                value={passcodeInput}
                onChange={(e) => {
                  setPasscodeInput(e.target.value);
                  setPasscodeError(null);
                }}
                className="mt-2 h-12 w-full rounded-2xl bg-orange-50 px-4 text-base outline-none ring-1 ring-orange-200 focus:ring-2 focus:ring-orange-500"
                autoFocus
              />
            </div>

            {passcodeError ? (
              <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-3 py-2.5 text-sm text-red-900 ring-1 ring-red-100" role="alert">
                <AlertCircle className="size-4 shrink-0" aria-hidden />
                <p>{passcodeError}</p>
              </div>
            ) : null}

            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-orange-600 text-base font-bold text-white shadow-sm"
            >
              はじめる
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-orange-50 text-stone-900">
      <header className="sticky top-0 z-20 border-b border-orange-100 bg-orange-50/95 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-orange-600 text-white">
            <ChefHat className="size-6" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold leading-tight">K-recipe</p>
            <p className="text-sm text-stone-600">献立を、気軽にランダム</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AccountSync />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex h-11 items-center gap-1 rounded-2xl bg-white px-3 text-sm font-bold text-stone-700 ring-1 ring-orange-200"
            >
              <Settings className="size-4" aria-hidden />
              {profile.servings}人
            </button>
          </div>
        </div>
        <div className="mx-auto flex max-w-lg justify-end px-4 pb-2">
          <button type="button" onClick={startFresh} disabled={loading || regeneratingMealNumber !== null} className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-orange-700 ring-1 ring-orange-200 disabled:opacity-50">新しく始める</button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 pt-4 pb-44">
        {warning ? (
          <p className="rounded-2xl bg-amber-100 px-4 py-3 text-sm leading-relaxed text-amber-950" role="status">
            {warning}
          </p>
        ) : null}
        {error ? (
          <div className="flex gap-3 rounded-3xl bg-red-50 px-4 py-4 text-red-900 ring-1 ring-red-100" role="alert">
            <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div>
              <p className="text-base leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={() => setError(null)}
                className="mt-2 inline-flex min-h-11 items-center text-sm font-bold"
              >
                閉じる
              </button>
            </div>
          </div>
        ) : null}

        {tab === "create" ? (
          <>
            {loading || regeneratingMealNumber !== null ? (
              <div className="rounded-3xl bg-white px-4 py-8 text-center shadow-sm ring-1 ring-orange-100" role="status" aria-live="polite">
                <Loader2 className="mx-auto size-10 animate-spin text-orange-600" aria-hidden />
                <p className="mt-4 text-lg font-bold">{loadingMessage}</p>
                <p className="mt-1 text-sm text-stone-500">
                  {regeneratingMealNumber !== null ? `${regeneratingMealNumber}食目を再抽選中` : `${mealLabel}・${conditions.genre}・${profile.servings}人分`}
                </p>
                <button
                  type="button"
                  onClick={cancelGeneration}
                  className="mt-5 inline-flex min-h-11 items-center justify-center rounded-2xl bg-orange-50 px-5 text-base font-bold text-orange-800"
                >
                  キャンセル
                </button>
              </div>
            ) : null}

            {plan ? (
              <div ref={resultRef} className="scroll-mt-20">
                <MealCards
                  key={plan.id}
                  plan={plan}
                  savedKeys={savedKeys}
                  onToggleSave={toggleSave}
                  onRegenerateMeal={handleRegenerateMeal}
                  onToggleConfirm={(number) => updatePersisted(prev => {
                    if (!prev.plan) return prev;
                    const ids = prev.plan.confirmedMealNumbers ?? [];
                    return { ...prev, plan: { ...prev.plan, confirmedMealNumbers: ids.includes(number) ? ids.filter(n => n !== number) : [...ids, number] } };
                  })}
                  regeneratingMealNumber={regeneratingMealNumber}
                />
              </div>
            ) : null}

        <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-orange-100">
          <button
            type="button"
            onClick={() => setConditionsChoice(!conditionsOpen)}
            className="flex min-h-11 w-full items-center justify-between text-left"
            aria-expanded={conditionsOpen}
          >
            <span>
              <span className="block text-base font-bold">献立の条件</span>
              <span className="mt-0.5 block text-sm text-stone-500">
                {mealLabel}・{calorieLabel}・{conditions.genre}
              </span>
            </span>
            <span className="text-sm font-bold text-orange-700">{conditionsOpen ? "閉じる" : "変える"}</span>
          </button>

          {conditionsOpen ? (
            <div className="mt-4 flex flex-col gap-4">
              <fieldset>
                <legend className="text-sm font-bold text-stone-700">食数</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {MEAL_PRESETS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={conditions.mealCount === count}
                      onClick={() => patchConditions({ ...conditions, mealCount: count })}
                      className={chipClass(conditions.mealCount === count)}
                    >
                      {count}食
                    </button>
                  ))}
                </div>
                <label className="mt-3 block text-sm font-bold text-stone-700" htmlFor="meal-count">
                  数値で指定（1〜21食）
                  <input
                    id="meal-count"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={21}
                    value={conditions.mealCount}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (!Number.isInteger(next)) return;
                      patchConditions({ ...conditions, mealCount: Math.min(21, Math.max(1, next)) });
                    }}
                    className="mt-2 h-12 w-full rounded-2xl bg-orange-50 px-4 text-base font-normal outline-none ring-1 ring-orange-200 focus:ring-2 focus:ring-orange-500"
                  />
                </label>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">カロリー制限（1人・1食）</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CALORIE_PRESETS.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      aria-pressed={conditions.calorieLimit === option.value}
                      onClick={() => patchConditions({ ...conditions, calorieLimit: option.value })}
                      className={chipClass(conditions.calorieLimit === option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <label className="mt-3 block text-sm font-bold text-stone-700" htmlFor="calorie-limit">
                  数値で指定（kcal）
                  <input
                    id="calorie-limit"
                    type="number"
                    inputMode="numeric"
                    min={200}
                    max={2000}
                    placeholder="例）450"
                    value={conditions.calorieLimit ?? ""}
                    onChange={(event) => {
                      if (event.target.value === "") {
                        patchConditions({ ...conditions, calorieLimit: null });
                        return;
                      }
                      const next = Number(event.target.value);
                      if (!Number.isFinite(next)) return;
                      patchConditions({ ...conditions, calorieLimit: Math.round(next) });
                    }}
                    onBlur={() => {
                      if (conditions.calorieLimit == null) return;
                      const clamped = Math.min(2000, Math.max(200, conditions.calorieLimit));
                      if (clamped !== conditions.calorieLimit) {
                        patchConditions({ ...conditions, calorieLimit: clamped });
                      }
                    }}
                    className="mt-2 h-12 w-full rounded-2xl bg-orange-50 px-4 text-base font-normal outline-none ring-1 ring-orange-200 focus:ring-2 focus:ring-orange-500"
                  />
                </label>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">予算</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {BUDGETS.map((budget) => (
                    <button
                      key={budget.value}
                      type="button"
                      aria-pressed={conditions.budget === budget.value}
                      onClick={() => patchConditions({ ...conditions, budget: budget.value })}
                      className={chipClass(conditions.budget === budget.value)}
                    >
                      {budget.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">ジャンル</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {GENRES.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      aria-pressed={conditions.genre === genre}
                      onClick={() => patchConditions({ ...conditions, genre })}
                      className={chipClass(conditions.genre === genre)}
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">主食</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {STAPLES.map((staple) => (
                    <button
                      key={staple}
                      type="button"
                      aria-pressed={conditions.staple === staple}
                      onClick={() => patchConditions({ ...conditions, staple })}
                      className={chipClass(conditions.staple === staple)}
                    >
                      {staple}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">メイン食材</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PROTEINS.map((protein) => (
                    <button
                      key={protein}
                      type="button"
                      aria-pressed={conditions.proteins.includes(protein)}
                      onClick={() => toggleProtein(protein)}
                      className={chipClass(conditions.proteins.includes(protein))}
                    >
                      {protein}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">副菜の数</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SIDE_DISH_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={conditions.sideDishCount === count}
                      onClick={() => patchConditions({ ...conditions, sideDishCount: count })}
                      className={chipClass(conditions.sideDishCount === count)}
                    >
                      {count}品
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-bold text-stone-700">作り置き</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={conditions.mealPrep}
                    onClick={() => patchConditions({ ...conditions, mealPrep: true })}
                    className={chipClass(conditions.mealPrep)}
                  >
                    する
                  </button>
                  <button
                    type="button"
                    aria-pressed={!conditions.mealPrep}
                    onClick={() => patchConditions({ ...conditions, mealPrep: false })}
                    className={chipClass(!conditions.mealPrep)}
                  >
                    しない
                  </button>
                </div>
                {conditions.mealPrep ? (
                  <p className="mt-2 text-sm leading-relaxed text-stone-500">各料理に、冷蔵か冷凍の保存目安日数を出します。</p>
                ) : null}
              </fieldset>
            </div>
          ) : null}
        </section>

            <p className="px-1 text-center text-xs leading-relaxed text-stone-500">
              ログインするとプロフィール、献立履歴、保存レシピ、買い物チェック、パントリーを別端末と同期します。
            </p>
          </>
        ) : null}

        {tab === "shop" ? (
          plan ? (
            <ShoppingList plan={plan} onToggleCheck={toggleCheck} />
          ) : (
            <p className="rounded-3xl bg-white px-4 py-10 text-center leading-relaxed text-stone-600 ring-1 ring-orange-100">
              まだ献立がありません。献立作成で食数を決めてから作ってください。
            </p>
          )
        ) : null}

         {tab === "saved" ? (
          <>
            <SavedRecipes
              saved={savedRecipes}
              servings={profile.servings}
              onRemove={(sourceKey) =>
                updatePersisted((prev) => ({
                  ...prev,
                  savedRecipes: prev.savedRecipes.filter((recipe) => recipe.sourceKey !== sourceKey),
                }))
              }
            />
            <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-orange-100">
              <h2 className="text-lg font-bold">献立履歴 <span className="text-sm font-medium text-stone-500">{planHistory.length}件</span></h2>
              {planHistory.length === 0 ? <p className="mt-2 text-sm text-stone-500">新しい献立を作ると、ここに履歴が残ります。</p> : (
                <ul className="mt-3 divide-y divide-stone-100">
                  {planHistory.map((history) => (
                    <li key={history.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{history.title}</p>
                        <p className="text-xs text-stone-500">{new Date(history.createdAt).toLocaleDateString("ja-JP")}・{history.meals.length}食・{history.servings}人</p>
                      </div>
                      <button type="button" className="min-h-10 rounded-xl bg-orange-50 px-3 text-xs font-bold text-orange-800" onClick={() => {
                        updatePersisted((prev) => ({ ...prev, plan: history }));
                        setTab("create");
                      }}>表示</button>
                      <button type="button" className="min-h-10 rounded-xl px-2 text-xs font-bold text-stone-500" aria-label={`${history.title}を履歴から削除`} onClick={() => updatePersisted((prev) => ({ ...prev, planHistory: prev.planHistory.filter((item) => item.id !== history.id) }))}>削除</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-orange-100 bg-white/95 backdrop-blur">
        <div className="mx-auto w-full max-w-lg px-4 pt-3">
          {tab === "create" ? (
            <button
              type="button"
              onClick={() => void generate()}
              disabled={loading}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-orange-600 text-base font-bold text-white disabled:opacity-60"
            >
              {loading ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />}
              {loading ? "考えています…" : plan ? "別の献立にする" : "献立を作る"}
            </button>
          ) : null}
          <nav className="grid grid-cols-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]" aria-label="画面の切り替え">
            <button
              type="button"
              onClick={() => setTab("create")}
              className={`inline-flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${
                tab === "create" ? "text-orange-700" : "text-stone-500"
              }`}
            >
              <UtensilsCrossed className="size-5" aria-hidden />
              献立作成
            </button>
            <button
              type="button"
              onClick={() => setTab("shop")}
              className={`inline-flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${
                tab === "shop" ? "text-orange-700" : "text-stone-500"
              }`}
            >
              <ShoppingBasket className="size-5" aria-hidden />
              お買い物
            </button>
            <button
              type="button"
              onClick={() => setTab("saved")}
              className={`inline-flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${
                tab === "saved" ? "text-orange-700" : "text-stone-500"
              }`}
            >
              <Heart className={`size-5 ${savedRecipes.length > 0 && tab === "saved" ? "fill-rose-500 text-rose-500" : ""}`} aria-hidden />
              保存レシピ
            </button>
          </nav>
        </div>
      </div>

      {showProfile ? (
        <ProfileModal
          profile={profile}
          canClose={profile.confirmed}
          onChange={patchProfile}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
}
