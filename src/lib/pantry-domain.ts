import { normalizeFoodName } from "./meal-domain";
import type { PantryItem } from "./types";

export function parsePantryItems(value: unknown): PantryItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PantryItem[] => {
    if (typeof item === "string") {
      const name = item.trim();
      return name ? [{ name, amount: "" }] : [];
    }
    if (!item || typeof item !== "object") return [];
    const raw = item as { name?: unknown; amount?: unknown };
    if (typeof raw.name !== "string" || !raw.name.trim()) return [];
    return [{ name: raw.name.trim(), amount: typeof raw.amount === "string" ? raw.amount.trim().slice(0, 40) : "" }];
  }).slice(0, 200);
}

function parseQuantity(value: string): { value: number; unit: string } | null {
  const match = value.trim().match(/^(\d+\/\d+|\d+(?:\.\d+)?)\s*(kg|g|ml|l|個|本|枚|袋|パック|大さじ|小さじ|合|丁|束|かけ)?$/iu)
    ?? value.trim().match(/^(大さじ|小さじ)\s*(\d+\/\d+|\d+(?:\.\d+)?)$/u);
  if (!match) return null;
  const isPrefix = match[1] === "大さじ" || match[1] === "小さじ";
  const number = isPrefix ? match[2] : match[1];
  const unit = isPrefix ? match[1] : (match[2] ?? "").toLocaleLowerCase("ja-JP");
  if (!number) return null;
  const [numerator, denominator] = number.split("/").map(Number);
  const amount = denominator === undefined ? numerator : numerator / denominator;
  if (!Number.isFinite(amount) || amount < 0) return null;
  if (unit === "kg") return { value: amount * 1000, unit: "g" };
  if (unit === "l") return { value: amount * 1000, unit: "ml" };
  return { value: amount, unit };
}

export function pantryCoverage(
  ingredientName: string,
  requiredAmount: string,
  pantry: PantryItem[],
): { covered: boolean; amountToBuy: string; stockAmount: string } {
  const name = normalizeFoodName(ingredientName);
  const item = pantry.find((candidate) => {
    const pantryName = normalizeFoodName(candidate.name);
    return pantryName && (name === pantryName || (pantryName.length >= 3 && name.includes(pantryName)));
  });
  if (!item) return { covered: false, amountToBuy: requiredAmount, stockAmount: "" };
  if (!item.amount) return { covered: true, amountToBuy: "", stockAmount: "在庫あり" };

  const required = parseQuantity(requiredAmount);
  const stock = parseQuantity(item.amount);
  if (!required || !stock || required.unit !== stock.unit) {
    return { covered: false, amountToBuy: requiredAmount, stockAmount: item.amount };
  }
  const remaining = Math.max(0, required.value - stock.value);
  const formatted = Number(remaining.toFixed(2));
  return {
    covered: remaining === 0,
    amountToBuy: remaining === 0 ? "" : (required.unit === "大さじ" || required.unit === "小さじ" ? required.unit + formatted : `${formatted}${required.unit}`),
    stockAmount: item.amount,
  };
}
