import { describe, expect, it } from "vitest";
import { presetEvents, project, stampEvents, type EventDraft } from "../domain/index.ts";
import { testDayDiscardEvents, testDayStartEvents } from "./test-day-events.ts";
import { pushUps } from "./form-test-fixtures.ts";

describe("test day start", () => {
  let state = { wall: 0, counter: 0 };
  let now = 1_800_000_000_000;

  const stamp = (date: string, drafts: EventDraft[]) => {
    now += 1000;

    const stamped = stampEvents(
      { state, deviceId: "phone001", now, occurredAt: `${date}T09:00:00+01:00` },
      "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      drafts,
    );

    state = stamped.state;

    return stamped.events;
  };

  const events = [
    ...stamp("2026-11-01", [
      ...presetEvents(),
      { type: "goal.set", payload: { goalId: "g", trackId: pushUps, target: 40 } },
    ]),
    ...stamp("2026-12-06", [
      { type: "test.day-started", payload: { testDayId: "d1", plannedTrackIds: [pushUps] } },
      {
        type: "test.result-recorded",
        payload: {
          resultId: "r",
          trackId: pushUps,
          testDayId: "d1",
          value: 30,
          protocolRevision: 1,
        },
      },
      { type: "test.day-completed", payload: { testDayId: "d1" } },
    ]),
  ];

  it("refuses a second test day in a satisfied week and an early one", () => {
    // Re-checked at submit time, so a stale button cannot write an early test day.
    expect(testDayStartEvents(project(events), "2026-12-06", "d2")).toEqual({
      ok: false,
      error: "The next test week starts the week of Dec 28.",
    });
    expect(testDayStartEvents(project(events), "2026-12-27", "d2").ok).toBe(false);
  });

  it("starts every active goal from the due week on and never while one is open", () => {
    expect(testDayStartEvents(project(events), "2026-12-28", "d2")).toEqual({
      ok: true,
      value: [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ],
    });

    const open = [
      ...events,
      ...stamp("2026-12-28", [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ]),
    ];

    expect(testDayStartEvents(project(open), "2026-12-29", "d3")).toEqual({
      ok: false,
      error: "A test day is already in progress.",
    });
  });

  it("discards only an unfinished test day, which frees the week for a new one", () => {
    const open = [
      ...events,
      ...stamp("2026-12-28", [
        { type: "test.day-started", payload: { testDayId: "d2", plannedTrackIds: [pushUps] } },
      ]),
    ];

    expect(testDayDiscardEvents(project(events), "d1").ok).toBe(false);
    const discard = testDayDiscardEvents(project(open), "d2");
    expect(discard).toEqual({
      ok: true,
      value: [{ type: "test.day-discarded", payload: { testDayId: "d2" } }],
    });

    const discarded = [...open, ...stamp("2026-12-28", discard.ok ? discard.value : [])];
    expect(testDayDiscardEvents(project(discarded), "d2").ok).toBe(false);
    expect(testDayStartEvents(project(discarded), "2026-12-28", "d3").ok).toBe(true);
  });
});
