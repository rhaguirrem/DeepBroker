export function isoDateInTimeZone(date = new Date(), timeZone = 'America/New_York') {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const parts = dtf.formatToParts(date);
  const map = Object.create(null);
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const y = map.year;
  const m = map.month;
  const d = map.day;
  if (!y || !m || !d) {
    throw new Error(`Failed to compute ISO date for timezone=${timeZone}`);
  }
  return `${y}-${m}-${d}`;
}

function parseIsoDateParts(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`Invalid isoDate: ${isoDate}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function parseTimeParts(hhmm) {
  const m = String(hhmm || '').match(/^(\d{2}):(\d{2})$/);
  if (!m) throw new Error(`Invalid time (HH:MM): ${hhmm}`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid time (HH:MM): ${hhmm}`);
  }
  return { hour, minute, second: 0 };
}

function getTimeZoneOffsetMinutes(timeZone, date) {
  // Compute the time zone offset at the instant represented by `date`.
  // Positive offset means the zone is ahead of UTC.
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = dtf.formatToParts(date);
  const map = Object.create(null);
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const y = Number(map.year);
  const mo = Number(map.month);
  const d = Number(map.day);
  const h = Number(map.hour);
  const mi = Number(map.minute);
  const s = Number(map.second);
  const zonedAsUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  return (zonedAsUtc - date.getTime()) / 60000;
}

export function zonedDateTimeToUtcDate({ isoDate, time, timeZone = 'America/New_York' }) {
  // Convert a wall-clock datetime in `timeZone` into a UTC Date.
  // Uses iterative offset correction to handle DST transitions.
  const { year, month, day } = parseIsoDateParts(isoDate);
  const { hour, minute, second } = parseTimeParts(time);

  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let ms = utcGuessMs;
  for (let i = 0; i < 2; i += 1) {
    const offsetMin = getTimeZoneOffsetMinutes(timeZone, new Date(ms));
    ms = utcGuessMs - offsetMin * 60000;
  }
  return new Date(ms);
}
