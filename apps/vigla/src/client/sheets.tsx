import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { trackName, type Contribution, type Result } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet } from "./chrome.tsx";
import { exerciseEvents, goalEvents } from "./forms.ts";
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
  const [error, setError] = createSignal("");

  async function save() {
    const checked = goalEvents(
      {
        trackId: props.trackId,
        target: target(),
        targetDate: targetDate(),
        baselineResultId: baseline(),
      },
      active(),
      crypto.randomUUID(),
    );

    if (!checked.ok) {
      setError(checked.error);

      return;
    }

    const message = active() ? "Target saved" : "Goal set";
    await vigla.append(checked.value);
    vigla.toast(message);
    props.onClose();
  }

  async function finish(kind: "reached" | "abandoned" | "void") {
    const goal = active();

    if (!goal) return;
    await vigla.append([
      kind === "void"
        ? { type: "goal.voided", payload: { goalId: goal.id } }
        : { type: "goal.retired", payload: { goalId: goal.id, reason: kind } },
    ]);
    vigla.toast(kind === "void" ? "Goal voided" : "Goal retired. Set the next goal when ready.");
    props.onClose();
  }

  return (
    <>
      <label>
        Target ({track()?.unit})
        <input
          inputmode="decimal"
          value={target()}
          onInput={(event) => setTarget(event.currentTarget.value)}
        />
      </label>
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
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <button type="button" onClick={() => void save()}>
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
                    <button type="button" class="grow" onClick={() => void finish("void")}>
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
                  <button type="button" class="grow" onClick={() => void finish("reached")}>
                    Reached
                  </button>
                  <button type="button" class="ghost grow" onClick={() => void finish("abandoned")}>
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
  const [error, setError] = createSignal("");

  async function save() {
    const kind = track()?.kind;

    if (kind === "score") {
      const valid = scores().map((score): 0 | 1 | 2 | null =>
        score === 0 || score === 1 || score === 2 ? score : null,
      );

      if (
        valid.some((score) => score === null) ||
        valid.length !== (track()?.rubric?.length ?? 0)
      ) {
        setError("Score every criterion.");

        return;
      }

      const rubricScores = valid.flatMap((score) => (score === null ? [] : [score]));
      await vigla.append([
        {
          type: "test.result-corrected",
          payload: {
            resultId: props.result.id,
            value: rubricScores.reduce<number>((sum, score) => sum + score, 0),
            rubricScores,
          },
        },
      ]);
    } else {
      const parsed = Number(value().trim().replace(",", "."));

      if (
        !value().trim() ||
        !Number.isFinite(parsed) ||
        parsed < 0 ||
        (kind === "reps" && !Number.isInteger(parsed))
      ) {
        setError(kind === "reps" ? "Enter whole reps." : "Enter seconds.");

        return;
      }

      await vigla.append([
        {
          type: "test.result-corrected",
          payload: { resultId: props.result.id, value: Math.round(parsed * 10) / 10 },
        },
      ]);
    }

    vigla.toast("Correction saved");
    props.onClose();
  }

  async function voidResult() {
    await vigla.append([
      {
        type: "test.result-voided",
        payload: {
          resultId: props.result.id,
          ...(reason().trim() ? { reason: reason().trim() } : {}),
        },
      },
    ]);
    vigla.toast("Result voided");
    props.onClose();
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
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <button type="button" onClick={() => void save()}>
        Save correction
      </button>
      <label>
        Reason for voiding (optional)
        <input
          maxlength={200}
          value={reason()}
          onInput={(event) => setReason(event.currentTarget.value)}
        />
      </label>
      <button type="button" class="ghost" onClick={() => void voidResult()}>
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

  const [error, setError] = createSignal("");

  const tracks = createMemo(() =>
    vigla
      .projection()
      .trackOrder.filter((trackId) => !vigla.projection().tracks.get(trackId)?.archived),
  );

  async function save() {
    const checked = exerciseEvents(vigla.projection(), {
      exerciseId: props.exerciseId,
      name: name(),
      contributions: weights(),
    });

    if (!checked.ok) {
      setError(checked.error);

      return;
    }

    await vigla.append(checked.value);
    vigla.toast("Exercise saved");
    props.onClose();
  }

  async function archive() {
    await vigla.append([{ type: "exercise.archived", payload: { exerciseId: props.exerciseId } }]);
    vigla.toast("Exercise archived");
    props.onClose();
  }

  return (
    <>
      <label>
        Name
        <input
          maxlength={80}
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
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <button type="button" onClick={() => void save()}>
        Save
      </button>
      <Show when={existing() && !existing()!.archived}>
        <button type="button" class="ghost" onClick={() => void archive()}>
          Archive exercise
        </button>
      </Show>
    </>
  );
}
