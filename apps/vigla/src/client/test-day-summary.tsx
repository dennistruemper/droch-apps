import { createMemo, For, Show, useContext } from "solid-js";
import { useNavigate } from "@solidjs/router";
import {
  activeGoals,
  countedTestDays,
  goalSummary,
  resultChange,
  trackName,
} from "../domain/index.ts";
import { ViglaContext } from "./context.ts";
import { ChangeText } from "./change.tsx";
import { DiscardTestDay } from "./today.tsx";
import { dateText, formatValue, unitText } from "./format.ts";
import type { Message, Model } from "./test-day-model.ts";

/** The summary of a test day: every test with its result or skip reason. */
export function Summary(props: {
  dayId: string;
  model: Model;
  dispatch: (message: Message) => void;
  headingRef: (element: HTMLElement) => void;
}) {
  const vigla = useContext(ViglaContext);

  const rows = createMemo(() => {
    const projection = vigla.projection();
    const day = projection.testDays.get(props.dayId);

    if (!day) return [];
    const counted = countedTestDays(projection);
    // Start and target belong to the current goals, so older test days leave them out.
    const current = !day.completed || counted.at(-1)?.id === day.id;
    const goals = current ? activeGoals(projection) : [];

    return props.model.trackIds.map((trackId, index) => {
      const entry = day.entries.get(trackId);
      const result = entry?.kind === "result" ? projection.results.get(entry.resultId) : undefined;
      const value = result && !result.voided ? result.value : null;

      const goal = goals.find((active) => active.track.id === trackId)?.goal;
      const baseline = goal ? goalSummary(projection, goal)?.baseline : null;

      return {
        trackId,
        progress: goal
          ? `${baseline ? `start ${formatValue(baseline.value)} · ` : ""}target ${formatValue(goal.target)}`
          : null,
        label: `${index + 1}. ${trackName(projection, trackId).name}`,
        unit: projection.tracks.get(trackId)?.unit ?? "",
        value,
        skipped: entry?.kind === "skipped" ? entry.reason : null,
        // The same change as on Today and the goal pages: since the last recorded result.
        change: value === null ? null : resultChange(projection, trackId, day, value, counted),
      };
    });
  });

  const navigate = useNavigate();
  const day = () => vigla.projection().testDays.get(props.dayId);
  const open = () => rows().filter((row) => row.value === null && row.skipped === null).length;

  return (
    <>
      <section>
        <h1 class="summary-title" tabindex="-1" ref={(element) => props.headingRef(element)}>
          Test day, {day() ? dateText(day()!.date, vigla.today()) : ""}
        </h1>
        <small>
          {day()?.completed
            ? `Completed. ${open() ? `${open()} of ${rows().length} tests have no result.` : ""}`
            : open()
              ? `${open()} of ${rows().length} tests are still open. Record or skip them before completing.`
              : `All ${rows().length} tests recorded or skipped.`}{" "}
          Tap a test to change it. Change is since the last result.
        </small>
      </section>
      <table>
        <thead>
          <tr>
            <th scope="col">Test</th>
            <th scope="col" class="r">
              Today
            </th>
            <th scope="col" class="r">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={rows()}>
            {(row, index) => (
              <tr>
                <td>
                  <button
                    type="button"
                    class="plain row-link"
                    disabled={!!props.model.pending}
                    onClick={() => props.dispatch({ kind: "go-to", index: index() })}
                  >
                    {row.label}
                  </button>
                  <Show when={row.progress}>
                    <small>{row.progress}</small>
                  </Show>
                </td>
                <td class="r num">
                  <b>{row.value === null ? "—" : formatValue(row.value)}</b>
                  {row.value === null ? (
                    <>
                      <br />
                      <small>{row.skipped ? `skipped: ${row.skipped}` : "open"}</small>
                    </>
                  ) : (
                    ` ${unitText(row.unit, row.value)}`
                  )}
                </td>
                <td class="r num">
                  <Show when={row.change}>
                    {(change) => (
                      <ChangeText change={change()} today={vigla.today()} unit={row.unit} />
                    )}
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.model.error}>
        <p role="alert">{props.model.error}</p>
      </Show>
      <Show when={!day()?.completed && open() > 0}>
        <p class="note end-align" id="vigla-complete-reason">
          {open()} {open() === 1 ? "test is" : "tests are"} still open
        </p>
      </Show>
      <div class="foot">
        <button type="button" class="ghost" onClick={() => props.dispatch({ kind: "review" })}>
          Review
        </button>
        <Show
          when={!day()?.completed}
          fallback={
            <button
              type="button"
              disabled={!!props.model.pending}
              onClick={() => (vigla.canGoBack() ? history.back() : navigate("/vigla/"))}
            >
              Done
            </button>
          }
        >
          <button
            type="button"
            disabled={open() > 0 || !!props.model.pending}
            aria-describedby={open() > 0 ? "vigla-complete-reason" : undefined}
            onClick={() => props.dispatch({ kind: "complete" })}
          >
            Complete test day
          </button>
        </Show>
      </div>
      <Show when={day() && !day()!.completed}>
        <DiscardTestDay day={day()!} onDone={() => navigate("/vigla/")} />
      </Show>
    </>
  );
}
