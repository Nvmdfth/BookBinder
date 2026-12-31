# Product Requirements Document (PRD)

## Project: BookBinder (v2.0)

**Date:** December 2026 (v1.0: May 2026)

**Stack:** React, Express.js, PostgreSQL, Docker

**Target:** Multi-role, mobile-first home library management

This describes the app as it is built. Requirement numbers from v1.0 are unchanged, because the code and tests refer to them; 4.5 onwards is new. [What changed since v1.0](#7-changes-since-v10) is at the end.

---

## 1. Executive Summary

### 1.1. Purpose

BookBinder is an open-source, self-hosted web app for cataloguing, tracking and finding the physical books in a home or institution. It connects what a book is with where the copy actually stands, who has borrowed it, and whether it has been read.

### 1.2. Scope

One Docker Compose deployment with two containers: the app (an Express REST API that also serves the React single-page app) and PostgreSQL. What sets it apart: phone-first use, camera barcode scanning with no setup, one shared catalogue behind everyone's shelves, detailed control over who sees what, and shelves that stay readable without a signal.

---

## 2. User Roles & Permissions

Permissions are enforced in backend middleware and mirrored in the frontend's routes.

| Capability | Guest | User | Admin |
| --- | --- | --- | --- |
| See the sign-in page | Yes | Yes | Yes |
| Create an account | *Conditional* | n/a | n/a |
| Change own profile, password and two-step sign-in; delete own account | No | Yes | Yes |
| Create, read, update and delete own shelves | No | Yes | Yes |
| Scan books and record where they are | No | Yes | Yes |
| Track reading and loans; export and import books | No | Yes | Yes |
| Share own shelves by email or link | No | Yes | Yes |
| Invite people who have no account | No | *Conditional* | Yes |
| Change system settings | No | No | Yes |
| Manage accounts, use the app as another user | No | No | Yes |
| Clear unused catalogue records | No | No | Yes |
| Read the activity log; make and restore backups | No | No | Yes |

*Guests can create an account when `allow_open_registration` is on, or with an invite link that allows it. Users can invite people without accounts when `allow_member_invites` is on.*

---

## 3. System Architecture & Data Flow

### 3.1. Infrastructure Topology

```
            Phone or desktop browser
                      │
                      │ HTTPS, through a reverse proxy
                      │ or tunnel (plain HTTP works on a LAN)
                      ▼
   ┌──────────────── Docker Compose ────────────────┐
   │                                                │
   │   ┌────────────────────────────────────────┐   │
   │   │ app                                    │   │        Google Books
   │   │ Express: REST API + built React SPA    │───┼──────► Open Library
   │   └───────────────────┬────────────────────┘   │        SMTP (optional)
   │                       │                        │
   │                       ▼                        │
   │   ┌────────────────────────────────────────┐   │
   │   │ db: PostgreSQL 16 (no published port)  │   │
   │   └────────────────────────────────────────┘   │
   │                                                │
   │   Kept outside the containers: database,       │
   │   profile pictures, scheduled backups          │
   └────────────────────────────────────────────────┘
```

HTTPS is not provided by the app. Camera scanning, installing and offline use need it, because browsers require a secure connection for them.

### 3.2. Core Workflows

#### 3.2.1. Ingestion Pipeline

A scan checks the local catalogue before any outside service, to be quick and to respect their rate limits.

1. Read the barcode and check its checksum.
2. Look for it in the catalogue: by ISBN, or for a shop barcode (UPC) by the book it was taught.
3. If it is not there, ask Google Books, then Open Library, and save the result.
4. If nobody knows it, offer the form to type it in. A UPC entered this way is remembered for the next scan.
5. Say whether the reader already owns it, then put the copy on a shelf.

Series and genre are filled in afterwards, in the background, so a scan never waits for them.

#### 3.2.2. Social Authorization Pipeline

For each request about a shelf:

1. The owner has full access.
2. Otherwise look for a row in `shelf_shares`. If there is one, apply its scope: `view` or `collaborator`.
3. Otherwise answer `403 Forbidden`.

If the owner's account is disabled, nobody else can open the shelf.

---

## 4. Functional Requirements

### 4.1. Mobile-First Responsive User Interface (UI)

* **Req 4.1.1 — Layout:** Designed for phones first, with a bottom bar in thumb reach and scanning at its centre. Wider screens reflow into grids with a top bar. Every action is a visible button or menu item; nothing depends on a gesture. Escape closes the front dialog, and focus stays inside it.
* **Req 4.1.2 — Themes:** Light and dark, with five accent palettes, remembered per account.
  * Signed-out pages and accounts with no saved theme follow `prefers-color-scheme`.
  * Dark uses `#121212` and `#1e1e1e`, and text meets WCAG AA contrast (4.5:1).
* **Req 4.1.3 — Barcode scanner:** In the browser, through `html5-qrcode`.
  * A guide box shows where to hold the barcode.
  * It asks for the rear camera exactly, then as a preference, then takes any camera.
  * A valid ISBN-10 or ISBN-13 gives a short vibration (`navigator.vibrate(100)`) and a tone.
* **Req 4.1.4 — Plain words:** Messages say what happened and what to do next, inside the page rather than in browser pop-ups. Removing books and returning loans can be undone; actions that cannot be undone ask first.

### 4.2. Data & Ingestion

* **Req 4.2.1 — One catalogue:** Books are stored once and shared. Copies point to them.
* **Req 4.2.2 — Main tables:**

| Table | Holds |
| --- | --- |
| `users` | Accounts, password hashes, role, theme, two-step sign-in |
| `books` | The shared catalogue, unique by `isbn` |
| `book_barcodes` | Shop barcodes and the books they were taught |
| `bookshelves` | Each person's shelves, including their wishlist |
| `user_books` | Copies: place, notes, corrections, reading status, dates, rating |
| `loans` | Who has a copy, since when, and when it is due |
| `shelf_shares` | Who else can open a shelf, as `view` or `collaborator` |
| `invites`, `password_resets` | One-time links, stored only as hashes |
| `api_tokens` | Access keys for other programs, stored only as hashes |
| `system_settings` | Instance settings |
| `audit_log` | The activity log |

* **Req 4.2.3 — Places:** `physical_location` is free text of any length, such as "Plastic storage tub under basement workbench". Places already used are suggested.
* **Req 4.2.4 — Corrections:** Someone can correct a book's details on their own copy without changing it for others, and can put the original back.
* **Req 4.2.5 — Many at once:** Several books can be moved, given a place, marked read or removed together. Either all of them change or none do.
* **Req 4.2.6 — In and out:** Import from CSV or JSON, with columns matched automatically and adjustable. Export to CSV.

### 4.3. Social Sharing & Access Control

* **Req 4.3.1 — Isolation:** Someone sees only their own shelves and those shared with them.
* **Req 4.3.2 — View only:** Can see the books, places and notes. Controls that change anything are hidden, and refused by the API. Can see that a book is lent out, but not who has it.
* **Req 4.3.3 — Collaborator:** Can also add, edit, move and remove books, and record reading and loans.
* **Req 4.3.4 — Share links:** An owner can share by the email of an existing account, or with a link that works once, within 7 days.
* **Req 4.3.5 — Leaving:** Someone can leave a shelf that was shared with them.

### 4.4. Security & Administration

* **Req 4.4.1 — Open registration switch:** Sign-up is controlled by `allow_open_registration`, checked on each request.
* **Req 4.4.2 — Closed by default:** It starts as `'false'`. The sign-up page then shows no form, only: *"Public registration is currently disabled on this instance. Please contact your system administrator for access."*
* **Req 4.4.3 — Admin page:** Hidden from other users, with switches for system settings that apply at once.
* **Req 4.4.4 — API guard:** `/api/auth/register` answers `403 Forbidden` while registration is closed.
* **Req 4.4.5 — First admin:** On an empty database, `BOOKBINDER_ADMIN_EMAIL` and `BOOKBINDER_ADMIN_PASS` create the first administrator. They have no effect afterwards.
* **Req 4.4.6 — Invites:** An admin can make a link that creates one account while sign-up is closed. Members can too if `allow_member_invites` is on; it is off by default.
* **Req 4.4.7 — Lost passwords:** By an emailed link where email is set up, or a one-time link from an admin. Resetting a password signs out that account everywhere. `npm run reset-admin` on the server recovers a locked-out administrator.
* **Req 4.4.8 — Two-step sign-in:** Optional, with any authenticator app. A code cannot be used twice. Eight one-time recovery codes are shown once. An admin can turn it off for someone who lost their phone.
* **Req 4.4.9 — Using the app as someone else:** An admin can, to help them. A banner shows it throughout, the changes are logged under both names, and two-step sign-in cannot be changed.
* **Req 4.4.10 — Activity log:** Sign-ins, and changes to accounts, settings and backups. Kept for one year.

### 4.5. Reading & Lending

* **Req 4.5.1 — Reading status:** Want to read, reading or read, with start and finish dates and one to five stars. It belongs to the copy, so people who can edit a shared shelf share it.
* **Req 4.5.2 — Dates are not invented:** A finish date is filled in only for a book that was marked as being read.
* **Req 4.5.3 — Yearly page:** Books finished by month and genre, pages and average rating, for the reader's own shelves. It says how many read books have no date and are not counted.
* **Req 4.5.4 — Lending:** One open loan per copy, with an optional due date. Books out and overdue are listed on the library page.
* **Req 4.5.5 — Series and genre:** Looked up for books with an ISBN, filling blanks only. Shelves can be sorted by series and filtered by genre.
* **Req 4.5.6 — Choosing a book:** The app can pick a random unread book, leaving out those being read or lent out.

### 4.6. Installing & Offline Use

* **Req 4.6.1 — Installable:** Over HTTPS, it can be added to a phone's or computer's home screen.
* **Req 4.6.2 — Reading offline:** The last library seen can be browsed without a connection, including shelves that were never opened on that device. A banner says so.
* **Req 4.6.3 — Changing offline:** Not possible, and the app says so rather than losing the change.
* **Req 4.6.4 — Shared devices:** Saved data is wiped when the signed-in person changes, including when signing out with no connection.

### 4.7. Backups

* **Req 4.7.1 — Scheduled:** Daily by default, or weekly or off. Each file holds the database and profile pictures. The newest 14 are kept.
* **Req 4.7.2 — Failures are noticed:** Admins see a warning on every page if backups fail or stop, and get an email if that is set up.
* **Req 4.7.3 — Restoring:** From the list or a file, after typing a confirmation. Backups made by earlier versions restore too.
* **Req 4.7.4 — Automation:** `/api/admin/backup` returns a PostgreSQL dump for other programs, using an access key that can be cancelled.

---

## 5. Non-Functional Requirements (NFRs)

* **NFR 5.1 — Portability:** Runs on `amd64` and `arm64`. Images for both are published.
* **NFR 5.2 — Data resiliency:** The database and profile pictures live in named volumes and scheduled backups in a host folder, so replacing a container loses nothing. The database schema upgrades itself at start and never drops data.
* **NFR 5.3 — Speed:** Catalogue lookups take under 70 ms. Outside lookups stop after 12 seconds and offer the form to type the book in.
* **NFR 5.4 — Sessions:** A signed token in an HttpOnly, SameSite=Strict cookie, lasting 30 days. It is also Secure whenever the connection is HTTPS; on plain HTTP a browser would discard a Secure cookie. Changing a password ends every session.
* **NFR 5.5 — Abuse protection:** Sign-in, sign-up, reset and admin endpoints are rate limited per address. Passwords need at least 10 characters. Requests from other sites are refused.
* **NFR 5.6 — Secrets:** The app does not start without a database password and a session key. One-time links, recovery codes and access keys are stored only as hashes.
* **NFR 5.7 — Delivery:** Every change to `main` runs lint and all tests. The image is then built and started on each architecture, and published only if all of that passes.

---

## 6. Not Included

* **Single sign-on.** Waiting until someone needs it.
* **Swipe-to-reveal menus.** In v1.0; dropped because hidden gestures are hard to discover and harder for some people to use. Buttons do the same.
* **A built-in HTTPS proxy.** The v1.0 design had Nginx in the stack. Self-hosters usually have a proxy or tunnel already.
* **Changing books offline.** Offline use is for looking.

---

## 7. Changes Since v1.0

* **Added:** 4.1.4, 4.2.4–4.2.6, 4.3.4, 4.3.5, 4.4.6–4.4.10, all of 4.5, 4.6 and 4.7, and NFR 5.5–5.7.
* **Changed:** one app container instead of separate frontend, backend and Nginx (3.1); swipe menus dropped (4.1.1); the Secure cookie flag follows the connection (NFR 5.4).
