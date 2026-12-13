import { describe, expect, it } from "vitest";
import { createAppStorage } from "@repo/shared/storage";
import { readLastUser } from "./last-user.ts";
import { parseStoredForm } from "./past-session-model.ts";
import { parseStoredEntry } from "./session-model.ts";
import { parseStoredDrafts } from "./test-day-model.ts";

const input = { exerciseId: "e", amount: " 8 ", load: "", rpe: "7", note: "" };
const stopwatch = { running: true, since: 1_800_000_000_000, accumulatedMs: 1500 };
const entry = { input, prefillLoad: "10", stopwatch, amountTyped: false };

describe("stored live-session entries", () => {
  it("restores current entries and lifts entries stored before the prefill", () => {
    expect(parseStoredEntry({ sessionId: "s", entry })).toEqual({ sessionId: "s", entry });
    expect(parseStoredEntry({ sessionId: "s", entry: null, extra: 1 })).toEqual({
      sessionId: "s",
      entry: null,
    });
    expect(parseStoredEntry({ sessionId: "s", entry: input })).toEqual({
      sessionId: "s",
      entry: {
        input,
        prefillLoad: "",
        stopwatch: { running: false, since: 0, accumulatedMs: 0 },
        amountTyped: true,
      },
    });
    expect(parseStoredEntry({ sessionId: "s", entry: { ...input, amount: "  " } })?.entry).toEqual(
      expect.objectContaining({ amountTyped: false }),
    );
    expect(
      parseStoredEntry({ sessionId: "s", entry: null, submitted: { setId: "x", entry } }),
    ).toEqual({ sessionId: "s", entry: null, submitted: { setId: "x", entry } });
  });

  it.each([
    ["no session", { entry }],
    ["an empty session", { sessionId: "", entry }],
    ["no entry field", { sessionId: "s" }],
    [
      "a long amount",
      { sessionId: "s", entry: { ...entry, input: { ...input, amount: "1".repeat(41) } } },
    ],
    [
      "a long note",
      { sessionId: "s", entry: { ...entry, input: { ...input, note: "n".repeat(2001) } } },
    ],
    [
      "a stopwatch without a number",
      { sessionId: "s", entry: { ...entry, stopwatch: { ...stopwatch, since: "1" } } },
    ],
    [
      "an infinite stopwatch",
      { sessionId: "s", entry: { ...entry, stopwatch: { ...stopwatch, since: Infinity } } },
    ],
    [
      "negative stopwatch time",
      { sessionId: "s", entry: { ...entry, stopwatch: { ...stopwatch, accumulatedMs: -1 } } },
    ],
    [
      "a submitted set without an ID",
      { sessionId: "s", entry: null, submitted: { setId: "", entry } },
    ],
    [
      "a submitted legacy entry",
      { sessionId: "s", entry: null, submitted: { setId: "x", entry: input } },
    ],
  ])("ignores an entry with %s", (_name, value) => {
    expect(parseStoredEntry(value)).toBeNull();
  });
});

const draft = {
  repsText: "",
  rubric: [2, null],
  stopwatch,
  source: "manual",
  valueText: "12",
  valueTyped: false,
  recording: false,
  basedOn: "r1",
  edited: false,
};

describe("stored test-day drafts", () => {
  it("restores drafts and fills fields added later", () => {
    expect(
      parseStoredDrafts({ testDayId: "d", index: 2, drafts: { t: draft }, returnTo: "summary" }),
    ).toEqual({
      testDayId: "d",
      index: 2,
      drafts: { t: draft },
      returnTo: "summary",
    });
    const { valueTyped: _typed, basedOn: _based, edited: _edited, ...older } = draft;
    expect(
      parseStoredDrafts({
        testDayId: "d",
        index: 0,
        drafts: { t: older, u: { ...older, valueText: " " } },
      }),
    ).toEqual({
      testDayId: "d",
      index: 0,
      drafts: {
        t: { ...older, valueTyped: true, basedOn: null, edited: true },
        u: { ...older, valueText: " ", valueTyped: false, basedOn: null, edited: true },
      },
      returnTo: null,
    });
    expect(parseStoredDrafts({ testDayId: "d", index: 0, drafts: {}, returnTo: null })).toEqual({
      testDayId: "d",
      index: 0,
      drafts: {},
      returnTo: null,
    });
  });

  it.each([
    ["an empty test day", { testDayId: "", index: 0, drafts: {} }],
    ["a negative index", { testDayId: "d", index: -1, drafts: {} }],
    ["a fractional index", { testDayId: "d", index: 0.5, drafts: {} }],
    ["an unknown return", { testDayId: "d", index: 0, drafts: {}, returnTo: "list" }],
    ["a rubric score of 3", { testDayId: "d", index: 0, drafts: { t: { ...draft, rubric: [3] } } }],
    [
      "eleven rubric scores",
      {
        testDayId: "d",
        index: 0,
        drafts: { t: { ...draft, rubric: Array.from({ length: 11 }, () => 0) } },
      },
    ],
    [
      "an unknown source",
      { testDayId: "d", index: 0, drafts: { t: { ...draft, source: "guess" } } },
    ],
    [
      "a long value",
      { testDayId: "d", index: 0, drafts: { t: { ...draft, valueText: "1".repeat(41) } } },
    ],
    [
      "a long base",
      { testDayId: "d", index: 0, drafts: { t: { ...draft, basedOn: "r".repeat(201) } } },
    ],
    [
      "a missing recording flag",
      { testDayId: "d", index: 0, drafts: { t: { ...draft, recording: undefined } } },
    ],
  ])("ignores drafts with %s", (_name, value) => {
    expect(parseStoredDrafts(value)).toBeNull();
  });
});

const row = { exerciseId: "e", amount: "8", load: "", rpe: "", note: "" };

describe("stored past-session forms", () => {
  it("restores forms and gives older forms an empty start time", () => {
    const form = { date: "2026-12-06", time: "18:30", minutes: "45", rows: [row] };
    expect(parseStoredForm({ ...form, extra: 1 })).toEqual(form);
    expect(parseStoredForm({ date: "2026-12-06", minutes: "45", rows: [row] })).toEqual({
      ...form,
      time: "",
    });
  });

  it.each([
    ["a long date", { date: "2026-12-06T", time: "", minutes: "", rows: [row] }],
    ["a long time", { date: "", time: "18:30:", minutes: "", rows: [row] }],
    ["a null time", { date: "", time: null, minutes: "", rows: [row] }],
    ["no rows", { date: "", time: "", minutes: "", rows: [] }],
    [
      "a row without a note",
      { date: "", time: "", minutes: "", rows: [{ ...row, note: undefined }] },
    ],
    ["a long rpe", { date: "", time: "", minutes: "", rows: [{ ...row, rpe: "10.55" }] }],
  ])("ignores a form with %s", (_name, value) => {
    expect(parseStoredForm(value)).toBeNull();
  });
});

function storageWith(value: string | null): Storage {
  const entries = new Map<string, string>();

  const storage: Storage = {
    get length() {
      return entries.size;
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, item) => void entries.set(key, item),
    removeItem: (key) => void entries.delete(key),
    clear: () => entries.clear(),
  };

  if (value !== null) createAppStorage("vigla", storage).set("last-user", value);

  return storage;
}

const user = { id: "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11", name: "Vera" };

describe("the stored offline identity", () => {
  it.each([
    ["the current format", { user, at: 5 }],
    ["the earlier format", user],
    ["the earlier format with extra fields", { ...user, email: "x" }],
  ])("reads %s", (_name, value) => {
    expect(readLastUser(storageWith(JSON.stringify(value)))).toEqual(user);
  });

  it.each([
    ["an extra field in the current format", { user, at: 5, token: "t" }],
    ["a negative time", { user, at: -1 }],
    ["a fractional time", { user, at: 1.5 }],
    ["a user ID that is not a UUID", { user: { ...user, id: "u1" }, at: 1 }],
    ["an empty name", { ...user, name: "" }],
    ["nothing", null],
  ])("ignores %s", (_name, value) => {
    expect(readLastUser(storageWith(JSON.stringify(value)))).toBeNull();
  });
});
