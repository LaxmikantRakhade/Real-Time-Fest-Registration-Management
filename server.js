require('dotenv').config({ quiet: true });
const express = require('express');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const { Server } = require('socket.io');
const db = require('./database');
const { sessionFromCookies } = require('./lib/auth');

const isProduction = process.env.NODE_ENV === 'production';
const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Behind a hosting proxy the visitor's address comes from X-Forwarded-For.
if (isProduction) app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  }
}));
app.use(express.json({ limit: '50kb' }));
app.use((req, res, next) => {
  req.io = io;
  next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/vendor/html5-qrcode.min.js', (req, res) => {
  res.sendFile(require.resolve('html5-qrcode/html5-qrcode.min.js'), { dotfiles: 'allow' });
});

app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ success: true });
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api/events', require('./routes/events'));
app.use('/api/registrations', require('./routes/registrations'));
app.use('/api/checkin', require('./routes/checkin'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/stats', require('./routes/stats'));

app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'Not found' });
});

// One place for all errors. Details of unexpected ones stay in the server log.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    success: false,
    message: status >= 500 ? 'Something went wrong. Please try again.' : error.message,
    ...error.extra
  });
});

// Personal details are only sent to the "staff" room.
io.on('connection', (socket) => {
  if (sessionFromCookies(socket.handshake.headers.cookie)) socket.join('staff');
  io.emit('active_users_count', io.engine.clientsCount);
  socket.on('disconnect', () => io.emit('active_users_count', io.engine.clientsCount));
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  server.listen(port, () => console.log(`PULSE is running at http://localhost:${port}`));

  const stop = () => {
    io.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { app, server, io };
