// Must stay the first import; see the module.
import "@repo/shared/zod-jitless";
import { Dynamic, render } from "@solidjs/web";
import { Show } from "solid-js";
import { AppAppearance } from "@repo/shared/settings";
import { Account } from "@repo/shared/account";
import type { User } from "@repo/shared/contracts/auth";
import { appDefinition } from "../contracts/index.ts";
import { ViglaApp } from "./app.tsx";
import { readLastUser, writeLastUser } from "./last-user.ts";
import "@repo/shared/styles";
import "./vigla.css";

const storage = () => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

const cachedUser = () => {
  const local = storage();

  return local ? readLastUser(local) : null;
};

const rememberUser = (user: User | null) => {
  const local = storage();

  if (local) writeLastUser(local, user, Date.now());
};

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
