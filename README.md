# 🎪 PULSE 2026: Real-Time Fest Registration & Management

A full-stack platform for running a college fest: students register for events and get a QR code e-pass, volunteers scan passes at the gate, and organisers manage everything from a live admin dashboard. Every change shows up instantly on all screens through WebSockets.

🔗 **Live demo:** https://real-time-fest-registration-management-3.onrender.com
*(Hosted on Render's free tier, so the first load can take up to a minute.)*

---

## ✨ Features

**For students**
- Browse events by category (hackathons, cultural, esports, workshops)
- Register solo or as a team, with team size limits per event
- Get a **QR code e-pass** after registering, and look it up again later with the pass ID
- Live seat counts, with registration blocked automatically when an event is full
- Duplicate registrations are prevented

**For volunteers (`/scanner.html`)**
- Scan a participant's QR code with the device camera to check them in at the gate
- Manual pass ID entry as a fallback when a QR code can't be read

**For organisers (`/admin.html`)**
- Create, edit and delete events
- Broadcast announcements to everyone currently on the site
- Publish competition winners
- Live stats on registrations and check-ins
- Export all registrations as a **CSV** file

**Real-time updates (Socket.IO):** new registrations, seat counts, check-ins, announcements and winners appear on every open screen without a refresh.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express 5 |
| Real-time | Socket.IO |
| Database | SQLite (better-sqlite3) |
| QR codes | `qrcode` (generation), `html5-qrcode` (camera scanning) |
| Frontend | HTML, CSS, JavaScript |
| Testing | Jest, Supertest |

---

## 📁 Project Structure

```
├── server.js            # Express + Socket.IO server
├── database.js          # SQLite schema and setup
├── routes/
│   ├── events.js        # Event CRUD
│   ├── registrations.js # Registration, capacity and duplicate checks, QR passes
│   ├── checkin.js       # QR verification and gate check-in
│   ├── announcements.js # Announcements and winners
│   └── stats.js         # Dashboard stats and CSV export
├── public/
│   ├── index.html       # Student portal
│   ├── admin.html       # Admin console
│   └── scanner.html     # Volunteer QR scanner
└── tests/               # API tests (Jest + Supertest)
```

---

## 🚀 Run Locally

```bash
npm install
npm start
```

| Page | URL |
|---|---|
| Student portal | http://localhost:3000 |
| Admin console | http://localhost:3000/admin.html |
| QR scanner | http://localhost:3000/scanner.html |

**Run the tests:**
```bash
npm test
```

---

## 👤 Author

**Laxmikant Rakhade** · [LinkedIn](https://www.linkedin.com/in/laxmikant-rakhade2006/) · [GitHub](https://github.com/LaxmikantRakhade)
