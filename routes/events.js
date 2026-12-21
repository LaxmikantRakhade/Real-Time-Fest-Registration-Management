const router = require('express').Router();
const { randomBytes } = require('crypto');
const db = require('../database');
const check = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireAdmin } = require('../lib/auth');
const { localNow } = require('../lib/time');
const { syncSeats, getEvent, EVENT_SELECT } = require('../lib/seats');

const withStarted = (event) => ({ ...event, has_started: event.date_time <= localNow() });

function findEvent(id) {
  const event = getEvent(id);
  if (!event) throw new HttpError(404, 'Event not found');
  return event;
}

function readEvent(body) {
  const isTeam = body.is_team_event === true || body.is_team_event === 1;
  const event = {
    title: check.text(body.title, 'Title'),
    category: check.oneOf(body.category, 'Category', check.CATEGORIES),
    description: check.text(body.description, 'Description', { max: 2000, required: false }),
    venue: check.text(body.venue, 'Venue'),
    date_time: check.dateTime(body.date_time),
    max_capacity: check.number(body.max_capacity, 'Capacity', { min: 1 }),
    is_team_event: isTeam ? 1 : 0,
    min_team_size: isTeam ? check.number(body.min_team_size ?? 1, 'Minimum team size', { min: 1, max: 20 }) : 1,
    max_team_size: isTeam ? check.number(body.max_team_size ?? 4, 'Maximum team size', { min: 1, max: 20 }) : 1,
    registration_fee: check.number(body.registration_fee || 0, 'Fee', { integer: false }),
    image_url: check.imageUrl(body.image_url),
    prize_pool: check.text(body.prize_pool, 'Prize pool', { max: 60, required: false })
  };
  if (event.min_team_size > event.max_team_size) {
    throw new HttpError(400, 'Minimum team size cannot be larger than the maximum');
  }
  return event;
}

router.get('/', (req, res) => {
  const events = db.prepare(`${EVENT_SELECT} ORDER BY e.date_time, e.title`).all().map(withStarted);
  res.json({ success: true, count: events.length, data: events });
});

router.get('/:id', (req, res) => {
  res.json({ success: true, data: withStarted(findEvent(req.params.id)) });
});

router.post('/', requireAdmin, (req, res) => {
  const event = readEvent(req.body || {});
  event.id = `EVT-${event.category.slice(0, 4).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  db.prepare(`
    INSERT INTO events (id, title, category, description, venue, date_time, max_capacity, is_team_event,
      min_team_size, max_team_size, registration_fee, image_url, prize_pool)
    VALUES (@id, @title, @category, @description, @venue, @date_time, @max_capacity, @is_team_event,
      @min_team_size, @max_team_size, @registration_fee, @image_url, @prize_pool)
  `).run(event);

  const created = withStarted(getEvent(event.id));
  req.io.emit('events_changed');
  res.status(201).json({ success: true, message: 'Event created', data: created });
});

router.put('/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const existing = findEvent(id);
  const changes = readEvent({ ...existing, ...req.body });
  if (changes.max_capacity < existing.current_registrations) {
    throw new HttpError(400, `Capacity cannot be below the ${existing.current_registrations} confirmed registrations`);
  }
  // FULL is worked out from the seat count, so it counts as OPEN here.
  const requested = req.body?.status ?? existing.status;
  const status = check.oneOf(requested === 'FULL' ? 'OPEN' : requested, 'Status', check.EVENT_STATUSES);

  const promoted = db.transaction(() => {
    db.prepare(`
      UPDATE events SET title = @title, category = @category, description = @description, venue = @venue,
        date_time = @date_time, max_capacity = @max_capacity, is_team_event = @is_team_event,
        min_team_size = @min_team_size, max_team_size = @max_team_size, registration_fee = @registration_fee,
        image_url = @image_url, prize_pool = @prize_pool, status = @status
      WHERE id = @id
    `).run({ ...changes, status, id });
    return syncSeats(id).promoted;
  })();

  req.io.emit('events_changed');
  req.io.to('staff').emit('registrations_changed');
  res.json({ success: true, message: 'Event updated', data: withStarted(getEvent(id)), promoted: promoted.length });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const event = findEvent(req.params.id);
  const { total } = db.prepare(`
    SELECT COUNT(*) AS total FROM registrations WHERE event_id = ? AND status != 'CANCELLED'
  `).get(event.id);
  // Deleting an event also deletes its registrations, so that needs a clear yes.
  if (total > 0 && req.query.force !== 'true') {
    throw new HttpError(409, `This event has ${total} registrations`, { registrations: total });
  }
  db.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  req.io.emit('events_changed');
  req.io.to('staff').emit('registrations_changed');
  res.json({ success: true, message: 'Event deleted' });
});

module.exports = router;
