const test = require('node:test');
const assert = require('node:assert/strict');
const Boards = require('../src/renderer/boards.js');

const message = (text, align = 'left') => ({ text, effect: 'normal', seconds: 6, align });
const parts = (text, cols = 20, rows = 3) => Boards.split(message(text), { cols, rows }).parts.map((p) => p.map((r) => r.trimEnd()));

test('create assigns displays in order and starts with one empty message', () => {
  const board = Boards.create('Hall', [{ id: 'a', name: 'A' }]);
  assert.deepEqual(board.lines, [{ displayId: 'a', displayName: 'A' }, { displayId: null, displayName: '' }]);
  assert.equal(board.cols, 20);
  assert.deepEqual(board.messages, [{ text: '', effect: 'normal', seconds: 6, align: 'center' }]);
  assert.equal(Boards.create('x', [1, 2, 3].map((n) => ({ id: `${n}`, name: `${n}` }))).lines.length, 3);
});

test('parse tolerates bad input and sanitises', () => {
  for (const bad of [null, '', 'nope', '{}', '[1,null]']) assert.deepEqual(Boards.parse(bad), []);
  const [board] = Boards.parse(JSON.stringify([{
    cols: 99,
    lines: [{ displayId: 'a', displayName: 'A' }, { displayId: 'a' }],
    messages: [{ text: 'a\r\nb', effect: 'wave', seconds: 0, align: 'x' }, null],
  }]));
  assert.equal(board.cols, 20);
  assert.equal(board.lines[1].displayId, null);
  assert.deepEqual(board.messages, [
    { text: 'a\nb', effect: 'wave', seconds: 6, align: 'center' },
    { text: '', effect: 'normal', seconds: 6, align: 'center' },
  ]);
  const [empty] = Boards.parse('[{"messages":[]}]');
  assert.equal(empty.lines.length, 1);
  assert.equal(empty.messages.length, 1);
  const stored = [Boards.create('n')];
  assert.deepEqual(Boards.parse(JSON.stringify(stored)), stored);
});

test('parse turns old line texts into one message', () => {
  const [board] = Boards.parse(JSON.stringify([{ align: 'right', lines: [{ text: 'hello' }, { text: 'world' }, { text: '' }] }]));
  assert.deepEqual(board.messages, [{ text: 'hello\nworld', effect: 'normal', seconds: 6, align: 'right' }]);
  assert.equal(board.lines.length, 3);
  assert.equal('text' in board.lines[0], false);
});

test('normalize: capitals, plain quotes and dashes, time tokens kept', () => {
  assert.equal(Boards.normalize('now %H:%m:%S ß'), 'NOW %H:%m:%S ß');
  assert.equal(Boards.normalize('“a” ‘b’ – —'), '"A" \'B\' - -');
});

test('split: as few rows as needed, evenly filled, centred', () => {
  assert.deepEqual(parts('hello world'), [['', 'HELLO WORLD', '']]);
  assert.deepEqual(parts('Welcome to flip forward', 20, 2), [['WELCOME TO', 'FLIP FORWARD']]);
  assert.deepEqual(parts('a\n\nb'), [['A', '', 'B']]);
  assert.deepEqual(parts('  \n \n'), []);
});

test('split: aligned and padded rows', () => {
  const row = (align) => Boards.split(message('hi', align), { cols: 6, rows: 1 }).parts[0][0];
  assert.equal(row('left'), 'HI    ');
  assert.equal(row('center'), '  HI  ');
  assert.equal(row('right'), '    HI');
});

test('split: a long message continues in further parts', () => {
  assert.deepEqual(parts('a\nb\nc\n\nd', 5, 3), [['A', 'B', 'C'], ['', 'D', '']]);
});

test('split: long words are split, time tokens are not', () => {
  const result = Boards.split(message('abcdefgh'), { cols: 5, rows: 2 });
  assert.deepEqual(result.splitWords, ['ABCDEFGH']);
  assert.deepEqual(result.parts, [['ABCDE', 'FGH  ']]);
  assert.deepEqual(parts('ab%H:%m', 3, 3), [['AB', '%H:', '%m']]);
});

test('message editing', () => {
  const board = Boards.create('b');
  Object.assign(board.messages[0], { text: 'one', effect: 'wave', seconds: 10, align: 'left' });
  Boards.addMessage(board);
  assert.deepEqual(board.messages[1], { text: '', effect: 'wave', seconds: 10, align: 'left' });
  Boards.moveMessage(board, 1, 0);
  assert.equal(board.messages[1].text, 'one');
  Boards.moveMessage(board, 0, 2);
  assert.equal(board.messages[1].text, 'one');
  Boards.removeMessage(board, 0);
  Boards.removeMessage(board, 0);
  assert.equal(board.messages.length, 1);
});

test('line editing', () => {
  const board = Boards.create('b', [{ id: 'a', name: 'A' }]);
  Boards.moveLine(board, 0, 1);
  assert.equal(board.lines[1].displayId, 'a');
  Boards.moveLine(board, 1, 1);
  assert.equal(board.lines[1].displayId, 'a');
  Boards.addLine(board);
  assert.equal(board.lines.length, 3);
  for (let i = 0; i < 5; i++) Boards.removeLine(board, 0);
  assert.equal(board.lines.length, 1);
});
