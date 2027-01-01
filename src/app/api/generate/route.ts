import { APICallError, NoObjectGeneratedError, generateObject } from "ai";

import { resolveModel } from "@/lib/model";
import { buildCatalogPlan, catalogKnowledgeContext } from "@/lib/recipe-catalog";
import { hasValidPasscodeSession, isLocalDevelopmentRequest, isPasscodeConfigured } from "@/lib/passcode-session";
import { readJsonRequest } from "@/lib/http-input";
import { ALLERGENS } from "@/lib/constants";
import { aggregateShoppingIngredients, buildConstraintRetryInput, calculatePlanTotals, extractRequestedDishes, stripRequestedDishPreferences, namesReferToSameDish, selectGeneratedMeals, validateMealConstraints } from "@/lib/meal-domain";
import { createConcurrencyGate, GenerationQueueFullError, GenerationQueueTimeoutError } from "@/lib/concurrency";
import { generateRequestSchema, generatedMealPlanSchema, mealPlanSchema } from "@/lib/schema";
import type { GenerateRequest, MealPlan } from "@/lib/schema";

export const maxDuration = 60;

const generationBuckets = new Map<string, { start: number; count: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = process.env.NODE_ENV === "development" ? 120 : 12;
const generationGate = createConcurrencyGate(1, 4, 25_000);

function checkRateLimit(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const key = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? forwarded ?? "unknown";
  const now = Date.now();
  const current = generationBuckets.get(key);
  if (!current || now - current.start >= RATE_WINDOW_MS) {
    generationBuckets.set(key, { start: now, count: 1 });
    if (generationBuckets.size > 2_000) {
      for (const [bucketKey, bucket] of generationBuckets) {
        if (now - bucket.start >= RATE_WINDOW_MS) generationBuckets.delete(bucketKey);
      }
    }
    return true;
  }
  current.count += 1;
  return current.count <= RATE_LIMIT;
}

function errorJson(status: number, error: string) {
  return Response.json({ error }, { status });
}

function calorieLine(limit: number | null) {
  if (limit == null) return "カロリーの上限は設けず、家庭の普通の食事にする。";
  return `1人1食（主食・主菜・副菜・汁物の合計）は${limit}kcal以下。`;
}

function buildPrompt(input: GenerateRequest) {
  const { profile, conditions } = input;
  const requestedDishes = input.requestedDishes ?? extractRequestedDishes(profile.preferences);
  const avoided = [...profile.allergens, profile.allergenNote].filter(Boolean).join("、");
  const proteins = conditions.proteins.join("、");

  let budgetRangeRule = "";
  if (conditions.budget === "かなり節約上手") {
    budgetRangeRule = "予算「かなり節約上手」：1人1食あたり〜200円の範囲を厳守して材料費を計算してください。";
  } else if (conditions.budget === "節約") {
    budgetRangeRule = "予算「節約」：1人1食あたり200〜300円の範囲を厳守して材料費を計算してください。";
  } else if (conditions.budget === "ふつう") {
    budgetRangeRule = "予算「ふつう」：1人1食あたり300〜500円の範囲を厳守して材料費を計算してください。";
  } else if (conditions.budget === "ちょっと贅沢") {
    budgetRangeRule = "予算「ちょっと贅沢」：1人1食あたり500円〜の範囲を厳守して材料費を計算してください。";
  }

  let stapleRuleText = "";
  if (conditions.staple === "ごはん") {
    stapleRuleText = "【主食の厳守】「ごはん」が選ばれています：主食は必ず米料理（白米、玄米、雑穀米、炊き込みご飯、おにぎり等）にすること。パン・麺類・パスタ・うどん等を出すことは絶対禁止。";
  } else if (conditions.staple === "パン") {
    stapleRuleText = "【主食の厳守】「パン」が選ばれています：主食は必ずパン類（食パン、バゲット、ロールパン、トースト等）にすること。米・麺類を出すことは絶対禁止。";
  } else if (conditions.staple === "麺類") {
    stapleRuleText = "【主食の厳守】「麺類」が選ばれています：主食は必ず麺類（うどん、そば、パスタ、焼きそば、ラーメン等）にすること。米・パンを出すことは絶対禁止。";
  } else if (conditions.staple === "主食なし") {
    stapleRuleText = "【主食の厳守】「主食なし」が選ばれています：主食（米・パン・麺）は一切出さないこと。";
  } else {
    stapleRuleText = `【主食の厳守】指定された主食条件（${conditions.staple ?? "おまかせ"}）を厳守すること。`;
  }

  const genreRuleText = conditions.genre === "おまかせ"
    ? "【ジャンルの厳守】ジャンル「おまかせ」のため指定はありません。"
    : `【ジャンルの厳守】「${conditions.genre}」が選ばれています：すべての食を必ずそのジャンルに統一すること。別ジャンルの料理を混ぜることは禁止。`;

  const proteinRuleText = conditions.proteins.includes("おまかせ") || conditions.proteins.length === 0
    ? "【メイン食材の厳守】メイン食材「おまかせ」のため指定はありません。"
    : `【メイン食材の厳守】選択されたメイン食材（${proteins}）のいずれかを各食の主菜に必ず使うこと。選択されていない肉・魚を主菜に使うことは禁止。`;

  const sideDishCount = conditions.sideDishCount;

  const mealCompositionText = conditions.staple === "主食なし"
    ? `1食の献立は必ず『主菜1品・副菜${sideDishCount}品・汁物1品』の構成で提案し（副菜が0品の場合は副菜を出さず、2品・3品の場合はそれぞれ異なる副菜を出すこと）、同じ食の中に料理名が重複しないようにすること。`
    : `1食の献立は必ず『主食（白米・パン・麺など）1品・主菜1品・副菜${sideDishCount}品・汁物1品』の構成で提案し（副菜が0品の場合は副菜を出さず、2品・3品の場合はそれぞれ異なる副菜を出すこと）、同じ食の中に料理名が重複しないようにすること。`;

  return [
    "【絶対厳守ルール】",
    stapleRuleText,
    genreRuleText,
    proteinRuleText,
    `家庭の献立を、指定した食数ぶん作ってください。${mealCompositionText}`,
    "【最重要ルール：料理の重複防止】",
    "1食の中で同じ料理名の重複は禁止します。主食・主菜・汁物は各1品までとし、副菜は指定された品数だけ作ります。ただし、複数食（数日分など）を作る場合、別の食（1食目と5食目など）で同じ料理が再登場することや、作り置き・ローテーションでかぶることは許容します",
    `再抽選で禁止する料理: ${JSON.stringify(input.excludedDishes)}。表記違いも禁止。`,
    requestedDishes.length ? `必須料理: ${JSON.stringify(requestedDishes)}。指定された各料理は指定回数だけ料理名として含めること。` : "",
    `優先して使い回す食材: ${JSON.stringify(input.reuseIngredients)}。アレルギー条件を優先。`,
    `人数: ${profile.servings}人分。材料の分量はこの人数の合計にする。カロリーは1人分。`,
    `食数: ${conditions.mealCount}。meals は必ず${conditions.mealCount}件。mealNumber は1から${conditions.mealCount}まで連番にする。`,
    `予算感: ${conditions.budget}（${budgetRangeRule}）。選択された予算の金額レンジ（かなり節約上手：〜200円/食、節約：200〜300円/食、ふつう：300〜500円/食、ちょっと贅沢：500円〜/食）に合わせて、1人1食あたりの材料費が必ずその金額レンジに収まるように算出してください。日本の一般的なスーパーの相場をもとに、各料理の概算材料費（estimatedCost: 円、数値）、1食全体の概算金額（mealEstimatedCost: 円、数値）、全体の合計概算金額（totalEstimatedCost: 円、数値）を必ず算出してください。`,
    `ジャンル: ${conditions.genre}`,
    `メイン食材: ${proteins}。食ごとに偏りすぎないように回す。`,
    calorieLine(conditions.calorieLimit),
    conditions.mealPrep
      ? "作り置き向けにする。各料理の storage は冷蔵か冷凍にし、日持ちの目安日数を入れる。"
      : "作り置きはしない。各料理の storage.method は「当日」、days は 0、note は空文字。",
    avoided ? `絶対に使わない食材: ${avoided}。隠し味や加工品に含まれる場合も避ける。` : "食物アレルギーの指定はない。",
    profile.preferences ? `好みと要望: ${profile.preferences}` : "好みの自由記述はない。",
    conditions.staple === "主食なし"
      ? `各食の dishes は主菜、副菜（${sideDishCount}品）、汁物の順。手順は下ごしらえ・調理・仕上げの流れで簡潔に書いてください。`
      : `各食の dishes は主食、主菜、副菜（${sideDishCount}品）、汁物の順。手順は下ごしらえ・調理・仕上げの流れで簡潔に書いてください。`,
    conditions.staple === "主食なし"
      ? "主食（米・パン・麺）は一切出さないこと。"
      : "主食（白米、玄米、食パン、パスタ、うどん、雑穀米など）も必ず1品含め、その献立やジャンルに合うものを提案してください。",
    "【調理工程の指示】各手順には下ごしらえ、具体的な火加減・加熱時間（数値）、焼き色・仕上がりの目安を簡潔に含めてください。",
    "レシピは一般的な家庭料理の知識から、材料と手順を簡潔に自分の言葉で書いてください。",
    "料理名に店名、商品名、著名レシピの固有名は付けない。",
    "出力項目は指定スキーマのみにする。買い物リストと食数ごとの合計値はサーバー側で計算する。",
    "各料理の材料は対象人数の合計量にする。材料名と分量を省略せず、適量だけで済ませない。",
  ].join("\n");
}

export async function POST(request: Request) {
  if (!isPasscodeConfigured() && !isLocalDevelopmentRequest(request)) {
    return errorJson(503, "APIのアクセス保護が設定されていません。");
  }
  if (!hasValidPasscodeSession(request)) {
    return errorJson(401, "合言葉が正しくありません");
  }
  if (!checkRateLimit(request)) return errorJson(429, "リクエストが集中しています。少し待ってから再度お試しください。");
  const parsedBody = await readJsonRequest(request, 64_000);
  if (!parsedBody.ok) return parsedBody.reason === "too_large"
    ? errorJson(413, "リクエストが大きすぎます。")
    : errorJson(400, "送信内容を読み取れませんでした。もう一度お試しください。");

  const parsed = generateRequestSchema.safeParse(parsedBody.value);
  if (!parsed.success) {
    return errorJson(400, "プロフィールか献立条件を確認してください。");
  }

  const generationSignal = AbortSignal.any([request.signal, AbortSignal.timeout(40_000)]);

  try {
    const catalogPlan = await buildCatalogPlan(parsed.data);
    if (catalogPlan) return Response.json({ plan: catalogPlan, source: "catalog" });
  } catch (error) {
    console.error("Recipe catalog selection failed", { name: error instanceof Error ? error.name : "UnknownError" });
  }

  const resolved = resolveModel();
  if (!resolved.ok) {
    return errorJson(503, resolved.error);
  }
  console.info("AI provider selected", {
    provider: resolved.provider,
    modelId: resolved.modelId,
    endpointHost: resolved.endpointHost,
  });

  try {
    const requests = parsed.data.requestedDishes ?? extractRequestedDishes(parsed.data.profile.preferences);
    const requestAssignments: Array<Array<{ name: string; count: number }>> =
      Array.from({ length: parsed.data.conditions.mealCount }, () => []);
    for (const requestDish of requests) {
      if (requestDish.count > requestAssignments.length) {
        return errorJson(400, "指定料理の回数が食数を超えています。");
      }
      for (let occurrence = 0; occurrence < requestDish.count; occurrence += 1) {
        requestAssignments[occurrence].push({ name: requestDish.name, count: 1 });
      }
    }
    const preferencesWithoutCounts = stripRequestedDishPreferences(parsed.data.profile.preferences);
    const normalizedNote = parsed.data.profile.allergenNote.normalize("NFKC").replace(/[\s\p{P}]/gu, "");
    const allergens = [...new Set([
      ...parsed.data.profile.allergens,
      ...ALLERGENS.filter((name) => normalizedNote.includes(name)),
      ...parsed.data.profile.allergenNote.split(/[、,;；\s]+/u)
        .map((token) => token.replace(/(?:アレルギー|除去|禁止|不可|NG)/giu, "").trim())
        .filter(Boolean),
    ])];
    const generatedMeals: MealPlan["meals"] = [];
    let generatedTitle = "おすすめ献立";
    let generatedSummary = "AIで食ごとに分割して生成しました。";

    const generatePart = async (partInput: GenerateRequest) => {
      const knowledge = await catalogKnowledgeContext(partInput);
      let attemptInput = partInput;
      for (let retry = 0; retry < 2; retry += 1) {
        try {
          const partResult = await generationGate.run(() => generateObject({
            model: resolved.model,
            schema: generatedMealPlanSchema,
            system: [
              "あなたは家庭料理の献立係です。日本語で実用的なレシピを返してください。指定NG食材は材料と手順のどこにも使わないでください。",
              "各料理の材料は人数分。主菜は4〜6工程を目安に、切り方・大きさ・投入順・火加減・工程別の加熱時間・火の通りの目安を自然な日本語で書きます。材料欄にない食材や調味料を使わず、分量を記す場合は材料欄と一致させます。",
              "主食条件、ジャンル、主菜食材、指定料理、アレルギー条件を厳守し、指定スキーマのJSONだけを返します。",
            ].join("\n"),
            prompt: buildPrompt(attemptInput) + knowledge,
            maxOutputTokens: Math.min(3_000, 1_700 + retry * 600),
            maxRetries: 0,
            abortSignal: generationSignal,
          }), generationSignal);
          if (partResult.finishReason === "length" && retry === 0) continue;
          if (partResult.finishReason !== "length") {
            const normalized = selectGeneratedMeals(partResult.object.meals, 1, attemptInput.requestedDishes ?? []);
            const constraintMeals = normalized?.map((meal) => ({ ...meal, totalCalories: 0, mealEstimatedCost: 0 }));
            const constraintError = constraintMeals
              ? validateMealConstraints({
                  meals: constraintMeals,
                  expectedMealCount: 1,
                  excludedDishes: attemptInput.excludedDishes,
                  requestedDishes: attemptInput.requestedDishes ?? [],
                  allergens,
                })
              : "指定条件を満たす1食を作れませんでした。";
            if (constraintError && retry === 0) {
              const retryExclusions = constraintMeals?.[0].dishes
                .map((dish) => dish.name)
                ?? [];
              attemptInput = buildConstraintRetryInput(attemptInput, retryExclusions, constraintError);
              console.warn("Retrying meal after constraint validation", {
                constraint: constraintError,
                excludedDishCount: retryExclusions.length,
              });
              continue;
            }
          }
          return partResult;
        } catch (error) {
          if (retry === 0 && NoObjectGeneratedError.isInstance(error)) {
            console.warn("Retrying malformed structured meal output", {
              outputTokens: error.usage?.outputTokens,
              generatedTextLength: error.text?.length,
              causeName: error.cause instanceof Error ? error.cause.name : undefined,
            });
            continue;
          }
          throw error;
        }
      }
      throw new Error("Meal part generation exhausted retries.");
    };

    for (let index = 0; index < parsed.data.conditions.mealCount; index += 1) {
      const requestedForPart = requestAssignments[index];
      const previousNames = generatedMeals.flatMap((meal) => meal.dishes.filter((dish) => dish.role === "主菜").map((dish) => dish.name));
      const exclusionsForPart = previousNames.filter((name) =>
        !requestedForPart.some((requested) => namesReferToSameDish(name, requested.name)),
      );
      const partInput: GenerateRequest = {
        ...parsed.data,
        profile: { ...parsed.data.profile, preferences: preferencesWithoutCounts },
        conditions: { ...parsed.data.conditions, mealCount: 1, ...(requestedForPart.length ? { genre: "おまかせ" as const, proteins: ["おまかせ" as const] } : {}) },
        excludedDishes: [...new Set([...parsed.data.excludedDishes, ...exclusionsForPart])],
        requestedDishes: requestedForPart,
      };
      // Reserve explicit dishes for their assigned slots, including when using the catalog.
      const reserved = requests.filter((item) => !requestedForPart.some((required) => namesReferToSameDish(required.name, item.name))).map((item) => item.name);
      partInput.excludedDishes = [...new Set([...partInput.excludedDishes, ...reserved])];
      const cachedPart = await buildCatalogPlan(partInput);
      if (cachedPart) {
        generatedMeals.push({ ...cachedPart.meals[0], mealNumber: index + 1 });
        continue;
      }
      const partResult = await generatePart(partInput);
      console.info("Meal generation part", {
        mealNumber: index + 1,
        finishReason: partResult.finishReason,
        inputTokens: partResult.usage.inputTokens,
        outputTokens: partResult.usage.outputTokens,
      });
      if (partResult.finishReason === "length") {
        return errorJson(502, "一部の献立が途中で終了しました。再度お試しください。");
      }
      const partPlan = mealPlanSchema.safeParse(partResult.object);
      if (!partPlan.success) return errorJson(502, "献立の形が整いませんでした。もう一度お試しください。");
      const normalizedPart = selectGeneratedMeals(partPlan.data.meals, 1, requestedForPart);
      if (!normalizedPart || normalizedPart[0].dishes.length === 0) {
        return errorJson(502, "献立を1食分に整えられませんでした。もう一度お試しください。");
      }
      if (index === 0) {
        generatedTitle = partPlan.data.title;
        generatedSummary = partPlan.data.summary;
      }
      generatedMeals.push({ ...normalizedPart[0], mealNumber: index + 1 });
    }

    const generated = {
      title: generatedTitle,
      summary: generatedSummary,
      meals: generatedMeals,
      totalEstimatedCost: 0,
      shopping: [],
    };
    const result = mealPlanSchema.safeParse(generated);
    if (!result.success) return errorJson(502, "献立の形が整いませんでした。もう一度お試しください。");
    const object = result.data;

    const normalizedMeals = selectGeneratedMeals(object.meals, parsed.data.conditions.mealCount, parsed.data.requestedDishes ?? extractRequestedDishes(parsed.data.profile.preferences));
    if (!normalizedMeals || normalizedMeals.some((meal) => !meal.dishes.length)) {
      console.warn("Generated meal count did not satisfy request", { requested: parsed.data.conditions.mealCount, generated: object.meals.length });
      return errorJson(502, "指定食数を生成できませんでした。");
    }
    object.meals = normalizedMeals;
    const constraintError = validateMealConstraints({
      meals: object.meals,
      expectedMealCount: parsed.data.conditions.mealCount,
      excludedDishes: parsed.data.excludedDishes,
      requestedDishes: parsed.data.requestedDishes ?? extractRequestedDishes(parsed.data.profile.preferences),
      allergens,
    });
    if (constraintError) return errorJson(502, constraintError);

    // サーバー側の簡易バリデーション追加（POST 内）：主食ルールのチェック
    const stapleCond = parsed.data.conditions.staple;
    for (const meal of object.meals) {
      for (const dish of meal.dishes) {
        if (dish.role === "主食") {
          const dName = dish.name;
          if (stapleCond === "ごはん") {
            if (/パン|トースト|バゲット|ロールパン|サンドイッチ|ピザ|パスタ|うどん|そば|ラーメン|焼きそば|そうめん|冷麦|中華麺|マカロニ|スパゲッティ/i.test(dName)) {
              return errorJson(502, "主食条件（ごはん）に違反する料理が含まれていたためやり直しました。もう一度お試しください。");
            }
          } else if (stapleCond === "パン") {
            if (/ごはん|白米|玄米|雑穀米|おにぎり|チャーハン|丼|うどん|そば|ラーメン|パスタ|焼きそば|そうめん|冷麦/i.test(dName)) {
              return errorJson(502, "主食条件（パン）に違反する料理が含まれていたためやり直しました。もう一度お試しください。");
            }
          } else if (stapleCond === "麺類") {
            if (/ごはん|白米|玄米|雑穀米|おにぎり|チャーハン|丼|食パン|バゲット|ロールパン|トースト|サンドイッチ/i.test(dName)) {
              return errorJson(502, "主食条件（麺類）に違反する料理が含まれていたためやり直しました。もう一度お試しください。");
            }
          }
        }
      }
      if (stapleCond === "主食なし") {
        for (const dish of meal.dishes) {
          if (dish.role === "主食" || /ごはん|白米|玄米|雑穀米|パン|トースト|バゲット|うどん|そば|パスタ|ラーメン|焼きそば/i.test(dish.name)) {
            return errorJson(502, "主食なし条件に違反する主食が含まれていたためやり直しました。もう一度お試しください。");
          }
        }
      }
    }


    const totals = calculatePlanTotals(object);
    const responsePlan = {
      ...totals,
      shopping: aggregateShoppingIngredients(totals.meals.flatMap((meal) => meal.dishes)),
    };
    return Response.json({ plan: responsePlan, source: "ai" });
  } catch (error) {
    if (generationSignal.aborted && generationSignal.reason instanceof DOMException && generationSignal.reason.name === "TimeoutError") {
      return errorJson(504, "献立生成が制限時間を超えました。条件を減らして再試行してください。");
    }
    if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
      return errorJson(499, "献立づくりを中断しました。");
    }
    if (error instanceof GenerationQueueFullError) return errorJson(429, "献立生成が混み合っています。少し待ってから再度お試しください。");
    if (error instanceof GenerationQueueTimeoutError) return errorJson(503, "AI生成の順番待ちがタイムアウトしました。しばらく待って再度お試しください。");
    if (NoObjectGeneratedError.isInstance(error)) {
      return errorJson(502, "献立の形が整いませんでした。もう一度お試しください。");
    }
    if (APICallError.isInstance(error)) {
      if (error.statusCode === 401 || error.statusCode === 403) {
        return errorJson(502, "AIサービスの認証に失敗しました。サーバー設定を確認してください。");
      }
      if (error.statusCode === 404) {
        return errorJson(
          502,
          "指定したAIモデルが見つかりません。AI_MODEL とAIサービスのモデル登録を確認してください。",
        );
      }
      if (error.statusCode === 429) {
        return errorJson(429, "リクエストが集中しています。少し待ってから再度お試しください。");
      }
      const cause = error.cause;
      const causeCode = cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string" && /^[A-Z0-9_]+$/.test(cause.code)
        ? cause.code
        : undefined;
      console.error("AI provider request failed", {
        statusCode: error.statusCode,
        name: error.name,
        causeName: cause instanceof Error ? cause.name : undefined,
        causeCode,
      });
      return errorJson(502, "AIサービスとの通信に失敗しました。時間をおいて再度お試しください。");
    }
    console.error("meal plan generation failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return errorJson(500, "献立の生成中に問題が起きました。設定を確認して再度お試しください。");
  }
}
