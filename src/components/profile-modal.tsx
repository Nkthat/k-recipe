"use client";

import { X } from "lucide-react";

import { ALLERGENS } from "@/lib/constants";
import type { Profile } from "@/lib/types";

type ProfileModalProps = {
  profile: Profile;
  canClose: boolean;
  onChange: (profile: Profile) => void;
  onClose: () => void;
};

const chipClass = (active: boolean) =>
  `inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold ${
    active ? "bg-orange-600 text-white" : "bg-white text-stone-700 ring-1 ring-orange-200"
  }`;

export function ProfileModal({ profile, canClose, onChange, onClose }: ProfileModalProps) {
  function toggleAllergen(name: string) {
    const allergens = profile.allergens.includes(name)
      ? profile.allergens.filter((item) => item !== name)
      : [...profile.allergens, name];
    onChange({ ...profile, allergens });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="背景を閉じる"
        className="absolute inset-0"
        onClick={() => {
          if (canClose) onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-orange-50 shadow-xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4">
          <div>
            <h2 id="profile-title" className="text-xl font-bold">
              食卓のプロフィール
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">人数と避けたいものを覚えて、献立に反映します。</p>
          </div>
          {canClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white text-stone-700 ring-1 ring-orange-100"
            >
              <X className="size-5" aria-hidden />
            </button>
          ) : null}
        </div>

        <div className="mt-3 overflow-y-auto px-4 pb-4">
          <p className="text-sm font-bold text-stone-700">基本人数</p>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              aria-label="人数を減らす"
              onClick={() => onChange({ ...profile, servings: Math.max(1, profile.servings - 1) })}
              className="inline-flex size-11 items-center justify-center rounded-2xl bg-white text-xl font-bold text-orange-800 ring-1 ring-orange-200"
            >
              −
            </button>
            <p className="min-w-16 text-center text-lg font-bold">{profile.servings}人分</p>
            <button
              type="button"
              aria-label="人数を増やす"
              onClick={() => onChange({ ...profile, servings: Math.min(10, profile.servings + 1) })}
              className="inline-flex size-11 items-center justify-center rounded-2xl bg-white text-xl font-bold text-orange-800 ring-1 ring-orange-200"
            >
              ＋
            </button>
          </div>

          <p className="mt-5 text-sm font-bold text-stone-700">アレルギー・NG食材</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALLERGENS.map((name) => {
              const active = profile.allergens.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleAllergen(name)}
                  className={chipClass(active)}
                >
                  {name}
                </button>
              );
            })}
          </div>

          <label className="mt-4 block text-sm font-bold text-stone-700" htmlFor="allergen-note">
            そのほか避けたいもの
            <textarea
              id="allergen-note"
              value={profile.allergenNote}
              maxLength={200}
              rows={2}
              placeholder="例）豚肉、パクチー、辛いもの"
              onChange={(event) => onChange({ ...profile, allergenNote: event.target.value })}
              className="mt-2 w-full rounded-2xl bg-white px-4 py-3 text-base font-normal outline-none ring-1 ring-orange-200 focus:ring-2 focus:ring-orange-500"
            />
          </label>

          <label className="mt-3 block text-sm font-bold text-stone-700" htmlFor="preferences">
            好き嫌い・要望
            <textarea
              id="preferences"
              value={profile.preferences}
              maxLength={300}
              rows={3}
              placeholder="例）子どもが食べる、汁物は毎日、揚げ物は少なめ"
              onChange={(event) => onChange({ ...profile, preferences: event.target.value })}
              className="mt-2 w-full rounded-2xl bg-white px-4 py-3 text-base font-normal outline-none ring-1 ring-orange-200 focus:ring-2 focus:ring-orange-500"
            />
          </label>
          <p className="mt-3 text-xs leading-relaxed text-stone-500">入力はこの端末に自動で残ります。</p>
        </div>

        <div className="border-t border-orange-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => {
              onChange({ ...profile, confirmed: true });
              onClose();
            }}
            className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-orange-600 text-base font-bold text-white"
          >
            {profile.confirmed ? "保存して閉じる" : "この内容ではじめる"}
          </button>
        </div>
      </div>
    </div>
  );
}
