const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

test('a version 1 database keeps its data', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-'));
  const file = path.join(folder, 'old.db');
  const old = new Database(file);
  old.exec(`
    CREATE TABLE events (id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
      venue TEXT NOT NULL, date_time TEXT NOT NULL, max_capacity INTEGER NOT NULL, current_registrations INTEGER DEFAULT 0,
      is_team_event INTEGER DEFAULT 0, min_team_size INTEGER DEFAULT 1, max_team_size INTEGER DEFAULT 1,
      registration_fee REAL DEFAULT 0, image_url TEXT, status TEXT DEFAULT 'OPEN', prize_pool TEXT);
    CREATE TABLE registrations (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, participant_name TEXT NOT NULL,
      email TEXT NOT NULL, phone TEXT NOT NULL, college TEXT NOT NULL, department TEXT NOT NULL, year TEXT NOT NULL,
      team_name TEXT, team_members_json TEXT, qr_code_data TEXT NOT NULL,
      registration_time DATETIME DEFAULT CURRENT_TIMESTAMP, checked_in INTEGER DEFAULT 0, checkin_time DATETIME,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE);
    INSERT INTO events (id, title, category, description, venue, date_time, max_capacity, current_registrations)
      VALUES ('E1', 'Old', 'Technical', '', 'Hall', '2026-09-12 02:00 PM', 5, 1);
    INSERT INTO registrations (id, event_id, participant_name, email, phone, college, department, year, qr_code_data)
      VALUES ('REG-TEC-ABC123', 'E1', 'Asha', 'a@example.com', '1', 'C', 'D', '1st Year', 'qr');
  `);
  old.close();

  process.env.DB_PATH = file;
  const db = require('../database');
  expect(db.prepare('SELECT date_time FROM events').all()).toEqual([{ date_time: '2026-09-12T14:00' }]);
  expect(db.prepare('SELECT id, status FROM registrations').all()).toEqual([{ id: 'REG-TEC-ABC123', status: 'CONFIRMED' }]);
  db.close();
  delete process.env.DB_PATH;
  fs.rmSync(folder, { recursive: true });
});
