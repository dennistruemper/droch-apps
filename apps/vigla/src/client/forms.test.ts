import { describe, expect, it } from "vitest";
import { project, stampEvents, type EventDraft, type Goal } from "../domain/index.ts";
import { exerciseEvents, goalEvents, sessionEvents, type SetRow } from "./forms.ts";

const row = (extra: Partial<SetRow> = {}): SetRow => ({
  key: "a",
  exerciseId: "e1",
  unit: "reps",
  amount: "12",
  load: "",
  rpe: "",
  note: "",
  ...extra,
});

describe("session log", () => {
  const ids = { sessionId: "s", setIds: ["x", "y"] };
  const clock = { time: "18:30:00", offsetMinutes: 60 };

  it("encodes the date and length as the domain times of start and finish", () => {
    const result = sessionEvents(
      {
        date: "2026-12-04",
        minutes: "35",
        rows: [
          row(),
          row({ unit: "seconds", amount: "45,5", load: "−10", rpe: "7", note: " band " }),
        ],
      },
      ids,
      clock,
    );

    expect(result).toEqual({
      ok: true,
      value: [
        {
          type: "training.session-started",
          payload: { sessionId: "s" },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          type: "training.set-logged",
          payload: { setId: "x", sessionId: "s", exerciseId: "e1", reps: 12 },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          type: "training.set-logged",
          payload: {
            setId: "y",
            sessionId: "s",
            exerciseId: "e1",
            seconds: 45.5,
            loadKg: -10,
            rpe: 7,
            note: "band",
          },
          occurredAt: "2026-12-04T18:30:00.000+01:00",
        },
        {
          type: "training.session-finished",
          payload: { sessionId: "s" },
          occurredAt: "2026-12-04T19:05:00.000+01:00",
        },
      ],
    });
  });

  it.each([
    [{ minutes: "0" }, /minutes/],
    [{ rows: [] }, /at least one set/],
    [{ rows: [row({ amount: "" })] }, /Set 1: enter reps/],
    [{ rows: [row({ amount: "2.5" })] }, /whole numbers/],
    [{ rows: [row({ exerciseId: "" })] }, /exercise/],
    [{ rows: [row({ load: "heavy" })] }, /kilograms/],
  ])("explains invalid input %#", (change, error) => {
    const result = sessionEvents(
      { date: "2026-12-04", minutes: "30", rows: [row()], ...change },
      ids,
      clock,
    );

    expect(result.ok ? "" : result.error).toMatch(error);
  });
});

describe("goal editor", () => {
  const goal: Goal = {
    id: "g",
    trackId: "t",
    target: 40,
    targetDate: "2027-03-01",
    baselineResultId: null,
    setOn: "2026-09-01",
    setAt: "0000000000001:0000:phone001",
    status: { kind: "active" },
  };

  it("sets a new goal and emits only changed fields for an existing one", () => {
    expect(
      goalEvents({ trackId: "t", target: "12", targetDate: "", baselineResultId: "" }, null, "new"),
    ).toEqual({
      ok: true,
      value: [{ type: "goal.set", payload: { goalId: "new", trackId: "t", target: 12 } }],
    });
    expect(
      goalEvents(
        { trackId: "t", target: "40", targetDate: "2027-03-01", baselineResultId: "" },
        goal,
        "x",
      ),
    ).toEqual({ ok: true, value: [] });
    expect(
      goalEvents({ trackId: "t", target: "45", targetDate: "", baselineResultId: "r1" }, goal, "x"),
    ).toEqual({
      ok: true,
      value: [
        {
          type: "goal.target-changed",
          payload: { goalId: "g", target: 45, targetDate: null, baselineResultId: "r1" },
        },
      ],
    });
    expect(
      goalEvents({ trackId: "t", target: "", targetDate: "", baselineResultId: "" }, goal, "x").ok,
    ).toBe(false);
  });
});

describe("exercise editor", () => {
  it("defines, renames and changes contributions as separate last-edit-wins facts", () => {
    const seed: EventDraft[] = [
      { type: "exercise.defined", payload: { exerciseId: "e", name: "Dead hangs" } },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "e", trackId: "hang", weight: "primary" },
      },
    ];

    const projection = project([
      ...stampEvents(
        {
          state: { wall: 0, counter: 0 },
          deviceId: "phone001",
          now: 1,
          occurredAt: "2026-12-06T10:00:00Z",
        },
        "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
        [
          {
            type: "track.defined",
            payload: {
              trackId: "hang",
              metricId: "m",
              variant: "standard",
              kind: "duration",
              unit: "s",
              direction: "higher",
              protocol: "",
            },
          },
          ...seed,
        ],
      ).events,
    ]);

    expect(
      exerciseEvents(projection, {
        exerciseId: "e",
        name: " Active hangs ",
        contributions: new Map([
          ["hang", null],
          ["pull", "secondary"],
        ]),
      }),
    ).toEqual({
      ok: true,
      value: [
        { type: "exercise.renamed", payload: { exerciseId: "e", name: "Active hangs" } },
        { type: "exercise.contribution-removed", payload: { exerciseId: "e", trackId: "hang" } },
        {
          type: "exercise.contribution-set",
          payload: { exerciseId: "e", trackId: "pull", weight: "secondary" },
        },
      ],
    });
    expect(
      exerciseEvents(projection, { exerciseId: "n", name: " ", contributions: new Map() }).ok,
    ).toBe(false);
  });
});
