# Plan

Decided on 11 November 2026: Haki is meant to become a live app that can
compete on the market, not only a DevOps learning project. The market is
international, English first, with Romanian foods and values done especially
well. Features are chosen by their value to users, and each one carries the
next DevOps topic, not the other way around. Everything that can run locally
for free still comes before AWS.

The positioning: nutrition and training in one fast app for people who lift,
no ads, with regional foods done right.

## Done: S0-S9

Until S9 each sprint taught one DevOps area, and app features were the
vehicles that carried it. Sprint numbers are those of the original plan,
with the shifts noted below.

| Sprint | Phase | What it covers | Status |
| --- | --- | --- | --- |
| S0-S2 | 1. App + Docker | API, database, frontend, accounts, foods and meals | Done |
| S3 | 1. App + Docker | Images for backend and frontend, full stack in Compose | Done |
| S4 | 2. CI | Lint, tests, build on every PR, protected `main`, Dependabot, PostgreSQL integration tests | Done |
| S5 | 2. CI | Images published to GHCR by commit SHA, Trivy scan, releases from tags | Done |
| S6-S7 | 3. Kubernetes (local) | kind, manifests, StatefulSet, probes, self-healing, resource limits, Kustomize for staging and prod, Gateway | Done |
| - | Feature | **Workouts**, planned with S5, shipped after S7 as the first release through Kustomize, Gateway and probes | Done |
| S8 | 4. GitOps | ArgoCD: the cluster's state lives in Git; staging updates itself on merge; a rollback is a `git revert` | Done |
| S9 | 4. GitOps | Prod updated only with approval: promotion between environments behind a gate. CI updates the image tag in Git (until then, a code change reaches staging through a separate pull request that changes the tag). Choose and test the explicit exception that lets an older image pass the migration hook for a rollback. Feature **Programs** (weekly plans, e.g. Push/Pull/Legs), shipped staging first, then prod, with a revert drill of its migration on staging | Done |

## Where the product phases stand

Checked in the code on 22 December 2026. "Prod" means the images prod runs
since that day (`85038f7`, revision `2fabf00`); "staging" means merged, but
off or not yet promoted in prod.

### 1. Catalog: done in prod, except images and size

| Item | State |
| --- | --- |
| USDA foods (138) and free-exercise-db exercises (88), imported by a Job, searched and copied into the user's own lists | Prod (#118, #131, #132, #133, #141; screens #140, #150, #165) |
| 109 Romanian dishes and staples, our estimates | Prod (names #208, values #252) |
| Saying that a value is our estimate | Staging: "Haki estimate" on catalog foods in search and the picker (#317). Own copies and logged meals carry it only in the API (#312) |
| Exercise images | Missing: their origin is unclear, so they are neither shipped nor served |
| The complete catalog ([catalog plan](../catalog-plan.md)) | Missing |

### 2. Fast logging: done in prod

| Item | State |
| --- | --- |
| Recent foods, favourites, copy a meal, quick add | Prod (#145, #147, #148, #168; screens #172) |
| One search over own foods and the catalog, better name matches first | Prod (#210, #213, #286); Romanian diacritics in the ranking not yet (#302) |
| Change a logged food's grams and meal | API in prod (#283); the screen on staging (#308) |
| In the gym: last time, records, rest timer, kg or lb | Prod (#93, #122, #126, #129, #182, #193) |
| Set rows filled from last time, unsaved workout kept on the device, exercise search | Prod (#292, #293, #294) |
| The next program day on Today, started in one tap | Staging (#304, #318) |
| Prometheus, Grafana and alerts, failed publishes included | Partly: staging only (#110, #113, #114, #155, #161), and an alert reaches nobody |

### 3. Body weight and the adaptive target: done on staging, except the training-volume link and Argo Rollouts

| Item | State |
| --- | --- |
| Weigh-ins, trend, adaptive calorie target | Staging (#215, #221). The code is in prod, switched off (`BODY_WEIGHT_ENABLED`) |
| A target linked to training volume | Missing: the target uses food and weight only |
| Argo Rollouts, blue-green with automatic rollback | Missing: after the beta basics (below) |

### 4. Trust: partly

| Item | State |
| --- | --- |
| Account deletion, data export | Prod (#191, #195; #222, #225) |
| Consent to health data, asked before body weight and withdrawn in Profile | Staging (#233, #236): switched off in prod with body weight |
| Password reset | Staging, with links only in the log (#222, #223, #225). Prod waits for real e-mail |
| E-mail verification | Missing |
| Nightly backups, with the erasure log | Partly: deployed in prod on 22 December 2026 (#240, #246, #249), first run due that night at 02:30; the fixes for failures and missed nights (#313) wait for the next promotion |
| Restore drill | Done on 22 December 2026 from a prod dump, into a throwaway database |
| Secrets handling | Missing: Secrets are still created by hand (`k8s/README.md`) |

### 5. Mobile: done in prod, except barcodes

| Item | State |
| --- | --- |
| Installable app that opens offline | Prod (#227) |
| Meals logged offline, sent once when back online | Prod (#231, #235, #242) |
| Workouts saved offline | Missing: only the unsaved draft stays on the device (#293) |
| Barcode lookup through Open Food Facts | Partly: Nginx's budget (#248) and the staging switch (#253) are merged; the lookup itself is still in review (#244) |

### 6. Dashboard: done in prod

| Item | State |
| --- | --- |
| The week: calories against the target, training volume by muscle | Prod (#243, #251) |
| A blue-green release | Missing: moves with Argo Rollouts |

### 7. Go-live: split in two

A private beta from Andrei's PC comes first, AWS after it (next section).

## Next: a private beta from Andrei's PC

Decided in December 2026: the first real users come to the cluster that
already runs, on Andrei's PC, before anything is paid for on AWS. In this
order:

| # | Step | What is there now | What is missing |
| --- | --- | --- | --- |
| 1 | **Backups that work every night, and a copy off the PC** | The CronJob, deployed in prod on 22 December 2026, first run due that night at 02:30; a restore tested that day | A first good run; a promotion that brings #313 to prod; an encrypted copy off the PC, in the EU (in review: #321; the account is Andrei's) |
| 2 | **Public access through a tunnel, with HTTPS and correct client IPs** | Envoy drops `X-Forwarded-For`, because nothing stands in front of it; the limits count an IPv6 client by its /64 (#324, not in prod yet) | The tunnel, with the real client IP passed on to Nginx: without it, all users share one login limit (in review: #320). HTTPS, before anyone else gets in. The account and the domain are Andrei's, and so is switching it on |
| 3 | **Privacy policy and terms** | Drafts in English and Romanian, not in force, with the list of gaps to close ([`docs/legal`](../legal/README.md), #315) | The gaps marked "before the beta", Andrei's answers and approval, and showing both in the app |
| 4 | **Alerts that reach a person, and an uptime check from outside** | Eight alert rules for staging and the monitoring, seen only in Prometheus and Grafana | Alerts for prod and a channel to send them (in review: #325; the account is Andrei's), and a check that also notices when the PC is off |
| 5 | **Real e-mail, for password reset** | The reset works with any SMTP server; prod refuses to start with reset on and the log-only mail | A provider (it may cost money: Andrei), then the switch in prod |
| 6 | **E-mail verification** | Nothing on `main` | The whole flow (backend in review: #316); it needs step 5 |
| 7 | **Session length** | In prod, a login lasts 30 minutes. On `main`, the backend can renew it: 7 days without use, 30 at most, and a password change still ends it (#326) | The app does not renew yet; then a promotion, on the condition below |
| 8 | **Closed signup** | Anyone who reaches the app can sign up | Open product decision (Andrei): whether and how, for example an invite code |
| 9 | **Barcode go-live** | See phase 5 | The lookup (in review: #244), Andrei's answer on the ODbL (below), then the switch in prod |

**Condition for the next promotion:** nothing with #326 goes to prod before the
app logs out every open tab when the token is removed. Today a logout ends
only its own tab, and the token another tab still holds now lasts 7 days, not
30 minutes.

GDPR: calorie intake against a weight goal is health data (Article 9), so real
users need explicit consent, a privacy policy, data export, account deletion
and hosting in the EU. Consent covers body weight only: the food diary still
asks for none ([`docs/legal`](../legal/README.md), gap 1).

Body weight also stays off in prod until Andrei decides that it is part of
the beta.

After the beta basics: **Argo Rollouts** (blue-green, automatic rollback).
After the beta: **AWS with Terraform**, a last pass and the portfolio
documentation (the old S14).

## Open questions for Andrei

- **ODbL**: the draft terms treat our Open Food Facts table as a derived
  database, and offer the method of making it to whoever asks (#315). Is that
  the answer?
- **The legal drafts** leave questions only Andrei or a lawyer can answer:
  whether the food diary needs consent, the minimum age, the name and address
  to publish, how long logs are kept, who may join
  ([section 3](../legal/README.md), #315).
- **Claude sessions and users' data**: before other people use the app,
  either the sessions can no longer read prod's logs and data, or the privacy
  policy names Anthropic as a recipient (found in #315).
- **Old dumps**: the manual ones made up to 13 November 2026 are past the 30
  days of the backup policy. Delete them once nightly backups run?

## Backlog

Small and known; none of them blocks the beta.

- Show "Haki estimate" also on the user's own copies and in logged meals (the
  API already says it, #312).
- Before the Romanian staples' values are first revised, store a marker on
  copied foods: older copies lose the estimate flag otherwise (found in #312).
- Before the barcode go-live: a food saved from a lookup keeps a mark of its
  source, so the credit stays (found in #315). Live lookups will not serve
  many users under Open Food Facts' limit per address: import its data export
  for the products sold here into the same separate table.
- Workouts take "today" from the server's local date, body weight from UTC:
  use one (found in #299).
- A new workout has no idempotency key, so a retry after a timeout can save
  it twice. Reuse the meal entries' pattern if it is cheap (found in #310).
- Make `check-manifests.sh` stricter about prod's feature flags (found in #300)
  and about hooks (found in #313).
- PostgreSQL 18.7 fixes bugs that could damage GIN indexes, and recommends a
  `REINDEX` if damage is suspected. Optional here, for the catalog's three:
  `REINDEX CONCURRENTLY`, staging first, prod after a dump.
- The end-to-end tests as a CI job (#306, open).
- More ideas, ranked: [`docs/research/ideas.md`](../research/ideas.md).

## Why: the market (research, November 2026)

- The market is split between calorie apps (MyFitnessPal, Cronometer,
  MacroFactor, Lose It!, Yazio) and gym loggers (Hevy, Strong, Fitbod,
  JEFIT). Even MacroFactor ships nutrition and workouts as two separate apps,
  with no shared coaching at launch. Haki already has both in one app.
- People quit because logging is tedious, not for lack of features: in one
  MyFitnessPal study, consistent logging fell from 68% in week 1 to 21% by
  week 12. Logging speed comes first.
- Common complaints: wrong user-submitted values, missing regional foods
  (Romanian users say so explicitly), ads and aggressive upselling. A
  Romanian competitor exists: Eat & Track, with 50k+ Romanian store foods.
- The leaders' edges: MacroFactor, an adaptive calorie target from the
  weight trend; Cronometer, data accuracy; Hevy, a generous free tier and a
  cheap lifetime licence.

## Data sources

| Source | Content | Licence and conditions |
| --- | --- | --- |
| USDA FoodData Central | Generic foods, nutrients | Public domain (CC0); a citation is requested |
| Open Food Facts | Barcoded products, strong in Europe | ODbL: attribution on screens, and share-alike for a derived database; kept separate from our own data |
| free-exercise-db | 800+ exercises with images | Unlicense (a public-domain dedication); credited anyway |
| wger | Exercises | CC-BY-SA (attribution and share-alike); not mixed in unless needed |

## S9 progress

- [x] CI updates the image tag in Git: the `bump-staging` job opens the tag
  pull request (#52); first real bump through #55 (3 November)
- [x] The explicit rollback exception, chosen and built: the migration image
  pinned separately, `rollback-pin.yaml` (#56)
- [x] Auto-merge of the tag pull request, behind `tag-pr-scope` and
  `TAG_BOT_AUTO_MERGE` (#57); first real run with #60 (4 November)
- [x] Feature **Programs** on staging (#59, then #60; 4 November)
- [x] Revert drill of the Programs migration on staging, with the rollback
  pin (#61) and its lift (#62; 4 November)
- [x] Prod under ArgoCD, pinned to one commit SHA and guarded by
  `prod-guard` (#68, #69, #70; 9 November); promotion through the
  `promote-prod` workflow with approval (#75, #77; 10 November)
- [x] Programs on prod through the first promotion (#82), then automated
  sync for prod without prune (#83, #84; 11 November). S9 done

## Rules for AWS

- Infrastructure is created at the start of a session and destroyed at the
  end (`terraform destroy`), with a budget alert.
- Estimated total: 20-40 USD with that discipline. Every step that costs money
  is announced before it runs.
- They hold until prod itself moves to AWS, after the beta. A live app runs
  24/7, so "destroy every evening" no longer fits prod; the hosting (EKS or
  something cheaper) and its budget are decided then.

## Changes to the plan

- **The beta runs from Andrei's PC, before AWS** (December 2026). Phases 1-6
  are mostly built, and what stands between them and real users is backups,
  access, legal texts, alerts and e-mail, not hosting. Argo Rollouts moves
  after those basics, AWS with Terraform after the beta.
- **The feature chooses the sprint** (decided on 11 November 2026): Haki is
  meant to become a live app, and the work after S9 follows seven product
  phases (their states are above) instead of the DevOps areas. The DevOps of
  the old S9-S10 to S13 moves with them: Prometheus, Grafana and alerts to phase 2,
  Argo Rollouts to 3, scheduled backups and the restore drill to 4, the
  Dashboard and its blue-green release to 6, AWS with Terraform to 7. The
  old S14, a last pass over everything and the portfolio documentation, is
  absorbed into phase 7.
- **Workouts moved** from S5 to after S7, so the first visible feature went
  through the whole new chain (Kustomize, Gateway, probes).
- **Approval for prod moved** from S8 to S9: S8 automates staging only, prod
  keeps the manual phases from `k8s/README.md` until then.
- **S8 starts with ArgoCD v3.5.7, not v3.6.0** (decided on 2 November 2026).
  v3.5 is tested on Kubernetes 1.33-1.36, not on the cluster's 1.37; v3.6.0,
  the first tested on 1.37, was not out yet, and the 7-day cooldown from
  `.github/dependabot.yml` would have meant waiting until about 10 November.
  The cluster is local, holds no real data and everything in it can be
  rebuilt, so waiting bought little. Upgrade to v3.6.x once it is out.

## Pace

The original plan aimed at May 2027 at 8-10 hours a week. Phases 1-6 were
mostly built in three days of November (11-13) and one of December. The
beta depends less on code than on decisions, accounts and texts, so it has
no date yet; neither has AWS.
