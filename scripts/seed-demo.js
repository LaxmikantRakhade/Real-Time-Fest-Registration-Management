// Fills an empty database with made-up registrations for a demo.
require('dotenv').config({ quiet: true });
const { randomBytes } = require('crypto');
const QRCode = require('qrcode');
const db = require('../database');
const { syncSeats } = require('../lib/seats');

const names = ['Aarav Patil', 'Diya Sharma', 'Kabir Joshi', 'Meera Iyer', 'Rohan Deshmukh', 'Sara Khan',
  'Vivaan Gupta', 'Ananya Rao', 'Ishaan Verma', 'Neha Kulkarni', 'Arjun Nair', 'Priya Singh'];
const colleges = ['City Engineering College', 'Lakeside Institute', 'Hilltop University', 'Riverside College'];
const departments = ['CSE', 'IT', 'ECE', 'Mechanical', 'Design'];

async function seed() {
  if (db.prepare('SELECT COUNT(*) AS count FROM registrations').get().count) {
    console.log('There are registrations already, so nothing was added.');
    return;
  }
  const insert = db.prepare(`
    INSERT INTO registrations (id, event_id, participant_name, email, phone, college, department, year,
      team_name, team_members_json, qr_code_data, status, checked_in, checkin_time)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let person = 0;
  for (const [index, event] of db.prepare('SELECT * FROM events').all().entries()) {
    const isFull = index === 3;
    const total = isFull ? event.max_capacity + 3 : Math.round(event.max_capacity * (0.3 + index * 0.08));
    for (let i = 0; i < total; i += 1, person += 1) {
      const id = `REG-${event.category.slice(0, 3).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
      const waiting = i >= event.max_capacity;
      const arrived = !waiting && i % 3 === 0;
      const members = Array.from({ length: event.min_team_size - 1 }, (_, n) => ({
        name: names[(person + n + 1) % names.length], email: ''
      }));
      insert.run(id, event.id, names[person % names.length], `student${person}@example.com`,
        `+91 90000 ${String(person).padStart(5, '0')}`, colleges[person % colleges.length],
        departments[(person * 3) % departments.length], `${(person % 4) + 1}${['st', 'nd', 'rd', 'th'][person % 4]} Year`,
        event.is_team_event ? `Team ${i + 1}` : null, event.is_team_event ? JSON.stringify(members) : null,
        await QRCode.toDataURL(id, { margin: 2, scale: 8 }), waiting ? 'WAITLISTED' : 'CONFIRMED',
        arrived ? 1 : 0, arrived ? new Date().toISOString() : null);
    }
    syncSeats(event.id);
  }
  console.log(`Added ${person} demo registrations.`);
}

seed();
