import { localIso } from "../domain/index.ts";

const timeZone = "Europe/Berlin";

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });

/** Minutes Europe/Berlin is ahead of UTC at an instant. */
function offsetMinutes(instant: number) {
  const name = offsetFormat.formatToParts(instant).find((part) => part.type === "timeZoneName");
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name?.value ?? "");

  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

/** The instant of a Berlin wall-clock time on a local date. */
export function instantAt(date: string, hour: number, minute = 0) {
  const wall = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60000;
  const first = wall - offsetMinutes(wall) * 60000;

  return wall - offsetMinutes(first) * 60000;
}

/** An instant as domain time with Berlin's offset. */
export function berlinIso(instant: number) {
  return localIso(instant, offsetMinutes(instant));
}

/** The local date in Berlin at an instant. */
export function berlinDate(instant: number) {
  return berlinIso(instant).slice(0, 10);
}
