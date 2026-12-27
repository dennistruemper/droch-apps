import * as v from "valibot";
import {
  limits,
  minutesBetween,
  type EventDraft,
  type ExerciseUnit,
  type OpenSession,
} from "../domain/index.ts";
import { setEvents, withExercise, type SetInput } from "./set-events.ts";
import {
  idleStopwatch,
  leadInLeft,
  secondsOf,
  startWithLeadIn,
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

/**
 * A set sent with Save set, kept apart from the next entry until its append is
 * stored. It is kept on the device too, so a reload before the append commits
 * neither loses it nor saves it twice (its set ID tells whether it was stored).
 */
export type Submitted = {
  setId: string;
  number: number;
  entry: Entry;
  /** `failed` waits for Save it again or Discard, without touching the next entry. */
  status: { kind: "saving" } | { kind: "failed"; error: string };
};

export type Model = {
  /** The session this screen enters sets for; null before one is started. */
  sessionId: string | null;
  /** Focus picked before starting; a running session keeps its own in the log. */
  focus: readonly string[];
  /** The set being entered; null shows "+ Add set". */
  entry: Entry | null;
  submitted: Submitted | null;
  confirm: Confirm | null;
  /** One append at a time, so a double tap cannot write an event twice. */
  pending: {
    requestId: number;
    action: Action;
    /** Shown once the append is stored. */
    announce: string | null;
  } | null;
  nextRequestId: number;
  /** Shown in the set entry, or next to Finish and Discard. */
  error: { at: "entry" | "end"; text: string; field?: "amount" } | null;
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
  /** Save a set that failed to save again, with its own set ID. */
  | { kind: "retry-submitted"; unit: ExerciseUnit | null; session: SessionContext }
  /** Give up a set that failed to save. */
  | { kind: "drop-submitted" }
  | { kind: "appended"; requestId: number }
  | { kind: "append-failed"; requestId: number; error: string };

export type Command =
  /** Keep the entry and a submitted set on the device; null removes this session's. */
  | { kind: "persist-draft"; sessionId: string; draft: StoredEntry | null }
  | { kind: "append"; requestId: number; drafts: EventDraft[] }
  | { kind: "announce"; text: string }
  /** An error to show where it cannot be missed; the text stays next to its input too. */
  | { kind: "announce-error"; text: string }
  /**
   * Go to what the next set starts with: the amount field, or the stopwatch of a timed
   * exercise. Executed synchronously in the tap that caused it, so a phone keyboard opens.
   */
  | { kind: "focus-entry" }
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

/**
 * A set being entered and a set sent but not yet stored, kept on the device so a
 * reload or app switch does not lose them.
 */
export type StoredEntry = {
  sessionId: string;
  entry: Entry | null;
  submitted?: { setId: string; entry: Entry };
};

const upTo = (max: number) => v.pipe(v.string(), v.maxLength(max));

const inputSchema = v.object({
  exerciseId: upTo(200),
  amount: upTo(40),
  load: upTo(40),
  rpe: upTo(4),
  note: upTo(limits.note * 2),
});

const entrySchema = v.object({
  input: inputSchema,
  prefillLoad: upTo(40),
  stopwatch: stopwatchSchema,
  amountTyped: v.boolean(),
});

const storedEntrySchema = v.object({
  sessionId: v.pipe(v.string(), v.minLength(1)),
  entry: v.nullable(
    v.union([
      entrySchema,
      // Stored before the entry kept its prefill and stopwatch.
      v.pipe(
        inputSchema,
        v.transform((input): Entry => ({
          input,
          prefillLoad: "",
          stopwatch: idleStopwatch,
          amountTyped: !!input.amount.trim(),
        })),
      ),
    ]),
  ),
  submitted: v.optional(
    v.object({ setId: v.pipe(v.string(), v.minLength(1), v.maxLength(200)), entry: entrySchema }),
  ),
});

/** Validate what the device stored; anything else is ignored. */
export function parseStoredEntry(value: unknown): StoredEntry | null {
  const parsed = v.safeParse(storedEntrySchema, value);

  if (!parsed.success) return null;
  const { sessionId, entry, submitted } = parsed.output;

  return { sessionId, entry, ...(submitted ? { submitted } : {}) };
}

/** What to keep on the device for the model's session; null removes the stored entry. */
export function storedEntry(model: Model): StoredEntry | null {
  if (!model.sessionId || (!model.entry && !model.submitted)) return null;

  return {
    sessionId: model.sessionId,
    entry: model.entry,
    ...(model.submitted
      ? { submitted: { setId: model.submitted.setId, entry: model.submitted.entry } }
      : {}),
  };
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
 * The stored entries after a change in one session: its entry first, or removed when
 * it has none. Entries of other sessions stay, so a screen showing no session (or
 * another one) never discards them.
 */
export function keepEntry(
  stored: StoredEntry[],
  sessionId: string,
  own: StoredEntry | null,
): StoredEntry[] {
  const others = stored.filter((item) => item.sessionId !== sessionId);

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
 *
 * A set that was sent but whose append had not been stored before the reload is in
 * the log if its set ID is; otherwise it comes back: into the entry when nothing
 * was typed for the next set, else as a failed set to save again or discard.
 */
export function init(session: SessionContext, stored: StoredEntry | null = null): Model {
  const restored = session && stored?.sessionId === session.id ? stored : null;
  const sent = restored?.submitted;
  const lost = sent && !session?.sets.some((set) => set.id === sent.setId) ? sent : null;
  const entry = restored?.entry ?? (session && !session.stale ? nextEntry(session.sets) : null);
  const number = (session?.sets.length ?? 0) + 1;

  const base: Model = {
    sessionId: session?.id ?? null,
    focus: [],
    entry,
    submitted: null,
    confirm: null,
    pending: null,
    nextRequestId: 1,
    error: null,
  };

  if (!lost) return base;

  return hasInput(restored?.entry ?? null)
    ? {
        ...base,
        submitted: {
          setId: lost.setId,
          number,
          entry: lost.entry,
          status: { kind: "failed", error: "It was not saved before the app closed." },
        },
      }
    : {
        ...base,
        entry: lost.entry,
        error: {
          at: "entry",
          text: "This set was not saved before the app closed. Save it again.",
        },
      };
}

const toggled = (ids: readonly string[], id: string) =>
  ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];

/** "42 min", the length of a session. */
export const minutesText = (minutes: number) => `${minutes} min`;

/** The entry with a running stopwatch stopped and its reading in an untyped amount. */
function stopped(entry: Entry, now: number): Entry {
  if (!entry.stopwatch.running) return entry;

  // Stopped before the first counted second: nothing was timed.
  if (leadInLeft(entry.stopwatch, now)) return { ...entry, stopwatch: idleStopwatch };
  const stopwatch = stopStopwatch(entry.stopwatch, now);

  return {
    ...entry,
    stopwatch,
    input: entry.amountTyped
      ? entry.input
      : { ...entry.input, amount: String(secondsOf(stopwatch.accumulatedMs)) },
  };
}

/**
 * The pure transition, plus a `persist-draft` command (before any append) whenever
 * the entry or the submitted set changed, so the device copy never lags behind.
 */
export function update(model: Model, message: Message): Transition {
  const next = step(model, message);
  const sessionId = next.model.sessionId ?? model.sessionId;

  if (
    !sessionId ||
    (next.model.entry === model.entry &&
      next.model.submitted === model.submitted &&
      next.model.sessionId === model.sessionId)
  )
    return next;

  return {
    model: next.model,
    commands: [
      { kind: "persist-draft", sessionId, draft: storedEntry(next.model) },
      ...next.commands,
    ],
  };
}

function step(model: Model, message: Message): Transition {
  const unchanged: Transition = { model, commands: [] };

  const fail = (at: "entry" | "end", text: string): Transition => ({
    model: { ...model, error: { at, text } },
    commands: [{ kind: "announce-error", text }],
  });

  /** Save set refused the entry; the error names the field to mark, if it is one. */
  const refuse = (
    at: "entry" | "end",
    entry: Entry,
    { error: text, field }: { error: string; field?: "amount" },
  ): Transition => ({
    model: { ...model, entry, error: { at, text, ...(field ? { field } : {}) } },
    commands: [{ kind: "announce-error", text }],
  });

  const append = (
    action: Action,
    drafts: EventDraft[],
    announce: string | null = null,
    patch: Partial<Model> = {},
  ): Transition => ({
    model: {
      ...model,
      confirm: null,
      ...patch,
      pending: { requestId: model.nextRequestId, action, announce },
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

      return append(
        "start",
        [
          {
            type: "training.session-started",
            payload: {
              sessionId: message.sessionId,
              ...(model.focus.length
                ? { focusTrackIds: model.focus.slice(0, limits.plannedTracks) }
                : {}),
            },
          },
        ],
        null,
        { sessionId: message.sessionId },
      );

    case "add-set": {
      const session = message.session;

      if (model.pending || model.entry || !session || session.stale) return unchanged;

      // A new set starts with the previous set's exercise and load.
      return {
        model: { ...model, entry: nextEntry(session.sets), error: null },
        commands: [{ kind: "focus-entry" }],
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
        commands: [{ kind: "focus-entry" }],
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
      return editEntry((entry) => {
        const { stopwatch } = entry;

        // A second tap during the lead-in starts counting at once.
        if (leadInLeft(stopwatch, message.now))
          return { ...entry, stopwatch: { ...stopwatch, since: message.now } };

        if (stopwatch.running) return stopped(entry, message.now);

        return {
          ...entry,
          stopwatch: stopwatch.accumulatedMs
            ? toggleStopwatch(stopwatch, message.now)
            : startWithLeadIn(message.now),
        };
      });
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

      if (model.submitted)
        return fail("entry", `Save set ${model.submitted.number} again or discard it first.`);
      const { entry, number, checked } = checkedSet(message, session);

      if (!checked.ok) return refuse("entry", entry, checked);

      // The next set opens at once with the same exercise and load, so the amount
      // field keeps focus (and a phone its keyboard) while the set is stored. The
      // sent set stays apart, on the device too, until its append is stored.
      const saving = append("save-set", checked.value, `Set ${number} saved`, {
        entry: newEntry(entry.input.exerciseId, entry.input.load),
        submitted: { setId: message.setId, number, entry, status: { kind: "saving" } },
      });

      return {
        ...saving,
        commands: [...saving.commands, { kind: "focus-entry" }],
      };
    }

    case "retry-submitted": {
      const session = message.session;
      const sent = model.submitted;

      if (model.pending || !session || sent?.status.kind !== "failed") return unchanged;

      const checked = setEvents(
        sent.entry.input,
        message.unit,
        { setId: sent.setId, sessionId: session.id },
        `Set ${sent.number}: `,
      );

      if (!checked.ok)
        return {
          model: {
            ...model,
            submitted: { ...sent, status: { kind: "failed", error: checked.error } },
          },
          commands: [],
        };

      return append("save-set", checked.value, `Set ${sent.number} saved`, {
        submitted: { ...sent, status: { kind: "saving" } },
      });
    }

    case "drop-submitted":
      return model.submitted?.status.kind === "failed" && !model.pending
        ? { model: { ...model, submitted: null }, commands: [] }
        : unchanged;

    case "finish": {
      const session = message.session;

      if (model.pending || !session) return unchanged;

      if (model.submitted)
        return fail("end", `Save set ${model.submitted.number} again or discard it first.`);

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

      if (model.submitted)
        return fail("end", `Save set ${model.submitted.number} again or discard it first.`);

      if (!session.stale && model.confirm !== "finish") return unchanged;
      const { entry, number, checked } = checkedSet(message, session);

      if (!checked.ok) return refuse("end", entry, checked);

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

      return append(
        "discard",
        [{ type: "training.session-discarded", payload: { sessionId: session.id } }],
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
      const commands: Command[] = [{ kind: "announce-error", text: message.error }];
      const sent = pending.action === "save-set" ? model.submitted : null;

      // Nothing typed for the next set yet: the set that failed comes back into the
      // entry for another try. Otherwise it waits apart, so the new input stays.
      if (sent && !hasInput(model.entry))
        return {
          model: {
            ...model,
            pending: null,
            entry: sent.entry,
            submitted: null,
            error: { at: "entry", text: message.error },
          },
          commands,
        };

      if (sent)
        return {
          model: {
            ...model,
            pending: null,
            submitted: { ...sent, status: { kind: "failed", error: message.error } },
          },
          commands,
        };

      return {
        model: {
          ...model,
          pending: null,
          error: { at: pending.action === "save-set" ? "entry" : "end", text: message.error },
        },
        commands,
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
      return { model, commands: announce };
    case "save-set":
      return { model: { ...model, submitted: null }, commands: announce };
    case "finish":
    case "discard":
      return {
        model: { ...model, entry: null, submitted: null, confirm: null },
        commands: [...announce, { kind: "leave" }],
      };
  }
}
