import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import {
  INVITE_CODE_EXPIRES_IN_HOURS,
  hashInviteCode,
  randomInviteCode
} from "../../../src/lib/auth/inviteCodes";

type ProfileRole = {
  is_admin?: unknown;
};

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? "";
}

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  const token = bearerToken(request);
  if (!token) return apiError("请先登录", 401);

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin(env);
  } catch {
    return apiError("邀请码生成失败，请稍后重试", 500);
  }

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const userId = userData.user?.id;
  if (userError || !userId) return apiError("请先登录", 401);

  const { data: profileData, error: profileError } = await admin
    .from("profiles")
    .select("is_admin")
    .eq("user_id", userId)
    .maybeSingle();
  const profile = profileData as ProfileRole | null;
  if (profileError || profile?.is_admin !== true) return apiError("只有管理员可以生成邀请码", 403);

  const code = randomInviteCode();
  const expiresAt = new Date(Date.now() + INVITE_CODE_EXPIRES_IN_HOURS * 60 * 60 * 1000).toISOString();
  const { error: insertError } = await admin.from("invite_codes").insert({
    code_hash: await hashInviteCode(code),
    created_by_user_id: userId,
    expires_at: expiresAt
  });
  if (insertError) return apiError("邀请码生成失败，请稍后重试", 500);

  return json({ data: { code, expiresAt } }, { headers: noStoreHeaders() });
};
