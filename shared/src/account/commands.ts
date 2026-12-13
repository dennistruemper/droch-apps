import * as v from "valibot";
import { sessionSchema, codeInstructionsSchema } from "../contracts/auth/index.ts";
import type { Command, Message } from "./model.ts";
import { announceSignOut } from "./sign-out.ts";

export class AccountRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request(path: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    signal,
  }).catch(() => {
    throw new AccountRequestError(
      "Cannot reach the sign-in service. Check your connection and try again.",
      0,
    );
  });

  const data: unknown = await response.json().catch(() => {
    throw new AccountRequestError(
      "Could not read the response. Refresh and try again.",
      response.status,
    );
  });

  if (!response.ok)
    throw new AccountRequestError(
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "Could not complete the request",
      response.status,
    );

  return data;
}

/** All account I/O is here; responses cross the boundary through runtime schemas. */
export async function execute(command: Command, signal: AbortSignal): Promise<Message> {
  const id = command.id;

  switch (command.kind) {
    case "load-session":
      try {
        return {
          kind: "session-loaded",
          id,
          user: v.parse(sessionSchema, await request("/api/auth/session", signal)).user,
        };
      } catch (error) {
        // Unreachable or failing servers let offline-capable apps keep the last known user.
        if (
          error instanceof AccountRequestError &&
          (error.status === 0 || error.status >= 500) &&
          !signal.aborted
        )
          return { kind: "unreachable", id, error: error.message };
        throw error;
      }

    case "send-code":
      return {
        kind: "code-sent",
        id,
        instructions: v.parse(
          codeInstructionsSchema,
          await request("/api/auth/code", signal, { email: command.email }),
        ),
      };
    case "verify": {
      try {
        const { user } = v.parse(
          sessionSchema,
          await request("/api/auth/verify", signal, {
            email: command.email,
            code: command.code,
            name: command.name,
          }),
        );

        if (!user) throw new Error("Could not sign you in. Request another code and try again.");

        return { kind: "verified", id, user };
      } catch (error) {
        if (error instanceof AccountRequestError && error.status === 422)
          return { kind: "name-needed", id };
        throw error;
      }
    }

    case "sign-out":
      await request("/api/auth/logout", signal, {});
      announceSignOut();

      return { kind: "signed-out", id };
  }
}
