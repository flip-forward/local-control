const test = require('node:test');
const assert = require('node:assert/strict');
const { moduleCount, layoutText, textCommand, playlistCommand } = require('../src/renderer/commands.js');
const { effectsForced, effectsShown, supportsEffects, isContentCommand } = require('../src/effects.js');

const HELLO = 'HELLO'.padEnd(20), WORLD = 'WORLD'.padEnd(20);
const wave = { type: 'wave', stagger: 60, move: null, ease: 'linear', spins: 0, delay: 0, rowDelay: 0, black: 'together' };

test('without an effect: the commands from before effects existed', () => {
  assert.equal(textCommand(HELLO, '', null), '@:SHOWWORD:HELLO               ');
  assert.equal(textCommand('%H:%m', '60', null), '@:SHOWPERIODIC:60000:%H:%m');
  assert.equal(textCommand('A', '0.5', null), '@:SHOWPERIODIC:500:A');
  const frames = [{ text: HELLO, duration: 5, effect: null }, { text: WORLD, duration: 90000, effect: null }];
  assert.equal(playlistCommand(frames, null), '@:PLAYLIST:HELLO               %5%WORLD               %90000');
  assert.equal(playlistCommand(frames, 1700000000), '@:PLAYLIST:HELLO               %5%WORLD               %90000|1700000000');
});

const NO_SIZE = { cols: 0, rows: 0, align: false }; // empty fields

test('padding without an effect: as before effects existed', () => {
  assert.equal(layoutText('HELLO', NO_SIZE, null), HELLO);
  assert.equal(layoutText('A'.repeat(25), NO_SIZE, null), 'A'.repeat(25));
  // The size only counts with magic align
  assert.equal(layoutText('HELLO', { cols: 10, rows: 1, align: false }, null), HELLO);
  assert.equal(layoutText('HELLO', { cols: 10, rows: 1, align: true }, null), '  HELLO             ');
  assert.equal(layoutText('GOOD DAY YOU ALL', { cols: 10, rows: 2, align: true }, null), ' GOOD DAY  YOU ALL  ');
  assert.equal(layoutText('HI', { cols: 15, rows: 2, align: true }, null), '      HI'.padEnd(30));
  assert.throws(() => layoutText('HI', { ...NO_SIZE, align: true }, null), /Enter the display size/);
  assert.throws(() => layoutText('HELLO', { cols: 3, rows: 1, align: true }, null), /doesn't fit/);
});

test('padding with an effect: the number of modules, if known', () => {
  assert.equal(layoutText('HELLO', NO_SIZE, wave), HELLO);
  assert.equal(layoutText('HELLO', { cols: 10, rows: 0, align: false }, wave), HELLO);
  assert.equal(layoutText('HELLO', { cols: 10, rows: 1, align: false }, wave), 'HELLO     ');
  assert.equal(layoutText('HELLO', { cols: 15, rows: 2, align: false }, wave), 'HELLO'.padEnd(30));
  assert.equal(layoutText('HELLO', { cols: 10, rows: 1, align: true }, wave), '  HELLO   ');
  // Nothing is cut off if the size is wrong
  assert.equal(layoutText('HELLO', { cols: 3, rows: 1, align: false }, wave), 'HELLO');
  assert.throws(() => layoutText('HI', { ...NO_SIZE, align: true }, wave), /Enter the display size/);
  assert.deepEqual([moduleCount({ cols: 10, rows: 2 }), moduleCount({ cols: 21, rows: 1 }), moduleCount({ cols: 1.5, rows: 1 })], [20, null, null]);
});

test('with an effect', () => {
  assert.equal(textCommand(HELLO, '', wave), '@:SHOWCONTENT:wave,s60,b:HELLO               ');
  assert.equal(textCommand('%H:%m', '60', wave), '@:PLAYCONTENT:|h60000,wave,s60,b:%H:%m');
  const frames = [{ text: HELLO, duration: 5, effect: wave }, { text: WORLD, duration: 2, effect: null }];
  assert.equal(playlistCommand(frames, null), '@:PLAYCONTENT:|h5000,wave,s60,b:HELLO               |h2000:WORLD               ');
  assert.equal(playlistCommand(frames, 1700000000), '@:PLAYCONTENT:t1700000000|h5000,wave,s60,b:HELLO               |h2000:WORLD               ');
});

test('what does not fit is refused', () => {
  assert.throws(() => textCommand('A', '0.4', wave), /1 second/);
  assert.throws(() => playlistCommand([{ text: 'A', duration: 86401, effect: wave }], null), /24 hours/);
  assert.throws(() => textCommand('A'.repeat(300), '', wave), /too long/);
  assert.throws(() => textCommand('A\t', '', wave), /can't be shown/);
});

test('hidden unless LOCAL_CONTROL_EFFECTS is 1', () => {
  for (const shown of [effectsShown, effectsForced]) {
    for (const value of [undefined, '', '0', 'true']) assert.equal(shown({ LOCAL_CONTROL_EFFECTS: value }), false);
    assert.equal(shown({ LOCAL_CONTROL_EFFECTS: '1' }), true);
  }
});

test('needs firmware 1.2.0', () => {
  for (const v of ['1.1.3', '1.1.99', '0.9.0']) assert.equal(supportsEffects(v), false, v);
  for (const v of ['1.2.0', '1.2.0-rc.1', '1.10.0', '2.0.0', '0.0.0-dev', null, undefined, '', 'custom']) assert.equal(supportsEffects(v), true, v);
});

test('the main process recognises the new commands', () => {
  for (const c of ['@:SHOWCONTENT::A', '0:PLAYCONTENT:|h1000:A']) assert.equal(isContentCommand(c), true, c);
  for (const c of ['@:SHOWWORD:SHOWCONTENT:A', '@:PLAYLIST:A%5', '@:SHOWPERIODIC:5:PLAYCONTENT']) assert.equal(isContentCommand(c), false, c);
});
