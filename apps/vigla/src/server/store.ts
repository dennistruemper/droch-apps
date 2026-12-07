import { createHash } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import type { connectDatabase } from "@repo/shared/database";
import { envelopeSchema, parseHlc, readPayload, type Envelope } from "../domain/index.ts";
import { syncLimits, type RejectionReason, type StoredEvent } from "../contracts/index.ts";
import { events, serverLog } from "./schema.ts";

type Database = ReturnType<typeof connectDatabase>["db"];

/** Canonical JSON (sorted keys) so digests do not depend on key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;

  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;

  return JSON.stringify(value);
}

export function eventDigest(event: Envelope) {
  return createHash("sha256").update(canonical(event)).digest("hex");
}

export type PushOutcome = {
  acknowledged: { id: string; serverSeq: number }[];
  rejected: { id: string; reason: RejectionReason }[];
  /** Events accepted with a wall clock far from the server time. */
  skewed: number;
};

const skewLimit = 10 * 60 * 1000;

export function createEventStore(db: Database, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;

  return {
    /** Validate and store pushed events in one transaction. Retries are idempotent. */
    push(userId: string, pushed: readonly unknown[]): PushOutcome {
      const outcome: PushOutcome = { acknowledged: [], rejected: [], skewed: 0 };

      db.transaction((tx) => {
        for (const raw of pushed) {
          const rawId =
            raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string"
              ? raw.id.slice(0, 80)
              : "";

          if (Buffer.byteLength(JSON.stringify(raw ?? null)) > syncLimits.eventBytes) {
            outcome.rejected.push({ id: rawId, reason: "too-large" });
            continue;
          }

          const envelope = envelopeSchema.safeParse(raw);

          if (!envelope.success) {
            outcome.rejected.push({ id: rawId, reason: "invalid" });
            continue;
          }

          const event = envelope.data;

          if (event.actorId !== userId) {
            outcome.rejected.push({ id: event.id, reason: "actor-mismatch" });
            continue;
          }

          const payload = readPayload(event.type, event.version, event.payload);

          if (!payload.ok) {
            outcome.rejected.push({ id: event.id, reason: payload.reason });
            continue;
          }

          const digest = eventDigest(event);

          const existing = tx
            .select({ serverSeq: events.serverSeq, digest: events.digest })
            .from(events)
            .where(eq(events.id, event.id))
            .get();

          if (existing) {
            if (existing.digest === digest)
              outcome.acknowledged.push({ id: event.id, serverSeq: existing.serverSeq });
            else outcome.rejected.push({ id: event.id, reason: "id-conflict" });
            continue;
          }

          const receivedAt = now();
          const wall = parseHlc(event.id)?.wall ?? receivedAt;

          if (Math.abs(wall - receivedAt) > skewLimit) outcome.skewed++;

          const inserted = tx
            .insert(events)
            .values({
              id: event.id,
              actorId: event.actorId,
              type: event.type,
              version: event.version,
              occurredAt: event.occurredAt,
              payload: JSON.stringify(event.payload),
              digest,
              receivedAt,
            })
            .returning({ serverSeq: events.serverSeq })
            .get();

          outcome.acknowledged.push({ id: event.id, serverSeq: inserted.serverSeq });
        }
      });

      return outcome;
    },
    /** Everything this user stored after the cursor, in server order. */
    pull(userId: string, cursor: number, limit: number = syncLimits.pullEvents) {
      const rows = db
        .select()
        .from(events)
        .where(and(eq(events.actorId, userId), gt(events.serverSeq, cursor)))
        .orderBy(asc(events.serverSeq))
        .limit(limit + 1)
        .all();

      const page = rows.slice(0, limit);

      const stored: StoredEvent[] = page.map((row) => ({
        event: {
          id: envelopeSchema.shape.id.parse(row.id),
          type: row.type,
          version: row.version,
          actorId: row.actorId,
          occurredAt: row.occurredAt,
          payload: JSON.parse(row.payload),
        },
        serverSeq: row.serverSeq,
      }));

      return {
        events: stored,
        cursor: page.at(-1)?.serverSeq ?? cursor,
        hasMore: rows.length > limit,
      };
    },
    /** The random identity the migration gave this log file. */
    logId() {
      const row = db.select({ logId: serverLog.logId }).from(serverLog).get();

      if (!row) throw new Error("The Vigla log has no identity; run the migrations.");

      return row.logId;
    },
    /** Erasure removes all of a user's rows; sequence numbers are never reused. */
    erase(userId: string) {
      return db.delete(events).where(eq(events.actorId, userId)).run().changes;
    },
  };
}

export type EventStore = ReturnType<typeof createEventStore>;
