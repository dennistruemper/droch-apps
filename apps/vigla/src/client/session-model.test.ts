import { describe, expect, it } from "vitest";
import {
  canSave,
  hasInput,
  init,
  keepEntry,
  parseStoredEntries,
  parseStoredEntry,
  storedEntry,
  update as transition,
  type Command,
  type Message,
  type Model,
  type SessionContext,
} from "./session-model.ts";
import { leadInMs } from "./stopwatch.ts";

/** The transition without its `persist-draft` commands, which have their own tests. */
function update(model: Model, message: Message) {
  const next = transition(model, message);

  return {
    model: next.model,
    commands: next.commands.filter((command) => command.kind !== "persist-draft"),
  };
}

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

/** Apply messages in order and collect every command except `persist-draft`. */
function run(model: Model, ...messages: Message[]) {
  const commands: Command[] = [];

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
    expect(done.model.entry?.input).toMatchObject({ exerciseId: "", amount: "" });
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
    expect(init(running()).entry?.input).toMatchObject({ exerciseId: "", amount: "" });
    expect(
      init(running({ sets: [saved("x", "e1", -10, "2026-12-10T18:10:00+01:00")] })).entry?.input,
    ).toEqual({ exerciseId: "e1", amount: "", load: "-10", rpe: "", note: "" });
    // A stale session offers only Finish or Discard.
    expect(init(running({ stale: true })).entry).toBeNull();
  });
});

const T = Date.parse("2026-12-10T18:20:00+01:00");

const save = (session: SessionContext, unit: "reps" | "seconds" | null = "reps", setId = "y") =>
  ({ kind: "save-set", setId, unit, now: T, session }) as const;

describe("saving sets", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  it("saves now and opens the next set at once, with the same exercise and load, in the same tap", () => {
    const { model, commands } = run(
      init(session),
      { kind: "input", field: "amount", text: "8" },
      save(session),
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
      // Focus moves within the tap, so a phone keeps its keyboard open.
      { kind: "focus-entry" },
    ]);
    expect(model.entry?.input).toEqual({
      exerciseId: "e1",
      amount: "",
      load: "5",
      rpe: "",
      note: "",
    });

    // A second tap while saving writes nothing.
    expect(update(model, save(session, "reps", "z")).commands).toEqual([]);
    expect(run(model, { kind: "appended", requestId: 1 }).commands).toEqual([
      { kind: "announce", text: "Set 2 saved" },
    ]);
  });

  it("brings the set back when saving fails and ignores stale completions", () => {
    const sending = run(
      init(running()),
      { kind: "pick", exerciseId: "e1" },
      { kind: "input", field: "amount", text: "8" },
      save(running()),
    ).model;

    expect(update(sending, { kind: "appended", requestId: 7 }).model).toBe(sending);

    const failed = update(sending, { kind: "append-failed", requestId: 1, error: "Disk full" });
    expect(failed.model).toMatchObject({
      pending: null,
      error: { at: "entry", text: "Disk full" },
      entry: { input: { amount: "8" } },
    });
    // The late success of the failed request changes nothing.
    expect(update(failed.model, { kind: "appended", requestId: 1 }).model).toBe(failed.model);
  });

  it("clears everything typed when a chosen exercise changes, and keeps values typed before the first pick", () => {
    const typed = run(
      init(running({ sets: [saved("x", "push", 5, "2026-12-10T18:10:00+01:00")] })),
      { kind: "input", field: "amount", text: "12" },
      { kind: "input", field: "rpe", text: "8" },
      { kind: "input", field: "note", text: "slow" },
      { kind: "stopwatch-toggle", now: T },
    ).model;

    // Push-ups with 12 reps, +5 kg and 2 reps left must not become a 12 s dead hang with +5 kg.
    const changed = update(typed, { kind: "pick", exerciseId: "hang" });
    expect(changed.model.entry?.input).toEqual({
      exerciseId: "hang",
      amount: "",
      load: "",
      rpe: "",
      note: "",
    });
    expect(changed.model.entry?.stopwatch.running).toBe(false);
    expect(changed.commands).toEqual([{ kind: "focus-entry" }]);
    // Picking the same exercise changes nothing.
    expect(update(typed, { kind: "pick", exerciseId: "push" }).model.entry).toEqual(typed.entry);

    const first = run(
      init(running()),
      { kind: "input", field: "load", text: "5" },
      { kind: "input", field: "amount", text: "8" },
      { kind: "pick", exerciseId: "rows" },
    ).model;

    expect(first.entry?.input).toMatchObject({ exerciseId: "rows", amount: "8", load: "5" });
  });

  it("records seconds for a timed exercise and explains invalid input without appending", () => {
    const opened = run(
      init(session),
      { kind: "pick", exerciseId: "hold" },
      { kind: "input", field: "amount", text: "45,5" },
    ).model;

    expect(update(opened, save(session, "seconds")).commands).toMatchObject([
      { drafts: [{ payload: { exerciseId: "hold", seconds: 45.5 } }] },
      { kind: "focus-entry" },
    ]);

    const invalid = update(opened, save(session, "reps"));
    expect(invalid.commands).toEqual([
      { kind: "announce-error", text: "Set 2: reps are whole numbers." },
    ]);
    expect(invalid.model.error).toEqual({
      at: "entry",
      text: "Set 2: reps are whole numbers.",
      field: "amount",
    });
    expect(update(opened, save(session, null)).model.error?.text).toBe(
      "Set 2: choose an exercise.",
    );
    // Only an error about the amount marks its field.
    expect(update(opened, save(session, null)).model.error).not.toHaveProperty("field");
  });

  it("refuses a set when the session ended elsewhere or was left open", () => {
    const entering = update(init(running()), { kind: "pick", exerciseId: "e1" }).model;

    expect(update(entering, save(null)).model.error?.text).toMatch(/has ended/);
    expect(update(entering, save(running({ stale: true }))).model.error?.text).toMatch(/left open/);
  });
});

describe("cancelling a set", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  it("closes an untouched entry at once and opens it again with the previous exercise and load", () => {
    const cancelled = update(init(session), { kind: "cancel-set" }).model;

    expect(cancelled.entry).toBeNull();
    expect(run(cancelled, { kind: "add-set", session })).toMatchObject({
      model: { entry: { input: { exerciseId: "e1", load: "5", amount: "" } } },
      commands: [{ kind: "focus-entry" }],
    });
  });

  it("asks first when something was typed, including only a changed load", () => {
    for (const [field, text] of [
      ["amount", "8"],
      ["load", "7.5"],
      ["note", "grip"],
    ] as const) {
      const asked = run(init(session), { kind: "input", field, text }, { kind: "cancel-set" });

      expect(asked.model).toMatchObject({
        confirm: "cancel-set",
        entry: { input: { [field]: text } },
      });
      expect(update(asked.model, { kind: "keep" }).model.entry).toEqual(asked.model.entry);
      expect(update(asked.model, { kind: "cancel-set-confirm" }).model.entry).toBeNull();
    }

    // The prefilled load alone is not input.
    expect(hasInput(init(session).entry)).toBe(false);
  });
});

describe("the set stopwatch", () => {
  it("counts from the end of the lead-in, or from a second tap during it", () => {
    const started = update(init(running()), { kind: "stopwatch-toggle", now: T }).model;

    const amountAt = (model: Model, now: number) =>
      update(model, { kind: "stopwatch-toggle", now }).model.entry?.input.amount;

    expect(amountAt(started, T + leadInMs + 1000)).toBe("1");

    const skipped = update(started, { kind: "stopwatch-toggle", now: T + 2000 }).model;
    expect(skipped.entry?.stopwatch.running).toBe(true);
    expect(amountAt(skipped, T + 5000)).toBe("3");

    // Resuming a stopped time goes on at once.
    const resumed = run(
      skipped,
      { kind: "stopwatch-toggle", now: T + 5000 },
      { kind: "stopwatch-toggle", now: T + 9000 },
    ).model;

    expect(amountAt(resumed, T + 10_000)).toBe("4");
  });

  it("saves no zero when Save set is tapped during the lead-in", () => {
    const { model } = run(
      init(running()),
      { kind: "pick", exerciseId: "hold" },
      { kind: "stopwatch-toggle", now: T },
    );

    const refused = update(model, { ...save(running(), "seconds"), now: T + 1000 });
    expect(refused.commands).toEqual([
      { kind: "announce-error", text: "Set 1: enter the seconds." },
    ]);
    expect(refused.model.entry).toMatchObject({
      input: { amount: "" },
      stopwatch: { running: false, accumulatedMs: 0 },
    });
  });

  const session = running({ sets: [saved("x", "hang", null, "2026-12-10T18:10:00+01:00")] });

  it("fills the seconds when it stops and when Save set stops it", () => {
    const stopped = run(
      init(session),
      { kind: "stopwatch-toggle", now: T },
      { kind: "stopwatch-toggle", now: T + leadInMs + 31_240 },
    ).model;

    expect(stopped.entry?.input.amount).toBe("31.2");
    expect(hasInput(stopped.entry)).toBe(true);

    const running = update(init(session), {
      kind: "stopwatch-toggle",
      now: T - leadInMs - 12_000,
    }).model;

    expect(update(running, save(session, "seconds")).commands[0]).toMatchObject({
      drafts: [{ payload: { exerciseId: "hang", seconds: 12 } }],
    });
  });

  it("never overwrites typed seconds; clearing them hands the amount back", () => {
    const typed = run(
      init(session),
      { kind: "input", field: "amount", text: "40" },
      { kind: "stopwatch-toggle", now: T },
    ).model;

    expect(update(typed, save(session, "seconds")).commands[0]).toMatchObject({
      drafts: [{ payload: { seconds: 40 } }],
    });

    const cleared = run(
      typed,
      { kind: "input", field: "amount", text: "" },
      { kind: "stopwatch-toggle", now: T + leadInMs + 5000 },
    ).model;

    expect(cleared.entry?.input.amount).toBe("5");
    expect(run(cleared, { kind: "stopwatch-reset" }).model.entry).toMatchObject({
      input: { amount: "" },
      stopwatch: { running: false, accumulatedMs: 0 },
    });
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

  it("needs a saved set, shown next to Finish", () => {
    expect(
      update(init(running()), { kind: "finish", now, session: running() }).model.error,
    ).toEqual({ at: "end", text: "Save at least one set, or discard the session." });
    // The untouched next set, open with the previous exercise, does not hold the session open.
    expect(update(init(session), { kind: "finish", now, session }).commands).toHaveLength(1);
  });

  it("asks about a half-entered set, even one with only an RPE, and saves or discards it", () => {
    const asking = run(
      init(session),
      { kind: "input", field: "rpe", text: "8" },
      { kind: "finish", now, session },
    );

    expect(asking.commands).toEqual([]);
    expect(asking.model.confirm).toBe("finish");

    // Saving needs a valid set; the reason shows next to Finish.
    expect(
      update(asking.model, { ...save(session), kind: "finish-save", now }).model.error,
    ).toEqual({ at: "end", text: "Set 3: enter the reps.", field: "amount" });

    const typed = update(asking.model, { kind: "input", field: "amount", text: "6" }).model;
    const saving = update(typed, { ...save(session), kind: "finish-save", now });

    expect(saving.commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          {
            type: "training.set-logged",
            payload: { setId: "y", sessionId: "s1", exerciseId: "e1", reps: 6, rpe: 8 },
          },
          { type: "training.session-finished", payload: { sessionId: "s1" } },
        ],
      },
    ]);
    expect(run(saving.model, { kind: "appended", requestId: 1 }).commands[0]).toEqual({
      kind: "announce",
      text: "Set 3 saved · Session finished · 42 min",
    });

    expect(update(asking.model, { kind: "finish-discard", now, session }).commands).toMatchObject([
      { drafts: [{ type: "training.session-finished" }] },
    ]);
    expect(update(asking.model, { kind: "keep" }).model.confirm).toBeNull();
  });

  it("finishes a stale session at its last set and drops the set left typed in it", () => {
    const stale = { ...session!, stale: true };
    const restored = init(stale, parseStoredEntry({ sessionId: "s1", entry: typedEntry("12") }));

    expect(hasInput(restored.entry)).toBe(true);
    const finishing = run(restored, { kind: "finish", now: now + 20 * 3600000, session: stale });
    expect(finishing.commands).toMatchObject([
      { kind: "append", drafts: [{ occurredAt: "2026-12-10T18:46:00+01:00" }] },
    ]);
    expect(run(finishing.model, { kind: "appended", requestId: 1 })).toMatchObject({
      model: { entry: null },
      commands: [{ kind: "announce", text: "Session finished · 42 min" }, { kind: "leave" }],
    });
  });

  it("saves the set left typed in a stale session at its last set, then finishes there", () => {
    const later = now + 20 * 3600000;
    const stale = { ...session!, stale: true };
    const restored = init(stale, { sessionId: "s1", entry: typedEntry("12") });

    expect(canSave(restored.entry, "reps")).toBe(true);
    expect(update(restored, { ...save(stale), kind: "finish-save", now: later }).commands).toEqual([
      {
        kind: "append",
        requestId: 1,
        drafts: [
          {
            type: "training.set-logged",
            payload: { setId: "y", sessionId: "s1", exerciseId: "e1", reps: 12 },
            occurredAt: "2026-12-10T18:46:00+01:00",
          },
          {
            type: "training.session-finished",
            payload: { sessionId: "s1" },
            occurredAt: "2026-12-10T18:46:00+01:00",
          },
        ],
      },
    ]);

    // Without saved sets, both land at the session's start.
    const empty = running({ stale: true });
    expect(
      update(init(empty, { sessionId: "s1", entry: typedEntry("12") }), {
        ...save(empty),
        kind: "finish-save",
        now: later,
      }).commands,
    ).toMatchObject([
      {
        drafts: [
          { occurredAt: "2026-12-10T18:04:00.000+01:00" },
          { occurredAt: "2026-12-10T18:04:00.000+01:00" },
        ],
      },
    ]);
    // An incomplete set cannot be saved.
    expect(canSave(init(stale, { sessionId: "s1", entry: typedEntry("") }).entry, "reps")).toBe(
      false,
    );
  });

  it("discards the whole session once after confirming", () => {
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
        drafts: [{ type: "training.session-discarded", payload: { sessionId: "s1" } }],
      },
    ]);
  });
});

describe("the set being entered survives a reload", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  it("restores the stored entry of the same session only, with its prefill and stopwatch", () => {
    const typed = run(
      init(session),
      { kind: "input", field: "rpe", text: "8" },
      { kind: "stopwatch-toggle", now: T },
    ).model;

    // The adapter stores it as JSON and validates it when reading it back.
    const stored = parseStoredEntry(JSON.parse(JSON.stringify(storedEntry(typed))));
    expect(init(session, stored).entry).toEqual(typed.entry);
    expect(init(running({ id: "other" }), stored).entry?.input).toMatchObject({ rpe: "" });
    expect(init(null, stored).entry).toBeNull();
    // An entry stored before the prefill was kept still restores.
    expect(
      parseStoredEntry({ sessionId: "s1", entry: typedEntry("9").input })?.entry,
    ).toMatchObject({ input: { amount: "9" }, amountTyped: true });
  });

  it("ignores stored values of the wrong shape and clears the slot when nothing is entered", () => {
    expect(parseStoredEntry({ sessionId: "s1", entry: { amount: 8 } })).toBeNull();
    expect(parseStoredEntry("broken")).toBeNull();
    expect(storedEntry(update(init(session), { kind: "cancel-set" }).model)).toBeNull();
    expect(storedEntry(init(null))).toBeNull();
  });

  it("keeps entries per session, so another session or none never drops them", () => {
    const typed = update(init(session), { kind: "input", field: "rpe", text: "8" }).model;
    const other = running({ id: "s2" });
    const stored = keepEntry([], "s1", storedEntry(typed));

    // Another session with nothing typed leaves it alone.
    const both = keepEntry(
      stored,
      "s2",
      storedEntry(update(init(other), { kind: "cancel-set" }).model),
    );

    expect(both.map((item) => item.sessionId)).toEqual(["s1"]);

    const restored = parseStoredEntries(JSON.parse(JSON.stringify(both)));
    expect(
      init(
        session,
        restored.find((item) => item.sessionId === "s1"),
      ).entry,
    ).toEqual(typed.entry);
    // Clearing this session's entry removes only its own.
    const withOther = keepEntry(both, "s2", storedEntry(init(other)));
    const cleared = keepEntry(withOther, "s1", storedEntry({ ...typed, entry: null }));
    expect(cleared.map((item) => item.sessionId)).toEqual(["s2"]);
    // A single entry from before entries were kept per session still restores.
    expect(parseStoredEntries(storedEntry(typed))).toHaveLength(1);
    expect(parseStoredEntries([{ sessionId: "s1", entry: { amount: 8 } }])).toEqual([]);
  });
});

describe("a sent set is kept until it is stored", () => {
  const session = running({ sets: [saved("x", "e1", 5, "2026-12-10T18:10:00+01:00")] });

  const sent = () =>
    transition(
      update(init(session), { kind: "input", field: "amount", text: "8" }).model,
      save(session, "reps", "set-2"),
    );

  it("keeps the sent set on the device apart from the next entry, before the append", () => {
    const { model, commands } = sent();

    expect(commands[0]).toEqual({
      kind: "persist-draft",
      sessionId: "s1",
      draft: {
        sessionId: "s1",
        entry: model.entry,
        submitted: {
          setId: "set-2",
          entry: expect.objectContaining({ input: expect.objectContaining({ amount: "8" }) }),
        },
      },
    });
    expect(commands[1]).toMatchObject({ kind: "append" });

    // Once stored, only the next entry stays on the device.
    const done = transition(model, { kind: "appended", requestId: 1 });
    expect(done.commands[0]).toEqual({
      kind: "persist-draft",
      sessionId: "s1",
      draft: { sessionId: "s1", entry: model.entry },
    });
  });

  it("brings a failed set back into an untouched next entry", () => {
    const failed = update(sent().model, {
      kind: "append-failed",
      requestId: 1,
      error: "Disk full",
    });

    expect(failed.model).toMatchObject({
      submitted: null,
      entry: { input: { amount: "8" } },
      error: { at: "entry", text: "Disk full" },
    });
    expect(failed.commands).toContainEqual({ kind: "announce-error", text: "Disk full" });
  });

  it("keeps a failed set apart when the next set was already typed, until saved again or discarded", () => {
    const typing = update(sent().model, { kind: "input", field: "amount", text: "6" }).model;

    const failing = update(typing, {
      kind: "append-failed",
      requestId: 1,
      error: "Disk full",
    });

    const failed = failing.model;
    expect(failing.commands).toContainEqual({ kind: "announce-error", text: "Disk full" });

    expect(failed.entry?.input.amount).toBe("6");
    expect(failed.submitted).toMatchObject({
      setId: "set-2",
      number: 2,
      status: { kind: "failed", error: "Disk full" },
    });

    // The next set and Finish wait until the failed one is resolved.
    expect(update(failed, save(session, "reps", "set-3")).commands).toEqual([
      { kind: "announce-error", text: "Save set 2 again or discard it first." },
    ]);
    expect(update(failed, { kind: "finish", now: T, session }).commands).toEqual([
      { kind: "announce-error", text: "Save set 2 again or discard it first." },
    ]);

    const again = update(failed, { kind: "retry-submitted", unit: "reps", session });
    expect(again.commands).toEqual([
      {
        kind: "append",
        requestId: 2,
        drafts: [
          {
            type: "training.set-logged",
            payload: { setId: "set-2", sessionId: "s1", exerciseId: "e1", reps: 8, loadKg: 5 },
          },
        ],
      },
    ]);
    expect(update(again.model, { kind: "appended", requestId: 2 }).model).toMatchObject({
      submitted: null,
      entry: { input: { amount: "6" } },
    });

    const dropped = update(failed, { kind: "drop-submitted" }).model;
    expect(dropped).toMatchObject({ submitted: null, entry: { input: { amount: "6" } } });
  });

  it("after a reload, keeps a sent set that was stored and restores one that was not", () => {
    const stored = parseStoredEntry(JSON.parse(JSON.stringify(storedEntry(sent().model))));

    // The append committed: the set is in the log, nothing is saved twice.
    const committed = running({
      sets: [...session!.sets, saved("set-2", "e1", 5, "2026-12-10T18:20:00+01:00")],
    });

    expect(init(committed, stored)).toMatchObject({ submitted: null, error: null });
    expect(init(committed, stored).entry?.input.amount).toBe("");

    // It did not: the set comes back into the untouched next entry.
    expect(init(session, stored)).toMatchObject({
      submitted: null,
      entry: { input: { amount: "8" } },
    });

    // With the next set typed, it waits apart instead of replacing that input.
    const typed = update(sent().model, { kind: "input", field: "amount", text: "6" }).model;

    const restored = init(
      session,
      parseStoredEntry(JSON.parse(JSON.stringify(storedEntry(typed)))),
    );

    expect(restored.entry?.input.amount).toBe("6");
    expect(restored.submitted).toMatchObject({ setId: "set-2", status: { kind: "failed" } });
  });
});

function typedEntry(amount: string) {
  return {
    input: { exerciseId: "e1", amount, load: "", rpe: "", note: "" },
    prefillLoad: "",
    stopwatch: { running: false, since: 0, accumulatedMs: 0 },
    amountTyped: !!amount,
  };
}
