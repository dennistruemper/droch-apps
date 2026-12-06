import {
  receive,
  stampEvents,
  type DomainEvent,
  type Envelope,
  type EventDraft,
  type HlcState,
} from "../domain/index.ts";
import type { RejectionReason, StoredEvent } from "../contracts/index.ts";

/**
 * A device record. Only `event` is immutable; `serverSeq` is set on
 * acknowledgement and `tags`/`rejected` are derived and can be rebuilt.
 */
export type StoredRecord = {
  event: Envelope;
  tags: string[];
  serverSeq?: number;
  rejected?: RejectionReason;
};

type Meta = { deviceId: string; hlc: HlcState; cursor: number };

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

    return isMeta(value)
      ? value
      : { deviceId: newDeviceId(), hlc: { wall: 0, counter: 0 }, cursor: 0 };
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
    /**
     * Advance the HLC and write the new events in one readwrite transaction, which
     * also serialises appends across tabs.
     */
    async append(actorId: string, drafts: readonly EventDraft[], now: number, occurredAt: string) {
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);

      const stamped = stampEvents(
        { state: meta.hlc, deviceId: meta.deviceId, now, occurredAt },
        actorId,
        drafts,
      );

      metaStore.put({ ...meta, hlc: stamped.state }, metaKey);

      for (const event of stamped.events)
        transaction.objectStore("events").add({ event, tags: [] } satisfies StoredRecord);
      await completed(transaction);

      return stamped.events satisfies DomainEvent[];
    },
    async pending(limit: number): Promise<Envelope[]> {
      const records = await this.all();

      return records
        .filter((record) => record.serverSeq === undefined && !record.rejected)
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
      rejected: readonly { id: string; reason: RejectionReason }[],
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
