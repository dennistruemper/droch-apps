import { limits, type EventDraft, type Result, type Track } from "../domain/index.ts";
import { parseNumber, type Checked } from "./form-check.ts";

/** Correct a recorded result: rubric scores for score tracks, otherwise a number. */
export function correctionEvents(
  track: Pick<Track, "kind" | "rubric">,
  result: Pick<Result, "id">,
  input: { value: string; scores: readonly number[] },
): Checked<EventDraft[]> {
  if (track.kind === "score") {
    const scores = input.scores.flatMap((score): (0 | 1 | 2)[] =>
      score === 0 || score === 1 || score === 2 ? [score] : [],
    );

    if (scores.length !== input.scores.length || scores.length !== (track.rubric?.length ?? 0))
      return { ok: false, error: "Score every criterion." };

    return {
      ok: true,
      value: [
        {
          type: "test.result-corrected",
          payload: {
            resultId: result.id,
            value: scores.reduce<number>((sum, score) => sum + score, 0),
            rubricScores: scores,
          },
        },
      ],
    };
  }

  const value = parseNumber(input.value);
  const reps = track.kind === "reps";
  const maximum = reps ? limits.resultValue : limits.seconds;

  if (
    !input.value.trim() ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > maximum ||
    (reps && !Number.isInteger(value))
  )
    return {
      ok: false,
      error: reps
        ? `Enter whole reps from 0 to ${maximum}.`
        : `Enter seconds from 0 to ${maximum}.`,
    };

  return {
    ok: true,
    value: [
      {
        type: "test.result-corrected",
        payload: { resultId: result.id, value: Math.round(value * 10) / 10 },
      },
    ],
  };
}

/** Void a result with an optional reason. */
export function voidResultEvents(
  result: Pick<Result, "id">,
  reason: string,
): Checked<EventDraft[]> {
  const text = reason.trim();

  if (text.length > limits.reason)
    return { ok: false, error: `Keep the reason to ${limits.reason} characters.` };

  return {
    ok: true,
    value: [
      {
        type: "test.result-voided",
        payload: { resultId: result.id, ...(text ? { reason: text } : {}) },
      },
    ],
  };
}
