const { request, app, signIn, eventData, person, db } = require('./helpers');

let admin;
let event;
beforeAll(async () => { admin = await signIn('admin'); });
beforeEach(async () => { event = await create(); });

const create = async (changes) => (await admin.post('/api/events').send(eventData(changes)).expect(201)).body.data;
const register = (body) => request(app).post('/api/registrations').send(body);
const lookup = (pass) => request(app).post('/api/registrations/lookup').send({ pass_id: pass.id, email: pass.email });
const cancel = (pass) => request(app).post('/api/registrations/cancel').send({ pass_id: pass.id, email: pass.email });
const currentEvent = async () => (await request(app).get(`/api/events/${event.id}`)).body.data;

test('registers and returns a QR pass', async () => {
  const { body } = await register(person(event.id, 'Asha')).expect(201);
  expect(body.data).toMatchObject({ participant_name: 'Asha', status: 'CONFIRMED' });
  expect(body.data.qr_code_data).toMatch(/^data:image\/png;base64,/);
  expect((await currentEvent()).current_registrations).toBe(1);
});

test('blocks the same email in any letter case without showing the pass ID', async () => {
  const first = await register(person(event.id, 'Asha')).expect(201);
  const { body } = await register(person(event.id, 'Asha', { email: ' ASHA@Example.com ' })).expect(409);
  expect(JSON.stringify(body)).not.toContain(first.body.data.id);
});

test('ten people racing for two seats get exactly two', async () => {
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => register(person(event.id, `Racer${i}`))));
  expect(results.filter((res) => res.status === 201)).toHaveLength(2);
  expect(results.filter((res) => res.body.event_full)).toHaveLength(8);
  expect(await currentEvent()).toMatchObject({ current_registrations: 2, status: 'FULL' });
});

test('one person clicking five times is registered once', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => register(person(event.id, 'Asha'))));
  expect(results.filter((res) => res.status === 201)).toHaveLength(1);
});

test('waitlist moves up in order when someone cancels', async () => {
  const passes = {};
  for (const name of ['Asha', 'Bina', 'Chetan', 'Dev']) {
    passes[name] = (await register(person(event.id, name, { join_waitlist: true })).expect(201)).body.data;
  }
  expect(passes.Chetan).toMatchObject({ status: 'WAITLISTED', waitlist_position: 1 });
  expect(passes.Dev).toMatchObject({ status: 'WAITLISTED', waitlist_position: 2 });

  await cancel(passes.Asha).expect(200);
  expect((await lookup(passes.Chetan)).body.data.status).toBe('CONFIRMED');
  expect((await lookup(passes.Dev)).body.data).toMatchObject({ status: 'WAITLISTED', waitlist_position: 1 });
  expect(await currentEvent()).toMatchObject({ current_registrations: 2, waitlist_count: 1, status: 'FULL' });
  await cancel(passes.Asha).expect(409);
});

test('more capacity also moves the waitlist up', async () => {
  for (const name of ['Asha', 'Bina', 'Chetan']) await register(person(event.id, name, { join_waitlist: true })).expect(201);
  const { body } = await admin.put(`/api/events/${event.id}`).send({ max_capacity: 5 }).expect(200);
  expect(body.promoted).toBe(1);
  expect(body.data).toMatchObject({ current_registrations: 3, status: 'OPEN' });
});

test('someone who cancelled can register again', async () => {
  const { body } = await register(person(event.id, 'Asha')).expect(201);
  await cancel(body.data).expect(200);
  await register(person(event.id, 'Asha')).expect(201);
});

test('a pass needs the matching email', async () => {
  const pass = (await register(person(event.id, 'Asha'))).body.data;
  await lookup(pass).expect(200);
  await lookup({ ...pass, id: pass.id.toLowerCase() }).expect(200);
  const wrongEmail = await lookup({ ...pass, email: 'other@example.com' }).expect(404);
  const wrongId = await lookup({ ...pass, id: 'REG-TEC-NOTHING' }).expect(404);
  expect(wrongEmail.body).toEqual(wrongId.body);
  await cancel({ ...pass, email: 'other@example.com' }).expect(404);
});

test('closed and past events do not take registrations', async () => {
  await admin.put(`/api/events/${event.id}`).send({ status: 'CLOSED' }).expect(200);
  await register(person(event.id, 'Asha')).expect(400);
  const past = await create({ date_time: '2020-01-01T10:00' });
  await register(person(past.id, 'Asha')).expect(400);
});

test.each([
  ['missing email', { email: '' }], ['bad email', { email: 'asha' }], ['short phone', { phone: '123' }],
  ['object as name', { participant_name: { a: 1 } }], ['very long name', { participant_name: 'x'.repeat(121) }]
])('rejects %s', async (_, changes) => {
  await register(person(event.id, 'Asha', changes)).expect(400);
});

test('checks team size and member names', async () => {
  const team = await create({ is_team_event: true, min_team_size: 2, max_team_size: 3 });
  const send = (members, name = 'Alpha') => register(person(team.id, 'Asha', { team_name: name, team_members: members }));
  await send([]).expect(400);
  await send([{ name: 'B' }, { name: 'C' }, { name: 'D' }]).expect(400);
  await send([{ name: '' }]).expect(400);
  await send([null]).expect(400);
  await send([{ name: 'Bina' }], '').expect(400);
  const { body } = await send([{ name: 'Bina' }]).expect(201);
  expect(body.data.team_members).toEqual([{ name: 'Bina', email: '' }]);
});

test('admin search treats % as text and never sends QR images', async () => {
  await register(person(event.id, 'Zoya')).expect(201);
  const found = await admin.get('/api/registrations?search=zoya').expect(200);
  expect(found.body.count).toBe(1);
  expect(found.body.data[0]).not.toHaveProperty('qr_code_data');
  expect((await admin.get('/api/registrations?search=%25')).body.count).toBe(0);
});

test('unexpected errors do not show internal details', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const prepare = jest.spyOn(db, 'prepare').mockImplementation(() => { throw new Error('secret table name'); });
  const { body } = await request(app).get('/api/events').expect(500);
  prepare.mockRestore();
  log.mockRestore();
  expect(body.message).not.toContain('secret');
});
