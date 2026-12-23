# Haki, the whole project explained

One page to learn the project from. It explains what each part does, why it is
there, and where to look next. What is finished and what is missing changes
every week, so that lives in the [plan](journal/plan.md); new words are in the
[glossary](journal/glossary.md), and every choice with its reason is in
[decisions](journal/decisions.md).

## The idea in one minute

Haki is a web app for food and training, used mostly on a phone, in English and
Romanian. It has three parts:

1. the **frontend**, the screens, which run in the browser;
2. the **backend**, the program that checks who you are and applies the rules;
3. the **database**, which keeps everything.

Around them stands everything that brings a change safely from an idea to the
running app: tests, images, a cluster, monitoring, backups. That second half is
what DevOps means, and it is what this project was started to teach.

```
phone ── Envoy Gateway ── Nginx (frontend) ── FastAPI (backend) ── PostgreSQL
         the front door   screens, limits,     rules, accounts      data
                          passes on /api
```

## What happens when you log a banana

Follow one tap, and you have met every part of the app.

1. You type "banană" on Today. The screen (`frontend/src/FoodLogger.tsx`) waits
   until you pause, then asks the backend for matches.
2. The request reaches **Envoy Gateway**, the cluster's front door, which passes
   it to **Nginx**. Nginx serves the screens' files itself and passes everything
   under `/api` to the backend. It also slows down whoever tries passwords.
3. The **backend** reads your token, a signed note that says who you are. It
   finds your account, then searches your own foods and Haki's catalog
   (`backend/app/food_search.py`).
4. You tap Add. The backend stores one row: your account, the food, the day, the
   meal, the grams. Not the calories: those are always worked out from the food
   and the grams, so they can never disagree.
5. Today asks for the day's summary and draws the ring again.
6. With no signal, the meal waits on the phone and is sent later. It carries a
   key of its own, so sending it twice still adds it once.

## The app

### Backend (`backend/`)

- **FastAPI** turns Python functions into addresses such as `GET /entries`. Each
  topic has its own file: `foods.py`, `entries.py`, `workouts.py`.
- **Schemas** (`schemas.py`) describe what may come in and what goes out. Wrong
  input is refused with 422 before any rule runs.
- **SQLAlchemy** maps tables to classes (`models.py`).
- **Alembic migrations** change the database in small numbered steps.
- **Never trust the id in a request.** Every read asks for a row *of this user*.
  Someone else's food answers 404, as if it did not exist.
- **The database has the last word.** Uniqueness and links between tables are
  its constraints, not only checks in Python.
- **Two taps at once** are handled one after the other, by a lock on the user's
  row (`locks.py`).

### Frontend (`frontend/`)

- **React** draws the screens from data; **TypeScript** catches mistakes before
  the browser does; **Vite** packs everything into a few small files.
- It installs like an app and opens offline, through a service worker.
- All texts live in `src/i18n/`, in both languages.
- `phone-pass.e2e.ts` opens the screens at phone width and fails if a button is
  too small, a text field makes an iPhone zoom, or Today jumps while loading.

### Data and its sources

The catalog comes from USDA (foods), our own estimates for Romanian dishes
(marked as such), and free-exercise-db (exercises). Barcodes are looked up in
Open Food Facts, kept in a table of their own and credited, because their
licence asks for it. On staging, the products sold in Romania are also imported
into that table every week.

## From a change to the running app

```
branch → pull request → checks → main → images → staging → approval → prod
```

1. **Branch and pull request.** Nobody writes on `main` directly.
2. **CI** (`.github/workflows/ci.yml`) runs on GitHub's machines: code style,
   unit tests, tests on a real PostgreSQL, the images, a security scan, the
   manifests, and a run of the whole stack. Nine checks must be green to merge.
3. **Images.** An image is the app packed with all it needs. CI builds it once,
   tests that one, and publishes that very one, named after its commit. What
   runs in prod is exactly what was tested.
4. **Staging** is a full copy of the app with its own data. A bot opens a small
   pull request that names the new images, and it merges itself when green.
5. **Prod** moves only when Andrei approves: the workflow `promote-prod` checks
   the commit, waits for his approval, then opens the pull request.

### Why Git decides what runs

**ArgoCD** watches the repository and makes the cluster match it. This is
**GitOps**: to change something you change a file, and to undo it you revert
that change. Whatever is changed by hand in the cluster is put back.

### Changing the database without breaking the app

For a short time during an update the old and the new version run together. So a
migration may only **add** (expand-only): the old version ignores what is new.
Before any migration in prod, the database is dumped to a file.

## Kubernetes in five words

| Word | What it is | In Haki |
| --- | --- | --- |
| Pod | One running copy of a program | A backend, a frontend, the database |
| Deployment | "Keep this many pods, of this version" | Backend, frontend |
| StatefulSet | The same, for something with a disk | PostgreSQL |
| Service | One steady address for pods that come and go | `haki-backend` |
| Job, CronJob | Runs once, or on a schedule | Migrations, the nightly backup |

**Kustomize** keeps one common description (`k8s/base`) and small differences
per environment (`k8s/overlays`). **kind** runs the whole cluster inside Docker
on the PC.

**Probes** are questions that Kubernetes asks each pod. *Are you alive?* If not,
it restarts it. *Are you ready?* If not, it sends it no requests. A new version
that never becomes ready therefore never replaces the old one.

## Knowing that it works

- **Prometheus** collects numbers, **Grafana** draws them, and **Alertmanager**
  sends a message when a rule fires, for example when a backup is missing.
- **Logs** hold what the server did, without searches, days, barcodes or e-mail
  addresses. CI checks that.
- **Backups** run every night in prod. A backup counts only once it was
  restored, which was tried on 22 December 2026. The scripts for an encrypted
  copy off the PC are ready and wait for an account.

## Security, in the order an attacker would try

| They try to | What stops them |
| --- | --- |
| Guess passwords | A limit per address; Argon2 makes every guess slow |
| Read another account | Each row is asked for together with its owner |
| Use a stolen token | It expires, and a password change ends all others |
| Run a script in the page | The content security policy allows only Haki's own files |
| Bring in a bad library | Exact versions with checksums, and a scan of every image |
| Change prod through a pull request | `prod-guard`, required checks and Andrei's approval |

Weight is health data under GDPR, so it needs a separate consent, which can be
withdrawn in one tap; the data is then deleted. Export and account deletion are
in Profile.

## Switches

Unfinished or gated features are merged but **off**, with settings such as
`BODY_WEIGHT_ENABLED`. Code can then reach prod safely, long before the feature
opens. A check refuses any such switch turned on in prod by accident.

## Lessons that paid off

1. **Small changes.** When one breaks, there is little to search.
2. **A test must fail first.** One that was never red proves nothing.
3. **Test on the real thing.** SQLite forgives what PostgreSQL refuses.
4. **Build once.** Two builds of one commit are not the same program.
5. **A backup never restored is a hope.**
6. **Write down why.** The code shows what it does, not what was turned down.

More, with the bugs behind them: [decisions](journal/decisions.md).

## What to learn, in what order

An hour or so for each step; do them on staging or locally, never in prod.

1. **Run it.** Follow [README](../README.md) with Docker Compose and add a food.
2. **Follow the banana.** Open the browser's developer tools, tab Network, and
   find the requests described above.
3. **Read one topic end to end:** `backend/app/foods.py`, then
   `backend/tests/test_foods.py`.
4. **Read one pull request** on GitHub: its text, its files, its checks.
5. **Look at the cluster:** `kubectl --context kind-haki -n haki-staging get pods`.
   Delete a backend pod in staging and watch Kubernetes replace it.
6. **Open ArgoCD** ([how](../k8s/README.md)) and find the commit staging runs.
7. **Read a promotion:** the last "Promote prod to" pull request.

## Questions to check yourself

<details><summary>Why are calories not stored with a meal?</summary>
They follow from the food and the grams. Stored twice, the two could disagree.
</details>

<details><summary>Why does someone else's food answer 404 and not "forbidden"?</summary>
"Forbidden" would confirm that it exists.
</details>

<details><summary>Why is a migration only allowed to add?</summary>
The old version still runs beside the new one, and a rollback brings it back.
</details>

<details><summary>What undoes a bad change on staging?</summary>
A git revert, through a pull request. ArgoCD does the rest.
</details>

<details><summary>Why is a new version that cannot reach the database harmless?</summary>
It never becomes ready, so the old pods keep answering.
</details>

## What comes next

First a private beta from Andrei's PC: public access with HTTPS, real e-mail,
the off-site copy, approved legal texts. Then blue-green releases, which keep
the old version running until the new one has proved itself, and after that AWS
with Terraform. The steps and what each one waits for: [plan](journal/plan.md).
