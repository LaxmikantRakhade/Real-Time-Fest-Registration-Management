const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { HttpError } = require('../lib/errors');
const { roleForPassword, startSession, endSession, sessionFromCookies } = require('../lib/auth');

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Try again in 15 minutes.' }
});

router.post('/login', loginLimit, (req, res) => {
  const role = roleForPassword(req.body?.password);
  if (!role) throw new HttpError(401, 'Wrong password');
  startSession(res, role);
  res.json({ success: true, data: { role } });
});

router.post('/logout', (req, res) => {
  endSession(res);
  res.json({ success: true });
});

router.get('/me', (req, res) => {
  const session = sessionFromCookies(req.headers.cookie);
  res.json({ success: true, data: { role: session ? session.role : null } });
});

module.exports = router;
