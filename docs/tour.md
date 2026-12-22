# A tour of the app

How Haki looks on a phone, in Romanian, with an invented user's data. The app
is in English too.

**Pictures of:** 22 December 2026, the redesigned screens; prod gets them with
the next promotion.

| Today | Food search |
| --- | --- |
| <img src="tour/today.png" width="300" alt="Today"> | <img src="tour/search.png" width="300" alt="Food search"> |
| Calories left, macros and the day's meals. Recent foods are one tap away. | Your own foods first, then Haki's catalog, in Romanian or English. |

| Foods | Workouts |
| --- | --- |
| <img src="tour/foods.png" width="300" alt="Foods"> | <img src="tour/workouts.png" width="300" alt="Workouts"> |
| Your foods and favorites, typed by hand or taken from the catalog. | What you trained, newest first. |

| A workout | A program |
| --- | --- |
| <img src="tour/workout.png" width="300" alt="A workout"> | <img src="tour/program.png" width="300" alt="A program"> |
| Exercises with sets, reps and weights. | Training days planned ahead; a workout starts from one of them. |

| Profile | Login |
| --- | --- |
| <img src="tour/profile.png" width="300" alt="Profile"> | <img src="tour/login.png" width="300" alt="Login"> |
| Daily target, preferences, consent, data export and account deletion. |  |

The pictures come from the end-to-end test setup, which has body weight and the
password reset switched on. In prod both are still off, so "Ai uitat parola?" on
the login screen and the health data consent in Profile do not show there.

To take them again after the screens change (it needs Docker and `npm ci` in
`frontend/`), run `frontend/scripts/tour.sh`, look at the pictures and change
the date and version above.
