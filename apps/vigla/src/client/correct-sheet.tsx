import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { limits, trackName, type Result } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { correctionEvents, voidResultEvents } from "./result-events.ts";
import { createSaveAction } from "./save-action.ts";
import { dateText, formatValue, valueText } from "./format.ts";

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
