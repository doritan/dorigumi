import { apiError, json, noStoreHeaders } from "../../_lib/http";
import { createSupabaseAdmin, type SupabaseAdminEnv } from "../../_lib/supabaseAdmin";
import {
  HISTORICAL_INVITE_CODE,
  hashInviteCode,
  isInviteCodeFormatValid
} from "../../../src/lib/auth/inviteCodes";
import {
  normalizeUsername,
  usernameToAuthEmail,
  validatePassword,
  validateUsername
} from "../../../src/lib/auth/credentials";

type RegisterBody = {
  username?: unknown;
  password?: unknown;
  inviteCode?: unknown;
};

type InviteRow = {
  code_hash?: unknown;
  expires_at?: unknown;
  used_at?: unknown;
};

function readString(body: RegisterBody, key: keyof RegisterBody): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

async function readJsonBody(request: Request): Promise<RegisterBody | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as RegisterBody) : null;
  } catch {
    return null;
  }
}

function inviteFailure(invite: InviteRow | null, now: Date): Response | null {
  if (!invite) return apiError("邀请码不正确", 400);
  if (typeof invite.used_at === "string" && invite.used_at) return apiError("邀请码已被使用", 400);
  if (typeof invite.expires_at !== "string" || new Date(invite.expires_at).getTime() <= now.getTime()) {
    return apiError("邀请码已过期，请联系管理员重新获取", 400);
  }
  return null;
}

export const onRequestPost: PagesFunction<SupabaseAdminEnv> = async ({ request, env }) => {
  const body = await readJsonBody(request);
  if (!body) return apiError("请求格式不正确", 400);

  const username = readString(body, "username");
  const password = readString(body, "password");
  const inviteCode = readString(body, "inviteCode").trim();

  const usernameResult = validateUsername(username);
  if (!usernameResult.ok) return apiError(usernameResult.message, 400);

  const passwordResult = validatePassword(password);
  if (!passwordResult.ok) return apiError(passwordResult.message, 400);

  if (inviteCode === HISTORICAL_INVITE_CODE || !isInviteCodeFormatValid(inviteCode)) {
    return apiError("邀请码不正确", 400);
  }

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin(env);
  } catch {
    return apiError("注册失败，请稍后重试", 500);
  }

  const codeHash = await hashInviteCode(inviteCode);
  const { data: inviteData, error: inviteError } = await admin
    .from("invite_codes")
    .select("code_hash, expires_at, used_at")
    .eq("code_hash", codeHash)
    .maybeSingle();
  if (inviteError) return apiError("注册失败，请稍后重试", 500);

  const invalidInviteResponse = inviteFailure(inviteData as InviteRow | null, new Date());
  if (invalidInviteResponse) return invalidInviteResponse;

  const normalizedUsername = normalizeUsername(username);
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: usernameToAuthEmail(normalizedUsername),
    password,
    email_confirm: true
  });
  const userId = authData.user?.id;
  if (authError || !userId) return apiError("用户名已被使用", 400);

  const { error: profileError } = await admin.from("profiles").insert({
    user_id: userId,
    username: normalizedUsername,
    is_admin: false,
    invite_code_hash: codeHash
  });

  if (profileError) {
    await admin.auth.admin.deleteUser(userId);
    return apiError("用户名已被使用", 400);
  }

  const usedAt = new Date().toISOString();
  const { data: consumeRows, error: consumeError } = await admin
    .from("invite_codes")
    .update({
      used_by_user_id: userId,
      used_at: usedAt
    })
    .eq("code_hash", codeHash)
    .is("used_at", null)
    .gt("expires_at", usedAt)
    .select("id");

  if (consumeError || !Array.isArray(consumeRows) || consumeRows.length !== 1) {
    await admin.from("profiles").delete().eq("user_id", userId);
    await admin.auth.admin.deleteUser(userId);
    return apiError("邀请码已被使用", 400);
  }

  return json({ data: { ok: true } }, { headers: noStoreHeaders() });
};
