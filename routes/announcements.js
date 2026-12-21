const router = require('express').Router();
const { randomUUID } = require('crypto');
const db = require('../database');
const check = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireAdmin } = require('../lib/auth');

const newId = (prefix) => `${prefix}-${randomUUID().slice(0, 8)}`;

function requireEvent(id) {
  if (!db.prepare('SELECT 1 FROM events WHERE id = ?').get(id)) throw new HttpError(404, 'Event not found');
  return id;
}

const ANNOUNCEMENTS = `
  SELECT a.*, e.title AS event_title FROM announcements a LEFT JOIN events e ON e.id = a.event_id
`;
const WINNERS = `
  SELECT w.*, e.title AS event_title, e.category FROM winners w JOIN events e ON e.id = w.event_id
`;

router.get('/', (req, res) => {
  const data = db.prepare(`${ANNOUNCEMENTS} ORDER BY a.created_at DESC, a.rowid DESC LIMIT 20`).all();
  res.json({ success: true, count: data.length, data });
});

router.post('/', requireAdmin, (req, res) => {
  const body = req.body || {};
  const id = newId('ANN');
  db.prepare('INSERT INTO announcements (id, title, message, type, event_id) VALUES (?, ?, ?, ?, ?)').run(
    id,
    check.text(body.title, 'Title'),
    check.text(body.message, 'Message', { max: 500 }),
    check.oneOf(body.type || 'INFO', 'Type', ['INFO', 'ALERT', 'URGENT']),
    body.event_id ? requireEvent(check.text(body.event_id, 'Event')) : null
  );
  const data = db.prepare(`${ANNOUNCEMENTS} WHERE a.id = ?`).get(id);
  req.io.emit('new_broadcast_alert', data);
  res.status(201).json({ success: true, message: 'Announcement sent', data });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const { changes } = db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
  if (!changes) throw new HttpError(404, 'Announcement not found');
  req.io.emit('announcements_changed');
  res.json({ success: true, message: 'Announcement deleted' });
});

router.get('/winners', (req, res) => {
  const data = db.prepare(`${WINNERS} ORDER BY e.title, w.position`).all();
  res.json({ success: true, data });
});

// Publishing the same event and position again corrects the earlier result.
router.post('/winners', requireAdmin, (req, res) => {
  const body = req.body || {};
  const winner = {
    id: newId('WIN'),
    event_id: requireEvent(check.text(body.event_id, 'Event')),
    position: check.number(body.position, 'Position', { min: 1, max: 3 }),
    winner_name: check.text(body.winner_name, 'Winner'),
    college: check.text(body.college, 'College'),
    prize_title: check.text(body.prize_title, 'Prize', { required: false })
  };
  db.transaction(() => {
    db.prepare('DELETE FROM winners WHERE event_id = @event_id AND position = @position')
      .run({ event_id: winner.event_id, position: winner.position });
    db.prepare(`
      INSERT INTO winners (id, event_id, position, winner_name, college, prize_title)
      VALUES (@id, @event_id, @position, @winner_name, @college, @prize_title)
    `).run(winner);
  })();
  const data = db.prepare(`${WINNERS} WHERE w.id = ?`).get(winner.id);
  req.io.emit('winner_published', data);
  res.status(201).json({ success: true, message: 'Result published', data });
});

router.delete('/winners/:id', requireAdmin, (req, res) => {
  const { changes } = db.prepare('DELETE FROM winners WHERE id = ?').run(req.params.id);
  if (!changes) throw new HttpError(404, 'Result not found');
  req.io.emit('winners_changed');
  res.json({ success: true, message: 'Result removed' });
});

module.exports = router;
