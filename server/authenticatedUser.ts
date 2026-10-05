import { createSupabaseAdmin, type SupabaseAdminEnv } from "../functions/_lib/supabaseAdmin";

export async function authenticatedUser(request: Request, env: SupabaseAdminEnv): Promise<string | null> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  try {
    const { data, error } = await createSupabaseAdmin(env).auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  } catch {
    return null;
  }
}
