import { describe, expect, it } from "vitest";
import {
  hasInput,
  init,
  parseStoredEntry,
  storedEntry,
  update,
  type Message,
  type Model,
  type SessionContext,
} from "./session-model.ts";

const running = (patch: Partial<NonNullable<SessionContext>> = {}): SessionContext => ({
  id: "s1",
  startedAt: "2026-12-10T18:04:00.000+01:00",
  focusTrackIds: [],
  sets: [],
  stale: false,
  ...patch,
});

const saved = (id: string, exerciseId: string, loadKg: number | null, loggedAt: string) => ({
  id,
  exerciseId,
  loadKg,
  loggedAt,
});

/** Apply messages in order and collect every command. */
function run(model: Model, ...messages: Message[]) {
  const commands = [];

  for (const message of messages) {
    const transition = update(model, message);
    model = transition.model;
    commands.push(...transition.commands);
  }

  return { model, commands };
}

describe("starting a session", () => {
  it("keeps the focus picked before starting and opens the first set once stored", () => {
    const { model, commands } = run(
      init(null),
      { kind: "focus-toggle", trackId: "hang", session: null },
      { kind: "focus-toggle", trackId: "pull", session: null },
      { kind: "focus-toggle", trackId: "pull", session: null },
      { kind: "start", sessionId: "s1", session: null },
    );

    expect(commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          {
            type: "training.session-started",
            payload: { sessionId: "s1", focusTrackIds: ["hang"] },
          },
        ],
      },
    ]);

    const done = update(model, { kind: "appended", requestId: 1 });
    expect(done.model.entry).toMatchObject({ exerciseId: "", amount: "" });
    expect(done.model.focus).toEqual([]);
  });

  it("starts once on a double tap and never while another session runs", () => {
    const twice = run(
      init(null),
      { kind: "start", sessionId: "a", session: null },
      { kind: "start", sessionId: "b", session: null },
    );

    expect(twice.commands).toHaveLength(1);
    // Another device started one; the log read at the tap shows it.
    expect(
      update(init(null), { kind: "start", sessionId: "c", session: running() }).commands,
    ).toEqual([]);
  });

  it("resumes a running session after a reload with the next set open", () => {
    expect(init(running()).entry).toMatchObject({ exerciseId: "", amount: "" });
    expect(
      init(running({ sets: [saved("x", "e1", -10, "2026-12-10T18:10:00+01:00")] })).entry,
    ).toEqual({ exerciseId: "e1", amount: "", load: "-10", rpe: "", note: "" });
    // A stale session offers only Finish or Discard.
    expect(init(running({ stale: true })).entry).toBeNull();
  });
});

describe("saving sets", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  it("starts a new set with the previous exercise and load, and saves it now", () => {
    const { model, commands } = run(
      init(session),
      { kind: "input", field: "amount", text: "8" },
      { kind: "save-set", setId: "y", unit: "reps", session },
    );

    expect(commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          {
            type: "training.set-logged",
            payload: { setId: "y", sessionId: "s1", exerciseId: "e1", reps: 8, loadKg: 5 },
          },
        ],
      },
    ]);

    // A second tap while saving writes nothing.
    expect(update(model, { kind: "save-set", setId: "z", unit: "reps", session }).commands).toEqual(
      [],
    );
    // The next set stays open with the same exercise and load, ready for its amount.
    expect(run(model, { kind: "appended", requestId: 1 })).toEqual({
      model: expect.objectContaining({
        entry: { exerciseId: "e1", amount: "", load: "5", rpe: "", note: "" },
        pending: null,
      }),
      commands: [{ kind: "announce", text: "Set 2 saved" }, { kind: "focus-amount" }],
    });
  });

  it("opens a cancelled set again with the previous exercise and load", () => {
    const cancelled = update(init(session), { kind: "cancel-set" }).model;

    expect(cancelled.entry).toBeNull();
    expect(run(cancelled, { kind: "add-set", session })).toMatchObject({
      model: { entry: { exerciseId: "e1", load: "5", amount: "" } },
      commands: [{ kind: "focus-amount" }],
    });
  });

  it("keeps the load only for the same exercise and the amount only in the same unit", () => {
    const typed = run(
      init(running({ sets: [saved("x", "assisted", -10, "2026-12-10T18:10:00+01:00")] })),
      { kind: "input", field: "amount", text: "12" },
      { kind: "input", field: "note", text: "slow" },
    ).model;

    // Another exercise in seconds: the load and the reps no longer apply.
    expect(
      update(typed, { kind: "pick", exerciseId: "hang", unit: "seconds", currentUnit: "reps" })
        .model.entry,
    ).toEqual({ exerciseId: "hang", amount: "", load: "", rpe: "", note: "slow" });
    // Another exercise in reps keeps the amount but not the load.
    expect(
      update(typed, { kind: "pick", exerciseId: "rows", unit: "reps", currentUnit: "reps" }).model
        .entry,
    ).toMatchObject({ amount: "12", load: "" });
    // Picking the same exercise changes nothing.
    expect(
      update(typed, { kind: "pick", exerciseId: "assisted", unit: "reps", currentUnit: "reps" })
        .model.entry,
    ).toEqual(typed.entry);

    // Values typed before the first exercise was chosen stay.
    const first = run(
      init(running()),
      { kind: "input", field: "load", text: "5" },
      { kind: "input", field: "amount", text: "8" },
      { kind: "pick", exerciseId: "rows", unit: "reps", currentUnit: null },
    ).model;

    expect(first.entry).toMatchObject({ exerciseId: "rows", amount: "8", load: "5" });
  });

  it("records seconds for a timed exercise and explains invalid input without appending", () => {
    const opened = run(
      init(session),
      { kind: "pick", exerciseId: "hold", unit: "seconds", currentUnit: "reps" },
      { kind: "input", field: "amount", text: "45,5" },
    ).model;

    expect(
      update(opened, { kind: "save-set", setId: "y", unit: "seconds", session }).commands,
    ).toMatchObject([{ drafts: [{ payload: { exerciseId: "hold", seconds: 45.5 } }] }]);

    const invalid = update(opened, { kind: "save-set", setId: "y", unit: "reps", session });
    expect(invalid.commands).toEqual([]);
    expect(invalid.model.error).toBe("Set 2: reps are whole numbers.");

    const unknown = update(opened, { kind: "save-set", setId: "y", unit: null, session });
    expect(unknown.model.error).toBe("Set 2: choose an exercise.");
  });

  it("keeps the entry when saving fails and ignores stale completions", () => {
    const sending = run(
      init(running()),
      { kind: "pick", exerciseId: "e1", unit: "reps", currentUnit: null },
      { kind: "input", field: "amount", text: "8" },
      { kind: "save-set", setId: "y", unit: "reps", session: running() },
    ).model;

    expect(update(sending, { kind: "appended", requestId: 7 }).model).toBe(sending);

    const failed = update(sending, { kind: "append-failed", requestId: 1, error: "Disk full" });
    expect(failed.model).toMatchObject({
      pending: null,
      error: "Disk full",
      entry: { amount: "8" },
    });
    // The late success of the failed request changes nothing.
    expect(update(failed.model, { kind: "appended", requestId: 1 }).model).toBe(failed.model);
  });

  it("refuses a set when the session ended elsewhere or was left open", () => {
    const entering = run(init(running()), {
      kind: "pick",
      exerciseId: "e1",
      unit: "reps",
      currentUnit: null,
    }).model;

    expect(
      update(entering, { kind: "save-set", setId: "y", unit: "reps", session: null }).model.error,
    ).toMatch(/has ended/);
    expect(
      update(entering, {
        kind: "save-set",
        setId: "y",
        unit: "reps",
        session: running({ stale: true }),
      }).model.error,
    ).toMatch(/left open/);
  });
});

describe("focus during a session", () => {
  it("stores a focus change as an event", () => {
    const session = running({ focusTrackIds: ["hang"] });

    expect(
      update(init(session), { kind: "focus-toggle", trackId: "pull", session }).commands,
    ).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          {
            type: "training.session-focus-set",
            payload: { sessionId: "s1", focusTrackIds: ["hang", "pull"] },
          },
        ],
      },
    ]);
  });
});

describe("ending a session", () => {
  const session = running({
    sets: [
      saved("x", "e1", null, "2026-12-10T18:10:00+01:00"),
      saved("y", "e1", null, "2026-12-10T18:46:00+01:00"),
    ],
  });

  const now = Date.parse("2026-12-10T18:46:00+01:00");

  it("finishes now and announces the length once stored", () => {
    const { model, commands } = run(init(session), { kind: "finish", now, session });

    expect(commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [{ type: "training.session-finished", payload: { sessionId: "s1" } }],
      },
    ]);
    expect(run(model, { kind: "appended", requestId: 1 }).commands).toEqual([
      { kind: "announce", text: "Session finished · 42 min" },
      { kind: "leave" },
    ]);
  });

  it("needs a saved set and no half-entered one", () => {
    expect(update(init(running()), { kind: "finish", now, session: running() }).model.error).toBe(
      "Save at least one set, or discard the session.",
    );

    const typing = update(init(session), { kind: "input", field: "amount", text: "5" }).model;

    expect(update(typing, { kind: "finish", now, session }).model.error).toMatch(/Save the set/);

    // The untouched next set, open with the previous exercise, does not hold the session open.
    expect(update(init(session), { kind: "finish", now, session }).commands).toHaveLength(1);
  });

  it("finishes a stale session at its last set and drops the set left typed in it", () => {
    const stale = { ...session!, stale: true };

    const restored = init(stale, {
      sessionId: "s1",
      entry: { exerciseId: "e1", amount: "12", load: "", rpe: "", note: "" },
    });

    expect(hasInput(restored.entry)).toBe(true);
    const finishing = run(restored, { kind: "finish", now: now + 20 * 3600000, session: stale });
    expect(finishing.commands).toMatchObject([{ kind: "append" }]);
    expect(run(finishing.model, { kind: "appended", requestId: 1 }).model.entry).toBeNull();
  });

  it("finishes a stale session at its last set", () => {
    const stale = { ...session!, stale: true };

    const { model, commands } = run(init(stale), {
      kind: "finish",
      now: now + 20 * 3600000,
      session: stale,
    });

    expect(commands).toMatchObject([{ drafts: [{ occurredAt: "2026-12-10T18:46:00+01:00" }] }]);
    expect(run(model, { kind: "appended", requestId: 1 }).commands[0]).toEqual({
      kind: "announce",
      text: "Session finished · 42 min",
    });
  });

  it("discards after confirming: voids every set and ends at the start", () => {
    expect(update(init(session), { kind: "discard-confirm", session }).commands).toEqual([]);

    const { commands } = run(
      init(session),
      { kind: "discard-open" },
      { kind: "discard-confirm", session },
      { kind: "discard-confirm", session },
    );

    expect(commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          { type: "training.set-voided", payload: { setId: "x" } },
          { type: "training.set-voided", payload: { setId: "y" } },
          {
            type: "training.session-finished",
            payload: { sessionId: "s1" },
            occurredAt: "2026-12-10T18:04:00.000+01:00",
          },
        ],
      },
    ]);
  });
});

describe("the set being entered survives a reload", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  it("restores the stored entry of the same session only", () => {
    const typed = run(
      init(session),
      { kind: "input", field: "amount", text: "7" },
      { kind: "input", field: "rpe", text: "8" },
    ).model;

    // The adapter stores it as JSON and validates it when reading it back.
    const stored = parseStoredEntry(JSON.parse(JSON.stringify(storedEntry(typed, session))));
    expect(init(session, stored).entry).toEqual(typed.entry);
    expect(init(running({ id: "other" }), stored).entry).toMatchObject({ amount: "" });
    expect(init(null, stored).entry).toBeNull();
  });

  it("ignores stored values of the wrong shape and clears the slot when nothing is entered", () => {
    expect(parseStoredEntry({ sessionId: "s1", entry: { amount: 8 } })).toBeNull();
    expect(parseStoredEntry("broken")).toBeNull();
    expect(storedEntry(update(init(session), { kind: "cancel-set" }).model, session)).toBeNull();
    expect(storedEntry(init(session), null)).toBeNull();
  });
});
