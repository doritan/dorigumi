export const INVITE_CODE = "1145141919810";
export const AUTH_EMAIL_DOMAIN = "dorigumi.local";

type ValidationResult = { ok: true } | { ok: false; message: string };

const USERNAME_PATTERN = /^[\p{Script=Han}A-Za-z0-9_-]+$/u;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function validateUsername(username: string): ValidationResult {
  const normalized = normalizeUsername(username);
  if (normalized.length < 3 || normalized.length > 24) {
    return { ok: false, message: "用户名需要 3 到 24 个字符" };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return { ok: false, message: "用户名只能包含中文、英文、数字、下划线和短横线" };
  }
  return { ok: true };
}

export function validatePassword(password: string): ValidationResult {
  if (password.length < 8) return { ok: false, message: "密码至少需要 8 位" };
  return { ok: true };
}

export function isInviteCodeValid(inviteCode: string): boolean {
  return inviteCode.trim() === INVITE_CODE;
}

export function usernameToAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@${AUTH_EMAIL_DOMAIN}`;
}
