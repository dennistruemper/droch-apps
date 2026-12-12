import {
  equipmentKinds,
  limits,
  weightedEquipmentKinds,
  type EventDraft,
  type Projection,
} from "../domain/index.ts";
import { parseNumber, type Checked } from "./form-check.ts";

/** Add or change one of the user's equipment items. The kind is fixed once added. */
export function equipmentItemEvents(
  projection: Projection,
  input: { equipmentId: string; kind: string; name: string; loadKg: string },
): Checked<EventDraft[]> {
  const existing = projection.equipment.get(input.equipmentId);
  const kind = existing?.kind ?? equipmentKinds.find((entry) => entry === input.kind);

  if (!kind) return { ok: false, error: "Choose what kind of equipment this is." };
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const weighted = weightedEquipmentKinds.includes(kind);
  const loadKg = weighted && input.loadKg.trim() ? parseNumber(input.loadKg) : null;

  if (loadKg !== null && (!Number.isFinite(loadKg) || loadKg <= 0 || loadKg > limits.loadKg))
    return { ok: false, error: `Enter a weight above 0 and up to ${limits.loadKg} kg.` };
  const load = loadKg === null ? {} : { loadKg };

  if (!existing) {
    if (projection.equipment.size >= limits.equipmentItems)
      return { ok: false, error: `Keep up to ${limits.equipmentItems} items.` };

    return {
      ok: true,
      value: [
        {
          type: "equipment.added",
          payload: { equipmentId: input.equipmentId, kind, name, ...load },
        },
      ],
    };
  }

  if (existing.name === name && existing.loadKg === loadKg) return { ok: true, value: [] };

  return {
    ok: true,
    value: [
      { type: "equipment.changed", payload: { equipmentId: input.equipmentId, name, ...load } },
    ],
  };
}

/** Define or change a named equipment preset such as "Gym". */
export function equipmentPresetEvents(
  projection: Projection,
  input: { presetId: string; name: string; equipmentIds: readonly string[] },
): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };

  const equipmentIds = [...projection.equipment.keys()].filter((id) =>
    input.equipmentIds.includes(id),
  );

  if (!equipmentIds.length) return { ok: false, error: "Choose at least one item." };
  const existing = projection.equipmentPresets.get(input.presetId);
  const payload = { presetId: input.presetId, name, equipmentIds };

  if (!existing) return { ok: true, value: [{ type: "equipment.preset-defined", payload }] };

  if (existing.name === name && existing.equipmentIds.join() === equipmentIds.join())
    return { ok: true, value: [] };

  return { ok: true, value: [{ type: "equipment.preset-changed", payload }] };
}

/**
 * Save today's equipment; an empty selection clears the filter. "Floor only" selects
 * no items and shows only exercises that need nothing but the floor.
 */
export function todayEquipmentEvents(
  projection: Projection,
  input: { equipmentIds: readonly string[]; presetId: string | null; floorOnly?: boolean },
): Checked<EventDraft[]> {
  if (input.floorOnly)
    return {
      ok: true,
      value: [{ type: "equipment.today-set", payload: { equipmentIds: [], floorOnly: true } }],
    };

  const equipmentIds = [...projection.equipment.keys()].filter((id) =>
    input.equipmentIds.includes(id),
  );

  const presetId =
    input.presetId && projection.equipmentPresets.has(input.presetId) ? input.presetId : null;

  return {
    ok: true,
    value: [
      {
        type: "equipment.today-set",
        payload: { equipmentIds, ...(presetId && equipmentIds.length ? { presetId } : {}) },
      },
    ],
  };
}
