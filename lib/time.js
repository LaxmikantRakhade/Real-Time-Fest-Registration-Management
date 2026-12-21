// Event times are stored as local fest time (IST) in the form 2026-09-12T14:00,
// which sorts correctly as plain text.
const TIME_ZONE = 'Asia/Kolkata';

function normalizeDateTime(value) {
  const text = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(text);
  if (!match) return null;

  const [, year, month, day, rawHour, minute, meridiem] = match;
  let hour = Number(rawHour);
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem.toUpperCase() === 'PM' ? 12 : 0);
  }
  if (hour > 23 || Number(minute) > 59) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== Number(day)) return null;
  return `${year}-${month}-${day}T${String(hour).padStart(2, '0')}:${minute}`;
}

function localNow(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return date.toLocaleString('sv-SE', { timeZone: TIME_ZONE }).slice(0, 16).replace(' ', 'T');
}

module.exports = { normalizeDateTime, localNow };
