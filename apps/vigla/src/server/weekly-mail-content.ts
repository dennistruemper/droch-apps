import type { Mail } from "@repo/shared/mail";
import { addDays, type WeeklyReport, type WeekTotals } from "../domain/index.ts";

const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const day = (date: string) => dayMonth.format(new Date(`${date}T12:00:00Z`));

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const number = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return hours ? `${hours}h ${String(rest).padStart(2, "0")}m` : `${rest} min`;
}

const totals = (week: WeekTotals) =>
  [
    plural(week.sessions, "session"),
    ...(week.sessions ? [plural(week.sets, "set"), duration(week.minutes)] : []),
  ].join(", ");

function testStatus({ status, tests, lastTestDate }: WeeklyReport) {
  if (status.kind === "next")
    return {
      title: "Next test week",
      text: `week of ${day(status.week)} (in ${plural(status.weeksUntil, "week")})`,
      detail: "",
    };

  const last = lastTestDate ? ` Last test day: ${day(lastTestDate)}.` : "";

  return status.kind === "due"
    ? {
        title: "Test week",
        text: "this week",
        detail: `${plural(tests, "goal")} to test by Sunday ${day(addDays(status.week, 6))}.${last}`,
      }
    : { title: "Test", text: `overdue since week of ${day(status.since)}`, detail: last.trim() };
}

const lastTrainedText = (entry: { date: string | null }) =>
  entry.date ? `last trained ${day(entry.date)}` : "not trained yet";

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (text: string) =>
  text.replaceAll(/[&<>"']/g, (character) => entities[character]!);

const small = "font-size:13px;opacity:0.7";

/** The first column holds names (with an optional note), the others numbers. */
function table(headings: string[], rows: { cells: string[]; note?: string }[]) {
  const align = (index: number) => (index ? "right" : "left");
  const border = "border-bottom:1px solid #99999955";

  const head = headings
    .map(
      (text, index) =>
        `<th scope="col" align="${align(index)}" style="padding:6px 0 6px ${index ? 12 : 0}px;${border};font-weight:normal;${small}">${escapeHtml(text)}</th>`,
    )
    .join("");

  const body = rows
    .map(
      ({ cells, note }) =>
        `<tr>${cells
          .map(
            (text, index) =>
              `<td align="${align(index)}" style="padding:6px 0 6px ${index ? 12 : 0}px;${border}">${escapeHtml(text)}${
                note && !index ? `<br><span style="${small}">${escapeHtml(note)}</span>` : ""
              }</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");

  return `<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 24px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** Render the report as an email with an HTML and an equivalent plain-text part. */
export function weeklyMailContent(
  report: WeeklyReport,
  links: { app: string; unsubscribe: string },
): Omit<Mail, "to"> {
  const status = report.tests ? testStatus(report) : null;
  const lastWeek = totals(report.lastWeek);
  const weekBefore = totals(report.weekBefore);
  const average = `Average, ${plural(report.averageWeeks, "week")}`;
  const value = (result: { value: number } | null) => (result ? number(result.value) : "–");

  const text = [
    ...(status
      ? [`${status.title}: ${status.text}${status.detail ? `\n${status.detail}` : ""}`]
      : []),
    `Last week: ${lastWeek}\nWeek before: ${weekBefore}`,
    ...(report.goals.length
      ? [
          `Sets per goal (last week / week before / ${average.toLowerCase()})\n${report.goals
            .map(
              (row) =>
                `${row.name}: ${number(row.lastWeek)} / ${number(row.weekBefore)} / ${number(row.average)}${
                  row.lastTrained ? ` (${lastTrainedText(row.lastTrained)})` : ""
                }`,
            )
            .join("\n")}`,
        ]
      : []),
    ...(report.results.length
      ? [
          `Goals (start / latest / target)\n${report.results
            .map(
              (row) =>
                `${row.name}: ${value(row.baseline)} / ${value(row.latest)} / ${number(row.goal.target)} ${row.track.unit}`,
            )
            .join("\n")}`,
        ]
      : []),
    `Open Vigla: ${links.app}\nUnsubscribe: ${links.unsubscribe}`,
  ].join("\n\n");

  const html = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Vigla</title></head>',
    '<body style="margin:0;padding:16px;font:15px/1.5 system-ui,-apple-system,sans-serif"><div style="max-width:480px">',
    status
      ? `<p style="margin:0 0 16px"><b>${status.title}:</b> ${status.text}${
          status.detail ? `<br><span style="${small}">${status.detail}</span>` : ""
        }</p>`
      : "",
    `<p style="margin:0 0 16px"><b>Last week:</b> ${lastWeek}<br><span style="${small}">Week before: ${weekBefore}</span></p>`,
    report.goals.length
      ? table(
          ["Sets per goal", "Last week", "Week before", average],
          report.goals.map((row) => ({
            cells: [row.name, number(row.lastWeek), number(row.weekBefore), number(row.average)],
            ...(row.lastTrained ? { note: lastTrainedText(row.lastTrained) } : {}),
          })),
        )
      : "",
    report.results.length
      ? table(
          ["Goals", "Start", "Latest", "Target"],
          report.results.map((row) => ({
            cells: [
              row.name,
              value(row.baseline),
              value(row.latest),
              `${number(row.goal.target)} ${row.track.unit}`,
            ],
          })),
        )
      : "",
    `<p style="margin:0;${small}"><a href="${escapeHtml(links.app)}">Open Vigla</a> · <a href="${escapeHtml(links.unsubscribe)}">Unsubscribe</a></p>`,
    "</div></body></html>",
  ].join("");

  return {
    subject: `Vigla: ${plural(report.lastWeek.sessions, "session")}, ${plural(report.lastWeek.sets, "set")} last week`,
    text,
    html,
    // Mail apps show their own unsubscribe button and send the one-click POST (RFC 8058).
    headers: {
      "List-Unsubscribe": `<${links.unsubscribe}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
