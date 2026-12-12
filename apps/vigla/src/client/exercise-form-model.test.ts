import { describe, expect, it } from "vitest";
import { equipmentKinds } from "../domain/index.ts";
import {
  canAddGroup,
  changed,
  init,
  savedOf,
  update,
  type Message,
  type Model,
} from "./exercise-form-model.ts";
import { presetProjection, pushUps } from "./form-test-fixtures.ts";

const plank = "preset:exercise-plank";
const projection = presetProjection;

/** A goal the plank does not pay onto. */
const unlinked = projection.trackOrder.find(
  (trackId) => !projection.exercises.get(plank)!.contributions.has(trackId),
)!;

const run = (model: Model, ...messages: Message[]) =>
  messages.reduce((current, message) => update(current, message).model, model);

/** The sheet as it opens for an exercise of the log. */
const opened = (exerciseId = plank) =>
  run(init(), { kind: "saved", saved: savedOf(projection.exercises.get(exerciseId)) });

describe("exercise form", () => {
  it("follows the log only for fields the log changed", () => {
    const plankModel = opened();
    expect(plankModel.name).toBe(projection.exercises.get(plank)!.name);

    const typed = run(
      plankModel,
      { kind: "name", text: "Long plank" },
      { kind: "unit", unit: "reps" },
    );

    // Any other re-projection (an unrelated event, a sync) keeps what was typed.
    const same = update(typed, { kind: "saved", saved: savedOf(projection.exercises.get(plank)) });
    expect(same.model).toBe(typed);

    // Another device links the exercise to a further goal: only the links follow.
    const synced = run(typed, {
      kind: "saved",
      saved: { ...typed.saved, links: new Map([...typed.saved.links, [pushUps, "secondary"]]) },
    });

    expect(synced.name).toBe("Long plank");
    expect(synced.unit).toBe("reps");
    expect(synced.links.get(pushUps)).toBe("secondary");
  });

  it("counts only real changes as unsaved, so closing asks only then", () => {
    const form = opened();
    expect(changed(form)).toBe(false);
    expect(changed(run(form, { kind: "name", text: ` ${form.name} ` }))).toBe(false);

    // "—" on a goal that was never linked is no change; full and back to "—" neither.
    expect(changed(run(form, { kind: "link", trackId: unlinked, weight: null }))).toBe(false);
    const linked = run(form, { kind: "link", trackId: unlinked, weight: "primary" });
    expect(changed(linked)).toBe(true);
    expect(changed(run(linked, { kind: "link", trackId: unlinked, weight: null }))).toBe(false);

    const unit = run(form, { kind: "unit", unit: form.unit === "reps" ? "seconds" : "reps" });
    expect(changed(unit)).toBe(true);
    expect(changed(run(unit, { kind: "unit", unit: form.unit }))).toBe(false);

    // An empty requirement is a change, removing it again is not.
    const added = run(form, { kind: "group-add" });
    expect(changed(added)).toBe(true);
    expect(changed(run(added, { kind: "group-remove", key: added.groups.at(-1)!.key }))).toBe(
      false,
    );
  });

  it("keeps each requirement's key and choices when another one changes", () => {
    const form = run(opened(), { kind: "group-add" }, { kind: "group-add" }, { kind: "group-add" });

    const keys = form.groups.slice(-3).map((group) => group.key);
    const [first, second, third] = [keys[0]!, keys[1]!, keys[2]!];

    const chosen = run(
      form,
      { kind: "group-toggle", key: first, item: "pull-up-bar" },
      { kind: "group-toggle", key: third, item: "kettlebell" },
      { kind: "group-toggle", key: third, item: "dumbbell" },
      { kind: "group-toggle", key: third, item: "kettlebell" },
      { kind: "group-remove", key: second },
    );

    expect(chosen.groups.slice(-2)).toEqual([
      { key: first, kinds: ["pull-up-bar"] },
      { key: third, kinds: ["dumbbell"] },
    ]);

    // A new requirement never takes the key of a removed one.
    const again = run(chosen, { kind: "group-add" });
    expect(again.groups.map((group) => group.key)).not.toContain(second);
  });

  it("offers a requirement per kind of equipment at most", () => {
    const full = run(opened(), ...equipmentKinds.map((): Message => ({ kind: "group-add" })));

    expect(full.groups).toHaveLength(equipmentKinds.length);
    expect(canAddGroup(full)).toBe(false);
    expect(update(full, { kind: "group-add" }).model).toBe(full);
  });

  it("checks links and requirements against the log when saving", () => {
    const fresh = run(init(), { kind: "name", text: "Ring row" });
    const target = { exerciseId: "new", projection };

    expect(update(fresh, { kind: "save", ...target }).commands).toEqual([
      {
        kind: "submit",
        action: "save",
        checked: { ok: false, error: "Link at least one goal, as full or half." },
      },
    ]);

    const empty = run(
      fresh,
      { kind: "link", trackId: pushUps, weight: "secondary" },
      { kind: "group-add" },
    );

    expect(update(empty, { kind: "save", ...target }).commands[0]?.checked).toEqual({
      ok: false,
      error: "Equipment 1: choose at least one item, or remove it.",
    });

    const ready = run(empty, {
      kind: "group-toggle",
      key: empty.groups[0]!.key,
      item: "rings-trx",
    });

    expect(update(ready, { kind: "save", ...target }).commands[0]?.checked).toMatchObject({
      ok: true,
      value: [
        {
          type: "exercise.defined",
          payload: {
            exerciseId: "new",
            name: "Ring row",
            equipment: [["rings-trx"]],
            unit: "reps",
          },
        },
        { type: "exercise.contribution-set", payload: { trackId: pushUps, weight: "secondary" } },
      ],
    });
  });

  it("archives only from the confirmed second step and restores at once", () => {
    const form = opened();
    const target = { exerciseId: plank, projection };

    expect(update(form, { kind: "archive", ...target }).commands).toEqual([]);

    const asking = run(form, { kind: "archive-open" });
    expect(update(asking, { kind: "archive", ...target }).commands).toEqual([
      {
        kind: "submit",
        action: "archive",
        checked: {
          ok: true,
          value: [{ type: "exercise.archived", payload: { exerciseId: plank } }],
        },
      },
    ]);
    expect(update(run(asking, { kind: "keep" }), { kind: "archive", ...target }).commands).toEqual(
      [],
    );

    // Restoring an exercise that is not archived writes nothing.
    expect(update(form, { kind: "restore", ...target }).commands[0]?.checked).toEqual({
      ok: false,
      error: "This exercise is not archived.",
    });
  });
});
