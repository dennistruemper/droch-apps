# Vigla click dummy: combined

One static HTML file (`index.html`), no network, same example data as the six
directions. Built from Opus "Logbook" and combined with parts of the others:

| Part                                                                                                                                                        | Source                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Navigation: bottom tabs Today / Training / Manage, pushed detail screens, sync pill, sheets                                                                 | Opus Logbook            |
| Visual language: Drochsign "paper" (light) and "ink" (dark)                                                                                                 | Opus Logbook            |
| Home goal table: Sep / Oct / Nov, Δ since previous test, target, target date                                                                                | Opus Ledger             |
| Home training distribution (last 28 days, weighted sets)                                                                                                    | Opus Ledger             |
| Test day inputs: large 0/1/2 rubric buttons with no/partly/yes, stopwatch ring filling towards the target, big "+1 rep" tap counter, lower/upper-body label | Opus Cycle              |
| Goal chart with the time axis running to the target date, revision break, retired incline variant                                                           | Opus Logbook            |
| Week strip in Training (tap a day to see its session or the test day)                                                                                       | Astra Practice Calendar |

Not taken: Astra Register's editorial styling (it would need its own theme),
Ledger's monospace look and drawer, Cycle's hub-and-sheets navigation.

Verified in headless Chromium at 390 px and 320 px, light and dark: every screen,
all seven test steps (rubric, stopwatch, tap counter, skip with reason), summary,
week strip, distribution, session log, goal and exercise sheets, offline toggle.
No horizontal overflow, no JS errors, no network requests.
