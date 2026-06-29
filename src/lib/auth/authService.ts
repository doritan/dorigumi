import type { AppSupabaseClient } from "../supabase/client";
import {
  isInviteCodeValid,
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
  if (!isInviteCodeValid(normalizedInviteCode)) {
    throw new Error("邀请码不正确");
  }

  return normalizedInviteCode;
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
  assertValidInviteCode(input.inviteCode);

  const { data, error } = await client.auth.signUp({
    email: usernameToAuthEmail(username),
    password: input.password
  });

  if (error || !data.user) {
    throw new Error("注册失败，请稍后重试");
  }

  const { error: profileError } = await client.from("profiles").insert({
    user_id: data.user.id,
    username
  });

  if (profileError) {
    throw new Error("用户名已被使用");
  }

  return data.user;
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
    throw new Error("重置失败，请检查信息后重试");
  }
}
