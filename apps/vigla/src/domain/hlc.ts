import { z } from "zod";

/** "<13-digit wall ms>:<4-digit counter>:<deviceId>", sorts as a string. */
export type Hlc = `${string}:${string}:${string}`;

export type HlcState = { wall: number; counter: number };

const maxCounter = 9999;

/** The suffix namespace for recovered events, which did not come from a new device. */
export const recoveryDevicePrefix = "recovered";

export const deviceIdSchema = z.string().regex(/^[a-z0-9]{8,32}$/);

export const hlcSchema = z
  .string()
  .regex(/^\d{13}:\d{4}:[a-z0-9]{8,32}$/)
  .transform((value): Hlc => {
    // SAFETY: The regular expression above guarantees the three-part template shape.
    return value as Hlc;
  });

export function formatHlc(wall: number, counter: number, deviceId: string): Hlc {
  return `${String(wall).padStart(13, "0")}:${String(counter).padStart(4, "0")}:${deviceId}`;
}

export function parseHlc(id: string): { wall: number; counter: number; deviceId: string } | null {
  const match = /^(\d{13}):(\d{4}):([a-z0-9]{8,32})$/.exec(id);

  if (!match) return null;

  return { wall: Number(match[1]), counter: Number(match[2]), deviceId: match[3]! };
}

/** Advance the local clock for a new event. Counter overflow moves into the next millisecond. */
export function tick(state: HlcState, now: number): HlcState {
  const wall = Math.max(state.wall, Math.floor(now));

  if (wall !== state.wall) return { wall, counter: 0 };

  return state.counter >= maxCounter
    ? { wall: wall + 1, counter: 0 }
    : { wall, counter: state.counter + 1 };
}

/**
 * Merge an observed remote HLC so the next local tick sorts after everything seen,
 * even when this device's clock is behind.
 */
export function receive(state: HlcState, remote: Hlc): HlcState {
  const parsed = parseHlc(remote);

  if (!parsed) return state;

  if (parsed.wall > state.wall || (parsed.wall === state.wall && parsed.counter > state.counter))
    return { wall: parsed.wall, counter: parsed.counter };

  return state;
}

export function compareHlc(a: Hlc, b: Hlc) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function deviceOf(id: Hlc) {
  return parseHlc(id)?.deviceId ?? null;
}
