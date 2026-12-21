# PULSE

A registration platform for college fests. Students get a QR pass, volunteers scan it at the gate, and organisers run everything from a live dashboard.

**Live demo:** https://real-time-fest-registration-management-3.onrender.com (free hosting: the first load can take about a minute)

![Event page](docs/home.png)

| Dashboard | Gate scanner |
|---|---|
| ![Dashboard with sample data](docs/dashboard.png) | <img src="docs/gate.png" alt="Gate scanner on a phone" width="260"> |

## Features

**Students**
- Register alone or as a team, and see seats change live
- Join a waitlist when an event is full. When someone cancels, the next person gets the seat automatically
- Save the QR pass as an image, print it or add the event to a calendar
- Open or cancel a registration later with the pass ID and email

**Volunteers**
- Scan passes with the phone camera or type the pass ID
- Clear warning for used, waitlisted and cancelled passes

**Organisers**
- Create, edit, close and delete events
- Search and filter registrations, undo a check-in, export CSV
- Send announcements and publish results to every open screen

## How it works

| Problem | Solution |
|---|---|
| Many people want the last seat | The seat check and the insert run in one SQLite transaction |
| The same person clicks twice | A unique index allows one active registration per email and event |
| Two gates scan the same pass | A conditional update lets only one of them succeed |
| Live updates could leak personal data | Names go only to signed-in staff. Visitors receive seat counts |
| Pass IDs could be guessed | IDs are random, and opening a pass also needs the matching email |

Staff sign in with a password for one of two roles: `admin` or `volunteer`. Sessions are signed, `HttpOnly`, `SameSite=Strict` cookies, and failed logins are rate limited.

## Tech stack

Node.js, Express 5, Socket.IO, SQLite (better-sqlite3), HTML, CSS and JavaScript. Tests use Jest and Supertest.

## Run locally

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env   # set the two passwords
npm run seed           # optional: sample registrations
npm start
```

| Page | URL |
|---|---|
| Student portal | http://localhost:3000 |
| Dashboard | http://localhost:3000/admin.html |
| Gate scanner | http://localhost:3000/scanner.html |

If a password is not set, a temporary one is printed when the server starts.

```bash
npm test
```

## Configuration

| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password for the dashboard |
| `VOLUNTEER_PASSWORD` | Password for the gate scanner, different from the admin one |
| `SESSION_SECRET` | Keeps staff signed in after a restart |
| `NODE_ENV` | Set to `production` when hosting over HTTPS |
| `DB_PATH` | Database file (default `fest_system.db`) |
| `TRUST_PROXY` | Number of proxies in front of the app in production (default 1) |

Use a persistent disk for `DB_PATH` when hosting. Without one, registrations are lost whenever the server restarts.

## Limits

Fees are shown and collected at the venue; there is no online payment. Passes are not sent by email.

## Author

**Laxmikant Rakhade** · [LinkedIn](https://www.linkedin.com/in/laxmikant-rakhade2006/) · [GitHub](https://github.com/LaxmikantRakhade)
