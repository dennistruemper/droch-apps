import { describe, expect, it } from "vitest";
import { formatHlc, InvalidEventError, limits, type Envelope } from "../domain/index.ts";
import { assertStorableSize, isFinallyRejected, isPending } from "./event-store.ts";

const event = (payload: unknown): Envelope => ({
  id: formatHlc(1_800_000_000_000, 0, "phone001"),
  type: "track.defined",
  version: 1,
  actorId: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
  occurredAt: "2026-12-06T10:00:00+01:00",
  payload,
});

describe("device records", () => {
  it("keeps retryable rejections pending and visible, final ones out", () => {
    const record = { event: event({}), tags: [] };
    expect(isPending(record)).toBe(true);
    expect(isPending({ ...record, serverSeq: 3 })).toBe(false);

    for (const reason of ["unknown-type", "actor-mismatch"] as const) {
      expect(isPending({ ...record, rejected: reason })).toBe(true);
      expect(isFinallyRejected({ ...record, rejected: reason })).toBe(false);
    }

    for (const reason of ["invalid", "too-large", "id-conflict"] as const) {
      expect(isPending({ ...record, rejected: reason })).toBe(false);
      expect(isFinallyRejected({ ...record, rejected: reason })).toBe(true);
    }
  });

  it("refuses events over the server's per-event limit in UTF-8 bytes", () => {
    // Within the schema's character limits but over 8 KiB as JSON in UTF-8 ("\u0001" escapes).
    const protocol = "\u0001".repeat(limits.note);

    const rubric = Array.from({ length: limits.rubricCriteria }, () =>
      "\u0001".repeat(limits.criterion),
    );

    expect(() => assertStorableSize([event({ protocol })])).not.toThrow();
    expect(() => assertStorableSize([event({ protocol, rubric })])).toThrow(InvalidEventError);
  });
});
