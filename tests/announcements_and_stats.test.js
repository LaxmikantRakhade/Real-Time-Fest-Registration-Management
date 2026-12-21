const { request, app, signIn, eventData, person } = require('./helpers');

let admin;
beforeAll(async () => { admin = await signIn('admin'); });

test('announcements can be sent, listed and deleted', async () => {
  const { body } = await admin.post('/api/announcements').send({ title: 'Venue change', message: 'Go to Block C' }).expect(201);
  expect((await request(app).get('/api/announcements')).body.data[0].title).toBe('Venue change');
  await admin.delete(`/api/announcements/${body.data.id}`).expect(200);
  await admin.post('/api/announcements').send({ title: 'x', message: 'y', event_id: 'NOPE' }).expect(404);
});

test('publishing a place again replaces the result', async () => {
  const result = { event_id: 'EVT-CODE-03', position: 1, winner_name: 'Wrong Team', college: 'A' };
  await admin.post('/api/announcements/winners').send(result).expect(201);
  await admin.post('/api/announcements/winners').send({ ...result, winner_name: 'Right Team' }).expect(201);
  const { body } = await request(app).get('/api/announcements/winners').expect(200);
  expect(body.data.map((winner) => winner.winner_name)).toEqual(['Right Team']);
  await admin.post('/api/announcements/winners').send({ ...result, position: 4 }).expect(400);
  await admin.post('/api/announcements/winners').send({ ...result, event_id: 'NOPE' }).expect(404);
});

test('totals leave out the waitlist, and the CSV is safe to open', async () => {
  const event = (await admin.post('/api/events').send(eventData({ max_capacity: 1, registration_fee: 100 }))).body.data;
  await request(app).post('/api/registrations').send(person(event.id, 'Asha', { college: '=HYPERLINK("http://x")' })).expect(201);
  await request(app).post('/api/registrations').send(person(event.id, 'Bina', { join_waitlist: true })).expect(201);

  const { kpis } = (await admin.get('/api/stats/summary').expect(200)).body.data;
  expect(kpis).toMatchObject({ total_registrations: 1, total_waitlisted: 1, expected_fees: 100, checkin_percentage: 0 });

  const csv = await admin.get('/api/stats/export-csv').expect(200);
  expect(csv.headers['content-type']).toContain('text/csv');
  expect(csv.text).toContain('"\'=HYPERLINK(""http://x"")"');
  expect(csv.text).toContain('"+91 98765 43210"');
});
