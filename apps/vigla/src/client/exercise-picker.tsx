import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  useContext,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  exercisePicker,
  isExerciseSearch,
  limits,
  localDate,
  trackName,
  type ExerciseUnit,
  type PickerEntry,
  type PickerGroup,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { setCorrectionEvents, unitLabel, type SetInput } from "./set-events.ts";
import { createSaveAction } from "./save-action.ts";
import { dateText, setAmountText, setDetails } from "./format.ts";
import {
  effortChoices,
  effortLabel,
  effortQuestion,
  effortText,
  hasMoreInput,
  tapEffort,
  typedRpe,
} from "./effort.ts";
import type { Field } from "./session-model.ts";

/**
 * Pick the exercise for a set: only exercises linked to a focus goal that today's
 * equipment allows, grouped by goal, after the exercises of this session (`sessionId`)
 * and the two before it. "Show all" drops both filters for this pick, and a
 * search always looks through all exercises.
 * A past session passes `ignoreEquipment`, since today's equipment says nothing about it.
 */
export function ExercisePickerSheet(props: {
  open: boolean;
  focusTrackIds: readonly string[];
  sessionId?: string | null;
  ignoreEquipment?: boolean;
  onPick: (exerciseId: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={props.open} title="Choose exercise" tall onClose={props.onClose}>
      <PickerList
        focusTrackIds={props.focusTrackIds}
        sessionId={props.sessionId ?? null}
        ignoreEquipment={!!props.ignoreEquipment}
        onPick={props.onPick}
      />
    </Sheet>
  );
}

function PickerList(props: {
  focusTrackIds: readonly string[];
  sessionId?: string | null;
  ignoreEquipment: boolean;
  onPick: (id: string) => void;
}) {
  const vigla = useContext(ViglaContext);
  const [query, setQuery] = createSignal("");
  const [showAll, setShowAll] = createSignal(false);

  const picker = createMemo(() =>
    exercisePicker(vigla.projection(), {
      today: vigla.today(),
      focusTrackIds: props.focusTrackIds,
      sessionId: props.sessionId ?? null,
      showAll: showAll(),
      query: query(),
      ignoreEquipment: props.ignoreEquipment,
    }),
  );

  const filterText = () =>
    [
      ...(picker().byFocus ? ["focus"] : []),
      ...(picker().byEquipment ? ["today's equipment"] : []),
    ].join(" and ");

  const groupName = (group: PickerGroup) => {
    switch (group.kind) {
      case "recent":
        return "Recent";
      case "matches":
        return "Matches";
      case "outside":
        return `Outside ${filterText()}`;
      case "other":
        return "Other exercises";
      case "goal":
        return group.trackId ? trackName(vigla.projection(), group.trackId).name : "";
    }
  };

  /** "also Pull-ups, Hang · last 8 reps, Dec 16", or the unit before the first set. */
  const entryMeta = (entry: PickerEntry, group: PickerGroup) => {
    const own = entry.exercise.name.toLocaleLowerCase();

    // A goal the name already says, such as Hang for Dead hang, tells nothing new.
    const others = entry.otherTrackIds
      .map((trackId) => trackName(vigla.projection(), trackId).short)
      .filter((name) => !own.includes(name.toLocaleLowerCase()));

    const last = entry.lastSet;

    return [
      ...(others.length ? [`${group.kind === "goal" ? "also " : ""}${others.join(", ")}`] : []),
      last
        ? `last ${setAmountText(last)}, ${dateText(localDate(last.loggedAt), vigla.today())}`
        : entry.exercise.unit,
    ].join(" · ");
  };

  return (
    <>
      {/* The phone's own language must not correct English exercise names. */}
      <input
        type="search"
        aria-label="Search"
        placeholder="Search all exercises"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="search"
        maxlength={limits.name}
        value={query()}
        onInput={(event) => setQuery(event.currentTarget.value)}
      />
      <Show when={!isExerciseSearch(query()) && (picker().hidden > 0 || showAll())}>
        <div class="row">
          <p class="grow note" role="status">
            {showAll() ? "Showing all exercises." : `${picker().hidden} hidden by ${filterText()}`}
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
            {isExerciseSearch(query())
              ? "No exercise matches the search. Add exercises in Manage."
              : "No exercise fits. Show all, or add exercises in Manage."}
          </p>
        }
      >
        {(group) => (
          <section>
            <h4 class="sec-h">{groupName(group)}</h4>
            <div class="list">
              <For each={group.entries}>
                {(entry) => (
                  <button
                    type="button"
                    class="ex-row"
                    onClick={() => props.onPick(entry.exercise.id)}
                  >
                    <b>{entry.exercise.name}</b>
                    <span class="meta">{entryMeta(entry, group)}</span>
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

/**
 * The amount, load, effort and note of one set; the exercise's unit names the amount
 * and asks for the effort. Effort and note sit in a "More" fold that opens by itself
 * when it holds a value, so the default entry stays compact.
 */
export function SetFields(props: {
  unit: ExerciseUnit | null;
  value: Omit<SetInput, "exerciseId">;
  disabled?: boolean;
  onInput: (field: Field, text: string) => void;
  /** The amount is what Save set complained about. */
  amountInvalid?: boolean;
  /** Lets the screen put the cursor in the amount for the next set. */
  amountRef?: (element: HTMLInputElement) => void;
  /** A new value means a new set is entered here; a fold opened by hand closes again. */
  entryKey?: string | number;
  /** Assistance chosen before a number belongs to one exercise. */
  exerciseId?: string;
  /** Shown between amount and load and the fold, such as a stopwatch. */
  children?: JSX.Element;
}) {
  const id = createUniqueId();
  // Assistance is a negative load. A phone's number pad has no minus, so the sign is a
  // button and the field holds the number; before a number the choice lives here.
  const [assist, setAssist] = createSignal(false);
  const magnitude = () => props.value.load.trim().replace(/^[-−]/, "");
  const assisted = () => (props.value.load.trim() ? /^\s*[-−]/.test(props.value.load) : assist());

  function inputLoad(text: string, negative: boolean) {
    setAssist(negative);
    props.onInput("load", text && negative ? `-${text}` : text);
  }

  // Opened by hand or by a value; a value cleared inside the open fold keeps it open.
  const [opened, setOpened] = createSignal(false);

  // A new entry keeps the fold open only for a value it already holds, such as a draft
  // restored before the session's sets arrived; a fold opened by hand closes.
  createEffect(
    () => ({ key: props.entryKey, more: hasMoreInput(props.value) }),
    (next, previous) => {
      if (previous && next.key !== previous.key) setOpened(next.more);
    },
  );

  // Like typed values, a sign chosen before the first exercise stays with it.
  createEffect(
    () => props.exerciseId ?? "",
    (exerciseId, previous) => {
      if (previous && exerciseId !== previous) setAssist(false);
    },
  );

  const moreText = () => {
    const rpe = typedRpe(props.value.rpe);
    const note = props.value.note.trim();

    const filled = [
      ...(rpe !== null && props.unit ? [effortText(props.unit, rpe)] : []),
      ...(note ? [`“${note}”`] : []),
    ];

    if (filled.length) return filled.join(" · ");

    return props.unit === "reps" ? "reps left, note" : props.unit ? "effort, note" : "note";
  };

  return (
    <>
      <div class="g2">
        <label>
          {props.unit ? unitLabel(props.unit) : "Amount"}
          <input
            ref={(element) => props.amountRef?.(element)}
            inputmode={props.unit === "reps" ? "numeric" : "decimal"}
            aria-invalid={props.amountInvalid ? "true" : undefined}
            disabled={props.disabled}
            value={props.value.amount}
            onInput={(event) => props.onInput("amount", event.currentTarget.value)}
          />
        </label>
        <div>
          <label for={`${id}-load`}>{assisted() ? "Assistance, kg" : "Extra load, kg"}</label>
          <div class="load">
            <button
              type="button"
              class="ghost"
              aria-label="Assistance instead of extra load"
              aria-pressed={assisted() ? "true" : "false"}
              disabled={props.disabled}
              onClick={() => inputLoad(magnitude(), !assisted())}
            >
              {assisted() ? "−" : "+"}
            </button>
            <input
              id={`${id}-load`}
              inputmode="decimal"
              disabled={props.disabled}
              value={magnitude()}
              onInput={(event) => {
                const field = event.currentTarget;
                const typed = field.value.trim();
                const signed = /^[-−]/.test(typed);
                const text = typed.replace(/^[-−]/, "");

                // A typed or pasted minus turns the button instead.
                if (signed) field.value = text;
                inputLoad(text, signed || assisted());
              }}
            />
          </div>
        </div>
      </div>
      {props.children}
      <details
        class="fold more"
        open={opened() || hasMoreInput(props.value)}
        onToggle={(event) => setOpened(event.currentTarget.open)}
      >
        <summary>
          More <span class="meta">· {moreText()}</span>
        </summary>
        <Show when={props.unit}>
          {(unit) => (
            <EffortChoices
              unit={unit()}
              value={props.value.rpe}
              disabled={!!props.disabled}
              onInput={(text) => props.onInput("rpe", text)}
            />
          )}
        </Show>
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
      </details>
    </>
  );
}

/** One optional, single choice: reps left for reps, an effort word for seconds. */
function EffortChoices(props: {
  unit: ExerciseUnit;
  value: string;
  disabled: boolean;
  onInput: (text: string) => void;
}) {
  const id = createUniqueId();

  const selected = () => {
    const rpe = typedRpe(props.value);

    return rpe === null ? null : effortLabel(props.unit, rpe);
  };

  return (
    <div class="effort">
      <span class="label" id={`${id}-q`}>
        {effortQuestion[props.unit].label}
      </span>
      <span class="note" id={`${id}-hint`}>
        {effortQuestion[props.unit].hint}
      </span>
      <div class="seg" role="group" aria-labelledby={`${id}-q`} aria-describedby={`${id}-hint`}>
        <For each={effortChoices[props.unit]}>
          {(choice) => (
            <button
              type="button"
              aria-pressed={selected() === choice.label ? "true" : "false"}
              disabled={props.disabled}
              onClick={() => props.onInput(tapEffort(props.unit, props.value, choice))}
            >
              {choice.label}
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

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
  const [confirmVoid, setConfirmVoid] = createSignal(false);

  useSheetChanges(
    () =>
      amount().trim() !== savedAmount() ||
      load().trim() !== savedLoad() ||
      rpe() !== savedRpe() ||
      note().trim() !== savedNote(),
  );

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
              Void set…
            </button>
          }
        >
          <p>
            Void {vigla.projection().exercises.get(set()?.exerciseId ?? "")?.name ?? "this set"}
            {set() ? `, ${setDetails(set()!)}` : ""}? It leaves the session and the charts. This
            cannot be undone.
          </p>
          <div class="row">
            <button type="button" class="grow" disabled={action.busy()} onClick={voidSet}>
              Void set
            </button>
            <button type="button" class="ghost grow" onClick={() => setConfirmVoid(false)}>
              Keep
            </button>
          </div>
        </Show>
      </div>
    </div>
  );
}
