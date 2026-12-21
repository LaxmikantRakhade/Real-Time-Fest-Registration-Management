process.env.ADMIN_PASSWORD = 'admin-test-password';
process.env.VOLUNTEER_PASSWORD = 'volunteer-test-password';

const request = require('supertest');
const { app, server, io } = require('../server');
const db = require('../database');

async function signIn(role) {
  const agent = request.agent(app);
  const password = role === 'admin' ? process.env.ADMIN_PASSWORD : process.env.VOLUNTEER_PASSWORD;
  await agent.post('/api/auth/login').send({ password }).expect(200);
  return agent;
}

const eventData = (changes = {}) => ({
  title: 'Test Event', category: 'Technical', venue: 'Lab 1', date_time: '2099-01-10T10:00', max_capacity: 2, ...changes
});

const person = (eventId, name, changes = {}) => ({
  event_id: eventId, participant_name: name, email: `${name.toLowerCase()}@example.com`, phone: '+91 98765 43210',
  college: 'Test College', department: 'CSE', year: '2nd Year', ...changes
});

module.exports = { request, app, server, io, db, signIn, eventData, person };
