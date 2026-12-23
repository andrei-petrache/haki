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

## The idea: ink and steel

"The power to evolve." A printed fight poster over a machine shop: black ink,
bone paper, one crimson slash, square steel edges, heavy condensed letters.
Everything leans at the same angle.

- **One panel leads a screen; the rest are lists on lines.** No card grids, no
  rounded boxes, no glow, no gradient behind text.
- **Bone paper is the moment that matters**: the set to do now, the rank, the
  licence on the profile, the finished workout, the login poster.
- **Crimson is the main action and what is live.** The header turns crimson
  while a workout is being logged. It is never an error.
- **Amber is a problem**, with a bar at its left and words.
- **Steel is what is done or resting.**
- **Only true numbers.** A rank comes from the weeks trained, with its rule
  written beside it. No streak or badge the data does not hold.
- **Anime in the athlete, not in the wallpaper.** Our own ink figure does the
  day's first exercise. No pictures behind the content.

## Tokens

| Group | Tokens | Use |
| --- | --- | --- |
| Ground | `--ground`, `--surface`, `--raised`, `--field`, `--nav-bg` | Page, panel, chosen or resting, input, navigation |
| Lines | `--line`, `--edge` | Between things; around something to press |
| Text | `--text`, `--muted` | Everything readable on the ground is one of the two |
| Paper | `--bone`, `--ink`, `--ink-muted`, `--bone-line` | The bone panel, its text and lines; what is chosen |
| Crimson | `--accent-fill` under white, `--accent-text` as a mark or text | See above |
| Problem | `--warn` | Errors, over the target |
| Macros | `--protein`, `--carbs`, `--fat` | Always beside the name and the grams |
| Shape | `--lean`, `--gutter` | The one angle; the page's side margin |
| Type | `--font-display` (Big Shoulders Display), `--font-text` (Archivo) | Titles, actions and numerals in capitals; everything else |

Colours are plain `#rrggbb`, so `theme.test.ts` can check the contrast: 4.5:1
for text on every surface, 3:1 for the focus outline. Anything that can be
tapped is at least 44 px high on a phone.

## Where the styles are

`base.css` (elements, buttons, fields), `shell.css` (header, tabs, sub-tabs),
`home.css`, `train.css` (workouts, live session, summary, programs),
`progress.css`, `food.css`, `account.css`. The rules for a plain `button` are
in `:where()`, so a row or a tab can restyle one without a fight.

## The screens

| Screen | What leads it |
| --- | --- |
| Today | The day's workout with the athlete, then the calories left as one number |
| Workouts | The history by month; one tap to a new workout |
| Live workout | The set to do now, on paper, read from a bench away; one button that says what comes next |
| Finished workout | The weight moved, on paper; each exercise against last time |
| Nutrition | Your foods as lines with a macro bar; on a computer what is open stands beside them |
| Progress | The 3D character the logs build, muscle by muscle; then strength (the rank), the week, the weight |
| Profile | The licence: number, rank, member since; then the settings |

## Sizes

Phone first, one column, the tabs under the thumb. Up to 64 rem the same column
is only wider. From 64 rem a rail on the left and pages in two parts. Under
22 rem (320 px) the numbers and gaps shrink; nothing may scroll sideways.

## Motion

Something moves only as an answer: a press, a set ticked, food logged, a
record, a workout saved. Transform and opacity where possible, once, under a
second. The rest bar drains as long as the rest lasts. With reduced motion
nothing moves.

## Before calling a screen done

Look at it in a browser at 390 px, 320 px and on a computer, in Romanian and
in English (Romanian is longer), empty and full.
