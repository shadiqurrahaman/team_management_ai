import { describe, expect, it } from "vitest";
import { cleanCode, generateCode, generateSessionToken, hashCode, hashToken, sameHash } from "../lib/auth/tokens";

describe("sign-in codes", () => {
  it("are six digits, leading zeros kept", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it("are tied to the email they were sent to", () => {
    expect(hashCode("a@x.example", "123456")).toBe(hashCode("a@x.example", "123456"));
    expect(hashCode("a@x.example", "123456")).not.toBe(hashCode("b@x.example", "123456"));
    expect(hashCode("a@x.example", "123456")).not.toContain("123456");
  });

  it("accept spaces and dashes when typed", () => {
    expect(cleanCode(" 042-917 ")).toBe("042917");
  });
});

describe("session tokens", () => {
  it("are long, random and stored only as a hash", () => {
    const token = generateSessionToken();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(generateSessionToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("sameHash", () => {
  it("compares hashes, including different lengths", () => {
    const hash = hashToken("x");
    expect(sameHash(hash, hashToken("x"))).toBe(true);
    expect(sameHash(hash, hashToken("y"))).toBe(false);
    expect(sameHash(hash, "abcd")).toBe(false);
  });
});
