const { request, app, signIn } = require('./helpers');
const { createToken, sessionFromCookies } = require('../lib/auth');

const adminOnly = [
  ['post', '/api/events'], ['put', '/api/events/EVT-CODE-03'], ['delete', '/api/events/EVT-CODE-03'],
  ['get', '/api/registrations'], ['get', '/api/registrations/REG-X'], ['post', '/api/registrations/REG-X/cancel'],
  ['post', '/api/announcements'], ['delete', '/api/announcements/X'],
  ['post', '/api/announcements/winners'], ['delete', '/api/announcements/winners/X'],
  ['get', '/api/stats/summary'], ['get', '/api/stats/export-csv'], ['post', '/api/checkin/undo']
];
const staffOnly = [['post', '/api/checkin/verify'], ['post', '/api/checkin/confirm'], ['get', '/api/checkin/recent']];

test.each([...adminOnly, ...staffOnly])('%s %s needs a login', async (method, url) => {
  await request(app)[method](url).expect(401);
});

test('volunteers cannot use admin routes', async () => {
  const volunteer = await signIn('volunteer');
  for (const [method, url] of adminOnly) await volunteer[method](url).expect(403);
});

test('volunteers can use the gate routes', async () => {
  const volunteer = await signIn('volunteer');
  await volunteer.get('/api/checkin/recent').expect(200);
});

test('session cookie is hidden from scripts and other sites', async () => {
  const res = await request(app).post('/api/auth/login').send({ password: process.env.ADMIN_PASSWORD }).expect(200);
  expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  expect(res.headers['set-cookie'][0]).toMatch(/SameSite=Strict/);
});

test('logout ends the session', async () => {
  const admin = await signIn('admin');
  await admin.get('/api/stats/summary').expect(200);
  await admin.post('/api/auth/logout').expect(200);
  await admin.get('/api/stats/summary').expect(401);
});

test('changed and expired sessions are rejected', () => {
  const token = createToken('volunteer');
  expect(sessionFromCookies(`pulse_session=${token}`).role).toBe('volunteer');
  const forged = Buffer.from(JSON.stringify({ role: 'admin', expires: Date.now() + 1e6 })).toString('base64url');
  expect(sessionFromCookies(`pulse_session=${forged}.${token.split('.')[1]}`)).toBeNull();
  expect(sessionFromCookies(`pulse_session=${createToken('admin', Date.now() - 1)}`)).toBeNull();
  expect(sessionFromCookies('pulse_session=garbage')).toBeNull();
});

test('password guessing is limited', async () => {
  await request(app).post('/api/auth/login').send({ password: { $ne: 1 } }).expect(401);
  for (let i = 0; i < 9; i += 1) await request(app).post('/api/auth/login').send({ password: 'guess' }).expect(401);
  await request(app).post('/api/auth/login').send({ password: 'guess' }).expect(429);
});
