import { Dynamic, render } from "@solidjs/web";
import { Show } from "solid-js";
import { AppAppearance } from "@repo/shared/settings";
import { Account } from "@repo/shared/account";
import { createAppStorage } from "@repo/shared/storage";
import { userSchema, type User } from "@repo/shared/contracts/auth";
import { appDefinition } from "../contracts/index.ts";
import { ViglaApp } from "./app.tsx";
import "@repo/shared/styles";
import "./vigla.css";

const lastUserKey = "last-user";

/** The last signed-in user lets an installed app open offline. */
function cachedUser(): User | null {
  try {
    const stored = createAppStorage(appDefinition.id, localStorage).get(lastUserKey);
    const parsed = userSchema.safeParse(stored ? JSON.parse(stored) : null);

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function rememberUser(user: User | null) {
  try {
    const storage = createAppStorage(appDefinition.id, localStorage);

    if (user) storage.set(lastUserKey, JSON.stringify(user));
    else storage.remove(lastUserKey);
  } catch {
    // Without storage the app still works online.
  }
}

function Vigla() {
  return (
    <Account
      texts={{
        heading: "Sign in to Vigla",
        intro:
          "Sign in with a code. No passwords. Your log stays on this device and syncs as a backup.",
        nameNote: "Used across apps.",
      }}
      cachedUser={cachedUser}
      rememberUser={rememberUser}
      layout={(user, _signOut, content) => (
        <div class="vigla">
          <Show when={!user()}>
            <header class="top">
              <h1 class="brand">
                <strong>Vigla</strong>
              </h1>
            </header>
          </Show>
          {/* Signed-in screens render their own main landmark between the bars. */}
          <Dynamic component={user() ? "div" : "main"} class={{ "signed-out": !user() }}>
            {content}
          </Dynamic>
        </div>
      )}
    >
      {(user, controls) => <ViglaApp user={user} account={controls} />}
    </Account>
  );
}

const element = document.getElementById("app");

if (!element) throw new Error("Missing app mount element");

// The theme is in place before the first paint (see index.html); let colours animate
// only for later changes, not from the default theme on start.
requestAnimationFrame(() =>
  requestAnimationFrame(() => document.documentElement.removeAttribute("data-booting")),
);

render(
  () => (
    <AppAppearance appId={appDefinition.id} defaults={appDefinition.themes}>
      <Vigla />
    </AppAppearance>
  ),
  element,
);
