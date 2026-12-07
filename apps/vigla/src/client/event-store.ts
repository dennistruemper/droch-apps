import {
  assertValidDrafts,
  InvalidEventError,
  receive,
  stampEvents,
  type DomainEvent,
  type Envelope,
  type EventDraft,
  type HlcState,
} from "../domain/index.ts";
import {
  isFinalRejection,
  syncLimits,
  type FinalRejection,
  type RejectionReason,
  type StoredEvent,
} from "../contracts/index.ts";

/**
 * A device record. Only `event` is immutable; `serverSeq` is set on
 * acknowledgement and `tags`/`rejected` are derived and can be rebuilt.
 * `rejected` holds only final reasons (older records may hold others, which
 * count as pending).
 */
export type StoredRecord = {
  event: Envelope;
  tags: string[];
  serverSeq?: number;
  rejected?: RejectionReason;
};

/** Not yet on the server and still to be pushed. */
export function isPending(record: StoredRecord) {
  return record.serverSeq === undefined && !isFinalRejection(record.rejected);
}

/** Refused for good by the server; hidden from the projection, listed as not synced. */
export function isFinallyRejected(record: StoredRecord) {
  return isFinalRejection(record.rejected);
}

/** Every stored event fits the server's per-event limit, measured in UTF-8 bytes. */
export function assertStorableSize(events: readonly Envelope[]) {
  const encoder = new TextEncoder();

  for (const event of events)
    if (encoder.encode(JSON.stringify(event)).length > syncLimits.eventBytes)
      throw new InvalidEventError(event.type, "too large");
}

type Meta = { deviceId: string; hlc: HlcState; cursor: number; logId: string | null };

const metaKey = "device";

function promised<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function completed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Transaction aborted"));
    transaction.onerror = () => reject(transaction.error ?? new Error("Transaction failed"));
  });
}

function newDeviceId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));

  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

function isMeta(value: unknown): value is Meta {
  return (
    !!value &&
    typeof value === "object" &&
    "deviceId" in value &&
    typeof value.deviceId === "string" &&
    "cursor" in value &&
    typeof value.cursor === "number" &&
    "hlc" in value &&
    !!value.hlc &&
    typeof value.hlc === "object"
  );
}

export function databaseName(userId: string) {
  return `droch-vigla-${userId}`;
}

/** IndexedDB adapter; one database per user, without a library. */
export async function openEventStore(userId: string) {
  const open = indexedDB.open(databaseName(userId), 1);

  open.onupgradeneeded = () => {
    const db = open.result;
    const events = db.createObjectStore("events", { keyPath: "event.id" });
    events.createIndex("serverSeq", "serverSeq", { unique: true });
    db.createObjectStore("meta");
  };

  const db = await promised(open);

  // Another tab upgrading the schema closes this connection instead of blocking it.
  db.onversionchange = () => db.close();

  async function readMeta(store: IDBObjectStore): Promise<Meta> {
    const value: unknown = await promised(store.get(metaKey));

    if (!isMeta(value))
      return { deviceId: newDeviceId(), hlc: { wall: 0, counter: 0 }, cursor: 0, logId: null };

    return {
      ...value,
      logId: "logId" in value && typeof value.logId === "string" ? value.logId : null,
    };
  }

  return {
    async deviceId() {
      const transaction = db.transaction("meta", "readwrite");
      const meta = await readMeta(transaction.objectStore("meta"));
      transaction.objectStore("meta").put(meta, metaKey);
      await completed(transaction);

      return meta.deviceId;
    },
    async all(): Promise<StoredRecord[]> {
      const records: StoredRecord[] = await promised(
        db.transaction("events").objectStore("events").getAll(),
      );

      return records;
    },
    async cursor() {
      return (await readMeta(db.transaction("meta").objectStore("meta"))).cursor;
    },
    /** The server log this device last synced with; null before the first sync. */
    async logId() {
      return (await readMeta(db.transaction("meta").objectStore("meta"))).logId;
    },
    /**
     * Remember the server's log ID. When it replaces a known one, the server file was
     * reset or restored: forget every acknowledgement and the cursor so all events are
     * pushed and pulled again (pushes are idempotent).
     */
    async adoptLog(logId: string, reset: boolean) {
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);

      if (reset) {
        const events = transaction.objectStore("events");
        const records: StoredRecord[] = await promised(events.getAll());

        for (const record of records)
          if (record.serverSeq !== undefined)
            events.put({
              event: record.event,
              tags: record.tags,
              ...(record.rejected ? { rejected: record.rejected } : {}),
            } satisfies StoredRecord);
      }

      metaStore.put({ ...meta, logId, cursor: reset ? 0 : meta.cursor }, metaKey);
      await completed(transaction);
    },
    /**
     * Advance the HLC and write the new events in one readwrite transaction, which
     * also serialises appends across tabs.
     */
    async append(actorId: string, drafts: readonly EventDraft[], now: number, occurredAt: string) {
      // Invalid drafts are a bug: refuse them before anything is written.
      assertValidDrafts(drafts);
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);

      let stamped: ReturnType<typeof stampEvents>;

      try {
        stamped = stampEvents(
          { state: meta.hlc, deviceId: meta.deviceId, now, occurredAt },
          actorId,
          drafts,
        );
        assertStorableSize(stamped.events);
      } catch (error) {
        transaction.abort();
        throw error;
      }

      metaStore.put({ ...meta, hlc: stamped.state }, metaKey);

      for (const event of stamped.events)
        transaction.objectStore("events").add({ event, tags: [] } satisfies StoredRecord);
      await completed(transaction);

      return stamped.events satisfies DomainEvent[];
    },
    /** The oldest pending events, without those this sync round already holds back. */
    async pending(limit: number, skip: ReadonlySet<string> = new Set()): Promise<Envelope[]> {
      const records = await this.all();

      return records
        .filter((record) => isPending(record) && !skip.has(record.event.id))
        .map((record) => record.event)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit);
    },
    /**
     * Store one sync round: acknowledgements, rejections, pulled events and the new
     * cursor in one transaction. Existing events are never rewritten.
     */
    async applySync(
      acknowledged: readonly { id: string; serverSeq: number }[],
      rejected: readonly { id: string; reason: FinalRejection }[],
      pulled: readonly StoredEvent[],
      cursor: number,
    ) {
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const events = transaction.objectStore("events");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);
      let added = 0;
      let hlc = meta.hlc;

      const update = async (id: string, change: (record: StoredRecord) => StoredRecord) => {
        const record: StoredRecord | undefined = await promised(events.get(id));

        if (record) events.put(change(record));
      };

      for (const ack of acknowledged)
        await update(ack.id, (record) => ({ ...record, serverSeq: ack.serverSeq }));

      for (const rejection of rejected)
        await update(rejection.id, (record) => ({ ...record, rejected: rejection.reason }));

      for (const stored of pulled) {
        const existing: StoredRecord | undefined = await promised(events.get(stored.event.id));

        if (existing) {
          if (existing.serverSeq === undefined)
            events.put({ ...existing, serverSeq: stored.serverSeq });
        } else {
          events.add({
            event: stored.event,
            tags: [],
            serverSeq: stored.serverSeq,
          } satisfies StoredRecord);
          added++;
        }

        hlc = receive(hlc, stored.event.id);
      }

      metaStore.put({ ...meta, hlc, cursor }, metaKey);
      await completed(transaction);

      return { added };
    },
    close: () => db.close(),
  };
}

export type EventStore = Awaited<ReturnType<typeof openEventStore>>;
