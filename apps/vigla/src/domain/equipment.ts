import type { EquipmentKind } from "./events.ts";
import type { Exercise, Projection } from "./projection.ts";

export const equipmentLabels: Readonly<Record<EquipmentKind, string>> = {
  wall: "Wall",
  "pull-up-bar": "Pull-up bar",
  "low-bar": "Low bar",
  "rings-trx": "Rings or TRX",
  "box-bench-chair": "Box, bench or chair",
  kettlebell: "Kettlebell",
  dumbbell: "Dumbbell",
  band: "Resistance band",
  "heel-wedge": "Heel wedge",
  "dip-bars": "Dip bars",
  towel: "Towel",
  "door-frame": "Door frame or post",
};

/** "Pull-up bar + Kettlebell or Dumbbell"; "Floor only" for no requirement. */
export function requirementText(requirement: Exercise["equipment"]) {
  if (!requirement.length) return "Floor only";

  return requirement
    .map((group) => group.map((kind) => equipmentLabels[kind]).join(" or "))
    .join(" + ");
}

/**
 * Whether the available kinds satisfy a requirement: every group needs at least one
 * of its kinds. The floor is always available, so `[]` always fits.
 */
export function fitsEquipment(
  requirement: Exercise["equipment"],
  available: ReadonlySet<EquipmentKind>,
) {
  return requirement.every((group) => group.some((kind) => available.has(kind)));
}

/** Today's "today I have…" selection; a selection from an earlier day no longer applies. */
export function todayEquipment(
  projection: Projection,
  today: string,
): { equipmentIds: readonly string[]; presetId: string | null; floorOnly: boolean } {
  const selection = projection.equipmentSelection;

  if (selection?.date === today && selection.floorOnly)
    return { equipmentIds: [], presetId: null, floorOnly: true };

  return selection && selection.date === today && selection.equipmentIds.length
    ? { equipmentIds: selection.equipmentIds, presetId: selection.presetId, floorOnly: false }
    : { equipmentIds: [], presetId: null, floorOnly: false };
}

export type ExerciseFilter = {
  /** False when nothing is selected today: every exercise is shown. */
  active: boolean;
  /** Only exercises that need nothing but the floor are shown. */
  floorOnly: boolean;
  shown: Exercise[];
  hidden: Exercise[];
};

/** Active exercises split by whether today's equipment satisfies them. */
export function filterExercises(projection: Projection, today: string): ExerciseFilter {
  const exercises = [...projection.exercises.values()].filter((exercise) => !exercise.archived);
  const { equipmentIds, floorOnly } = todayEquipment(projection, today);

  if (!equipmentIds.length && !floorOnly)
    return { active: false, floorOnly: false, shown: exercises, hidden: [] };

  const available = new Set(
    equipmentIds.flatMap((id) => {
      const item = projection.equipment.get(id);

      return item ? [item.kind] : [];
    }),
  );

  return {
    active: true,
    floorOnly,
    shown: exercises.filter((exercise) => fitsEquipment(exercise.equipment, available)),
    hidden: exercises.filter((exercise) => !fitsEquipment(exercise.equipment, available)),
  };
}
