# DailyTracker

Your personal command center — a single place to track daily activities, articles
you read, short- and long-term to-dos with target dates, goals, a memory store,
notes, inspirational quotes, pictures, important files, and contacts.

- **Backend:** Spring Boot 3 (Java 17) + Spring Data JPA, storing everything in a
  lightweight **SQLite** database.
- **Frontend:** Angular 17 single-page app with a clean dashboard and a page per
  feature.

```
dailytracker/
├── backend/     Spring Boot REST API + SQLite
├── frontend/    Angular SPA
├── extension/   Browser extension: right-click to save a link
└── README.md
```

## Features

| Area           | What it does                                                        |
|----------------|---------------------------------------------------------------------|
| Accounts       | Sign up, then edit your name, username, password, and profile photo  |
| Admin          | Admins list accounts, reset passwords, grant admin, and reclaim disk space |
| Calendar       | Shared scheduling with recurring events, invites, and a free/busy view |
| Dashboard      | At-a-glance stats, upcoming tasks, active goals, today's log, a quote |
| Second Brain   | A living 3D brain of your notes, memories, bookmarks, goals, to-dos and contacts — linked thoughts, consciousness, fading memories, and ideas it dreams up |
| Activities     | Log daily activities with category, date, and duration              |
| Bookmarks      | Save links you read with source, notes, tags, and favorites         |
| To-Dos         | Short/long-term tasks with priority, status, and target date        |
| Goals          | Track progress (0–100%) and status toward a target date             |
| Memory Store   | Things you don't want to forget; pin the important ones             |
| Notes          | Free-form notes with tags                                           |
| Quotes         | Inspirational quotes with author/source and favorites               |
| Pictures       | Upload many at once, organize into folders, view in a prev/next lightbox |
| Files          | Upload important documents; download any time                       |
| Contacts       | People & connections with search                                    |

## Prerequisites

- **Java 17+** and **Maven 3.9+** (`java -version`, `mvn -version`)
- **Node 18+** and **npm** (`node --version`)

## Running it (two terminals)

### 1. Backend — http://localhost:8080

```bash
cd backend
mvn spring-boot:run
```

On first run it creates `backend/data/` containing the SQLite database
(`dailytracker.db`), uploaded `files/`, and `pictures/`. Schema is created
automatically, and a few **sample rows** are seeded into any empty table so the
app isn't blank (disable with `dailytracker.seed.enabled=false`).

### 2. Frontend — http://localhost:4200

```bash
cd frontend
npm install      # first time only
npm start
```

Open **http://localhost:4200**. The dev server proxies all `/api` calls to the
backend on port 8080 (see `frontend/proxy.conf.json`), so there's nothing else to
configure.

## Accounts & multi-user

DailyTracker is multi-user: every family member signs up with a **username and
password** (any simple word or number — no complexity rules) and gets their own
private dashboard, activities, bookmarks, todos, goals, memory, notes, quotes,
pictures, files, and contacts. Auth is **session-cookie based** (Spring Security +
BCrypt); one user can never see another's data.

> [!IMPORTANT]
> **The first account to sign up claims all pre-existing data.** When you turn on
> multi-user for the first time, the original single-user rows (your current
> bookmarks, todos, etc.) have no owner. Whoever signs up **first** inherits them —
> so create **your own** account first, then have family members sign up.

Endpoints: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`,
`GET /api/auth/me`. Signup is open (anyone who can reach the app can register).

### Roles (admin)

Every account has a role — **USER** or **ADMIN**. Admins get an extra **Admin**
entry in the sidebar (hidden for everyone else) leading to a screen that lists all
accounts and, for each one:

- **disk space used**, split into files / photos / videos with item counts,
- **set a new password** (no need to know the old one),
- **grant or revoke the admin role**,
- **clear all files, photos, videos — or everything** — to free disk space.

> [!WARNING]
> Clearing a user's uploads deletes both the database rows **and** the bytes on
> disk. It cannot be undone, so the UI asks for confirmation first.

Two guard rails: you cannot remove your own admin role, and the last remaining
administrator cannot be demoted.

`dailytracker.admin.username` (env `DT_ADMIN_USERNAME`, default `raghav`) names the
account that is made admin on startup. It applies to accounts that have no role yet
— i.e. those created before roles existed — and as a lockout guard when the database
contains no administrator at all; on a brand-new install the first account to sign
up becomes the admin. Everything under `/api/admin/**` requires `ROLE_ADMIN` and
returns **403** otherwise, so the API is enforced independently of the hidden menu.

Each member can edit their own account on the **Profile** page (sidebar → your name):
change display name, username, and password, and upload a **profile photo** that
shows on the dashboard and in the sidebar. Backed by `PUT /api/profile`,
`PUT /api/profile/password`, `POST/DELETE /api/profile/avatar`, and the photo is
served from `GET /api/users/{id}/avatar`.

## Shared calendar

The **Calendar** page is Outlook-style scheduling. Each person keeps their own
schedule; when planning a family event you **invite** other members and click
**View everyone's schedule** to open a scheduling assistant: a per-member timeline
of everyone's events, suggested **times when everyone is free**, and live conflict
flagging for your proposed slot.

Events can **repeat** — daily, weekly, monthly, or yearly, with an optional end
date. Only the master event is stored; occurrences are expanded on the fly, and
editing or deleting a repeating event applies to the whole series.

Backed by `/api/calendar/events`, `/api/calendar/schedule`, and `/api/users`.

## Second Brain

Open **Second Brain** in the sidebar. Everything you save in Notes, Memory Store,
Bookmarks, Goals, To-Dos and Contacts becomes a *thought* in a per-user brain (the
first visit builds it from your existing data), and every later create/edit/delete
flows in automatically.

- **Three zoom levels.** A turning, translucent 3D human brain (three.js) — real cortical
  anatomy with cerebellum and brainstem — where every thought is a neuron seated in the
  grey matter of its topic *region* and links are curved axon fibres. Regions light up → click a region for a graph of its thoughts → click any thought for its
  neighbourhood, with *why* each link exists. The breadcrumb is your train of thought.
- **Synapses.** Links come from similar meaning (on-device embeddings), shared tags,
  people you mention, thoughts you open together (Hebbian learning), dreams, and links
  you draw yourself.
- **Consciousness.** Opening, editing or asking about a thought activates it; energy
  spreads to its neighbours and decays over hours. The most active handful is working
  memory, narrated in one sentence. Due to-dos and active goals enter it each morning.
- **Forgetting curve.** Each recall makes a memory stronger and more stable; important
  memories you haven't touched in a while show up under **Fading**.
- **Sleep.** Nightly (03:30, or **Sleep now**) the brain prunes unused links,
  re-clusters and names regions, moves new thoughts out of the hippocampus, dreams, and
  writes a morning brief.
- **Dreams.** It fuses pairs of memories that *partially* overlap — across regions,
  favouring strong, active or fading ones — into new ideas. Keep them, turn them into a
  to-do / goal / note, or dismiss them. **Dream from here** does it on demand.
- **Brain dump (🎙).** Talk freely — tasks, ideas, memories, things about yourself. The
  brain splits the transcript into to-dos (with due dates), notes, memories, goals and
  thoughts, plus facts *about you*; you review and edit before anything is saved.
- **Talk to it.** Tap the mic in the Ask bar to start a hands-free conversation: it listens,
  answers out loud, then listens again on its own. Say “bye” (or tap End, or stay quiet) to
  finish; tap the mic while it's speaking to cut in. It never starts listening by itself.
  It remembers the last few exchanges. It knows today's date and time, your
  name, what's due and your goals, and everything in the **You** tab — facts it learned
  from brain dumps, which you can edit. Without a model it still answers the basics.

**Natural voice.** For a fluid, human-sounding voice instead of the browser's robotic one,
run `backend/tts/setup.sh` once (installs the open Kokoro neural voice, ~350 MB, into
`backend/data/tts`) and restart. It runs on the server — nothing leaves your machine —
and you can pick a voice and speed in the brain's ⚙ settings. Delete `backend/data/tts` to remove it.

**Talking face.** The same setup script downloads two 3D avatars (Ava and Max, from the
open-source TalkingHead project — free for non-commercial use). During a conversation a
video-call-style card shows the face lip-syncing the natural voice, blinking, keeping eye
contact while you talk and glancing away while it thinks. Answers stream in, so it starts
speaking after the first sentence. Choose a face (or none) in ⚙ settings.

**Your own face.** In ⚙ → Face → *Upload your own face*, upload a `.glb` avatar — e.g. one
made from selfies at [avaturn.me](https://avaturn.me) (Type 2 avatar, download as GLB). The
app checks it has a humanoid rig and lip-sync shapes and explains what's missing if not.
Uploaded faces are private to your account and can be renamed or deleted.

Listening uses the browser's Web Speech API (Chrome, Edge, Safari). Browsers only allow the
microphone on `localhost` or HTTPS, so from another device on the network you'll need to
serve the app over HTTPS (typing still works everywhere). Chrome and Edge transcribe
speech in their cloud.

The cortex is FreeSurfer's *fsaverage5* average brain surface (as redistributed by
[nilearn](https://github.com/nilearn/nilearn)), baked into `frontend/src/assets/brain/cortex.bin`
by `frontend/scripts/build-brain-mesh.py`.

**Privacy / models.** Embeddings (all-MiniLM-L6-v2) always run inside the backend.
Generation is opt-in per user in the brain's ⚙ settings: **Off**, **Claude** (thought text
is sent to Anthropic; uses the user's own key or the server's `ANTHROPIC_API_KEY`), or
**Ollama** (fully local). A personal Claude key is stored in the SQLite database.

**Demo account.** Start the backend once with `DT_DEMO_USER=true` to create `iris`
(initial password `curious-mind-2026`) — Dr. Iris Calloway, a fictional polymath researcher with ~75
interlinked notes, memories, papers, goals, to-dos and contacts. If Ollama is running,
her brain dreams out of the box.

## Save links from your browser (extension)

The `extension/` folder is a browser extension that adds a **right-click → "Save to
DailyTracker"** menu on any page or link, plus a toolbar button to save the current
tab. Saved links land in **Bookmarks** (title auto-derived from the URL when
none is available).

Quick install (Chrome / Edge / Brave):

1. In the app, open **Profile** (bottom of the sidebar) → **Browser extension** →
   **Download extension (.zip)** and unzip it. (Or load the `extension/` folder
   directly from this repo.)
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**,
   and select the unzipped folder.
3. Copy your **API token** from the same Profile page and paste it into the
   extension popup so saves land under your account. Because the app requires
   login, the extension can't save without this token.

See [`extension/README.md`](extension/README.md) for Firefox steps and configuration.

## REST API

All endpoints are under `/api`. Standard CRUD unless noted.

All `/api/**` endpoints (except `/api/auth/signup` and `/api/auth/login`) require
an authenticated session cookie, or an `X-DT-Token: <apiToken>` header (used by the
browser extension).

| Resource   | Base path        | Notes                                              |
|------------|------------------|----------------------------------------------------|
| Auth       | `/api/auth`      | `signup`, `login`, `logout`, `me`                  |
| Users      | `/api/users`     | Family members (for calendar invites)              |
| Admin      | `/api/admin`     | `GET users`; `PUT users/{id}/password`, `PUT users/{id}/role`, `DELETE users/{id}/storage/{files\|pictures\|videos\|all}` — ADMIN only |
| Calendar   | `/api/calendar`  | `events`, `schedule?userIds=`, event CRUD          |
| Activities | `/api/activities`| `?date=YYYY-MM-DD` filter                          |
| Bookmarks  | `/api/articles`  | `?favorites=true` filter (endpoint keeps its name) |
| To-Dos     | `/api/todos`     | `?horizon=SHORT_TERM\|LONG_TERM`, `?status=…`      |
| Goals      | `/api/goals`     | `?status=ACTIVE\|ACHIEVED\|PAUSED\|DROPPED`        |
| Memories   | `/api/memories`  |                                                    |
| Notes      | `/api/notes`     |                                                    |
| Quotes     | `/api/quotes`    | `?favorites=true` filter                           |
| Contacts   | `/api/contacts`  |                                                    |
| Files      | `/api/files`     | `POST` multipart upload; `GET /{id}/download`      |
| Pictures   | `/api/pictures`  | `POST` multipart upload; `GET /{id}/raw` (inline)  |
| Brain      | `/api/brain`     | `overview`, `consciousness`, `brief`, `regions/{id}/graph`, `thoughts/{id}` (+ `/graph`, `/activate`, `/dream`), `POST thoughts`, `synapses`, `insights` (+ `/{id}/feedback`), `fading`, `events?after=`, `POST sleep`, `POST ask` (+ `/stream`, server-sent events), `avatars` (+ upload/rename/delete), `voice`, `POST dump` (+ `/commit`), `self` (CRUD), `settings` |

Example:

```bash
curl -X POST http://localhost:8080/api/todos \
  -H "Content-Type: application/json" \
  -d '{"title":"Ship v1","horizon":"SHORT_TERM","priority":"HIGH","targetDate":"2026-08-20"}'
```

## Configuration

Backend settings live in `backend/src/main/resources/application.properties` and can
be overridden with environment variables:

| Variable            | Default                     | Purpose                       |
|---------------------|-----------------------------|-------------------------------|
| `DT_DB_PATH`             | `./data/dailytracker.db` | SQLite database file location  |
| `DT_FILES_PATH`          | `./data/files`           | Uploaded files directory       |
| `DT_PICTURES_PATH`       | `./data/pictures`        | Uploaded pictures directory    |
| `DT_AVATARS_PATH`        | `./data/avatars`         | Profile photo directory        |
| `DT_ADMIN_USERNAME`      | `raghav`                 | Account granted ADMIN on startup |
| `dailytracker.seed.enabled` | `true`                | Seed sample data into empty tables |
| `ANTHROPIC_API_KEY`      | *(none)*                 | Server-wide Claude key for brains that opt into Claude |
| `DT_CLAUDE_MODEL`        | `claude-opus-5`          | Claude model used for dreams, naming and answers |
| `DT_OLLAMA_URL`          | `http://localhost:11434` | Ollama server for brains that opt into Ollama |
| `DT_OLLAMA_MODEL`        | `llama3.2`               | Default Ollama model |
| `DT_BRAIN_SLEEP_CRON`    | `0 30 3 * * *`           | When brains sleep (consolidate + dream) |
| `DT_DEMO_USER`           | `false`                  | Create the `iris` demo account if missing |

## Production build (single self-contained jar)

The `prod` Maven profile builds the Angular app and bundles it into the backend
jar's static resources, so **one jar serves both the API and the UI on port 8080**:

```bash
cd backend
mvn -Pprod clean package
java -jar target/dailytracker-backend-1.0.0.jar
# open http://localhost:8080
```

> [!IMPORTANT]
> **When the app is used on port 8080, the UI is the *bundled* Angular build, not the `ng serve` dev server.**
> After editing any **frontend** code you must rebuild the SPA into the jar and restart it —
> otherwise 8080 keeps serving the stale UI:
>
> ```bash
> cd backend && mvn -Pprod clean package && java -jar target/dailytracker-backend-1.0.0.jar
> ```
>
> Pitfalls:
> - A plain `mvn package` (without `-Pprod`) does **not** rebuild the frontend — it reuses whatever
>   static files already sit in `target/classes/static`, so your frontend changes won't appear.
> - `ng serve` / hot-reload on **4200** has no effect on **8080**; they are separate builds.
> - Backend-only changes still need the jar rebuilt and restarted (plain `mvn package` is fine there).
> - For a fast frontend edit/refresh loop, use the dev server on **4200** instead (see "Running it").

The profile uses the `frontend-maven-plugin` to install a local Node, run
`npm install` + `npm run build` in `../frontend`, and copy `dist/frontend/browser`
into the jar. A `SpaForwardController` forwards client-side routes (e.g. `/todos`)
to `index.html` so browser refreshes work. No proxy is needed in this mode — the
SPA and API share one origin.

To build the two halves separately instead:

```bash
cd frontend && npm run build       # → frontend/dist/frontend/browser
cd backend  && mvn clean package   # → target/dailytracker-backend-1.0.0.jar (API only)
```

## Notes

- CORS for the Angular dev server is configured in
  `backend/src/main/java/com/dailytracker/config/WebConfig.java`.
- The `data/` directory, `node_modules/`, and build outputs are git-ignored.
- This app is designed for a single local user; there is no authentication layer.
  Add Spring Security if you deploy it somewhere shared.
