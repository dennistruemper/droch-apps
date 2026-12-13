import { describe, expect, it } from "vitest";
import { presetEvents, project, stampEvents, type Envelope } from "../domain/index.ts";
import {
  hiddenDependents,
  hiddenDependentsText,
  refusedDetails,
  syncLabel,
  syncSummary,
} from "./sync-status.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

const projection = project(
  stampEvents(
    {
      state: { wall: 0, counter: 0 },
      deviceId: "phone001",
      now: 1_800_000_000_000,
      occurredAt: "2026-12-10T18:04:00+01:00",
    },
    actorId,
    presetEvents(),
  ).events,
);

const refused = (type: string, payload: unknown): Envelope => ({
  id: "1800000000000:0000:phone001",
  type,
  version: 1,
  actorId,
  occurredAt: "2026-12-10T18:12:00+01:00",
  payload,
});

describe("refused changes in the sync status", () => {
  it("warns in the pill until dismissed, also when nothing is pending", () => {
    const base = { status: "idle", pending: 0, refused: 0, online: true };

    expect(syncLabel(base)).toBe("Synced");
    expect(syncLabel({ ...base, refused: 1 })).toBe("1 refused");
    expect(syncLabel({ ...base, pending: 2, refused: 1 })).toBe("2 unsynced · 1 refused");
    expect(syncLabel({ ...base, refused: 1, online: false })).toBe("Offline · 1 refused");
    expect(syncLabel({ ...base, status: "signed-out", refused: 1 })).toBe("Signed out");
  });

  it("never calls the device synced while it holds refused changes", () => {
    expect(syncSummary(0, 0)).toBe("Everything on this device is synced.");
    expect(syncSummary(0, 1)).toMatch(/^1 change the server refused is not synced/);
    expect(syncSummary(3, 1)).toBe("3 changes saved on this device, not yet synced.");
  });

  it("never says synced while the server cannot be reached, even with nothing pending", () => {
    const failing = { status: "backoff", pending: 0, refused: 0, online: true };

    expect(syncLabel(failing)).toBe("Sync unavailable");
    expect(syncLabel({ ...failing, pending: 2 })).toBe("Sync unavailable · 2 unsynced");
    expect(syncSummary(0, 0, true)).not.toMatch(/synced\.$/);
  });

  it("describes a refused set well enough to enter it again", () => {
    expect(
      refusedDetails(
        refused("training.set-logged", {
          setId: "x",
          sessionId: "s",
          exerciseId: "preset:exercise-dead-hang",
          seconds: 30,
          loadKg: -10,
          rpe: 7,
          note: "slow",
        }),
        projection,
      ),
    ).toEqual({
      title: "Training: set logged",
      date: "Dec 10, 18:12",
      details: "Dead hang · 30 s · −10 kg · medium · “slow”",
      reenter: null,
    });
    // A correction names the unit by its amount; an unknown set still reads as effort.
    expect(
      refusedDetails(
        refused("training.set-corrected", { setId: "x", reps: 6, rpe: 10 }),
        projection,
      ).details,
    ).toBe("6 reps · 0 left");
    expect(
      refusedDetails(refused("training.set-corrected", { setId: "x", rpe: 10 }), projection)
        .details,
    ).toBe("effort");
    expect(
      refusedDetails(
        refused("test.result-recorded", { trackId: "preset:max-hang", value: 42 }),
        projection,
      ).details,
    ).toBe("Max hang · 42 s");
  });

  it("shows each rubric score and leads back to the test, also on a completed day", () => {
    const withDay = project(
      stampEvents(
        {
          state: { wall: 0, counter: 0 },
          deviceId: "phone001",
          now: 1_800_000_000_000,
          occurredAt: "2026-12-10T18:04:00+01:00",
        },
        actorId,
        [
          ...presetEvents(),
          {
            type: "test.day-started",
            payload: { testDayId: "day", plannedTrackIds: ["preset:deep-squat-form"] },
          },
          { type: "test.day-completed", payload: { testDayId: "day" } },
        ],
      ).events,
    );

    const details = refusedDetails(
      refused("test.result-recorded", {
        resultId: "r",
        testDayId: "day",
        trackId: "preset:deep-squat-form",
        value: 7,
        protocolRevision: 1,
        rubricScores: [2, 1, 2, 0, 2],
      }),
      withDay,
    );

    expect(details.details).toBe(
      "Deep squat form · 7 pts · Heels stay down 2, Hip below knee 1, Neutral spine 2, Knees track over toes 0, Relaxed for 10 s 2",
    );
    expect(details.reenter).toBe("/vigla/test?day=day&test=preset%3Adeep-squat-form");
    // A test day that is not on this device offers nothing to open.
    expect(
      refusedDetails(
        refused("test.result-recorded", { testDayId: "gone", trackId: "preset:max-hang" }),
        withDay,
      ).reenter,
    ).toBeNull();
  });

  it("reads a payload that does not match its schema without failing", () => {
    expect(refusedDetails(refused("training.set-logged", "garbage"), projection)).toMatchObject({
      details: "",
    });
    expect(
      refusedDetails(refused("training.set-logged", { exerciseId: 5, reps: "8" }), projection)
        .details,
    ).toBe("");
    expect(refusedDetails(refused("schedule.test-cadence-set", {}), projection).title).toBe(
      "Test cadence: test cadence set",
    );
  });
});

describe("changes hidden behind a refused change", () => {
  const pushUps = "preset:push-up-standard";
  const hang = "preset:max-hang";

  const log = stampEvents(
    {
      state: { wall: 0, counter: 0 },
      deviceId: "phone001",
      now: 1_800_000_000_000,
      occurredAt: "2026-12-10T18:04:00+01:00",
    },
    actorId,
    [
      ...presetEvents().filter((draft) => !draft.type.startsWith("exercise.")),
      { type: "goal.set", payload: { goalId: "g1", trackId: pushUps, target: 40 } },
      { type: "goal.target-changed", payload: { goalId: "g1", target: 45 } },
      { type: "goal.set", payload: { goalId: "g2", trackId: hang, target: 60 } },
      { type: "test.day-started", payload: { testDayId: "d1", plannedTrackIds: [pushUps, hang] } },
      ...[pushUps, hang].map((trackId, index) => ({
        type: "test.result-recorded" as const,
        payload: {
          resultId: `r${index}`,
          trackId,
          testDayId: "d1",
          value: 30,
          protocolRevision: 1,
        },
      })),
      { type: "test.result-corrected", payload: { resultId: "r0", value: 31 } },
      { type: "test.day-completed", payload: { testDayId: "d1" } },
    ],
  ).events;

  const refusedTrack = log.find(
    (event) => event.type === "track.defined" && JSON.stringify(event.payload).includes(pushUps),
  )!;

  const { orphans } = project(log.filter((event) => event !== refusedTrack));
  const hidden = hiddenDependents(refusedTrack, orphans);

  it("follows references from a refused definition through what it hid", () => {
    // The target and its change, the result and its correction; nothing of the hang goal.
    expect(hidden.map((event) => event.type)).toEqual([
      "goal.set",
      "goal.target-changed",
      "test.result-recorded",
      "test.result-corrected",
    ]);
    expect(hidden.some((event) => JSON.stringify(event.payload).includes(hang))).toBe(false);

    const completed = log.find((event) => event.type === "test.day-completed")!;

    expect(hiddenDependents(completed, orphans)).toEqual([]);
  });

  it("summarises the hidden changes in plain words", () => {
    expect(hiddenDependentsText(hidden)).toBe(
      "1 target, 2 changes and 1 result depend on it and are hidden.",
    );
    expect(hiddenDependentsText(hidden.slice(2, 3))).toBe("1 result depends on it and is hidden.");
    expect(hiddenDependentsText([])).toBeNull();
  });
});
