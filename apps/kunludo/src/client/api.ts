import * as v from "valibot";
import { errorMessage } from "@repo/shared/validation";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function request(path: string, signal: AbortSignal, body?: unknown) {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    signal,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = v.safeParse(v.object({ error: v.string() }), data);
    throw new ApiError(
      parsed.success ? parsed.output.error : "Anfrage fehlgeschlagen. Bitte erneut versuchen.",
      response.status,
    );
  }

  return data;
}

export const errorText = (e: unknown) => errorMessage(e, "Anfrage fehlgeschlagen.");
