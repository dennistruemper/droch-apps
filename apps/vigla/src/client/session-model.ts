import { z } from "zod";
import {
  limits,
  minutesBetween,
  type EventDraft,
  type ExerciseUnit,
  type OpenSession,
} from "../domain/index.ts";
import { setEvents, withExercise, type SetInput } from "./forms.ts";
import {
  idleStopwatch,
  secondsOf,
  stopStopwatch,
  stopwatchSchema,
  toggleStopwatch,
  type Stopwatch,
} from "./stopwatch.ts";

/** What the projection knows about the open session, read at dispatch time. */
export type SessionContext = {
  id: string;
  startedAt: string;
  focusTrackIds: readonly string[];
  /** Saved sets that are not voided, in logging order. */
  sets: readonly {
    id: string;
    exerciseId: string;
    loadKg: number | null;
    loggedAt: string;
  }[];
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

/** The set being entered. */
export type Entry = {
  input: SetInput;
  /** The load the entry was opened with; only a changed load counts as typed. */
  prefillLoad: string;
  /** Optional for timed exercises; it fills the amount when it stops. */
  stopwatch: Stopwatch;
  /** The amount was typed, so the stopwatch never overwrites it. */
  amountTyped: boolean;
};

/** An inline question before something typed is lost or the session ends. */
export type Confirm = "cancel-set" | "finish" | "discard";

export type Model = {
  /** Focus picked before starting; a running session keeps its own in the log. */
  focus: readonly string[];
  /** The set being entered; null shows "+ Add set". */
  entry: Entry | null;
  confirm: Confirm | null;
  /** One append at a time, so a double tap cannot write an event twice. */
  pending: {
    requestId: number;
    action: Action;
    /** Shown once the append is stored. */
    announce: string | null;
    /** The saved entry, back in place if saving fails. */
    restore: Entry | null;
  } | null;
  nextRequestId: number;
  /** Shown in the set entry, or next to Finish and Discard. */
  error: { at: "entry" | "end"; text: string } | null;
};

export type Field = "amount" | "load" | "rpe" | "note";

/** `unit` is the entry's exercise unit, null when it is unknown. */
type SaveFields = {
  setId: string;
  unit: ExerciseUnit | null;
  session: SessionContext;
};

export type Message =
  | { kind: "focus-toggle"; trackId: string; session: SessionContext }
  | { kind: "start"; sessionId: string; session: SessionContext }
  | { kind: "add-set"; session: SessionContext }
  | { kind: "pick"; exerciseId: string }
  | { kind: "input"; field: Field; text: string }
  | { kind: "stopwatch-toggle"; now: number }
  | { kind: "stopwatch-reset" }
  /** Asks first when something was typed. */
  | { kind: "cancel-set" }
  | { kind: "cancel-set-confirm" }
  | ({ kind: "save-set"; now: number } & SaveFields)
  /** Asks first when a set is half-entered. A stale session finishes at its last set. */
  | { kind: "finish"; now: number; session: SessionContext }
  /** Save the set being entered, then finish; a stale session ends at its last set. */
  | ({ kind: "finish-save"; now: number } & SaveFields)
  | { kind: "finish-discard"; now: number; session: SessionContext }
  | { kind: "discard-open" }
  | { kind: "discard-confirm"; session: SessionContext }
  /** Close the open question and keep everything. */
  | { kind: "keep" }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command =
  | { kind: "append"; requestId: number; drafts: EventDraft[] }
  | { kind: "announce"; text: string }
  /**
   * Put the cursor in the amount field. Executed synchronously in the tap that caused
   * it, so a phone keyboard opens.
   */
  | { kind: "focus-amount" }
  /** The session ended; the screen goes back to Training. */
  | { kind: "leave" };

export type Transition = { model: Model; commands: Command[] };

const loadInput = (loadKg: number | null | undefined) =>
  loadKg === null || loadKg === undefined ? "" : String(loadKg);

/** A new entry with the given exercise and load. */
const newEntry = (exerciseId = "", load = ""): Entry => ({
  input: { exerciseId, amount: "", load, rpe: "", note: "" },
  prefillLoad: load,
  stopwatch: idleStopwatch,
  amountTyped: false,
});

/** A set after `sets`, with the previous set's exercise and load. */
const nextEntry = (sets: NonNullable<SessionContext>["sets"]) => {
  const previous = sets.at(-1);

  return newEntry(previous?.exerciseId, loadInput(previous?.loadKg));
};

/** A set being entered, kept on the device so a reload or app switch does not lose it. */
export type StoredEntry = { sessionId: string; entry: Entry };

const inputSchema = z.object({
  exerciseId: z.string().max(200),
  amount: z.string().max(40),
  load: z.string().max(40),
  rpe: z.string().max(4),
  note: z.string().max(limits.note * 2),
});

const storedEntrySchema = z.object({
  sessionId: z.string().min(1),
  entry: z.union([
    z.object({
      input: inputSchema,
      prefillLoad: z.string().max(40),
      stopwatch: stopwatchSchema,
      amountTyped: z.boolean(),
    }),
    // Stored before the entry kept its prefill and stopwatch.
    inputSchema.transform((input): Entry => ({
      input,
      prefillLoad: "",
      stopwatch: idleStopwatch,
      amountTyped: !!input.amount.trim(),
    })),
  ]),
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

/** How many sessions keep an unsaved entry on the device; older ones are dropped. */
const keptEntries = 5;

/**
 * The stored entries, one per session. A single entry stored before entries were kept
 * per session still counts; invalid items are dropped one by one.
 */
export function parseStoredEntries(value: unknown): StoredEntry[] {
  const items = Array.isArray(value) ? value : [value];

  return items.flatMap((item) => {
    const entry = parseStoredEntry(item);

    return entry ? [entry] : [];
  });
}

/**
 * The stored entries after a change in this session: its entry first, or removed when
 * it has none. Entries of other sessions stay, so a screen showing no session (or
 * another one) never discards them.
 */
export function keepEntry(
  stored: StoredEntry[],
  model: Model,
  session: SessionContext,
): StoredEntry[] {
  if (!session) return stored;
  const others = stored.filter((item) => item.sessionId !== session.id);
  const own = storedEntry(model, session);

  return (own ? [own, ...others] : others).slice(0, keptEntries);
}

/**
 * Something typed that leaving the entry would lose: an amount, RPE, note, a changed
 * load or a used stopwatch. The exercise and load it was opened with do not count.
 */
export function hasInput(entry: Entry | null) {
  if (!entry) return false;
  const { input } = entry;

  return !!(
    input.amount.trim() ||
    input.rpe ||
    input.note.trim() ||
    input.load.trim() !== entry.prefillLoad.trim() ||
    entry.stopwatch.running ||
    entry.stopwatch.accumulatedMs
  );
}

/** Whether the entry would pass Save set, e.g. before a stale session offers to save it. */
export const canSave = (entry: Entry | null, unit: ExerciseUnit | null) =>
  !!entry && setEvents(entry.input, unit, { setId: "check", sessionId: "check" }).ok;

/**
 * A running session always has a set open: the stored one from before a reload, else
 * one with the previous set's exercise and load. A stale session keeps only a stored
 * entry, so its screen can offer to save it or say that Finish drops it.
 */
export function init(session: SessionContext, stored: StoredEntry | null = null): Model {
  const restored = session && stored?.sessionId === session.id ? stored.entry : null;

  return {
    focus: [],
    entry: restored ?? (session && !session.stale ? nextEntry(session.sets) : null),
    confirm: null,
    pending: null,
    nextRequestId: 1,
    error: null,
  };
}

const toggled = (ids: readonly string[], id: string) =>
  ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];

/** "42 min", the length of a session. */
export const minutesText = (minutes: number) => `${minutes} min`;

/** The entry with a running stopwatch stopped and its reading in an untyped amount. */
function stopped(entry: Entry, now: number): Entry {
  if (!entry.stopwatch.running) return entry;
  const stopwatch = stopStopwatch(entry.stopwatch, now);

  return {
    ...entry,
    stopwatch,
    input: entry.amountTyped
      ? entry.input
      : { ...entry.input, amount: String(secondsOf(stopwatch.accumulatedMs)) },
  };
}

export function update(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };

  const fail = (at: "entry" | "end", text: string, patch: Partial<Model> = {}): Transition => ({
    model: { ...model, ...patch, error: { at, text } },
    commands: [],
  });

  const append = (
    action: Action,
    drafts: EventDraft[],
    announce: string | null = null,
    patch: Partial<Model> = {},
    restore: Entry | null = null,
  ): Transition => ({
    model: {
      ...model,
      confirm: null,
      ...patch,
      pending: { requestId: model.nextRequestId, action, announce, restore },
      nextRequestId: model.nextRequestId + 1,
      error: null,
    },
    commands: [{ kind: "append", requestId: model.nextRequestId, drafts }],
  });

  const editEntry = (change: (entry: Entry) => Entry): Transition =>
    model.entry
      ? {
          model: { ...model, entry: change(model.entry), error: null },
          commands: [],
        }
      : unchanged;

  /** The entry checked like Save set, as the event that saves it. */
  const checkedSet = (
    fields: SaveFields & { now: number },
    session: NonNullable<SessionContext>,
  ) => {
    const entry = stopped(model.entry!, fields.now);
    const number = session.sets.length + 1;

    return {
      entry,
      number,
      checked: setEvents(
        entry.input,
        fields.unit,
        { setId: fields.setId, sessionId: session.id },
        `Set ${number}: `,
      ),
    };
  };

  switch (message.kind) {
    case "focus-toggle": {
      const session = message.session;

      if (!session)
        return {
          model: {
            ...model,
            focus: toggled(model.focus, message.trackId),
            error: null,
          },
          commands: [],
        };

      if (model.pending || session.stale) return unchanged;
      const focusTrackIds = toggled(session.focusTrackIds, message.trackId);

      if (focusTrackIds.length > limits.plannedTracks) return unchanged;

      return append("focus", [
        {
          type: "training.session-focus-set",
          payload: { sessionId: session.id, focusTrackIds },
        },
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
      return {
        model: { ...model, entry: nextEntry(session.sets), error: null },
        commands: [{ kind: "focus-amount" }],
      };
    }

    case "pick": {
      const entry = model.entry;

      if (!entry || entry.input.exerciseId === message.exerciseId)
        return entry ? { model: { ...model, error: null }, commands: [] } : unchanged;

      // Everything typed belongs to the exercise it was typed for; a change clears it,
      // stopwatch included. Values typed before any exercise was chosen stay.
      return {
        model: {
          ...model,
          entry: entry.input.exerciseId
            ? newEntry(message.exerciseId)
            : {
                ...entry,
                input: withExercise(entry.input, message.exerciseId),
              },
          error: null,
        },
        commands: [{ kind: "focus-amount" }],
      };
    }

    case "input":
      return editEntry((entry) => ({
        ...entry,
        input: { ...entry.input, [message.field]: message.text },
        // Clearing the amount hands it back to the stopwatch.
        amountTyped: message.field === "amount" ? !!message.text.trim() : entry.amountTyped,
      }));
    case "stopwatch-toggle":
      return editEntry((entry) =>
        entry.stopwatch.running
          ? stopped(entry, message.now)
          : {
              ...entry,
              stopwatch: toggleStopwatch(entry.stopwatch, message.now),
            },
      );
    case "stopwatch-reset":
      return editEntry((entry) => ({
        ...entry,
        stopwatch: idleStopwatch,
        input: entry.amountTyped ? entry.input : { ...entry.input, amount: "" },
      }));

    case "cancel-set":
      if (model.pending || !model.entry) return unchanged;

      return hasInput(model.entry)
        ? { model: { ...model, confirm: "cancel-set" }, commands: [] }
        : {
            model: { ...model, entry: null, confirm: null, error: null },
            commands: [],
          };
    case "cancel-set-confirm":
      return model.confirm === "cancel-set" && !model.pending
        ? {
            model: { ...model, entry: null, confirm: null, error: null },
            commands: [],
          }
        : unchanged;

    case "save-set": {
      const session = message.session;

      if (model.pending || !model.entry) return unchanged;

      if (!session)
        return fail("entry", "This session has ended. Start a new one to log this set.");

      if (session.stale)
        return fail("entry", "This session was left open. Finish or discard it first.");
      const { entry, number, checked } = checkedSet(message, session);

      if (!checked.ok) return fail("entry", checked.error, { entry });

      // The next set opens at once with the same exercise and load, so the amount
      // field keeps focus (and a phone its keyboard) while the set is stored.
      const saving = append(
        "save-set",
        checked.value,
        `Set ${number} saved`,
        { entry: newEntry(entry.input.exerciseId, entry.input.load) },
        entry,
      );

      return {
        ...saving,
        commands: [...saving.commands, { kind: "focus-amount" }],
      };
    }

    case "finish": {
      const session = message.session;

      if (model.pending || !session) return unchanged;

      // A session left open ends at its last set; the set typed back then is dropped,
      // which its screen says beforehand.
      if (session.stale) {
        if (!session.sets.length) return unchanged;

        return finishAt(append, session, session.sets.at(-1)!.loggedAt, []);
      }

      if (hasInput(model.entry)) return { model: { ...model, confirm: "finish" }, commands: [] };

      if (!session.sets.length)
        return fail("end", "Save at least one set, or discard the session.");

      return finishAt(append, session, message.now, []);
    }

    case "finish-save": {
      const session = message.session;

      if (model.pending || !session || !model.entry) return unchanged;

      if (!session.stale && model.confirm !== "finish") return unchanged;
      const { entry, number, checked } = checkedSet(message, session);

      if (!checked.ok) return fail("end", checked.error, { entry });

      // A stale session ends where it was left: at its last set, or its start.
      const left = session.stale ? (session.sets.at(-1)?.loggedAt ?? session.startedAt) : null;

      return finishAt(
        append,
        session,
        left ?? message.now,
        checked.value.map((draft) => (left ? { ...draft, occurredAt: left } : draft)),
        `Set ${number} saved · `,
      );
    }

    case "finish-discard": {
      const session = message.session;

      if (model.pending || !session || model.confirm !== "finish" || !session.sets.length)
        return unchanged;

      return finishAt(append, session, message.now, []);
    }

    case "discard-open":
      return model.pending ? unchanged : { model: { ...model, confirm: "discard" }, commands: [] };
    case "keep":
      return { model: { ...model, confirm: null }, commands: [] };
    case "discard-confirm": {
      const session = message.session;

      if (model.pending || model.confirm !== "discard" || !session) return unchanged;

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
    case "append-failed": {
      const pending = model.pending;

      if (pending?.requestId !== message.requestId) return unchanged;

      return {
        model: {
          ...model,
          pending: null,
          // The set that failed to save comes back for another try.
          entry: pending.restore ?? model.entry,
          error: {
            at: pending.action === "save-set" ? "entry" : "end",
            text: message.error,
          },
        },
        commands: [],
      };
    }
  }
}

/** Finish the session at `end` (a domain time or now), after `sets` if any. */
function finishAt(
  append: (
    action: Action,
    drafts: EventDraft[],
    announce: string | null,
    patch?: Partial<Model>,
    restore?: Entry | null,
  ) => Transition,
  session: NonNullable<SessionContext>,
  end: string | number,
  sets: EventDraft[],
  prefix = "",
): Transition {
  const minutes = minutesBetween(session.startedAt, end);

  return append(
    "finish",
    [
      ...sets,
      {
        type: "training.session-finished",
        payload: { sessionId: session.id },
        ...(typeof end === "string" ? { occurredAt: end } : {}),
      },
    ],
    `${prefix}Session finished · ${minutesText(minutes)}`,
  );
}

/** Move on once an append is stored. */
function stored(model: Model, done: NonNullable<Model["pending"]>): Transition {
  const announce: Command[] = done.announce ? [{ kind: "announce", text: done.announce }] : [];

  switch (done.action) {
    case "start":
      return {
        model: { ...model, focus: [], entry: newEntry() },
        commands: announce,
      };
    case "focus":
    case "save-set":
      return { model, commands: announce };
    case "finish":
    case "discard":
      return {
        model: { ...model, entry: null, confirm: null },
        commands: [...announce, { kind: "leave" }],
      };
  }
}
