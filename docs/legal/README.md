# Legal drafts: privacy policy and terms of use

> **DRAFTS. NOT IN FORCE.** Nothing here is linked in the app or published.
> Only Andrei can approve the final texts, ideally after a lawyer reads them.
> This file was not written by a lawyer.

| File | What |
| --- | --- |
| [privacy.en.md](privacy.en.md), [privacy.ro.md](privacy.ro.md) | Privacy policy, English and Romanian, same sections |
| [terms.en.md](terms.en.md), [terms.ro.md](terms.ro.md) | Terms of use, English and Romanian, same sections |
| This file | The inventory behind them, the gaps, the open questions, the sources |

To publish: close the gaps marked **before the beta**, answer the questions,
fill in every `[BLANK]`, delete every draft note and every service that is not
live, then have both languages read once more side by side.

## 1. Inventory of personal data

Read from the code at `main` 5f351a6 (22 December 2026). Prod runs an older
version. Line numbers move: check them again before relying on them.

### Database tables about a user

All in `backend/app/models.py`. Everything except `erasures` is deleted with
the account.

| Table | Lines | What it holds |
| --- | --- | --- |
| `users` | 32-68 | e-mail (46), password hash (47), last password change (50), calorie target (53), language (55), target mode (59), goal in kg a week (63), created (66) |
| `password_reset_requests` | 71-86 | who asked and when; never the token. Rows over an hour old go at the account's next request (`password_reset.py`:76) |
| `consents` | 89-112 | purpose, version, language, hash of the text, given, withdrawn |
| `erasures` | 115-135 | account id, account creation time, kind, purpose, when. Outlives the account, no time limit; not in the export (140) |
| `body_weights` | 143-168 | day, weight |
| `tdee_estimates` | 171-215 | weekly energy estimate, slope, trend weight, goal, reasons |
| `foods` | 363-413 | name, values per 100 g, catalog link, favourite |
| `meal_entries`, `quick_entries` | 429-499 | what, how much, which day and meal |
| `exercises`, `workouts`, `workout_exercises`, `workout_sets` | 502-640 | training log; `workouts.note` (550) is free text, up to 500 characters |
| `programs`, `program_days`, `program_exercises` | 643-736 | training plans |

The `catalog_*` tables (218-334) are shared and hold no user data.

### Consent, export, deletion

| What | Evidence |
| --- | --- |
| One consent purpose exists: `health_data` v1, for body weight and the adaptive target | `backend/app/consent.py`:37 |
| It exists only while `BODY_WEIGHT_ENABLED` is on | `backend/app/consent.py`:41 |
| The text says "16 or older", and that Haki "shows it to no one else" | `backend/app/consent_texts/health_data-v1.en.md`, `health_data-v1.ro.md` |
| Withdrawing deletes weigh-ins and estimates at once, no password | `backend/app/consent.py`:187-225 |
| Weigh-ins and the adaptive mode need the consent | `backend/app/body.py`:90, 139, 175, 193 |
| Signup takes an e-mail address and a password, nothing else | `backend/app/schemas.py`:44-46 |
| Export: password, one JSON file, `no-store`; leaves out the password hash and the date it changed | `backend/app/export.py`:42, 140-157 |
| Deletion: password, at once, and a row in `erasures` | `backend/app/auth.py`:152-182 |

### Logs

| Log | Holds | Evidence |
| --- | --- | --- |
| Nginx access log | IP address, time, path **with the query string**, status, referrer, browser | `frontend/nginx.conf`:32-34; the real client IP: `frontend/nginx.conf.template`:122-124 |
| Envoy (Gateway) access log | IP address (`x-forwarded-for`), path with the query string, browser. The default of Envoy Gateway: our configuration does not turn it off | Field names seen in a running proxy's log on 22 December 2026; [Envoy Gateway's documentation](https://github.com/envoyproxy/gateway/blob/main/site/content/en/community/design/proxy-accesslog.md) |
| uvicorn access log | Path with the query string; the address is the proxy's, not the user's | `backend/Dockerfile`:54 (on by default); no other address in the running pods' logs |
| Backend error log | A database error is logged in full, and can carry the values of the failed query | `backend/app/main.py`:85-90; `backend/app/db.py`:9-13 has no `hide_parameters` |
| PostgreSQL log | A second signup with the same address probably logs `Key (email)=(...)`. Concluded from the settings, not tested; no such line was found | Server settings |

So the logs hold search words (`backend/app/food_search.py`:303,
`backend/app/catalog.py`:121, 145), days (`backend/app/body.py`:79) and, once
barcode lookup is live, scanned codes. The reset token travels in the URL's
fragment and is never logged (`backend/app/password_reset.py`:61).

Nothing limits logs by time. The node keeps 5 files of 10 MiB per container and
drops them with the pod. The metrics hold no user data; Prometheus keeps 2 days
(`k8s/monitoring/prometheus.yaml`:98).

### On the user's device

No cookies, and no request from the browser to a third party
(`frontend/nginx.conf.template`:80).

| Key | What | Evidence |
| --- | --- | --- |
| `haki_token` | sign-in key, 30 minutes | `frontend/src/session.ts`:2, `backend/app/config.py`:22 |
| `haki_outbox` | meals logged offline, with the account's id | `frontend/src/outbox.ts`:14 |
| `haki_workout_draft_*` | unsaved workout, with the account's id | `frontend/src/workoutDraft.ts`:19 |
| `haki_rest`, `haki_rest_last` | rest timer | `frontend/src/restTimer.ts`:13, 15 |
| `haki_weight_unit`, `haki_locale` | kg or lb, language | `frontend/src/units.ts`:129, `frontend/src/i18n/i18n.ts`:88 |
| `haki_onboarding` (session) | step of the first setup | `frontend/src/App.tsx`:51 |
| Service worker cache | the app's own files, never `/api` | `frontend/public/sw.js`:9 |

Logging out removes only the key and the setup step (`frontend/src/App.tsx`:414,
416). Deleting the account also removes its queue and drafts, on that device
only (603-604).

### Backups

| What | Evidence |
| --- | --- |
| Every night at 02:30: a full dump and the erasure log, on the same PC, readable by one system account, not encrypted | `k8s/overlays/prod/backup-cronjob.yaml`:24, 70, 135 |
| Files over 30 days old are deleted by the next run | same file, 139 |
| PR #313 (open) makes 30 days the real limit. A file still stays longer while the PC is off or backups fail, because a run deletes only after it succeeds, and by up to an hour when the clocks change in autumn | branch `fix/backup-cronjob` |
| **It has never run in prod**: when checked, the job had no last run and its volume was still `Pending` | cluster, December 2026 |
| Dumps made by hand, in `~/backups` and `~/haki-backups`, have no automatic deletion | `k8s/README.md`:794-796, `docs/journal/decisions.md`:64 |
| A restore deletes erased accounts and withdrawn health data again. A single deleted meal is not in the log and would come back | `backend/app/erasures.py`:1-22 |

### Outside services

| Service | State | What it gets |
| --- | --- | --- |
| Open Food Facts | **Planned.** PR #244 is open; the flag is on only in staging | The barcode and the server's address. Nothing about the user |
| Cloudflare Tunnel | **Planned** | Users' IP addresses and all traffic, readable at their end |
| Backup store off the PC | **Planned** (`k8s/README.md`, "Nightly backups") | Whole dumps |
| E-mail provider | **Planned.** The mail code sends only the reset link; prod refuses to start with the reset on and no real mail server (`backend/app/config.py`:52-65) | Address and reset link |
| Uptime check | **Planned** | Nothing about users |

Body weight, the consent, password reset and barcode lookup are **off in
prod**; staging turns them on (`k8s/overlays/staging/kustomization.yaml`:41-84).

## 2. Gaps between the law and the app

"Before the beta" means before anyone but Andrei uses it.

| # | Gap | Law | Smallest fix | When |
| --- | --- | --- | --- | --- |
| 1 | **The food diary, the calorie target and the goal ask for no consent.** `docs/journal/plan.md`:71 and `decisions.md`:61 treat intake against a goal as health data. The EU Court reads "health data" broadly (C-184/20, C-21/23). The consent also disappears when body weight is off | GDPR 9(1), 9(2)(a) | A second purpose, `food_diary`, in `CURRENT_VERSIONS`, always available, asked in the first setup, required by the writes of foods and entries. Or a lawyer's written view that a plain diary is not health data | Before the beta |
| 2 | Signup shows no privacy policy and there is no contact address | GDPR 13 | Two pages and a link under the signup form, once approved | Before the beta |
| 3 | `goal_kg_per_week` survives a withdrawal, and a restore (`consent.py`:213, `erasures.py`:146), and can be saved without consent in manual mode (`body.py`:174-179) | GDPR 7(3), 17(1)(b) | Set it to null in both places; refuse a goal without consent | Before body weight goes on |
| 4 | No age question at signup; only the body weight consent says 16 | GDPR 8 | One line at signup: "I am 16 or older" | Before the beta |
| 5 | People can write health details in workout notes and food names | GDPR 9 | One line of help under the note field | Later |
| 6 | Logs keep IP addresses next to search words, with no time limit, in three places | GDPR 5(1)(c), 5(1)(e) | Nginx logs the path without the query; `--no-access-log` for uvicorn; turn Envoy's access log off; `hide_parameters=True` (tried on SQLite: the address leaves the message); PostgreSQL `log_error_verbosity=terse`. Then set a number of days | Before the beta |
| 7 | The nightly backup has not run; manual dumps have no end date | GDPR 5(1)(e), 32 | Merge #313, get the volume bound, see one good run. Andrei deletes dumps over 30 days old, or sets a limit | Before the beta |
| 8 | `erasures` has no time limit, and `models.py`:118 says "no personal data". An account id with a creation time is probably still personal data, as a pseudonym, while a backup can link it | GDPR 4(5), 5(1)(e) | Delete rows older than the oldest dump that exists, plus a margin (60 days once Gap 7 is closed); correct the comment | Later |
| 9 | The export leaves out the password change date, the erasure log and the server logs | GDPR 15 | None in code: the policy says so, and Andrei answers by hand | Done by the text |
| 10 | The e-mail address cannot be changed and is never checked | GDPR 16, 5(1)(d) | By hand on request; in the app with e-mail verification (phase 7) | Later |
| 11 | Unsent meals and unsaved workouts stay on the device after logging out | GDPR 32 | The policy says so. In code: ask at logout whether to discard them | Later |
| 12 | Cloudflare, an off-PC backup and an e-mail provider would receive user data. The consent text says "shows it to no one else" | GDPR 13(1)(e)-(f), 28, 44-46 | For each: accept its data processing agreement, name it in the policy, and publish consent text v2 before it goes live | Before each goes live |
| 13 | No way to tell every user something, to suspend an account, or to end unused accounts | GDPR 12, 34, 5(1)(e) | By hand from the contact address; write the steps down. An inactivity limit is Andrei's decision | Before the beta |
| 14 | No record of processing, no written impact assessment decision, no plan for a data breach | GDPR 30, 35, 33 | Three short internal notes. The "under 250 employees" exception does not cover health data (30(5)). A breach must reach the ANSPDCP within 72 hours, unless a risk is unlikely | Before the beta |
| 15 | No HTTPS: passwords and health data would travel in the clear | GDPR 32 | Open nothing to others before HTTPS works | Before the beta |
| 16 | A food saved from an Open Food Facts lookup would keep no source, so the credit is lost after saving | ODbL 4.3 | Keep a source mark on the food (one nullable column), show the credit | With #244 |

On the impact assessment: the Romanian list (Decision 174/2018, Art. 1(1)(b))
requires one for health data processed **on a large scale**. A small beta is
probably not that. The list is not exhaustive, so write down why, in a page.

## 3. Questions only Andrei or a lawyer can answer

**For a lawyer**

1. Is a food diary with a calorie target health data by itself, or only
   together with weight or a goal? Is the training log? (Gap 1)
2. May body weight stay in backups for up to 30 days after the consent is
   withdrawn, if every restore deletes it again?
3. Are sections 3, 8, 11 and 13 of the terms valid towards consumers? The Civil
   Code, Art. 1355, does not allow excluding liability for intent, gross
   negligence, or harm to health.
4. Is a person who runs a free beta a "trader" or a "professional"? That decides
   whether the consumer laws apply (OUG 141/2021 on digital services, OUG
   34/2014 on distance contracts and the right to withdraw), and what must be
   shown about the provider (Law 365/2002, Art. 5).
5. Can someone aged 16 or 17 accept the terms alone under Romanian contract law?
   If not, 18 is the simple answer. Is a Romanian law on a "digital age" now in
   force? A bill passed the Senate in October 2025; its final state was not found.

**For Andrei**

6. Who may join the beta: by invitation only, and how is that kept, since the app
   lets anyone who reaches it sign up?
7. The name, postal address and contact e-mail to publish. A home address becomes
   public: ask the lawyer about alternatives.
8. The minimum age (the drafts say 16) and the notice periods (`[30 DAYS]`,
   `[15 DAYS]`).
9. The limits for logs, manual dumps, the deletion log and unused accounts.
10. Which outside services go live, and whether backups are encrypted before they
    leave the PC. Is the PC's own disk encrypted?
11. Which language decides if the two versions differ.
12. Whether the drafts' personal promises are ones to make: reading user data only
    when needed, answering within a month, telling users before changes, closing
    accounts opened by people under 16.

## 4. Open Food Facts and the ODbL

**The question.** The ODbL lets anyone use the data, but asks for a credit, and
asks that a *Derivative Database* used publicly be offered under the same
licence (4.4 and 4.6). Is the table `off_products` (PR #244) one?

**The facts.** It is a table of its own, with no user in it. It is not quite a
plain copy, although its docstring says "unmodified": only some fields are kept,
long texts are cut, a missing name falls back to the English one, and calories
are worked out from kilojoules when missing.

**The careful answer.** Treat it as a Derivative Database and be ready to hand it
over. That costs almost nothing. The rest of Haki's database (the USDA catalog,
users' data) sits beside it, unmixed, so it should count as a *Collective
Database* that the ODbL does not reach. A lawyer should confirm that, and one
more thing: whether products that users save as their own foods add up to a
derived database.

**If someone asks for it:**

1. Export that table only, never another one, and without `fetched_at`, which
   shows when somebody looked a product up:

   ```sql
   \copy (SELECT gtin, name, name_ro, brand, quantity, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, off_last_modified FROM off_products ORDER BY gtin) TO 'haki-off-products.csv' CSV HEADER
   ```

2. Look at it before sending: with very few users, the list itself hints at what
   they eat. The licence covers the products, not who scanned them, so say
   nothing about that.
3. Send it free of charge, by a download link or e-mail, with this text:

   > This database contains information from Open Food Facts
   > (https://world.openfoodfacts.org), made available under the Open Database
   > License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/. Changes:
   > a selection of fields, texts shortened, kcal computed from kJ where missing.
   > This database is offered under the same licence.

Running that against prod is Andrei's step. The larger alternative, a public
download refreshed on a schedule, is not needed for a small beta.

**On screen**, next to each product: "Open Food Facts", with a link, and the
licence's name (Gap 16 covers saved foods).

## 5. Sources

**Read in an official text**

- [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj):
  Art. 2(2)(c), 4, 5, 6, 7, 8, 9, 12, 13, 28, 30(5), 33, 35, 37, 77, in English
  and Romanian. The household exception (2(2)(c)) does not cover a service
  offered to others.
- [Law 190/2018](https://dataprotection.ro/servlet/ViewDocument?id=1520), the
  original text on the ANSPDCP's site. It sets no other age, so the GDPR's 16
  applies. Art. 3(1): health data used for profiling needs explicit consent or a
  legal provision, which matters for the adaptive target. Later amendments were
  not checked.
- [Law 506/2004](https://www.dataprotection.ro/servlet/ViewDocument?id=859), Art.
  4(5)-(6): no consent is needed for device storage strictly necessary for a
  service the user asked for. The keys above look like that; no cookie banner.
- [ANSPDCP Decision 174/2018](https://dataprotection.ro/servlet/ViewDocument?id=1556):
  when an impact assessment is required.
- [ANSPDCP: complaints](https://www.dataprotection.ro/?page=Plangeri_pagina_principala&lang=ro)
  and [contact](https://www.dataprotection.ro/?page=contact&lang=ro).
- EU Court of Justice:
  [C-184/20](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62020CJ0184) and
  [C-21/23 Lindenapotheke](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62023CJ0021).
- [Directive (EU) 2019/770](https://eur-lex.europa.eu/eli/dir/2019/770/oj), Art.
  3(1), and [Rome I, Regulation (EC) 593/2008](https://eur-lex.europa.eu/eli/reg/2008/593/oj),
  Art. 6(2).
- [Regulation (EU) 2024/3228](https://eur-lex.europa.eu/eli/reg/2024/3228/oj): the
  EU's online dispute platform closed on 20 July 2025, so the terms do not link it.
  [ANPC's out-of-court settlement](https://reclamatiisal.anpc.ro/) is the
  Romanian route.
- [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) and
  [Open Food Facts' terms](https://world.openfoodfacts.org/terms-of-use).
- [Cloudflare on the GDPR](https://www.cloudflare.com/trust-hub/gdpr/): it says it
  is certified under the EU-US Data Privacy Framework and falls back on standard
  contractual clauses. This is Cloudflare's own statement: check it on the day.

**Not read in an official text: a lawyer should check these**

- [Civil Code, Art. 1355](https://www.codulcivil.ro/art-1355/) (a private site) and
  its rules on contracts by minors (not read at all).
- OUG 141/2021, OUG 34/2014 and its later changes, and Law 365/2002: known from
  search results only. legislatie.just.ro refused automatic access.
- The bill on a "digital age": press reports only.
