import { z } from "zod";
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
  pending: { requestId: number; afterwards: "next" | "completed" } | null;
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
  | { kind: "complete" }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command = { kind: "append"; requestId: number; drafts: EventDraft[] };

export type Transition = { model: Model; commands: Command[] };

export function stopwatchMs(stopwatch: Stopwatch, now: number) {
  return stopwatch.accumulatedMs + (stopwatch.running ? Math.max(0, now - stopwatch.since) : 0);
}

/** Stop the stopwatch, keeping the time it shows. */
function stopped(draft: Draft, now: number): Draft {
  return {
    ...draft,
    stopwatch: { running: false, since: 0, accumulatedMs: stopwatchMs(draft.stopwatch, now) },
  };
}

/** Seconds with one decimal, as recorded. */
const secondsOf = (ms: number) => Math.round(ms / 100) / 10;

/** A fresh draft, or one showing the result already recorded for review. */
function draftFor(context: StepContext): Draft {
  const result = context.entry?.kind === "result" ? context.result : null;
  const scores = result?.rubricScores;
  const recorded = context.kind === "duration" && result;

  return {
    repsText: context.kind === "reps" && result ? String(result.value) : "",
    rubric: Array.from({ length: context.rubricSize }, (_, index): Score | null => {
      const score = scores?.[index];

      return score === 0 || score === 1 || score === 2 ? score : null;
    }),
    stopwatch: { running: false, since: 0, accumulatedMs: 0 },
    source: recorded ? "manual" : "stopwatch",
    valueText: recorded ? String(result.value) : "",
    recording: false,
  };
}

/** Unsaved attempts kept on the device, so a reload or app switch does not lose them. */
export type StoredDrafts = {
  testDayId: string;
  index: number;
  drafts: Record<string, Draft>;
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
      stopwatch: z.object({
        running: z.boolean(),
        since: z.number().finite(),
        accumulatedMs: z.number().finite().min(0),
      }),
      source: z.enum(["stopwatch", "manual"]),
      valueText: z.string().max(40),
      recording: z.boolean(),
    }),
  ),
});

/** Validate what the device stored; anything else is ignored. */
export function parseStoredDrafts(value: unknown): StoredDrafts | null {
  const parsed = storedDraftsSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

/**
 * What to keep on the device: the current test and every draft for a test without a
 * recorded result that differs from a fresh one. Recorded results come from the log.
 */
export function storedDrafts(model: Model, contexts: readonly StepContext[]): StoredDrafts {
  const drafts: Record<string, Draft> = {};

  for (const context of contexts) {
    const draft = model.drafts.get(context.trackId);

    if (
      draft &&
      context.entry?.kind !== "result" &&
      JSON.stringify(draft) !== JSON.stringify(draftFor(context))
    )
      drafts[context.trackId] = draft;
  }

  return { testDayId: model.testDayId, index: model.index, drafts };
}

export function init(
  testDayId: string,
  contexts: readonly StepContext[],
  stored: StoredDrafts | null = null,
): Model {
  const open = contexts.findIndex((context) => !context.entry);
  const restore = stored?.testDayId === testDayId ? stored : null;

  const restored = (context: StepContext) => {
    const draft = restore?.drafts[context.trackId];

    return draft && context.entry?.kind !== "result" && draft.rubric.length === context.rubricSize
      ? draft
      : null;
  };

  return {
    testDayId,
    trackIds: contexts.map((context) => context.trackId),
    index:
      open !== -1 && restore && restore.index < contexts.length
        ? restore.index
        : open === -1
          ? Math.max(0, contexts.length - 1)
          : open,
    drafts: new Map(
      contexts.map((context) => [context.trackId, restored(context) ?? draftFor(context)]),
    ),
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
    then: "next" | "completed",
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
      return edit((current) =>
        current.stopwatch.running
          ? stopped(current, message.now)
          : { ...current, stopwatch: { ...current.stopwatch, running: true, since: message.now } },
      );
    case "stopwatch-reset":
      return edit((current) => ({
        ...current,
        stopwatch: { running: false, since: 0, accumulatedMs: 0 },
      }));
    case "source":
      return edit((current) => {
        if (current.source === message.source) return current;

        if (message.source === "stopwatch") return { ...current, source: "stopwatch" };
        // A typed time starts from the stopwatch's reading, which stops.
        const stop = stopped(current, message.now);
        const ms = stop.stopwatch.accumulatedMs;

        return {
          ...stop,
          source: "manual",
          valueText: current.valueText.trim() || !ms ? current.valueText : String(secondsOf(ms)),
        };
      });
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

function advance(model: Model, then: "next" | "completed"): Transition {
  if (then === "completed")
    return { model: { ...model, phase: { kind: "completed" } }, commands: [] };

  return {
    model:
      model.index + 1 < model.trackIds.length
        ? { ...model, index: model.index + 1, phase: { kind: "step" } }
        : { ...model, phase: { kind: "summary" } },
    commands: [],
  };
}
