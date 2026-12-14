# SkillPath LK — Career Guidance & Skill Development System

Final-year project, Faculty of Computing, University of Sri Jayewardenepura.

| Layer | Technology | Used for |
|---|---|---|
| Frontend | React 19 + TypeScript + Tailwind CSS (Vite) | Student, CGU and IT Admin screens |
| API | FastAPI (Python 3.12) | REST API, OTP auth, business logic |
| Relational DB | PostgreSQL 16 + PostGIS | users, profiles, evidence, governance, marketplace, distance filters |
| Graph DB | Neo4j 5 | ESCO skills, occupations, REQUIRES and approved PREREQUISITE_OF edges |
| NLP | DistilBERT (Hugging Face) + ESCO alias normaliser | skill extraction from GitHub, LinkedIn text, certificates |

## Objective → code map

| Objective | Where |
|---|---|
| O1 Multi-source extraction | `backend/app/services/extraction/` (sources.py = 3 pipelines, model.py = DistilBERT, dictionary.py = ESCO normaliser/baseline), `ml/` (training + F1) |
| O2 Graph + roadmaps | `backend/app/graph/`, `services/gap.py`, `services/roadmap.py`, `services/onet.py` (O*NET job evidence), `scripts/load_reference_data.py` |
| O3 Local intelligence + governance | `services/salary.py`, `routers/admin.py` (CGU vs IT Admin), `models.py` (SalaryObservation, LearningResource, PrerequisiteReview) |
| O4 Peer marketplace | `routers/marketplace.py` (listings, PostGIS distance, requests, messages, reports) |
| O5 Evaluation | `backend/tests/` (correctness), `ml/metrics.py` (F1), add SUS/timing scripts under `evaluation/` |

## Start it (Windows)

1. Open **Docker Desktop** and wait for "Engine running".
2. Double-click **`start.bat`** in this folder. The first start downloads about 2 GB (5–15 minutes); later starts take under a minute.
3. It opens the app (http://localhost:5173) and Mailpit (http://localhost:18025). Sign in with your university e-mail; the 6-digit code appears in Mailpit.

| Script | What it does |
|---|---|
| `start.bat` | builds and starts everything, waits until it is ready, opens the browser |
| `stop.bat` | stops everything; your data is kept |
| `logs.bat` | writes `logs.txt` (send it to Claude when something fails) |
| `dev-tools/reset-demo.bat` | replaces the demo records with fresh ones; real records untouched |
| `fetch-data.bat` | downloads the open datasets for later steps into `data\external` |
| `clean-all.bat` | deletes all local databases (asks you to type DELETE) |

Addresses: app http://localhost:5173 · API docs http://localhost:18000/docs · Neo4j Browser http://localhost:7474
(neo4j / skillpath-dev) · PostgreSQL on your PC: **localhost:5433** (skillpath / skillpath).
Mac/Linux: `./start.sh`.

**While you develop:** edit files in `backend/app` or `frontend/src`; the API and the web page reload by themselves.
If Neo4j ever fails to load, the API still starts with an in-memory copy of the graph and `/api/health` shows
`"graph_backend":"memory"`; send `logs.txt` to Claude.

Try the GitHub import with your own accounts: My skills → GitHub username → **Find skills**. It only reads public repos.
Without a token GitHub allows 60 requests an hour (about 2 imports); put a token in `backend/.env` as `GITHUB_TOKEN` for more.

## Demo mode (supervisor demos)

Set `SEED_DEMO=true` before `docker compose up` only for supervisor demos (PowerShell: `$env:SEED_DEMO="true"; docker compose up`).
The default build is the **real system**: it loads every CGU-approved dataset (below) and wipes demo rows on start.
Demo mode only adds a **synthetic demo dataset** (`data/demo/`, see its README) on top, for screenshots:

| Real data (loaded in every build) | Demo extras (SEED_DEMO=true only) |
|---|---|
| ESCO v1.2.0 skills/occupations, O*NET 30.3 job evidence, GeoNames LK postal areas | — |
| 51 CGU-approved prerequisite edges (`data/curated/prerequisites.csv`) | — |
| 109 CGU-approved learning resources (`data/curated/learning_resources.csv`) | a few extra public resources not in the curated list |
| 10 CGU-approved target careers + ESCO–O*NET mapping | — |
| Students' own GitHub / LinkedIn / certificates | 6 fictional students: offline GitHub profiles `demo-nimal` … `demo-dilan`, pasted-LinkedIn text, SAMPLE certificate PDFs |
| Reviewed LKR salary records (none collected yet: the CGU adds them in Review) | 90 synthetic records labelled "SYNTHETIC DEMO" (the UI shows a "demo figures" badge) |
| University SMTP | Mailpit catches every OTP e-mail: http://localhost:18025 |
| Department list | 3 FoC department names (confirm the official names) |
| Annotated student text | `student_annotations_demo.csv` (auto-labelled) to test `convert_annotations.py` and training |

Demo sign-ins: `demo.nimal@sjp.ac.lk` (student), `demo.cgu@sjp.ac.lk` (CGU reviewer), `demo.itadmin@sjp.ac.lk` (IT admin);
the code arrives in Mailpit. A yellow banner shows while any demo record is loaded.

To make yourself a CGU reviewer for testing, sign in as `demo.itadmin@sjp.ac.lk` and use the IT Admin API at /docs, or run
`docker compose exec postgres psql -U skillpath -c "UPDATE users SET role='cgu' WHERE email='you@sjp.ac.lk';"`.

* Refresh demo records: `dev-tools/reset-demo.bat` replaces demo records without touching real records.
* Remove all demo records: `docker compose exec backend python -m scripts.seed_demo --wipe`
  (or start with `SEED_DEMO=false docker compose up`). Real records are never touched.
* Never report demo numbers in Chapter 6. Use them for screenshots and supervisor demos only, labelled as demo.

**Testing GitHub with real accounts:** GitHub allows one free personal account per person, so don't create
fake ones. Use your own account, or create a free **organization** (e.g. `skillpath-test`) with a few public
test repositories and type its name as the GitHub username; the pipeline reads organization repos too.
Set `GITHUB_TOKEN` in `backend/.env` for 5,000 requests/hour.

**Testing LinkedIn:** no account is needed. The app only takes text the student pastes, so paste your own
profile sections or the demo personas' text. Don't create fake LinkedIn profiles; their User Agreement forbids it.

## Run without Docker

```bash
# 1. PostgreSQL 16 with PostGIS and Neo4j 5 running (e.g. `docker compose up -d postgres neo4j mailpit`)
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                   # edit passwords
python -m scripts.validate_datasets                    # dataset report for the thesis appendix
python -m scripts.load_reference_data                  # loads Postgres + Neo4j
python -m scripts.seed_demo                            # optional: synthetic demo data
uvicorn app.main:app --reload

cd ../frontend && npm install && npm run dev
```
No Neo4j yet? Set `GRAPH_BACKEND=memory` in `.env` to serve the graph from the CSVs while you install it.

## Running the tests

```bash
cd backend
createdb skillpath_test && psql -d skillpath_test -c "CREATE EXTENSION postgis"
# Tests only ever touch a database whose name ends in _test (override with TEST_DATABASE_URL).
pytest                     # services + full API journeys against PostgreSQL/PostGIS (graph in memory mode)
cd ../ml && pytest test_metrics.py
```
The Neo4j store (`app/graph/neo4j_store.py`) mirrors `MemoryGraphStore`; run the app against Neo4j and
compare `/api/graph/stats` with `python -m scripts.validate_datasets` to confirm both give the same counts.

## Training DistilBERT

```bash
pip install -r ml/requirements.txt
python ml/train_distilbert.py --stage A                      # SkillSpan TECH baseline
python ml/convert_annotations.py                             # consented student annotations -> JSONL
python ml/train_distilbert.py --stage B --init ml/models/distilbert-skill-ner
```
The API uses the model automatically once `ml/models/distilbert-skill-ner/config.json` exists; otherwise it
falls back to the ESCO dictionary baseline and says so in every response (`method`).

**Job-ad baseline on the TechWolf sets (Objective 1, before student data exists).**
`fetch-data.bat` downloads the four TechWolf Hugging Face datasets into `data\external` (tech and house have a
`test.csv` *and* a `validation.csv`; check both are there). Then:

```bash
python ml/eval_techwolf.py --split validation    # tune / sanity-check
python ml/eval_techwolf.py                       # test split: report once, as "job ads", never as students
python ml/eval_techwolf.py --synthetic 20000     # optional: sample of the synthetic ESCO sentences
```
It maps TechWolf's ESCO v1.1.0 labels to our v1.2.0 subset, prints how many could not be mapped, and gives
span-to-ESCO hit@k plus skill-set P/R/F1 ("all gold" and "in-scope gold"). Report: `ml/reports/techwolf_baseline_*.json`.

## Data rules

* `data/reference/` — unchanged, versioned subsets of ESCO v1.2.0, O*NET 30.3, GeoNames LK, SkillSpan TECH
  (see `data/reference/ATTRIBUTION.md` for licences and required credits).
* `data/curated/` — project-created evidence, **approved by the Career Guidance Unit (11 December 2026)** except the 88 project-approved resources noted below. Approved rows load as
  approved and reach students straight away: `target_careers.csv` (10 careers), `esco_onet_mapping.csv` (career → related
  O*NET occupation), `prerequisites.csv` (51 learn-before edges that order every roadmap), `learning_resources.csv`.
  Anything students or staff add later in the app (suggested resources, salary records, new edges) still goes through
  the CGU Review queue. `salary_evidence_to_collect.csv` and `local_demand_evidence_to_collect.csv` are still empty:
  no job-title salary figures are shown until real records are added.
* `data/curated/learning_resources.csv` — 197 resources for 147 skills: 109 CGU-approved, and 88 approved by the project team on
  14 December 2026 (not yet reviewed by the CGU). All load as approved. Re-running the
  loader approves any copy an older database still holds as pending. Check the links on your PC:
  `docker compose exec backend python -m scripts.check_resource_links --write` (sets `page_checked` for working links),
  then `docker compose exec backend python -m scripts.load_reference_data --only postgres` to load new rows.
  A blank `price` means "not checked", and the app then shows no price instead of "Free".
* `data/reference/onet/` — O*NET 30.3 (CC BY 4.0). Each career page shows "On the job" (web) / "The job" tab (mobile):
  typical tasks, in-demand technologies, job titles, preparation level and top skills/knowledge of the related O*NET
  occupation (`GET /api/careers/onet`). Neo4j also gets `(:Occupation)-[:RELATED_ONET]->(:OnetOccupation)`.
* `data/reference/labour/` — three official 2022 averages (ICT sector, Professionals, all employees) from the Department
  of Labour survey, shown under "Official averages" on every career's Pay tab (`GET /api/careers/salary/benchmark`).
  They are context, not job-title pay: they are not salary records and never count towards the 3-record minimum.
* `data/reference/external_sources.csv` — register of downloaded external sources with versions and hashes.
* Student annotations contain personal data: they are git-ignored and must stay on university storage.

## Scope switches
* `ENABLE_CSSI=false` until the supervisor approves the CSSI formula and data (`services/salary.py`).
