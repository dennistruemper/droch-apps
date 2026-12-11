import { describe, expect, it } from "vitest";
import { stampEvents, type EventDraft } from "./events.ts";
import { exercisePresets, presetEvents } from "./presets.ts";
import { project } from "./projection.ts";
import { exercisePicker, openSession, sessionEnd, staleSessionHours } from "./training.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

/** One device writing events with its own clock; `at` is the domain time. */
function device(deviceId: string, start: number) {
  let state = { wall: 0, counter: 0 };
  let now = start;

  return (drafts: EventDraft[], at = "2026-12-10T18:04:00+01:00") => {
    now += 1000;
    const stamped = stampEvents({ state, deviceId, now, occurredAt: at }, actorId, drafts);
    state = stamped.state;

    return stamped.events;
  };
}

const started = (sessionId: string, focusTrackIds?: string[]): EventDraft => ({
  type: "training.session-started",
  payload: { sessionId, ...(focusTrackIds ? { focusTrackIds } : {}) },
});

const set = (setId: string, sessionId: string, exerciseId: string): EventDraft => ({
  type: "training.set-logged",
  payload: { setId, sessionId, exerciseId, reps: 8 },
});

const finished = (sessionId: string): EventDraft => ({
  type: "training.session-finished",
  payload: { sessionId },
});

const startTime = Date.parse("2026-12-10T18:04:00+01:00");
const pushUps = "preset:exercise-push-ups";

describe("running session", () => {
  it("is the latest unfinished session, the same on every device in any order", () => {
    const phone = device("phone001", 1_800_000_000_000);
    // The laptop wrote later, after receiving the phone's events.
    const laptop = device("laptop01", 1_800_000_010_000);

    const events = [
      ...phone([...presetEvents(), started("s1"), set("a", "s1", pushUps)]),
      ...laptop([set("b", "s1", pushUps)], "2026-12-10T18:10:00+01:00"),
    ];

    for (const order of [events, [...events].reverse()]) {
      const open = openSession(project(order), startTime + 60_000);

      expect(open?.session.id).toBe("s1");
      expect(open?.sets.map((entry) => entry.id)).toEqual(["a", "b"]);
      expect(open?.stale).toBe(false);
    }

    expect(openSession(project([...events, ...phone([finished("s1")])]), startTime)).toBeNull();
  });

  it(`turns stale after ${staleSessionHours} hours and ends at its last set until finished`, () => {
    const phone = device("phone001", 1_800_000_000_000);

    const projection = project([
      ...phone([...presetEvents(), started("s1"), set("a", "s1", pushUps)]),
      ...phone([set("b", "s1", pushUps)], "2026-12-10T18:47:00+01:00"),
    ]);

    const session = projection.sessions.get("s1")!;

    expect(openSession(projection, startTime + staleSessionHours * 3600000)?.stale).toBe(false);
    expect(openSession(projection, startTime + staleSessionHours * 3600000 + 1)?.stale).toBe(true);
    expect(sessionEnd(projection, session)).toBe("2026-12-10T18:47:00+01:00");
  });

  it("brings up an older unfinished session once the latest one is finished", () => {
    // Two devices started a session each while offline.
    const phone = device("phone001", 1_800_000_000_000);
    const laptop = device("laptop01", 1_800_000_000_500);
    const events = [...phone([...presetEvents(), started("old")]), ...laptop([started("new")])];

    expect(openSession(project(events), startTime)?.session.id).toBe("new");
    expect(
      openSession(project([...events, ...laptop([finished("new")])]), startTime)?.session.id,
    ).toBe("old");
  });

  it("keeps the session focus, changed by the latest focus event", () => {
    const phone = device("phone001", 1_800_000_000_000);

    const projection = project(
      phone([
        ...presetEvents(),
        started("s1", ["preset:max-hang"]),
        {
          type: "training.session-focus-set",
          payload: { sessionId: "s1", focusTrackIds: ["preset:pull-up-standard"] },
        },
        {
          type: "training.session-focus-set",
          payload: { sessionId: "nope", focusTrackIds: [] },
        },
      ]),
    );

    expect(projection.sessions.get("s1")?.focusTrackIds).toEqual(["preset:pull-up-standard"]);
    expect(projection.orphans.map((event) => event.type)).toEqual(["training.session-focus-set"]);
  });
});

describe("exercise units", () => {
  it("gives every preset a unit and times holds, hangs, stretches and carries", () => {
    const units = new Map(exercisePresets.map((preset) => [preset.name, preset.unit]));

    expect(units.size).toBe(41);

    for (const name of [
      "Dead hang",
      "Towel hang",
      "Plank",
      "Wall sit",
      "Horse stance hold",
      "Frog stretch",
      "Elevated calf stretch",
      "Farmer's carry",
      "Deep squat hold",
    ])
      expect([name, units.get(name)]).toEqual([name, "seconds"]);

    for (const name of ["Pull-ups", "90/90 hip switches", "Knee-to-wall ankle rocks", "Lunges"])
      expect([name, units.get(name)]).toEqual([name, "reps"]);
  });

  it("derives a missing unit from the preset, else reps, and follows unit changes", () => {
    const phone = device("phone001", 1_800_000_000_000);

    const projection = project(
      phone([
        // Definitions written before exercises had a unit.
        {
          type: "exercise.defined",
          payload: { exerciseId: "preset:exercise-plank", name: "Plank", equipment: [] },
        },
        { type: "exercise.defined", payload: { exerciseId: "own", name: "Crawl", equipment: [] } },
        {
          type: "exercise.defined",
          payload: { exerciseId: "hold", name: "Hollow hold", equipment: [], unit: "seconds" },
        },
        { type: "exercise.unit-set", payload: { exerciseId: "own", unit: "seconds" } },
        { type: "exercise.unit-set", payload: { exerciseId: "own", unit: "reps" } },
        { type: "exercise.unit-set", payload: { exerciseId: "missing", unit: "reps" } },
      ]),
    );

    expect(projection.exercises.get("preset:exercise-plank")?.unit).toBe("seconds");
    expect(projection.exercises.get("own")?.unit).toBe("reps");
    expect(projection.exercises.get("hold")?.unit).toBe("seconds");
    expect(projection.orphans).toHaveLength(1);
  });
});

describe("exercise picker", () => {
  const phone = device("phone001", 1_800_000_000_000);
  const today = "2026-12-10";
  const hang = "preset:max-hang";
  const pullUps = "preset:pull-up-standard";

  const base = phone([
    ...presetEvents(),
    { type: "equipment.added", payload: { equipmentId: "bar", kind: "pull-up-bar", name: "Bar" } },
  ]);

  const names = (picker: ReturnType<typeof exercisePicker>) =>
    picker.groups.map((group) => [
      group.trackId,
      group.entries.map((entry) => `${entry.exercise.name} (${entry.weight ?? "-"})`),
    ]);

  it("shows everything grouped by goal without focus or equipment", () => {
    const picker = exercisePicker(project(base), {
      today,
      focusTrackIds: [],
      showAll: false,
      query: "",
    });

    expect(picker.filtered).toBe(false);
    expect(picker.hidden).toBe(0);
    expect(picker.groups.map((group) => group.trackId)).toEqual(project(base).trackOrder);
    // Every exercise appears under every goal it pays onto.

    const listed = new Set(
      picker.groups.flatMap((group) => group.entries.map((e) => e.exercise.id)),
    );

    expect(listed.size).toBe(exercisePresets.length);
  });

  it("keeps focus goals and today's equipment, full before half, recently trained first", () => {
    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
      ...phone(
        [started("s0"), set("x", "s0", "preset:exercise-flexed-arm-hang"), finished("s0")],
        "2026-12-08T18:00:00+01:00",
      ),
    ]);

    const picker = exercisePicker(projection, {
      today,
      focusTrackIds: [hang],
      showAll: false,
      query: "",
    });

    expect(picker.filtered).toBe(true);
    expect(names(picker)).toEqual([
      [
        hang,
        [
          // Full links: the recently trained one first, then by name.
          "Flexed-arm hang (primary)",
          "Dead hang (primary)",
          "One-arm assisted hang (primary)",
          // Half links; a towel hang (needs a towel) and the farmer's carry are hidden.
          "Negative pull-ups (secondary)",
          "Scapular pull-ups (secondary)",
        ],
      ],
    ]);
    expect(picker.hidden).toBe(exercisePresets.length - 5);

    // Show all drops focus and equipment for this pick.
    const all = exercisePicker(projection, {
      today,
      focusTrackIds: [hang],
      showAll: true,
      query: "",
    });

    expect(all.filtered).toBe(false);
    expect(all.groups.length).toBe(projection.trackOrder.length);
    expect(all.groups.find((group) => group.trackId === hang)?.entries).toHaveLength(7);
  });

  it("counts search matches the filters hide, and can ignore today's equipment", () => {
    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
    ]);

    const search = (query: string, ignoreEquipment?: boolean) =>
      exercisePicker(projection, {
        today,
        focusTrackIds: [hang],
        showAll: false,
        query,
        ...(ignoreEquipment === undefined ? {} : { ignoreEquipment }),
      });

    // Push-up variants pay onto another goal: no match here, but some outside the filters.
    expect(search("push-ups").groups).toEqual([]);
    expect(search("push-ups").hiddenMatches).toBeGreaterThan(0);
    // A towel hang needs a towel, which today's selection lacks.
    expect(search("towel").hiddenMatches).toBe(1);
    expect(search("towel", true).hiddenMatches).toBe(0);
    expect(names(search("towel", true))).toEqual([[hang, ["Towel hang (primary)"]]]);
    expect(search("").hiddenMatches).toBe(0);

    // A past session lists everything without the equipment of today.
    const backfill = exercisePicker(projection, {
      today,
      focusTrackIds: [],
      showAll: false,
      query: "",
      ignoreEquipment: true,
    });

    expect(backfill.filtered).toBe(false);
    expect(backfill.hidden).toBe(0);
  });

  it("lists every focus goal and narrows by search", () => {
    const picker = exercisePicker(project(base), {
      today,
      focusTrackIds: [pullUps, hang],
      showAll: false,
      query: " HANG",
    });

    // Groups follow the fixed test order, not the order of the chips.
    expect(names(picker)).toEqual([
      [
        hang,
        [
          "Dead hang (primary)",
          "Flexed-arm hang (primary)",
          "One-arm assisted hang (primary)",
          "Towel hang (primary)",
        ],
      ],
      [pullUps, ["Dead hang (secondary)", "Flexed-arm hang (secondary)"]],
    ]);
  });

  it("collects exercises without a shown goal under Other, and skips archived ones", () => {
    const projection = project([
      ...base,
      ...phone([
        { type: "exercise.defined", payload: { exerciseId: "own", name: "Crawl", equipment: [] } },
        { type: "exercise.archived", payload: { exerciseId: pushUps } },
      ]),
    ]);

    const picker = exercisePicker(projection, {
      today,
      focusTrackIds: [],
      showAll: false,
      query: "",
    });

    expect(picker.groups.at(-1)).toMatchObject({
      trackId: null,
      entries: [{ exercise: { id: "own" }, weight: null }],
    });
    expect(
      picker.groups.some((group) => group.entries.some((entry) => entry.exercise.id === pushUps)),
    ).toBe(false);
  });
});
