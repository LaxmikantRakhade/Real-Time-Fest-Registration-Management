const { HttpError } = require('./errors');
const { normalizeDateTime } = require('./time');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CATEGORIES = ['Technical', 'Cultural', 'Gaming', 'Workshop', 'Literary'];
const EVENT_STATUSES = ['OPEN', 'CLOSED', 'COMPLETED'];

function text(value, label, { max = 120, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${label} is required`);
    return '';
  }
  if (typeof value !== 'string') throw new HttpError(400, `${label} must be text`);
  const result = value.trim();
  if (required && !result) throw new HttpError(400, `${label} is required`);
  if (result.length > max) throw new HttpError(400, `${label} must be at most ${max} characters`);
  return result;
}

function email(value, label = 'Email', options = {}) {
  const result = text(value, label, { max: 254, ...options }).toLowerCase();
  if (result && !EMAIL.test(result)) throw new HttpError(400, `${label} is not a valid email address`);
  return result;
}

function phone(value) {
  const result = text(value, 'Phone', { max: 20 });
  const digits = result.replace(/\D/g, '');
  if (!/^\+?[\d\s()-]+$/.test(result) || digits.length < 10 || digits.length > 15) {
    throw new HttpError(400, 'Phone must be a valid number with 10 to 15 digits');
  }
  return result;
}

function number(value, label, { min = 0, max = 100000, integer = true } = {}) {
  const result = typeof value === 'string' && !value.trim() ? NaN : Number(value);
  if (!Number.isFinite(result) || (integer && !Number.isInteger(result)) || result < min || result > max) {
    throw new HttpError(400, `${label} must be a ${integer ? 'whole ' : ''}number from ${min} to ${max}`);
  }
  return result;
}

function oneOf(value, label, allowed) {
  if (!allowed.includes(value)) throw new HttpError(400, `${label} must be one of: ${allowed.join(', ')}`);
  return value;
}

function imageUrl(value) {
  const result = text(value, 'Image URL', { max: 500, required: false });
  if (!result) return '';
  try {
    if (new URL(result).protocol === 'https:') return result;
  } catch { /* reported below */ }
  throw new HttpError(400, 'Image URL must start with https://');
}

function dateTime(value) {
  const result = normalizeDateTime(value);
  if (!result) throw new HttpError(400, 'Date and time are not valid');
  return result;
}

function passId(value) {
  return text(value, 'Pass ID', { max: 40 }).toUpperCase();
}

module.exports = {
  CATEGORIES, EVENT_STATUSES, text, email, phone, number, oneOf, imageUrl, dateTime, passId
};
