# SkillPath LK — Career Guidance & Skill Development System

Final-year project, Faculty of Computing, University of Sri Jayewardenepura.

| Layer | Technology | Used for |
|---|---|---|
| Frontend | React 19 + TypeScript + Tailwind CSS (Vite) | Student, CGU and IT Admin screens |
| API | FastAPI (Python 3.12) | REST API, OTP auth, business logic |
| Relational DB | PostgreSQL 16 + PostGIS | users, profiles, evidence, governance, marketplace, distance filters |
| Graph DB | Neo4j 5 | ESCO skills, occupations, REQUIRES and PREREQUISITE_OF edges |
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

1. Install and open **Docker Desktop**, then wait for it to show "Engine running".
2. In the project folder, double-click **`start.bat`** (or run `.\start.bat` in PowerShell). On the first run it creates `backend/.env` from the example if needed, builds the containers, and loads the database data. The first start downloads about 2 GB (5–15 minutes); later starts take under a minute.
3. Open the app at http://localhost:5173. OTP sign-in codes are captured by Mailpit at http://localhost:18025.

| Script | What it does |
|---|---|
| `start.bat` | builds and starts everything, waits until it is ready, opens the browser |
| `stop.bat` | stops everything; your data is kept |
| `logs.bat` | writes `logs.txt` (send it to Claude when something fails) |
| `dev-tools/reset-demo.bat` | replaces the demo records with fresh ones; real records untouched |
| `fetch-data.bat` | downloads the open datasets for later steps into `data\external` |
| `clean-all.bat` | deletes all local databases (asks you to type DELETE) |

Addresses: app http://localhost:5173 · API docs http://localhost:18000/docs · Neo4j Browser http://localhost:7474
(user `neo4j`, password `skillpath-dev`) · PostgreSQL on your PC: **localhost:5433** (database `skillpath`, user `skillpath`, password `skillpath`). These are local development credentials.
Mac/Linux: `./start.sh`.

## View the databases

The app uses PostgreSQL for accounts, profiles, evidence, and marketplace data. It uses Neo4j for the skills and careers graph. Both start with the application and keep their data in Docker volumes.

**PostgreSQL:** connect with a database client such as pgAdmin or DBeaver using host `localhost`, port `5433`, database `skillpath`, username `skillpath`, and password `skillpath`. In pgAdmin, register a server with those values, then open **Databases → skillpath → Schemas → public → Tables**. To inspect data in a table, right-click it and choose **View/Edit Data**. You can also use the command line:

```powershell
docker compose exec postgres psql -U skillpath -d skillpath
```

At the `psql` prompt, use `\dt` to list tables, `\d users` to inspect a table, and `SELECT * FROM users LIMIT 10;` to view sample rows. Type `\q` to exit.

**Neo4j:** open http://localhost:7474 and sign in with username `neo4j` and password `skillpath-dev`. Run `MATCH (n) RETURN labels(n), n LIMIT 25;` to inspect graph nodes, or `MATCH (a)-[r]->(b) RETURN a, r, b LIMIT 50;` to view graph relationships.

To stop the app while keeping database contents, run `stop.bat` (or `docker compose down`). `clean-all.bat` removes the local databases and their saved data.

**While you develop:** edit files in `backend/app` or `frontend/src`; the API and the web page reload by themselves.
If Neo4j ever fails to load, the API still starts with an in-memory copy of the graph and `/api/health` shows
`"graph_backend":"memory"`; send `logs.txt` to Claude.

Try the GitHub import with your own accounts: My skills → GitHub username → **Find skills**. It only reads public repos.
Without a token GitHub allows 60 requests an hour (about 2 imports); put a token in `backend/.env` as `GITHUB_TOKEN` for more.

## Demo mode (supervisor demos)

Set `SEED_DEMO=true` before `docker compose up` only for supervisor demos (PowerShell: `$env:SEED_DEMO="true"; docker compose up`).
The default build loads the project's curated datasets (below) and wipes demo rows on start.
Demo mode only adds a **synthetic demo dataset** (`data/demo/`, see its README) on top, for screenshots:

| Real data (loaded in every build) | Demo extras (SEED_DEMO=true only) |
|---|---|
| ESCO v1.2.0 skills/occupations, O*NET 30.3 job evidence, GeoNames LK postal areas | — |
| 51 prerequisite edges (`data/curated/prerequisites.csv`) | — |
| 197 learning resources (`data/curated/learning_resources.csv`) | a few extra public resources not in the curated list |
| 10 target careers + ESCO–O*NET mapping | — |
| Students' own GitHub / LinkedIn / certificates | 6 fictional students: offline GitHub profiles `demo-nimal` … `demo-dilan`, pasted-LinkedIn text, SAMPLE certificate PDFs |
| LKR salary records (none collected yet) | 90 synthetic records labelled "SYNTHETIC DEMO" (the UI shows a "demo figures" badge) |
| University SMTP | Mailpit catches every OTP e-mail: http://localhost:18025 |
| Department list | 3 FoC department names (confirm the official names) |
| Annotated student text | `student_annotations_demo.csv` (auto-labelled) to test `convert_annotations.py` and training |

Demo sign-ins: `demo.nimal@sjp.ac.lk` (student), `demo.cgu@sjp.ac.lk` (CGU reviewer), `demo.itadmin@sjp.ac.lk` (IT admin);
the code arrives in Mailpit. A yellow banner shows while any demo record is loaded.

To make yourself a CGU reviewer for testing, sign in as `demo.itadmin@sjp.ac.lk` and use **IT admin → Users**, or run
`docker compose exec backend python -m scripts.set_role you@sjp.ac.lk cgu`.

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
* `data/curated/` — project-maintained career data: 10 target careers, their ESCO–O*NET mapping, 51 prerequisite edges,
  and learning resources. `salary_evidence_to_collect.csv` and `local_demand_evidence_to_collect.csv` are currently empty,
  so job-title salary figures are not available.
* `data/curated/learning_resources.csv` — 197 resources for 147 skills. The startup loader imports these records into PostgreSQL. Check the links on your PC:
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

## Staff panels

* **IT admin** (menu item for IT Admin accounts): overview, users (search, change role, deactivate), departments
  (add, rename, delete empty ones) and an activity log of staff actions.
* **CGU panel** (menu item for CGU accounts): overview of what is waiting, the review queue, **Add content**
  (salary records, learning resources, prerequisites), **Published** (search and withdraw what students see) and
  **Peer listings** (hide or restore listings). A second CGU member must approve anything a CGU member adds.
  **Students** lists every student's department, career goal, essential-skill coverage, confirmed skills
  (and whether they came from GitHub/LinkedIn/certificate evidence) and roadmap progress, with a detail view
  per student. Messages, home area and imported documents are not shown.
* **Research** (menu item for Researcher accounts, e.g. supervisors and annotators): Objective 1 data. With
  `RESEARCH_COLLECTION=true` (only after ethics approval) and a student's current consent, each document they
  import is stored under a code (P001…) with their name, e-mail and GitHub username removed, together with the
  model's predictions. Researchers annotate skill spans against ESCO (or "unmapped"), a second researcher
  reviews, and **Evaluation** shows span and skill-set precision/recall/F1 per source and split. **Export CSV**
  gives `student_annotations_to_collect.csv` format for `ml/convert_annotations.py --input <file>`; splits are by
  participant (70/15/15). Withdrawing consent or deleting the account deletes that student's samples.
* The first IT Admin is created on the command line, because only an IT Admin can change roles:
  `docker compose exec backend python -m scripts.set_role you@sjp.ac.lk it_admin` (also `cgu`, `researcher` or `student`).

## Publishing it

`docker-compose.yml` is for development: fixed local passwords, code reloading, demo data and Mailpit.
For a real server use `docker-compose.prod.yml` and follow **[deploy/README.md](deploy/README.md)**: HTTPS, private
passwords, the first staff accounts, backups, updates and the mobile APK. In production the API refuses to start
without a 32+ character `JWT_SECRET` and an `SMTP_HOST`.

Sign-in is limited to 5 codes per e-mail address every 15 minutes (`OTP_MAX_REQUESTS`), and 5 guesses per code.

## Scope switches
* `ENABLE_CSSI=false` by default; enable it only after configuring the CSSI formula and data (`services/salary.py`).
