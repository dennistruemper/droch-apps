import type { EventDraft, Goal, Projection, Track } from "../domain/index.ts";
import type { Checked } from "./form-check.ts";
import { goalEvents, trackArchiveEvents, trackRenameEvents } from "./goal-events.ts";

/** What the log holds for the goal being edited. */
export type Saved = {
  /** The active target as typed text; empty without one. */
  target: string;
  targetDate: string;
  baseline: string;
  name: string;
  /** Score goals pick their target on a slider from 1 to this rubric maximum. */
  scoreMax: number | null;
};

/** The one open question: retire or delete the target, or archive the goal. */
export type Confirm = "none" | "retire" | "delete" | "archive";

export type Action = "set" | "change" | "reached" | "abandoned" | "delete" | "rename" | "archive";

/** The goal sheet: target, date, baseline and the custom goal's name. */
export type Model = {
  saved: Saved;
  target: string;
  targetDate: string;
  baseline: string;
  name: string;
  confirm: Confirm;
};

export type Message =
  /** The log's version of the goal, after every projection. */
  | { kind: "saved"; saved: Saved }
  | { kind: "target"; text: string }
  | { kind: "target-date"; text: string }
  | { kind: "baseline"; resultId: string }
  | { kind: "name"; text: string }
  | { kind: "ask"; confirm: Exclude<Confirm, "none"> }
  | { kind: "keep" }
  /** The active goal and its track as the log holds them at the tap. */
  | { kind: "save"; trackId: string; active: Goal | null; track: Track | null; goalId: string }
  | { kind: "retire"; reason: "reached" | "abandoned"; active: Goal | null }
  | { kind: "delete"; active: Goal | null }
  | { kind: "rename"; trackId: string; projection: Projection }
  | { kind: "archive"; trackId: string; projection: Projection };

/** Checked events for the form's save action, which appends them one at a time. */
export type Command = { kind: "submit"; action: Action; checked: Checked<EventDraft[]> };

export type Transition = { model: Model; commands: Command[] };

/**
 * The saved state of a track's goal: its active target, if any, and its name. A chosen
 * baseline outside `baselineIds` (results that can be a baseline) no longer applies, so
 * the form shows the automatic one instead.
 */
export const savedOf = (
  track: Track | undefined,
  active: Goal | null,
  name: string,
  baselineIds?: readonly string[],
): Saved => ({
  target: active ? String(active.target) : "",
  targetDate: active?.targetDate ?? "",
  baseline:
    active?.baselineResultId && (!baselineIds || baselineIds.includes(active.baselineResultId))
      ? active.baselineResultId
      : "",
  name,
  scoreMax: track?.kind === "score" && track.rubric?.length ? track.rubric.length * 2 : null,
});

/** A score target from 1 to the maximum; anything else, also nothing typed, is the maximum. */
export function scoreTarget(maximum: number, value: string) {
  const number = Number(value);

  return Number.isInteger(number) && number >= 1 && number <= maximum
    ? String(number)
    : String(maximum);
}

/** The target as it would be saved: clamped on a score goal's slider, otherwise trimmed. */
const effectiveTarget = (scoreMax: number | null, value: string) =>
  scoreMax ? scoreTarget(scoreMax, value) : value.trim();

/** A form without a goal; `saved` then sets it to the log's version. */
export function init(): Model {
  return {
    saved: { target: "", targetDate: "", baseline: "", name: "", scoreMax: null },
    target: "",
    targetDate: "",
    baseline: "",
    name: "",
    confirm: "none",
  };
}

/** Something typed that closing the sheet would lose. */
export const changed = (model: Model) =>
  effectiveTarget(model.saved.scoreMax, model.target) !==
    effectiveTarget(model.saved.scoreMax, model.saved.target) ||
  model.targetDate !== model.saved.targetDate ||
  model.baseline !== model.saved.baseline ||
  model.name.trim() !== model.saved.name;

/** The target shown on a score goal's slider. */
export const sliderTarget = (model: Model, maximum: number) => scoreTarget(maximum, model.target);

const fields = ["target", "targetDate", "baseline", "name"] as const;

export function update(model: Model, message: Message): Transition {
  const change = (patch: Partial<Model>): Transition => ({
    model: { ...model, ...patch },
    commands: [],
  });

  const submit = (action: Action, checked: Checked<EventDraft[]>): Transition => ({
    model,
    commands: [{ kind: "submit", action, checked }],
  });

  const unchanged: Transition = { model, commands: [] };

  switch (message.kind) {
    case "saved": {
      // A field follows the log only when the log changed it, as with a sync from another
      // device or this form's own rename; any other re-projection keeps what was typed.
      const next = message.saved;
      const reset = fields.filter((field) => next[field] !== model.saved[field]);

      if (!reset.length && next.scoreMax === model.saved.scoreMax) return unchanged;

      return change({
        saved: next,
        ...Object.fromEntries(reset.map((field) => [field, next[field]])),
      });
    }

    case "target":
      return change({ target: message.text });
    case "target-date":
      return change({ targetDate: message.text });
    case "baseline":
      return change({ baseline: message.resultId });
    case "name":
      return change({ name: message.text });
    case "ask":
      return change({ confirm: message.confirm });
    case "keep":
      return change({ confirm: "none" });
    case "save": {
      const max = model.saved.scoreMax;

      return submit(
        message.active ? "change" : "set",
        goalEvents(
          {
            trackId: message.trackId,
            target: max ? scoreTarget(max, model.target) : model.target,
            targetDate: model.targetDate,
            baselineResultId: model.baseline,
          },
          message.active,
          message.goalId,
          message.track,
        ),
      );
    }

    // Retiring, deleting and archiving each need their confirmed second step.
    case "retire":
      return model.confirm === "retire" && message.active
        ? submit(message.reason, {
            ok: true,
            value: [
              {
                type: "goal.retired",
                payload: { goalId: message.active.id, reason: message.reason },
              },
            ],
          })
        : unchanged;
    case "delete":
      return model.confirm === "delete" && message.active
        ? submit("delete", {
            ok: true,
            value: [{ type: "goal.voided", payload: { goalId: message.active.id } }],
          })
        : unchanged;
    case "rename":
      return submit("rename", trackRenameEvents(message.projection, message.trackId, model.name));
    case "archive":
      return model.confirm === "archive"
        ? submit("archive", trackArchiveEvents(message.projection, message.trackId))
        : unchanged;
  }
}
