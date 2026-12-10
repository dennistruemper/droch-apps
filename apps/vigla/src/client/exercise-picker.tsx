import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  exercisePicker,
  limits,
  trackName,
  type ExerciseUnit,
  type TrainingSet,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet } from "./chrome.tsx";
import { setCorrectionEvents, unitLabel, type SetInput } from "./forms.ts";
import { createSaveAction } from "./save-action.ts";
import { formatValue, weightLabel } from "./format.ts";
import type { Field } from "./session-model.ts";

/**
 * Pick the exercise for a set: only exercises linked to a focus goal that today's
 * equipment allows, grouped by goal. "Show all" drops both filters for this pick.
 */
export function ExercisePickerSheet(props: {
  open: boolean;
  focusTrackIds: readonly string[];
  onPick: (exerciseId: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={props.open} title="Choose exercise" onClose={props.onClose}>
      <PickerList focusTrackIds={props.focusTrackIds} onPick={props.onPick} />
    </Sheet>
  );
}

function PickerList(props: { focusTrackIds: readonly string[]; onPick: (id: string) => void }) {
  const vigla = useContext(ViglaContext);
  const [query, setQuery] = createSignal("");
  const [showAll, setShowAll] = createSignal(false);

  const picker = createMemo(() =>
    exercisePicker(vigla.projection(), {
      today: vigla.today(),
      focusTrackIds: props.focusTrackIds,
      showAll: showAll(),
      query: query(),
    }),
  );

  const groupName = (trackId: string | null) =>
    trackId ? trackName(vigla.projection(), trackId).name : "Other exercises";

  return (
    <>
      <label>
        Search
        <input
          type="search"
          maxlength={limits.name}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <Show when={picker().filtered || showAll()}>
        <div class="row">
          <p class="grow note" role="status">
            {showAll()
              ? "Showing all exercises."
              : `For your focus and today's equipment${picker().hidden ? ` · ${picker().hidden} more` : ""}.`}
          </p>
          <button
            type="button"
            class="plain compact"
            aria-pressed={showAll() ? "true" : "false"}
            onClick={() => setShowAll(!showAll())}
          >
            Show all
          </button>
        </div>
      </Show>
      <For
        each={picker().groups}
        fallback={
          <p class="note">
            {query().trim()
              ? "No exercise matches the search."
              : "No exercise fits. Show all, or add exercises in Manage."}
          </p>
        }
      >
        {(group) => (
          <section>
            <h4 class="sec-h">{groupName(group.trackId)}</h4>
            <div class="list">
              <For each={group.entries}>
                {(entry) => (
                  <button
                    type="button"
                    class="ex-row"
                    onClick={() => props.onPick(entry.exercise.id)}
                  >
                    <b>{entry.exercise.name}</b>
                    <span class="meta">
                      {entry.weight ? `${weightLabel(entry.weight)} · ` : ""}
                      {entry.exercise.unit === "reps" ? "reps" : "seconds"}
                    </span>
                  </button>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
    </>
  );
}

/** The amount, load, RPE and note of one set; the exercise's unit names the amount. */
export function SetFields(props: {
  unit: ExerciseUnit | null;
  value: Omit<SetInput, "exerciseId">;
  disabled?: boolean;
  onInput: (field: Field, text: string) => void;
}) {
  return (
    <>
      <div class="g2">
        <label>
          {props.unit ? unitLabel(props.unit) : "Amount"}
          <input
            inputmode="decimal"
            disabled={props.disabled}
            value={props.value.amount}
            onInput={(event) => props.onInput("amount", event.currentTarget.value)}
          />
        </label>
        <label>
          Extra load, kg
          <input
            inputmode="decimal"
            placeholder="−10 = assist"
            disabled={props.disabled}
            value={props.value.load}
            onInput={(event) => props.onInput("load", event.currentTarget.value)}
          />
        </label>
      </div>
      <div class="g2">
        <label>
          RPE (optional)
          <select
            disabled={props.disabled}
            value={props.value.rpe}
            onChange={(event) => props.onInput("rpe", event.currentTarget.value)}
          >
            <option value="">—</option>
            <For each={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}>
              {(value) => <option value={String(value)}>{value}</option>}
            </For>
          </select>
        </label>
        <label>
          Note
          <input
            placeholder="optional"
            maxlength={limits.note}
            disabled={props.disabled}
            value={props.value.note}
            onInput={(event) => props.onInput("note", event.currentTarget.value)}
          />
        </label>
      </div>
    </>
  );
}

/** "8 reps", "30 s". */
export function amountText(set: Pick<TrainingSet, "amount">) {
  return set.amount.kind === "reps"
    ? `${formatValue(set.amount.reps)} reps`
    : `${formatValue(set.amount.seconds)} s`;
}

/** "+5 kg", "−10 kg". */
export const loadText = (load: number) =>
  `${load < 0 ? "−" : "+"}${formatValue(Math.abs(load))} kg`;

/** Correct or void a saved set. */
export function SetSheet(props: { setId: string | null; onClose: () => void }) {
  const vigla = useContext(ViglaContext);

  const title = () => {
    const set = props.setId ? vigla.projection().sets.get(props.setId) : undefined;

    return set ? (vigla.projection().exercises.get(set.exerciseId)?.name ?? "Set") : "Set";
  };

  return (
    <Sheet open={props.setId !== null} title={title()} onClose={props.onClose}>
      <Show when={props.setId} keyed>
        {(setId) => <SetForm setId={setId} onClose={props.onClose} />}
      </Show>
    </Sheet>
  );
}

function SetForm(props: { setId: string; onClose: () => void }) {
  const vigla = useContext(ViglaContext);
  const set = () => vigla.projection().sets.get(props.setId);

  // Primitive seeds keep the draft stable while unrelated events re-project the log.
  const savedAmount = createMemo(() => {
    const amount = set()?.amount;

    return amount ? String(amount.kind === "reps" ? amount.reps : amount.seconds) : "";
  });

  const text = (value: number | null | undefined) =>
    value === null || value === undefined ? "" : String(value);

  const savedLoad = createMemo(() => text(set()?.loadKg));
  const savedRpe = createMemo(() => text(set()?.rpe));
  const savedNote = createMemo(() => set()?.note ?? "");
  const [amount, setAmount] = createSignal(() => savedAmount());
  const [load, setLoad] = createSignal(() => savedLoad());
  const [rpe, setRpe] = createSignal(() => savedRpe());
  const [note, setNote] = createSignal(() => savedNote());

  const action = createSaveAction<"save" | "void">({
    append: (drafts) => vigla.append(drafts),
    toast: vigla.toast,
    onDone: (done) => {
      vigla.toast(done === "void" ? "Set voided" : "Set corrected");
      props.onClose();
    },
  });

  const setters: Record<Field, (text: string) => void> = {
    amount: setAmount,
    load: setLoad,
    rpe: setRpe,
    note: setNote,
  };

  function save() {
    action.submit("save", () => {
      const current = set();

      return current
        ? setCorrectionEvents(current, {
            amount: amount(),
            load: load(),
            rpe: rpe(),
            note: note(),
          })
        : { ok: false, error: "This set no longer exists." };
    });
  }

  function voidSet() {
    action.submit("void", () => ({
      ok: true,
      value: [{ type: "training.set-voided", payload: { setId: props.setId } }],
    }));
  }

  return (
    <div class="set">
      <SetFields
        unit={set()?.amount.kind ?? null}
        value={{ amount: amount(), load: load(), rpe: rpe(), note: note() }}
        onInput={(field, text) => setters[field](text)}
      />
      <Show when={action.error()}>
        <p role="alert">{action.error()}</p>
      </Show>
      <button type="button" disabled={action.busy()} onClick={save}>
        Save correction
      </button>
      <button type="button" class="ghost" disabled={action.busy()} onClick={voidSet}>
        Void set
      </button>
    </div>
  );
}
