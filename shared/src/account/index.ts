// Browser-safe shared email-code sign-in flow used by app clients.
export { Account, type AccountControls, type AccountTexts } from "./account.tsx";

export {
  init,
  update,
  expiredMessage,
  type Command,
  type Instructions,
  type Message,
  type Model,
  type Screen,
  type Transition,
} from "./model.ts";

export { execute, AccountRequestError } from "./commands.ts";

export { announceSignOut, lastSignOut, onSignOutElsewhere, signOutKey } from "./sign-out.ts";
