# Haki

[![CI](https://github.com/andrei-petrache/haki/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/andrei-petrache/haki/actions/workflows/ci.yml)

**[Citește în română: ce face Haki și cum se folosește](README.ro.md)**

A fitness and nutrition tracker: food and training in one app, in English and
Romanian. It began as an end-to-end DevOps learning project and is heading
for a private beta. What was built, what I learned and why: see the
[learning journal](docs/journal/README.md).

<p>
  <img src="docs/tour/today.png" width="240" alt="Today: calories left, macros and the day's meals">
  <img src="docs/tour/workout.png" width="240" alt="A workout: exercises, sets, reps and weights">
  <img src="docs/tour/search.png" width="240" alt="Food search in Haki's catalog">
</p>

All the screens: [a tour of the app](docs/tour.md). How it all works, step by
step: [the project explained](docs/summary.md).

## What it does

As of 22 December 2026. Haki is not public yet: it runs on one PC, as an
approved version (prod) and a trial copy that gets changes first (staging).

- **Today:** calories left, macros, and meals logged from a search, from recent
  foods, by copying a meal or as plain calories. Works offline and sends the
  meals later.
- **Foods:** your own, or from Haki's catalog of USDA foods and Romanian dishes
  (our estimates, marked as such), with favorites.
- **Workouts:** sets, reps and weights, with last time's numbers, new records, a
  rest timer and a summary at the end.
- **Programs:** training days planned ahead; a workout starts from one.
- **Week:** calories against the target, training volume by muscle.
- **Profile:** target, language, kg or lb, password, data export, account
  deletion.

On staging only: body weight with a trend and an adaptive calorie target,
password reset (without real e-mail) and a larger catalog (1,194 foods, 247 in
prod). Still without screens: named portions, saved meals, barcode scan, a
weekly training goal, invitations and e-mail verification.

## How to use it

Start it with Docker Compose ([below](#run-the-full-stack-in-containers)), or
open a copy that runs in the cluster:

```bash
kubectl --context kind-haki -n haki-staging port-forward svc/haki-frontend 8082:8080
# then http://127.0.0.1:8082; Ctrl+C ends it
```

Make an account, answer the setup questions, log a food on Today, then a
workout. An account can be deleted from Profile.

## Stack

- **Backend:** FastAPI (Python), SQLAlchemy, Alembic, PostgreSQL
- **Frontend:** React + TypeScript (Vite)
- **Auth:** Argon2 password hashing, JWT access tokens
- **Containers:** Docker images for backend and frontend (Nginx), Docker Compose
- **CI:** GitHub Actions (lint, tests, build, Docker images) on every pull request
- **Kubernetes:** a local kind cluster running the published images, with
  Kustomize overlays for staging and prod and Envoy Gateway in front
- **GitOps:** ArgoCD keeps staging in line with `main`: a merged change
  deploys itself, in order, and a failed migration stops it. Prod moves only
  through an approved promotion
- **Observability:** Prometheus, Grafana, tested alert rules for staging and
  prod, and Alertmanager to pass them on
- **Backups:** prod's database every night, with an encrypted copy off the PC
  ready to be switched on
- **Coming next:** a private beta (public access, the off-site copy and
  the alert messages switched on, real e-mail), then blue-green deploys, then Terraform
  on AWS (see the [plan](docs/journal/plan.md))

## Configuration

```bash
cp .env.example .env              # then set real values
```

Both modes below read `.env`. Compose refuses to start if `POSTGRES_*` or
`JWT_SECRET_KEY` is missing, and the backend refuses a `JWT_SECRET_KEY` shorter
than 32 bytes or still set to the `.env.example` placeholder. Generate one with
`python -c "import secrets; print(secrets.token_urlsafe(32))"`.

The backend reaches the database in one of two ways, never both:

- `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` (default 5432) and `DB_NAME`:
  any password works as-is, with no escaping. Compose's containers use these,
  taken from `POSTGRES_*` with host `db`; so does Kubernetes, from its Secret
  and ConfigMap.
- `DATABASE_URL`, as in `.env` for the backend running on your machine (host
  `localhost`). Special characters in its password must be percent-encoded
  (`@` -> `%40`, `%` -> `%25`, `/` -> `%2F`, `:` -> `%3A`, `#` -> `%23`).

## Run the full stack in containers

Requirements: Docker.

```bash
docker compose up -d --build      # http://127.0.0.1:8080
docker compose ps                 # all services healthy, migrate "Exited (0)"
docker compose logs -f frontend backend   # requests (Nginx), then errors
docker compose down               # stop; data stays in the db-data volume
```

Services start in order: `db` (healthy) → `migrate` (runs `alembic upgrade
head`, then exits) → `backend` (healthy) → `frontend`. Only the frontend is
published; Nginx serves the app and proxies `/api/` to the backend.

Never run `docker compose down -v` unless you mean to delete the database:
`-v` removes the `db-data` volume.

CI starts this same stack with throwaway credentials on every pull request
and runs `scripts/smoke-test.sh` against it (page, health, readiness, signup,
login, authenticated calls). Locally, it creates a test user in your
database: `scripts/smoke-test.sh [base URL]`.

CI also scans both images with Trivy. Every finding goes to the repository's
Security tab (from `main`); the job fails only on CRITICAL or HIGH
vulnerabilities that already have a fix. Accepted exceptions live in
`.trivyignore`, each with a reason and an expiry date. To scan locally:

```bash
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$PWD:/repo:ro" \
  aquasec/trivy:0.76.0 image --scanners vuln --severity CRITICAL,HIGH \
  --ignore-unfixed --ignorefile /repo/.trivyignore haki-frontend:dev
```

## Run on a local Kubernetes cluster

Requirements: Docker, kind, kubectl. The `k8s/` manifests run the whole app
in a kind cluster with the published images (below): PostgreSQL as a
StatefulSet, migrations as a Job, then the backend and frontend. See
[k8s/README.md](k8s/README.md) for the steps, secrets and known limits.

## Published images

Each image is built once per commit in CI; that same image is scanned,
smoke-tested and, for commits on `main` whose checks all pass, published to
GitHub Container Registry:

- `ghcr.io/andrei-petrache/haki-backend`
- `ghcr.io/andrei-petrache/haki-frontend`

Both packages are public (they inherit this public repository's visibility)
and linked to it, so anyone can pull them without logging in, and Kubernetes
needs no `imagePullSecret`. They contain no secrets: configuration comes only
from environment variables at runtime.

Tags: the full commit SHA (never changes; deploy this, or better, its digest)
and `main` (moves only when the published commit is still the newest on
`main`). There is no `latest`. The
`publish` job's summary lists each image's digest.

```bash
docker pull ghcr.io/andrei-petrache/haki-backend:<commit-sha>
```

## Releases

Versions follow [SemVer](https://semver.org): `MAJOR.MINOR.PATCH`. A release
is a tag `vMAJOR.MINOR.PATCH` on a commit of `main` whose CI run passed (so
its images are already published under the commit SHA). Nothing is rebuilt:
the release workflow adds the tags `MAJOR.MINOR.PATCH` and `MAJOR.MINOR` to
those same images (same digests) and creates a GitHub Release with
auto-generated notes. `MAJOR.MINOR` always points to the newest patch of that
minor version; `MAJOR.MINOR.PATCH` never moves.

```bash
git switch main && git pull                # the commit to release, CI green
git tag -a v1.4.2 -m "Release 1.4.2"       # annotated tag on that commit
git push origin v1.4.2                     # starts the Release workflow
```

The workflow refuses a tag that is not `vMAJOR.MINOR.PATCH`, points to a
commit that is not on `main`, or whose images were never published (CI not
green), and it never moves an existing `MAJOR.MINOR.PATCH` to another image.
Its summary lists the promoted digests. Released images:

```bash
docker pull ghcr.io/andrei-petrache/haki-backend:1.4.2
```

## Develop locally

Requirements: Docker, Python 3.14, Node.js 22+.

```bash
docker compose up -d db           # PostgreSQL only

cd backend
python3 -m venv ../.venv && source ../.venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload     # http://localhost:8000/docs

cd ../frontend
npm install
npm run dev                       # http://localhost:5173
```

### Python dependencies

`backend/requirements.in` lists the direct runtime dependencies and
`requirements-dev.in` the dev tools; both are edited by hand. The `.txt`
files are generated locks: every package, including transitive ones, pinned
with its hashes, so `pip install` refuses anything else. To add, remove or
upgrade a dependency, edit the `.in` file and regenerate the locks (needs
Docker; runs pip-compile in the backend's Python image):

```bash
backend/scripts/compile-requirements.sh                          # after editing a .in
backend/scripts/compile-requirements.sh --upgrade-package fastapi  # bump one package
```

Dependabot edits the `.in` files and regenerates the locks itself.

## Tests

```bash
cd backend && pytest -v           # in-memory SQLite, no setup needed
```

### Integration tests (real PostgreSQL)

Tests marked `integration` check the migrations and the database constraints
against PostgreSQL. They are skipped unless `TEST_DATABASE_URL` is set, and
refuse to run unless its database name ends in `_test`, so they can never
touch the development database `haki`. CI runs them on every pull request.

One-time setup: a separate `haki_test` database inside the compose `db`.

```bash
docker compose up -d db
docker compose exec db sh -c 'createdb -U "$POSTGRES_USER" haki_test'
```

Run them from `backend/` with the venv active. Use the `POSTGRES_USER` and
`POSTGRES_PASSWORD` values from `.env`:

```bash
export TEST_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/haki_test
DATABASE_URL=$TEST_DATABASE_URL alembic upgrade head   # migrates haki_test, not haki
pytest -m integration -v
```

Alembic reads `DATABASE_URL`; the prefix on that one command points it at
`haki_test`. To start over: `docker compose exec db sh -c 'dropdb -U "$POSTGRES_USER" haki_test'`.

## License

Haki's own code and docs are under the [MIT License](LICENSE): you may use,
change, share and sell them, as long as you keep the copyright and license
notice. They come without any warranty.

Other material keeps its own terms:

- catalog data in `backend/app/catalog_data/`: the source and license are
  named inside each file (CC0-1.0 or the Unlicense);
- the bundled fonts, Inter and Saira Condensed: SIL Open Font License 1.1;
- the libraries: their own licenses.
