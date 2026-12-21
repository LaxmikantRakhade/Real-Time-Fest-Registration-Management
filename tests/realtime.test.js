const { io: connect } = require('socket.io-client');
const { request, app, server, io, signIn, person } = require('./helpers');

let url;
const sockets = [];
beforeAll((done) => {
  server.listen(0, () => {
    url = `http://localhost:${server.address().port}`;
    done();
  });
});
afterAll((done) => { sockets.forEach((socket) => socket.close()); io.close(() => done()); });

async function listen(cookie) {
  const socket = connect(url, { extraHeaders: cookie ? { cookie } : {}, forceNew: true });
  sockets.push(socket);
  const received = [];
  socket.onAny((name, data) => received.push({ name, data }));
  await new Promise((resolve) => { socket.on('connect', resolve); });
  return received;
}

test('visitors get seat updates but no personal details', async () => {
  const login = await request(app).post('/api/auth/login').send({ password: process.env.VOLUNTEER_PASSWORD });
  const visitor = await listen();
  const staff = await listen(login.headers['set-cookie'][0].split(';')[0]);
  const volunteer = await signIn('volunteer');

  const { body } = await request(app).post('/api/registrations').send(person('EVT-CODE-03', 'Asha')).expect(201);
  await volunteer.post('/api/checkin/confirm').send({ pass_id: body.data.id }).expect(200);
  await new Promise((resolve) => { setTimeout(resolve, 300); });

  const names = (events) => events.map((event) => event.name);
  expect(names(visitor)).toContain('event_capacity_updated');
  expect(names(visitor)).not.toContain('participant_checked_in');
  expect(JSON.stringify(visitor)).not.toMatch(/Asha|REG-/i);
  expect(names(staff)).toContain('participant_checked_in');
});
