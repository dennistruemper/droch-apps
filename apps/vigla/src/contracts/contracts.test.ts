import { describe, expect, it } from "vitest";
import * as v from "valibot";
import { envelopeSchema } from "../domain/index.ts";
import { storedEventSchema, syncRequestSchema, syncResponseSchema } from "./index.ts";

/** The parsed value, or undefined when the schema rejects the input. */
function parse(schema: v.GenericSchema, input: unknown) {
  const result = v.safeParse(schema, input);

  return result.success ? result.output : undefined;
}

const actorId = "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11";
const hlc = "1800000000000:0000:phone001";

const envelope = {
  id: hlc,
  type: "training.set-logged",
  version: 1,
  actorId,
  occurredAt: "2026-12-06T10:00:00.000+01:00",
  payload: { anything: [1, "two"] },
};

describe("Vigla envelope", () => {
  it.each([
    ["the example", envelope],
    ["the latest HLC wall time", { ...envelope, id: "4102444800000:9999:recovered00000000" }],
    ["a type with a dashed part", { ...envelope, type: "exercise.contribution-removed" }],
    ["the highest version", { ...envelope, version: 1000 }],
    ["an uppercase actor ID", { ...envelope, actorId: actorId.toUpperCase() }],
    ["a null payload", { ...envelope, payload: null }],
    ["a UTC time", { ...envelope, occurredAt: "2028-02-29T23:59Z" }],
  ])("accepts %s unchanged", (_name, input) => {
    expect(parse(envelopeSchema, input)).toEqual(input);
  });

  it.each([
    ["an unknown field", { ...envelope, extra: 1 }],
    ["an HLC beyond 2100", { ...envelope, id: "4102444800001:0000:phone001" }],
    ["an HLC with a short counter", { ...envelope, id: "1800000000000:000:phone001" }],
    ["an HLC with an uppercase device", { ...envelope, id: "1800000000000:0000:PHONE001" }],
    ["an HLC with a short device", { ...envelope, id: "1800000000000:0000:phone01" }],
    ["a type without a dot", { ...envelope, type: "training" }],
    ["an uppercase type", { ...envelope, type: "Training.set" }],
    ["a long type", { ...envelope, type: `a.${"b".repeat(63)}` }],
    ["version zero", { ...envelope, version: 0 }],
    ["version 1001", { ...envelope, version: 1001 }],
    ["a fractional version", { ...envelope, version: 1.5 }],
    ["an actor that is not a UUID", { ...envelope, actorId: "alice" }],
    [
      "an actor with an invalid variant",
      { ...envelope, actorId: "7d1f3c1e-2a5e-4f63-0b0c-3c4b2f9d6a11" },
    ],
    ["a time without an offset", { ...envelope, occurredAt: "2026-12-06T10:00:00" }],
    ["an impossible date", { ...envelope, occurredAt: "2026-02-30T10:00:00+01:00" }],
    ["a long time", { ...envelope, occurredAt: `2026-12-06T10:00:00.000+01:00${" ".repeat(12)}` }],
  ])("rejects %s", (_name, input) => {
    expect(parse(envelopeSchema, input)).toBeUndefined();
  });

  it("requires the payload field, even though any payload is accepted", () => {
    const { payload: _payload, ...withoutPayload } = envelope;

    expect(parse(envelopeSchema, withoutPayload)).toBeUndefined();
    expect(parse(envelopeSchema, { ...envelope, payload: undefined })).toEqual({
      ...envelope,
      payload: undefined,
    });
  });
});

describe("Vigla sync contracts", () => {
  const request = { expectedUserId: actorId, cursor: 0, push: [], build: "b1" };

  it("accepts sync requests in their exact shape", () => {
    expect(parse(syncRequestSchema, request)).toEqual(request);

    const full = {
      ...request,
      cursor: 7,
      push: [{ not: "checked here" }, 1],
      recoverConflicts: true,
      cursorId: hlc,
    };

    expect(parse(syncRequestSchema, full)).toEqual(full);
    expect(
      parse(syncRequestSchema, { ...request, push: Array.from({ length: 200 }, () => null) }),
    ).toBeDefined();
  });

  it.each([
    ["an unknown field", { ...request, extra: 1 }],
    ["a user ID that is not a UUID", { ...request, expectedUserId: "u1" }],
    ["a negative cursor", { ...request, cursor: -1 }],
    ["a fractional cursor", { ...request, cursor: 0.5 }],
    ["201 pushed events", { ...request, push: Array.from({ length: 201 }, () => null) }],
    ["an empty build", { ...request, build: "" }],
    ["a long build", { ...request, build: "b".repeat(65) }],
    ["recoverConflicts set to false", { ...request, recoverConflicts: false }],
    ["a malformed cursor ID", { ...request, cursorId: "7" }],
  ])("rejects a request with %s", (_name, input) => {
    expect(parse(syncRequestSchema, input)).toBeUndefined();
  });

  const stored = { event: envelope, serverSeq: 1 };

  const response = {
    logId: "log",
    acknowledged: [{ id: hlc, serverSeq: 3 }],
    rejected: [{ id: "x", reason: "clock-ahead" }],
    events: [stored],
    cursor: 3,
    hasMore: false,
    serverTime: 1_800_000_000_000.5,
  };

  it("accepts sync responses in their exact shape", () => {
    expect(parse(syncResponseSchema, response)).toEqual(response);
    const full = { ...response, conflicts: [stored], resetCursor: true };
    expect(parse(syncResponseSchema, full)).toEqual(full);
    expect(parse(storedEventSchema, stored)).toEqual(stored);
  });

  it.each([
    ["an unknown field", { ...response, extra: 1 }],
    ["an unknown rejection", { ...response, rejected: [{ id: "x", reason: "late" }] }],
    [
      "an extra acknowledgement field",
      { ...response, acknowledged: [{ id: hlc, serverSeq: 1, at: 1 }] },
    ],
    ["a zero server sequence", { ...response, events: [{ ...stored, serverSeq: 0 }] }],
    [
      "an invalid stored envelope",
      { ...response, events: [{ ...stored, event: { ...envelope, version: 0 } }] },
    ],
    ["an extra stored event field", { ...response, events: [{ ...stored, user: "u" }] }],
    ["201 conflicts", { ...response, conflicts: Array.from({ length: 201 }, () => stored) }],
    ["resetCursor set to false", { ...response, resetCursor: false }],
    ["an empty log ID", { ...response, logId: "" }],
    ["no hasMore", { ...response, hasMore: undefined }],
  ])("rejects a response with %s", (_name, input) => {
    expect(parse(syncResponseSchema, input)).toBeUndefined();
  });
});
