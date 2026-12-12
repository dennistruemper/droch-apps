import { createEffect, createMemo, createSignal, For, Show, useContext } from "solid-js";
import { limits, trackName } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { isCustomTrack } from "./goal-events.ts";
import {
  changed,
  init,
  savedOf,
  sliderTarget,
  update,
  type Action,
  type Message,
} from "./goal-form-model.ts";
import { createSaveAction } from "./save-action.ts";
import { dateText, unitText, valueText } from "./format.ts";

/** Set, change, retire or delete the target of one goal; rename or archive a custom goal. */
export function GoalSheet(props: { trackId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.trackId !== null}
      title={
        props.trackId ? `${trackName(vigla.projection(), props.trackId).name} target` : "Target"
      }
      onClose={props.onClose}
    >
      <Show when={props.trackId} keyed>
        {(trackId) => <GoalForm trackId={trackId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function GoalForm(props: { trackId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const track = () => vigla.projection().tracks.get(props.trackId);

  /** The active goal; event handlers read it from the log as it is at the tap. */
  const activeNow = () =>
    [...vigla.projection().goals.values()].find(
      (goal) => goal.trackId === props.trackId && goal.status.kind === "active",
    ) ?? null;

  const active = createMemo(activeNow);

  // Results of discarded test days count for nothing and cannot be a baseline.
  const results = createMemo(() =>
    [...vigla.projection().results.values()]
      .filter(
        (result) =>
          result.trackId === props.trackId &&
          !result.voided &&
          !vigla.projection().testDays.get(result.testDayId)?.discarded,
      )
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
  );

  let current = init();
  const [model, setModel] = createSignal(current);

  const action = createSaveAction<Action>({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (kind) => {
      const texts = {
        set: "Target set",
        change: "Target saved",
        delete: "Target deleted",
        reached: "Target retired. Set the next one when ready.",
        abandoned: "Target retired. Set the next one when ready.",
        rename: "Goal renamed",
        archive: "Goal archived",
      } as const;

      vigla.toast(texts[kind]);

      if (kind !== "rename") props.onClose();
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

  // The form starts from the log's version and follows changes to this goal only.
  createEffect(
    () => savedOf(track(), active(), trackName(vigla.projection(), props.trackId).name),
    (saved) => dispatch({ kind: "saved", saved }),
  );

  useSheetChanges(() => changed(model()));

  function save() {
    dispatch({
      kind: "save",
      trackId: props.trackId,
      active: activeNow(),
      track: track() ?? null,
      goalId: crypto.randomUUID(),
    });
  }

  const confirm = () => model().confirm;
  const custom = () => isCustomTrack(props.trackId);

  return (
    <>
      <Show when={track()?.protocol}>
        <div class="stack protocol">
          <span class="label">How it is tested</span>
          <p class="note">{track()!.protocol}</p>
        </div>
      </Show>
      <Show
        when={model().saved.scoreMax}
        fallback={
          <label>
            Target ({unitText(track()?.unit ?? "")})
            <input
              inputmode={track()?.kind === "reps" ? "numeric" : "decimal"}
              value={model().target}
              onInput={(event) => dispatch({ kind: "target", text: event.currentTarget.value })}
            />
          </label>
        }
      >
        {(maximum) => (
          <div class="stack">
            <label class="score-target">
              <span>
                Target: <strong>{sliderTarget(model(), maximum())}</strong> of {maximum()} points
              </span>
              <input
                type="range"
                min="1"
                max={maximum()}
                step="1"
                value={sliderTarget(model(), maximum())}
                onInput={(event) => dispatch({ kind: "target", text: event.currentTarget.value })}
              />
            </label>
            <div class="note">
              Each criterion scores 0 (no), 1 (partly) or 2 (yes):
              <ol class="criteria">
                <For each={track()?.rubric ?? []}>{(criterion) => <li>{criterion}</li>}</For>
              </ol>
            </div>
          </div>
        )}
      </Show>
      <small>
        No baseline needed: pick a target that feels right. You can change it any time, for example
        after your first test day.
      </small>
      <label>
        Target date (optional)
        <input
          type="date"
          value={model().targetDate}
          onInput={(event) => dispatch({ kind: "target-date", text: event.currentTarget.value })}
        />
      </label>
      <label>
        Baseline
        <select
          value={model().baseline}
          onChange={(event) => dispatch({ kind: "baseline", resultId: event.currentTarget.value })}
        >
          <option value="">First test day after setting the target</option>
          <For each={results()}>
            {(result) => (
              <option value={result.id}>
                {dateText(result.date, vigla.today())} test day ·{" "}
                {valueText(result.value, track()?.unit ?? "")}
              </option>
            )}
          </For>
        </select>
      </label>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        {active() ? "Save target" : "Set target"}
      </button>
      <Show when={active()}>
        <Show
          when={confirm() === "none" || confirm() === "archive"}
          fallback={
            <Show
              when={confirm() === "retire"}
              fallback={
                <div class="stack confirm">
                  <p>
                    Delete this target? Use this for a mistyped target; it disappears from charts.
                  </p>
                  <div class="row">
                    <button
                      type="button"
                      class="grow"
                      disabled={action.busy()}
                      onClick={() => dispatch({ kind: "delete", active: activeNow() })}
                    >
                      Delete target
                    </button>
                    <button
                      type="button"
                      class="ghost grow"
                      onClick={() => dispatch({ kind: "keep" })}
                    >
                      Keep
                    </button>
                  </div>
                </div>
              }
            >
              <div class="stack confirm">
                <p>Retire this target? It stays in the history.</p>
                <div class="row">
                  <button
                    type="button"
                    class="grow"
                    disabled={action.busy()}
                    onClick={() =>
                      dispatch({ kind: "retire", reason: "reached", active: activeNow() })
                    }
                  >
                    Reached
                  </button>
                  <button
                    type="button"
                    class="ghost grow"
                    disabled={action.busy()}
                    onClick={() =>
                      dispatch({ kind: "retire", reason: "abandoned", active: activeNow() })
                    }
                  >
                    Abandoned
                  </button>
                </div>
                <button type="button" class="plain" onClick={() => dispatch({ kind: "keep" })}>
                  Cancel
                </button>
              </div>
            </Show>
          }
        >
          <div class="row">
            <button
              type="button"
              class="ghost grow"
              onClick={() => dispatch({ kind: "ask", confirm: "retire" })}
            >
              Retire target…
            </button>
            <button
              type="button"
              class="ghost grow"
              onClick={() => dispatch({ kind: "ask", confirm: "delete" })}
            >
              Delete target…
            </button>
          </div>
        </Show>
        <small>
          Retiring keeps the target in the history; then set the next one for this goal.
        </small>
      </Show>
      <Show when={custom() && track() && !track()!.archived}>
        <div class="danger">
          <h4 class="sec-h">Your goal</h4>
          <div class="row end-row">
            <label class="grow">
              Goal name
              <input
                maxlength={limits.name}
                value={model().name}
                onInput={(event) => dispatch({ kind: "name", text: event.currentTarget.value })}
              />
            </label>
            <button
              type="button"
              class="ghost"
              disabled={action.busy()}
              onClick={() =>
                dispatch({ kind: "rename", trackId: props.trackId, projection: vigla.projection() })
              }
            >
              Rename
            </button>
          </div>
          <Show
            when={confirm() === "archive"}
            fallback={
              <button
                type="button"
                class="ghost"
                onClick={() => dispatch({ kind: "ask", confirm: "archive" })}
              >
                Archive goal…
              </button>
            }
          >
            <div class="stack confirm">
              <p>
                Archive this goal? It leaves Manage, test days and session focus, and its target
                retires. Its results stay on its goal page. This cannot be undone.
              </p>
              <div class="row">
                <button
                  type="button"
                  class="grow"
                  disabled={action.busy()}
                  onClick={() =>
                    dispatch({
                      kind: "archive",
                      trackId: props.trackId,
                      projection: vigla.projection(),
                    })
                  }
                >
                  Archive goal
                </button>
                <button type="button" class="ghost grow" onClick={() => dispatch({ kind: "keep" })}>
                  Keep
                </button>
              </div>
            </div>
          </Show>
        </div>
      </Show>
    </>
  );
}
