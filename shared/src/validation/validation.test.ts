import { describe, expect, it } from "vitest";
import * as v from "valibot";
import { emailAddressSchema, errorMessage, integerBetween, uuidSchema, validate } from "./index.ts";

/** Valibot's built-in texts, such as "Invalid length: Expected >=1 but received 0". */
const valibotDefault = /Invalid \w+:|Expected|[Rr]eceived/u;

const schema = v.object({
  name: v.pipe(v.string(), v.minLength(1, "Enter a name.")),
  count: integerBetween(1, 9, "Choose 1 to 9."),
  tag: v.pipe(v.string(), v.maxLength(3)),
});

describe("user-facing validation", () => {
  it.each([
    ["a custom message", { name: "", count: 1, tag: "" }, "Enter a name."],
    ["the helper's message for a fraction", { name: "A", count: 1.5, tag: "" }, "Choose 1 to 9."],
    ["the helper's message for NaN", { name: "A", count: Number.NaN, tag: "" }, "Choose 1 to 9."],
    ["the helper's message for a string", { name: "A", count: "2", tag: "" }, "Choose 1 to 9."],
    ["the fallback for a check without one", { name: "A", count: 1, tag: "long" }, "Check it."],
    ["the fallback for a missing key", { name: "A", count: 1 }, "Check it."],
    ["the fallback for a wrong type", null, "Check it."],
  ])("reports %s", (_case, input, message) => {
    const result = validate(schema, input, "Check it.");

    expect(result).toEqual({ success: false, message });
    expect(message).not.toMatch(valibotDefault);
  });

  it.each([
    [uuidSchema, "c1"],
    [emailAddressSchema, "a@b"],
  ])("lets the shared format checks report the fallback", (format, input) => {
    expect(validate(format, input, "Check it.")).toEqual({ success: false, message: "Check it." });
  });

  it("returns the parsed output", () => {
    expect(validate(schema, { name: "A", count: 9, tag: "x" }, "Check it.")).toEqual({
      success: true,
      output: { name: "A", count: 9, tag: "x" },
    });
  });

  it("keeps thrown messages but never shows a ValiError's default text", () => {
    let thrown: unknown;

    try {
      v.parse(schema, null);
    } catch (error) {
      thrown = error;
    }

    expect(v.isValiError(thrown) && thrown.message).toMatch(valibotDefault);
    expect(errorMessage(thrown, "Try again.")).toBe("Try again.");
    expect(errorMessage(new Error("Offline"), "Try again.")).toBe("Offline");
    expect(errorMessage("oops", "Try again.")).toBe("Try again.");
  });
});
