# Design

What Haki looks like and why, for anyone who changes a screen. The values live
in `frontend/src/index.css` (tokens) and the shapes in `frontend/src/look.css`;
this page says how to use them. Decided on 22 December 2026, when the whole
interface was redone.

## What was there (audit, 22 December 2026)

React and TypeScript, one page per tab (Today, Foods, Workouts, Programs,
Profile), no router and no component library: plain CSS in `App.css` (layout)
and `look.css` (appearance) over tokens. Logic is already apart from what is
drawn (`progress.ts`, `nextDay.ts`, `week.ts` and so on), so the redesign
changes no data, API call or rule. What was wrong:

- On a computer: one narrow column in an empty black page.
- No identity: rounded grey cards with equal weight, nothing led the eye.
- Without a calorie target the main card was a lone "0"; an account with no
  program saw nothing about training.
- The weight consent put a page of text on Today.

## The idea

Strength, discipline, steady progress. Charcoal plates with a metal edge,
condensed capitals, and one crimson that means "do this" or "this far". Dark,
technical and calm: the effort is the user's, the screen does not shout.

- **Crimson is for actions, progress and records**, and for errors in words.
  Never as decoration on something that is neither.
- **Silver and steel** are for structure: edges, icons, ticks, past values.
- **Light is scarce.** One crimson glow per screen, behind what leads it.
- **Only true numbers.** No streak, rank or badge that the data does not hold.
- **Anime in the drawing, not in the decoration**: speed lines and an aura on
  the drawn athlete (stronger with each repetition) and
  when something was achieved. Original work only.

## Tokens

| Group | Tokens | Use |
| --- | --- | --- |
| Ground | `--ground`, `--surface`, `--raised`, `--selected`, `--field`, `--nav-bg` | Page, plate, tile on a plate, chosen, input, navigation |
| Metal | `--line`, `--edge`, `--steel`, `--silver`, `--sheen` | Outline, its lit top edge, marks and hover, icons, the light on a plate |
| Text | `--text`, `--muted` | Everything readable is one of the two |
| Crimson | `--accent-fill` under white, `--accent-text` as text, `--crimson-rgb` as light | See above |
| Macros | `--protein`, `--carbs`, `--fat` | Always beside the name and the grams |
| Shape | `--radius-card` 6, `--radius-field` 4, `--radius-cell` 3, `--cut` 7 px | Small radii; the cut corner only on a main action |
| Type | `--font-num` (Saira Condensed), `--font-text` (Inter), `--size-title`, `--size-subtitle` | Titles, actions and numbers; everything else |

Colours are plain `#rrggbb`, so `theme.test.ts` can check the contrast: 4.5:1
for text on every surface, 3:1 for the focus outline.

Spacing follows quarter rems: 0.25 inside a control, 0.5 between controls, 0.75
to 1 inside a plate, 1 (phone) or 1.25 (desktop) between plates. Everything
that can be tapped is at least 44 px high on a phone.

## Parts

- **Plate** (`.card`): the only container. The one that leads a screen gets a
  crimson notch on its top edge (`.hero`, `.next-day`).
- **Main action** (`button`): crimson with a cut corner, one per plate.
  `.secondary` is a steel-edged plate, `.link` is words, `.icon` a square.
- **Overline** (`.overline`): small spaced capitals that name what follows.
- **Number** (`.kcal`, `.big`): condensed, with figures of equal width.
- **Gauge** (`.ring`): ticks for what is left, a crimson band for what is done.
- **Tile** (`.sets li`, `.summary-stats`): a record is lit from its left edge.

## Each screen size has its own layout

| Width | Navigation | Page |
| --- | --- | --- |
| up to 480 px | Bar across the bottom, the thumb's reach | One column |
| 480 to 768 px | Row on top | One column |
| 768 to 1024 px | Narrow rail on the left, icon over name | One column |
| from 1024 px | Wide rail with names | Today in two: food, then training and the week. Foods in two: the list, and beside it what is open. Profile in two: you and your target, then the settings. The login form and a new account's first steps in a narrow column, a lifter beside it |

A window under 34 rems high keeps the row on top: the rail would not fit.

A workout being logged has no card around it: each exercise is a plate. The
title, Save and one step per exercise (its bar fills with the ticked sets)
stick to the top, under the rest clock while it runs. On a phone a set is
typed and ticked on one line; last time sits under it. The clock is not at
the bottom, where it would cover the next set's tick.

Progress (opened from Workouts) shows only what was logged: this month beside
the last, the volume of twelve weeks as columns, and per exercise its record
and the top set of each day as a line. One ink per chart, crimson only for
the value being read; a finger, a mouse or the arrow keys move it.

## Motion

Something moves only as an answer: a press, food logged (the ring fills, a
burst of lines), the target reached (an aura), a set ticked (a cut across its
row), a record (stamped in), a workout saved. Transform and opacity only, once,
under a second or so. The line over the rest clock is the one that lasts, as
long as the rest. With reduced motion nothing moves; that line then only gets
shorter, second by second.
