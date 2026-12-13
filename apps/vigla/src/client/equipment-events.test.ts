import { describe, expect, it } from "vitest";
import {
  equipmentItemEvents,
  equipmentPresetEvents,
  todayEquipmentEvents,
} from "./equipment-events.ts";
import { seeded } from "./form-test-fixtures.ts";

describe("equipment forms", () => {
  const items = seeded([
    { type: "equipment.added", payload: { equipmentId: "kb", kind: "kettlebell", name: "KB" } },
    { type: "equipment.added", payload: { equipmentId: "wall", kind: "wall", name: "Wall" } },
  ]);

  it("weighs only kettlebells and dumbbells and fixes the kind once added", () => {
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "wall", name: "Wall", loadKg: "10" }),
    ).toEqual({
      ok: true,
      value: [
        { type: "equipment.added", payload: { equipmentId: "n", kind: "wall", name: "Wall" } },
      ],
    });
    expect(
      equipmentItemEvents(items, { equipmentId: "kb", kind: "wall", name: "KB", loadKg: "12,5" }),
    ).toEqual({
      ok: true,
      value: [
        { type: "equipment.changed", payload: { equipmentId: "kb", name: "KB", loadKg: 12.5 } },
      ],
    });
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "dumbbell", name: "DB", loadKg: "0" })
        .ok,
    ).toBe(false);
    expect(
      equipmentItemEvents(items, { equipmentId: "n", kind: "", name: "Thing", loadKg: "" }).ok,
    ).toBe(false);
  });

  it("keeps presets and today's selection to existing items", () => {
    expect(
      equipmentPresetEvents(items, { presetId: "p", name: "Home", equipmentIds: ["gone"] }).ok,
    ).toBe(false);
    expect(
      equipmentPresetEvents(items, { presetId: "p", name: " Home ", equipmentIds: ["wall", "kb"] }),
    ).toEqual({
      ok: true,
      value: [
        {
          type: "equipment.preset-defined",
          payload: { presetId: "p", name: "Home", equipmentIds: ["kb", "wall"] },
        },
      ],
    });
    // An empty selection clears the filter and never names a preset.
    expect(todayEquipmentEvents(items, { equipmentIds: ["gone"], presetId: "p" })).toEqual({
      ok: true,
      value: [{ type: "equipment.today-set", payload: { equipmentIds: [] } }],
    });
  });
});
