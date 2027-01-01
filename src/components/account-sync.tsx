"use client";

import { LogOut } from "lucide-react";
import { useAccount } from "@/components/account-gate";

export function AccountSync() {
  const { email, busy, signOut } = useAccount();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void signOut()}
      className="inline-flex h-11 items-center gap-1 rounded-2xl bg-white px-3 text-sm font-bold text-stone-700 ring-1 ring-orange-200 disabled:opacity-60"
      aria-label={`${email ?? "アカウント"}からログアウト`}
    >
      <LogOut className="size-4" aria-hidden />
      ログアウト
    </button>
  );
}
