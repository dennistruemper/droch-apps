import { describe, expect, it } from "vitest";
import { fitsEquipment, filterExercises, todayEquipment } from "./equipment.ts";
import { assertValidDrafts, stampEvents, type EquipmentKind, type EventDraft } from "./events.ts";
import { exercisePresets, missingPresetEvents, presetEvents, presets } from "./presets.ts";
import { project } from "./projection.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

/** One device writing events with its own clock. */
function device(deviceId: string, start: number) {
  let state = { wall: 0, counter: 0 };
  let now = start;

  return (drafts: EventDraft[], occurredAt = "2026-12-10T10:00:00+01:00") => {
    now += 1000;
    const stamped = stampEvents({ state, deviceId, now, occurredAt }, actorId, drafts);
    state = stamped.state;

    return stamped.events;
  };
}

const kinds = (...list: EquipmentKind[]) => new Set(list);

describe("equipment requirements", () => {
  it("needs one kind of every group, and the floor is always there", () => {
    const towelHang: EquipmentKind[][] = [["pull-up-bar"], ["towel"]];
    const rows: EquipmentKind[][] = [["low-bar", "rings-trx"]];

    expect(fitsEquipment([], kinds())).toBe(true);
    expect(fitsEquipment(towelHang, kinds("pull-up-bar"))).toBe(false);
    expect(fitsEquipment(towelHang, kinds("pull-up-bar", "towel"))).toBe(true);
    expect(fitsEquipment(rows, kinds("rings-trx"))).toBe(true);
    expect(fitsEquipment(rows, kinds("pull-up-bar", "towel"))).toBe(false);
  });
});

describe("today's equipment", () => {
  const phone = device("phone001", 1_800_000_000_000);

  const base = phone([
    ...presetEvents(),
    { type: "equipment.added", payload: { equipmentId: "bar", kind: "pull-up-bar", name: "Bar" } },
    {
      type: "equipment.added",
      payload: { equipmentId: "kb", kind: "kettlebell", name: "Kettlebell", loadKg: 12 },
    },
    {
      type: "equipment.preset-defined",
      payload: { presetId: "gym", name: "Gym", equipmentIds: ["bar", "kb"] },
    },
  ]);

  const today = "2026-12-10";

  it("shows every exercise without a selection or after Clear", () => {
    const none = filterExercises(project(base), today);
    expect(none.active).toBe(false);
    expect(none.hidden).toEqual([]);
    expect(none.shown).toHaveLength(exercisePresets.length);

    const cleared = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: [] } }]),
    ]);

    expect(filterExercises(cleared, today).active).toBe(false);
  });

  it("keeps only exercises whose groups are all satisfied", () => {
    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
    ]);

    const filter = filterExercises(projection, today);
    const shown = filter.shown.map((exercise) => exercise.name);
    expect(filter.active).toBe(true);
    // Floor-only exercises stay; a bar alone is not enough for the towel hang.
    expect(shown).toEqual(expect.arrayContaining(["Push-ups", "Dead hang", "Pull-ups"]));
    expect(shown).not.toContain("Towel hang");
    expect(shown).not.toContain("Goblet squat");
    expect(filter.shown.length + filter.hidden.length).toBe(exercisePresets.length);
  });

  it("shows only exercises that need nothing for Floor only", () => {
    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: [], floorOnly: true } }]),
    ]);

    const filter = filterExercises(projection, today);
    expect(filter.active).toBe(true);
    expect(filter.shown.map((exercise) => exercise.name)).toContain("Push-ups");
    expect(filter.shown.every((exercise) => exercise.equipment.length === 0)).toBe(true);
    expect(filter.hidden.map((exercise) => exercise.name)).toContain("Pull-ups");
    expect(todayEquipment(projection, today)).toMatchObject({ floorOnly: true, equipmentIds: [] });
  });

  it("applies a selection only on the day it was made", () => {
    const projection = project([
      ...base,
      ...phone(
        [{ type: "equipment.today-set", payload: { equipmentIds: ["bar"], presetId: "gym" } }],
        "2026-12-09T18:00:00+01:00",
      ),
    ]);

    expect(todayEquipment(projection, "2026-12-09")).toEqual({
      floorOnly: false,
      equipmentIds: ["bar"],
      presetId: "gym",
    });
    expect(todayEquipment(projection, today)).toEqual({
      floorOnly: false,
      equipmentIds: [],
      presetId: null,
    });
  });

  it("uses the last selection by HLC, whatever order devices sync in", () => {
    // The laptop writes later than every phone event in this file.
    const laptop = device("laptop01", 1_900_000_000_000);
    const early = phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]);

    const late = laptop([
      { type: "equipment.today-set", payload: { equipmentIds: ["kb"], presetId: "gym" } },
    ]);

    for (const order of [
      [...base, ...early, ...late],
      [...late, ...base, ...early],
    ])
      expect(project(order).equipmentSelection).toMatchObject({
        equipmentIds: ["kb"],
        presetId: "gym",
      });
  });

  it("drops removed items from presets and the selection without further events", () => {
    const projection = project([
      ...base,
      ...phone([
        { type: "equipment.today-set", payload: { equipmentIds: ["bar", "kb"], presetId: "gym" } },
        { type: "equipment.removed", payload: { equipmentId: "kb" } },
        // A removed item stays removed, also against a late add or change.
        {
          type: "equipment.added",
          payload: { equipmentId: "kb", kind: "kettlebell", name: "Kettlebell" },
        },
        { type: "equipment.changed", payload: { equipmentId: "kb", name: "KB" } },
      ]),
    ]);

    expect([...projection.equipment.keys()]).toEqual(["bar"]);
    expect(projection.equipmentPresets.get("gym")?.equipmentIds).toEqual(["bar"]);
    expect(projection.equipmentSelection?.equipmentIds).toEqual(["bar"]);
    expect(projection.orphans).toEqual([]);

    const withoutPreset = project([
      ...base,
      ...phone([
        { type: "equipment.today-set", payload: { equipmentIds: ["bar"], presetId: "gym" } },
        { type: "equipment.preset-removed", payload: { presetId: "gym" } },
      ]),
    ]);

    expect(withoutPreset.equipmentSelection).toMatchObject({
      equipmentIds: ["bar"],
      presetId: null,
    });
  });

  it("changes items and presets by last edit", () => {
    const projection = project([
      ...base,
      ...phone([
        { type: "equipment.changed", payload: { equipmentId: "kb", name: "Bell", loadKg: 16 } },
        {
          type: "equipment.preset-changed",
          payload: { presetId: "gym", name: "Park", equipmentIds: ["bar"] },
        },
        // A repeated definition changes nothing.
        {
          type: "equipment.preset-defined",
          payload: { presetId: "gym", name: "Gym", equipmentIds: ["kb"] },
        },
      ]),
    ]);

    expect(projection.equipment.get("kb")).toMatchObject({ name: "Bell", loadKg: 16 });
    expect(projection.equipmentPresets.get("gym")).toMatchObject({
      name: "Park",
      equipmentIds: ["bar"],
    });
  });
});

describe("exercise presets", () => {
  const trackIds = new Set(presets.map((preset) => preset.track.trackId));

  it("have unique IDs and names and pay onto at least one preset goal", () => {
    expect(new Set(exercisePresets.map((entry) => entry.id)).size).toBe(exercisePresets.length);
    expect(new Set(exercisePresets.map((entry) => entry.name)).size).toBe(exercisePresets.length);

    for (const entry of exercisePresets) expect(Object.keys(entry.goals).length).toBeGreaterThan(0);
    expect(() => assertValidDrafts(presetEvents())).not.toThrow();
  });

  it("include every test movement, linked fully to its own goal", () => {
    const projection = project(device("phone001", 1)(presetEvents()));

    const withoutFullExercise = [...trackIds].filter(
      (trackId) =>
        ![...projection.exercises.values()].some(
          (exercise) => exercise.contributions.get(trackId) === "primary",
        ),
    );

    expect(withoutFullExercise).toEqual([]);
  });

  it("seed only what an existing log lacks, without undoing the user's edits", () => {
    const phone = device("phone001", 1_800_000_000_000);
    // A log from before exercise presets: goals only, one archived own "Lunges".
    const goalsOnly = presetEvents().filter((draft) => !draft.type.startsWith("exercise."));

    const older = phone([
      ...goalsOnly,
      {
        type: "exercise.defined",
        payload: { exerciseId: "own", name: "lunges", equipment: [], unit: "reps" },
      },
    ]);

    const missing = missingPresetEvents(project(older));
    const defined = missing.filter((draft) => draft.type === "exercise.defined");
    expect(missing.some((draft) => draft.type === "track.defined")).toBe(false);
    // The user's own exercise with the same name is not duplicated.
    expect(defined).toHaveLength(exercisePresets.length - 1);

    const seeded = [
      ...older,
      ...phone(missing),
      ...phone([
        { type: "exercise.archived", payload: { exerciseId: "preset:exercise-plank" } },
        {
          type: "exercise.contribution-removed",
          payload: { exerciseId: "preset:exercise-dips", trackId: "preset:push-up-standard" },
        },
      ]),
    ];

    expect(missingPresetEvents(project(seeded))).toEqual([]);
    expect(missingPresetEvents(null)).toEqual(presetEvents());
  });
});
