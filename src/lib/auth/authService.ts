import type { AppSupabaseClient } from "../supabase/client";
import {
  normalizeUsername,
  usernameToAuthEmail,
  validatePassword,
  validateUsername
} from "./credentials";

export type LoginInput = {
  username: string;
  password: string;
};

export type RegisterInput = LoginInput & {
  confirmPassword: string;
  inviteCode: string;
};

export type ResetPasswordInput = RegisterInput;

export type GeneratedInviteCode = {
  code: string;
  expiresAt: string;
};

function assertValidUsername(username: string): string {
  const result = validateUsername(username);
  if (!result.ok) throw new Error(result.message);

  return normalizeUsername(username);
}

function assertValidPassword(password: string): void {
  const result = validatePassword(password);
  if (!result.ok) throw new Error(result.message);
}

function assertPasswordsMatch(password: string, confirmPassword: string): void {
  if (password !== confirmPassword) {
    throw new Error("两次输入的密码不一致");
  }
}

function assertValidInviteCode(inviteCode: string): string {
  const normalizedInviteCode = inviteCode.trim();
  if (!normalizedInviteCode) {
    throw new Error("邀请码不正确");
  }

  return normalizedInviteCode;
}

async function readApiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } };
    if (typeof body.error?.message === "string" && body.error.message) {
      return body.error.message;
    }
  } catch {
    // Use fallback below when the API does not return the expected JSON shape.
  }

  return fallback;
}

function readGeneratedInviteCode(body: unknown): GeneratedInviteCode | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const data = (body as { data?: unknown }).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;

  const code = (data as { code?: unknown }).code;
  const expiresAt = (data as { expiresAt?: unknown }).expiresAt;
  if (typeof code !== "string" || !code || typeof expiresAt !== "string" || !expiresAt) {
    return null;
  }

  return { code, expiresAt };
}

export async function loginWithUsername(client: AppSupabaseClient, input: LoginInput) {
  const username = assertValidUsername(input.username);
  assertValidPassword(input.password);

  const { data, error } = await client.auth.signInWithPassword({
    email: usernameToAuthEmail(username),
    password: input.password
  });

  if (error) {
    throw new Error("用户名或密码不正确");
  }

  return data;
}

export async function registerWithUsername(client: AppSupabaseClient, input: RegisterInput) {
  const username = assertValidUsername(input.username);
  assertValidPassword(input.password);
  assertPasswordsMatch(input.password, input.confirmPassword);
  const inviteCode = assertValidInviteCode(input.inviteCode);

  const response = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username,
      password: input.password,
      inviteCode
    })
  });

  if (!response.ok) {
    throw new Error(await readApiErrorMessage(response, "注册失败，请稍后重试"));
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: usernameToAuthEmail(username),
    password: input.password
  });

  if (error || (!data.user && !data.session?.user)) {
    throw new Error("注册成功，但自动登录失败，请手动登录");
  }

  return data.user ?? data.session?.user ?? null;
}

export async function resetPasswordWithInvite(input: ResetPasswordInput): Promise<void> {
  const username = assertValidUsername(input.username);
  assertValidPassword(input.password);
  assertPasswordsMatch(input.password, input.confirmPassword);
  const inviteCode = assertValidInviteCode(input.inviteCode);

  const response = await fetch("/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username,
      inviteCode,
      password: input.password
    })
  });

  if (!response.ok) {
    throw new Error(await readApiErrorMessage(response, "重置失败，请检查信息后重试"));
  }
}

export async function generateInviteCode(client: AppSupabaseClient): Promise<GeneratedInviteCode> {
  const { data, error } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new Error("请先登录管理员账户");
  }

  const response = await fetch("/api/auth/invite-codes", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(await readApiErrorMessage(response, "生成邀请码失败，请稍后重试"));
  }

  try {
    const inviteCode = readGeneratedInviteCode(await response.json());
    if (inviteCode) return inviteCode;
  } catch {
    // Fall through to the structured failure below.
  }

  throw new Error("生成邀请码失败，请稍后重试");
}
