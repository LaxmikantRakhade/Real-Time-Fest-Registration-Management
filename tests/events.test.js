const { request, app, signIn, eventData, person } = require('./helpers');

let admin;
beforeAll(async () => { admin = await signIn('admin'); });

const create = async (changes) => (await admin.post('/api/events').send(eventData(changes)).expect(201)).body.data;

test('lists the sample events in time order', async () => {
  const { body } = await request(app).get('/api/events').expect(200);
  expect(body.data).toHaveLength(7);
  const times = body.data.map((event) => event.date_time);
  expect(times).toEqual([...times].sort());
  expect(times[0]).toMatch(/T09:00$/);
  expect(body.data[0].has_started).toBe(false);
});

test('creates an event and accepts the older 12 hour format', async () => {
  const event = await create({ date_time: '2099-09-14 02:00 PM' });
  expect(event.id).toMatch(/^EVT-TECH-/);
  expect(event.date_time).toBe('2099-09-14T14:00');
});

test.each([
  ['missing title', { title: '' }],
  ['unknown category', { category: 'Other' }],
  ['zero capacity', { max_capacity: 0 }],
  ['text as capacity', { max_capacity: 'many' }],
  ['impossible date', { date_time: '2099-02-31T10:00' }],
  ['negative fee', { registration_fee: -5 }],
  ['script link as image', { image_url: 'javascript:alert(1)' }],
  ['reversed team sizes', { is_team_event: true, min_team_size: 4, max_team_size: 2 }]
])('rejects %s', async (_, changes) => {
  await admin.post('/api/events').send(eventData(changes)).expect(400);
});

test('updates only the given fields', async () => {
  const event = await create();
  const { body } = await admin.put(`/api/events/${event.id}`).send({ venue: 'Hall 9' }).expect(200);
  expect(body.data).toMatchObject({ venue: 'Hall 9', title: 'Test Event', max_capacity: 2 });
});

test('capacity cannot go below confirmed registrations', async () => {
  const event = await create();
  for (const name of ['Asha', 'Bina']) await request(app).post('/api/registrations').send(person(event.id, name)).expect(201);
  await admin.put(`/api/events/${event.id}`).send({ max_capacity: 1 }).expect(400);
});

test('deleting an event with registrations needs confirmation', async () => {
  const event = await create();
  await request(app).post('/api/registrations').send(person(event.id, 'Asha')).expect(201);
  const { body } = await admin.delete(`/api/events/${event.id}`).expect(409);
  expect(body.registrations).toBe(1);
  await admin.delete(`/api/events/${event.id}?force=true`).expect(200);
  await request(app).get(`/api/events/${event.id}`).expect(404);
});
