"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { Cloud, Loader2, LogIn, Mail, RefreshCw } from "lucide-react";

import { defaultAppState, getPersistedSnapshot, parseAppState, subscribePersisted, updatePersisted } from "@/lib/storage";
import { getSupabaseBrowserClient } from "@/lib/supabaseClient";
import { parsePantryItems } from "@/lib/pantry-domain";
import type { AppState, PantryItem } from "@/lib/types";

const PANTRY_KEYS = ["k_recipe_pantry", "k-recipe:pantry"] as const;
const ACCOUNT_REQUEST_TIMEOUT_MS = 10_000;

function withTimeout<T>(operation: PromiseLike<T>, ms = ACCOUNT_REQUEST_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("account_request_timeout")), ms);
    Promise.resolve(operation).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

type AccountPayload = { version: 1; appState: AppState; pantryItems: PantryItem[] };
type GateStatus = "checking" | "signed-out" | "loading-account" | "migration" | "ready" | "error" | "not-configured";
type AccountContextValue = {
  email: string | null;
  firstUse: boolean;
  busy: boolean;
  signOut: () => Promise<void>;
};

const AccountContext = createContext<AccountContextValue | null>(null);

export function useAccount() {
  const value = useContext(AccountContext);
  if (!value) throw new Error("useAccount must be used inside AccountGate");
  return value;
}

function emptyPayload(): AccountPayload {
  return { version: 1, appState: defaultAppState(), pantryItems: [] };
}

function readPantry(): PantryItem[] {
  for (const key of PANTRY_KEYS) {
    try {
      const value = window.localStorage.getItem(key);
      if (value) return parsePantryItems(JSON.parse(value));
    } catch {
      // Continue with the next legacy key.
    }
  }
  return [];
}

function readLocalPayload(): AccountPayload {
  return { version: 1, appState: parseAppState(getPersistedSnapshot()), pantryItems: readPantry() };
}

function saveLocalBackup(userId: string, payload: AccountPayload) {
  const serialized = JSON.stringify({ savedAt: new Date().toISOString(), payload });
  if (new TextEncoder().encode(serialized).byteLength > 900_000) throw new Error("local_backup_too_large");
  window.localStorage.setItem(`k-recipe:local-backup:${userId}`, serialized);
}

function applyLocalPayload(payload: AccountPayload) {
  for (const key of PANTRY_KEYS) window.localStorage.setItem(key, JSON.stringify(payload.pantryItems));
  window.dispatchEvent(new CustomEvent("k-recipe:pantry-changed", { detail: payload.pantryItems }));
  updatePersisted(() => parseAppState(payload.appState));
}

function clearActiveLocalPayload() {
  applyLocalPayload(emptyPayload());
}

async function saveRemote(client: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>, userId: string, payload: AccountPayload) {
  const result = await withTimeout(client.from("user_app_state").upsert({
    user_id: userId,
    schema_version: 1,
    app_state: payload,
  }, { onConflict: "user_id" }));
  if (result.error) throw result.error;
}

function LoadingScreen({ label }: { label: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-orange-50 px-4 text-stone-700" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-orange-100">
        <Loader2 className="size-5 animate-spin text-orange-600" aria-hidden />
        <span>{label}</span>
      </div>
    </main>
  );
}

export function AccountGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GateStatus>(() => process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ? "checking" : "not-configured");
  const [email, setEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [firstUse, setFirstUse] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [message, setMessage] = useState("");
  const [authClientReady] = useState(Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()));
  const signOutOperation = useRef<(() => Promise<void>) | null>(null);
  const migrateOperation = useRef<((useLocalData: boolean) => Promise<void>) | null>(null);
  const retryOperation = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      setTimeout(() => setStatus("not-configured"), 0);
      return;
    }

    let active = true;
    let operation = 0;
    let lastSessionUserId: string | null | undefined;
    let activeUserId: string | null = null;
    let syncUserId: string | null = null;
    let readyUserId: string | null = null;
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let stopPersisted: (() => void) | null = null;
    let writeQueue: Promise<void> = Promise.resolve();

    const stopSync = () => {
      syncUserId = null;
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = null;
      stopPersisted?.();
      stopPersisted = null;
    };

    const persist = async (targetUserId: string, payload: AccountPayload) => {
      await saveRemote(client, targetUserId, payload);
    };

    const startSync = (targetUserId: string) => {
      stopSync();
      syncUserId = targetUserId;
      stopPersisted = subscribePersisted(() => {
        if (syncUserId !== targetUserId || readyUserId !== targetUserId) return;
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          syncTimer = null;
          writeQueue = writeQueue.then(async () => {
            if (!active || syncUserId !== targetUserId || readyUserId !== targetUserId) return;
            try {
              await persist(targetUserId, readLocalPayload());
              if (active && syncUserId === targetUserId) setMessage("");
            } catch {
              if (active && syncUserId === targetUserId) setMessage("アカウントへの自動保存に失敗しました。通信状態を確認し、ログアウト前に再試行してください。");
            }
          }).catch(() => {
            if (active && syncUserId === targetUserId) setMessage("アカウントへの自動保存に失敗しました。通信状態を確認し、ログアウト前に再試行してください。");
          });
        }, 500);
      });
    };

    const leaveCurrentUser = async (targetUserId: string) => {
      stopSync();
      try {
        const payload = readLocalPayload();
        saveLocalBackup(targetUserId, payload);
        await writeQueue;
        await persist(targetUserId, payload);
      } catch {
        // Keep the local active copy when a remote flush fails; the per-user backup remains available when it was written.
        setMessage("端末データを保存できませんでした。通信を確認してから再度お試しください。");
      }
      readyUserId = null;
      clearActiveLocalPayload();
    };

    const handleSession = async (session: Session | null, force = false) => {
      if (!active) return;
      const nextUserId = session?.user.id ?? null;
      if (!force && lastSessionUserId === nextUserId) return;
      lastSessionUserId = nextUserId;
      const currentOperation = ++operation;
      setStatus("checking");

      if (activeUserId && activeUserId !== nextUserId && readyUserId === activeUserId) {
        await leaveCurrentUser(activeUserId);
        if (!active || currentOperation !== operation) return;
      }

      activeUserId = nextUserId;
      setUserId(nextUserId);
      setEmail(session?.user.email ?? null);
      setMessage("");
      setFirstUse(false);
      readyUserId = null;
      stopSync();

      if (!nextUserId) {
        setStatus("signed-out");
        return;
      }

      setStatus("loading-account");
      try {
        const { data, error } = await withTimeout(client.from("user_app_state")
          .select("schema_version, app_state")
          .eq("user_id", nextUserId)
          .maybeSingle());
        if (!active || currentOperation !== operation || activeUserId !== nextUserId) return;
        if (error) throw error;

        if (!data) {
          setFirstUse(true);
          setStatus("migration");
          setMessage("このアカウントには保存データがありません。端末データを移行するか、空の状態で開始してください。移行を選ぶまで端末データは変更しません。");
          return;
        }

        const raw = data.app_state as Partial<AccountPayload> | null;
        if (data.schema_version !== 1 || !raw || raw.version !== 1 || !raw.appState || typeof raw.appState !== "object") {
          throw new Error("unsupported_account_state");
        }
        const remote: AccountPayload = { version: 1, appState: parseAppState(raw.appState), pantryItems: parsePantryItems(raw.pantryItems) };
        saveLocalBackup(nextUserId, readLocalPayload());
        applyLocalPayload(remote);
        readyUserId = nextUserId;
        setFirstUse(false);
        startSync(nextUserId);
        setStatus("ready");
      } catch {
        if (!active || currentOperation !== operation || activeUserId !== nextUserId) return;
        setMessage("アカウントデータを読み込めませんでした。通信状態とSupabaseのRLSを確認し、再試行してください。端末データは変更していません。");
        setStatus("error");
      }
    };

    const retry = async () => {
      setStatus("checking");
      try {
        const { data, error } = await withTimeout(client.auth.getSession());
        if (error) throw error;
        await handleSession(data.session, true);
      } catch {
        if (active) {
          setMessage("Supabase Authへ接続できません。ネットワークを確認してください。");
          setStatus("error");
        }
      }
    };

    const migrate = async (useLocalData: boolean) => {
      const targetUserId = activeUserId;
      if (!targetUserId) return;
      setBusy(true);
      setMessage("");
      try {
        const current = readLocalPayload();
        saveLocalBackup(targetUserId, current);
        const payload = useLocalData ? current : emptyPayload();
        await persist(targetUserId, payload);
        if (!useLocalData) clearActiveLocalPayload();
        readyUserId = targetUserId;
        setFirstUse(true);
        startSync(targetUserId);
        setStatus("ready");
      } catch {
        setMessage("端末データを安全に保存できませんでした。端末側のデータは変更していません。通信状態を確認して再試行してください。");
      } finally {
        if (active) setBusy(false);
      }
    };

    const signOut = async () => {
      const targetUserId = activeUserId;
      if (!targetUserId) return;
      setBusy(true);
      setMessage("");
      try {
        stopSync();
        await writeQueue;
        const payload = readLocalPayload();
        saveLocalBackup(targetUserId, payload);
        await persist(targetUserId, payload);
        const { error } = await client.auth.signOut();
        if (error) throw error;
        clearActiveLocalPayload();
      } catch {
        startSync(targetUserId);
        setMessage("ログアウト前の保存に失敗したため、ログイン状態を維持しました。通信状態を確認して再試行してください。");
      } finally {
        if (active) setBusy(false);
      }
    };

    signOutOperation.current = signOut;
    migrateOperation.current = migrate;
    retryOperation.current = retry;

    const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
      // Supabase advises keeping network work outside this callback to avoid holding its auth lock.
      setTimeout(() => { void handleSession(session); }, 0);
    });
    void withTimeout(client.auth.getSession()).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setMessage("Supabase Authの状態を確認できません。再試行してください。");
        setStatus("error");
      } else {
        void handleSession(data.session);
      }
    }).catch(() => {
      if (active) {
        setMessage("Supabase Authへ接続できません。ネットワークを確認してください。");
        setStatus("error");
      }
    });

    return () => {
      active = false;
      operation += 1;
      stopSync();
      signOutOperation.current = null;
      migrateOperation.current = null;
      retryOperation.current = null;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const sendSignInLink = useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const client = getSupabaseBrowserClient();
    const address = emailInput.trim();
    if (!client || !address || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await withTimeout(client.auth.signInWithOtp({ email: address, options: { emailRedirectTo: window.location.origin } }));
      if (error) throw error;
      setMessage("ログインリンクを送信しました。メールを開き、この端末で認証を完了してください。");
    } catch {
      setMessage("ログインリンクを送信できませんでした。メールアドレスとSupabase Authの設定を確認してください。");
    } finally {
      setBusy(false);
    }
  }, [busy, emailInput]);

  if (status === "checking" || status === "loading-account") {
    return <LoadingScreen label={status === "checking" ? "ログイン状態を確認しています…" : "アカウントの保存データを読み込んでいます…"} />;
  }

  if (status === "not-configured" || !authClientReady) {
    return <main className="flex min-h-dvh items-center justify-center bg-orange-50 px-4"><section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-sm ring-1 ring-orange-100"><h1 className="text-xl font-bold">Supabaseの設定が必要です</h1><p className="mt-3 text-sm text-stone-700">認証設定がないため、アプリを開けません。環境変数を設定して再読み込みしてください。</p></section></main>;
  }

  if (status === "ready") {
    return <AccountContext.Provider value={{ email, firstUse, busy, signOut: async () => { await signOutOperation.current?.(); } }}>{children}</AccountContext.Provider>;
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-orange-50 px-4 py-8 text-stone-900">
      <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-sm ring-1 ring-orange-100" aria-labelledby="account-gate-title">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-orange-600 text-white"><Cloud className="size-7" aria-hidden /></div>
        <h1 id="account-gate-title" className="mt-4 text-center text-xl font-bold">K-recipe アカウント</h1>
        {status === "signed-out" ? (
          <form onSubmit={sendSignInLink} className="mt-5 space-y-3">
            <p className="text-sm leading-relaxed text-stone-600">メールに届くログインリンクでサインインまたは新規登録します。</p>
            <label htmlFor="account-email" className="block text-sm font-semibold">メールアドレス</label>
            <input id="account-email" type="email" autoComplete="email" required value={emailInput} onChange={event => setEmailInput(event.target.value)} className="h-12 w-full rounded-xl bg-orange-50 px-3 ring-1 ring-orange-200 focus:outline-2 focus:outline-orange-500" />
            <button type="submit" disabled={busy} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-3 font-bold text-white disabled:opacity-60"><Mail className="size-4" aria-hidden />{busy ? "送信中…" : "ログインリンクを送る"}</button>
          </form>
        ) : status === "migration" ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm leading-relaxed text-stone-700">このアカウントにはまだ保存データがありません。端末データをアカウントへコピーするか、空の状態から始めるか選んでください。端末データはバックアップに保管し、選択せずに削除しません。</p>
            <button type="button" disabled={busy} onClick={() => void migrateOperation.current?.(true)} className="min-h-12 w-full rounded-xl bg-orange-600 px-3 font-bold text-white disabled:opacity-60">{busy ? "保存中…" : "端末データをアカウントへコピー"}</button>
            <button type="button" disabled={busy} onClick={() => void migrateOperation.current?.(false)} className="min-h-12 w-full rounded-xl bg-white px-3 font-bold text-stone-700 ring-1 ring-orange-200 disabled:opacity-60">{busy ? "保存中…" : "空の状態から始める"}</button>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <p className="text-center text-sm text-red-800" role="alert">{message || "アカウントを確認できませんでした。"}</p>
            <button type="button" onClick={() => void retryOperation.current?.()} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-3 font-bold text-white"><RefreshCw className="size-4" aria-hidden />再試行</button>
          </div>
        )}
        {status === "signed-out" && message ? <p className="mt-3 text-sm text-stone-600" role="status">{message}</p> : null}
        {status === "error" && userId ? <button type="button" disabled={busy} onClick={() => void signOutOperation.current?.()} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-stone-100 px-3 text-sm font-bold text-stone-700 disabled:opacity-60"><LogIn className="size-4" aria-hidden />別のアカウントでログイン</button> : null}
      </section>
    </main>
  );
}
