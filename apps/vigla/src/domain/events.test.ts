import { describe, expect, it } from "vitest";
import * as v from "valibot";
import {
  catalogue,
  InvalidEventError,
  readPayload,
  stampEvents,
  upcast,
  type Catalogue,
  type EventDraft,
} from "./events.ts";
import { formatHlc } from "./hlc.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

describe("event catalogue", () => {
  it("distinguishes unknown types and newer versions from invalid payloads", () => {
    expect(readPayload("test.future-fact", 1, {})).toEqual({ ok: false, reason: "unknown-type" });
    expect(readPayload("goal.voided", 2, { goalId: "g1" })).toEqual({
      ok: false,
      reason: "unknown-type",
    });
    expect(readPayload("goal.voided", 1, { goalId: "g1", extra: true })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(readPayload("constructor", 1, {})).toEqual({ ok: false, reason: "unknown-type" });
  });

  it("requires exactly one amount on a logged set and bounds free text", () => {
    const base = { setId: "s1", sessionId: "x", exerciseId: "e" };
    expect(readPayload("training.set-logged", 1, { ...base, reps: 5 }).ok).toBe(true);
    expect(readPayload("training.set-logged", 1, { ...base, seconds: 30, loadKg: -10 }).ok).toBe(
      true,
    );
    expect(readPayload("training.set-logged", 1, base).ok).toBe(false);
    expect(readPayload("training.set-logged", 1, { ...base, reps: 5, seconds: 5 }).ok).toBe(false);
    expect(readPayload("training.set-logged", 1, { ...base, reps: 5, rpe: 11 }).ok).toBe(false);
    expect(
      readPayload("training.session-finished", 1, { sessionId: "x", notes: "n".repeat(1001) }).ok,
    ).toBe(false);
  });

  it("upcasts stored payloads through every version without rewriting them", () => {
    const test: Catalogue = {
      latest: { ...catalogue.latest, "sample.recorded": v.strictObject({ kg: v.number() }) },
      history: {
        "sample.recorded": {
          latest: 3,
          schemas: {
            1: v.strictObject({ pounds: v.number() }),
            2: v.strictObject({ grams: v.number() }),
          },
          upcasters: {
            1: (payload) => ({
              grams: v.parse(v.object({ pounds: v.number() }), payload).pounds * 453.6,
            }),
            2: (payload) => ({
              kg: v.parse(v.object({ grams: v.number() }), payload).grams / 1000,
            }),
          },
        },
      },
    };

    const stored = Object.freeze({ pounds: 10 });
    expect(readPayload("sample.recorded", 1, stored, test)).toEqual({
      ok: true,
      version: 3,
      payload: { kg: 4.536 },
    });
    expect(stored).toEqual({ pounds: 10 });
    expect(readPayload("sample.recorded", 2, { grams: 500 }, test)).toMatchObject({
      payload: { kg: 0.5 },
    });
    expect(readPayload("sample.recorded", 1, { grams: 1 }, test)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(readPayload("sample.recorded", 4, { kg: 1 }, test).ok).toBe(false);
  });

  it("returns null for events this build cannot read", () => {
    const event = {
      id: formatHlc(1, 0, "devicea1"),
      type: "goal.voided",
      version: 1,
      actorId,
      occurredAt: "2026-12-06T10:00:00+01:00",
      payload: { goalId: "g" },
    };

    expect(upcast(event)?.payload).toEqual({ goalId: "g" });
    expect(upcast({ ...event, version: 9 })).toBeNull();
  });

  it("refuses to stamp an invalid draft or envelope, so it is never stored", () => {
    const clock = {
      state: { wall: 0, counter: 0 },
      deviceId: "phone001",
      now: 1_800_000_000_000,
      occurredAt: "2026-12-06T10:00:00+01:00",
    };

    const set: EventDraft = {
      type: "training.set-logged",
      payload: { setId: "s1", sessionId: "x", exerciseId: "e", reps: 15000 },
    };

    const goal: EventDraft = { type: "goal.voided", payload: { goalId: "g" } };
    expect(() => stampEvents(clock, actorId, [goal, set])).toThrow(InvalidEventError);
    expect(() => stampEvents(clock, "not-a-user", [goal])).toThrow(/envelope actorId/);
    expect(() => stampEvents({ ...clock, occurredAt: "yesterday" }, actorId, [goal])).toThrow(
      InvalidEventError,
    );
    expect(stampEvents(clock, actorId, [goal]).events).toHaveLength(1);
    // The message names the payload problem or the first envelope field, never its value.
    expect(() => stampEvents(clock, actorId, [goal, set])).toThrow(
      "Refusing to store an invalid training.set-logged event (payload invalid).",
    );
    expect(() =>
      stampEvents({ ...clock, occurredAt: "2026-02-30T10:00Z" }, actorId, [goal]),
    ).toThrow("Refusing to store an invalid goal.voided event (envelope occurredAt).");
    expect(() => stampEvents({ ...clock, deviceId: "PHONE001" }, "not-a-user", [goal])).toThrow(
      "Refusing to store an invalid goal.voided event (envelope id).",
    );
  });
});
