import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import {
  normalizeUsername,
  validatePassword,
  validateUsername
} from "../../../src/lib/auth/credentials";
import { hashInviteCode } from "../../../src/lib/auth/inviteCodes";

const GENERIC_RESET_ERROR = "重置失败，请检查信息后重试";

type ResetPasswordBody = {
  username?: unknown;
  inviteCode?: unknown;
  password?: unknown;
};

function asBodyRecord(value: unknown): ResetPasswordBody | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as ResetPasswordBody;
}

function readString(body: ResetPasswordBody, key: keyof ResetPasswordBody): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

async function readJsonBody(request: Request): Promise<ResetPasswordBody | null> {
  try {
    return asBodyRecord(await request.json());
  } catch {
    return null;
  }
}

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  const body = await readJsonBody(request);
  if (!body) return apiError("请求格式不正确", 400);

  const username = readString(body, "username");
  const inviteCode = readString(body, "inviteCode");
  const password = readString(body, "password");

  const usernameResult = validateUsername(username);
  if (!usernameResult.ok) return apiError(usernameResult.message, 400);

  const passwordResult = validatePassword(password);
  if (!passwordResult.ok) return apiError(passwordResult.message, 400);

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin(env);
  } catch {
    return apiError("重置失败，请稍后重试", 500);
  }

  try {
    const { data, error: profileError } = await admin
      .from("profiles")
      .select("user_id, invite_code_hash")
      .eq("username", normalizeUsername(username))
      .maybeSingle();
    const profile = data as { user_id?: unknown; invite_code_hash?: unknown } | null;

    if (
      profileError ||
      typeof profile?.user_id !== "string" ||
      !profile.user_id ||
      typeof profile.invite_code_hash !== "string"
    ) {
      return apiError(GENERIC_RESET_ERROR, 400);
    }

    const inviteCodeHash = await hashInviteCode(inviteCode);
    if (inviteCodeHash !== profile.invite_code_hash) {
      return apiError("邀请码不正确", 400);
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(profile.user_id, { password });
    if (updateError) return apiError(GENERIC_RESET_ERROR, 400);

    return json({ data: { ok: true } }, { headers: noStoreHeaders() });
  } catch {
    return apiError(GENERIC_RESET_ERROR, 400);
  }
};
