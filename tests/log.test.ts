import { expect, test } from "vitest";
import { isTestUser } from "../lib/log";

test("only users marked by the check scripts count as test users", () => {
  expect(isTestUser({ app_metadata: { test: true } })).toBe(true);
  expect(isTestUser({ app_metadata: { test: "true" } })).toBe(false);
  expect(isTestUser({ app_metadata: { provider: "email" } })).toBe(false);
  expect(isTestUser({})).toBe(false);
  expect(isTestUser(null)).toBe(false);
});
