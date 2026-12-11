import { z } from "zod";
import {
  idleStopwatch,
  secondsOf,
  stopStopwatch,
  stopwatchSchema,
  toggleStopwatch,
  type Stopwatch,
} from "./stopwatch.ts";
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

export { stopwatchMs, type Stopwatch } from "./stopwatch.ts";

/** Where a duration result comes from; a typed time never gives way to the stopwatch. */
export type Source = "stopwatch" | "manual";

export type Draft = {
  /** Counted or typed reps; empty until entered, so 0 reps must be explicit. */
  repsText: string;
  rubric: (Score | null)[];
  stopwatch: Stopwatch;
  source: Source;
  /** The typed time in seconds, used when `source` is "manual". */
  valueText: string;
  /**
   * The time was typed. Until then, switching to Enter time offers the stopwatch's
   * current reading again.
   */
  valueTyped: boolean;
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
  /**
   * A test opened from the summary (or from a refused change) returns there after
   * Save or Cancel instead of moving on to the next test.
   */
  returnTo: "summary" | null;
  drafts: ReadonlyMap<string, Draft>;
  phase: Phase;
  /** One append at a time; its completion moves the flow on. */
  pending: {
    requestId: number;
    afterwards: "next" | "completed";
    /** The step's draft once its result is stored: the recorded value as typed input. */
    saved: { trackId: string; draft: Draft } | null;
  } | null;
  nextRequestId: number;
  error: string;
};

export type Message =
  | { kind: "go-to"; index: number }
  | { kind: "rep"; delta: 1 | -1 }
  | { kind: "rep-reset" }
  | { kind: "reps-input"; text: string }
  | { kind: "rubric"; criterion: number; score: Score }
  | { kind: "stopwatch-toggle"; now: number }
  | { kind: "stopwatch-reset" }
  /** `now` stops a running stopwatch when switching to a typed time. */
  | { kind: "source"; source: Source; now: number }
  | { kind: "value-input"; text: string }
  | { kind: "record-instead" }
  | { kind: "skip-open" }
  | { kind: "skip-reason"; text: string }
  | { kind: "skip-cancel" }
  | { kind: "skip-confirm"; context: StepContext }
  /** `now` stops a running stopwatch and records the time it shows. */
  | { kind: "save"; context: StepContext; resultId: string; now: number }
  | { kind: "review" }
  /** Back to the summary from a test opened there, without saving. */
  | { kind: "back-to-summary"; context: StepContext }
  | { kind: "complete" }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command = { kind: "append"; requestId: number; drafts: EventDraft[] };

export type Transition = { model: Model; commands: Command[] };

/** Stop the stopwatch, keeping the time it shows. */
function stopped(draft: Draft, now: number): Draft {
  return { ...draft, stopwatch: stopStopwatch(draft.stopwatch, now) };
}

/** The recorded result of a step, if any. */
const recordedResult = (context: StepContext) =>
  context.entry?.kind === "result" ? context.result : null;

/**
 * A draft showing a recorded value: a duration reopens as a typed time, so it reads
 * the same before and after a reload and the stopwatch never adds to the old time.
 */
function recordedDraft(
  kind: TrackKind,
  rubricSize: number,
  recorded: { value: number; rubricScores?: readonly number[] | null } | null,
): Draft {
  const scores = recorded?.rubricScores;
  const duration = kind === "duration" && recorded;

  return {
    repsText: kind === "reps" && recorded ? String(recorded.value) : "",
    rubric: Array.from({ length: rubricSize }, (_, index): Score | null => {
      const score = scores?.[index];

      return score === 0 || score === 1 || score === 2 ? score : null;
    }),
    stopwatch: idleStopwatch,
    source: duration ? "manual" : "stopwatch",
    valueText: duration ? String(recorded.value) : "",
    valueTyped: false,
    recording: false,
  };
}

/** A fresh draft, or one showing the result already recorded for review. */
const draftFor = (context: StepContext): Draft =>
  recordedDraft(context.kind, context.rubricSize, recordedResult(context));

/**
 * Unsaved attempts kept on the device, so a reload or app switch does not lose them.
 * A draft for a recorded result names the result version it changes (`basedOn`); it
 * is restored only while that version is still the latest.
 */
export type StoredDrafts = {
  testDayId: string;
  index: number;
  returnTo: "summary" | null;
  drafts: Record<string, Draft & { basedOn: string | null }>;
};

const scoreSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

const storedDraftsSchema = z.object({
  testDayId: z.string().min(1),
  index: z.number().int().min(0),
  drafts: z.record(
    z.string(),
    z.object({
      repsText: z.string().max(40),
      rubric: z.array(scoreSchema.nullable()).max(limits.rubricCriteria),
      stopwatch: stopwatchSchema,
      source: z.enum(["stopwatch", "manual"]),
      valueText: z.string().max(40),
      // Drafts stored before the field existed: a time there was typed.
      valueTyped: z.boolean().optional(),
      recording: z.boolean(),
      basedOn: z.string().max(200).nullable().default(null),
    }),
  ),
  returnTo: z.literal("summary").nullable().default(null),
});

/** Validate what the device stored; anything else is ignored. */
export function parseStoredDrafts(value: unknown): StoredDrafts | null {
  const parsed = storedDraftsSchema.safeParse(value);

  if (!parsed.success) return null;

  return {
    ...parsed.data,
    drafts: Object.fromEntries(
      Object.entries(parsed.data.drafts).map(([trackId, draft]) => [
        trackId,
        { ...draft, valueTyped: draft.valueTyped ?? !!draft.valueText.trim() },
      ]),
    ),
  };
}

/**
 * What to keep on the device: the current test, whether it returns to the summary, and
 * every draft that differs from a fresh one or from its recorded result.
 */
export function storedDrafts(model: Model, contexts: readonly StepContext[]): StoredDrafts {
  const drafts: StoredDrafts["drafts"] = {};

  for (const context of contexts) {
    const draft = model.drafts.get(context.trackId);

    if (draft && JSON.stringify(draft) !== JSON.stringify(draftFor(context)))
      drafts[context.trackId] = { ...draft, basedOn: recordedResult(context)?.at ?? null };
  }

  return {
    testDayId: model.testDayId,
    index: model.index,
    returnTo: model.phase.kind === "step" ? model.returnTo : null,
    drafts,
  };
}

/**
 * The flow for a test day. `openTrackId` opens that test, returning to the summary
 * afterwards (re-entering a refused result, also on a completed day); otherwise the
 * stored test, the first open one, or the summary when every test is done.
 */
export function init(
  testDayId: string,
  contexts: readonly StepContext[],
  stored: StoredDrafts | null = null,
  openTrackId: string | null = null,
): Model {
  const open = contexts.findIndex((context) => !context.entry);
  const restore = stored?.testDayId === testDayId ? stored : null;

  const target = openTrackId
    ? contexts.findIndex((context) => context.trackId === openTrackId)
    : -1;

  const restored = (context: StepContext): Draft | null => {
    const stored = restore?.drafts[context.trackId];

    // A draft for a result that changed since (synced, or saved elsewhere) is dropped.
    if (
      !stored ||
      stored.rubric.length !== context.rubricSize ||
      stored.basedOn !== (recordedResult(context)?.at ?? null)
    )
      return null;
    const { basedOn: _basedOn, ...draft } = stored;

    return draft;
  };

  const restoredIndex = restore && restore.index < contexts.length ? restore.index : null;

  const place: Pick<Model, "index" | "phase" | "returnTo"> =
    target !== -1
      ? { index: target, phase: { kind: "step" }, returnTo: "summary" }
      : restoredIndex !== null && restore?.returnTo === "summary"
        ? { index: restoredIndex, phase: { kind: "step" }, returnTo: "summary" }
        : open === -1
          ? {
              index: Math.max(0, contexts.length - 1),
              phase: contexts.length ? { kind: "summary" } : { kind: "step" },
              returnTo: null,
            }
          : { index: restoredIndex ?? open, phase: { kind: "step" }, returnTo: null };

  return {
    testDayId,
    trackIds: contexts.map((context) => context.trackId),
    ...place,
    drafts: new Map(
      contexts.map((context) => [context.trackId, restored(context) ?? draftFor(context)]),
    ),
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
    case "reps": {
      const text = draft.repsText.trim();
      const value = Number(text);

      if (!text) return { ok: false, error: "Enter the reps or skip with a reason." };

      if (!/^\d+$/.test(text) || value > limits.resultValue)
        return { ok: false, error: `Enter whole reps from 0 to ${limits.resultValue}.` };

      return { ok: true, value };
    }

    case "duration": {
      if (draft.source === "stopwatch") {
        const value = secondsOf(draft.stopwatch.accumulatedMs);

        if (!value)
          return {
            ok: false,
            error: "Start the stopwatch, enter the time, or skip with a reason.",
          };

        return value > limits.seconds
          ? { ok: false, error: `The stopwatch is past ${limits.seconds} seconds. Enter the time.` }
          : { ok: true, value };
      }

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
):
  | {
      ok: true;
      drafts: EventDraft[];
      /** The value the step records, also when it is unchanged. */
      recorded: { value: number; rubricScores: Score[] | null };
    }
  | { ok: false; error: string } {
  const checked = draftValue(context.kind, draft);

  if (!checked.ok) return checked;
  const recorded = { value: checked.value, rubricScores: checked.rubricScores ?? null };
  const existing = context.entry?.kind === "result" ? context.result : null;

  if (existing && !existing.voided) {
    const sameScores =
      JSON.stringify(existing.rubricScores ?? null) ===
      JSON.stringify(checked.rubricScores ?? null);

    if (existing.value === checked.value && sameScores) return { ok: true, drafts: [], recorded };

    return {
      ok: true,
      recorded,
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
    recorded,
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
    then: "next" | "completed",
    phase = model.phase,
    drafts = model.drafts,
    saved: { trackId: string; draft: Draft } | null = null,
  ) => {
    if (!events.length) return advance({ ...model, phase, drafts: withSaved(drafts, saved) }, then);

    return {
      model: {
        ...model,
        phase,
        drafts,
        pending: { requestId: model.nextRequestId, afterwards: then, saved },
        nextRequestId: model.nextRequestId + 1,
        error: "",
      },
      commands: [{ kind: "append" as const, requestId: model.nextRequestId, drafts: events }],
    };
  };

  switch (message.kind) {
    case "go-to":
      // A test opened from the summary returns there.
      return model.pending || message.index < 0 || message.index >= model.trackIds.length
        ? unchanged
        : {
            model: {
              ...model,
              index: message.index,
              phase: { kind: "step" },
              returnTo: model.phase.kind === "summary" ? "summary" : model.returnTo,
              error: "",
            },
            commands: [],
          };
    case "rep":
      return edit((current) => {
        const counted = Number(current.repsText.trim());
        const base = Number.isInteger(counted) && counted >= 0 ? counted : 0;

        return { ...current, repsText: String(Math.max(0, base + message.delta)) };
      });
    case "rep-reset":
      return edit((current) => ({ ...current, repsText: "" }));
    case "reps-input":
      return edit((current) => ({ ...current, repsText: message.text }));
    case "rubric":
      return edit((current) => ({
        ...current,
        rubric: current.rubric.map((score, index) =>
          index === message.criterion ? message.score : score,
        ),
      }));
    case "stopwatch-toggle":
      return edit((current) => ({
        ...current,
        stopwatch: toggleStopwatch(current.stopwatch, message.now),
      }));
    case "stopwatch-reset":
      return edit((current) => ({ ...current, stopwatch: idleStopwatch }));
    case "source":
      return edit((current) => {
        if (current.source === message.source) return current;

        if (message.source === "stopwatch") return { ...current, source: "stopwatch" };
        // A typed time starts from the stopwatch's current reading, which stops,
        // until the user types a time of their own.
        const stop = stopped(current, message.now);
        const ms = stop.stopwatch.accumulatedMs;

        return {
          ...stop,
          source: "manual",
          valueText: current.valueTyped || !ms ? current.valueText : String(secondsOf(ms)),
        };
      });
    case "value-input":
      return edit((current) => ({
        ...current,
        valueText: message.text,
        valueTyped: !!message.text.trim(),
      }));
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
        "next",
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

      // Saving while the stopwatch runs stops it; it is recorded only as the source.
      const saved = draft.stopwatch.running ? stopped(draft, message.now) : draft;
      const drafts = new Map(model.drafts);
      drafts.set(trackId, saved);
      const events = resultEvents(model.testDayId, message.context, saved, message.resultId);

      if (!events.ok) return { model: { ...model, drafts, error: events.error }, commands: [] };

      // Once stored, the step shows the recorded value as typed input.
      return append(events.drafts, "next", model.phase, drafts, {
        trackId,
        draft: recordedDraft(message.context.kind, message.context.rubricSize, events.recorded),
      });
    }

    case "back-to-summary": {
      if (
        model.phase.kind !== "step" ||
        model.returnTo !== "summary" ||
        model.pending ||
        message.context.trackId !== trackId
      )
        return unchanged;
      // Cancel: what was changed on this test is dropped.
      const drafts = new Map(model.drafts);
      drafts.set(trackId, draftFor(message.context));

      return {
        model: { ...model, drafts, phase: { kind: "summary" }, returnTo: null, error: "" },
        commands: [],
      };
    }

    case "review":
      return model.phase.kind === "summary" && !model.pending
        ? { model: { ...model, index: 0, phase: { kind: "step" }, returnTo: null }, commands: [] }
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
        ? advance(
            { ...model, pending: null, drafts: withSaved(model.drafts, model.pending.saved) },
            model.pending.afterwards,
          )
        : unchanged;
    case "append-failed":
      return model.pending?.requestId === message.requestId
        ? { model: { ...model, pending: null, error: message.error }, commands: [] }
        : unchanged;
  }
}

const withSaved = (
  drafts: ReadonlyMap<string, Draft>,
  saved: { trackId: string; draft: Draft } | null,
) => (saved ? new Map(drafts).set(saved.trackId, saved.draft) : drafts);

function advance(model: Model, then: "next" | "completed"): Transition {
  if (then === "completed")
    return { model: { ...model, phase: { kind: "completed" } }, commands: [] };

  return {
    model:
      model.returnTo !== "summary" && model.index + 1 < model.trackIds.length
        ? { ...model, index: model.index + 1, phase: { kind: "step" } }
        : { ...model, phase: { kind: "summary" }, returnTo: null },
    commands: [],
  };
}
