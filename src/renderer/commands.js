// What "Send" and "Send Playlist" send. Without an effect these are the commands every firmware knows.
const { LINE_SIZE, moduleCount, layoutText, textCommand, playlistCommand } = (({ contentProblem, playContentCommand, showContentCommand }) => {

const LINE_SIZE = 20;
const validSize = (n) => Number.isInteger(n) && n >= 1 && n <= LINE_SIZE;

/** Modules of the display, null if nobody entered its size */
function moduleCount({ cols, rows }) {
  return validSize(cols) && validSize(rows) ? cols * rows : null;
}

// Word-wrap and center text on a cols × rows grid, returned row by row.
// Time tokens (%H, %m, %S) are as wide as the two digits they expand to.
function centerText(text, cols, rows) {
  const lines = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + word.length <= cols) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  if (lines.length > rows || lines.some((l) => l.length > cols)) {
    throw new Error(`"${text}" doesn't fit on ${cols} × ${rows}.`);
  }
  const top = Math.floor((rows - lines.length) / 2);
  return ' '.repeat(top * cols) + lines
    .map((l) => (' '.repeat(Math.floor((cols - l.length) / 2)) + l).padEnd(cols))
    .join('');
}

// Trailing blanks clear modules still showing a previous, longer text. An effect takes the text's
// length for the number of modules, so with one it is padded to the real size if that is known.
function layoutText(text, { cols, rows, align }, effect) {
  const modules = moduleCount({ cols, rows });
  const length = effect && modules ? modules : Math.max(LINE_SIZE, align ? modules : 0);
  if (!align) return text.padEnd(length);
  if (!modules) {
    throw new Error(`Enter the display size (columns × rows, 1–${LINE_SIZE} each) to use magic align.`);
  }
  return centerText(text, cols, rows).padEnd(length);
}

function checked(command) {
  const problem = contentProblem(command);
  if (problem === 'frame') throw new Error('The text is too long for an effect.');
  if (problem) throw new Error("This text can't be shown with an effect.");
  return command;
}

function checkSeconds(seconds) {
  if (!(seconds >= 1 && seconds <= 86400)) throw new Error('With an effect, times must be 1 second to 24 hours.');
}

/** `interval` is the input's value in seconds, empty = show once */
function textCommand(text, interval, effect) {
  if (!effect) {
    // Firmware format: SHOWPERIODIC:<intervalMs>:<message> (input is in seconds)
    return interval ? `@:SHOWPERIODIC:${Math.round(Number(interval) * 1000)}:${text}` : `@:SHOWWORD:${text}`;
  }
  if (!interval) return checked(showContentCommand(text, effect));
  // Redrawing with an effect is a show of one frame
  const duration = Math.round(Number(interval));
  checkSeconds(duration);
  return checked(playContentCommand([{ text, duration, effect }], {}));
}

/** Frames are { text, duration (s), effect? }, `start` is Unix seconds or null */
function playlistCommand(frames, start) {
  if (!frames.some((f) => f.effect)) {
    return `@:PLAYLIST:${frames.map((f) => `${f.text}%${f.duration}`).join('%')}${start ? `|${start}` : ''}`;
  }
  frames.forEach((f) => checkSeconds(f.duration));
  return checked(playContentCommand(frames, { start }));
}

return { LINE_SIZE, moduleCount, layoutText, textCommand, playlistCommand };
})(typeof module === 'object' ? require('./content.js') : window);

if (typeof module === 'object') module.exports = { LINE_SIZE, moduleCount, layoutText, textCommand, playlistCommand };
