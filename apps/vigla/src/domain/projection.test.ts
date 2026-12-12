import { describe, expect, it } from "vitest";
import { stampEvents, type DomainEvent, type EventDraft } from "./events.ts";
import { formatHlc } from "./hlc.ts";
import { presetEvents, presetTrackOrder } from "./presets.ts";
import { project } from "./projection.ts";
import type { Envelope } from "./envelope.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";
const pushUps = "preset:push-up-standard";
const hang = "preset:max-hang";

/** One device writing events with its own clock. */
function device(deviceId: string, start: number) {
  let state = { wall: 0, counter: 0 };
  let now = start;

  return (drafts: EventDraft[], occurredAt = "2026-12-06T10:00:00+01:00") => {
    now += 1000;
    const stamped = stampEvents({ state, deviceId, now, occurredAt }, actorId, drafts);
    state = stamped.state;

    return stamped.events;
  };
}

function shuffled<T>(items: readonly T[], seed: number) {
  const copy = [...items];
  let value = seed;

  for (let index = copy.length - 1; index > 0; index--) {
    value = (value * 1103515245 + 12345) % 2147483648;
    const other = value % (index + 1);
    [copy[index], copy[other]] = [copy[other]!, copy[index]!];
  }

  return copy;
}

function scenario() {
  const phone = device("phone001", 1_800_000_000_000);
  // The laptop has already received the phone's results when it corrects one.
  const laptop = device("laptop01", 1_800_000_002_500);

  const events: DomainEvent[] = [
    ...phone(presetEvents()),
    // Seeding on a second device uses the same IDs and collapses.
    ...laptop(presetEvents()),
    ...phone([
      { type: "goal.set", payload: { goalId: "g-push", trackId: pushUps, target: 40 } },
      { type: "goal.set", payload: { goalId: "g-hang", trackId: hang, target: 60 } },
      {
        type: "exercise.defined",
        payload: { exerciseId: "e1", name: "Incline push-ups", equipment: [], unit: "reps" },
      },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "e1", trackId: pushUps, weight: "primary" },
      },
    ]),
    ...phone(
      [
        {
          type: "test.day-started",
          payload: { testDayId: "d1", plannedTrackIds: [hang, pushUps] },
        },
        {
          type: "test.result-recorded",
          payload: {
            resultId: "r1",
            trackId: pushUps,
            testDayId: "d1",
            value: 22,
            protocolRevision: 1,
          },
        },
        { type: "test.goal-skipped", payload: { testDayId: "d1", trackId: hang, reason: "sore" } },
        { type: "test.day-completed", payload: { testDayId: "d1" } },
        { type: "training.session-started", payload: { sessionId: "s1" } },
        {
          type: "training.set-logged",
          payload: { setId: "set1", sessionId: "s1", exerciseId: "e1", reps: 15, rpe: 7 },
        },
        { type: "training.session-finished", payload: { sessionId: "s1" } },
      ],
      "2026-11-08T09:00:00+01:00",
    ),
    ...laptop([{ type: "test.result-corrected", payload: { resultId: "r1", value: 23 } }]),
    ...phone([{ type: "test.result-corrected", payload: { resultId: "r1", value: 24 } }]),
  ];

  return events;
}

describe("projection", () => {
  it("is identical for every arrival order and for duplicated deliveries", () => {
    const events = scenario();
    const expected = project(events);

    for (let seed = 1; seed <= 40; seed++) {
      const arrival = shuffled([...events, ...events.slice(0, seed % events.length)], seed);
      expect(project(arrival)).toEqual(expected);
    }

    expect(expected.trackOrder).toEqual(presetTrackOrder);
    expect(expected.tracks.size).toBe(7);
    expect(expected.unknown).toEqual([]);
    expect(expected.orphans).toEqual([]);
  });

  it("resolves concurrent corrections by the last edit in HLC order, not by arrival", () => {
    const events = scenario();
    const corrections = events.filter((event) => event.type === "test.result-corrected");
    const latest = corrections.sort((a, b) => (a.id < b.id ? -1 : 1)).at(-1);
    const result = project(events).results.get("r1")!;
    expect(result.value).toBe(latest?.type === "test.result-corrected" ? latest.payload.value : 0);
    expect(result.history.map((version) => version.value)).toEqual([
      22,
      ...corrections.map((event) =>
        event.type === "test.result-corrected" ? event.payload.value : 0,
      ),
    ]);
    expect(result.history.map((version) => version.value)).toEqual([22, 24, 23]);
  });

  it("lets a void win over corrections written before or after it", () => {
    const events = scenario();
    const tablet = device("tablet01", 1_800_000_100_000);

    const voided = tablet([
      { type: "test.result-voided", payload: { resultId: "r1", reason: "mistyped" } },
      { type: "test.result-corrected", payload: { resultId: "r1", value: 99 } },
      { type: "training.set-voided", payload: { setId: "set1" } },
      { type: "training.set-corrected", payload: { setId: "set1", reps: 30 } },
    ]);

    for (const order of [
      [...events, ...voided],
      [...voided, ...events],
    ]) {
      const projection = project(order);
      expect(projection.results.get("r1")).toMatchObject({
        voided: { reason: "mistyped" },
        value: 23,
      });
      expect(projection.testDays.get("d1")?.entries.has(pushUps)).toBe(false);
      expect(projection.sets.get("set1")).toMatchObject({ voided: true, amount: { reps: 15 } });
    }
  });

  it("keeps one active goal per track when two devices set goals concurrently", () => {
    const events = scenario();

    const a = device(
      "devicea1",
      1_900_000_000_000,
    )([{ type: "goal.set", payload: { goalId: "g-a", trackId: pushUps, target: 50 } }]);

    const b = device(
      "deviceb1",
      1_900_000_000_000,
    )([{ type: "goal.set", payload: { goalId: "g-b", trackId: pushUps, target: 45 } }]);

    const projection = project([...events, ...b, ...a]);

    const active = [...projection.goals.values()].filter(
      (goal) => goal.trackId === pushUps && goal.status.kind === "active",
    );

    expect(active.map((goal) => goal.id)).toEqual(["g-b"]);
    expect(projection.goals.get("g-push")?.status).toMatchObject({ reason: "replaced" });
  });

  it("lets the latest skip or result decide a test entry", () => {
    const later = device(
      "phone001",
      1_900_000_000_000,
    )([
      {
        type: "test.result-recorded",
        payload: { resultId: "r2", trackId: hang, testDayId: "d1", value: 40, protocolRevision: 1 },
      },
    ]);

    expect(project(scenario()).testDays.get("d1")?.entries.get(hang)).toEqual({
      kind: "skipped",
      reason: "sore",
    });
    expect(
      project([...scenario(), ...later])
        .testDays.get("d1")
        ?.entries.get(hang),
    ).toEqual({
      kind: "result",
      resultId: "r2",
    });
  });

  it("restores an archived exercise by the last of archive and restore in HLC order", () => {
    const phone = device("phone001", 1_900_000_000_000);
    const archived = phone([{ type: "exercise.archived", payload: { exerciseId: "e1" } }]);
    const restored = phone([{ type: "exercise.restored", payload: { exerciseId: "e1" } }]);
    const again = phone([{ type: "exercise.archived", payload: { exerciseId: "e1" } }]);

    for (const order of [
      [...archived, ...restored],
      [...restored, ...archived],
    ])
      expect(project([...scenario(), ...order]).exercises.get("e1")?.archived).toBe(false);

    expect(
      project([...scenario(), ...again, ...restored, ...archived]).exercises.get("e1")?.archived,
    ).toBe(true);
  });

  it("discards a test day whichever order its events arrive in", () => {
    const later = device("laptop01", 1_900_000_000_000);
    const discard = later([{ type: "test.day-discarded", payload: { testDayId: "d1" } }]);

    for (const events of [
      [...scenario(), ...discard],
      [...discard, ...scenario()],
    ])
      expect(project(events).testDays.get("d1")?.discarded).toBe(true);

    expect(project(scenario()).testDays.get("d1")?.discarded).toBe(false);
  });

  it("marks a session logged without a start time", () => {
    const phone = device("phone001", 1_900_000_000_000);

    const events = phone([
      { type: "training.session-started", payload: { sessionId: "known" } },
      { type: "training.session-started", payload: { sessionId: "unknown", timeUnknown: true } },
    ]);

    const sessions = project(events).sessions;

    expect(sessions.get("known")?.timeKnown).toBe(true);
    expect(sessions.get("unknown")?.timeKnown).toBe(false);
  });

  it("keeps unreadable events and orphans without throwing", () => {
    const future: Envelope = {
      id: formatHlc(1_950_000_000_000, 0, "newphone"),
      type: "test.heart-rate-recorded",
      version: 1,
      actorId,
      occurredAt: "2026-12-06T10:00:00+01:00",
      payload: { bpm: 80 },
    };

    const newer: Envelope = {
      ...future,
      id: formatHlc(1_950_000_000_001, 0, "newphone"),
      type: "goal.voided",
      version: 7,
    };

    const orphan = device(
      "phone001",
      1_950_000_000_000,
    )([
      { type: "test.result-corrected", payload: { resultId: "missing", value: 1 } },
      { type: "goal.retired", payload: { goalId: "missing", reason: "reached" } },
    ]);

    const projection = project([...scenario(), future, newer, ...orphan]);
    expect(projection.unknown).toEqual([future, newer]);
    expect(projection.orphans.map((event) => event.type)).toEqual([
      "test.result-corrected",
      "goal.retired",
    ]);
    expect(projection.results.get("r1")?.value).toBe(23);
  });

  it("records protocol revisions and per-field definition edits", () => {
    const revised = device(
      "phone001",
      1_950_000_000_000,
    )([
      {
        type: "track.protocol-revised",
        payload: { trackId: pushUps, protocol: "Pause 1 s at bottom." },
      },
      { type: "metric.renamed", payload: { metricId: "preset:push-up", name: "Push-ups" } },
      { type: "goal.target-changed", payload: { goalId: "g-push", targetDate: "2027-03-01" } },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "e1", trackId: hang, weight: "secondary" },
      },
      { type: "exercise.contribution-removed", payload: { exerciseId: "e1", trackId: pushUps } },
    ]);

    const projection = project([...scenario(), ...revised]);
    expect(projection.tracks.get(pushUps)).toMatchObject({
      revision: 2,
      protocol: "Pause 1 s at bottom.",
    });
    expect(projection.tracks.get(pushUps)?.revisions.map((revision) => revision.revision)).toEqual([
      1, 2,
    ]);
    expect(projection.metrics.get("preset:push-up")?.name).toBe("Push-ups");
    expect(projection.goals.get("g-push")).toMatchObject({ target: 40, targetDate: "2027-03-01" });
    expect([...projection.exercises.get("e1")!.contributions]).toEqual([[hang, "secondary"]]);
  });

  it("ignores a repeated definition that sorts after a revision or rename", () => {
    const form = "preset:deep-squat-form";
    const phone = device("phone001", 1_900_000_000_000);
    const laptop = device("laptop01", 1_950_000_000_000);

    // The phone seeds and revises the rubric; the laptop's later-stamped seed arrives after.
    const seeded = phone(presetEvents());

    const edits = phone([
      {
        type: "track.protocol-revised",
        payload: { trackId: form, protocol: "Filmed from the side.", rubric: ["Heels", "Depth"] },
      },
      { type: "metric.renamed", payload: { metricId: "preset:push-up", name: "Push-ups" } },
    ]);

    const projection = project([...seeded, ...edits, ...laptop(presetEvents())]);
    expect(projection.tracks.get(form)).toMatchObject({
      protocol: "Filmed from the side.",
      rubric: ["Heels", "Depth"],
      revision: 2,
    });
    expect(projection.tracks.get(form)?.revisions.at(-1)?.rubric).toEqual(["Heels", "Depth"]);
    expect(projection.metrics.get("preset:push-up")?.name).toBe("Push-ups");
    expect(projection.trackOrder).toEqual(presetTrackOrder);
  });

  it("ignores a repeated exercise definition, even one that sorts after a rename", () => {
    const phone = device("phone001", 1_900_000_000_000);
    const laptop = device("laptop01", 1_950_000_000_000);

    const defined = phone([
      ...presetEvents(),
      {
        type: "exercise.defined",
        payload: { exerciseId: "e1", name: "Rows", notes: "rings", equipment: [], unit: "reps" },
      },
      {
        type: "exercise.contribution-set",
        payload: { exerciseId: "e1", trackId: hang, weight: "primary" },
      },
      { type: "exercise.renamed", payload: { exerciseId: "e1", name: "Ring rows" } },
    ]);

    const repeated = laptop([
      {
        type: "exercise.defined",
        payload: { exerciseId: "e1", name: "Inverted rows", equipment: [], unit: "reps" },
      },
    ]);

    for (const events of [
      [...defined, ...repeated],
      [...repeated, ...defined],
    ]) {
      const exercise = project(events).exercises.get("e1");
      expect(exercise).toMatchObject({ name: "Ring rows", notes: "rings", archived: false });
      expect([...exercise!.contributions]).toEqual([[hang, "primary"]]);
    }
  });
});
