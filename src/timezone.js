// Same code as packages/control-ui/src/timezone.js in the flipforward-admin repo, as CommonJS.
// Turns "Europe/Berlin" into the POSIX rule the firmware's C library understands
// ("STD-1DST,M3.5.0/2,M10.5.0/3"), read from the time zone data of this browser or Node.
const MINUTE = 60000;
const DAY = 86400000;
const YEARS_AHEAD = 4;

function isTimezone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    // Offsets like "+02:00" are valid for Intl too, but have no summer time
    return !/^[+-]/.test(zone) && !!new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    return false;
  }
}

/** Minutes east of UTC at an instant */
function offsetReader(zone) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  return (ms) => {
    const name = format.formatToParts(ms).find((p) => p.type === 'timeZoneName').value;
    const m = /([+-])(\d\d):(\d\d)/.exec(name);
    return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + +m[3]) : 0;
  };
}

function changesIn(year, offsetAt) {
  const changes = [];
  const end = Date.UTC(year + 1, 0, 1);
  for (let day = Date.UTC(year, 0, 1); day < end; day += DAY) {
    const before = offsetAt(day), after = offsetAt(day + DAY);
    if (before === after) continue;
    let lo = day, hi = day + DAY;
    while (hi - lo > MINUTE) {
      const mid = lo + Math.floor((hi - lo) / 2 / MINUTE) * MINUTE;
      if (offsetAt(mid) === before) lo = mid; else hi = mid;
    }
    changes.push({ year, before, after, wall: hi + before * MINUTE });
  }
  return changes;
}

/** Wall clock time (as if UTC) of rule M<month>.<week>.<weekday>/<hour>:<minute> */
function ruleTime(r, year) {
  const first = new Date(Date.UTC(year, r.month, 1)).getUTCDay();
  let day = 1 + ((r.weekday - first + 7) % 7) + (r.week - 1) * 7;
  if (day > new Date(Date.UTC(year, r.month + 1, 0)).getUTCDate()) day -= 7;
  return Date.UTC(year, r.month, day) + r.minutes * MINUTE;
}

/** The rule that also holds in the following years, or at least in the first one. */
function findRule(changes) {
  const candidates = [];
  const { wall } = changes[0];
  const midnight = Math.floor(wall / DAY) * DAY;
  const add = (date, minutes) => {
    const d = new Date(date), month = d.getUTCMonth(), day = d.getUTCDate();
    const weeks = [Math.ceil(day / 7)];
    if (new Date(date + 7 * DAY).getUTCMonth() !== month) weeks.unshift(5);
    for (const week of weeks) candidates.push({ month, week, weekday: d.getUTCDay(), minutes });
  };
  add(midnight, (wall - midnight) / MINUTE);
  // Some zones change at 24:00 of a weekday, which may already be the next month
  if (wall === midnight) add(midnight - DAY, 24 * 60);
  const score = (r) => changes.filter((c) => ruleTime(r, c.year) === c.wall).length;
  return candidates.reduce((best, r) => (score(r) > score(best) ? r : best));
}

const clock = (minutes) => Math.floor(minutes / 60) + (minutes % 60 ? ':' + String(minutes % 60).padStart(2, '0') : '');
// POSIX counts offsets west of UTC as positive
const posixOffset = (minutes) => (minutes > 0 ? '-' : '') + clock(Math.abs(minutes));
const posixRule = (r) => 'M' + (r.month + 1) + '.' + r.week + '.' + r.weekday + '/' + clock(r.minutes);

function posixTimezone(zone, now = Date.now()) {
  const offsetAt = offsetReader(zone);
  const year = new Date(now).getUTCFullYear();
  const current = changesIn(year, offsetAt);
  const starts = current.filter((c) => c.after > c.before), ends = current.filter((c) => c.after < c.before);
  // No summer time, or an irregular year that no yearly rule describes
  if (starts.length !== 1 || ends.length !== 1 || starts[0].before !== ends[0].after) return 'STD' + posixOffset(offsetAt(now));

  const later = [];
  for (let y = year + 1; y <= year + YEARS_AHEAD; y++) later.push(...changesIn(y, offsetAt));
  const start = findRule([starts[0], ...later.filter((c) => c.after > c.before)]);
  const end = findRule([ends[0], ...later.filter((c) => c.after < c.before)]);
  const std = starts[0].before, dst = starts[0].after;
  return 'STD' + posixOffset(std) + 'DST' + (dst - std === 60 ? '' : posixOffset(dst)) + ',' + posixRule(start) + ',' + posixRule(end);
}

module.exports = { isTimezone, posixTimezone };
