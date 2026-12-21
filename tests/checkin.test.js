const { request, app, signIn, eventData, person } = require('./helpers');

let admin;
let volunteer;
let event;
let pass;

beforeAll(async () => {
  admin = await signIn('admin');
  volunteer = await signIn('volunteer');
});
beforeEach(async () => {
  event = (await admin.post('/api/events').send(eventData({ max_capacity: 1 }))).body.data;
  pass = (await request(app).post('/api/registrations').send(person(event.id, 'Asha'))).body.data;
});

const confirm = (id) => volunteer.post('/api/checkin/confirm').send({ pass_id: id });

test('verifies new and version 1 QR codes without contact details', async () => {
  for (const qr of [pass.id, pass.id.toLowerCase(), JSON.stringify({ id: pass.id, name: 'Asha' })]) {
    const { body } = await volunteer.post('/api/checkin/verify').send({ qr_data: qr }).expect(200);
    expect(body.data).toMatchObject({ id: pass.id, already_checked_in: false });
    expect(body.data).not.toHaveProperty('email');
    expect(body.data).not.toHaveProperty('phone');
  }
});

test.each([['unknown', 'REG-FAKE', 404], ['broken JSON', '{oops', 400], ['empty', '', 400], ['number', 42, 400]])(
  'rejects an %s code', async (_, code, status) => {
    await volunteer.post('/api/checkin/verify').send({ qr_data: code }).expect(status);
  }
);

test('two gates cannot admit the same pass', async () => {
  const results = await Promise.all([confirm(pass.id), confirm(pass.id)]);
  expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
});

test('waitlisted and cancelled passes stay outside', async () => {
  const waiting = (await request(app).post('/api/registrations')
    .send(person(event.id, 'Bina', { join_waitlist: true }))).body.data;
  await confirm(waiting.id).expect(409);
  await admin.post(`/api/registrations/${pass.id}/cancel`).expect(200);
  await confirm(pass.id).expect(409);
  await confirm(waiting.id).expect(200);
});

test('a used pass cannot be cancelled until the admin undoes it', async () => {
  await confirm(pass.id).expect(200);
  await request(app).post('/api/registrations/cancel').send({ pass_id: pass.id, email: pass.email }).expect(409);
  await admin.post('/api/checkin/undo').send({ pass_id: pass.id }).expect(200);
  await confirm(pass.id).expect(200);
});
