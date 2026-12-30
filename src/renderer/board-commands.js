// Boards: the PLAYCONTENT command for every line. The lines only share a start time and their
// clocks, so whatever one line can't know about the others is worked out here.
// Numbers follow src/content_effects.h of the 1.2.0 firmware.
(() => {

const BoardCommands = ((EFFECT_LABELS, { byteLength, contentProblem, playContentCommand }) => {

// `change` is how long the change takes at most, in seconds, added to the reading time
const EFFECTS = [
  { id: 'normal', label: 'Normal', change: 4 },
  { id: 'lines', label: 'Line by line', change: 4 }, // plus 1 s per further line
  ...['together', 'wave', 'back', 'center', 'edges', 'random', 'lightning', 'march', 'bipolar', 'tease', 'land']
    .map((id) => ({ id, label: EFFECT_LABELS[id], change: id === 'together' ? 6 : id === 'march' ? 9 : 8 })),
];

// The firmware's default flaps, for a line that didn't tell
const FLAPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?0123456789.,!=: ';
const CLOCK = /%[HmS]/;
const CLOCK_PIECE = 10; // the time is filled in when a frame begins
const STORED_MAX = 1024; // a longer show is gone after a reboot
const LINE_GAP = 1000, ROW_SPREAD = 600, ORDER_STAGGER = 100, STAGGER = 150, TEASE_PAUSE = 1000, STAGGER_MAX = 5000;

// One full turn, and what `bipolar` and `land` are given, in ms. A 28BYJ-48 is slower.
const FAST = { turn: 2400, half: 2500, land: null };
const SLOW = { turn: 6000, half: 6500, land: 12000 };

/** Seconds that the change from one frame to the next can take */
function changeSeconds(id, lineCount, slow) {
  const further = id === 'lines' ? lineCount - 1 : 0;
  if (!slow) return EFFECTS.find((e) => e.id === id).change + further;
  if (id === 'normal' || id === 'lines') return 8 + further;
  return id === 'bipolar' || id === 'land' ? 20 : 16;
}

// Where the drum finds each character of a row, like contentFlapIndex(): unknown ones are the
// last flap. Returns the flaps from blank to each. Clock digits count as the longest way.
function waysFromBlank(row, alphabet) {
  const flaps = alphabet || FLAPS;
  const at = (c) => { const i = flaps.indexOf(c); return i < 0 ? flaps.length - 1 : i; };
  return Array.from(row.replace(/%[HmS]/g, '99'), (c) => (at(c) - at(' ') + flaps.length) % flaps.length);
}

/** `stagger` of every line for one frame */
function staggers(id, rows, flaps, speed) {
  if (id === 'bipolar') {
    // A line with a blank left half doesn't wait for it, so it gets that time as a pause
    const waits = rows.map((row, i) => {
      const ways = waysFromBlank(row, flaps[i]);
      return ways.slice(0, Math.ceil(ways.length / 2)).some((n) => n > 0);
    });
    const any = waits.some(Boolean);
    return waits.map((own) => (any && !own ? Math.min(STAGGER_MAX, STAGGER + speed.half) : STAGGER));
  }
  if (id === 'tease') {
    // Every line's last flap starts when the line with the longest rush is ready
    const rushes = rows.map((row, i) => {
      const most = Math.max(0, ...waysFromBlank(row, flaps[i]));
      return Math.max(0, most - 1) * speed.turn / (flaps[i] || FLAPS).length;
    });
    const longest = Math.max(...rushes);
    return rushes.map((own) => Math.min(STAGGER_MAX, Math.round(TEASE_PAUSE + longest - own)));
  }
  return rows.map(() => (id === 'wave' || id === 'back' || id === 'random' ? ORDER_STAGGER : STAGGER));
}

/** The frame of one line as content.js takes it, without text and duration */
function look(id, lineCount, stagger, speed) {
  if (id === 'normal') return {};
  const effect = { type: 'together', stagger, move: null, ease: 'linear', spins: 0, delay: 0, rowDelay: 0, black: null };
  if (id === 'lines') return { effect: { ...effect, rowDelay: LINE_GAP } };
  Object.assign(effect, { type: id, black: 'together' });
  if ((id === 'wave' || id === 'back') && lineCount > 1) effect.rowDelay = Math.round(ROW_SPREAD / (lineCount - 1));
  if (id === 'bipolar') effect.move = speed.half;
  if (id === 'land') effect.move = speed.land;
  return { effect, gather: [speed.turn, speed.turn] };
}

/**
 * frames: [{ rows, effect, seconds }], one per part of a message. `rows` are finished strings.
 * now: Unix time in seconds. slow: a line has a 28BYJ-48. flaps: alphabet or null per line.
 * loopSeconds is 0 if nothing repeats: a single frame, also a clock on its own.
 */
function plan(frames, { lineCount, now, slow = false, flaps = [] }) {
  if (!frames.length || !(lineCount >= 1)) return { commands: [], loopSeconds: 0, problem: 'invalid' };
  const speed = slow ? SLOW : FAST;
  const rowsOf = (frame) => Array.from({ length: lineCount }, (_, i) => frame.rows[i] ?? ' '.repeat(frame.rows[0].length));
  const hasClock = (rows) => rows.some((row) => CLOCK.test(row));

  let timeline, options, loopSeconds = 0;
  const first = rowsOf(frames[0]);
  if (frames.length === 1 && hasClock(first)) {
    // Redrawn on the minute (or second), without effect
    const duration = first.some((row) => row.includes('%S')) ? 1 : 60;
    timeline = [{ rows: first, duration }];
    options = { start: Math.floor(now / 60) * 60 };
  } else {
    timeline = [];
    for (const frame of frames) {
      const rows = rowsOf(frame);
      const id = EFFECTS.some((e) => e.id === frame.effect) ? frame.effect : 'normal';
      const change = changeSeconds(id, lineCount, slow);
      const clock = hasClock(rows);
      let left = frame.seconds;
      const shown = clock ? Math.min(left, CLOCK_PIECE) : left;
      timeline.push({ rows, duration: change + shown, id, staggers: staggers(id, rows, flaps, speed) });
      for (left -= shown; left > 0; left -= CLOCK_PIECE) timeline.push({ rows, duration: Math.min(left, CLOCK_PIECE) });
    }
    options = { start: Math.floor(now) + 2 };
    if (frames.length === 1) options.loops = 1;
    else loopSeconds = timeline.reduce((sum, f) => sum + f.duration, 0);
  }

  const commands = Array.from({ length: lineCount }, (_, line) => playContentCommand(timeline.map((f) => ({
    text: f.rows[line],
    duration: f.duration,
    ...(f.id && look(f.id, lineCount, f.staggers[line], speed)),
  })), { ...options, row: line }));

  let problem = null;
  for (const command of commands) {
    const found = contentProblem(command);
    if (found === 'invalid') { problem = 'invalid'; break; }
    if (found || byteLength(command.slice('@:PLAYCONTENT:'.length)) > STORED_MAX) problem = 'length';
  }
  return { commands, loopSeconds, problem };
}

return { EFFECTS, plan };
})(typeof module === 'object' ? require('./effect-panel.js').EFFECT_LABELS : EFFECT_LABELS,
  typeof module === 'object' ? require('./content.js') : window);

if (typeof module === 'object') module.exports = BoardCommands;
else window.BoardCommands = BoardCommands;
})();
