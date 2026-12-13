import { describe, expect, it } from "vitest";
import { readConfiguration } from "./index.ts";

const base = { DATA_DIRECTORY: "/data", APP_ORIGIN: "https://apps.example.test" };
const secret = "s".repeat(32);

const read = (environment: Record<string, string | undefined>) =>
  readConfiguration({ ...base, ...environment });

describe("configuration fields", () => {
  it("applies defaults and drops variables it does not know", () => {
    expect(read({ HOME: "/root", SERVICE_URL_APPLICATION: undefined })).toEqual({
      DATA_DIRECTORY: "/data",
      APP_ORIGIN: "https://apps.example.test",
      AUTH_MODE: "production",
      PORT: 3000,
      NODE_ENV: "production",
      SESSION_COOKIE_NAME: "droch_session",
    });
  });

  it.each([
    ["AUTH_SECRET", ""],
    ["MAILTRAP_TOKEN", ""],
    ["MAIL_FROM", ""],
    ["MAILTRAP_SANDBOX_ID", ""],
  ])("treats an empty %s as unset", (key, value) => {
    expect(
      Object.entries(read({ [key]: value })).find(([name]) => name === key)?.[1],
    ).toBeUndefined();
  });

  it.each([
    [{ AUTH_SECRET: secret }, "AUTH_SECRET", secret],
    [{ AUTH_SECRET: "s".repeat(256) }, "AUTH_SECRET", "s".repeat(256)],
    [{ MAILTRAP_TOKEN: "token" }, "MAILTRAP_TOKEN", "token"],
    [{ MAIL_FROM: "Sender@Example.test" }, "MAIL_FROM", "Sender@Example.test"],
    [
      { MAIL_FROM: "o'brien+apps@mail.example.test" },
      "MAIL_FROM",
      "o'brien+apps@mail.example.test",
    ],
    [{ MAILTRAP_SANDBOX_ID: "12345" }, "MAILTRAP_SANDBOX_ID", "12345"],
    [{ AUTH_MODE: "local" }, "AUTH_MODE", "local"],
    [{ AUTH_MODE: "test" }, "AUTH_MODE", "test"],
    [{ PORT: "8080" }, "PORT", 8080],
    [{ PORT: "1" }, "PORT", 1],
    [{ PORT: "65535" }, "PORT", 65535],
    [{ PORT: " 42 " }, "PORT", 42],
    [{ NODE_ENV: "development" }, "NODE_ENV", "development"],
    [{ NODE_ENV: "test" }, "NODE_ENV", "test"],
    [{ SESSION_COOKIE_NAME: "a-B_9" }, "SESSION_COOKIE_NAME", "a-B_9"],
  ] as const)("accepts %o", (environment, key, expected) => {
    expect(read(environment)[key]).toBe(expected);
  });

  it.each([
    [{ AUTH_SECRET: "s".repeat(31) }, "AUTH_SECRET"],
    [{ AUTH_SECRET: "s".repeat(257) }, "AUTH_SECRET"],
    [{ MAIL_FROM: "sender" }, "MAIL_FROM"],
    [{ MAIL_FROM: " sender@example.test" }, "MAIL_FROM"],
    [{ MAIL_FROM: "sender@[127.0.0.1]" }, "MAIL_FROM"],
    [{ MAILTRAP_SANDBOX_ID: "12a" }, "MAILTRAP_SANDBOX_ID"],
    [{ AUTH_MODE: "" }, "AUTH_MODE"],
    [{ AUTH_MODE: "Production" }, "AUTH_MODE"],
    [{ DATA_DIRECTORY: "" }, "DATA_DIRECTORY"],
    [{ DATA_DIRECTORY: undefined }, "DATA_DIRECTORY"],
    [{ PORT: "" }, "PORT"],
    [{ PORT: "0" }, "PORT"],
    [{ PORT: "65536" }, "PORT"],
    [{ PORT: "3000.5" }, "PORT"],
    [{ PORT: "http" }, "PORT"],
    [{ NODE_ENV: "" }, "NODE_ENV"],
    [{ SESSION_COOKIE_NAME: "" }, "SESSION_COOKIE_NAME"],
    [{ SESSION_COOKIE_NAME: "droch session" }, "SESSION_COOKIE_NAME"],
    [{ APP_ORIGIN: "ftp://apps.example.test" }, "APP_ORIGIN"],
  ])("rejects %o and names only the field", (environment, key) => {
    expect(() => read(environment)).toThrow(
      new RegExp(`^Invalid configuration: ${key}(?:\\.|$)`, "u"),
    );
  });

  it("lists every invalid field in schema order", () => {
    expect(() =>
      readConfiguration({
        DATA_DIRECTORY: "",
        APP_ORIGIN: "https://apps.example.test",
        AUTH_SECRET: "short",
        PORT: "0",
      }),
    ).toThrow(/^Invalid configuration: AUTH_SECRET, DATA_DIRECTORY, PORT$/u);
  });

  it("adds the origin hint exactly when the origin is invalid", () => {
    expect(() => read({ APP_ORIGIN: "https://apps.example.test/", PORT: "0" })).toThrow(
      "Invalid configuration: APP_ORIGIN, PORT. APP_ORIGIN must be an HTTP(S) origin, for example https://apps.example.com, without a path, trailing slash, or credentials. In Coolify, check SERVICE_URL_APPLICATION as well",
    );
  });
});
