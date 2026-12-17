# Deploying SkillPath LK

This guide puts SkillPath LK on a server for real students, CGU staff and supervisors.
For development on your own PC, use `start.bat` and the main README instead.

## What you need

* A Linux server (Ubuntu 22.04 or later) with at least 4 GB RAM and 20 GB disk, and Docker installed
  (`curl -fsSL https://get.docker.com | sh`).
* A domain name pointing at the server, e.g. `skillpath.sjp.ac.lk`, with ports 80 and 443 open.
  Ask the university IT services for this. Without a domain, the app can run on plain HTTP inside
  the university network only (`SITE_ADDRESS=:80`).
* The university mail server details (SMTP host, port, user, password) so sign-in codes can be e-mailed.

## 1. First deployment

```bash
git clone <your repository URL> skillpath-lk
cd skillpath-lk
cp deploy/.env.example deploy/.env
nano deploy/.env        # fill in every value; make secrets with the command at the top of the file
docker compose -f docker-compose.prod.yml --env-file deploy/.env up -d --build
```

The first start takes 5 to 15 minutes. Check that it works:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/.env logs backend --tail 30
curl https://skillpath.sjp.ac.lk/api/health     # {"status":"ok","graph_backend":"neo4j"}
```

The API refuses to start in production without a proper `JWT_SECRET` (32+ characters) and `SMTP_HOST`.
The logs say which one is missing.

## 2. Create the first staff accounts

Only an IT Admin can change roles in the app, so create the first one on the server:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/.env exec backend python -m scripts.set_role it.person@sjp.ac.lk it_admin
```

That person signs in with their university e-mail and opens **IT admin** in the menu. From there they give
CGU staff the **CGU staff** role and manage departments. Create **at least two CGU accounts**: nobody can
approve their own submission, so one CGU member's additions need a second member to publish them.
Give supervisors and the people annotating the research data the **Researcher** role (two of them, so each
annotation can be checked by someone else).

## 3. Before students use it

* **IT admin → Departments:** check the department names (the defaults need confirming with the Faculty).
* **CGU panel → Add content:** enter the first salary records from Sri Lankan job adverts. Students see
  "not enough evidence" until a career has 3 approved records for an experience level.
* **CGU panel → Published:** look through the learning resources and prerequisites already loaded.
* Set `RESEARCH_INFO_URL` in `deploy/.env` to the participant information sheet; students can't give
  research consent until it is set. Restart with the `up -d` command above after any change to `deploy/.env`.
* Keep `RESEARCH_COLLECTION=false` until ethics approval. When it is `true`, documents imported by students with
  current consent are stored (name, e-mail and GitHub username removed) for the **Research** panel. Withdrawing
  consent or deleting the account deletes them; CSV files already exported must be cleaned by hand.

## Updating to a new version

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file deploy/.env up -d --build
```

Database tables are updated automatically on start. Accounts, profiles and reviews are kept.

## Backups

Back up PostgreSQL every day (students' accounts, skills, CGU reviews, peer sessions). The knowledge graph is
rebuilt from `data/` on every start, so Neo4j needs no backup.

```bash
# make a backup
docker compose -f docker-compose.prod.yml --env-file deploy/.env exec -T postgres pg_dump -U skillpath -Fc skillpath > skillpath-$(date +%F).dump
# restore one (stops nothing else; run on an empty database)
docker compose -f docker-compose.prod.yml --env-file deploy/.env exec -T postgres pg_restore -U skillpath -d skillpath --clean < skillpath-2026-01-31.dump
```

Run the first command from cron (`crontab -e`, e.g. `0 2 * * * cd /path/to/skillpath-lk && ...`) and copy the
files somewhere other than the server.

## The mobile app

Build an Android APK that talks to your server (needs a free Expo account):

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://skillpath.sjp.ac.lk npx eas-cli@latest build -p android --profile preview
```

Production builds refuse to start without an `https://` address. Share the APK link Expo gives you.

## Everyday commands

| What | Command (add `-f docker-compose.prod.yml --env-file deploy/.env` after `docker compose`) |
|---|---|
| See what's running | `docker compose ps` |
| Read the API log | `docker compose logs backend --tail 100` |
| Restart everything | `docker compose restart` |
| Stop (data is kept) | `docker compose down` |
| Make someone staff | `docker compose exec backend python -m scripts.set_role someone@sjp.ac.lk cgu` |
