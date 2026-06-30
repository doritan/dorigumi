import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type AppSupabaseClient = SupabaseClient;

type SupabaseEnv = {
  url: string;
  anonKey: string;
};

class MemoryStorage implements Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  private readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }
}

export function getSupabaseEnv(): SupabaseEnv {
  const VITE_SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
  const VITE_SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!VITE_SUPABASE_URL || !VITE_SUPABASE_ANON_KEY) {
    throw new Error("Supabase 环境变量未配置");
  }

  return {
    url: VITE_SUPABASE_URL,
    anonKey: VITE_SUPABASE_ANON_KEY
  };
}

export function createBrowserSupabaseClient(persistSession: boolean): AppSupabaseClient {
  const { url, anonKey } = getSupabaseEnv();

  return createClient(url, anonKey, {
    auth: {
      persistSession,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: persistSession ? window.localStorage : new MemoryStorage()
    }
  });
}
