# UX audit of Haki

Done on 21 December 2026 by haki-ux, on `main` at `9abd032` (the code
staging runs), in a throwaway local stack (`docker compose -p haki-audit`,
in-memory database, catalog imported, body weight and password reset on),
with a fresh test account. Never on prod, never on the dev database.

Checked with Playwright (Chromium) at 390 × 844 (a phone) and 1280 × 860
(a desktop), in English and Romanian. Haki has one theme, dark (design
direction A), so there is no light mode to check. Every screen: login,
signup, Today (search, chips, meals, copy, quick kcal, week card, weight
card and consent), the week view, Your foods, Workouts (list, editor,
detail), Programs (list, editor), Profile; offline and server-down states.

Measured, not eyeballed: touch targets from `getBoundingClientRect`, text
contrast from computed colours against the nearest opaque background
(WCAG 2.2), horizontal overflow, keyboard focus order and outline.

Severity: **S1** loses data or blocks a core task; **S2** slows a core
task every day or confuses most new users; **S3** friction or a
recoverable mistake; **S4** polish.

## What already works well

- Contrast: 0 text elements under WCAG AA on any screen, both languages
  (the tokens are also pinned by `theme.test.ts`).
- No horizontal scroll at 390 px in English or Romanian.
- Keyboard: every control is reachable with Tab in visual order, with a
  2 px focus outline.
- Logging a repeat food is one tap (the recent chip with its last
  quantity), with Undo.
- Offline food logging: the entry waits on the device with a clear note,
  and is sent once when back online.
- Romanian is complete, numbers and dates included; catalog foods show
  their Romanian name.

## Taps per task (measured on the stack)

| Task | Taps | Notes |
| --- | --- | --- |
| Log a food logged before | 1 | Recent chip on Today |
| Log a new food from the catalog | 4 + typing | Search, type, pick, change grams, Add (100 g by default) |
| Change the grams of a logged food | 6+ | Not possible: delete, then search and log again |
| Log one set, same numbers as last time | 5 + typing | Tap weight, type, tap reps, type, tick; last time is shown but not filled in |
| Next set of the same exercise | 6 + typing | "+ Add set" gives an empty row |
| Start a workout until the first set | 4 | Workouts, New workout, exercise select (2) |
| Log the day's weight | 2 + typing | Scroll to the card under the meals, type, Save |

## Problems by severity

### S1: loses data

1. **A workout in progress is lost when the user leaves the editor.**
   Switching tab (for example to Today, to log a shake between sets),
   reloading, or the phone's browser discarding the tab in the background
   throws away every set typed since "New workout", with no warning. The
   editor keeps its state in memory only (`WorkoutEditor.tsx`), and the
   tab is React state, not the URL, so a reload always opens Today.
   Reproduced: new workout, exercise, 60 kg × 8, tab Today, tab Workouts:
   "No workouts yet". Gym apps keep the session as a draft until it is
   finished; users name lost workouts among their worst experiences.
2. **Workouts cannot be logged offline, and say the server is down.**
   Food has an offline queue; the Workouts tab offline shows "The server
   does not respond" ("Serverul nu răspunde") and the editor cannot load
   the exercises. The gym is where the connection is worst (plan.md,
   decision on the PWA).

### S2: slows a core task every day

3. **Last time's numbers are shown but not used.** The second session of
   an exercise shows "Last time: 8 × 60 kg, 7 × 60 kg, 6 × 60 kg", but
   opens with one empty row; the tick on an empty row marks it done with
   no numbers; "+ Add set" adds an empty row instead of repeating the set
   above. Every leading gym logger fills the row and logs a set in one
   tap (see `competitors.md`).
4. **The set row on a phone has no visible labels and reads backwards.**
   At 390 px the column heads are hidden and each label is visually
   hidden, so a row is two unlabelled boxes: reps on the first line, the
   weight under it (people say "60 by 8", weight first). The weight's
   − / + buttons and the remove × are 30 × 28 px, small for a sweaty hand.
   ![Set rows at 390 px](img/audit-set-row-390.png)
5. **No first-run setup.** A new account lands on Today with "0 kcal
   eaten", no target and no "left", and a long consent text under the
   meals. The target is set in Profile, behind a 32 px link. The WIP
   branch `feat/onboarding` addresses this.
   ![First run at 390 px](img/audit-first-run-390.png)
6. **Choosing an exercise starts from a native select.** A new user's
   first block shows "New exercise…" with an empty name field; the
   catalog (88 exercises) is a secondary link under it. Search should be
   the first thing, as on Today.

### S3: friction

7. **A logged food cannot be edited**, only deleted and logged again.
8. **Grams only.** Every food opens at 100 g; no "1 egg", "1 slice" or
   "1 cup". ![Picking a food](img/audit-food-pick-390.png)
9. **Search ranks by alphabet, not by match.** "egg" lists "Eggplant,
   raw" before "Egg, whole". An exact or starting match should come first
   (backend ordering).
10. **Touch targets under 44 px** (both languages): text inputs 40 px,
    primary buttons 42 px ("Log in", "New workout", "Save"), the rest
    presets and selects 37 px, link buttons 32 px ("Copy…", "Not now",
    "+ Add set", "Cancel", every Profile action), a logged entry's × 35 ×
    28 px.
11. **The page jumps after logging a food**: the totals scroll out of
    view, so the user does not see what changed.
12. **The week card on Today goes stale**: after logging, it still shows
    the old daily average until the page is reloaded.
13. **No addresses for screens**: reload always opens Today, the
    browser's back button leaves the app, and a tab cannot be linked or
    reopened (root cause of part of item 1).
14. **No end of a workout**: Save shows the sets, with no duration,
    volume or records of the session.
15. **Programs start from a blank form**: no ready plan (full body,
    push/pull/legs, upper/lower) to start from.

### S4: polish

16. Decimals vary: "227.3 kcal" and "190,4 kcal" next to whole numbers.
17. Every Today load without consent asks `GET /targets/current` and gets
    a 403 (console error, a wasted request).
18. Login: a first visit greets with "Welcome back"; signup is a link;
    "Forgot password?" sits outside the card; no "show password".
19. The workout note takes the first screen above the exercises.
20. The week chart's legend shows "Target" when no target is set.
21. With text in the search, the meal tabs at 390 px cut "Breakfast" to
    "Breakf…".

## What gets fixed first

Items 1 to 6 in that order of value, smallest change first where the
value is equal: 4 and 3 (one PR each, frontend only), 1 (a draft kept on
the device, frontend only), 6, 5 (finishing `feat/onboarding`), then 2
(an offline queue for workouts, which also needs idempotent workout
creation on the backend: asked of haki-lead). Items 7, 8 and 9 need
backend work and are in `ideas.md`.
