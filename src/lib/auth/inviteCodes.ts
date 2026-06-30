export const HISTORICAL_INVITE_CODE = "1145141919810";
export const INVITE_CODE_EXPIRES_IN_HOURS = 12;

const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{24}$/;
const INVITE_BYTES = 18;

function bytesToBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  if (typeof btoa === "function") {
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  return Buffer.from(bytes).toString("base64url");
}

export function randomInviteCode(): string {
  const bytes = new Uint8Array(INVITE_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function isInviteCodeFormatValid(inviteCode: string): boolean {
  return INVITE_CODE_PATTERN.test(inviteCode);
}

export async function hashInviteCode(inviteCode: string): Promise<string> {
  const bytes = new TextEncoder().encode(inviteCode.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
