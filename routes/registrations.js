const router = require('express').Router();
const { randomInt } = require('crypto');
const QRCode = require('qrcode');
const { rateLimit } = require('express-rate-limit');
const db = require('../database');
const check = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireAdmin } = require('../lib/auth');
const { localNow } = require('../lib/time');
const { syncSeats, getEvent, waitlistPosition } = require('../lib/seats');

// Generous, because a whole campus can share one address.
const limit = (count) => rateLimit({
  windowMs: 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : count,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please wait a minute.' }
});
const registerLimit = limit(100);
const lookupLimit = limit(60);

const ID_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createPassId(category) {
  const code = Array.from({ length: 10 }, () => ID_LETTERS[randomInt(ID_LETTERS.length)]).join('');
  return `REG-${category.slice(0, 3).toUpperCase()}-${code}`;
}

function getPass(id) {
  const pass = db.prepare(`
    SELECT r.*, e.title AS event_title, e.category, e.venue, e.date_time, e.registration_fee
    FROM registrations r JOIN events e ON e.id = r.event_id
    WHERE r.id = ?
  `).get(id);
  if (!pass) return null;
  const { team_members_json: members, ...rest } = pass;
  return { ...rest, team_members: JSON.parse(members || '[]'), waitlist_position: waitlistPosition(pass) };
}

// A pass ID alone is not enough: the email has to match too. The same answer
// is given in both cases, so nobody can find out which IDs exist.
function findOwnPass(body = {}) {
  const pass = getPass(check.passId(body.pass_id));
  if (!pass || pass.email !== check.email(body.email)) {
    throw new HttpError(404, 'No pass matches this ID and email');
  }
  return pass;
}

function readTeam(body, event) {
  if (!event.is_team_event) return { name: null, members: null };
  const given = body.team_members ?? [];
  if (!Array.isArray(given)) throw new HttpError(400, 'Team members must be a list');
  const size = given.length + 1;
  if (size < event.min_team_size || size > event.max_team_size) {
    throw new HttpError(400, `Team size must be between ${event.min_team_size} and ${event.max_team_size}, including the lead`);
  }
  const members = given.map((member, index) => ({
    name: check.text(member?.name, `Member ${index + 2} name`),
    email: check.email(member?.email, `Member ${index + 2} email`, { required: false })
  }));
  return { name: check.text(body.team_name, 'Team name'), members: JSON.stringify(members) };
}

function announceSeats(io, eventId) {
  const event = getEvent(eventId);
  io.emit('event_capacity_updated', {
    event_id: event.id,
    current_registrations: event.current_registrations,
    max_capacity: event.max_capacity,
    remaining_seats: event.remaining_seats,
    waitlist_count: event.waitlist_count,
    status: event.status
  });
  io.to('staff').emit('registrations_changed');
}

const cancelPass = db.transaction((pass) => {
  if (pass.checked_in) throw new HttpError(409, 'This pass has already been used at the gate');
  if (pass.status === 'CANCELLED') throw new HttpError(409, 'This registration is already cancelled');
  db.prepare("UPDATE registrations SET status = 'CANCELLED' WHERE id = ?").run(pass.id);
  return syncSeats(pass.event_id).promoted;
});

router.post('/', registerLimit, async (req, res) => {
  const body = req.body || {};
  const event = getEvent(check.text(body.event_id, 'Event'));
  if (!event) throw new HttpError(404, 'Event not found');

  const team = readTeam(body, event);
  const registration = {
    id: createPassId(event.category),
    event_id: event.id,
    participant_name: check.text(body.participant_name, 'Name'),
    email: check.email(body.email),
    phone: check.phone(body.phone),
    college: check.text(body.college, 'College'),
    department: check.text(body.department, 'Department'),
    year: check.text(body.year, 'Year', { max: 30, required: false }) || '1st Year',
    team_name: team.name,
    team_members_json: team.members
  };
  // The QR code holds only the pass ID, no personal details.
  registration.qr_code_data = await QRCode.toDataURL(registration.id, {
    errorCorrectionLevel: 'M', margin: 2, scale: 8
  });

  // The event is read again here because it may have changed during the wait above.
  db.transaction(() => {
    const current = getEvent(event.id);
    if (!current) throw new HttpError(404, 'Event not found');
    if (['CLOSED', 'COMPLETED'].includes(current.status) || current.date_time <= localNow()) {
      throw new HttpError(400, 'Registration for this event is closed');
    }
    const duplicate = db.prepare(`
      SELECT 1 FROM registrations WHERE event_id = ? AND email = ? AND status != 'CANCELLED'
    `).get(event.id, registration.email);
    if (duplicate) throw new HttpError(409, `This email is already registered for "${event.title}"`);

    const isFull = current.current_registrations >= current.max_capacity;
    if (isFull && body.join_waitlist !== true) {
      throw new HttpError(409, 'This event is full. You can join the waitlist.', { event_full: true });
    }
    db.prepare(`
      INSERT INTO registrations (id, event_id, participant_name, email, phone, college, department, year,
        team_name, team_members_json, qr_code_data, status)
      VALUES (@id, @event_id, @participant_name, @email, @phone, @college, @department, @year,
        @team_name, @team_members_json, @qr_code_data, @status)
    `).run({ ...registration, status: isFull ? 'WAITLISTED' : 'CONFIRMED' });
    syncSeats(event.id);
  })();

  const pass = getPass(registration.id);
  announceSeats(req.io, event.id);
  req.io.emit('new_registration', { event_title: event.title });
  res.status(201).json({
    success: true,
    message: pass.status === 'WAITLISTED' ? 'You are on the waitlist' : 'Registration successful',
    data: pass
  });
});

router.post('/lookup', lookupLimit, (req, res) => {
  res.json({ success: true, data: findOwnPass(req.body) });
});

router.post('/cancel', lookupLimit, (req, res) => {
  const pass = findOwnPass(req.body);
  cancelPass(pass);
  announceSeats(req.io, pass.event_id);
  res.json({ success: true, message: 'Registration cancelled' });
});

router.get('/', requireAdmin, (req, res) => {
  const { event_id: eventId, search, checked_in: checkedIn, status } = req.query;
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = 50;
  const where = ['1 = 1'];
  const params = {};

  if (eventId) {
    where.push('r.event_id = @eventId');
    params.eventId = String(eventId);
  }
  if (status) {
    where.push('r.status = @status');
    params.status = String(status);
  }
  if (checkedIn) {
    where.push('r.checked_in = @checkedIn');
    params.checkedIn = checkedIn === '1' || checkedIn === 'true' ? 1 : 0;
  }
  if (search) {
    where.push(`(${['participant_name', 'email', 'phone', 'id', 'college', 'team_name']
      .map((column) => `r.${column} LIKE @search ESCAPE '\\'`).join(' OR ')})`);
    params.search = `%${String(search).replace(/[\\%_]/g, '\\$&')}%`;
  }

  const filter = `FROM registrations r JOIN events e ON e.id = r.event_id WHERE ${where.join(' AND ')}`;
  const { count } = db.prepare(`SELECT COUNT(*) AS count ${filter}`).get(params);
  const data = db.prepare(`
    SELECT r.id, r.event_id, r.participant_name, r.email, r.phone, r.college, r.department, r.year,
      r.team_name, r.status, r.checked_in, r.checkin_time, r.registration_time, e.title AS event_title
    ${filter} ORDER BY r.registration_time DESC, r.rowid DESC
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `).all(params);
  res.json({ success: true, count, page, pages: Math.max(1, Math.ceil(count / pageSize)), data });
});

router.get('/:id', requireAdmin, (req, res) => {
  const pass = getPass(check.passId(req.params.id));
  if (!pass) throw new HttpError(404, 'Pass not found');
  res.json({ success: true, data: pass });
});

router.post('/:id/cancel', requireAdmin, (req, res) => {
  const pass = getPass(check.passId(req.params.id));
  if (!pass) throw new HttpError(404, 'Pass not found');
  cancelPass(pass);
  announceSeats(req.io, pass.event_id);
  res.json({ success: true, message: 'Registration cancelled' });
});

module.exports = router;
