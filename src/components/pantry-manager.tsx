"use client";

import React, { useEffect, useState } from "react";
import { parsePantryItems } from "@/lib/pantry-domain";
import type { PantryItem } from "@/lib/types";

const DEFAULT_PANTRY = [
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

const STORAGE_KEY = "k_recipe_pantry";

type PantryManagerProps = {
  onChange: (items: PantryItem[]) => void;
};

export function PantryManager({ onChange }: PantryManagerProps) {
  const [items, setItems] = useState<PantryItem[]>(() => {
    if (typeof window === "undefined") return parsePantryItems(DEFAULT_PANTRY);
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) return parsePantryItems(DEFAULT_PANTRY);
      const parsed: unknown = JSON.parse(saved);
      const normalized = parsePantryItems(parsed);
      return normalized.length ? normalized : parsePantryItems(DEFAULT_PANTRY);
    } catch {
      return parsePantryItems(DEFAULT_PANTRY);
    }
  });
  const [input, setInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    onChange(items);
  }, [items, onChange]);

  useEffect(() => {
    const handleAccountSync = (event: Event) => {
      const next = (event as CustomEvent<unknown>).detail;
      if (Array.isArray(next)) setItems(parsePantryItems(next));
    };
    window.addEventListener("k-recipe:pantry-changed", handleAccountSync);
    return () => window.removeEventListener("k-recipe:pantry-changed", handleAccountSync);
  }, []);

  const updateItems = (next: PantryItem[]) => {
    setItems(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage error
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || items.some((item) => item.name === trimmed)) return;
    updateItems([...items, { name: trimmed, amount: amountInput.trim() }]);
    setInput("");
    setAmountInput("");
  };

  const handleRemove = (target: string) => {
    updateItems(items.filter((item) => item.name !== target));
  };

  const updateAmount = (target: string, amount: string) => {
    updateItems(items.map((item) => item.name === target ? { ...item, amount } : item));
  };

  return (
    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-sm">
      <div className="flex items-center justify-between">
          <span className="font-semibold text-amber-900">
          🏠 家にあるものリスト（登録 {items.length}件）
        </span>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="text-xs font-medium text-amber-700 underline hover:text-amber-900"
        >
          {isOpen ? "閉じる" : "編集する"}
        </button>
      </div>
      <p className="mt-1 text-xs text-amber-800">
        数量を登録すると、同じ単位の在庫分を必要量から差し引きます。数量が空欄なら在庫ありとして扱います。
      </p>

      {isOpen && (
        <div className="mt-3 space-y-3 border-t border-amber-200 pt-3">
          <form onSubmit={handleAdd} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="例：マヨネーズ、片栗粉..."
              className="min-w-32 flex-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs focus:border-amber-500 focus:outline-none"
            />
            <input type="text" value={amountInput} onChange={(e) => setAmountInput(e.target.value)} placeholder="在庫量 例: 200g" aria-label="在庫量" className="w-28 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs focus:border-amber-500 focus:outline-none" />
            <button
              type="submit"
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              追加
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {items.map((item) => (
              <span
                key={item.name}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-stone-700 shadow-xs ring-1 ring-amber-200"
              >
                {item.name}
                <input type="text" value={item.amount} onChange={(e) => updateAmount(item.name, e.target.value)} placeholder="在庫あり" aria-label={`${item.name}の在庫量`} className="w-20 rounded bg-amber-50 px-1.5 py-1 text-[11px] outline-none ring-1 ring-amber-100" />
                <button
                  type="button"
                  onClick={() => handleRemove(item.name)}
                  className="ml-0.5 text-stone-400 hover:text-red-500"
                  aria-label={`${item.name}を削除`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
