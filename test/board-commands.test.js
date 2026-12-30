const test = require('node:test');
const assert = require('node:assert/strict');
const { byteLength, parseContent } = require('../src/renderer/content.js');
const { EFFECTS, plan } = require('../src/renderer/board-commands.js');

const NOW = 1798387200;
const FLAPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?0123456789.,!=: ';
const row = (text) => text.padEnd(20);
const frame = (effect, rows, seconds = 6) => ({ effect, rows: rows.map(row), seconds });
const make = (frames, more) => plan(frames, { lineCount: frames[0].rows.length, now: NOW, slow: false, flaps: [], ...more });
const framesOf = (command) => parseContent(command).frames;

test('effects', () => {
  assert.deepEqual(EFFECTS.map((e) => e.label), ['Normal', 'Line by line', 'All at once', 'Wave', 'Wave back', 'Centre out',
    'Edges in', 'Random', 'Lightning', 'Marching band', 'Bipolar', 'Last flap', 'Land together']);
});

test('one message plays once', () => {
  const { commands, loopSeconds, problem } = make([frame('normal', ['HI', ''])]);
  assert.equal(problem, null);
  assert.equal(loopSeconds, 0);
  assert.deepEqual(commands, [`@:PLAYCONTENT:t${NOW + 2},n1|h10000:${row('HI')}`, `@:PLAYCONTENT:t${NOW + 2},n1|h10000:${row('')}`]);
});

test('a playlist is endless, with the same durations on every line', () => {
  const { commands, loopSeconds } = make([frame('lines', ['A', 'B', 'C']), frame('wave', ['D', 'E', 'IT IS %H:%m'])]);
  assert.equal(loopSeconds, 12 + 14); // 6 + 4 + 2 for line by line, 6 + 8 for the wave
  assert.equal(commands[2],
    `@:PLAYCONTENT:t${NOW + 2}|h12000,w2000:${row('C')}|h14000,wave,s100,w600,b,g2400-2400:${row('IT IS %H:%m')}`);
});

test('tokens per effect', () => {
  const tokens = (id, slow) => make([frame(id, ['A', 'B', 'C'])], { slow }).commands[1].split('|')[1].split(':')[0];
  assert.equal(tokens('normal'), 'h10000');
  assert.equal(tokens('lines'), 'h12000,w1000');
  assert.equal(tokens('together'), 'h12000,b,g2400-2400');
  assert.equal(tokens('back'), 'h14000,back,s100,w300,b,g2400-2400');
  assert.equal(tokens('random'), 'h14000,random,s100,b,g2400-2400');
  assert.equal(tokens('march'), 'h15000,march,b,g2400-2400');
  assert.equal(tokens('bipolar'), 'h14000,bipolar,d2500,b,g2400-2400');
  assert.equal(tokens('land'), 'h14000,land,b,g2400-2400');
  assert.equal(tokens('land', true), 'h26000,land,d12000,b,g6000-6000');
  assert.equal(tokens('bipolar', true), 'h26000,bipolar,d6500,b,g6000-6000');
  assert.equal(tokens('center', true), 'h22000,center,b,g6000-6000');
  assert.equal(tokens('lines', true), 'h16000,w1000');
});

test('a clock in a playlist is redrawn every 10 s without the effect', () => {
  const { commands, loopSeconds } = make([frame('wave', ['%H:%m', ''], 60), frame('normal', ['X', ''])]);
  for (const command of commands) {
    const frames = framesOf(command);
    assert.deepEqual(frames.map((f) => f.hold / 1000), [18, 10, 10, 10, 10, 10, 10]);
    assert.deepEqual(frames.map((f) => f.type), ['wave', ...Array(6).fill('together')]);
    assert.ok(frames.slice(1, 6).every((f) => f.black === null && f.wait === 0));
  }
  assert.equal(loopSeconds, 78);
});

test('a clock on its own', () => {
  const { commands, loopSeconds } = make([frame('wave', ['%H:%m', ''])], { now: NOW + 59.5 });
  assert.equal(commands[0], `@:PLAYCONTENT:t${NOW}|h60000:${row('%H:%m')}`);
  assert.equal(loopSeconds, 0);
  assert.match(make([frame('normal', ['%S', ''])]).commands[1], /\|h1000: {20}$/);
});

test('problems', () => {
  const many = (n, effect) => Array.from({ length: n }, () => frame(effect, ['A']));
  assert.equal(make(many(18, 'bipolar')).problem, null);
  const long = make(many(36, 'bipolar'));
  assert.equal(long.problem, 'length');
  assert.ok(byteLength(long.commands[0]) > 1024);
  assert.equal(make([frame('normal', ['A\n'])]).problem, 'invalid');
  assert.equal(plan([], { lineCount: 2, now: NOW }).problem, 'invalid');
});

// contentPlan() of content_effects.h for `bipolar` and `tease` after "b,g…", reduced to when
// (ms after the start) each module starts its last move. Unchanged by the old text.
function starts(command, alphabet = FLAPS, turn = 2400) {
  const [f] = framesOf(command);
  const flap = turn / alphabet.length;
  const at = (c) => { const i = alphabet.indexOf(c); return i < 0 ? alphabet.length - 1 : i; };
  const ways = [...f.text].map((c) => (at(c) - at(' ') + alphabet.length) % alphabet.length);
  const stagger = f.stagger;
  const [, allBlack] = f.gather;
  if (f.type === 'tease') {
    const gathered = Math.max(...ways.map((n) => Math.max(0, n - 1))) * flap;
    return ways.filter((n) => n > 0).map((n) => allBlack + Math.max(gathered, (n - 1) * flap) + stagger);
  }
  const half = Math.ceil(ways.length / 2);
  const gathered = ways.slice(0, half).some((n) => n > 0) ? Math.max(f.move || 0, Math.max(...ways.slice(0, half)) * flap) : 0;
  return ways.filter((n, i) => i >= half && n > 0).map(() => allBlack + gathered + stagger);
}
const spread = (times) => Math.max(...times) - Math.min(...times);

test('Bipolar and Last flap: right halves and last flaps of three lines start together', () => {
  const boards = [
    ['  WELCOME TO THE', '  FLIP FORWARD     9', 'AB           MORNING'],
    ['          RIGHT HALF', 'LEFT AND THE RIGHT', ''],
    ['A             B', '       Z?0123456789', '            :::'],
  ];
  for (const rows of boards) {
    for (const effect of ['bipolar', 'tease']) {
      const { commands } = make([frame(effect, rows)]);
      const times = commands.flatMap((c) => starts(c));
      assert.ok(times.length > 1 && spread(times) <= 2, `${effect} ${spread(times)}`);
    }
  }
});

test('Last flap counts on each line\'s own flaps', () => {
  const other = ' ZYXWVUTSRQPONMLKJIHGFEDCBA';
  const { commands } = make([frame('tease', ['Z', 'Z'])], { flaps: [other, null] });
  const times = [...starts(commands[0], other), ...starts(commands[1])];
  assert.ok(spread(times) <= 2, String(spread(times)));
});

test('a slow line with a blank left half can only pause 5 s', () => {
  const { commands } = make([frame('bipolar', ['AB', '          CD'])], { slow: true });
  assert.deepEqual(commands.map((c) => framesOf(c)[0].stagger), [150, 5000]);
});
