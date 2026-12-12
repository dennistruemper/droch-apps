import { describe, expect, it } from "vitest";
import {
  hasInput,
  init,
  parseStoredForm,
  storedForm,
  update,
  type Message,
  type Model,
} from "./past-session-model.ts";

const today = "2026-12-10";

const run = (model: Model, ...messages: Message[]) =>
  messages.reduce((current, message) => update(current, message), model);

describe("the past-session form", () => {
  it("survives a reload: date, minutes and every row come back from the device", () => {
    const typed = run(
      init(today),
      { kind: "date", text: "2026-12-08" },
      { kind: "time", text: "07:15" },
      { kind: "minutes", text: "45" },
      { kind: "row-pick", key: "row-1", exerciseId: "push" },
      { kind: "row-input", key: "row-1", field: "amount", text: "12" },
      { kind: "row-input", key: "row-1", field: "load", text: "5" },
      { kind: "row-add" },
      { kind: "row-input", key: "row-2", field: "amount", text: "10" },
    );

    // The adapter stores it as JSON and validates it when reading it back.
    const stored = parseStoredForm(JSON.parse(JSON.stringify(storedForm(typed, today))));
    const restored = init(today, stored);

    expect(restored).toMatchObject({ date: "2026-12-08", time: "07:15", minutes: "45" });
    // A form stored before the start time existed restores without one.
    const { time: _time, ...older } = storedForm(typed, today)!;
    expect(init(today, parseStoredForm(older)).time).toBe("");
    expect(restored.rows).toEqual(typed.rows);
    // New rows after a restore get keys that do not collide.
    expect(update(restored, { kind: "row-add" }).rows.map((row) => row.key)).toEqual([
      "row-1",
      "row-2",
      "row-3",
    ]);
  });

  it("stores nothing for an untouched form and clears the slot after a reset", () => {
    expect(storedForm(init(today), today)).toBeNull();
    expect(hasInput(init(today), today)).toBe(false);

    const typed = update(init(today), {
      kind: "row-input",
      key: "row-1",
      field: "note",
      text: "x",
    });

    expect(hasInput(typed, today)).toBe(true);
    expect(storedForm(update(typed, { kind: "reset", today }), today)).toBeNull();
  });

  it("ignores stored values of the wrong shape", () => {
    expect(parseStoredForm({ date: today, minutes: "30", rows: [] })).toBeNull();
    expect(parseStoredForm({ date: today, minutes: 30, rows: [{}] })).toBeNull();
    expect(parseStoredForm("broken")).toBeNull();
  });

  it("clears a row's values when its chosen exercise changes, like the live session", () => {
    const typed = run(
      init(today),
      { kind: "row-input", key: "row-1", field: "amount", text: "12" },
      { kind: "row-pick", key: "row-1", exerciseId: "push" },
      { kind: "row-input", key: "row-1", field: "load", text: "5" },
      { kind: "row-input", key: "row-1", field: "rpe", text: "7" },
    );

    // The amount typed before the first pick stays.
    expect(typed.rows[0]).toMatchObject({ exerciseId: "push", amount: "12", load: "5" });
    // Push-ups 12 reps +5 kg do not silently become a 12 s dead hang with +5 kg.
    expect(update(typed, { kind: "row-pick", key: "row-1", exerciseId: "hang" }).rows[0]).toEqual({
      key: "row-1",
      exerciseId: "hang",
      amount: "",
      load: "",
      rpe: "",
      note: "",
    });
    // A new row repeats the exercise and load of the last one.
    expect(update(typed, { kind: "row-add" }).rows[1]).toMatchObject({
      exerciseId: "push",
      load: "5",
      amount: "",
    });
  });
});
