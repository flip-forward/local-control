// Expected values from packages/control-ui/test/effect-panel.test.mjs in the flipforward-admin repo
const test = require('node:test');
const assert = require('node:assert/strict');
const { EFFECT_LABELS, changeType, speedSlider } = require('../src/renderer/effect-panel.js');
const { EFFECT_TYPES } = require('../src/renderer/content.js');

const DEFAULT_EFFECT = { type: 'wave', stagger: 150, move: null, ease: 'linear', spins: 0, delay: 0, rowDelay: 0, black: 'together' };

test('choosing an effect', () => {
  assert.deepEqual(Object.keys(EFFECT_LABELS), EFFECT_TYPES);
  assert.equal(changeType(DEFAULT_EFFECT, ''), null);
  assert.deepEqual(changeType(null, 'wave'), DEFAULT_EFFECT);
  const tease = changeType({ ...DEFAULT_EFFECT, stagger: 60, spins: 2 }, 'tease');
  assert.deepEqual([tease.stagger, tease.move, tease.spins], [1000, 2000, 2]);
  const wave = changeType(tease, 'wave');
  assert.deepEqual([wave.stagger, wave.move], [150, null]);
});

test('the speed slider', () => {
  const at = (o) => { const { field, index, stops, text } = speedSlider({ ...DEFAULT_EFFECT, ...o }); return [field, stops[index], text]; };
  assert.deepEqual(at({}), ['stagger', 160, '150 ms per character']);
  assert.deepEqual(at({ type: 'march', stagger: 200 }), ['stagger', 200, '200 ms per flap']);
  assert.deepEqual(at({ type: 'bipolar', stagger: 10 }), ['stagger', 10, '10 ms between the halves']);
  assert.deepEqual(at({ type: 'land' }), ['move', 5000, 'everything lands after 5 s']);
  assert.deepEqual(at({ type: 'tease', move: 750 }), ['move', 750, 'last flap takes 0.75 s']);
});
