import { describe, expect, it } from "vitest";
import { AUTH_MESSAGES, authProblem, parseAuthForm, PASSWORD_MIN } from "../lib/auth";

describe("parseAuthForm", () => {
  it("accepts a login and normalises the email", () => {
    expect(parseAuthForm("login", { email: "  Sam@Example.COM ", password: "x" })).toEqual({
      ok: true,
      email: "sam@example.com",
      password: "x",
    });
  });

  it("asks for a missing email and password on login", () => {
    const r = parseAuthForm("login", {});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["email", "password"]);
  });

  it("refuses a malformed email", () => {
    const r = parseAuthForm("forgot", { email: "sam@example" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.email).toMatch(/email address/);
  });

  it("does not check password length on login (old short passwords still work)", () => {
    expect(parseAuthForm("login", { email: "a@b.co", password: "short" }).ok).toBe(true);
  });

  it("needs a long enough password and a matching confirmation on sign up", () => {
    const short = parseAuthForm("signup", { email: "a@b.co", password: "x".repeat(PASSWORD_MIN - 1), confirm: "" });
    expect(!short.ok && short.errors.password).toBeTruthy();
    const mismatch = parseAuthForm("signup", { email: "a@b.co", password: "longenough1", confirm: "longenough2" });
    expect(!mismatch.ok && mismatch.errors.confirm).toBeTruthy();
    expect(parseAuthForm("signup", { email: "a@b.co", password: "longenough1", confirm: "longenough1" }).ok).toBe(true);
  });

  it("refuses passwords over 72 bytes (bcrypt would cut them)", () => {
    const long = "é".repeat(40); // 80 bytes
    expect(parseAuthForm("signup", { email: "a@b.co", password: long, confirm: long }).ok).toBe(false);
  });

  it("forgot needs only the email; reset needs only the passwords", () => {
    expect(parseAuthForm("forgot", { email: "a@b.co" }).ok).toBe(true);
    expect(parseAuthForm("reset", { password: "longenough1", confirm: "longenough1" }).ok).toBe(true);
  });

  it("ignores non-string input", () => {
    expect(parseAuthForm("login", { email: 5, password: ["x"] }).ok).toBe(false);
  });
});

describe("authProblem", () => {
  it("maps Supabase codes to plain problems", () => {
    expect(authProblem({ code: "invalid_credentials" })).toBe("wrong");
    expect(authProblem({ code: "email_exists" })).toBe("exists");
    expect(authProblem({ code: "user_already_exists" })).toBe("exists");
    expect(authProblem({ name: "AuthWeakPasswordError" })).toBe("weak");
    expect(authProblem({ code: "over_request_rate_limit" })).toBe("limit");
    expect(authProblem({ status: 429 })).toBe("limit");
    expect(authProblem({ code: "same_password" })).toBe("same");
    expect(authProblem(new Error("fetch failed"))).toBe("trouble");
    expect(authProblem(null)).toBe("trouble");
  });

  it("messages have no em or en dashes", () => {
    for (const m of Object.values(AUTH_MESSAGES)) expect(m).not.toMatch(/[\u2013\u2014]/);
  });
});
