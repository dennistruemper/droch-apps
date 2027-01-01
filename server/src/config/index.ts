import * as v from "valibot";
import { emailAddressSchema } from "@repo/shared/validation";

/** An optional variable where an empty value counts as unset. */
function unlessEmpty<Schema extends v.GenericSchema<string>>(schema: Schema) {
  return v.pipe(
    v.optional(v.string()),
    v.transform((value) => (value === "" ? undefined : value)),
    v.optional(schema),
  );
}

const configurationSchema = v.object({
  AUTH_SECRET: unlessEmpty(v.pipe(v.string(), v.minLength(32), v.maxLength(256))),
  AUTH_MODE: v.optional(v.picklist(["local", "test", "production"]), "production"),
  MAILTRAP_TOKEN: unlessEmpty(v.string()),
  MAIL_FROM: unlessEmpty(emailAddressSchema),
  MAILTRAP_SANDBOX_ID: unlessEmpty(v.pipe(v.string(), v.regex(/^\d+$/u))),
  DATA_DIRECTORY: v.pipe(v.string(), v.minLength(1)),
  APP_ORIGIN: v.pipe(
    v.string(),
    v.check((value) => {
      try {
        const url = new URL(value);

        return ["http:", "https:"].includes(url.protocol) && url.origin === value;
      } catch {
        return false;
      }
    }),
  ),
  PORT: v.optional(
    v.pipe(
      v.unknown(),
      v.transform(Number),
      v.number(),
      v.safeInteger(),
      v.minValue(1),
      v.maxValue(65535),
    ),
    3000,
  ),
  NODE_ENV: v.optional(v.picklist(["development", "production", "test"]), "production"),
  /** Comma-separated addresses of accounts that may open the visitor statistics. */
  ADMIN_EMAILS: v.optional(
    v.pipe(
      v.string(),
      v.transform((value) =>
        value
          .split(",")
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
      v.array(emailAddressSchema),
    ),
    "",
  ),
  SESSION_COOKIE_NAME: v.optional(
    v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]+$/u)),
    "droch_session",
  ),
});

export function readConfiguration(environment: Record<string, string | undefined>) {
  // Select from the running container, after Coolify has generated preview URLs.
  // Saved APP_ORIGIN aliases can already have expanded to the production URL.
  const parsed = v.safeParse(configurationSchema, {
    ...environment,
    APP_ORIGIN: environment.SERVICE_URL_APPLICATION || environment.APP_ORIGIN,
  });

  if (!parsed.success) {
    // Report field names, never values containing credentials.
    const originHint = parsed.issues.some((issue) => issue.path?.[0]?.key === "APP_ORIGIN")
      ? ". APP_ORIGIN must be an HTTP(S) origin, for example https://apps.example.com, without a path, trailing slash, or credentials. In Coolify, check SERVICE_URL_APPLICATION as well"
      : "";

    throw new Error(
      `Invalid configuration: ${parsed.issues.map((issue) => v.getDotPath(issue) ?? "").join(", ")}${originHint}`,
    );
  }

  return parsed.output;
}

export function accountPolicy(configuration: ReturnType<typeof readConfiguration>) {
  const local = ["localhost", "127.0.0.1"].includes(new URL(configuration.APP_ORIGIN).hostname);
  const localMode = configuration.AUTH_MODE === "local" || (local && !configuration.MAILTRAP_TOKEN);
  const sendMail = !localMode && Boolean(configuration.MAILTRAP_TOKEN);
  const testMode = localMode || configuration.AUTH_MODE === "test";

  return {
    testMode,
    sendMail,
    ready: (testMode || sendMail) && (!sendMail || Boolean(configuration.MAIL_FROM)),
  };
}
