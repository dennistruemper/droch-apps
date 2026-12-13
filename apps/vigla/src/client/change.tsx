import { Show } from "solid-js";
import type { Change } from "../domain/index.ts";
import { arrowLabel, arrowText, dateText, unitText } from "./format.ts";

/**
 * The one way a change since the last recorded result reads everywhere: an arrow and
 * the amount, and the date compared with when it is not the previous test day.
 */
export function ChangeText(props: {
  change: Change;
  today: string;
  /** Adds the unit, e.g. "↑2 reps". */
  unit?: string;
  /** Names the date even after the previous test day, as on goal pages. */
  alwaysDate?: boolean;
}) {
  const delta = () => (props.change.kind === "delta" ? props.change : null);

  return (
    <Show
      when={delta()}
      fallback={
        <span class="skip">
          {props.change.kind === "latest-skipped"
            ? "skipped"
            : props.change.kind === "first"
              ? "first"
              : "–"}
        </span>
      }
    >
      {(change) => (
        <>
          <span aria-hidden="true">
            {arrowText(change().value)}
            {props.unit ? ` ${unitText(props.unit, change().value)}` : ""}
          </span>
          <span class="visually-hidden">
            {arrowLabel(change().value)}
            {props.unit && change().value ? ` ${unitText(props.unit, change().value)}` : ""}
          </span>
          <Show when={props.alwaysDate || !change().adjacent}>
            <small class="since">since {dateText(change().since, props.today)}</small>
          </Show>
        </>
      )}
    </Show>
  );
}
