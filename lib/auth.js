const { createHmac, createHash, randomBytes, timingSafeEqual } = require('crypto');

const COOKIE = 'pulse_session';
const SESSION_MS = 12 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === 'production';

// Without a configured password a random one is printed at startup,
// so there is never a default password that others could guess.
function readPassword(name) {
  if (process.env[name]) return process.env[name];
  const generated = randomBytes(9).toString('base64url');
  if (process.env.NODE_ENV !== 'test') {
    console.log(`${name} is not set. Temporary password until restart: ${generated}`);
  }
  return generated;
}

const passwords = {
  admin: readPassword('ADMIN_PASSWORD'),
  volunteer: readPassword('VOLUNTEER_PASSWORD')
};
if (passwords.admin === passwords.volunteer) {
  throw new Error('ADMIN_PASSWORD and VOLUNTEER_PASSWORD must be different');
}

// Tying the key to the passwords signs everyone out when a password changes.
const secret = createHash('sha256')
  .update(JSON.stringify([process.env.SESSION_SECRET || randomBytes(32).toString('hex'), passwords]))
  .digest();

const sha256 = (value) => createHash('sha256').update(value).digest();
const sign = (body) => createHmac('sha256', secret).update(body).digest('base64url');

function roleForPassword(password) {
  if (typeof password !== 'string') return null;
  const given = sha256(password);
  const isAdmin = timingSafeEqual(given, sha256(passwords.admin));
  const isVolunteer = timingSafeEqual(given, sha256(passwords.volunteer));
  if (isAdmin) return 'admin';
  return isVolunteer ? 'volunteer' : null;
}

function createToken(role, expires = Date.now() + SESSION_MS) {
  const body = Buffer.from(JSON.stringify({ role, expires })).toString('base64url');
  return `${body}.${sign(body)}`;
}

function readToken(token) {
  const [body, signature] = String(token || '').split('.');
  if (!body || !signature) return null;
  if (!timingSafeEqual(sha256(signature), sha256(sign(body)))) return null;
  const session = JSON.parse(Buffer.from(body, 'base64url').toString());
  return session.expires > Date.now() ? session : null;
}

function sessionFromCookies(header = '') {
  const pair = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? readToken(pair.slice(COOKIE.length + 1)) : null;
}

const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: isProduction, path: '/' };

function startSession(res, role) {
  res.cookie(COOKIE, createToken(role), { ...cookieOptions, maxAge: SESSION_MS });
}

function endSession(res) {
  res.clearCookie(COOKIE, cookieOptions);
}

function requireRole(...roles) {
  return (req, res, next) => {
    const session = sessionFromCookies(req.headers.cookie);
    if (!session) return res.status(401).json({ success: false, message: 'Please sign in' });
    if (!roles.includes(session.role)) {
      return res.status(403).json({ success: false, message: 'Your account cannot do this' });
    }
    req.session = session;
    next();
  };
}

module.exports = {
  roleForPassword, createToken, sessionFromCookies, startSession, endSession,
  requireAdmin: requireRole('admin'),
  requireStaff: requireRole('admin', 'volunteer')
};
