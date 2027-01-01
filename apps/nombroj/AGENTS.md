# Nombroj contributor and agent instructions

The [root instructions](../../AGENTS.md) also apply. Read these for changes to
`apps/nombroj/`, `server/src/analytics/`, `migrations/analytics/` or
`e2e/nombroj.spec.ts`.

## Product rules

- `/nombroj/` shows visitor statistics for every listed app and the app list. The app
  list shows its entry only while an account with access is signed in. Only accounts in `ADMIN_EMAILS` may see the data;
  on test stages the `nombroj.owner` scenario accounts may as well.
- "Apps" (`/nombroj/`) is a table: visitors today, average visitors per day over 7 and
  30 days, signed-in share and accounts. A row opens a daily chart, top paths, referrer
  domains and mobile versus desktop. Phones hide the small charts and the 7-day column.
- Visitors are unique per app and day. Show longer periods as an average per day, never
  as a sum: a sum reads like a number of people, and returning visitors are not
  recognized. Averages start with the app's first counted day.
- "Signed in" divides signed-in accounts per day by visitors per day. Leave out apps
  without sign-in, also in the row for all apps.
- "Accounts" have data in the app or used it since counting started, so active accounts
  are always part of it. Active means used within 30 days.
- "Across apps" (`/nombroj/across/`) shows how many apps accounts use and which ones
  together. App colors appear only in its circle; everything else uses the two theme
  colors. A highlighted app's ribbons take the color of the app at their other end.
- "Objections" (`/nombroj/objections/`) leaves an account out of the account statistics,
  or counts it again, by typing its email address. Who objected is never listed.

## Privacy rules

These keep the statistics free of consent requirements. Changing them requires
updating the privacy page (`server/src/privacy/index.ts`) and the owner's agreement.

- Count on the server only. No client script, cookie, local storage or fingerprinting.
- Store no IP address or user agent. They only feed the daily salted hash; salts
  and hashes are deleted once the day is over (Europe/Berlin).
- Keep only daily counters: views, visitors, normalized paths without query strings
  or record IDs, referrer domains and the device class.
- Do not count browsers that send `Sec-GPC: 1` or `DNT: 1`, automated clients,
  non-document requests or Nombroj itself.
- Link accounts to apps only through the `usage` table: user ID, app and last day.
  The server returns totals only; never show single accounts or email addresses. Do
  not store what an account did, and keep visits unlinked from accounts.
  Deleting an account must delete its `usage` and `objections` rows once account
  deletion exists.
- An account that objects loses its `usage` rows and is not noted again. Keep only its
  user ID in `objections` and leave it out of every account total. Past daily counters
  name no account and stay.

## Implementation

- The data lives in the backend's `server/src/analytics/`; this app only reads it.
- `visit.ts`: pure rules deciding what a page load contributes.
- `store.ts`: salts, today's hashes, counters and account use; each record is one transaction.
- The recorders never throw into requests and wait for migrations.
- `main.ts` wraps the session lookup of every app, so a read counts as use. A new
  listed app with server routes must provide `accountIds`; the registry type checks it.
- `src/client/combinations.ts`: pure geometry, order and colors of the circle.
- Browser tests use an ordinary user agent, because headless browsers are not counted.
