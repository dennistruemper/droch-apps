import { describe, expect, it } from "vitest";
import { project, stampEvents, type EventDraft } from "../domain/index.ts";
import { exerciseEvents } from "./exercise-events.ts";
import { presetProjection, pushUps } from "./form-test-fixtures.ts";

describe("exercise editor", () => {
  it("defines, renames and changes contributions as separate last-edit-wins facts", () => {
    const seed: EventDraft[] = [
      {
        type: "exercise.defined",
        payload: { exerciseId: "e", name: "Dead hangs", equipment: [], unit: "reps" },
      },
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
          {
            type: "track.defined",
            payload: {
              trackId: "pull",
              metricId: "m",
              variant: "standard",
              kind: "reps",
              unit: "reps",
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
        equipment: [],
        unit: "reps",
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
      exerciseEvents(projection, {
        exerciseId: "n",
        name: " ",
        contributions: new Map([["hang", "primary"]]),
        equipment: [],
        unit: "reps",
      }).ok,
    ).toBe(false);
  });
});

describe("exercise goals and equipment", () => {
  const plank = "preset:exercise-plank";
  const exercise = presetProjection.exercises.get(plank)!;

  const edit = (contributions: [string, "primary" | "secondary" | null][], equipment = [[]]) =>
    exerciseEvents(presetProjection, {
      exerciseId: plank,
      name: exercise.name,
      contributions: new Map(contributions),
      equipment: equipment.filter((group) => group.length),
      unit: exercise.unit,
    });

  it("refuses an exercise without any linked goal", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Crawl",
        contributions: new Map(),
        equipment: [],
        unit: "reps",
      }),
    ).toEqual({ ok: false, error: "Link at least one goal, as full or half." });

    // Removing the last links is refused; replacing them is fine.
    const linked = [...exercise.contributions.keys()];
    expect(edit(linked.map((trackId) => [trackId, null])).ok).toBe(false);
    expect(
      edit([...linked.map((trackId): [string, null] => [trackId, null]), [pushUps, "primary"]]),
    ).toMatchObject({ ok: true });
  });

  it("stores equipment with the definition and changes it with its own event", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Ring rows",
        contributions: new Map([[pushUps, "secondary"]]),
        equipment: [
          ["rings-trx", "low-bar", "rings-trx"],
          ["low-bar", "rings-trx"],
        ],
        unit: "reps",
      }),
    ).toMatchObject({
      ok: true,
      value: [
        // Repeated kinds and groups collapse; kinds keep the catalogue order.
        { type: "exercise.defined", payload: { equipment: [["low-bar", "rings-trx"]] } },
        { type: "exercise.contribution-set" },
      ],
    });

    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank,
        name: exercise.name,
        contributions: new Map(),
        equipment: [["wall"]],
        unit: exercise.unit,
      }),
    ).toEqual({
      ok: true,
      value: [
        { type: "exercise.equipment-set", payload: { exerciseId: plank, equipment: [["wall"]] } },
      ],
    });

    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank,
        name: exercise.name,
        contributions: new Map(),
        equipment: [["wall"], []],
        unit: exercise.unit,
      }),
    ).toEqual({ ok: false, error: "Equipment 2: choose at least one item, or remove it." });
  });
});

describe("exercise unit", () => {
  const plank = presetProjection.exercises.get("preset:exercise-plank")!;

  it("stores the unit with a new exercise and changes it with its own event", () => {
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: "new",
        name: "Hollow hold",
        contributions: new Map([[pushUps, "secondary"]]),
        equipment: [],
        unit: "seconds",
      }),
    ).toMatchObject({ ok: true, value: [{ payload: { unit: "seconds" } }, {}] });

    expect(plank.unit).toBe("seconds");
    expect(
      exerciseEvents(presetProjection, {
        exerciseId: plank.id,
        name: plank.name,
        contributions: new Map(),
        equipment: [],
        unit: "reps",
      }),
    ).toEqual({
      ok: true,
      value: [{ type: "exercise.unit-set", payload: { exerciseId: plank.id, unit: "reps" } }],
    });
  });
});
