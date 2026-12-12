import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { limits, trackName } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { goalEvents, isCustomTrack, trackArchiveEvents, trackRenameEvents } from "./goal-events.ts";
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

  const active = createMemo(
    () =>
      [...vigla.projection().goals.values()].find(
        (goal) => goal.trackId === props.trackId && goal.status.kind === "active",
      ) ?? null,
  );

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

  // Primitive seeds keep drafts stable while unrelated events re-project the log.
  const savedTarget = createMemo(() => (active() ? String(active()!.target) : ""));
  const savedDate = createMemo(() => active()?.targetDate ?? "");
  const savedBaseline = createMemo(() => active()?.baselineResultId ?? "");
  const savedName = createMemo(() => trackName(vigla.projection(), props.trackId).name);
  const [target, setTarget] = createSignal(() => savedTarget());
  const [targetDate, setTargetDate] = createSignal(() => savedDate());
  const [baseline, setBaseline] = createSignal(() => savedBaseline());
  const [name, setName] = createSignal(() => savedName());
  const [confirm, setConfirm] = createSignal<"none" | "retire" | "delete" | "archive">("none");
  const custom = () => isCustomTrack(props.trackId);

  /** Score tracks pick a target from 1 to the rubric maximum on a slider. */
  const scoreMax = createMemo(() => {
    const current = track();

    return current?.kind === "score" && current.rubric?.length ? current.rubric.length * 2 : null;
  });

  const scoreTarget = (maximum: number, value = target()) => {
    const number = Number(value);

    return Number.isInteger(number) && number >= 1 && number <= maximum
      ? String(number)
      : String(maximum);
  };

  const effectiveTarget = (value: string) => {
    const maximum = scoreMax();

    return maximum ? scoreTarget(maximum, value) : value.trim();
  };

  useSheetChanges(
    () =>
      effectiveTarget(target()) !== effectiveTarget(savedTarget()) ||
      targetDate() !== savedDate() ||
      baseline() !== savedBaseline() ||
      (custom() && name().trim() !== savedName()),
  );

  const action = createSaveAction<
    "set" | "change" | "reached" | "abandoned" | "delete" | "rename" | "archive"
  >({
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

  function save() {
    action.submit(active() ? "change" : "set", () =>
      goalEvents(
        {
          trackId: props.trackId,
          target: scoreMax() ? scoreTarget(scoreMax()!) : target(),
          targetDate: targetDate(),
          baselineResultId: baseline(),
        },
        active(),
        crypto.randomUUID(),
        track() ?? null,
      ),
    );
  }

  function finish(kind: "reached" | "abandoned" | "delete") {
    const goal = active();

    if (!goal) return;
    action.submit(kind, () => ({
      ok: true,
      value: [
        kind === "delete"
          ? { type: "goal.voided", payload: { goalId: goal.id } }
          : { type: "goal.retired", payload: { goalId: goal.id, reason: kind } },
      ],
    }));
  }

  return (
    <>
      <Show when={track()?.protocol}>
        <div class="stack protocol">
          <span class="label">How it is tested</span>
          <p class="note">{track()!.protocol}</p>
        </div>
      </Show>
      <Show
        when={scoreMax()}
        fallback={
          <label>
            Target ({unitText(track()?.unit ?? "")})
            <input
              inputmode={track()?.kind === "reps" ? "numeric" : "decimal"}
              value={target()}
              onInput={(event) => setTarget(event.currentTarget.value)}
            />
          </label>
        }
      >
        {(maximum) => (
          <div class="stack">
            <label class="score-target">
              <span>
                Target: <strong>{scoreTarget(maximum())}</strong> of {maximum()} points
              </span>
              <input
                type="range"
                min="1"
                max={maximum()}
                step="1"
                value={scoreTarget(maximum())}
                onInput={(event) => setTarget(event.currentTarget.value)}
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
          value={targetDate()}
          onInput={(event) => setTargetDate(event.currentTarget.value)}
        />
      </label>
      <label>
        Baseline
        <select value={baseline()} onChange={(event) => setBaseline(event.currentTarget.value)}>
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
                      onClick={() => finish("delete")}
                    >
                      Delete target
                    </button>
                    <button type="button" class="ghost grow" onClick={() => setConfirm("none")}>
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
                    onClick={() => finish("reached")}
                  >
                    Reached
                  </button>
                  <button
                    type="button"
                    class="ghost grow"
                    disabled={action.busy()}
                    onClick={() => finish("abandoned")}
                  >
                    Abandoned
                  </button>
                </div>
                <button type="button" class="plain" onClick={() => setConfirm("none")}>
                  Cancel
                </button>
              </div>
            </Show>
          }
        >
          <div class="row">
            <button type="button" class="ghost grow" onClick={() => setConfirm("retire")}>
              Retire target…
            </button>
            <button type="button" class="ghost grow" onClick={() => setConfirm("delete")}>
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
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
              />
            </label>
            <button
              type="button"
              class="ghost"
              disabled={action.busy()}
              onClick={() =>
                action.submit("rename", () =>
                  trackRenameEvents(vigla.projection(), props.trackId, name()),
                )
              }
            >
              Rename
            </button>
          </div>
          <Show
            when={confirm() === "archive"}
            fallback={
              <button type="button" class="ghost" onClick={() => setConfirm("archive")}>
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
                    action.submit("archive", () =>
                      trackArchiveEvents(vigla.projection(), props.trackId),
                    )
                  }
                >
                  Archive goal
                </button>
                <button type="button" class="ghost grow" onClick={() => setConfirm("none")}>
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
