import { describe, expect, it } from "vitest";
import { assertValidDrafts } from "../domain/index.ts";
import { addedSetEvents, sessionEvents, setCorrectionEvents } from "./set-events.ts";
import { row, unitOf } from "./form-test-fixtures.ts";

describe("past session log", () => {
  const ids = { sessionId: "s", setIds: ["x", "y"] };
  const clock = { time: "18:30:00", offsetMinutes: 60 };

  it("keeps a session without a start time on its date shortly after midnight", () => {
    const result = sessionEvents(
      { date: "2026-12-04", minutes: "60", rows: [row()] },
      ids,
      { time: "00:10:00", offsetMinutes: 60 },
      unitOf,
    );

    expect(result.ok && [result.value[0]!.occurredAt, result.value.at(-1)!.occurredAt]).toEqual([
      "2026-12-04T00:00:00.000+01:00",
      "2026-12-04T01:00:00.000+01:00",
    ]);
  });

  it("encodes the date and length as the domain times of start and finish", () => {
    const result = sessionEvents(
      {
        date: "2026-12-04",
        minutes: "35",
        rows: [
          row(),
          row({ exerciseId: "h1", amount: "45,5", load: "−10", rpe: "7", note: " band " }),
        ],
      },
      ids,
      clock,
      unitOf,
    );

    expect(result).toEqual({
      ok: true,
      value: [
        {
          // No start time typed: it ends at the clock time and starts its length earlier.
          type: "training.session-started",
          payload: { sessionId: "s", timeUnknown: true },
          occurredAt: "2026-12-04T17:55:00.000+01:00",
        },
        {
          type: "training.set-logged",
          payload: { setId: "x", sessionId: "s", exerciseId: "e1", reps: 12 },
          occurredAt: "2026-12-04T17:55:00.000+01:00",
        },
        {
          // The exercise decides the unit: a hold records seconds.
          type: "training.set-logged",
          payload: {
            setId: "y",
            sessionId: "s",
            exerciseId: "h1",
            seconds: 45.5,
            loadKg: -10,
            rpe: 7,
            note: "band",
          },
          occurredAt: "2026-12-04T17:55:00.000+01:00",
        },
        {
          type: "training.session-finished",
          payload: { sessionId: "s" },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
      ],
    });
  });

  it("uses a typed start time instead of the clock and rejects a malformed one", () => {
    const input = { date: "2026-12-04", time: "07:15", minutes: "20", rows: [row()] };
    const result = sessionEvents(input, ids, clock, unitOf);

    expect(result.ok && result.value.map((event) => [event.occurredAt, event.payload])).toEqual([
      ["2026-12-04T07:15:00.000+01:00", { sessionId: "s" }],
      ["2026-12-04T07:15:00.000+01:00", expect.objectContaining({ setId: "x" })],
      ["2026-12-04T07:35:00.000+01:00", { sessionId: "s" }],
    ]);
    expect(sessionEvents({ ...input, time: "7.15" }, ids, clock, unitOf)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/start time/),
    });
  });

  it.each([
    [{ date: "" }, /Choose a date/],
    [{ minutes: "0" }, /minutes/],
    [{ minutes: "601" }, /minutes/],
    [{ rows: [] }, /at least one set/],
    [{ rows: [row({ amount: "" })] }, /Set 1: enter the reps/],
    [{ rows: [row({ amount: "2.5" })] }, /whole numbers/],
    [{ rows: [row({ exerciseId: "" })] }, /Set 1: choose an exercise/],
    [{ rows: [row({ exerciseId: "gone" })] }, /Set 1: choose an exercise/],
    [{ rows: [row(), row({ load: "heavy" })] }, /Set 2: extra load/],
    [{ rows: [row({ amount: "15000" })] }, /reps from 0 to 10000/],
  ])("explains invalid input %#", (change, error) => {
    const result = sessionEvents(
      { date: "2026-12-04", minutes: "30", rows: [row()], ...change },
      ids,
      clock,
      unitOf,
    );

    expect(result.ok ? "" : result.error).toMatch(error);
  });
});

describe("set corrections", () => {
  const set = {
    id: "x",
    amount: { kind: "reps" as const, reps: 8 },
    loadKg: 5,
    rpe: null,
    note: "slow",
  };

  it("emits only changed fields, in the set's own unit, and nothing when unchanged", () => {
    expect(setCorrectionEvents(set, { amount: "8", load: "5", rpe: "", note: "slow" })).toEqual({
      ok: true,
      value: [],
    });
    expect(setCorrectionEvents(set, { amount: "10", load: "", rpe: "7", note: "" })).toEqual({
      ok: true,
      value: [
        {
          type: "training.set-corrected",
          payload: { setId: "x", reps: 10, loadKg: null, rpe: 7, note: null },
        },
      ],
    });
    expect(setCorrectionEvents(set, { amount: "8.5", load: "5", rpe: "", note: "slow" })).toEqual({
      ok: false,
      error: "Reps are whole numbers.",
      field: "amount",
    });
  });
});

describe("adding a set to a finished session", () => {
  const input = { exerciseId: "e1", amount: "8", load: "", rpe: "", note: "" };

  it("logs it at the session's end, so the session keeps its day and length", () => {
    const result = addedSetEvents(
      input,
      "reps",
      { id: "s1", finishedAt: "2026-12-08T19:10:00+01:00" },
      "set-9",
    );

    expect(result).toEqual({
      ok: true,
      value: [
        {
          type: "training.set-logged",
          payload: { setId: "set-9", sessionId: "s1", exerciseId: "e1", reps: 8 },
          occurredAt: "2026-12-08T19:10:00+01:00",
        },
      ],
    });
    assertValidDrafts(result.ok ? result.value : []);
  });

  it("checks the set like Save set and refuses a running session", () => {
    expect(
      addedSetEvents(
        { ...input, amount: "" },
        "reps",
        { id: "s1", finishedAt: "2026-12-08T19:10:00+01:00" },
        "x",
        "Set 4: ",
      ),
    ).toEqual({ ok: false, error: "Set 4: enter the reps.", field: "amount" });
    expect(addedSetEvents(input, "reps", { id: "s1", finishedAt: null }, "x").ok).toBe(false);
  });
});
