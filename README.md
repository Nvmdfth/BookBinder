<div align="center">

<img src="frontend/public/icon-192.png" alt="" width="84">

# BookBinder

**Know every book you own, and exactly where it is.**

An open-source home library you host yourself. Scan a barcode, say which shelf it went on, and find it again years later.

[![Build](https://github.com/Nvmdfth/BookBinder/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/Nvmdfth/BookBinder/actions/workflows/build.yml)
![Runs on Intel, AMD and ARM](https://img.shields.io/badge/runs%20on-amd64%20%7C%20arm64-1c2b8f)
![Docker Compose](https://img.shields.io/badge/docker-compose-1c2b8f?logo=docker&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/postgresql-16-1c2b8f?logo=postgresql&logoColor=white)
[![MIT licence](https://img.shields.io/badge/licence-MIT-1c2b8f)](LICENSE)

[Features](#features) · [Get started](#get-started) · [Updating](#updating) · [Backups](#backups) · [Development](#development)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.webp"><img src="docs/screenshots/hero-light.webp" alt="BookBinder on a computer, showing a library as a row of illustrated book spines, and on a phone, showing the covers on one shelf" width="100%"></picture>

</div>

## Features

<table>
<tr>
<td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/scan-dark.webp"><img src="docs/screenshots/scan-light.webp" alt="Scanning a barcode on a phone. The app found Frankenstein and asks whether it is the right book" width="100%"></picture></td>
<td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/shelf-dark.webp"><img src="docs/screenshots/shelf-light.webp" alt="A shelf on a phone, with filters for reading status and place above a grid of covers" width="100%"></picture></td>
<td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/book-dark.webp"><img src="docs/screenshots/book-light.webp" alt="One book on a phone, with its reading status, dates and five-star rating" width="100%"></picture></td>
<td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/reading-dark.webp"><img src="docs/screenshots/reading-light.webp" alt="A year of reading on a phone: 14 books, 5,602 pages, and a chart by month" width="100%"></picture></td>
</tr>
<tr>
<td align="center" valign="top"><b>Scan it</b><br>The details fill themselves in</td>
<td align="center" valign="top"><b>Shelve it</b><br>Filter by row, box or room</td>
<td align="center" valign="top"><b>Read it</b><br>Dates, stars, notes and loans</td>
<td align="center" valign="top"><b>Look back</b><br>Your reading, year by year</td>
</tr>
</table>

### Cataloguing

- **Scan with your phone's camera.** Books are looked up in your own catalogue first, then Google Books and Open Library.
- **"Do I already own this?"** Every scan answers that before asking where to put the book, so it works in a bookshop too.
- **Old paperbacks count.** Type in a book with a shop barcode (UPC) once, and the next scan knows it.
- **Places in your own words**, from "Row 2, left" to "Plastic tub under the workbench".
- **Your corrections stay yours.** Fix a title or cover on your copy without changing anyone else's.
- **Work in bulk.** Move, place, mark or remove many books at once, and import or export a spreadsheet (CSV).

### Living with your books

- **Reading:** want to read, reading or read, with dates, stars and yearly totals.
- **Lending:** who has it, when it is due back, and what is overdue.
- **Series and genre**, filled in for you in the background.
- **Can't decide?** Let it pick an unread book.
- **A wishlist** that stays out of your totals.

### Sharing a household

- **Share a shelf** to look at or to edit together, by email or with a link that works once.
- **Works without a signal.** Install it on your phone, and the last library it saw stays readable offline. Changes wait for a connection.
- **Private by default.** Sign-up is closed unless you open it, and nobody sees a shelf you haven't shared.

### Running it

- **Backs itself up** every day, pictures included, and warns you if that stops.
- **Two-step sign-in**, password reset links and an activity log.
- **Two containers**, a database and the app, small enough for a Raspberry Pi.

### Five colours, light and dark

It follows your device until you choose. Books without a cover get one drawn for them, so no shelf is ever a wall of blanks.

<div align="center">
<img src="docs/screenshots/colours.webp" alt="The library page in five colours: blue, aubergine, green, brown and red" width="100%">
</div>

## Get started

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

**1. Download it and make your settings file**

```bash
git clone https://github.com/Nvmdfth/BookBinder.git
cd BookBinder
cp .env.example .env
```

**2. Fill in `.env`.** Set `POSTGRES_PASSWORD` and `JWT_SECRET` to long random values (`openssl rand -hex 32` makes one), and choose the email and password for the first admin account.

**3. Start it**

```bash
docker compose up -d
```

Open **http://localhost:5000** and sign in. To let someone else in, use **Admin → Invite someone**, or share a shelf with a link.

> [!IMPORTANT]
> Phones only allow the camera, installing and offline use over **https**. Put BookBinder behind a reverse proxy or a tunnel, such as Caddy or Cloudflare Tunnel, to use them. Everything else works over plain http at home.

<details>
<summary><b>All settings</b></summary>

<br>

| Variable | Why it matters |
|---|---|
| `POSTGRES_PASSWORD` | The database password. It is fixed when the database is first created: changing it later also needs `ALTER USER` inside Postgres. |
| `JWT_SECRET` | Signs session cookies. Use a long random value, and don't change it afterwards — every existing session dies when you do. |
| `BOOKBINDER_ADMIN_EMAIL` / `_PASS` | Seeds the first administrator, and **only** on a genuinely empty database. See [Administrator access](#administrator-access). |
| `GOOGLE_BOOKS_API_KEY` | Optional but recommended. Without it, wildcard searches hit Google's unauthenticated rate limit and start returning `429`. |
| `TRUST_PROXY_HOPS` | How many reverse proxies sit in front of the app. `1` (the default) suits a Cloudflare Tunnel or a single nginx; use `0` when the port is reachable directly. Getting this wrong matters: see the next section. |
| `BACKUP_PATH` | The folder for scheduled backups. Ideally on another disk. |
| `APP_URL`, `SMTP_*` | Optional. The address people use, and an email account to send from, so they can reset their own passwords. Without them an admin makes reset links instead. |
| `RATE_LIMIT_AUTH_MAX` / `_ADMIN_MAX` | Requests allowed per client IP per 15 minutes before a `429`. Defaults: 10 for `/api/auth/*`, 60 for `/api/admin/*`. |
| `PORT` | The port on your machine. Default: `5000`. |
| `BOOKBINDER_TAG` | The version to run. Default: `latest`. See [Updating](#updating). |

</details>

<details>
<summary><b>Setting <code>TRUST_PROXY_HOPS</code> correctly</b></summary>

<br>

The rate limiters identify a client by `req.ip`, and Express derives that from `X-Forwarded-For` — a header the client writes. This setting is what tells Express how much of it to believe.

Set it to the number of proxies actually in front of the container. Too high and a client can forge the header to mint a fresh rate-limit budget on every request, defeating the throttle entirely; too low and every request appears to come from your proxy, so one attacker locks out everybody.

Note that `docker-compose.yml` publishes port 5000 on the host. If that port is reachable from anywhere other than your tunnel, either set `TRUST_PROXY_HOPS=0` or bind the mapping to `127.0.0.1:${PORT}:5000` so only the local tunnel can reach it.

</details>

## Updating

GitHub tests every change to `main`, then builds the container, starts it, and publishes it for Intel, AMD and ARM machines as `ghcr.io/nvmdfth/bookbinder`.

If you run [Watchtower](https://containrrr.dev/watchtower/), it installs new versions by itself: the label on `app` in `docker-compose.yml` allows it. Set that to `false` to choose when. To update by hand, make a backup (Admin → Backups), then:

```bash
git pull
docker compose pull app && docker compose up -d --no-deps app
```

**To go back**, set `BOOKBINDER_TAG` in `.env` to the full commit ID of an earlier version and run the second line again. It stays on that version until you change it back to `latest`. If the newer version changed the database, restore the backup you made too.

To run your own changes, `docker compose up -d --build` builds from this folder.

`scripts/watchdog.sh` is an optional auto-updater for a self-hosted box: it polls the remote branch every 60s and rebuilds the stack only when a new commit lands. Set `PROJECT_DIR` and `BRANCH` inside it before use.

## Administrator access

`BOOKBINDER_ADMIN_EMAIL` and `BOOKBINDER_ADMIN_PASS` seed the first administrator, and only ever on a **genuinely empty** database — the seeding step is skipped as soon as any user exists. Changing the password in the app is therefore permanent: restarting the stack will not revert it, and editing `.env` afterwards has no effect on an existing install.

**To change your own password**, sign in and open **You**, then "Email and password".

**If nobody can sign in** — a forgotten password, or an administrator who disabled their own account — recover from the host:

```bash
docker compose exec app npm run reset-admin
```

It prompts for the new password (twice, without echoing, so it stays out of your shell history) and resets the account named by `BOOKBINDER_ADMIN_EMAIL`. Two-step sign-in is turned off for it too, in case the phone is what was lost. To target a different account:

```bash
docker compose exec app npm run reset-admin -- --email someone@example.com
```

The tool never creates an account: an address it does not recognise is an error, so a typo cannot quietly mint a second administrator. It re-enables the account if it was disabled, and signs out every existing session for it.

## Backups

**BookBinder backs itself up.** Once a day it writes one file holding the database and everyone's pictures to `BACKUP_PATH` (`./backups` unless you set it), and keeps the newest 14. Admin → Backups shows when the last one was made, warns admins anywhere in the app if they stop working, and lets you download one, go back to one, or change how often they run.

Two things to know:

* **A backup on the same disk goes with the disk.** Point `BACKUP_PATH` at another one, or download a copy now and then.
* **Each file holds every account**, including password hashes. Keep it as private as the database.

Restoring replaces everything, so it asks you to type a word first. It accepts these files and the database-only `.dump` files below. Files from the API contain the database only, without pictures.

<details>
<summary><b>Where the data lives</b></summary>

<br>

Your data lives in two named Docker volumes:

* **`bookbinder-pg-data`** — the Postgres cluster (books, shelves, users, everything relational).
* **`bookbinder-uploads-data`** — avatar images.

On a Linux host you'll find them under `/var/lib/docker/volumes/<name>/_data`. Both volumes survive `docker compose down`, container restarts, and image rebuilds — the only thing that destroys them is `docker compose down -v`.

</details>

<details>
<summary><b>What restoring does</b></summary>

<br>

Restoring replaces every row in the database. Alongside the file, the restore endpoint requires a `confirm=REPLACE_ALL_DATA` field — without it, nothing happens. And because restoring rewrites the `users` table too, restoring an archive whose users differ from your current ones will sign you out; signing in again afterward is expected, not a bug.

**Restoring also rewrites `api_tokens`,** since that table is part of the dump like any other. Any token minted after the archive was taken — including, potentially, the very credential the automation used to call the restore endpoint — reverts to whatever tokens existed at backup time and stops working. If a scheduled backup job starts failing with `401` right after a restore, make a fresh key on the Admin page; this is expected, not a sign the restore went wrong.

**Older backups restore too.** The restore clears the database and rebuilds it from the archive, then adds anything newer versions need. It all happens as one transaction, so if any part fails your current data is left as it was.

</details>

<details>
<summary><b>Fetching backups from another program</b></summary>

<br>

This is only for fetching backups from another program. Make an access key under Admin → Backups, then point anything that can send a header and save a response body at the endpoint. The whole contract is four lines:

| | |
|---|---|
| **Request** | `GET /api/admin/backup` |
| **Auth** | `Authorization: Bearer bb_...` |
| **Success** | `200`, and the body *is* the `.dump` archive |
| **Failure** | `500` with a JSON error body — never a truncated file |

Branch on the status code; there's no need to inspect the downloaded bytes to know whether the backup succeeded. The examples below are three ways to do that, none of them privileged over the others.

**cron + curl**

```bash
0 3 * * * curl -fsS -H "Authorization: Bearer bb_..." \
  -o "/backups/bookbinder-$(date +\%F).dump" \
  https://<host>/api/admin/backup
```

`-f` makes curl exit non-zero on that `500`, so a failed backup is a failed cron job rather than a silent one. Note the escaped `\%` — crontab treats a bare `%` as a newline and the command will fail in a way that is genuinely annoying to diagnose.

**n8n**

```
Schedule Trigger (nightly)
  → HTTP Request
      GET https://<host>/api/admin/backup
      Header: Authorization: Bearer bb_...
      Response format: File
  → Write Binary File (or an S3 / Dropbox / Nextcloud node)
```

Set the HTTP Request node to **continue on fail** if you want the workflow to handle the `500` itself rather than halting — otherwise a failed dump stops the run, which is also a perfectly reasonable way to find out.

**Postman, Insomnia, or any REST client**

Set the `Authorization` header, send, then *Save response → Save to a file*. Worth doing once before you automate anything: it confirms the token works and that what comes back is a real archive. These clients won't run your nightly backup, though — for that, use a scheduler like the two above.

**Access keys are as powerful as an admin password.** A token can download a backup containing every user's row, password hashes included, and can trigger a full restore. Treat it like an admin password: it's shown once at creation and never again, so store it somewhere durable immediately, and revoke it from the console the moment it's no longer needed.

</details>

## Development

| | |
|---|---|
| **Frontend** | React 18, Vite, React Router, `html5-qrcode` |
| **Backend** | Node 22, Express 4 |
| **Database** | PostgreSQL 16. The schema creates and upgrades itself at start |
| **Tests** | Jest, Vitest, Playwright, ESLint with no warnings allowed |

Running outside Docker needs a Postgres reachable on `localhost:5432` — the compose file's `db` service is fine on its own:

```bash
docker compose up -d db

cd backend && npm install && npm run dev     # API on :5000, nodemon
cd frontend && npm install && npm run dev    # Vite on :5173, proxies /api to :5000
```

**Tests**

```bash
cd backend  && npx jest         # unit + route tests, db and child_process mocked
cd frontend && npx vitest run   # component tests, jsdom
cd frontend && npm run lint     # eslint, --max-warnings 0
cd e2e      && npm test         # Playwright against a real stack it builds itself
```

The e2e suite boots and tears down its own containers; see [e2e/README.md](e2e/README.md). `npm run tour` there screenshots every screen and audits contrast.

<details>
<summary><b>Project structure</b></summary>

<br>

```
BookBinder/
├── backend/
│   ├── src/
│   │   ├── db/            init.sql — schema, replayed idempotently on every boot
│   │   ├── middleware/    cookie auth, bearer API tokens, share access, activity log hook
│   │   ├── routes/        one file per area: auth, shelves, books, loans, stats, backups…
│   │   ├── services/      backups, email, activity log, series and genre lookup
│   │   └── utils/         ISBN normalisation, session cookie, token minting
│   ├── scripts/           reset-admin.js
│   └── tests/             Jest + supertest
├── frontend/
│   ├── public/            icons, manifest and sw.js (what is kept offline)
│   └── src/
│       ├── components/    Modal, BarcodeScanner, ScanModal, BookVolume, BackupCard, Layout
│       ├── context/       AuthProvider, ThemeProvider
│       ├── pages/         Dashboard, BookshelfDetails, AdminConsole, ProfileSettings, auth
│       └── tests/         Vitest + Testing Library
├── e2e/                   Playwright suite and design tour
├── docs/screenshots/      the pictures on this page
├── scripts/watchdog.sh    optional auto-deploy poller (see Deployment)
├── docker-compose.yml     app + db, two named volumes, backups folder
└── Dockerfile             two stages: build the SPA, then serve it from Express
```

</details>

## Licence

[MIT](LICENSE). Use it, change it and share it; just keep the licence text with it.
