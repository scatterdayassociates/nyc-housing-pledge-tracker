import { describe, expect, it } from "vitest";
import { checkSecret, parseBasicAuth, reviewerFrom, sameSecret } from "@/lib/auth";

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;

describe("basic authentication", () => {
  it("reads the user name and password, keeping colons in the password", () => {
    expect(parseBasicAuth(basic("David", "a:b"))).toEqual({ user: "David", password: "a:b" });
    expect(parseBasicAuth("Bearer abc")).toBeNull();
    expect(parseBasicAuth("Basic not base64!")).toBeNull();
    expect(parseBasicAuth(null)).toBeNull();
  });
  it("returns the reviewer only with the right password", () => {
    expect(reviewerFrom(basic("David", "right"), "right")).toBe("David");
    expect(reviewerFrom(basic(" David ", "right"), "right")).toBe("David");
    expect(reviewerFrom(basic("David", "wrong"), "right")).toBeNull();
    expect(reviewerFrom(basic("", "right"), "right")).toBeNull();
    expect(reviewerFrom(basic("x".repeat(81), "right"), "right")).toBeNull();
  });
  it("stays closed when no password is set", () => {
    expect(reviewerFrom(basic("David", ""), "")).toBeNull();
    expect(reviewerFrom(basic("David", "anything"), undefined)).toBeNull();
  });
});

describe("shared secrets", () => {
  it("compares whole values of any length", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abcd")).toBe(false);
    expect(sameSecret("", "abc")).toBe(false);
  });
  it("tells an unset secret apart from a wrong one", () => {
    expect(checkSecret("x", "")).toBe("unset");
    expect(checkSecret("x", undefined)).toBe("unset");
    expect(checkSecret(null, "s")).toBe("wrong");
    expect(checkSecret("t", "s")).toBe("wrong");
    expect(checkSecret("s", "s")).toBe("ok");
  });
});
