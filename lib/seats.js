const db = require('../database');

const countSeats = db.prepare(`
  SELECT
    COALESCE(SUM(status = 'CONFIRMED'), 0) AS confirmed,
    COALESCE(SUM(status = 'WAITLISTED'), 0) AS waitlisted
  FROM registrations WHERE event_id = ?
`);

// Brings an event in line with its registrations: moves people up from the
// waitlist while seats are free, then updates the seat count and status.
// Call it inside the transaction that changed the registrations or capacity.
function syncSeats(eventId) {
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  const free = event.max_capacity - countSeats.get(eventId).confirmed;
  let promoted = [];

  if (free > 0 && event.status !== 'COMPLETED') {
    promoted = db.prepare(`
      SELECT id FROM registrations
      WHERE event_id = ? AND status = 'WAITLISTED'
      ORDER BY registration_time, rowid LIMIT ?
    `).all(eventId, free).map((row) => row.id);
    const confirm = db.prepare("UPDATE registrations SET status = 'CONFIRMED' WHERE id = ?");
    promoted.forEach((id) => confirm.run(id));
  }

  const { confirmed } = countSeats.get(eventId);
  let { status } = event;
  if (status === 'OPEN' || status === 'FULL') status = confirmed >= event.max_capacity ? 'FULL' : 'OPEN';
  db.prepare('UPDATE events SET current_registrations = ?, status = ? WHERE id = ?').run(confirmed, status, eventId);
  return { promoted };
}

function getEvent(eventId) {
  return db.prepare(`${EVENT_SELECT} WHERE e.id = ?`).get(eventId);
}

const EVENT_SELECT = `
  SELECT e.*,
    MAX(e.max_capacity - e.current_registrations, 0) AS remaining_seats,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'WAITLISTED') AS waitlist_count,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.checked_in = 1) AS checked_in_count
  FROM events e
`;

function waitlistPosition(registration) {
  if (registration.status !== 'WAITLISTED') return null;
  return db.prepare(`
    SELECT COUNT(*) AS position FROM registrations
    WHERE event_id = @event_id AND status = 'WAITLISTED'
      AND (registration_time < @registration_time
        OR (registration_time = @registration_time AND rowid <= (SELECT rowid FROM registrations WHERE id = @id)))
  `).get({
    id: registration.id,
    event_id: registration.event_id,
    registration_time: registration.registration_time
  }).position;
}

module.exports = { syncSeats, getEvent, waitlistPosition, EVENT_SELECT };
