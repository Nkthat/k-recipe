import { createClient } from "@supabase/supabase-js";

type AppDatabase = {
  public: {
    Tables: {
      ingredient_catalog: {
        Row: { id: string; canonical_name: string; aliases: string[]; base_unit: string; aisle: string; allergen_tags: string[]; created_at: string };
        Insert: { id: string; canonical_name: string; aliases?: string[]; base_unit: string; aisle: string; allergen_tags?: string[]; created_at?: string };
        Update: { canonical_name?: string; aliases?: string[]; base_unit?: string; aisle?: string; allergen_tags?: string[] };
        Relationships: [];
      };
      recipe_catalog: {
        Row: { id: string; title: string; genre: string; protein: string; servings: number; allergens: string[]; dishes: unknown; active: boolean; created_at: string; updated_at: string };
        Insert: { id: string; title: string; genre: string; protein: string; servings?: number; allergens?: string[]; dishes: unknown; active?: boolean; created_at?: string; updated_at?: string };
        Update: { title?: string; genre?: string; protein?: string; servings?: number; allergens?: string[]; dishes?: unknown; active?: boolean; updated_at?: string };
        Relationships: [];
      };
      user_app_state: {
        Row: { user_id: string; schema_version: number; app_state: unknown; updated_at: string };
        Insert: { user_id: string; schema_version?: number; app_state: unknown; updated_at?: string };
        Update: { schema_version?: number; app_state?: unknown; updated_at?: string };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let browserClient: ReturnType<typeof createClient<AppDatabase>> | null | undefined;
let serverClient: ReturnType<typeof createClient<AppDatabase>> | null | undefined;

export function getSupabaseClient() {
  if (serverClient !== undefined) return serverClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) { serverClient = null; return serverClient; }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") { serverClient = null; return serverClient; }
  } catch {
    serverClient = null;
    return serverClient;
  }
  serverClient = createClient<AppDatabase>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return serverClient;
}

export function getSupabaseBrowserClient() {
  if (typeof window === "undefined") return null;
  if (browserClient !== undefined) return browserClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) {
    browserClient = null;
    return browserClient;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      browserClient = null;
      return browserClient;
    }
  } catch {
    browserClient = null;
    return browserClient;
  }
  browserClient = createClient<AppDatabase>(url, publishableKey);
  return browserClient;
}
