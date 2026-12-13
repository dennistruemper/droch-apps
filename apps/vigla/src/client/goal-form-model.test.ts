import { describe, expect, it } from "vitest";
import { limits, type Goal, type Track } from "../domain/index.ts";
import { presetProjection, pushUps, seeded } from "./form-test-fixtures.ts";
import { changed, init, savedOf, update, type Message, type Model } from "./goal-form-model.ts";

const projection = presetProjection;
const reps = projection.tracks.get(pushUps)!;
const score = [...projection.tracks.values()].find((track) => track.kind === "score")!;
const duration = [...projection.tracks.values()].find((track) => track.kind === "duration")!;

const goal = (track: Track, target: number, targetDate: string | null = null): Goal => ({
  id: `goal-${track.id}`,
  trackId: track.id,
  target,
  targetDate,
  baselineResultId: null,
  setOn: "2026-09-01",
  setAt: "0000000000001:0000:phone001",
  status: { kind: "active" },
});

const run = (model: Model, ...messages: Message[]) =>
  messages.reduce((current, message) => update(current, message).model, model);

/** The sheet as it opens for a track and its active goal. */
const opened = (track: Track, active: Goal | null = null, name = "Goal") =>
  run(init(), { kind: "saved", saved: savedOf(track, active, name) });

const save = (model: Model, track: Track, active: Goal | null = null) =>
  update(model, { kind: "save", trackId: track.id, active, track, goalId: "new" }).commands;

describe("goal form", () => {
  it("validates the target by how the goal is measured", () => {
    const typed = (track: Track, text: string) =>
      save(run(opened(track), { kind: "target", text }), track)[0]?.checked;

    expect(typed(reps, "7.5")).toEqual({
      ok: false,
      error: `Enter whole reps from 1 to ${limits.resultValue}.`,
    });
    expect(typed(reps, "8")).toMatchObject({ ok: true, value: [{ payload: { target: 8 } }] });
    expect(typed(duration, "7,5")).toMatchObject({
      ok: true,
      value: [{ payload: { target: 7.5 } }],
    });
  });

  it("clamps a score target to the rubric maximum, also when nothing was picked", () => {
    const maximum = score.rubric!.length * 2;
    const form = opened(score);
    expect(form.saved.scoreMax).toBe(maximum);

    // The slider shows the maximum for an empty target, so leaving it there is no change.
    expect(changed(form)).toBe(false);
    expect(changed(run(form, { kind: "target", text: String(maximum) }))).toBe(false);
    expect(changed(run(form, { kind: "target", text: "1" }))).toBe(true);

    for (const text of ["", "0", String(maximum + 1), "2.5"])
      expect(save(run(form, { kind: "target", text }), score)[0]?.checked).toMatchObject({
        ok: true,
        value: [{ type: "goal.set", payload: { target: maximum } }],
      });

    expect(save(run(form, { kind: "target", text: "2" }), score)[0]?.checked).toMatchObject({
      value: [{ payload: { target: 2 } }],
    });
  });

  it("changes only what differs from the active target, and nothing when unchanged", () => {
    const active = goal(reps, 40, "2027-03-01");
    const form = opened(reps, active);
    expect(form.target).toBe("40");

    expect(save(form, reps, active)).toEqual([
      { kind: "submit", action: "change", checked: { ok: true, value: [] } },
    ]);

    expect(
      save(run(form, { kind: "target-date", text: "" }), reps, active)[0]?.checked,
    ).toMatchObject({
      value: [{ type: "goal.target-changed", payload: { goalId: active.id, targetDate: null } }],
    });
  });

  it("follows the log only for fields the log changed", () => {
    const active = goal(reps, 40);
    const typed = run(opened(reps, active), { kind: "target-date", text: "2027-06-01" });

    // An unrelated re-projection keeps the typed date.
    const same = update(typed, { kind: "saved", saved: savedOf(reps, active, "Goal") });
    expect(same.model).toBe(typed);

    // Another device changes the target: the target follows, the typed date stays.
    const synced = run(typed, { kind: "saved", saved: savedOf(reps, goal(reps, 45), "Goal") });
    expect(synced.target).toBe("45");
    expect(synced.targetDate).toBe("2027-06-01");
    expect(changed(synced)).toBe(true);

    // A rename stores the trimmed name, which then replaces the typed one: nothing unsaved.
    const renaming = run(opened(reps, null, "Bridge"), { kind: "name", text: " Bridge hold " });
    expect(changed(renaming)).toBe(true);
    const renamed = run(renaming, { kind: "saved", saved: savedOf(reps, null, "Bridge hold") });
    expect(renamed.name).toBe("Bridge hold");
    expect(changed(renamed)).toBe(false);
  });

  it("shows the automatic baseline when the chosen one no longer counts", () => {
    const active = { ...goal(reps, 40), baselineResultId: "r-voided" };

    expect(savedOf(reps, active, "Goal", ["r-voided", "r2"]).baseline).toBe("r-voided");
    expect(savedOf(reps, active, "Goal", ["r2"]).baseline).toBe("");

    // Saving any change then records the automatic baseline in place of the stale one.
    const stale = savedOf(reps, active, "Goal", []);

    const form = run(
      opened(reps, active),
      { kind: "saved", saved: stale },
      { kind: "target", text: "42" },
    );

    expect(save(form, reps, active)[0]?.checked).toMatchObject({
      value: [{ payload: { target: 42, baselineResultId: null } }],
    });
  });

  it("retires, deletes and archives only from the confirmed second step", () => {
    const active = goal(reps, 40);
    const form = opened(reps, active);
    const retire = { kind: "retire", reason: "reached", active } as const;

    expect(update(form, retire).commands).toEqual([]);
    expect(update(form, { kind: "delete", active }).commands).toEqual([]);

    const retiring = run(form, { kind: "ask", confirm: "retire" });
    expect(update(retiring, { kind: "delete", active }).commands).toEqual([]);
    expect(update(retiring, retire).commands).toEqual([
      {
        kind: "submit",
        action: "reached",
        checked: {
          ok: true,
          value: [{ type: "goal.retired", payload: { goalId: active.id, reason: "reached" } }],
        },
      },
    ]);

    // Without an active goal (retired elsewhere meanwhile) nothing is written.
    expect(update(retiring, { ...retire, active: null }).commands).toEqual([]);
    expect(update(run(retiring, { kind: "keep" }), retire).commands).toEqual([]);

    const custom = "c1";

    const log = seeded([
      { type: "metric.defined", payload: { metricId: custom, name: "Bridge" } },
      {
        type: "track.defined",
        payload: {
          trackId: custom,
          metricId: custom,
          variant: "standard",
          kind: "reps",
          unit: "reps",
          direction: "higher",
          protocol: "",
        },
      },
    ]);

    const archive = { kind: "archive", trackId: custom, projection: log } as const;
    expect(update(form, archive).commands).toEqual([]);

    // Opening another question replaces the open one.
    const archiving = run(retiring, { kind: "ask", confirm: "archive" });
    expect(update(archiving, retire).commands).toEqual([]);
    expect(update(archiving, archive).commands[0]).toMatchObject({
      action: "archive",
      checked: { ok: true, value: [{ type: "track.archived", payload: { trackId: custom } }] },
    });
  });
});
