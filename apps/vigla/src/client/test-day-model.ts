import {
  limits,
  type EventDraft,
  type Result,
  type TestEntry,
  type TrackKind,
} from "../domain/index.ts";

type Score = 0 | 1 | 2;

/** What the projection knows about one planned test, read at dispatch time. */
export type StepContext = {
  trackId: string;
  kind: TrackKind;
  revision: number;
  rubricSize: number;
  entry: TestEntry | null;
  result: Result | null;
};

export type Stopwatch = { running: boolean; since: number; accumulatedMs: number };

export type Draft = {
  reps: number;
  rubric: (Score | null)[];
  stopwatch: Stopwatch;
  valueText: string;
  /** A skipped test is being recorded after all. */
  recording: boolean;
};

export type Phase =
  | { kind: "step" }
  | { kind: "skip"; reason: string }
  | { kind: "summary" }
  | { kind: "completed" };

export type Model = {
  testDayId: string;
  trackIds: string[];
  index: number;
  drafts: ReadonlyMap<string, Draft>;
  phase: Phase;
  /** One append at a time; its completion moves the flow on. */
  pending: { requestId: number; afterwards: "next" | "stay" | "completed" } | null;
  nextRequestId: number;
  error: string;
};

export type Message =
  | { kind: "go-to"; index: number }
  | { kind: "rep"; delta: 1 | -1 }
  | { kind: "rep-reset" }
  | { kind: "rubric"; criterion: number; score: Score }
  | { kind: "stopwatch-toggle"; now: number }
  | { kind: "stopwatch-reset" }
  | { kind: "value-input"; text: string }
  | { kind: "record-instead" }
  | { kind: "skip-open" }
  | { kind: "skip-reason"; text: string }
  | { kind: "skip-cancel" }
  | { kind: "skip-confirm"; context: StepContext }
  /** `now` stops a running stopwatch and records the time it shows. */
  | { kind: "save"; context: StepContext; resultId: string; now: number }
  | { kind: "review" }
  | { kind: "complete" }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command = { kind: "append"; requestId: number; drafts: EventDraft[] };

export type Transition = { model: Model; commands: Command[] };

export function stopwatchMs(stopwatch: Stopwatch, now: number) {
  return stopwatch.accumulatedMs + (stopwatch.running ? Math.max(0, now - stopwatch.since) : 0);
}

/** Stop the stopwatch and take its time as the result text. */
function stopped(draft: Draft, now: number): Draft {
  const accumulatedMs = stopwatchMs(draft.stopwatch, now);

  return {
    ...draft,
    stopwatch: { running: false, since: 0, accumulatedMs },
    valueText: (accumulatedMs / 1000).toFixed(1),
  };
}

function draftFor(context: StepContext): Draft {
  const result = context.entry?.kind === "result" ? context.result : null;
  const scores = result?.rubricScores;

  return {
    reps: context.kind === "reps" && result ? result.value : 0,
    rubric: Array.from({ length: context.rubricSize }, (_, index): Score | null => {
      const score = scores?.[index];

      return score === 0 || score === 1 || score === 2 ? score : null;
    }),
    stopwatch: { running: false, since: 0, accumulatedMs: 0 },
    valueText: context.kind === "duration" && result ? String(result.value) : "",
    recording: false,
  };
}

export function init(testDayId: string, contexts: readonly StepContext[]): Model {
  const open = contexts.findIndex((context) => !context.entry);

  return {
    testDayId,
    trackIds: contexts.map((context) => context.trackId),
    index: open === -1 ? Math.max(0, contexts.length - 1) : open,
    drafts: new Map(contexts.map((context) => [context.trackId, draftFor(context)])),
    phase: open === -1 && contexts.length ? { kind: "summary" } : { kind: "step" },
    pending: null,
    nextRequestId: 1,
    error: "",
  };
}

/** The value a draft would record, or why it cannot be saved yet. */
export function draftValue(
  kind: TrackKind,
  draft: Draft,
): { ok: true; value: number; rubricScores?: Score[] } | { ok: false; error: string } {
  switch (kind) {
    case "reps":
      return draft.reps > limits.resultValue
        ? { ok: false, error: `Enter at most ${limits.resultValue} reps.` }
        : { ok: true, value: draft.reps };
    case "duration": {
      const text = draft.valueText.trim().replace(",", ".");
      const value = Number(text);

      if (!text || !Number.isFinite(value) || value < 0 || value > limits.seconds)
        return {
          ok: false,
          error: `Enter a result from 0 to ${limits.seconds} seconds or skip with a reason.`,
        };

      return { ok: true, value: Math.round(value * 10) / 10 };
    }

    case "score": {
      const scores = draft.rubric.filter((score): score is Score => score !== null);

      if (scores.length !== draft.rubric.length || !scores.length)
        return { ok: false, error: "Score every criterion or skip with a reason." };

      return {
        ok: true,
        value: scores.reduce<number>((sum, score) => sum + score, 0),
        rubricScores: scores,
      };
    }
  }
}

/** Events for saving one step: record a new result, or correct a changed one. */
export function resultEvents(
  testDayId: string,
  context: StepContext,
  draft: Draft,
  resultId: string,
): { ok: true; drafts: EventDraft[] } | { ok: false; error: string } {
  const checked = draftValue(context.kind, draft);

  if (!checked.ok) return checked;
  const existing = context.entry?.kind === "result" ? context.result : null;

  if (existing && !existing.voided) {
    const sameScores =
      JSON.stringify(existing.rubricScores ?? null) ===
      JSON.stringify(checked.rubricScores ?? null);

    if (existing.value === checked.value && sameScores) return { ok: true, drafts: [] };

    return {
      ok: true,
      drafts: [
        {
          type: "test.result-corrected",
          payload: {
            resultId: existing.id,
            value: checked.value,
            ...(checked.rubricScores ? { rubricScores: checked.rubricScores } : {}),
          },
        },
      ],
    };
  }

  return {
    ok: true,
    drafts: [
      {
        type: "test.result-recorded",
        payload: {
          resultId,
          trackId: context.trackId,
          testDayId,
          value: checked.value,
          protocolRevision: context.revision,
          ...(checked.rubricScores ? { rubricScores: checked.rubricScores } : {}),
        },
      },
    ],
  };
}

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };
  const trackId = model.trackIds[model.index];
  const draft = trackId ? model.drafts.get(trackId) : undefined;

  const edit = (change: (current: Draft) => Draft): Transition => {
    if (!trackId || !draft || model.pending) return unchanged;
    const drafts = new Map(model.drafts);
    drafts.set(trackId, change(draft));

    return { model: { ...model, drafts, error: "" }, commands: [] };
  };

  const append = (
    events: EventDraft[],
    then: "next" | "stay" | "completed",
    phase = model.phase,
    drafts = model.drafts,
  ) => {
    if (!events.length) return advance({ ...model, phase, drafts }, then);

    return {
      model: {
        ...model,
        phase,
        drafts,
        pending: { requestId: model.nextRequestId, afterwards: then },
        nextRequestId: model.nextRequestId + 1,
        error: "",
      },
      commands: [{ kind: "append" as const, requestId: model.nextRequestId, drafts: events }],
    };
  };

  switch (message.kind) {
    case "go-to":
      return model.pending || message.index < 0 || message.index >= model.trackIds.length
        ? unchanged
        : {
            model: { ...model, index: message.index, phase: { kind: "step" }, error: "" },
            commands: [],
          };
    case "rep":
      return edit((current) => ({ ...current, reps: Math.max(0, current.reps + message.delta) }));
    case "rep-reset":
      return edit((current) => ({ ...current, reps: 0 }));
    case "rubric":
      return edit((current) => ({
        ...current,
        rubric: current.rubric.map((score, index) =>
          index === message.criterion ? message.score : score,
        ),
      }));
    case "stopwatch-toggle":
      return edit((current) =>
        current.stopwatch.running
          ? stopped(current, message.now)
          : { ...current, stopwatch: { ...current.stopwatch, running: true, since: message.now } },
      );
    case "stopwatch-reset":
      return edit((current) => ({
        ...current,
        stopwatch: { running: false, since: 0, accumulatedMs: 0 },
        valueText: "",
      }));
    case "value-input":
      return edit((current) => ({ ...current, valueText: message.text }));
    case "record-instead":
      return edit((current) => ({ ...current, recording: true }));
    case "skip-open":
      return model.pending || model.phase.kind !== "step"
        ? unchanged
        : { model: { ...model, phase: { kind: "skip", reason: "" } }, commands: [] };
    case "skip-reason":
      return model.phase.kind === "skip"
        ? { model: { ...model, phase: { kind: "skip", reason: message.text } }, commands: [] }
        : unchanged;
    case "skip-cancel":
      return model.phase.kind === "skip" && !model.pending
        ? { model: { ...model, phase: { kind: "step" } }, commands: [] }
        : unchanged;
    case "skip-confirm": {
      if (model.phase.kind !== "skip" || model.pending || message.context.trackId !== trackId)
        return unchanged;
      const reason = model.phase.reason.trim();

      if (!reason)
        return { model: { ...model, error: "Enter a reason for skipping." }, commands: [] };

      if (reason.length > limits.reason)
        return {
          model: { ...model, error: `Keep the reason to ${limits.reason} characters.` },
          commands: [],
        };

      const drafts = new Map(model.drafts);

      if (draft) drafts.set(trackId, { ...draft, recording: false });

      return append(
        [{ type: "test.goal-skipped", payload: { testDayId: model.testDayId, trackId, reason } }],
        "stay",
        { kind: "step" },
        drafts,
      );
    }

    case "save": {
      if (
        model.phase.kind !== "step" ||
        model.pending ||
        !draft ||
        message.context.trackId !== trackId
      )
        return unchanged;

      // A skipped test moves on unless a result is being recorded instead.
      if (message.context.entry?.kind === "skipped" && !draft.recording)
        return advance(model, "next");

      // Saving while the stopwatch runs stops it and records the time on screen.
      const saved = draft.stopwatch.running ? stopped(draft, message.now) : draft;
      const drafts = new Map(model.drafts);
      drafts.set(trackId, saved);
      const events = resultEvents(model.testDayId, message.context, saved, message.resultId);

      if (!events.ok) return { model: { ...model, drafts, error: events.error }, commands: [] };

      return append(events.drafts, "next", model.phase, drafts);
    }

    case "review":
      return model.phase.kind === "summary" && !model.pending
        ? { model: { ...model, index: 0, phase: { kind: "step" } }, commands: [] }
        : unchanged;
    case "complete":
      return model.phase.kind === "summary" && !model.pending
        ? append(
            [{ type: "test.day-completed", payload: { testDayId: model.testDayId } }],
            "completed",
          )
        : unchanged;
    case "appended":
      return model.pending?.requestId === message.requestId
        ? advance({ ...model, pending: null }, model.pending.afterwards)
        : unchanged;
    case "append-failed":
      return model.pending?.requestId === message.requestId
        ? { model: { ...model, pending: null, error: message.error }, commands: [] }
        : unchanged;
  }
}

function advance(model: Model, then: "next" | "stay" | "completed"): Transition {
  if (then === "completed")
    return { model: { ...model, phase: { kind: "completed" } }, commands: [] };

  if (then === "stay") return { model, commands: [] };

  return {
    model:
      model.index + 1 < model.trackIds.length
        ? { ...model, index: model.index + 1, phase: { kind: "step" } }
        : { ...model, phase: { kind: "summary" } },
    commands: [],
  };
}
