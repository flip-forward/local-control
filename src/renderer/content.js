// Same code as packages/control-ui/src/content.js in the flipforward-admin repo, as a plain script that Node can load too.
// SHOWCONTENT / PLAYCONTENT v1: text with an effect. Format: docs/showcontent.md in the firmware
// repo. Kept to old, plain JavaScript because the display's own page and the local-control app
// carry a copy.

var EFFECT_TYPES = ['together', 'wave', 'back', 'center', 'edges', 'random', 'lightning', 'march', 'bipolar', 'tease', 'land'];
var CLEARS = ['together', 'wave', 'back', 'center', 'edges', 'random'];
var EASES = ['linear', 'in', 'out', 'inout'];
var EFFECT_LIMITS = { stagger: 5000, move: 60000, spins: 5, delay: 60000, rowDelay: 10000 };

var EASE_TOKENS = { linear: 'el', in: 'ei', out: 'eo', inout: 'eio' };
var STAGGER = 150, TEASE_STAGGER = 1000;
// Smallest and largest number behind each letter
var NUMBERS = { s: [0, 5000], d: [1, 60000], r: [0, 5], w: [0, 120000], h: [1000, 86400000], t: [1, 4294967295], n: [1, 1000] };
var GATHER_MAX = 999999;
var FRAME_MAX = 255;
// The head adds "k," and ",g<ms>-<ms>" to a frame before it goes down the chain
var KEEP_ROOM = 2, GATHER_ROOM = 13;

/** Checks an effect from storage. Same result as normalizeEffect in display/src/animation/effects.ts, but null for none. */
function cleanEffect(input) {
  if (!input || typeof input !== 'object' || EFFECT_TYPES.indexOf(input.type) < 0) return null;
  function int(key, fallback) {
    var v = input[key];
    return typeof v === 'number' && isFinite(v) ? Math.min(EFFECT_LIMITS[key], Math.max(0, Math.round(v))) : fallback;
  }
  return {
    type: input.type,
    stagger: int('stagger', STAGGER),
    move: int('move', 0) || null,
    ease: EASES.indexOf(input.ease) < 0 ? 'linear' : input.ease,
    spins: int('spins', 0),
    delay: int('delay', 0),
    rowDelay: int('rowDelay', 0),
    black: input.black === null || CLEARS.indexOf(input.black) >= 0 ? input.black : 'together'
  };
}

/** Everything between "SHOWCONTENT:" and the text. `gather` is [longest, black] in ms, see "g" in the format. */
function contentTiming(effect, row, gather) {
  if (!effect) return '';
  var type = effect.type, out = [];
  var ownPace = type === 'lightning' || type === 'march' || type === 'land';
  var wait = Math.min(NUMBERS.w[1], effect.delay + (row || 0) * effect.rowDelay);
  if (type !== 'together') out.push(type);
  if (type !== 'together' && type !== 'land' && effect.stagger !== (type === 'tease' ? TEASE_STAGGER : STAGGER)) out.push('s' + effect.stagger);
  if (effect.move && type !== 'lightning' && type !== 'march') out.push('d' + effect.move);
  if (effect.ease !== 'linear' && !ownPace) out.push(EASE_TOKENS[effect.ease]);
  if (effect.spins && type !== 'land') out.push('r' + effect.spins);
  if (wait) out.push('w' + wait);
  if (effect.black) out.push('b' + (effect.black === 'together' ? '' : effect.black));
  if (gather) {
    var longest = Math.min(GATHER_MAX, Math.round(gather[0]));
    if (effect.black) out.push('g' + longest + '-' + Math.min(GATHER_MAX, Math.round(gather[1])));
    else if (type === 'march' || type === 'tease' || type === 'bipolar') out.push('g' + longest);
  }
  return out.join(',');
}

function showContentCommand(text, effect) {
  return '@:SHOWCONTENT:' + contentTiming(effect, 0) + ':' + text;
}

/**
 * One command per row. Frames are { text, duration (s), effect?, gather? }.
 * Options: start (Unix seconds), loops (none = forever), row (for the row delay).
 */
function playContentCommand(frames, options) {
  var head = [];
  if (options.start) head.push('t' + options.start);
  if (options.loops) head.push('n' + options.loops);
  return '@:PLAYCONTENT:' + head.join(',') + frames.map(function (f) {
    var timing = contentTiming(f.effect, options.row, f.gather);
    return '|h' + f.duration * 1000 + (timing ? ',' + timing : '') + ':' + f.text.replace(/[\\|]/g, '\\$&');
  }).join('');
}

/** UTF-8 bytes */
function byteLength(s) {
  var n = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c < 0xe000) ? 2 : 3;
  }
  return n;
}

// The number behind a one-letter token. undefined: not such a token. null: malformed or out of range
function number(token, letter) {
  if (token.charAt(0) !== letter || /^.[a-z]/i.test(token)) return undefined;
  var digits = token.slice(1), range = NUMBERS[letter];
  return /^\d+$/.test(digits) && +digits >= range[0] && +digits <= range[1] ? +digits : null;
}

function parseTiming(timing) {
  var end = timing.indexOf(';');
  var tokens = (end < 0 ? timing : timing.slice(0, end)).split(',');
  var f = { type: 'together', stagger: null, move: null, ease: 'linear', spins: 0, wait: 0, black: null, gather: null, hold: null, keep: false };
  var fields = { s: 'stagger', d: 'move', r: 'spins', w: 'wait', h: 'hold' };
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i], letter = token.charAt(0), v;
    if (token !== 'together' && EFFECT_TYPES.indexOf(token) >= 0) f.type = token;
    else if (letter === 'b' && (token === 'b' || (token !== 'btogether' && CLEARS.indexOf(token.slice(1)) >= 0))) f.black = token.slice(1) || 'together';
    else if (token === 'k') f.keep = true;
    else if (letter === 'e') EASES.forEach(function (ease) { if (EASE_TOKENS[ease] === token) f.ease = ease; });
    else if (letter === 'g' && !/^g[a-z]/i.test(token)) {
      v = /^g(\d+)(?:-(\d+))?$/.exec(token);
      if (!v || +v[1] > GATHER_MAX || +(v[2] || 0) > GATHER_MAX) return null;
      f.gather = v[2] === undefined ? [+v[1]] : [+v[1], +v[2]];
    } else if (fields.hasOwnProperty(letter)) {
      v = number(token, letter);
      if (v === null) return null;
      if (v !== undefined) f[fields[letter]] = v;
    }
  }
  if (f.stagger === null) f.stagger = f.type === 'tease' ? TEASE_STAGGER : STAGGER;
  return f;
}

/** Reads a command like the firmware does. null if it would be rejected. */
function parseContent(command) {
  var parts = /^(?:@|\d{1,3}):(SHOWCONTENT|PLAYCONTENT):([\s\S]*)$/.exec(command);
  if (!parts) return null;
  var play = parts[1] === 'PLAYCONTENT', result = { play: play, start: null, loops: null, frames: [] };
  var pieces = [parts[2]];
  if (play) {
    // Split at every "|" that isn't escaped
    pieces = [''];
    for (var i = 0; i < parts[2].length; i++) {
      var c = parts[2].charAt(i), next = parts[2].charAt(i + 1);
      if (c === '\\' && (next === '|' || next === '\\')) { pieces[pieces.length - 1] += next; i++; }
      else if (c === '|') pieces.push('');
      else pieces[pieces.length - 1] += c;
    }
    var options = pieces.shift().split(',');
    for (var o = 0; o < options.length; o++) {
      var start = number(options[o], 't'), loops = number(options[o], 'n');
      if (start === null || loops === null) return null;
      if (start !== undefined) result.start = start;
      if (loops !== undefined) result.loops = loops;
    }
    if (!pieces.length) return null;
  }
  for (var p = 0; p < pieces.length; p++) {
    var colon = pieces[p].indexOf(':');
    var frame = colon < 0 ? null : parseTiming(pieces[p].slice(0, colon));
    if (!frame || (play && frame.hold === null)) return null;
    frame.text = pieces[p].slice(colon + 1);
    // As the head sends it: without the hold time, with its own additions
    var timing = pieces[p].slice(0, colon).replace(/(^|,)h\d+(?=,|;|$)/, '').replace(/^,/, '');
    frame.bytes = byteLength('@:SHOWCONTENT:' + timing + ':' + frame.text) + KEEP_ROOM + (frame.gather ? 0 : GATHER_ROOM);
    result.frames.push(frame);
  }
  return result;
}

/**
 * Why a command can't be sent: 'invalid', 'frame' (a frame doesn't fit the chain),
 * 'length' (over maxLength bytes inside the JSON of an MQTT message), or null if all is well.
 */
function contentProblem(command, maxLength) {
  var parsed = /[\x00-\x1f\x7f]/.test(command) ? null : parseContent(command);
  if (!parsed) return 'invalid';
  for (var i = 0; i < parsed.frames.length; i++) if (parsed.frames[i].bytes > FRAME_MAX) return 'frame';
  return maxLength && byteLength(JSON.stringify(command)) - 2 > maxLength ? 'length' : null;
}

if (typeof module === 'object') module.exports = { EFFECT_TYPES, CLEARS, EASES, EFFECT_LIMITS, cleanEffect, contentTiming, showContentCommand, playContentCommand, byteLength, parseContent, contentProblem };
