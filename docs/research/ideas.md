# Ideas for Haki, ranked

Every idea that came out of [competitors.md](competitors.md) (31 apps, 21 Dec
2026) and the [UX audit](ux-audit.md), ranked by value against effort.

Left out on purpose, because Haki already has it (checked in the code,
`docs/journal/plan.md` and `decisions.md` on main 9abd032): one search over own
foods and the catalog, one-tap recent and favourite chips with the last
quantity, copy a meal, quick add of calories, offline food logging, Romanian
dishes in the catalog, workouts with last time shown, personal record badges,
the rest timer that starts on a tick, kg or lb, weekly programs, body weight
with a smoothed trend, an adaptive target, the week dashboard with volume by
muscle, data export and account deletion, RO and EN, and the installable app.
Barcode scanning (Open Food Facts) is already planned for phase 5, with its
backend in PR #244.

## How to read it

- **Value** 1–5: how many users it helps and how often (5 = every workout or
  every day, for most users).
- **Effort** S (a day or less), M (a few days), L (a week or more).
- **Backend**: "no" means the frontend alone, with the endpoints on main.
  "yes" means a backend change that haki-lead has to agree to first; it says
  what.
- **Source**: the apps where the pattern was seen. Patterns only; nothing is
  copied.
- **Audit**: the problem number in ux-audit.md it fixes, if any.
- Ideas that touch Andrei's items (pricing, paid services, new data sources
  or licences, health claims, a large design change) say so and wait for him.

## Ranking

| # | Idea | Value | Effort | Backend | Source | Audit |
|---|---|---|---|---|---|---|
| 1 | Set rows filled from last time; the tick confirms; "Add set" copies the set above | 5 | S | no | Hevy, Strong, JEFIT, Setgraph, Alpha, Ladder | 3 |
| 2 | Workout in progress kept on the device until saved or discarded | 5 | S–M | no | complaints at Gymshark, NTC, MyFitnessPal | 1 |
| 3 | Next program day on Today and Workouts, started in one tap | 4 | S | no | Boostcamp, Fitbod, StrongLifts, RP | – |
| 4 | Workout summary at the end: time, sets, volume, records, against last time | 3 | S | no | Hevy, Boostcamp, Strong | 14 |
| 5 | Tap budgets as tests: e2e tests that fail when a core task needs more taps | 3 | S | no | MacroFactor speed index | – |
| 6 | Search ranks exact and starting matches first | 4 | S | yes: ranking (haki-lead building it) | Lifesum complaint | 9 |
| 7 | Change the amount or meal of a logged food | 4 | S | yes: `PUT /entries/{id}` | every diary app; Lifesum complaint | 7 |
| 8 | Weekly training goal (1–7 sessions) with a streak of weeks and a pause | 4 | M | optional | Strava, FatSecret, Nike, Oura, Foodvisor | – |
| 9 | Starter programs (full body 3 days, upper/lower 4 days, push/pull/legs) written by us | 4 | M | no | Boostcamp, Liftosaur, StrongLifts | 15 |
| 10 | Progression hint with its reason: "all sets at 10 reps → try 62.5 kg" | 4 | M | no | Alpha, StrongLifts, Liftosaur; Fitbod warning | – |
| 11 | Portions: 1 egg, 1 slice, 1 cup, beside grams | 5 | M–L | yes: portions per food; source licence check | Garmin and Eat & Track complaints, every diary | 8 |
| 12 | Rest timer alert when the app is in the background | 3 | S–M | no | StrongLifts, Alpha, Setgraph | – |
| 13 | Warm-up sets worked out from the working weight, outside volume | 3 | S–M | no (yes if saved) | Strong, StrongLifts, Caliber | – |
| 14 | Plate calculator from the weight field | 2 | S | no | Strong, Hevy, Boostcamp | – |
| 15 | Saved meals: several foods logged in one tap | 4 | M–L | yes: saved meal model | MyFitnessPal, Eat & Track, MyNetDiary | – |
| 16 | Foods that log themselves (daily coffee), or "log on the next N days" | 3 | M | yes | Cronometer, Carb Manager, MyFitnessPal | – |
| 17 | Chips ordered by time of day (breakfast foods in the morning) | 3 | S–M | small: meal per recent food | MacroFactor, MyNetDiary | – |
| 18 | Different calorie targets on training and rest days | 3 | M | yes | Cronometer, Lose It!, MyFitnessPal | – |
| 19 | Weekly check-in: the adaptive target proposes, the user accepts | 3 | M | yes | MacroFactor, MyNetDiary | – |
| 20 | One URL per screen: the back button and links work | 3 | M | no | web basics | 13 |
| 21 | Year recap, free, ending with one focus for next year | 3 | M | yes: yearly totals | Oura, Strava, Liftosaur, WHOOP | – |
| 22 | CSV export of a date range | 2 | S–M | yes | WHOOP, Strava, Alpha | – |
| 23 | Effort per set (reps in reserve) | 2 | S–M | yes: expand-only column | Hevy, MacroFactor, Boostcamp | – |
| 24 | Swap an exercise "just today" or "from now on" | 2 | M | no | Boostcamp | – |
| 25 | One-tap feedback after an exercise (effort, joints) that steers the next week | 2 | M | yes | RP Hypertrophy | – |
| 26 | Try without an account: a local demo of Today and a workout | 3 | L | yes: guest data, merge on signup | Cronometer, Alpha, Liftosaur, Cal AI | 5 |
| 27 | Habit journal and what it seems to do to training and weight | 3 | L | yes; **health claims: Andrei** | WHOOP | – |
| 28 | "Done for today" that closes the day | 2 | S | optional | Carb Manager | – |
| 29 | Share with a coach or nutritionist (read-only link) | 2 | L | yes; **new service and privacy: Andrei** | Eat & Track, FatSecret | – |

## The ideas

### 1. Set rows filled from last time

- **Problem:** Haki shows last time's weight and reps beside each row, then
  makes you type the same numbers again. A tick on an empty row marks it done
  with nothing in it. "Add set" adds an empty row.
- **Value:** the most frequent action in the app goes from 5+ taps and typing
  to 1 tap.
- **How:** a new row takes last time's numbers for the same set index (or the
  set above, when last time had fewer sets). The numbers show in the muted
  colour until confirmed or changed, so the user sees they are a suggestion.
  The tick on a filled row confirms it. "Add set" copies the row above.
- **Backend:** no. `GET /exercises/{id}/last` already returns last time.

### 2. Workout in progress kept on the device

- **Problem:** an unsaved workout lives only in memory: a tab switch, a reload
  or the phone discarding the background tab loses it. Reproduced in the
  audit.
- **Value:** no lost workouts; trust. Losing data after updates is a top
  complaint at Gymshark, NTC and MyFitnessPal.
- **How:** save the editor's state to `localStorage` per user on every change;
  on return offer "Continue the workout from 18:42" or "Discard". Cleared on
  save, discard and logout.
- **Backend:** no. Saving workouts offline (audit problem 2) is a separate
  step: it needs idempotent workout creation, like meal entries have.

### 3. Next program day, one tap away

- **Problem:** to train from a program you open Programs, find the program,
  find today's day and start it: about 4 taps.
- **Value:** a gym-first home; Boostcamp, Fitbod and StrongLifts all open on
  today's workout.
- **How:** a card on Today and at the top of Workouts: "Today: Upper A, 5
  exercises, Start". It picks the program day for today's weekday, or the next
  one after the last workout done from that program.
- **Backend:** no; `POST /programs/{id}/days/{day}/workouts` exists.

### 4. Summary at the end of a workout

- **Problem:** saving a workout just shows its detail page; nothing says how
  it went.
- **Value:** a small reward after each session; shows progress in numbers.
- **How:** after save: duration, sets, volume against the last time the same
  exercises were done, and new records.
- **Backend:** no for the first version (the editor knows the numbers and last
  time).

### 5. Tap budgets as tests

- **Problem:** nothing stops a later change from adding taps to the core
  tasks; MyFitnessPal's 2026 redesign did exactly that.
- **Value:** protects the "fast logging" promise for good.
- **How:** e2e tests that count the clicks for: repeat a food (1), log a new
  catalog food, confirm a set like last time, start the next program day, log
  weight. They fail when the count goes up.
- **Backend:** no.

### 6. Better search: exact matches first

- **Problem:** "egg" lists Eggplant before Egg.
- **Value:** fewer scrolls and fewer wrong picks on the second most common
  action.
- **How:** rank exact name, then name starting with the query, then the rest,
  inside each group (own foods, then the catalog). Own foods already start at
  the amount last eaten (`last_logged`), so only the ranking is new.
- **Backend:** yes, ranking in `food_search.py`; agreed with haki-lead on
  21 Dec, who is building it.

### 7. Change a logged food

- **Problem:** a wrong amount means delete and log again.
- **Value:** everyday correction, expected by every diary user.
- **How:** tap the entry, change grams or meal, save.
- **Backend:** yes: `PUT /entries/{id}` with `grams` and `meal_type`, through
  the existing ownership helper (404 for another user's entry); agreed with
  haki-lead on 21 Dec, who is building it.

### 8. Weekly goal and streak of weeks

- **Problem:** nothing rewards coming back; daily streaks punish people who
  train 3 times a week.
- **Value:** retention without guilt.
- **How:** pick a goal of 1–7 workouts a week (or days with food logged); the
  streak counts weeks that met it. A pause (holiday, illness) freezes it. No
  red states.
- **Backend:** optional. It can be worked out from the workout list; a goal
  saved on the account needs one setting.

### 9. Starter programs

- **Problem:** a new user faces a blank program form.
- **Value:** a first week with no planning.
- **How:** three generic templates written by us (full body 3 days, upper/lower
  4 days, push/pull/legs) with exercises from our catalog; one tap copies one
  into the user's programs, then it is theirs to edit. No named or published
  programs, no copied texts.
- **Backend:** no; `createProgram` exists.

### 10. Progression hint with its reason

- **Problem:** the user has to work out what to lift next.
- **Value:** progress without thinking; a reason builds trust (Fitbod's
  unexplained numbers are its top complaint).
- **How:** double progression with a rep range: when every set reached the top
  of the range last time, suggest the next weight step; otherwise the same
  weight and one more rep. Shown as a hint with its reason, one tap to take
  it. Step size per exercise (2.5 kg, 2 kg on dumbbells).
- **Backend:** no for the first version; rep ranges in programs later.

### 11. Portions

- **Problem:** "1 egg" or "a slice of bread" has to be turned into grams.
- **Value:** high: every new food.
- **How:** a list of portions per food beside grams; the last one used is
  remembered.
- **Backend:** yes: portion data per catalog and own food. Whether the
  catalog's sources may be used for this is a **licence question for Andrei**.

### 12. Rest timer alert in the background

- **Problem:** the timer only vibrates while Haki is on screen.
- **How:** a notification when rest ends, through the service worker, after
  explaining why before the browser asks for permission.
- **Backend:** no.

### 13–14. Warm-up sets and plate calculator

- Warm-up ramp (bar, then about 40 %, 60 %, 80 %) worked out from the working
  weight, shown above the working sets and kept out of volume. A plate
  calculator that shows the plates per side for the weight typed. Both
  frontend only.

### 15–19. Food habits and targets

- **Saved meals** (15): name a group of foods, log it in one tap. Backend:
  a saved meal model.
- **Foods that log themselves** (16): a daily item, or "log on the next N
  days". Backend: yes.
- **Chips by time of day** (17): order recent foods by the meal they are
  usually eaten at. Backend: small.
- **Training and rest day targets** (18) and a **weekly check-in** (19) that
  proposes the adaptive target for the user to accept: both need backend
  changes and touch how the target is computed; agree with haki-lead.

### 20–29. Later

- **One URL per screen** (20): the browser's back button leaves the app today.
- **Year recap** (21): free, as a story, ending with one focus for next year;
  next December.
- **CSV export** (22), **effort per set** (23), **swap today or always**
  (24), **feedback after an exercise** (25).
- **Try without an account** (26): large; worth it only if signup turns out to
  be where people leave.
- **Habit journal** (27): whatever it shows about training or weight is close
  to a health claim: **Andrei decides**.
- **Done for today** (28), **coach sharing** (29, a new service and a privacy
  question for Andrei).

## Build order

Audit fixes and ideas share the work, smallest first:

1. Set row: labels, weight before reps, 44 px targets (audit 4).
2. Set rows filled from last time, tick confirms, "Add set" copies (idea 1,
   audit 3).
3. Workout in progress kept on the device (idea 2, audit 1).
4. Exercise search first instead of the select (audit 6).
5. Finish the first-run setup from `feat/onboarding` (audit 5).
6. Next program day on Today (idea 3).
7. Workout summary (idea 4).
8. Tap budgets as tests (idea 5), growing with each change.
9. Search ranking (idea 6) and editing an entry (idea 7), once haki-lead's
   backend changes are merged.
10. Finish barcode from `feat/barcode-ui`, behind its flag, once PR #244 is
    merged.
