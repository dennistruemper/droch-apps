import { z } from "zod";
import {
  limits,
  minutesBetween,
  type EventDraft,
  type ExerciseUnit,
  type OpenSession,
} from "../domain/index.ts";
import { setEvents, type SetInput } from "./forms.ts";

/** What the projection knows about the open session, read at dispatch time. */
export type SessionContext = {
  id: string;
  startedAt: string;
  focusTrackIds: readonly string[];
  /** Saved sets that are not voided, in logging order. */
  sets: readonly { id: string; exerciseId: string; loadKg: number | null; loggedAt: string }[];
  /** Left open for longer than `staleSessionHours`: only Finish or Discard. */
  stale: boolean;
} | null;

export function sessionContext(open: OpenSession | null): SessionContext {
  if (!open) return null;

  return {
    id: open.session.id,
    startedAt: open.session.startedAt,
    focusTrackIds: open.session.focusTrackIds,
    sets: open.sets.map((set) => ({
      id: set.id,
      exerciseId: set.exerciseId,
      loadKg: set.loadKg,
      loggedAt: set.loggedAt,
    })),
    stale: open.stale,
  };
}

export type Action = "start" | "focus" | "save-set" | "finish" | "discard";

export type Model = {
  /** Focus picked before starting; a running session keeps its own in the log. */
  focus: readonly string[];
  /** The set being entered; null shows "+ Add set". */
  entry: SetInput | null;
  confirmDiscard: boolean;
  /** One append at a time, so a double tap cannot write an event twice. */
  pending: {
    requestId: number;
    action: Action;
    /** Shown once the append is stored. */
    announce: string | null;
  } | null;
  nextRequestId: number;
  error: string;
};

export type Field = "amount" | "load" | "rpe" | "note";

export type Message =
  | { kind: "focus-toggle"; trackId: string; session: SessionContext }
  | { kind: "start"; sessionId: string; session: SessionContext }
  | { kind: "add-set"; session: SessionContext }
  /** `unit` is the picked exercise's unit, `currentUnit` that of the exercise it replaces. */
  | {
      kind: "pick";
      exerciseId: string;
      unit: ExerciseUnit | null;
      currentUnit: ExerciseUnit | null;
    }
  | { kind: "input"; field: Field; text: string }
  | { kind: "cancel-set" }
  /** `unit` is the picked exercise's unit, null when it is unknown. */
  | { kind: "save-set"; setId: string; unit: ExerciseUnit | null; session: SessionContext }
  | { kind: "finish"; now: number; session: SessionContext }
  | { kind: "discard-open" }
  | { kind: "discard-cancel" }
  | { kind: "discard-confirm"; session: SessionContext }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command =
  | { kind: "append"; requestId: number; drafts: EventDraft[] }
  | { kind: "announce"; text: string }
  /** The next set is ready: put the cursor in its amount field. */
  | { kind: "focus-amount" }
  /** The session ended; the screen goes back to Training. */
  | { kind: "leave" };

export type Transition = { model: Model; commands: Command[] };

const emptyEntry = (exerciseId = "", load = ""): SetInput => ({
  exerciseId,
  amount: "",
  load,
  rpe: "",
  note: "",
});

const loadInput = (loadKg: number | null | undefined) =>
  loadKg === null || loadKg === undefined ? "" : String(loadKg);

/** A set being entered, kept on the device so a reload or app switch does not lose it. */
export type StoredEntry = { sessionId: string; entry: SetInput };

const storedEntrySchema = z.object({
  sessionId: z.string().min(1),
  entry: z.object({
    exerciseId: z.string().max(200),
    amount: z.string().max(40),
    load: z.string().max(40),
    rpe: z.string().max(4),
    note: z.string().max(limits.note * 2),
  }),
});

/** Validate what the device stored; anything else is ignored. */
export function parseStoredEntry(value: unknown): StoredEntry | null {
  const parsed = storedEntrySchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

/** What to keep on the device for this session; null removes the stored entry. */
export function storedEntry(model: Model, session: SessionContext): StoredEntry | null {
  return session && model.entry ? { sessionId: session.id, entry: model.entry } : null;
}

/** Something typed that leaving the entry would lose. */
export const hasInput = (entry: SetInput | null) =>
  !!entry && !!(entry.amount.trim() || entry.rpe || entry.note.trim());

/**
 * A running session always has a set open: the stored one from before a reload, else
 * one with the previous set's exercise and load. A stale session keeps only a stored
 * entry, so Finish can say that it is discarded.
 */
export function init(session: SessionContext, stored: StoredEntry | null = null): Model {
  const restored = session && stored?.sessionId === session.id ? stored.entry : null;
  const previous = session?.sets.at(-1);

  return {
    focus: [],
    entry:
      restored ??
      (session && !session.stale
        ? emptyEntry(previous?.exerciseId, loadInput(previous?.loadKg))
        : null),
    confirmDiscard: false,
    pending: null,
    nextRequestId: 1,
    error: "",
  };
}

const toggled = (ids: readonly string[], id: string) =>
  ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];

/** "42 min", the length of a session. */
export const minutesText = (minutes: number) => `${minutes} min`;

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };
  const fail = (error: string): Transition => ({ model: { ...model, error }, commands: [] });

  const append = (
    action: Action,
    drafts: EventDraft[],
    announce: string | null = null,
    patch: Partial<Model> = {},
  ): Transition => ({
    model: {
      ...model,
      ...patch,
      pending: { requestId: model.nextRequestId, action, announce },
      nextRequestId: model.nextRequestId + 1,
      error: "",
    },
    commands: [{ kind: "append", requestId: model.nextRequestId, drafts }],
  });

  switch (message.kind) {
    case "focus-toggle": {
      const session = message.session;

      if (!session)
        return {
          model: { ...model, focus: toggled(model.focus, message.trackId), error: "" },
          commands: [],
        };

      if (model.pending || session.stale) return unchanged;
      const focusTrackIds = toggled(session.focusTrackIds, message.trackId);

      if (focusTrackIds.length > limits.plannedTracks) return unchanged;

      return append("focus", [
        { type: "training.session-focus-set", payload: { sessionId: session.id, focusTrackIds } },
      ]);
    }

    case "start":
      // Only one session runs at a time; the projection is read at the tap.
      if (model.pending || message.session) return unchanged;

      return append("start", [
        {
          type: "training.session-started",
          payload: {
            sessionId: message.sessionId,
            ...(model.focus.length
              ? { focusTrackIds: model.focus.slice(0, limits.plannedTracks) }
              : {}),
          },
        },
      ]);

    case "add-set": {
      const session = message.session;

      if (model.pending || model.entry || !session || session.stale) return unchanged;
      // A new set starts with the previous set's exercise and load.
      const previous = session.sets.at(-1);

      return {
        model: {
          ...model,
          entry: emptyEntry(previous?.exerciseId, loadInput(previous?.loadKg)),
          error: "",
        },
        commands: [{ kind: "focus-amount" }],
      };
    }

    case "pick": {
      const entry = model.entry;

      if (!entry || model.pending) return unchanged;

      if (entry.exerciseId === message.exerciseId)
        return { model: { ...model, error: "" }, commands: [] };

      // The load belongs to the exercise it was typed for, and an amount in another
      // unit would mean something else. Values typed before any exercise was chosen stay.
      const changed = entry.exerciseId !== "";

      return {
        model: {
          ...model,
          entry: {
            ...entry,
            exerciseId: message.exerciseId,
            load: changed ? "" : entry.load,
            amount: changed && message.unit !== message.currentUnit ? "" : entry.amount,
          },
          error: "",
        },
        commands: [{ kind: "focus-amount" }],
      };
    }

    case "input":
      return model.entry && !model.pending
        ? {
            model: { ...model, entry: { ...model.entry, [message.field]: message.text } },
            commands: [],
          }
        : unchanged;
    case "cancel-set":
      return model.pending
        ? unchanged
        : { model: { ...model, entry: null, error: "" }, commands: [] };

    case "save-set": {
      const session = message.session;

      if (model.pending || !model.entry) return unchanged;

      if (!session) return fail("This session has ended. Start a new one to log this set.");

      if (session.stale) return fail("This session was left open. Finish or discard it first.");
      const number = session.sets.length + 1;

      const checked = setEvents(
        model.entry,
        message.unit,
        { setId: message.setId, sessionId: session.id },
        `Set ${number}: `,
      );

      if (!checked.ok) return fail(checked.error);

      return append("save-set", checked.value, `Set ${number} saved`);
    }

    case "finish": {
      const session = message.session;

      if (model.pending || !session) return unchanged;

      if (!session.sets.length) return fail("Save at least one set, or discard the session.");

      // A session left open ends at its last set; the set typed back then is dropped.
      if (!session.stale && model.entry?.amount.trim())
        return fail("Save the set you are entering first, or cancel it.");
      const end = session.stale ? session.sets.at(-1)!.loggedAt : null;
      const minutes = minutesBetween(session.startedAt, end ?? message.now);

      return append(
        "finish",
        [
          {
            type: "training.session-finished",
            payload: { sessionId: session.id },
            ...(end ? { occurredAt: end } : {}),
          },
        ],
        `Session finished · ${minutesText(minutes)}`,
      );
    }

    case "discard-open":
      return model.pending
        ? unchanged
        : { model: { ...model, confirmDiscard: true }, commands: [] };
    case "discard-cancel":
      return { model: { ...model, confirmDiscard: false }, commands: [] };
    case "discard-confirm": {
      const session = message.session;

      if (model.pending || !model.confirmDiscard || !session) return unchanged;

      // Discarding voids every set and ends the session at its start, so it leaves
      // no trace in lists or charts and a set synced later still counts as voided.
      return append(
        "discard",
        [
          ...session.sets.map((set): EventDraft => ({
            type: "training.set-voided",
            payload: { setId: set.id },
          })),
          {
            type: "training.session-finished",
            payload: { sessionId: session.id },
            occurredAt: session.startedAt,
          },
        ],
        "Session discarded",
      );
    }

    case "appended":
      return model.pending?.requestId === message.requestId
        ? stored({ ...model, pending: null }, model.pending)
        : unchanged;
    case "append-failed":
      return model.pending?.requestId === message.requestId
        ? { model: { ...model, pending: null, error: message.error }, commands: [] }
        : unchanged;
  }
}

/** Move on once an append is stored. */
function stored(model: Model, done: NonNullable<Model["pending"]>): Transition {
  const announce: Command[] = done.announce ? [{ kind: "announce", text: done.announce }] : [];

  switch (done.action) {
    case "start":
      return { model: { ...model, focus: [], entry: emptyEntry() }, commands: announce };
    case "focus":
      return { model, commands: announce };
    case "save-set":
      // The next set repeats the exercise and load; only the amount is typed again.
      return {
        model: {
          ...model,
          entry: model.entry ? emptyEntry(model.entry.exerciseId, model.entry.load) : null,
        },
        commands: [...announce, { kind: "focus-amount" }],
      };
    case "finish":
    case "discard":
      return {
        model: { ...model, entry: null, confirmDiscard: false },
        commands: [...announce, { kind: "leave" }],
      };
  }
}
