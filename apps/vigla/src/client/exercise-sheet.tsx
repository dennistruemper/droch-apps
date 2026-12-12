import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  equipmentKinds,
  equipmentLabels,
  exerciseUnits,
  limits,
  trackName,
  type Contribution,
  type EquipmentKind,
  type ExerciseUnit,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { exerciseArchiveEvents, exerciseEvents } from "./exercise-events.ts";
import { unitLabel } from "./set-events.ts";
import { createSaveAction } from "./save-action.ts";

/** Define or edit an exercise and which goals it pays onto. */
export function ExerciseSheet(props: { exerciseId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.exerciseId !== null}
      title={
        (props.exerciseId && vigla.projection().exercises.get(props.exerciseId)?.name) ||
        "New exercise"
      }
      onClose={props.onClose}
    >
      <Show when={props.exerciseId} keyed>
        {(exerciseId) => <ExerciseForm exerciseId={exerciseId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

let groupCounter = 0;

type EquipmentGroup = { key: string; kinds: readonly EquipmentKind[] };

const newGroup = (kinds: readonly EquipmentKind[] = []): EquipmentGroup => {
  groupCounter++;

  return { key: `group-${groupCounter}`, kinds };
};

function ExerciseForm(props: { exerciseId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const existing = () => vigla.projection().exercises.get(props.exerciseId);
  // Seeds change only when this exercise itself changes, not on every re-projection.
  const savedName = createMemo(() => existing()?.name ?? "");

  const savedWeights = createMemo(
    (): ReadonlyMap<string, Contribution | null> => new Map(existing()?.contributions ?? []),
    { equals: (a, b) => a.size === b.size && [...a].every(([key, value]) => b.get(key) === value) },
  );

  const savedEquipment = createMemo(() => existing()?.equipment ?? [], {
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  const savedUnit = createMemo((): ExerciseUnit => existing()?.unit ?? "reps");
  const [name, setName] = createSignal(() => savedName());
  const [weights, setWeights] = createSignal(() => savedWeights());
  const [unit, setUnit] = createSignal(() => savedUnit());
  const [confirmArchive, setConfirmArchive] = createSignal(false);

  const [groups, setGroups] = createSignal<EquipmentGroup[]>(() =>
    savedEquipment().map((kinds) => newGroup(kinds)),
  );

  const linked = (map: ReadonlyMap<string, Contribution | null>) =>
    JSON.stringify(
      [...map]
        .filter(([, weight]) => weight)
        .map(([trackId, weight]) => `${trackId}:${weight}`)
        .sort((a, b) => a.localeCompare(b)),
    );

  useSheetChanges(
    () =>
      name().trim() !== savedName() ||
      unit() !== savedUnit() ||
      linked(weights()) !== linked(savedWeights()) ||
      JSON.stringify(groups().map((group) => group.kinds)) !== JSON.stringify(savedEquipment()),
  );

  const action = createSaveAction<"save" | "archive" | "restore">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (kind) => {
      vigla.toast(
        kind === "archive"
          ? "Exercise archived"
          : kind === "restore"
            ? "Exercise restored"
            : "Exercise saved",
      );
      props.onClose();
    },
  });

  const tracks = createMemo(() =>
    vigla
      .projection()
      .trackOrder.filter((trackId) => !vigla.projection().tracks.get(trackId)?.archived),
  );

  const hasTarget = (trackId: string) =>
    [...vigla.projection().goals.values()].some(
      (goal) => goal.trackId === trackId && goal.status.kind === "active",
    );

  function toggleKind(key: string, kind: EquipmentKind) {
    setGroups((current) =>
      current.map((group) =>
        group.key === key
          ? {
              ...group,
              kinds: group.kinds.includes(kind)
                ? group.kinds.filter((entry) => entry !== kind)
                : [...group.kinds, kind],
            }
          : group,
      ),
    );
  }

  function save() {
    action.submit("save", () =>
      exerciseEvents(vigla.projection(), {
        exerciseId: props.exerciseId,
        name: name(),
        contributions: weights(),
        equipment: groups().map((group) => group.kinds),
        unit: unit(),
      }),
    );
  }

  function archive(type: "exercise.archived" | "exercise.restored") {
    const archived = type === "exercise.archived";

    action.submit(archived ? "archive" : "restore", () =>
      exerciseArchiveEvents(vigla.projection(), props.exerciseId, archived),
    );
  }

  return (
    <>
      <label>
        Name
        <input
          maxlength={limits.name}
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <div class="stack">
        <h4 class="sec-h" id="exercise-unit">
          Sets record
        </h4>
        <div class="seg" role="group" aria-labelledby="exercise-unit">
          <For each={exerciseUnits}>
            {(entry) => (
              <button
                type="button"
                aria-pressed={unit() === entry ? "true" : "false"}
                onClick={() => setUnit(entry)}
              >
                {unitLabel(entry)}
              </button>
            )}
          </For>
        </div>
      </div>
      <div>
        <h4 class="sec-h">Pays onto</h4>
        <For each={tracks()}>
          {(trackId) => (
            <label class="cont">
              <span>
                {trackName(vigla.projection(), trackId).name}
                <Show when={!hasTarget(trackId)}>
                  <small> · no target, not tested</small>
                </Show>
              </span>
              <select
                value={weights().get(trackId) ?? ""}
                onChange={(event) => {
                  const selected = event.currentTarget.value;
                  const next = new Map(weights());
                  next.set(
                    trackId,
                    selected === "primary" || selected === "secondary" ? selected : null,
                  );
                  setWeights(next);
                }}
              >
                <option value="">—</option>
                <option value="primary">full</option>
                <option value="secondary">half</option>
              </select>
            </label>
          )}
        </For>
        <small>Link at least one goal. A full set counts 1 for that goal, a half set 0.5.</small>
      </div>
      <div class="stack">
        <h4 class="sec-h">Needs</h4>
        <Show when={!groups().length}>
          <p class="note">Floor only</p>
        </Show>
        <For each={groups()} keyed={(group) => group.key}>
          {(group, index) => (
            <fieldset class="needs">
              <legend>Requirement {index() + 1}: one of</legend>
              <div class="chips">
                <For each={equipmentKinds}>
                  {(kind) => (
                    <button
                      type="button"
                      class="toggle"
                      aria-pressed={group().kinds.includes(kind) ? "true" : "false"}
                      onClick={() => toggleKind(group().key, kind)}
                    >
                      {equipmentLabels[kind]}
                    </button>
                  )}
                </For>
              </div>
              <button
                type="button"
                class="plain compact"
                onClick={() =>
                  setGroups((current) => current.filter((entry) => entry.key !== group().key))
                }
              >
                Remove requirement {index() + 1}
              </button>
            </fieldset>
          )}
        </For>
        <Show when={groups().length < equipmentKinds.length}>
          <button
            type="button"
            class="ghost"
            onClick={() => setGroups((current) => [...current, newGroup()])}
          >
            + Add requirement
          </button>
        </Show>
        <small>
          Every requirement is needed; within one, any of the chosen items will do. Example: “needs
          a bar AND (kettlebell OR dumbbell)” is two requirements, Pull-up bar, and Kettlebell or
          Dumbbell. The floor is always available.
        </small>
      </div>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save
      </button>
      <small>
        Goal links count every set of this exercise, earlier ones too: a changed link also changes
        past training counts.
      </small>
      <Show when={existing()}>
        <div class="danger">
          <Show
            when={!existing()!.archived}
            fallback={
              <button
                type="button"
                class="ghost"
                disabled={action.busy()}
                onClick={() => archive("exercise.restored")}
              >
                Restore exercise
              </button>
            }
          >
            <Show
              when={confirmArchive()}
              fallback={
                <button
                  type="button"
                  class="ghost"
                  disabled={action.busy()}
                  onClick={() => setConfirmArchive(true)}
                >
                  Archive exercise…
                </button>
              }
            >
              <p>
                Archive {existing()!.name}? It leaves the exercise lists and the picker; its sets
                stay. You can restore it from Archived exercises.
              </p>
              <div class="row">
                <button
                  type="button"
                  class="grow"
                  disabled={action.busy()}
                  onClick={() => archive("exercise.archived")}
                >
                  Archive exercise
                </button>
                <button type="button" class="ghost grow" onClick={() => setConfirmArchive(false)}>
                  Keep
                </button>
              </div>
            </Show>
          </Show>
        </div>
      </Show>
    </>
  );
}
