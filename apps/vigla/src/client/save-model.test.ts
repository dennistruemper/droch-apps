import { describe, expect, it } from "vitest";
import { InvalidEventError, type EventDraft } from "../domain/index.ts";
import { appendErrorText, init, update, type Model } from "./save-model.ts";

const start: EventDraft = {
  type: "test.day-started",
  payload: { testDayId: "day", plannedTrackIds: [] },
};

const valid = { ok: true as const, value: [start] };

describe("save action", () => {
  it("appends once for a double tap and finishes after the append", () => {
    const first = update(init<"start">(), { kind: "submit", action: "start", checked: valid });
    expect(first.commands).toEqual([{ kind: "append", requestId: 1, drafts: [start] }]);

    const second = update(first.model, { kind: "submit", action: "start", checked: valid });
    expect(second).toEqual({ model: first.model, commands: [] });

    const saved = update(second.model, { kind: "saved", requestId: 1 });
    expect(saved.commands).toEqual([{ kind: "done", action: "start" }]);
    expect(saved.model.pending).toBeNull();
  });

  it("ignores stale completions and reports a failure so the user can try again", () => {
    let model: Model<"retire" | "void"> = update<"retire" | "void">(init(), {
      kind: "submit",
      action: "retire",
      checked: valid,
    }).model;

    expect(update(model, { kind: "saved", requestId: 7 }).model).toBe(model);

    const failed = update(model, { kind: "failed", requestId: 1, error: "Disk full" });
    expect(failed.commands).toEqual([{ kind: "report", error: "Disk full" }]);
    model = failed.model;

    const retried = update(model, { kind: "submit", action: "void", checked: valid });
    expect(retried.commands).toEqual([{ kind: "append", requestId: 2, drafts: [start] }]);
    expect(update(retried.model, { kind: "saved", requestId: 1 }).commands).toEqual([]);
  });

  it("shows invalid input inline without appending and finishes at once without changes", () => {
    const invalid = update(init<"save">(), {
      kind: "submit",
      action: "save",
      checked: { ok: false, error: "Enter a target." },
    });

    expect(invalid).toEqual({
      model: { pending: null, nextRequestId: 1, error: "Enter a target." },
      commands: [],
    });

    const unchanged = update(invalid.model, {
      kind: "submit",
      action: "save",
      checked: { ok: true, value: [] },
    });

    expect(unchanged.commands).toEqual([{ kind: "done", action: "save" }]);
    expect(unchanged.model.error).toBe("");
  });

  it("names an invalid event as a bug rather than a storage problem", () => {
    expect(appendErrorText(new InvalidEventError("goal.set", "payload invalid"))).toMatch(/bug/);
    expect(appendErrorText(new DOMException("Quota", "QuotaExceededError"))).toMatch(/Try again/);
  });
});
