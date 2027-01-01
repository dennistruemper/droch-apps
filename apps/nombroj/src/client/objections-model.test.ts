import { expect, it } from "vitest";
import { update, type Model } from "./objections-model.ts";

const objection = { email: "ann@example.test", objects: true };

it("sends one objection at a time and allows another after a failure", () => {
  const first = update({ kind: "idle" }, { kind: "submit", objection });

  expect(first).toEqual({ model: { kind: "saving" }, save: objection });
  expect(update(first.model, { kind: "submit", objection }).save).toBeUndefined();

  const failed: Model = { kind: "failed", message: "No account has this email address." };

  expect(update(first.model, failed).model).toEqual(failed);
  expect(update(failed, { kind: "submit", objection }).save).toEqual(objection);
});
