const router = require('express').Router();
const db = require('../database');
const { requireAdmin } = require('../lib/auth');
const { EVENT_SELECT } = require('../lib/seats');

router.use(requireAdmin);

const topCounts = (column) => db.prepare(`
  SELECT ${column}, COUNT(*) AS count FROM registrations WHERE status = 'CONFIRMED'
  GROUP BY ${column} COLLATE NOCASE ORDER BY count DESC, ${column} LIMIT 6
`).all();

router.get('/summary', (req, res) => {
  const totals = db.prepare(`
    SELECT COUNT(*) AS registrations, COALESCE(SUM(r.checked_in), 0) AS checkedIn,
      COALESCE(SUM(e.registration_fee), 0) AS fees
    FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.status = 'CONFIRMED'
  `).get();
  const events = db.prepare(`${EVENT_SELECT} ORDER BY e.date_time, e.title`).all();

  res.json({
    success: true,
    data: {
      kpis: {
        total_events: events.length,
        total_capacity: events.reduce((sum, event) => sum + event.max_capacity, 0),
        total_registrations: totals.registrations,
        total_waitlisted: events.reduce((sum, event) => sum + event.waitlist_count, 0),
        total_checked_in: totals.checkedIn,
        checkin_percentage: totals.registrations ? Math.round((totals.checkedIn / totals.registrations) * 100) : 0,
        expected_fees: totals.fees
      },
      department_breakdown: topCounts('department'),
      college_breakdown: topCounts('college'),
      event_stats: events
    }
  });
});

const CSV_COLUMNS = [
  ['Registration ID', 'id'], ['Event', 'event_title'], ['Category', 'category'], ['Status', 'status'],
  ['Lead Name', 'participant_name'], ['Email', 'email'], ['Phone', 'phone'], ['College', 'college'],
  ['Department', 'department'], ['Year', 'year'], ['Team Name', 'team_name'], ['Team Members', 'members'],
  ['Checked In', 'checked_in'], ['Check-in Time', 'checkin_time'], ['Registered At', 'registration_time']
];

// A leading quote stops spreadsheets from running a cell as a formula.
// Plain phone numbers such as +91 98765 43210 are left alone.
function csvCell(value) {
  const text = String(value ?? '');
  const isFormula = /^[=+\-@\t\r]/.test(text) && !/^\+[\d\s()-]+$/.test(text);
  return `"${(isFormula ? `'${text}` : text).replace(/"/g, '""')}"`;
}

router.get('/export-csv', (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, e.title AS event_title, e.category
    FROM registrations r JOIN events e ON e.id = r.event_id
    ORDER BY r.registration_time DESC, r.rowid DESC
  `).all().map((row) => ({
    ...row,
    members: JSON.parse(row.team_members_json || '[]').map((member) => member.name || member).join('; '),
    checked_in: row.checked_in ? 'Yes' : 'No'
  }));
  const lines = [
    CSV_COLUMNS.map(([header]) => header),
    ...rows.map((row) => CSV_COLUMNS.map(([, key]) => row[key]))
  ].map((cells) => cells.map(csvCell).join(','));

  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.attachment(`pulse-registrations-${new Date().toISOString().slice(0, 10)}.csv`);
  // The byte order mark lets Excel read names in Hindi and other scripts.
  res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
});

module.exports = router;
