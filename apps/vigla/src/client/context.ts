import { createContext } from "solid-js";
import type { User } from "@repo/shared/contracts/auth";
import type { AccountControls } from "@repo/shared/account";
import type { EventDraft, Projection } from "../domain/index.ts";
import type { StoredRecord } from "./event-store.ts";
import type { Model as SyncModel } from "./sync-model.ts";

export type UpdateState = { kind: "none" } | { kind: "available"; apply: () => void };

export type Vigla = {
  user: User;
  account: AccountControls;
  records: () => readonly StoredRecord[];
  projection: () => Projection;
  pending: () => number;
  /** Changes the server refused for good that the user has not dismissed yet. */
  unseenRefused: () => number;
  dismissRefused: () => void;
  append: (drafts: readonly EventDraft[], occurredAt?: string) => Promise<void>;
  sync: () => SyncModel;
  syncNow: () => void;
  online: () => boolean;
  deviceId: () => string;
  now: () => number;
  today: () => string;
  /** An "error" stands out and stays longer; its text must also be next to its input. */
  toast: (message: string, kind?: "error") => void;
  update: () => UpdateState;
  /** Notes a screen location; a change of location counts as one more screen. */
  visited: (path: string) => void;
  /** An earlier Vigla screen is in the browser history, so Back can return to it. */
  canGoBack: () => boolean;
};

export const ViglaContext = createContext<Vigla>();
