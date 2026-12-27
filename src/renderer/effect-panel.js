// Same logic as packages/control-ui/src/effect-panel.js in the flipforward-admin repo, with this app's markup.
const { EFFECT_LABELS, changeType, speedSlider, mountEffectPanel } = (({ CLEARS, EFFECT_LIMITS }) => {

const EFFECT_LABELS = {
  together: 'All at once', wave: 'Wave', back: 'Wave back', center: 'Centre out', edges: 'Edges in', random: 'Random',
  lightning: 'Lightning', march: 'Marching band', bipolar: 'Bipolar', tease: 'Last flap', land: 'Land together',
};
const EASE_LABELS = { linear: 'Linear', in: 'Ease in', out: 'Ease out', inout: 'Ease in and out' };
const DEFAULT_EFFECT = { type: 'wave', stagger: 150, move: null, ease: 'linear', spins: 0, delay: 0, rowDelay: 0, black: 'together' };
const TEASE = { stagger: 1000, move: 2000 };
const LAND_MOVE = 5000;

// Slider stops in ms, slow to fast
const SPEED_STOPS = [500, 450, 400, 350, 300, 250, 200, 180, 160, 140, 120, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
const LAND_STOPS = [15000, 12000, 10000, 9000, 8000, 7000, 6500, 6000, 5500, 5000, 4500, 4000, 3500, 3000, 2500];
const CREEP_STOPS = [8000, 6000, 5000, 4000, 3500, 3000, 2500, 2000, 1500, 1000, 750, 500];

/** The effect after choosing another type; "" is None */
function changeType(effect, type) {
  if (!type) return null;
  const next = { ...(effect || DEFAULT_EFFECT), type };
  // Its pause and creep would make no sense as the pace of another effect, nor the other way round
  if (type === 'tease') Object.assign(next, TEASE);
  else if (effect && effect.type === 'tease') Object.assign(next, { stagger: DEFAULT_EFFECT.stagger, move: null });
  return next;
}

/** What the speed slider does for an effect: its stops, where it stands, what it says and what it sets */
function speedSlider({ type, stagger, move }) {
  const stops = type === 'land' ? LAND_STOPS : type === 'tease' ? CREEP_STOPS : SPEED_STOPS;
  const field = type === 'land' || type === 'tease' ? 'move' : 'stagger';
  const value = field === 'stagger' ? stagger : move || (type === 'land' ? LAND_MOVE : TEASE.move);
  const text = type === 'land' ? 'everything lands after ' + value / 1000 + ' s'
    : type === 'tease' ? 'last flap takes ' + value / 1000 + ' s'
    : type === 'march' ? stagger + ' ms per flap'
    : type === 'bipolar' ? stagger + ' ms between the halves'
    : stagger + ' ms per character';
  const index = stops.reduce((best, ms, i) => (Math.abs(ms - value) < Math.abs(stops[best] - value) ? i : best), 0);
  return { stops, field, index, text };
}

const options = (labels) => Object.keys(labels).map((v) => '<option value="' + v + '">' + labels[v] + '</option>').join('');
const numberField = (name, label, step) =>
  '<label class="effect-field" data-f="' + name + '"><span class="effect-label">' + label + '</span><input type="number" min="0" max="' + EFFECT_LIMITS[name === 'pause' ? 'stagger' : name] + '" step="' + step + '" inputmode="numeric"></label>';

const html = `
<div class="effect-row effect-end">
  <label class="effect-field effect-grow"><span class="effect-label">Effect</span><select data-f="type"><option value="">None</option>${options(EFFECT_LABELS)}</select></label>
  <button class="btn-ghost" type="button" data-f="all">Apply to all frames</button>
</div>
<div class="effect-set" data-f="set">
  <label class="effect-field" data-f="speed">
    <span class="effect-row"><span class="effect-label">Speed</span><span data-f="speedtext"></span></span>
    <span class="effect-row"><span aria-hidden="true">Slow</span><input type="range" min="0" step="1"><span aria-hidden="true">Fast</span></span>
  </label>
  <details><summary>More</summary>
    <div class="effect-more">
      ${numberField('pause', 'Pause before the last flap (ms)', 100)}
      ${numberField('move', 'Duration per character (ms)', 100)}
      <label class="effect-field" data-f="ease"><span class="effect-label">Easing</span><select>${options(EASE_LABELS)}</select></label>
      <label class="effect-field" data-f="spins"><span class="effect-label">Extra spins</span><select>${options([0, 1, 2, 3, 4, 5])}</select></label>
      ${numberField('delay', 'Delay (ms)', 100)}
      ${numberField('rowDelay', 'Row delay (ms)', 50)}
    </div>
    <div class="effect-row">
      <label class="effect-row" data-f="black"><input type="checkbox"> Start from black</label>
      <label class="effect-row" data-f="clear">Old text leaves <select>${options(Object.fromEntries(CLEARS.map((t) => [t, EFFECT_LABELS[t]])))}</select></label>
    </div>
  </details>
</div>
<p class="input-hint">Effects need firmware 1.2.0 or newer on all modules.</p>
`;

/** Fills `box` with the controls. Returns a function that shows an effect in them; null is None. */
function mountEffectPanel(box, { rows, onChange, onApplyToAll }) {
  box.innerHTML = html;
  const part = (name) => box.querySelector('[data-f=' + name + ']');
  const input = (name) => part(name).querySelector('input,select');
  let effect = null;

  function show(next) {
    effect = next;
    part('type').value = effect ? effect.type : '';
    part('set').hidden = !effect;
    if (!effect) return;
    const { type } = effect, slider = speedSlider(effect), range = input('speed');
    const landing = type === 'land', teasing = type === 'tease', fixedPace = type === 'lightning' || type === 'march';
    range.max = slider.stops.length - 1;
    range.value = slider.index;
    range.disabled = type === 'together';
    range.setAttribute('aria-valuetext', slider.text);
    part('speed').style.opacity = type === 'together' ? 0.35 : '';
    part('speedtext').textContent = slider.text;
    part('pause').hidden = !teasing;
    part('move').hidden = fixedPace || landing || teasing;
    part('ease').hidden = fixedPace || landing;
    part('spins').hidden = landing;
    part('rowDelay').hidden = rows < 2;
    input('move').placeholder = type === 'together' || type === 'bipolar' ? 'Normal speed' : 'Automatic';
    const values = { pause: effect.stagger, move: effect.move === null ? '' : effect.move, delay: effect.delay, rowDelay: effect.rowDelay };
    for (const name in values) {
      const field = input(name);
      // Leave a field alone while someone types in it
      if (field.getRootNode().activeElement !== field) field.value = values[name];
    }
    input('ease').value = effect.ease;
    input('spins').value = effect.spins;
    input('black').checked = effect.black !== null;
    part('clear').hidden = effect.black === null;
    if (effect.black !== null) input('clear').value = effect.black;
  }

  const set = (change) => { show({ ...effect, ...change }); onChange(effect); };
  part('type').onchange = (e) => { show(changeType(effect, e.target.value)); onChange(effect); };
  part('all').hidden = !onApplyToAll;
  part('all').onclick = onApplyToAll;
  input('speed').oninput = (e) => {
    const { stops, field } = speedSlider(effect);
    set({ [field]: stops[Number(e.target.value)] });
  };
  for (const name of ['pause', 'move', 'delay', 'rowDelay']) {
    const field = input(name), key = name === 'pause' ? 'stagger' : name;
    field.oninput = () => {
      if (field.validity.badInput) return;
      const ms = Number(field.value);
      if (ms >= 0) set({ [key]: Math.min(EFFECT_LIMITS[key], Math.round(ms)) || (key === 'move' ? null : 0) });
    };
    field.onblur = () => show(effect);
  }
  input('ease').onchange = (e) => set({ ease: e.target.value });
  input('spins').onchange = (e) => set({ spins: Number(e.target.value) });
  input('black').onchange = (e) => set({ black: e.target.checked ? 'together' : null });
  input('clear').onchange = (e) => set({ black: e.target.value });
  show(null);
  return show;
}

return { EFFECT_LABELS, changeType, speedSlider, mountEffectPanel };
})(typeof module === 'object' ? require('./content.js') : window);

if (typeof module === 'object') module.exports = { EFFECT_LABELS, changeType, speedSlider, mountEffectPanel };
