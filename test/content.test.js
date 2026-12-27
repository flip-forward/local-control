// Expected strings from packages/control-ui/test/content.test.mjs in the flipforward-admin repo
const test = require('node:test');
const assert = require('node:assert/strict');
const { CLEARS, EASES, EFFECT_TYPES, byteLength, cleanEffect, contentProblem, contentTiming, parseContent, playContentCommand, showContentCommand } = require('../src/renderer/content.js');

const DEFAULT_EFFECT = { type: 'wave', stagger: 150, move: null, ease: 'linear', spins: 0, delay: 0, rowDelay: 0, black: 'together' };
const fx = (o) => ({ ...DEFAULT_EFFECT, ...o });

test('cleaning', () => {
  for (const e of [null, undefined, 'wave', 5, [], {}, { type: 'nope' }]) assert.equal(cleanEffect(e), null);
  assert.deepEqual(cleanEffect({ type: 'land' }), fx({ type: 'land' }));
  assert.deepEqual(cleanEffect(fx({ black: null })), fx({ black: null }));
  assert.deepEqual(
    cleanEffect({ type: 'tease', stagger: 1e9, move: -5, ease: 'x', spins: 2.6, delay: NaN, rowDelay: '5', black: 'march', more: 1 }),
    fx({ type: 'tease', stagger: 5000, spins: 3 }));
});

test('timing tokens', () => {
  const cases = [
    [null, ''],
    [{ type: 'together', black: null }, ''],
    [{}, 'wave,b'],
    [{ stagger: 60, move: 800, ease: 'inout', black: null }, 'wave,s60,d800,eio'],
    [{ type: 'back', spins: 2, delay: 500, black: 'center', ease: 'in' }, 'back,ei,r2,w500,bcenter'],
    [{ type: 'together', stagger: 60, ease: 'out' }, 'eo,b'],
    [{ type: 'lightning', move: 800, ease: 'in', spins: 1 }, 'lightning,r1,b'],
    [{ type: 'march', stagger: 200, move: 800, ease: 'in' }, 'march,s200,b'],
    [{ type: 'land', stagger: 60, move: 4000, ease: 'in', spins: 1 }, 'land,d4000,b'],
    [{ type: 'tease', stagger: 1000, move: 2000 }, 'tease,d2000,b'],
    [{ type: 'tease', stagger: 150 }, 'tease,s150,b'],
  ];
  for (const [effect, tokens] of cases) assert.equal(contentTiming(effect && fx(effect)), tokens);
  assert.equal(contentTiming(fx({ delay: 100, rowDelay: 50 }), 2), 'wave,w200,b');
  assert.equal(contentTiming(fx(), 0, [2344.2, 2664.4]), 'wave,b,g2344-2664');
  assert.equal(contentTiming(fx({ type: 'march', black: null }), 0, [2344]), 'march,g2344');
});

test('commands', () => {
  assert.equal(showContentCommand('A:B,C;', fx({ stagger: 60 })), '@:SHOWCONTENT:wave,s60,b:A:B,C;');
  assert.equal(playContentCommand([{ text: 'A|B', duration: 3, effect: fx() }, { text: 'C\\', duration: 2 }], { start: 1700000000 }),
    '@:PLAYCONTENT:t1700000000|h3000,wave,b:A\\|B|h2000:C\\\\');
  assert.equal(playContentCommand([{ text: 'A', duration: 10 }], { start: 5, loops: 1 }), '@:PLAYCONTENT:t5,n1|h10000:A');
  assert.equal(playContentCommand([{ text: 'A', duration: 10 }], {}), '@:PLAYCONTENT:|h10000:A');
});

test('what is built reads back the same', () => {
  const text = '\\|:,;%H\\\\|';
  for (const type of EFFECT_TYPES) for (const black of [null, ...CLEARS]) for (const ease of EASES) {
    const effect = fx({ type, black, ease, stagger: 70, move: 900, spins: 3, delay: 40 });
    const shown = parseContent(showContentCommand(text, effect)).frames[0];
    assert.deepEqual([shown.text, shown.type, shown.black, shown.wait], [text, type, black, 40]);
    const played = parseContent(playContentCommand([{ text, duration: 2, effect }], { loops: 3, start: 9 }));
    assert.deepEqual([played.start, played.loops, played.frames[0].text, played.frames[0].hold], [9, 3, text, 2000]);
  }
});

test('problems', () => {
  for (const c of ['', '@:SHOWCONTENT:wave', '@:SHOWWORD:A', '@:SHOWCONTENT:s5001:A', '@:PLAYCONTENT:', '@:PLAYCONTENT:|wave:A', '@:PLAYCONTENT:|h999:A', '@:SHOWCONTENT::A\n']) {
    assert.equal(contentProblem(c), 'invalid', c);
  }
  const room = 255 - '@:SHOWCONTENT:wave,b:'.length - 'k,'.length - ',g99999-99999'.length;
  assert.equal(contentProblem(showContentCommand('A'.repeat(room), fx())), null);
  assert.equal(contentProblem(showContentCommand('A'.repeat(room + 1), fx())), 'frame');
  assert.equal(byteLength('Aé€😀'), 10);
});
