import { createSignal, For, Show, useContext } from "solid-js";
import { limits, type TrackKind } from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { Sheet, useSheetChanges } from "./chrome.tsx";
import { trackEvents } from "./goal-events.ts";
import { createSaveAction } from "./save-action.ts";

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
