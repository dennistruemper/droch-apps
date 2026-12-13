import { describe, expect, it } from "vitest";
import { formatHlc, type Result } from "../domain/index.ts";
import {
  init,
  isStale,
  parseStoredDrafts,
  storedDrafts,
  update,
  type Model,
  type StepContext,
} from "./test-day-model.ts";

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
    // Once stored, it reads as a typed 20 s, as after a reload: reopening it shows no
    // stopwatch to resume onto the old time.
    expect(saved.model.drafts.get("hang")).toMatchObject({
      source: "manual",
      valueText: "20",
      valueTyped: false,
      stopwatch: { running: false, since: 0, accumulatedMs: 0 },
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
    ).toMatch(/Start the stopwatch, enter the time/);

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
    const model = update(init("day", [steps[2]!]), { kind: "reps-input", text: "12" }).model;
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
    // A confirmed skip moves on; the only test leads to the summary.
    expect(skipped.model.phase).toEqual({ kind: "summary" });
    const back = run(skipped.model, { kind: "go-to", index: 0 }).model;

    const after = { ...steps[2]!, entry: { kind: "skipped" as const, reason: "knee sore" } };
    expect(run(back, { kind: "save", context: after, resultId: "x", now: 0 })).toMatchObject({
      appended: [],
      model: { phase: { kind: "summary" } },
    });
    expect(
      run(
        back,
        { kind: "record-instead" },
        { kind: "rep", delta: 1 },
        { kind: "save", context: after, resultId: "x", now: 0 },
      ).appended,
    ).toMatchObject([{ type: "test.result-recorded", payload: { value: 1 } }]);
  });

  it("keeps a typed time when the stopwatch runs, and starts typing from its reading", () => {
    const hang = run(init("day", steps), { kind: "go-to", index: 1 }).model;

    // The stopwatch runs while the result is typed in: the typed 42 s is recorded.
    const typed = run(
      hang,
      { kind: "stopwatch-toggle", now: 0 },
      { kind: "source", source: "manual", now: 2_900 },
      { kind: "value-input", text: "42" },
      { kind: "save", context: steps[1]!, resultId: "r", now: 3_000 },
    );

    expect(typed.appended).toMatchObject([{ payload: { value: 42 } }]);

    // Switching to a typed time stops the stopwatch and offers its reading to correct.
    const switched = run(
      hang,
      { kind: "stopwatch-toggle", now: 0 },
      { kind: "source", source: "manual", now: 31_240 },
    ).model.drafts.get("hang")!;

    expect(switched).toMatchObject({
      source: "manual",
      valueText: "31.2",
      stopwatch: { running: false, accumulatedMs: 31_240 },
    });

    // A recorded duration opens as a typed time, so reviewing it keeps the value.
    const recorded = context("hang", "duration", {
      entry: { kind: "result", resultId: "r-hang" },
      result: result(55, { id: "r-hang", trackId: "hang" }),
    });

    expect(init("day", [recorded]).drafts.get("hang")).toMatchObject({
      source: "manual",
      valueText: "55",
    });
  });

  it("takes typed reps next to the counter and needs 0 to be entered", () => {
    const push = { ...init("day", [steps[2]!]) };
    const untouched = update(push, { kind: "save", context: steps[2]!, resultId: "r", now: 0 });
    expect(untouched.commands).toEqual([]);
    expect(untouched.model.error).toMatch(/Enter the reps/);

    expect(
      run(
        push,
        { kind: "reps-input", text: "40" },
        { kind: "rep", delta: 1 },
        { kind: "save", context: steps[2]!, resultId: "r", now: 0 },
      ).appended,
    ).toMatchObject([{ payload: { value: 41 } }]);
    expect(
      run(
        push,
        { kind: "reps-input", text: "0" },
        { kind: "save", context: steps[2]!, resultId: "r", now: 0 },
      ).appended,
    ).toMatchObject([{ payload: { value: 0 } }]);
    expect(
      update(update(push, { kind: "reps-input", text: "4.5" }).model, {
        kind: "save",
        context: steps[2]!,
        resultId: "r",
        now: 0,
      }).model.error,
    ).toMatch(/whole reps/);
  });

  it("keeps unsaved attempts on the device, including a running stopwatch", () => {
    const attempt = run(
      init("day", steps),
      { kind: "rubric", criterion: 0, score: 2 },
      { kind: "go-to", index: 1 },
      { kind: "stopwatch-toggle", now: 5_000 },
    ).model;

    const stored = parseStoredDrafts(JSON.parse(JSON.stringify(storedDrafts(attempt, steps))));
    expect(stored?.index).toBe(1);
    // Untouched drafts are not stored.
    expect(Object.keys(stored?.drafts ?? {})).toEqual(["form", "hang"]);

    const restored = init("day", steps, stored);
    expect(restored.index).toBe(1);
    expect(restored.drafts.get("form")!.rubric).toEqual([2, null, null]);
    // The stopwatch runs on from its start time.
    expect(restored.drafts.get("hang")!.stopwatch).toEqual({
      running: true,
      since: 5_000,
      accumulatedMs: 0,
    });

    // Another test day, a recorded result or a malformed value restores nothing.
    expect(init("other", steps, stored).drafts.get("form")!.rubric).toEqual([null, null, null]);

    const recorded = [
      context("form", "score", {
        entry: { kind: "result", resultId: "r1" },
        result: result(5, { rubricScores: [2, 2, 1] }),
      }),
      ...steps.slice(1),
    ];

    // A result recorded since keeps the edit, which then asks before it is saved.
    const asking = init("day", recorded, stored).drafts.get("form")!;
    expect(asking.rubric).toEqual([2, null, null]);
    expect(isStale(asking, recorded[0]!)).toBe(true);
    expect(parseStoredDrafts({ testDayId: "day", index: 0, drafts: { x: { repsText: 1 } } })).toBe(
      null,
    );
  });

  it("offers the current stopwatch reading each time Enter time is chosen, until a time is typed", () => {
    const hang = run(init("day", steps), { kind: "go-to", index: 1 }).model;

    const again = run(
      hang,
      { kind: "stopwatch-toggle", now: 0 },
      { kind: "source", source: "manual", now: 1_400 },
      { kind: "source", source: "stopwatch", now: 1_500 },
      { kind: "stopwatch-toggle", now: 2_000 },
      { kind: "source", source: "manual", now: 3_700 },
    ).model;

    expect(again.drafts.get("hang")).toMatchObject({ valueText: "3.1" });

    const typed = run(
      again,
      { kind: "value-input", text: "2.5" },
      { kind: "source", source: "stopwatch", now: 4_000 },
      { kind: "stopwatch-toggle", now: 4_000 },
      { kind: "source", source: "manual", now: 9_000 },
    ).model;

    expect(typed.drafts.get("hang")).toMatchObject({ valueText: "2.5", valueTyped: true });
  });

  it("returns to the summary after saving or cancelling a test opened there", () => {
    const done = steps.map((step, index) =>
      context(step.trackId, step.kind, {
        entry: { kind: "result", resultId: `r${index}` },
        result: result(step.kind === "score" ? 4 : 30, {
          id: `r${index}`,
          trackId: step.trackId,
          ...(step.kind === "score" ? { rubricScores: [2, 2, 0] } : {}),
        }),
      }),
    );

    const summary = init("day", done);
    expect(summary.phase).toEqual({ kind: "summary" });

    // Correcting the first test goes back to the summary, not on to the second test.
    const opened = run(summary, { kind: "go-to", index: 0 }).model;
    expect(opened.returnTo).toBe("summary");

    const corrected = run(
      opened,
      { kind: "rubric", criterion: 2, score: 1 },
      { kind: "save", context: done[0]!, resultId: "x", now: 0 },
    );

    expect(corrected.appended).toMatchObject([
      { type: "test.result-corrected", payload: { resultId: "r0", rubricScores: [2, 2, 1] } },
    ]);
    expect(corrected.model).toMatchObject({ phase: { kind: "summary" }, returnTo: null });

    // Cancel drops the change and saves nothing.
    const cancelled = run(
      opened,
      { kind: "rubric", criterion: 1, score: 0 },
      { kind: "back-to-summary", context: done[0]! },
    );

    expect(cancelled.appended).toEqual([]);
    expect(cancelled.model.phase).toEqual({ kind: "summary" });
    expect(cancelled.model.drafts.get("form")!.rubric).toEqual([2, 2, 0]);

    // Review from the summary still walks through every test.
    const reviewing = run(
      summary,
      { kind: "review" },
      { kind: "save", context: done[0]!, resultId: "x", now: 0 },
    );

    expect(reviewing.model).toMatchObject({ index: 1, phase: { kind: "step" } });
  });

  it("keeps an edit of a recorded test across a reload while its result is unchanged", () => {
    const recorded = context("form", "score", {
      entry: { kind: "result", resultId: "r1" },
      result: result(4, { id: "r1", trackId: "form", rubricScores: [2, 2, 0] }),
    });

    const done = [
      recorded,
      ...steps
        .slice(1)
        .map((step) => ({ ...step, entry: { kind: "skipped" as const, reason: "ill" } })),
    ];

    const editing = run(
      init("day", done),
      { kind: "go-to", index: 0 },
      { kind: "rubric", criterion: 1, score: 0 },
    ).model;

    const stored = parseStoredDrafts(JSON.parse(JSON.stringify(storedDrafts(editing, done))));
    const restored = init("day", done, stored);

    // The test opened from the summary comes back with the edit, still returning there.
    expect(restored).toMatchObject({ index: 0, phase: { kind: "step" }, returnTo: "summary" });
    expect(restored.drafts.get("form")!.rubric).toEqual([2, 0, 0]);

    // A result corrected since (another device, a sync) keeps the edit, which then
    // needs Keep mine or Take theirs before Save.
    const changed = [
      {
        ...recorded,
        result: result(5, {
          id: "r1",
          trackId: "form",
          rubricScores: [2, 2, 1],
          at: formatHlc(9, 0, "tablet01"),
        }),
      },
      ...done.slice(1),
    ];

    const reloaded = init("day", changed, stored);
    expect(reloaded.drafts.get("form")!.rubric).toEqual([2, 0, 0]);
    expect(isStale(reloaded.drafts.get("form")!, changed[0]!)).toBe(true);
    expect(
      update(reloaded, { kind: "take-theirs", context: changed[0]! }).model.drafts.get("form")!
        .rubric,
    ).toEqual([2, 2, 1]);
  });

  it("never lets an untouched review undo a correction synced meanwhile", () => {
    const recorded = context("push", "reps", {
      entry: { kind: "result", resultId: "r-push" },
      result: result(30),
    });

    const reviewing = init("day", [steps[0]!, steps[1]!, recorded], null, "push");
    expect(reviewing.drafts.get("push")!.repsText).toBe("30");

    // Another device corrected the result to 35 before Save.
    const corrected = { ...recorded, result: result(35, { at: formatHlc(9, 0, "tablet01") }) };

    const saved = run(reviewing, {
      kind: "save",
      context: corrected,
      resultId: "unused",
      now: 0,
    });

    expect(saved.appended).toEqual([]);

    // A refresh shows the corrected value in the untouched form.
    const refreshed = update(reviewing, {
      kind: "refresh",
      contexts: [steps[0]!, steps[1]!, corrected],
    }).model;

    expect(refreshed.drafts.get("push")).toMatchObject({ repsText: "35", edited: false });
  });

  it("lets the next edit of a result saved here correct it, not ask about it", () => {
    const recorded = context("push", "reps", {
      entry: { kind: "result", resultId: "r-push" },
      result: result(30),
    });

    const editing = update(init("day", [steps[0]!, steps[1]!, recorded], null, "push"), {
      kind: "reps-input",
      text: "31",
    }).model;

    const save = update(editing, { kind: "save", context: recorded, resultId: "x", now: 0 });
    const [command] = save.commands;

    // The write lands and the log refreshes the screen before the append completes.
    const stored = { ...recorded, result: result(31, { at: formatHlc(2, 0, "phone001") }) };
    const contexts = [steps[0]!, steps[1]!, stored];
    const refreshed = update(save.model, { kind: "refresh", contexts }).model;

    const appended = update(refreshed, { kind: "appended", requestId: command!.requestId }).model;
    expect(appended.drafts.get("push")).toMatchObject({ repsText: "31", edited: false });

    // Reopened from the summary and changed again: a plain correction.
    const again = run(
      appended,
      { kind: "go-to", index: 2 },
      { kind: "reps-input", text: "32" },
      { kind: "save", context: stored, resultId: "y", now: 0 },
    );

    expect(again.model.error).toBe("");

    expect(again.appended).toEqual([
      { type: "test.result-corrected", payload: { resultId: "r-push", value: 32 } },
    ]);
  });

  it("asks for Keep mine or Take theirs before saving an edit over a changed result", () => {
    const recorded = context("push", "reps", {
      entry: { kind: "result", resultId: "r-push" },
      result: result(30),
    });

    const editing = update(init("day", [steps[0]!, steps[1]!, recorded], null, "push"), {
      kind: "reps-input",
      text: "31",
    }).model;

    const corrected = { ...recorded, result: result(35, { at: formatHlc(9, 0, "tablet01") }) };
    const contexts = [steps[0]!, steps[1]!, corrected];

    // The refresh keeps the typed value and its original version.
    const refreshed = update(editing, { kind: "refresh", contexts }).model;
    expect(refreshed.drafts.get("push")).toMatchObject({ repsText: "31", edited: true });

    // A stored copy keeps the version the edit started from, not the new one.
    expect(storedDrafts(refreshed, contexts).drafts.push?.basedOn).toBe(
      formatHlc(1, 0, "phone001"),
    );

    const blocked = update(refreshed, { kind: "save", context: corrected, resultId: "x", now: 0 });
    expect(blocked.commands).toEqual([]);
    expect(blocked.model.error).toMatch(/changed on another device/);

    // Keep mine: the edit now corrects the new version.
    const kept = run(
      blocked.model,
      { kind: "keep-mine", context: corrected },
      { kind: "save", context: corrected, resultId: "x", now: 0 },
    );

    expect(kept.appended).toEqual([
      { type: "test.result-corrected", payload: { resultId: "r-push", value: 31 } },
    ]);

    // Take theirs: the form shows their value and saving changes nothing.
    const taken = run(
      blocked.model,
      { kind: "take-theirs", context: corrected },
      { kind: "save", context: corrected, resultId: "x", now: 0 },
    );

    expect(taken.appended).toEqual([]);
  });

  it("opens a given test of a completed day to enter a refused result again", () => {
    const completed = [
      context("form", "score", { entry: { kind: "skipped", reason: "ill" } }),
      // Its result was refused by the server, so the day has no entry for it.
      context("hang", "duration"),
      context("push", "reps", {
        entry: { kind: "result", resultId: "r-push" },
        result: result(30),
      }),
    ];

    const model = init("day", completed, null, "hang");
    expect(model).toMatchObject({ index: 1, phase: { kind: "step" }, returnTo: "summary" });

    const entered = run(
      model,
      { kind: "source", source: "manual", now: 0 },
      { kind: "value-input", text: "41.5" },
      { kind: "save", context: completed[1]!, resultId: "again", now: 0 },
    );

    expect(entered.appended).toMatchObject([
      {
        type: "test.result-recorded",
        payload: { resultId: "again", trackId: "hang", value: 41.5 },
      },
    ]);
    expect(entered.model.phase).toEqual({ kind: "summary" });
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
