import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  codeInstructionsSchema,
  requestCodeSchema,
  sessionSchema,
  userSchema,
  verifyCodeSchema,
} from "./index.ts";

/** The parsed value, or undefined when the schema rejects the input. */
function parse(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? result.output : undefined;
}

const id = "123e4567-e89b-42d3-a456-426614174000";

describe("auth contracts", () => {
  it.each([
    ["Person@Example.TEST", "person@example.test"],
    ["o'brien+apps@mail.example.test", "o'brien+apps@mail.example.test"],
    ["first.last@example-mail.test", "first.last@example-mail.test"],
    [`${"a".repeat(64)}@${"b".repeat(180)}.test`, `${"a".repeat(64)}@${"b".repeat(180)}.test`],
  ])("accepts and lowercases the email %s", (email, expected) => {
    expect(parse(requestCodeSchema, { email, extra: true })).toEqual({ email: expected });
  });

  it.each([
    "",
    " person@example.test",
    "person@example.test ",
    "person@example",
    "person@[127.0.0.1]",
    ".person@example.test",
    "per..son@example.test",
    `${"a".repeat(64)}@${"b".repeat(185)}.test`,
    42,
  ])("rejects the email %o", (email) => {
    expect(parse(requestCodeSchema, { email })).toBeUndefined();
  });

  it.each([
    [
      { email: "a@example.test", code: "1234" },
      { email: "a@example.test", code: "1234" },
    ],
    [
      { email: "a@example.test", code: "123456" },
      { email: "a@example.test", code: "123456" },
    ],
    [
      { email: "A@example.test", code: "9999", name: "  Ada  " },
      { email: "a@example.test", code: "9999", name: "Ada" },
    ],
    [
      { email: "a@example.test", code: "9999", name: "n".repeat(32) },
      { email: "a@example.test", code: "9999", name: "n".repeat(32) },
    ],
  ])("accepts the verification %o", (input, expected) => {
    expect(parse(verifyCodeSchema, input)).toEqual(expected);
  });

  it.each([
    { email: "a@example.test", code: "123" },
    { email: "a@example.test", code: "12345" },
    { email: "a@example.test", code: " 1234" },
    { email: "a@example.test", code: 1234 },
    { email: "a@example.test", code: "1234", name: "   " },
    { email: "a@example.test", code: "1234", name: "n".repeat(33) },
    { email: "a@example.test", code: "1234", name: null },
    { code: "1234" },
  ])("rejects the verification %o", (input) => {
    expect(parse(verifyCodeSchema, input)).toBeUndefined();
  });

  it.each([
    id,
    "123E4567-E89B-42D3-A456-426614174000",
    "00000000-0000-0000-0000-000000000000",
    "ffffffff-ffff-ffff-ffff-ffffffffffff",
  ])("accepts the user ID %s", (userId) => {
    expect(parse(userSchema, { id: userId, name: "Ada", email: "hidden" })).toEqual({
      id: userId,
      name: "Ada",
    });
  });

  it.each([
    "123e4567-e89b-02d3-a456-426614174000",
    "123e4567-e89b-92d3-a456-426614174000",
    "123e4567-e89b-42d3-c456-426614174000",
    "123e4567e89b42d3a456426614174000",
    "user-1",
  ])("rejects the user ID %s", (userId) => {
    expect(parse(userSchema, { id: userId, name: "Ada" })).toBeUndefined();
  });

  it("bounds display names without trimming them", () => {
    expect(parse(userSchema, { id, name: " " })).toEqual({ id, name: " " });
    expect(parse(userSchema, { id, name: "" })).toBeUndefined();
    expect(parse(userSchema, { id, name: "n".repeat(33) })).toBeUndefined();
  });

  it("accepts a signed-out session but not a missing user", () => {
    expect(parse(sessionSchema, { user: null })).toEqual({ user: null });
    expect(parse(sessionSchema, { user: { id, name: "Ada" } })).toEqual({
      user: { id, name: "Ada" },
    });
    expect(parse(sessionSchema, {})).toBeUndefined();
  });

  it("accepts four- and six-digit code instructions only", () => {
    expect(parse(codeInstructionsSchema, { codeLength: 4, message: "Use 9999" })).toEqual({
      codeLength: 4,
      message: "Use 9999",
    });
    expect(parse(codeInstructionsSchema, { codeLength: 6, message: "" })).toEqual({
      codeLength: 6,
      message: "",
    });
    expect(parse(codeInstructionsSchema, { codeLength: 5, message: "" })).toBeUndefined();
    expect(parse(codeInstructionsSchema, { codeLength: "4", message: "" })).toBeUndefined();
  });
});
