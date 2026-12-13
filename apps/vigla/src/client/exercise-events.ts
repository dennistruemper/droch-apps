import {
  equipmentKinds,
  limits,
  type EquipmentKind,
  type ExerciseUnit,
  type Contribution,
  type EventDraft,
  type Projection,
} from "../domain/index.ts";
import type { Checked } from "./form-check.ts";

/**
 * Normalise an equipment requirement: drop repeated kinds inside a group and repeated
 * groups. Empty groups are an input error, so the user sees which one to fill.
 */
function equipmentRequirement(
  groups: readonly (readonly EquipmentKind[])[],
): Checked<EquipmentKind[][]> {
  const seen = new Set<string>();
  const result: EquipmentKind[][] = [];

  for (const [index, group] of groups.entries()) {
    const kinds = equipmentKinds.filter((kind) => group.includes(kind));

    if (!kinds.length)
      return {
        ok: false,
        error: `Equipment ${index + 1}: choose at least one item, or remove it.`,
      };
    const key = kinds.join(",");

    if (!seen.has(key)) result.push(kinds);
    seen.add(key);
  }

  return { ok: true, value: result };
}

const sameRequirement = (
  a: readonly (readonly EquipmentKind[])[],
  b: readonly (readonly EquipmentKind[])[],
) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Define or edit an exercise, its goal links and the equipment it needs. Every
 * exercise pays onto at least one goal; links resolve by last edit per pair.
 */
export function exerciseEvents(
  projection: Projection,
  input: {
    exerciseId: string;
    name: string;
    contributions: ReadonlyMap<string, Contribution | null>;
    equipment: readonly (readonly EquipmentKind[])[];
    unit: ExerciseUnit;
  },
): Checked<EventDraft[]> {
  const name = input.name.trim();

  if (!name || name.length > limits.name)
    return { ok: false, error: `Enter a name of up to ${limits.name} characters.` };
  const existing = projection.exercises.get(input.exerciseId);
  const linked = new Map(existing?.contributions ?? []);

  for (const [trackId, weight] of input.contributions)
    if (weight) linked.set(trackId, weight);
    else linked.delete(trackId);

  if (![...linked.keys()].some((trackId) => projection.tracks.has(trackId)))
    return { ok: false, error: "Link at least one goal, as full or half." };
  const equipment = equipmentRequirement(input.equipment);

  if (!equipment.ok) return equipment;
  const events: EventDraft[] = [];

  if (!existing)
    events.push({
      type: "exercise.defined",
      payload: {
        exerciseId: input.exerciseId,
        name,
        equipment: equipment.value,
        unit: input.unit,
      },
    });
  else {
    if (existing.name !== name)
      events.push({ type: "exercise.renamed", payload: { exerciseId: input.exerciseId, name } });

    if (existing.unit !== input.unit)
      events.push({
        type: "exercise.unit-set",
        payload: { exerciseId: input.exerciseId, unit: input.unit },
      });

    if (!sameRequirement(existing.equipment, equipment.value))
      events.push({
        type: "exercise.equipment-set",
        payload: { exerciseId: input.exerciseId, equipment: equipment.value },
      });
  }

  for (const [trackId, weight] of input.contributions) {
    const current = existing?.contributions.get(trackId) ?? null;

    if (weight === current) continue;

    events.push(
      weight
        ? {
            type: "exercise.contribution-set",
            payload: { exerciseId: input.exerciseId, trackId, weight },
          }
        : {
            type: "exercise.contribution-removed",
            payload: { exerciseId: input.exerciseId, trackId },
          },
    );
  }

  return { ok: true, value: events };
}

/**
 * Archive an exercise (it leaves pickers but keeps its sets) or restore it. Checked
 * against the projection at submit time, so a stale button writes nothing.
 */
export function exerciseArchiveEvents(
  projection: Projection,
  exerciseId: string,
  archived: boolean,
): Checked<EventDraft[]> {
  const exercise = projection.exercises.get(exerciseId);

  if (!exercise) return { ok: false, error: "This exercise no longer exists." };

  if (exercise.archived === archived)
    return {
      ok: false,
      error: archived ? "This exercise is already archived." : "This exercise is not archived.",
    };

  return {
    ok: true,
    value: [
      { type: archived ? "exercise.archived" : "exercise.restored", payload: { exerciseId } },
    ],
  };
}
