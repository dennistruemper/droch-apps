import { createEffect, createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  equipmentKinds,
  equipmentLabels,
  exerciseUnits,
  limits,
  trackName,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import {
  canAddGroup,
  changed,
  init,
  savedOf,
  update,
  type Action,
  type Message,
} from "./exercise-form-model.ts";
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

function ExerciseForm(props: { exerciseId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const existing = () => vigla.projection().exercises.get(props.exerciseId);
  let current = init();
  const [model, setModel] = createSignal(current);

  const action = createSaveAction<Action>({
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

  function dispatch(message: Message) {
    // Transition ordering stays synchronous; Solid renders the signal later.
    const transition = update(current, message);

    if (transition.model !== current) {
      current = transition.model;
      setModel(current);
    }

    for (const command of transition.commands) action.submit(command.action, () => command.checked);
  }

  /** Checked against the log as it is at the tap. */
  const target = () => ({ exerciseId: props.exerciseId, projection: vigla.projection() });

  // The form starts from the log's version and follows changes to this exercise only.
  createEffect(
    () => savedOf(existing()),
    (saved) => dispatch({ kind: "saved", saved }),
  );

  useSheetChanges(() => changed(model()));

  const tracks = createMemo(() =>
    vigla
      .projection()
      .trackOrder.filter((trackId) => !vigla.projection().tracks.get(trackId)?.archived),
  );

  const hasTarget = (trackId: string) =>
    [...vigla.projection().goals.values()].some(
      (goal) => goal.trackId === trackId && goal.status.kind === "active",
    );

  return (
    <>
      <label>
        Name
        <input
          maxlength={limits.name}
          value={model().name}
          onInput={(event) => dispatch({ kind: "name", text: event.currentTarget.value })}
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
                aria-pressed={model().unit === entry ? "true" : "false"}
                onClick={() => dispatch({ kind: "unit", unit: entry })}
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
                value={model().links.get(trackId) ?? ""}
                onChange={(event) => {
                  const selected = event.currentTarget.value;

                  dispatch({
                    kind: "link",
                    trackId,
                    weight: selected === "primary" || selected === "secondary" ? selected : null,
                  });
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
        <Show when={!model().groups.length}>
          <p class="note">Floor only</p>
        </Show>
        <For each={model().groups} keyed={(group) => group.key}>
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
                      onClick={() =>
                        dispatch({ kind: "group-toggle", key: group().key, item: kind })
                      }
                    >
                      {equipmentLabels[kind]}
                    </button>
                  )}
                </For>
              </div>
              <button
                type="button"
                class="plain compact"
                onClick={() => dispatch({ kind: "group-remove", key: group().key })}
              >
                Remove requirement {index() + 1}
              </button>
            </fieldset>
          )}
        </For>
        <Show when={canAddGroup(model())}>
          <button type="button" class="ghost" onClick={() => dispatch({ kind: "group-add" })}>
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
      <button
        type="button"
        disabled={action.busy()}
        onClick={() => dispatch({ kind: "save", ...target() })}
      >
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
                onClick={() => dispatch({ kind: "restore", ...target() })}
              >
                Restore exercise
              </button>
            }
          >
            <Show
              when={model().confirmArchive}
              fallback={
                <button
                  type="button"
                  class="ghost"
                  disabled={action.busy()}
                  onClick={() => dispatch({ kind: "archive-open" })}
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
                  onClick={() => dispatch({ kind: "archive", ...target() })}
                >
                  Archive exercise
                </button>
                <button type="button" class="ghost grow" onClick={() => dispatch({ kind: "keep" })}>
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
