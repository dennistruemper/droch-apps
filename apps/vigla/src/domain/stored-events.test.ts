import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { envelopeSchema, type Envelope } from "./envelope.ts";
import {
  catalogue,
  equipmentKinds,
  exerciseUnits,
  latestVersion,
  readPayload,
  trackKinds,
  upcast,
} from "./events.ts";
import { formatHlc } from "./hlc.ts";
import { project } from "./projection.ts";
import { goldenEnvelopes, goldenPayloads } from "./fixtures/index.ts";

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";

/** The golden payloads as stored envelopes, in fixture order. */
function goldenEvents(actor = actorId, wall = 1_800_000_000_000): Envelope[] {
  return goldenPayloads.map((golden, index) => ({
    id: formatHlc(wall + index, 0, "golden01"),
    type: golden.type,
    version: golden.version,
    actorId: actor,
    occurredAt: "2027-01-15T09:00:00+01:00",
    payload: golden.payload,
  }));
}

const valuesAt = (type: string, field: string) =>
  goldenPayloads
    .filter((golden) => golden.type === type)
    .flatMap((golden) => {
      const value: unknown =
        golden.payload && typeof golden.payload === "object"
          ? Object.entries(golden.payload).find(([key]) => key === field)?.[1]
          : undefined;

      return Array.isArray(value) ? value.flat() : [value];
    });

describe("stored event formats", () => {
  it("has golden examples for every type and every version ever written", () => {
    const covered = new Set(goldenPayloads.map((golden) => `${golden.type}@${golden.version}`));

    const missing = Object.keys(catalogue.latest).flatMap((type) =>
      Array.from({ length: latestVersion(type)! }, (_, index) => `${type}@${index + 1}`).filter(
        (key) => !covered.has(key),
      ),
    );

    expect(missing).toEqual([]);

    // No example names a type or version the catalogue does not know.
    expect(
      goldenPayloads.filter((golden) => (latestVersion(golden.type) ?? 0) < golden.version),
    ).toEqual([]);
  });

  it("covers every enum value in the examples", () => {
    const expectAll = (values: readonly unknown[], present: unknown[], what: string) =>
      expect({ what, missing: values.filter((value) => !present.includes(value)) }).toEqual({
        what,
        missing: [],
      });

    expectAll(exerciseUnits, valuesAt("exercise.defined", "unit"), "exercise.defined unit");
    expectAll(exerciseUnits, valuesAt("exercise.unit-set", "unit"), "exercise.unit-set unit");
    expectAll(trackKinds, valuesAt("track.defined", "kind"), "track kind");
    expectAll(["higher", "lower"], valuesAt("track.defined", "direction"), "direction");
    expectAll(["reached", "abandoned"], valuesAt("goal.retired", "reason"), "retire reason");

    expectAll(
      ["primary", "secondary"],
      valuesAt("exercise.contribution-set", "weight"),
      "contribution",
    );

    expectAll(equipmentKinds, valuesAt("equipment.added", "kind"), "equipment item kind");
    expectAll(equipmentKinds, valuesAt("exercise.defined", "equipment"), "requirement kind");
    expectAll([0, 1, 2], valuesAt("test.result-recorded", "rubricScores"), "rubric score");
  });

  it("reads every example and upcasts it to the latest version", () => {
    const unread = goldenPayloads.filter((golden) => {
      const checked = readPayload(golden.type, golden.version, golden.payload);

      return !checked.ok || checked.version !== latestVersion(golden.type);
    });

    expect(unread).toEqual([]);
  });

  it("fits every example into the server's per-event size limit", () => {
    for (const event of goldenEvents())
      expect(new TextEncoder().encode(JSON.stringify(event)).length).toBeLessThanOrEqual(8 * 1024);
  });

  it("gives version 1 exercise definitions a fixed unit", () => {
    const units = new Map(
      goldenEvents()
        .filter((event) => event.type === "exercise.defined" && event.version === 1)
        .map((event) => upcast(event))
        .map((event) =>
          event?.type === "exercise.defined"
            ? [event.payload.exerciseId, event.payload.unit]
            : ["?", "?"],
        ),
    );

    expect(Object.fromEntries(units)).toEqual({
      "own-crawl": "reps",
      "preset:exercise-dead-hang": "seconds",
      "own-hold": "seconds",
      // An explicit unit wins over the preset's.
      "preset:exercise-plank": "reps",
    });
  });

  it("projects every example without unknown events", () => {
    const projection = project(goldenEvents());

    expect(projection.unknown).toEqual([]);
    expect(projection.exercises.get("own-crawl")).toMatchObject({ unit: "reps", equipment: [] });
    expect(projection.exercises.get("preset:exercise-dead-hang")?.unit).toBe("seconds");
  });

  it("accepts every envelope variant", () => {
    expect(
      goldenEnvelopes.filter(({ envelope }) => !v.safeParse(envelopeSchema, envelope).success),
    ).toEqual([]);

    const parsed = goldenEnvelopes.map(({ envelope }) => v.parse(envelopeSchema, envelope));

    expect(project(parsed).unknown).toEqual([]);
  });
});
