import {
  equipmentKinds,
  type Contribution,
  type EquipmentKind,
  type EventDraft,
  type Exercise,
  type ExerciseUnit,
  type Projection,
} from "../domain/index.ts";
import { exerciseArchiveEvents, exerciseEvents } from "./exercise-events.ts";
import type { Checked } from "./form-check.ts";

/** What the log holds for the exercise being edited; a new exercise holds nothing. */
export type Saved = {
  name: string;
  unit: ExerciseUnit;
  /** Goal links by track; null or a missing track means not linked. */
  links: ReadonlyMap<string, Contribution | null>;
  equipment: readonly (readonly EquipmentKind[])[];
};

/** One equipment requirement: any of its kinds will do. */
export type Group = { key: string; kinds: readonly EquipmentKind[] };

export type Action = "save" | "archive" | "restore";

/** The exercise sheet: name, unit, goal links and equipment requirements. */
export type Model = {
  saved: Saved;
  name: string;
  unit: ExerciseUnit;
  links: ReadonlyMap<string, Contribution | null>;
  /** Stable keys keep focus in a requirement while others are added or removed. */
  groups: readonly Group[];
  nextKey: number;
  /** Archiving asks first; restoring does not. */
  confirmArchive: boolean;
};

/** The exercise and the log it is checked against, read at the tap. */
type Target = { exerciseId: string; projection: Projection };

export type Message =
  /** The log's version of the exercise, after every projection. */
  | { kind: "saved"; saved: Saved }
  | { kind: "name"; text: string }
  | { kind: "unit"; unit: ExerciseUnit }
  | { kind: "link"; trackId: string; weight: Contribution | null }
  | { kind: "group-add" }
  | { kind: "group-remove"; key: string }
  | { kind: "group-toggle"; key: string; item: EquipmentKind }
  | { kind: "archive-open" }
  | { kind: "keep" }
  | ({ kind: "save" } & Target)
  | ({ kind: "archive" } & Target)
  | ({ kind: "restore" } & Target);

/** Checked events for the form's save action, which appends them one at a time. */
export type Command = { kind: "submit"; action: Action; checked: Checked<EventDraft[]> };

export type Transition = { model: Model; commands: Command[] };

/** The saved state of an exercise, or of a new one. */
export const savedOf = (exercise: Exercise | undefined): Saved => ({
  name: exercise?.name ?? "",
  unit: exercise?.unit ?? "reps",
  links: new Map(exercise?.contributions ?? []),
  equipment: exercise?.equipment ?? [],
});

/** Linked goals only, so "—" and a missing link compare equal. */
const linked = (links: ReadonlyMap<string, Contribution | null>) =>
  JSON.stringify(
    [...links]
      .filter(([, weight]) => weight)
      .map(([trackId, weight]) => `${trackId}:${weight}`)
      .sort((a, b) => a.localeCompare(b)),
  );

const sameLinks = (
  a: ReadonlyMap<string, Contribution | null>,
  b: ReadonlyMap<string, Contribution | null>,
) => a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);

const sameEquipment = (
  a: readonly (readonly EquipmentKind[])[],
  b: readonly (readonly EquipmentKind[])[],
) => JSON.stringify(a) === JSON.stringify(b);

const groupsOf = (equipment: Saved["equipment"], nextKey: number) =>
  equipment.map((kinds, index) => ({ key: `group-${nextKey + index}`, kinds }));

/** A form for a new exercise; `saved` then sets it to the log's version. */
export function init(): Model {
  const saved = savedOf(undefined);

  return {
    saved,
    name: saved.name,
    unit: saved.unit,
    links: saved.links,
    groups: [],
    nextKey: 1,
    confirmArchive: false,
  };
}

/** Something typed that closing the sheet would lose. */
export const changed = (model: Model) =>
  model.name.trim() !== model.saved.name ||
  model.unit !== model.saved.unit ||
  linked(model.links) !== linked(model.saved.links) ||
  !sameEquipment(
    model.groups.map((group) => group.kinds),
    model.saved.equipment,
  );

/** Another requirement fits while some kind of equipment is not required yet. */
export const canAddGroup = (model: Model) => model.groups.length < equipmentKinds.length;

export function update(model: Model, message: Message): Transition {
  const change = (patch: Partial<Model>): Transition => ({
    model: { ...model, ...patch },
    commands: [],
  });

  const submit = (action: Action, checked: Checked<EventDraft[]>): Transition => ({
    model,
    commands: [{ kind: "submit", action, checked }],
  });

  switch (message.kind) {
    case "saved": {
      // A field follows the log only when the log changed it, as with a sync from another
      // device or this form's own save; any other re-projection keeps what was typed.
      const next = message.saved;
      const before = model.saved;
      const equipmentChanged = !sameEquipment(next.equipment, before.equipment);

      if (
        next.name === before.name &&
        next.unit === before.unit &&
        sameLinks(next.links, before.links) &&
        !equipmentChanged
      )
        return { model, commands: [] };

      return change({
        saved: next,
        ...(next.name === before.name ? {} : { name: next.name }),
        ...(next.unit === before.unit ? {} : { unit: next.unit }),
        ...(sameLinks(next.links, before.links) ? {} : { links: next.links }),
        ...(equipmentChanged
          ? {
              groups: groupsOf(next.equipment, model.nextKey),
              nextKey: model.nextKey + next.equipment.length,
            }
          : {}),
      });
    }

    case "name":
      return change({ name: message.text });
    case "unit":
      return change({ unit: message.unit });
    case "link":
      return change({ links: new Map(model.links).set(message.trackId, message.weight) });
    case "group-add":
      return canAddGroup(model)
        ? change({
            groups: [...model.groups, { key: `group-${model.nextKey}`, kinds: [] }],
            nextKey: model.nextKey + 1,
          })
        : { model, commands: [] };
    case "group-remove":
      return change({ groups: model.groups.filter((group) => group.key !== message.key) });
    case "group-toggle":
      return change({
        groups: model.groups.map((group) =>
          group.key === message.key
            ? {
                ...group,
                kinds: group.kinds.includes(message.item)
                  ? group.kinds.filter((entry) => entry !== message.item)
                  : [...group.kinds, message.item],
              }
            : group,
        ),
      });
    case "archive-open":
      return change({ confirmArchive: true });
    case "keep":
      return change({ confirmArchive: false });
    case "save":
      return submit(
        "save",
        exerciseEvents(message.projection, {
          exerciseId: message.exerciseId,
          name: model.name,
          contributions: model.links,
          equipment: model.groups.map((group) => group.kinds),
          unit: model.unit,
        }),
      );
    case "archive":
      // Only the confirmed second step archives.
      return model.confirmArchive
        ? submit("archive", exerciseArchiveEvents(message.projection, message.exerciseId, true))
        : { model, commands: [] };
    case "restore":
      return submit(
        "restore",
        exerciseArchiveEvents(message.projection, message.exerciseId, false),
      );
  }
}
