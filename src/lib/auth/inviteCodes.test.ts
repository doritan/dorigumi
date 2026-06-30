import { describe, expect, it } from "vitest";
import {
  HISTORICAL_INVITE_CODE,
  INVITE_CODE_EXPIRES_IN_HOURS,
  hashInviteCode,
  isInviteCodeFormatValid,
  randomInviteCode
} from "./inviteCodes";

describe("invite code helpers", () => {
  it("hashes normalized invite codes deterministically without storing plaintext", async () => {
    await expect(hashInviteCode(` ${HISTORICAL_INVITE_CODE} `)).resolves.toBe(
      await hashInviteCode(HISTORICAL_INVITE_CODE)
    );
    await expect(hashInviteCode(HISTORICAL_INVITE_CODE)).resolves.toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates URL-safe codes long enough for one-time registration", () => {
    const code = randomInviteCode();

    expect(code).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(isInviteCodeFormatValid(code)).toBe(true);
    expect(INVITE_CODE_EXPIRES_IN_HOURS).toBe(12);
  });

  it("rejects blank or whitespace-padded generated codes at format-validation time", () => {
    expect(isInviteCodeFormatValid("")).toBe(false);
    expect(isInviteCodeFormatValid("abc")).toBe(false);
    expect(isInviteCodeFormatValid(` ${randomInviteCode()} `)).toBe(false);
  });
});
