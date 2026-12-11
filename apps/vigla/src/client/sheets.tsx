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
  type Result,
  type TrackKind,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import {
  correctionEvents,
  exerciseArchiveEvents,
  exerciseEvents,
  goalEvents,
  isCustomTrack,
  trackArchiveEvents,
  trackEvents,
  trackRenameEvents,
  unitLabel,
  voidResultEvents,
} from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import { dateText, formatValue, unitText, valueText } from "./format.ts";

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
  const savedValue = createMemo(() => formatValue(props.result.value));
  const savedScores = createMemo(() => props.result.rubricScores ?? []);
  const [value, setValue] = createSignal(() => savedValue());
  const [scores, setScores] = createSignal<number[]>(() => [...savedScores()]);
  const [reason, setReason] = createSignal("");
  const [confirmVoid, setConfirmVoid] = createSignal(false);

  useSheetChanges(
    () =>
      value().trim() !== savedValue() ||
      JSON.stringify(scores()) !== JSON.stringify(savedScores()) ||
      reason().trim() !== "",
  );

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
        : { ok: false, error: "This result's goal is not available." };
    });
  }

  function voidResult() {
    action.submit("void", () => voidResultEvents(props.result, reason()));
  }

  return (
    <>
      <small>
        {trackName(vigla.projection(), props.result.trackId).name} ·{" "}
        {dateText(props.result.date, vigla.today())} test day
      </small>
      <Show
        when={track()?.kind === "score"}
        fallback={
          <label>
            Corrected result ({track()?.unit})
            <input
              inputmode={track()?.kind === "reps" ? "numeric" : "decimal"}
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
      {/* Voiding is final, so it sits apart from Save and asks first. */}
      <div class="danger">
        <Show
          when={confirmVoid()}
          fallback={
            <button
              type="button"
              class="ghost"
              disabled={action.busy()}
              onClick={() => setConfirmVoid(true)}
            >
              Void result…
            </button>
          }
        >
          <p>
            Void the {dateText(props.result.date, vigla.today())} result of{" "}
            {valueText(props.result.value, track()?.unit ?? "")}? It leaves the charts and the test
            day. This cannot be undone.
          </p>
          <label>
            Reason (optional)
            <input
              maxlength={limits.reason}
              value={reason()}
              onInput={(event) => setReason(event.currentTarget.value)}
            />
          </label>
          <div class="row">
            <button type="button" class="grow" disabled={action.busy()} onClick={voidResult}>
              Void result
            </button>
            <button type="button" class="ghost grow" onClick={() => setConfirmVoid(false)}>
              Keep
            </button>
          </div>
        </Show>
      </div>
    </>
  );
}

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

/** Define a custom goal: what is measured and how it is tested. */
export function TrackSheet(props: {
  trackId: string | null;
  onClose: () => void;
  onCreated: (trackId: string) => void;
}) {
  return (
    <Sheet open={props.trackId !== null} title="New goal" onClose={props.onClose}>
      <Show when={props.trackId} keyed>
        {(trackId) => <TrackForm trackId={trackId} onCreated={props.onCreated} />}
      </Show>
    </Sheet>
  );
}

let criterionCounter = 0;

const newCriterion = () => {
  criterionCounter++;

  return { key: `criterion-${criterionCounter}`, text: "" };
};

function TrackForm(props: { trackId: string; onCreated: (trackId: string) => void }) {
  const vigla = useContext(ViglaContext);
  const [name, setName] = createSignal("");
  const [kind, setKind] = createSignal<TrackKind>("reps");
  const [protocol, setProtocol] = createSignal("");
  const [rubric, setRubric] = createSignal([newCriterion()]);

  useSheetChanges(
    () =>
      !!name().trim() ||
      !!protocol().trim() ||
      kind() !== "reps" ||
      rubric().some((criterion) => criterion.text.trim()),
  );

  const action = createSaveAction<"create">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: () => {
      vigla.toast("Goal added. Set a target to test it on test days.");
      props.onCreated(props.trackId);
    },
  });

  function save() {
    action.submit("create", () =>
      trackEvents({
        trackId: props.trackId,
        name: name(),
        kind: kind(),
        protocol: protocol(),
        rubric: rubric().map((criterion) => criterion.text),
      }),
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
      <label>
        Measured as
        <select
          value={kind()}
          onChange={(event) => {
            const value = event.currentTarget.value;

            if (value === "reps" || value === "duration" || value === "score") setKind(value);
          }}
        >
          <option value="reps">Reps</option>
          <option value="duration">Duration (seconds)</option>
          <option value="score">Score (points)</option>
        </select>
      </label>
      <label>
        Test protocol
        <textarea
          rows="3"
          maxlength={limits.note}
          value={protocol()}
          onInput={(event) => setProtocol(event.currentTarget.value)}
        />
      </label>
      <Show when={kind() === "score"}>
        <fieldset class="needs">
          <legend>Rubric: each criterion scores 0, 1 or 2</legend>
          <For each={rubric()} keyed={(criterion) => criterion.key}>
            {(criterion, index) => (
              <div class="row">
                <label class="grow">
                  Criterion {index() + 1}
                  <input
                    maxlength={limits.criterion}
                    value={criterion().text}
                    onInput={(event) => {
                      const text = event.currentTarget.value;
                      setRubric((current) =>
                        current.map((entry) =>
                          entry.key === criterion().key ? { ...entry, text } : entry,
                        ),
                      );
                    }}
                  />
                </label>
                <button
                  type="button"
                  class="plain compact end-align"
                  disabled={rubric().length === 1}
                  aria-label={`Remove criterion ${index() + 1}`}
                  onClick={() =>
                    setRubric((current) => current.filter((entry) => entry.key !== criterion().key))
                  }
                >
                  Remove
                </button>
              </div>
            )}
          </For>
          <Show when={rubric().length < limits.rubricCriteria}>
            <button
              type="button"
              class="ghost"
              onClick={() => setRubric((current) => [...current, newCriterion()])}
            >
              + Add criterion
            </button>
          </Show>
          <small>
            The target is picked from 1 to {rubric().length * 2} points, twice the number of
            criteria.
          </small>
        </fieldset>
      </Show>
      <small>The goal is tested after the preset goals, but only once it has a target.</small>
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Add goal
      </button>
    </>
  );
}
