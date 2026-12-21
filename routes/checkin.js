const router = require('express').Router();
const db = require('../database');
const check = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireAdmin, requireStaff } = require('../lib/auth');

// Volunteers see what they need at the gate, not email or phone.
const findPass = db.prepare(`
  SELECT r.id, r.event_id, r.participant_name, r.college, r.department, r.year, r.team_name,
    r.team_members_json, r.status, r.checked_in, r.checkin_time,
    e.title AS event_title, e.venue, e.date_time, e.is_team_event, e.registration_fee
  FROM registrations r JOIN events e ON e.id = r.event_id
  WHERE r.id = ?
`);

function getPass(value) {
  const pass = findPass.get(check.passId(value));
  if (!pass) throw new HttpError(404, 'No registration matches this pass');
  const { team_members_json: members, ...rest } = pass;
  return {
    ...rest,
    team_members: JSON.parse(members || '[]').map((member) => ({ name: member.name || String(member) })),
    already_checked_in: pass.checked_in === 1
  };
}

// Passes from version 1 hold JSON in the QR code, newer ones only the ID.
function idFromQr(value) {
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return value;
  try {
    return JSON.parse(value).id;
  } catch {
    throw new HttpError(400, 'This QR code is not a PULSE pass');
  }
}

function eventStats(eventId) {
  return db.prepare(`
    SELECT COUNT(*) AS total_registered, COALESCE(SUM(checked_in), 0) AS total_checked_in
    FROM registrations WHERE event_id = ? AND status = 'CONFIRMED'
  `).get(eventId);
}

router.post('/verify', requireStaff, (req, res) => {
  const { pass_id: passId, qr_data: qrData } = req.body || {};
  res.json({ success: true, data: getPass(passId || idFromQr(qrData)) });
});

router.post('/confirm', requireStaff, (req, res) => {
  const pass = getPass(req.body?.pass_id);
  if (pass.status !== 'CONFIRMED') {
    throw new HttpError(409, pass.status === 'WAITLISTED'
      ? 'This person is still on the waitlist'
      : 'This registration was cancelled');
  }

  // The condition makes sure that only one of two gates can admit a pass.
  const checkinTime = new Date().toISOString();
  const { changes } = db.prepare(`
    UPDATE registrations SET checked_in = 1, checkin_time = ?
    WHERE id = ? AND checked_in = 0 AND status = 'CONFIRMED'
  `).run(checkinTime, pass.id);
  if (!changes) {
    throw new HttpError(409, 'This pass was already used', {
      already_checked_in: true, checkin_time: pass.checkin_time
    });
  }

  const stats = eventStats(pass.event_id);
  req.io.to('staff').emit('participant_checked_in', {
    participant_name: pass.participant_name,
    event_id: pass.event_id,
    event_title: pass.event_title,
    checkin_time: checkinTime,
    event_stats: stats
  });
  res.json({ success: true, message: `Welcome, ${pass.participant_name}`, data: getPass(pass.id), event_stats: stats });
});

router.post('/undo', requireAdmin, (req, res) => {
  const pass = getPass(req.body?.pass_id);
  if (!pass.checked_in) throw new HttpError(409, 'This pass is not checked in');
  db.prepare('UPDATE registrations SET checked_in = 0, checkin_time = NULL WHERE id = ?').run(pass.id);
  req.io.to('staff').emit('registrations_changed');
  res.json({ success: true, message: 'Check-in undone', data: getPass(pass.id) });
});

router.get('/recent', requireStaff, (req, res) => {
  const data = db.prepare(`
    SELECT r.participant_name, r.checkin_time, e.title AS event_title
    FROM registrations r JOIN events e ON e.id = r.event_id
    WHERE r.checked_in = 1 ORDER BY r.checkin_time DESC LIMIT 8
  `).all();
  res.json({ success: true, data });
});

module.exports = router;
