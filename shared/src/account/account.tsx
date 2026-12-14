import { createMemo, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { User } from "../contracts/auth/index.ts";
import { init, update, type Message, type Model, type Transition } from "./model.ts";
import { execute } from "./commands.ts";
import { onSignOutElsewhere } from "./sign-out.ts";
import { errorMessage } from "../validation/index.ts";
import { PrivacyLink } from "../settings/index.tsx";

export type AccountControls = {
  /** Resolves true once signed out; false when the server could not sign out. */
  signOut: () => Promise<boolean>;
  /** Report a rejected session (HTTP 401) without another request, optionally explaining why. */
  expire: (message?: string) => void;
  /** Re-check an offline session when the connection returns. */
  retry: () => void;
  offline: () => boolean;
};

export type AccountTexts = {
  heading: string;
  intro: string;
  /** Heading of the last step, after the code, when a new account picks its name. */
  nameHeading: string;
  nameNote: string;
};

const defaultTexts: AccountTexts = {
  heading: "Sign in",
  intro: "Sign in with a code. No passwords.",
  nameHeading: "Choose a display name",
  nameNote: "Used across apps.",
};

const signedOutElsewhere =
  "You signed out in another app. Sign in again; changes saved on this device are kept.";

const errorText = (error: unknown) => errorMessage(error, "Could not complete this request");

export function Account(props: {
  children: (user: User, controls: AccountControls) => JSX.Element;
  layout: (
    user: () => User | null,
    signOut: () => Promise<void>,
    content: JSX.Element,
  ) => JSX.Element;
  texts?: Partial<AccountTexts>;
  /** Offline-capable apps restore and persist the last known user on this device. */
  cachedUser?: () => User | null;
  rememberUser?: (user: User | null) => void;
}) {
  let current: Model = init().model;
  const [model, setModel] = createSignal(current);
  const controller = new AbortController();

  function dispatch(event: Message): Promise<void> {
    if (controller.signal.aborted) return Promise.resolve();

    return apply(update(current, event));
  }

  async function apply(transition: Transition): Promise<void> {
    const before = current.cachedUser;
    // Keep transition ordering synchronous even when Solid batches rendering.
    current = transition.model;
    setModel(current);

    if (before !== current.cachedUser && current.screen.kind !== "loading")
      props.rememberUser?.(current.cachedUser);

    for (const command of transition.commands) {
      try {
        await dispatch(await execute(command, controller.signal));
      } catch (error) {
        void dispatch({ kind: "failed", id: command.id, error: errorText(error) });
      }
    }
  }

  const screen = () => model().screen;

  const user = createMemo(
    () => {
      const value = screen();

      return value.kind === "signed-in" ? value.user : null;
    },
    { equals: (a, b) => a?.id === b?.id && a?.name === b?.name },
  );

  const email = () => {
    const value = screen();

    return value.kind === "email" || value.kind === "code" || value.kind === "name"
      ? value.email
      : "";
  };

  const sent = () => screen().kind === "code" || screen().kind === "name";
  const naming = () => screen().kind === "name";

  const instructions = () => {
    const value = screen();

    return value.kind === "code" ? value.instructions : { codeLength: 6, message: "" };
  };

  const text = (key: keyof AccountTexts) => props.texts?.[key] ?? defaultTexts[key];
  const busy = () => model().pending !== null;
  const error = () => model().error;

  const signOut = async () => {
    await dispatch({ kind: "sign-out" });

    return current.screen.kind !== "signed-in";
  };

  const controls: AccountControls = {
    signOut,
    expire: (message) =>
      void dispatch(
        message ? { kind: "session-expired", error: message } : { kind: "session-expired" },
      ),
    retry: () => void dispatch({ kind: "retry-session" }),
    offline: () => {
      const value = screen();

      return value.kind === "signed-in" && value.offline;
    },
  };

  onSettled(() => {
    const cachedUser = props.cachedUser;
    void apply(init(cachedUser?.() ?? null));

    // An app that keeps a user offline drops it when another app on this origin signs out.
    const stopListening = cachedUser
      ? onSignOutElsewhere(window, () => controls.expire(signedOutElsewhere))
      : () => {};

    return () => {
      controller.abort();
      stopListening();
    };
  });

  const content = (
    <Show when={screen().kind !== "loading"} fallback={<p>Loading your account…</p>}>
      <Show
        when={user()}
        keyed
        fallback={
          <section aria-label="Sign in">
            <h2>{naming() ? text("nameHeading") : text("heading")}</h2>
            <Show when={!naming()}>
              <p>{text("intro")}</p>
            </Show>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);

                const field = (key: string, fallback: string) => {
                  const value = form.get(key);

                  return typeof value === "string" ? value : fallback;
                };

                void dispatch({
                  kind: "submit",
                  email: field("email", email()),
                  code: field("code", ""),
                  name: field("name", ""),
                });
              }}
            >
              <label for="email">Email address</label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autocomplete="email"
                value={email()}
                readonly={sent()}
              />
              <Show when={screen().kind === "code"}>
                <p>{instructions().message}</p>
                <label for="code">Sign-in code</label>
                <input
                  id="code"
                  name="code"
                  inputmode="numeric"
                  pattern={`[0-9]{${instructions().codeLength}}`}
                  maxlength={instructions().codeLength}
                  autocomplete="one-time-code"
                  required
                />
              </Show>
              <Show when={naming()}>
                <label for="account-name">Account display name</label>
                <input
                  id="account-name"
                  name="name"
                  maxlength={32}
                  autocomplete="nickname"
                  required
                />
                <small class="account-note">{text("nameNote")}</small>
              </Show>
              <div class="account-actions">
                <button disabled={busy()}>
                  {busy()
                    ? "Please wait…"
                    : naming()
                      ? "Save name"
                      : sent()
                        ? "Sign in"
                        : "Send sign-in code"}
                </button>
                <Show when={sent()}>
                  <Show when={!naming()}>
                    <button
                      type="button"
                      class="secondary"
                      disabled={busy()}
                      onClick={() => void dispatch({ kind: "resend" })}
                    >
                      Request another code
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="secondary"
                    disabled={busy()}
                    onClick={() => void dispatch({ kind: "change-email" })}
                  >
                    Change email
                  </button>
                </Show>
              </div>
            </form>
            <Show when={error()}>
              <p role="alert">{error()}</p>
            </Show>
            <small>
              <PrivacyLink />
            </small>
          </section>
        }
      >
        {(person) => (
          <>
            <Show when={error()}>
              <p role="alert">{error()}</p>
            </Show>
            {props.children(person, controls)}
          </>
        )}
      </Show>
    </Show>
  );

  // The layout's sign-out button has no use for the result.
  const signOutFromLayout = async () => {
    await signOut();
  };

  return props.layout(user, signOutFromLayout, content);
}
