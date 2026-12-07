import { describe, expect, it } from "vitest";
import { formatHlc, type Result } from "../domain/index.ts";
import { init, update, type Model, type StepContext } from "./test-day-model.ts";

const context = (
  trackId: string,
  kind: StepContext["kind"],
  extra: Partial<StepContext> = {},
): StepContext => ({
  trackId,
  kind,
  revision: 2,
  rubricSize: kind === "score" ? 3 : 0,
  entry: null,
  result: null,
  ...extra,
});

const steps = [context("form", "score"), context("hang", "duration"), context("push", "reps")];

const result = (value: number, extra: Partial<Result> = {}): Result => ({
  id: "r-push",
  trackId: "push",
  testDayId: "day",
  value,
  attempts: null,
  rubricScores: null,
  notes: null,
  at: formatHlc(1, 0, "phone001"),
  protocolRevision: 2,
  date: "2026-12-06",
  history: [],
  voided: null,
  ...extra,
});

/** Dispatch and acknowledge appends like the adapter does. */
function run(model: Model, ...messages: Parameters<typeof update>[1][]) {
  const appended: unknown[] = [];

  for (const message of messages) {
    const next = update(model, message);
    model = next.model;

    for (const command of next.commands) {
      appended.push(...command.drafts);
      model = update(model, { kind: "appended", requestId: command.requestId }).model;
    }
  }

  return { model, appended };
}

describe("test day flow", () => {
  it("stops a running stopwatch on save and records the time on screen", () => {
    const model = run(init("day", steps), { kind: "go-to", index: 1 }).model;

    // Started, stopped at 12.3 s, resumed, then saved mid-hold at 20 s in total.
    const saved = run(
      model,
      { kind: "stopwatch-toggle", now: 1000 },
      { kind: "stopwatch-toggle", now: 13_300 },
      { kind: "stopwatch-toggle", now: 50_000 },
      { kind: "save", context: steps[1]!, resultId: "r", now: 57_700 },
    );

    expect(saved.appended).toMatchObject([{ payload: { value: 20 } }]);
    expect(saved.model.drafts.get("hang")!.stopwatch).toEqual({
      running: false,
      since: 0,
      accumulatedMs: 20_000,
    });

    // Never stopped: Save records the running time instead of asking for a result.
    const running = run(
      model,
      { kind: "stopwatch-toggle", now: 0 },
      { kind: "save", context: steps[1]!, resultId: "r", now: 9_940 },
    );

    expect(running.appended).toMatchObject([{ payload: { value: 9.9 } }]);
  });

  it("resumes at the first open test and shows the summary when all are done", () => {
    expect(init("day", steps).index).toBe(0);

    const resumed = init("day", [
      context("form", "score", { entry: { kind: "skipped", reason: "ill" } }),
      ...steps.slice(1),
    ]);

    expect(resumed.index).toBe(1);
    expect(
      init("day", [
        context("push", "reps", { entry: { kind: "result", resultId: "r" }, result: result(9) }),
      ]).phase,
    ).toEqual({ kind: "summary" });
  });

  it("records each kind with its protocol revision and refuses incomplete inputs", () => {
    let model = init("day", steps);
    const incomplete = update(model, { kind: "save", context: steps[0]!, resultId: "r1", now: 0 });
    expect(incomplete.commands).toEqual([]);
    expect(incomplete.model.error).toMatch(/criterion/);

    const scored = run(
      model,
      { kind: "rubric", criterion: 0, score: 2 },
      { kind: "rubric", criterion: 1, score: 1 },
      { kind: "rubric", criterion: 2, score: 0 },
      { kind: "save", context: steps[0]!, resultId: "r1", now: 0 },
    );

    model = scored.model;
    expect(model.index).toBe(1);
    expect(scored.appended).toEqual([
      {
        type: "test.result-recorded",
        payload: {
          resultId: "r1",
          trackId: "form",
          testDayId: "day",
          value: 3,
          protocolRevision: 2,
          rubricScores: [2, 1, 0],
        },
      },
    ]);

    expect(
      update(model, { kind: "save", context: steps[1]!, resultId: "r2", now: 0 }).model.error,
    ).toMatch(/seconds/);

    const timed = run(
      model,
      { kind: "stopwatch-toggle", now: 1000 },
      { kind: "stopwatch-toggle", now: 43_460 },
      { kind: "save", context: steps[1]!, resultId: "r2", now: 0 },
    );

    expect(timed.appended).toMatchObject([{ payload: { value: 42.5 } }]);

    const counted = run(
      timed.model,
      { kind: "rep", delta: 1 },
      { kind: "rep", delta: 1 },
      { kind: "rep", delta: -1 },
      { kind: "rep", delta: 1 },
      { kind: "save", context: steps[2]!, resultId: "r3", now: 0 },
    );

    expect(counted.appended).toMatchObject([{ payload: { value: 2, trackId: "push" } }]);
    expect(counted.model.phase).toEqual({ kind: "summary" });
  });

  it("ignores repeated saves while an append is pending and stale completions", () => {
    const model = init("day", [steps[2]!]);
    const first = update(model, { kind: "save", context: steps[2]!, resultId: "r", now: 0 });
    expect(first.commands).toHaveLength(1);
    expect(
      update(first.model, { kind: "save", context: steps[2]!, resultId: "r-again", now: 0 })
        .commands,
    ).toEqual([]);
    expect(update(first.model, { kind: "rep", delta: 1 }).model).toBe(first.model);
    expect(update(first.model, { kind: "appended", requestId: 99 }).model).toBe(first.model);

    const failed = update(first.model, {
      kind: "append-failed",
      requestId: 1,
      error: "Storage full",
    });

    expect(failed.model).toMatchObject({ index: 0, pending: null, error: "Storage full" });
  });

  it("corrects a changed result when reviewing and leaves an unchanged one alone", () => {
    const existing = context("push", "reps", {
      entry: { kind: "result", resultId: "r-push" },
      result: result(30),
    });

    const model = { ...init("day", [existing]), phase: { kind: "step" as const } };

    expect(
      run(model, { kind: "save", context: existing, resultId: "new", now: 0 }).appended,
    ).toEqual([]);
    expect(
      run(
        model,
        { kind: "rep", delta: 1 },
        { kind: "save", context: existing, resultId: "new", now: 0 },
      ).appended,
    ).toEqual([{ type: "test.result-corrected", payload: { resultId: "r-push", value: 31 } }]);
  });

  it("skips only with a reason and can record a result instead later", () => {
    const model = init("day", [steps[2]!]);
    const empty = run(model, { kind: "skip-open" }, { kind: "skip-confirm", context: steps[2]! });
    expect(empty.appended).toEqual([]);
    expect(empty.model.error).toMatch(/reason/);

    const skipped = run(
      model,
      { kind: "skip-open" },
      { kind: "skip-reason", text: "  knee sore " },
      { kind: "skip-confirm", context: steps[2]! },
    );

    expect(skipped.appended).toEqual([
      {
        type: "test.goal-skipped",
        payload: { testDayId: "day", trackId: "push", reason: "knee sore" },
      },
    ]);
    expect(skipped.model).toMatchObject({ index: 0, phase: { kind: "step" } });

    const after = { ...steps[2]!, entry: { kind: "skipped" as const, reason: "knee sore" } };
    expect(
      run(skipped.model, { kind: "save", context: after, resultId: "x", now: 0 }),
    ).toMatchObject({
      appended: [],
      model: { phase: { kind: "summary" } },
    });
    expect(
      run(
        skipped.model,
        { kind: "record-instead" },
        { kind: "rep", delta: 1 },
        { kind: "save", context: after, resultId: "x", now: 0 },
      ).appended,
    ).toMatchObject([{ type: "test.result-recorded", payload: { value: 1 } }]);
  });

  it("completes the test day from the summary", () => {
    const summary = { ...init("day", steps), phase: { kind: "summary" as const } };
    const done = run(summary, { kind: "complete" });
    expect(done.appended).toEqual([{ type: "test.day-completed", payload: { testDayId: "day" } }]);
    expect(done.model.phase).toEqual({ kind: "completed" });
    expect(run(summary, { kind: "review" }).model).toMatchObject({
      index: 0,
      phase: { kind: "step" },
    });
  });
});
