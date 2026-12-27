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

  it("reads version 1 definitions without a unit through the upcaster, and follows unit changes", () => {
    const phone = device("phone001", 1_800_000_000_000);

    // Definitions written as version 1, before exercises had a unit.
    const withoutUnit = phone([
      {
        type: "exercise.defined",
        payload: {
          exerciseId: "preset:exercise-plank",
          name: "Plank",
          equipment: [],
          unit: "reps",
        },
      },
      {
        type: "exercise.defined",
        payload: { exerciseId: "own", name: "Crawl", equipment: [], unit: "reps" },
      },
    ]).map((event) => {
      if (event.type !== "exercise.defined") throw new Error("Expected a definition");
      const { unit: _unit, ...payload } = event.payload;

      return { ...event, version: 1, payload };
    });

    const projection = project([
      ...withoutUnit,
      ...phone([
        {
          type: "exercise.defined",
          payload: { exerciseId: "hold", name: "Hollow hold", equipment: [], unit: "seconds" },
        },
        { type: "exercise.unit-set", payload: { exerciseId: "own", unit: "seconds" } },
        { type: "exercise.unit-set", payload: { exerciseId: "own", unit: "reps" } },
        { type: "exercise.unit-set", payload: { exerciseId: "missing", unit: "reps" } },
      ]),
    ]);

    expect(projection.unknown).toEqual([]);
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
  const squatForm = "preset:deep-squat-form";

  const base = phone([
    ...presetEvents(),
    { type: "equipment.added", payload: { equipmentId: "bar", kind: "pull-up-bar", name: "Bar" } },
  ]);

  const names = (picker: ReturnType<typeof exercisePicker>) =>
    picker.groups.map((group) => [
      group.kind === "goal" ? group.trackId : group.kind,
      group.entries.map((entry) => `${entry.exercise.name} (${entry.weight ?? "-"})`),
    ]);

  const listedIds = (picker: ReturnType<typeof exercisePicker>) =>
    picker.groups.flatMap((group) => group.entries.map((entry) => entry.exercise.id));

  it("lists every exercise once, under its first full goal, with its other goals", () => {
    const picker = exercisePicker(project(base), {
      today,
      focusTrackIds: [],
      showAll: false,
      query: "",
    });

    expect(picker).toMatchObject({ byFocus: false, byEquipment: false });
    expect(picker.hidden).toBe(0);
    expect(picker.groups.map((group) => group.trackId)).toEqual(project(base).trackOrder);
    // No exercise repeats, even one that pays onto three goals.
    expect(listedIds(picker)).toHaveLength(exercisePresets.length);
    expect(new Set(listedIds(picker)).size).toBe(exercisePresets.length);

    const cossack = picker.groups
      .flatMap((group) => group.entries.map((entry) => ({ group, entry })))
      .find(({ entry }) => entry.exercise.name === "Cossack squat")!;

    expect(cossack.group.trackId).toBe(squatForm);
    expect(cossack.entry).toMatchObject({
      weight: "primary",
      otherTrackIds: ["preset:deep-squat-hold", "preset:horse-stance-hold"],
    });

    // A half link never comes before the exercise's full goal.
    const scapular = picker.groups.find((group) =>
      group.entries.some((entry) => entry.exercise.name === "Scapular pull-ups"),
    );

    expect(scapular?.trackId).toBe(pullUps);
  });

  it("leads with recently trained exercises, then focus goals and today's equipment", () => {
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

    expect(picker).toMatchObject({ byFocus: true, byEquipment: true });
    expect(names(picker)).toEqual([
      ["recent", ["Flexed-arm hang (-)"]],
      [
        hang,
        [
          // Full links by name, then half links; a towel hang (needs a towel) and the
          // farmer's carry are hidden.
          "Dead hang (primary)",
          "One-arm assisted hang (primary)",
          "Negative pull-ups (secondary)",
          "Scapular pull-ups (secondary)",
        ],
      ],
    ]);
    expect(picker.hidden).toBe(exercisePresets.length - 5);

    // Show all drops focus and equipment for this pick; each exercise still appears once.
    const all = exercisePicker(projection, {
      today,
      focusTrackIds: [hang],
      showAll: true,
      query: "",
    });

    expect(all).toMatchObject({ byFocus: false, byEquipment: false });
    expect(all.groups[0]).toMatchObject({ kind: "recent" });
    expect(new Set(listedIds(all)).size).toBe(exercisePresets.length);
    expect(listedIds(all)).toHaveLength(exercisePresets.length);
  });

  it("shows this session's exercises and those of the two before as recent, whatever the focus", () => {
    const bar = "preset:exercise-dead-hang";
    const horse = "preset:exercise-horse-stance-hold";
    const towel = "preset:exercise-towel-hang";
    const squats = "preset:exercise-bodyweight-squats";

    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
      ...phone([started("a"), set("a1", "a", squats), finished("a")], "2026-12-03T18:00:00+01:00"),
      ...phone(
        [started("b"), set("b1", "b", horse), set("b2", "b", towel), finished("b")],
        "2026-12-05T18:00:00+01:00",
      ),
      // Without a set left, a session does not use up one of the two.
      ...phone([started("empty"), finished("empty")], "2026-12-06T18:00:00+01:00"),
      ...phone([started("c"), set("c1", "c", pushUps), finished("c")], "2026-12-07T18:00:00+01:00"),
      ...phone([started("now", [hang])], "2026-12-08T18:00:00+01:00"),
      ...phone([set("n1", "now", bar)], "2026-12-08T18:05:00+01:00"),
    ]);

    const recent = (sessionId?: string) => {
      const picker = exercisePicker(projection, {
        today,
        focusTrackIds: [hang],
        showAll: false,
        query: "",
        ...(sessionId ? { sessionId } : {}),
      });

      // Shown as recent, an exercise is neither listed again nor counted as hidden.
      expect(new Set(listedIds(picker)).size).toBe(listedIds(picker).length);
      expect(picker.hidden).toBe(exercisePresets.length - listedIds(picker).length);

      return picker.groups[0]?.entries.map((entry) => entry.exercise.id);
    };

    // The squats are three sessions back; the towel is not among today's equipment.
    expect(recent("now")).toEqual([bar, pushUps, horse]);
    // An earlier session looks back from itself and always keeps its own exercises.
    expect(new Set(recent("b"))).toEqual(new Set([horse, towel, squats]));
    // Without a session, the three latest count.
    expect(recent()).toEqual([bar, pushUps, horse]);

    const search = exercisePicker(projection, {
      today,
      focusTrackIds: [hang],
      showAll: false,
      query: "horse",
      sessionId: "now",
    });

    expect(names(search)).toEqual([["matches", ["Horse stance hold (-)"]]]);
  });

  it("searches every exercise, ranks name matches first and keeps those outside the filters apart", () => {
    const projection = project([
      ...base,
      ...phone([{ type: "equipment.today-set", payload: { equipmentIds: ["bar"] } }]),
      // A recently trained match does not outrank a better name match.
      ...phone(
        [started("s0"), set("x", "s0", "preset:exercise-scapular-pull-ups"), finished("s0")],
        "2026-12-08T18:00:00+01:00",
      ),
    ]);

    const search = (query: string, focusTrackIds: string[] = [], ignoreEquipment?: boolean) =>
      exercisePicker(projection, {
        today,
        focusTrackIds,
        showAll: false,
        query,
        ...(ignoreEquipment === undefined ? {} : { ignoreEquipment }),
      });

    expect(names(search("pull"))[0]).toEqual([
      "matches",
      [
        "Pull-ups (-)",
        "Scapular pull-ups (-)",
        // Band-assisted pull-ups need a band, which today's selection lacks.
        "Negative pull-ups (-)",
      ],
    ]);
    expect(search("pull-ups").groups[0]?.entries[0]?.exercise.name).toBe("Pull-ups");
    expect(search("pull").groups[0]?.entries[0]?.otherTrackIds).toEqual([pullUps]);

    // Push-up variants pay onto another goal: they follow as matches outside the filters.
    expect(search("push-ups", [hang]).groups.map((group) => group.kind)).toEqual(["outside"]);
    expect(search("push-ups", [hang]).groups[0]?.entries[0]?.exercise.name).toBe("Push-ups");
    // A towel hang needs a towel, which today's selection lacks.
    expect(names(search("towel", [hang]))).toEqual([["outside", ["Towel hang (-)"]]]);
    expect(names(search("towel", [hang], true))).toEqual([["matches", ["Towel hang (-)"]]]);
    expect(names(search("hang", [hang])).map(([kind]) => kind)).toEqual(["matches", "outside"]);

    // Words match in any order; one typo is forgiven only when nothing matches as typed.
    const horse = [["outside", ["Horse stance hold (-)"]]];

    for (const typed of ["horse", "stance horse", "hore", "hores", "horze stan", "Horse "])
      expect(names(search(typed, [hang]))).toEqual(horse);
    expect(names(search("horäse", [hang]))).toEqual(horse);

    // Without a letter there is no search.
    for (const typed of ["-", " (", "12"])
      expect(names(search(typed, [hang]))).toEqual(names(search("", [hang])));
    expect(search("hxxse", [hang]).groups).toEqual([]);
    expect(search("xyz").groups).toEqual([]);
    expect(search("pull").groups[0]?.entries[1]?.lastSet?.id).toBe("x");

    // A past session lists everything without the equipment of today.
    const backfill = exercisePicker(projection, {
      today,
      focusTrackIds: [],
      showAll: false,
      query: "",
      ignoreEquipment: true,
    });

    expect(backfill).toMatchObject({ byFocus: false, byEquipment: false });
    expect(backfill.hidden).toBe(0);
  });

  it("groups several focus goals in the fixed order, each exercise once", () => {
    const picker = exercisePicker(project(base), {
      today,
      focusTrackIds: [pullUps, hang],
      showAll: false,
      query: "",
    });

    // Groups follow the fixed test order, not the order of the chips.
    expect(picker.groups.map((group) => group.trackId)).toEqual([hang, pullUps]);
    expect(names(picker)[0]?.[1]).toContain("Dead hang (primary)");
    expect(names(picker)[1]?.[1]).not.toContain("Dead hang (secondary)");
    expect(names(picker)[1]?.[1]).toContain("Negative pull-ups (primary)");
  });

  it("collects exercises without a shown goal under Other, and skips archived ones", () => {
    const projection = project([
      ...base,
      ...phone([
        {
          type: "exercise.defined",
          payload: { exerciseId: "own", name: "Crawl", equipment: [], unit: "reps" },
        },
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
      kind: "other",
      entries: [{ exercise: { id: "own" }, weight: null, otherTrackIds: [] }],
    });
    expect(listedIds(picker)).not.toContain(pushUps);
  });
});
