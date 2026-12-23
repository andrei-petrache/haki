# Design

What Haki looks like and why, for anyone who changes a screen. The tokens live
in `frontend/src/index.css`, the rules in `frontend/src/styles/`, one file per
part of the app. Decided on 23 December 2026, when the look was started again
from zero.

## What was wrong (audit, 23 December 2026)

The logic was sound and already apart from the drawing (`progress.ts`,
`nextDay.ts`, `week.ts`), so nothing in the data, the API or the rules had to
change. The look did:

- Every screen was a stack of equal grey cards: nothing led the eye, and the
  app could have been any dashboard.
- Crimson meant five things: action, progress, error, decoration, brand.
- Logging a set, the thing done most, was a row of small fields.
- Finishing a workout, the best moment, ended in a plain list.
- On a computer most of the page was empty.

## What other apps do (research)

Read as references only; no code was copied. Skulpt is GPL and wger AGPL, and
one project names no licence, so ideas only.

| Project | Taken as an idea | Left out |
| --- | --- | --- |
| Skulpt (GPL-3.0) | One main button that follows the state; the accent means "live now"; the set row is display and editor | A flat ending; last time not shown beside the set |
| wger (AGPL-3.0) | Energy left before energy eaten; weigh-ins as dots, the trend as a line | A session as one long form; filters before any insight |
| workout-tracker (no licence) | Last time above what you type | A tall card per set, lost on a refresh |
| OpenFit (MIT) | Starting is the first action on the home screen | Invented numbers |
| Studio Admin (MIT) | Hairlines and joined figures instead of cards | Rows of KPI cards |

## The idea: a hunter's system

"The power to evolve." A dark anime night with a blood moon, and over it the
panels of a role-playing game that show only what was really logged. Asked for
by Andrei on 23 December 2026, with pictures as direction, not to copy; it
replaced the bone paper and square steel of the day before.

- **The status leads.** Today and the character open with rank, level, XP and
  days in a row over the night scene.
- **The game goes with the training, never instead of it.** XP, rank, stats,
  quests and badges come from the log (`backend/app/hunter.py`,
  `frontend/src/rank.ts`), and the rules are written on the page. Nothing is
  given for eating less, losing weight or training without rest.
- **Dark panels, thin lines, 12 px corners**; crimson light only around what
  matters now: the mission, the set to do.
- **Crimson is the main action, progress and what is live.** Never an error.
- **Amber is a problem**, with a bar at its left and words.
- **Forged metal is what was earned**: the rank's shield and the badges.
- **Pictures sparingly**: the night scene in the status and behind the head of
  a workout, the fighter on the mission, the summit behind the best badge, the
  castle under the menu. None behind lists.
- **Today follows one picture.** Later the same day Andrei gave a finished
  dashboard and asked for exactly that; `Dashboard.tsx` and `styles/dash.css`
  build it. The illustrations in `frontend/src/art/dash/` are cut from his
  picture. What the picture shows and Haki does not store is left out or
  replaced, never invented: no notifications, no water, the weight lifted in
  place of the active time.

## Tokens

| Group | Tokens | Use |
| --- | --- | --- |
| Ground | `--ground`, `--surface`, `--raised`, `--field`, `--nav-bg` | Page, panel, chosen or resting, input, navigation |
| Lines | `--line`, `--edge` | Between things; around something to press |
| Text | `--text`, `--muted` | Everything readable on the ground is one of the two |
| Panel | `--panel`, `--panel-line`, `--radius`, `--crimson`, `--night` | In `system.css`: the panel, its line and corner, the crimson light, the scene. The former paper panels redefine `--bone` and `--ink` to dark ones there |
| Crimson | `--accent-fill` under white, `--accent-text` as a mark or text | See above |
| Problem | `--warn` | Errors, over the target |
| Kinds | `--good`, `--gold`, `--sky`, `--violet`, `--red` | In `dash.css`: done or better, earned, weight and training, weight lifted, live. Always beside a word |
| Macros | `--protein`, `--carbs`, `--fat` | Always beside the name and the grams |
| Shape | `--lean`, `--gutter` | The one angle; the page's side margin |
| Type | `--font-text` (Archivo; `--font-display` is the same) | Everything, as written, never in capitals |

Colours are plain `#rrggbb`, so `theme.test.ts` can check the contrast: 4.5:1
for text on every surface, 3:1 for the focus outline. Anything that can be
tapped is at least 44 px high on a phone.

## Where the styles are

`base.css` (elements, buttons, fields), `shell.css` (header, tabs, sub-tabs),
`home.css`, `train.css` (workouts, live session, summary, programs),
`progress.css`, `food.css`, `account.css`, and last `reading.css` (calm type),
`system.css` (the hunter's system) and `dash.css` (the dashboard, the menu,
motion, and the final values of the shared tokens). The rules for a plain `button` are
in `:where()`, so a row or a tab can restyle one without a fight.

## The screens

| Screen | What leads it |
| --- | --- |
| Today | The greeting and status over the night scene, the day's mission, four numbers with their trend; then food, quests, the progress chart. Another day shows only its food |
| Workouts | The history by month; one tap to a new workout |
| Live workout | The set to do now, in a lit panel, read from a bench away; one button that says what comes next |
| Finished workout | The weight moved and the day's XP; each exercise against last time |
| Nutrition | Your foods as lines with a macro bar; on a computer what is open stands beside them |
| Progress | The hunter's sheet: status, stats, badges and the 3D character the logs build; then strength (the rank), the week, the weight |
| Profile | The licence: number, rank, member since; then the settings |

## Sizes

Phone first, one column, the tabs under the thumb. Up to 64 rem the same column
is only wider. From 64 rem a rail on the left and pages in two parts. Under
22 rem (320 px) the numbers and gaps shrink; nothing may scroll sideways.

## Motion

Something moves as an answer: a press, a set ticked, food logged, a record, a
workout saved. On Today the charts are also drawn once as they arrive, and
embers drift over the scene. Transform and opacity where possible, once, under a
second. The rest bar drains as long as the rest lasts. With reduced motion
nothing moves.

## Before calling a screen done

Look at it in a browser at 390 px, 320 px and on a computer, in Romanian and
in English (Romanian is longer), empty and full.
