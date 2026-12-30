// Boards: multi-line displays made of independent single-line displays, one per line.
// A board has a list of messages; each is one text that is wrapped and spread over the lines.
(() => {

const MAX_COLS = 20;
const ALIGNS = ['left', 'center', 'right'];
const SECONDS = 6;
const MAX_SECONDS = 86400; // the longest hold time the firmware takes
const TOKEN = /^%[HmS]$/; // clock: two characters in the text, two digits on the flaps
const PARTS = /%[HmS]|[\s\S]/gu; // a text as characters, a clock token as one

const newId = () => `board-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const newLine = (display) => ({ displayId: display?.id ?? null, displayName: display?.name ?? '' });
const newMessage = ({ effect = 'normal', seconds = SECONDS, align = 'center' } = {}) => ({ text: '', effect, seconds, align });
const str = (value) => (typeof value === 'string' ? value : '');
const length = (text) => [...text].length;

/** `displays` ([{id, name}]) are assigned to the lines in order */
function create(name, displays = [], lineCount = 2) {
  const count = Math.max(1, lineCount, displays.length);
  const lines = Array.from({ length: count }, (_, i) => newLine(displays[i]));
  return { id: newId(), name, cols: MAX_COLS, lines, messages: [newMessage()] };
}

function sanitizeMessage(message) {
  // The effects are listed in board-commands.js; checked against it where it is loaded
  const effects = globalThis.BoardCommands?.EFFECTS;
  const effect = str(message?.effect);
  const seconds = message?.seconds;
  return {
    text: str(message?.text).replace(/\r\n?/g, '\n'),
    effect: effect && (!effects || effects.some((e) => e.id === effect)) ? effect : 'normal',
    seconds: Number.isInteger(seconds) && seconds >= 1 && seconds <= MAX_SECONDS ? seconds : SECONDS,
    align: ALIGNS.includes(message?.align) ? message.align : 'center',
  };
}

// Boards used to have one text per line: those become one message
function migrate(board) {
  const lines = Array.isArray(board.lines) ? board.lines : [];
  const text = lines.map((line) => str(line?.text)).join('\n').replace(/^(\s*\n)+|\s+$/g, '');
  return [{ text, align: board.align }];
}

function sanitize(board) {
  const cols = Number.isInteger(board.cols) && board.cols >= 1 && board.cols <= MAX_COLS ? board.cols : MAX_COLS;
  const used = new Set(); // a display belongs to one line only
  const lines = (Array.isArray(board.lines) ? board.lines : []).map((line) => {
    let displayId = str(line?.displayId) || null;
    if (used.has(displayId)) displayId = null;
    if (displayId) used.add(displayId);
    return { displayId, displayName: displayId ? str(line.displayName) : '' };
  });
  const messages = (Array.isArray(board.messages) ? board.messages : migrate(board)).map(sanitizeMessage);
  return {
    id: str(board.id) || newId(),
    name: str(board.name),
    cols,
    lines: lines.length ? lines : [newLine()],
    messages: messages.length ? messages : [newMessage()],
  };
}

/** Stored JSON to boards; bad input gives [] */
function parse(json) {
  try {
    const boards = JSON.parse(json);
    if (!Array.isArray(boards)) return [];
    return boards.filter((b) => b && typeof b === 'object' && !Array.isArray(b)).map(sanitize);
  } catch {
    return [];
  }
}

// Capitals and plain quotes and dashes; the time tokens keep their case (%m minutes, %S seconds).
// Characters that would grow ('ß' → 'SS') stay as they are.
function normalize(text) {
  return text.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'").replace(/[‒–—―]/g, '-').replace(PARTS, (part) => {
    if (TOKEN.test(part)) return part;
    const upper = part.toUpperCase();
    return upper.length === part.length ? upper : part;
  });
}

// A word that is longer than a row, in pieces; a time token is never cut
function chop(word, cols) {
  const pieces = [''];
  for (const part of word.match(PARTS)) {
    const last = pieces.length - 1;
    if (pieces[last] && length(pieces[last] + part) > cols) pieces.push(part);
    else pieces[last] += part;
  }
  return pieces;
}

function greedy(words, cols) {
  const rows = [];
  for (const word of words) {
    const last = rows.length - 1;
    if (last >= 0 && length(rows[last]) + 1 + length(word) <= cols) rows[last] += ` ${word}`;
    else rows.push(word);
  }
  return rows;
}

// One typed line as rows of at most `cols`, evenly filled. Words that had to be split go to `splitWords`
function wrap(line, cols, splitWords) {
  const words = line.split(/\s+/).filter(Boolean).flatMap((word) => {
    if (length(word) <= cols) return [word];
    splitWords.push(word);
    return chop(word, cols);
  });
  const rows = greedy(words, cols);
  // The narrowest width that needs no more rows
  const longest = Math.max(0, ...words.map(length));
  for (let width = longest; width < cols; width++) {
    const narrow = greedy(words, width);
    if (narrow.length === rows.length) return narrow;
  }
  return rows;
}

function align(row, cols, to) {
  const free = Math.max(0, cols - length(row));
  const before = to === 'left' ? 0 : to === 'right' ? free : Math.floor(free / 2);
  return ' '.repeat(before) + row + ' '.repeat(free - before);
}

/**
 * A message as parts of exactly `rows` finished rows: capitals, aligned, padded to `cols`.
 * Enter is kept and a blank line is a blank row. A short text is centred vertically.
 */
function split(message, { cols, rows }) {
  const splitWords = [];
  const text = message.text.replace(/^(\s*\n)+|\s+$/g, '');
  const wrapped = text.trim()
    ? text.split('\n').flatMap((line) => (line.trim() ? wrap(normalize(line), cols, splitWords) : ['']))
    : [];
  const parts = [];
  while (wrapped.length) {
    if (parts.length && !wrapped[0]) { wrapped.shift(); continue; } // no blank row at the top of a further part
    const part = wrapped.splice(0, rows);
    const top = Math.floor((rows - part.length) / 2);
    parts.push(Array.from({ length: rows }, (_, i) => align(part[i - top] ?? '', cols, message.align)));
  }
  return { parts, splitWords };
}

/** A new, empty message at the end, with effect, time and alignment of the last one */
function addMessage(board) {
  board.messages.push(newMessage(board.messages[board.messages.length - 1]));
}

function removeMessage(board, i) {
  if (board.messages.length > 1 && i >= 0 && i < board.messages.length) board.messages.splice(i, 1);
}

/** The message at `from` moves to position `to` */
function moveMessage(board, from, to) {
  const inRange = (n) => n >= 0 && n < board.messages.length;
  if (inRange(from) && inRange(to)) board.messages.splice(to, 0, ...board.messages.splice(from, 1));
}

function addLine(board) {
  board.lines.push(newLine());
}

function removeLine(board, i) {
  if (board.lines.length > 1 && i >= 0 && i < board.lines.length) board.lines.splice(i, 1);
}

function moveLine(board, i, delta) {
  const to = i + delta;
  const inRange = (n) => n >= 0 && n < board.lines.length;
  if (inRange(i) && inRange(to)) board.lines.splice(to, 0, ...board.lines.splice(i, 1));
}

const Boards = {
  MAX_COLS, create, parse, normalize, split, addMessage, removeMessage, moveMessage, addLine, removeLine, moveLine,
};

if (typeof module === 'object') module.exports = Boards;
else window.Boards = Boards;
})();
