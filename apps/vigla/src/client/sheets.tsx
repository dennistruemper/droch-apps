import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { limits, trackName, type Contribution, type Result } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet } from "./chrome.tsx";
import { correctionEvents, exerciseEvents, goalEvents, voidResultEvents } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import { formatValue, monthDay } from "./format.ts";

/** Set, change, retire or void the goal of one track. */
export function GoalSheet(props: { trackId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  return (
    <Sheet
      open={props.trackId !== null}
      title={props.trackId ? `${trackName(vigla.projection(), props.trackId).name} goal` : "Goal"}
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

  const results = createMemo(() =>
    [...vigla.projection().results.values()]
      .filter((result) => result.trackId === props.trackId && !result.voided)
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
  );

  // Primitive seeds keep drafts stable while unrelated events re-project the log.
  const savedTarget = createMemo(() => (active() ? String(active()!.target) : ""));
  const savedDate = createMemo(() => active()?.targetDate ?? "");
  const savedBaseline = createMemo(() => active()?.baselineResultId ?? "");
  const [target, setTarget] = createSignal(() => savedTarget());
  const [targetDate, setTargetDate] = createSignal(() => savedDate());
  const [baseline, setBaseline] = createSignal(() => savedBaseline());
  const [confirm, setConfirm] = createSignal<"none" | "retire" | "void">("none");

  /** Score tracks pick a target from 1 to the rubric maximum on a slider. */
  const scoreMax = createMemo(() => {
    const current = track();

    return current?.kind === "score" && current.rubric?.length ? current.rubric.length * 2 : null;
  });

  const scoreTarget = (maximum: number) => {
    const value = Number(target());

    return Number.isInteger(value) && value >= 1 && value <= maximum
      ? String(value)
      : String(maximum);
  };

  const action = createSaveAction<"set" | "change" | "reached" | "abandoned" | "void">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (kind) => {
      vigla.toast(
        kind === "set"
          ? "Goal set"
          : kind === "change"
            ? "Target saved"
            : kind === "void"
              ? "Goal voided"
              : "Goal retired. Set the next goal when ready.",
      );
      props.onClose();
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

  function finish(kind: "reached" | "abandoned" | "void") {
    const goal = active();

    if (!goal) return;
    action.submit(kind, () => ({
      ok: true,
      value: [
        kind === "void"
          ? { type: "goal.voided", payload: { goalId: goal.id } }
          : { type: "goal.retired", payload: { goalId: goal.id, reason: kind } },
      ],
    }));
  }

  return (
    <>
      <Show
        when={scoreMax()}
        fallback={
          <label>
            Target ({track()?.unit})
            <input
              inputmode="decimal"
              value={target()}
              onInput={(event) => setTarget(event.currentTarget.value)}
            />
          </label>
        }
      >
        {(maximum) => (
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
            <span class="note">
              {track()?.rubric?.length} criteria, each scored 0 (no), 1 (partly) or 2 (yes).
            </span>
          </label>
        )}
      </Show>
      <label>
        Target date
        <input
          type="date"
          value={targetDate()}
          onInput={(event) => setTargetDate(event.currentTarget.value)}
        />
      </label>
      <label>
        Baseline
        <select value={baseline()} onChange={(event) => setBaseline(event.currentTarget.value)}>
          <option value="">First test day after setting the goal</option>
          <For each={results()}>
            {(result) => (
              <option value={result.id}>
                {monthDay(result.date)} test day · {formatValue(result.value)} {track()?.unit}
              </option>
            )}
          </For>
        </select>
      </label>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        {active() ? "Save target" : "Set goal"}
      </button>
      <Show when={active()}>
        <Show
          when={confirm() === "none"}
          fallback={
            <Show
              when={confirm() === "retire"}
              fallback={
                <div class="stack">
                  <p>Void this goal? Use this for a mistyped goal; it disappears from charts.</p>
                  <div class="row">
                    <button
                      type="button"
                      class="grow"
                      disabled={action.busy()}
                      onClick={() => finish("void")}
                    >
                      Void goal
                    </button>
                    <button type="button" class="ghost grow" onClick={() => setConfirm("none")}>
                      Keep
                    </button>
                  </div>
                </div>
              }
            >
              <div class="stack">
                <p>Retire this goal? It stays in the history.</p>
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
              Retire goal…
            </button>
            <button type="button" class="ghost grow" onClick={() => setConfirm("void")}>
              Void (mistyped)
            </button>
          </div>
        </Show>
        <small>
          Retiring keeps the goal in the history; then set the next goal for this track.
        </small>
      </Show>
    </>
  );
}

/** Correct or void one recorded result; corrections keep the history. */
export function CorrectSheet(props: { result: Result | null; onClose: () => void }) {
  return (
    <Sheet open={props.result !== null} title="Correct result" onClose={props.onClose}>
      <Show when={props.result} keyed>
        {(result) => <CorrectForm result={result} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function CorrectForm(props: { result: Result; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const track = () => vigla.projection().tracks.get(props.result.trackId);
  const [value, setValue] = createSignal(() => formatValue(props.result.value));
  const [scores, setScores] = createSignal<number[]>(() => props.result.rubricScores ?? []);
  const [reason, setReason] = createSignal("");

  const action = createSaveAction<"correct" | "void">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (kind) => {
      vigla.toast(kind === "void" ? "Result voided" : "Correction saved");
      props.onClose();
    },
  });

  function save() {
    action.submit("correct", () => {
      const current = track();

      return current
        ? correctionEvents(current, props.result, { value: value(), scores: scores() })
        : { ok: false, error: "This result's track is not available." };
    });
  }

  function voidResult() {
    action.submit("void", () => voidResultEvents(props.result, reason()));
  }

  return (
    <>
      <small>
        {trackName(vigla.projection(), props.result.trackId).name} · {monthDay(props.result.date)}{" "}
        test day
      </small>
      <Show
        when={track()?.kind === "score"}
        fallback={
          <label>
            Corrected result ({track()?.unit})
            <input
              inputmode="decimal"
              value={value()}
              onInput={(event) => setValue(event.currentTarget.value)}
            />
          </label>
        }
      >
        <div class="rub">
          <For each={track()?.rubric ?? []}>
            {(criterion, index) => (
              <div class="q">
                <span>{criterion}</span>
                <div class="o3" role="group" aria-label={criterion}>
                  <For each={[0, 1, 2]}>
                    {(score) => (
                      <button
                        type="button"
                        aria-pressed={scores()[index()] === score ? "true" : "false"}
                        onClick={() =>
                          setScores((current) => {
                            const next = [...current];
                            next[index()] = score;

                            return next;
                          })
                        }
                      >
                        {score}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save correction
      </button>
      <label>
        Reason for voiding (optional)
        <input
          maxlength={limits.reason}
          value={reason()}
          onInput={(event) => setReason(event.currentTarget.value)}
        />
      </label>
      <button type="button" class="ghost" disabled={action.busy()} onClick={voidResult}>
        Void result
      </button>
    </>
  );
}

/** Define or edit an exercise and which goals it pays onto. */
export function ExerciseSheet(props: { exerciseId: string | null; onClose: () => void }) {
  return (
    <Sheet open={props.exerciseId !== null} title="Exercise" onClose={props.onClose}>
      <Show when={props.exerciseId} keyed>
        {(exerciseId) => <ExerciseForm exerciseId={exerciseId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function ExerciseForm(props: { exerciseId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const existing = () => vigla.projection().exercises.get(props.exerciseId);
  // Seeds change only when this exercise itself changes, not on every re-projection.
  const savedName = createMemo(() => existing()?.name ?? "");

  const savedWeights = createMemo(
    (): ReadonlyMap<string, Contribution | null> => new Map(existing()?.contributions ?? []),
    { equals: (a, b) => a.size === b.size && [...a].every(([key, value]) => b.get(key) === value) },
  );

  const [name, setName] = createSignal(() => savedName());
  const [weights, setWeights] = createSignal(() => savedWeights());

  const action = createSaveAction<"save" | "archive">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (kind) => {
      vigla.toast(kind === "archive" ? "Exercise archived" : "Exercise saved");
      props.onClose();
    },
  });

  const tracks = createMemo(() =>
    vigla
      .projection()
      .trackOrder.filter((trackId) => !vigla.projection().tracks.get(trackId)?.archived),
  );

  function save() {
    action.submit("save", () =>
      exerciseEvents(vigla.projection(), {
        exerciseId: props.exerciseId,
        name: name(),
        contributions: weights(),
      }),
    );
  }

  function archive() {
    action.submit("archive", () => ({
      ok: true,
      value: [{ type: "exercise.archived", payload: { exerciseId: props.exerciseId } }],
    }));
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
      <div>
        <h4 class="sec-h">Contributes to</h4>
        <For each={tracks()}>
          {(trackId) => (
            <label class="cont">
              <span>{trackName(vigla.projection(), trackId).name}</span>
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
                <option value="primary">primary</option>
                <option value="secondary">secondary</option>
              </select>
            </label>
          )}
        </For>
      </div>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save
      </button>
      <Show when={existing() && !existing()!.archived}>
        <button type="button" class="ghost" disabled={action.busy()} onClick={archive}>
          Archive exercise
        </button>
      </Show>
    </>
  );
}
