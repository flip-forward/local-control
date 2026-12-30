const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?0123456789.,!=: '.split('');
const MODULE_COUNT = 20;
const HOMING_STEPS = 3;

const displays = new Map();
let selectedId = null;
let homingStep = 0;
let homingActive = false;

// DOM refs
const listEl        = document.getElementById('display-list');
const emptyEl       = document.getElementById('empty-state');
const noSelectionEl = document.getElementById('no-selection');
const controlsEl    = document.getElementById('display-controls');
const statusEl      = document.getElementById('status');

const textInput      = document.getElementById('text-input');
const intervalInput  = document.getElementById('interval-input');
const sendBtn        = document.getElementById('send-btn');
const sendFeedback   = document.getElementById('send-feedback');

const sendModeTabText     = document.getElementById('send-mode-tab-text');
const sendModeTabPlaylist = document.getElementById('send-mode-tab-playlist');
const textModeEl          = document.getElementById('text-mode');
const playlistModeEl      = document.getElementById('playlist-mode');

const playlistWordInput     = document.getElementById('playlist-word-input');
const playlistDurationInput = document.getElementById('playlist-duration-input');
const playlistAddBtn        = document.getElementById('playlist-add-btn');
const playlistItemsEl       = document.getElementById('playlist-items');
const playlistEmptyEl       = document.getElementById('playlist-empty');
const playlistShuffleBtn    = document.getElementById('playlist-shuffle-btn');
const playlistClearBtn      = document.getElementById('playlist-clear-btn');
const playlistSyncCheckbox  = document.getElementById('playlist-sync-checkbox');
const playlistSendBtn       = document.getElementById('playlist-send-btn');
const playlistFeedback      = document.getElementById('playlist-feedback');

const textEffectEl = document.getElementById('text-effect');

let playlistItems = [];
let openEffectItem = null; // the item whose effect controls are open
let textEffect = null;
let effectsOffered = false; // for the selected display

const layoutCols  = document.getElementById('layout-cols');
const layoutRows  = document.getElementById('layout-rows');
const layoutAlign = document.getElementById('layout-align');

const moduleSelect        = document.getElementById('module-select');
const displaycharGrid     = document.getElementById('displaychar-grid');
const displaycharFeedback = document.getElementById('displaychar-feedback');

const startHomingBtn = document.getElementById('start-homing-btn');
const homingFeedback = document.getElementById('homing-feedback');
const homingCard     = document.getElementById('homing-card');

const homingConfirmEl        = document.getElementById('homing-confirmation');
const homingConfirmStep      = document.getElementById('homing-confirm-step');
const homingConfirmGrid      = document.getElementById('homing-confirm-grid');
const homingConfirmFeedback  = document.getElementById('homing-confirm-feedback');
const cancelHomingBtn        = document.getElementById('cancel-homing-btn');

const moduleCommandsEl = document.querySelector('#display-controls > div:last-of-type');

// ── Bootstrap ────────────────────────────────────────────────

const allOpt = document.createElement('option');
allOpt.value = '@';
allOpt.textContent = 'All modules';
moduleSelect.appendChild(allOpt);

for (let i = 0; i < MODULE_COUNT; i++) {
  const opt = document.createElement('option');
  opt.value = i;
  opt.textContent = `Module ${i}`;
  moduleSelect.appendChild(opt);
}

function updateHomingCardState() {
  const isAll = moduleSelect.value === '@';
  homingCard.style.opacity = isAll ? '0.35' : '';
  homingCard.style.pointerEvents = isAll ? 'none' : '';
}

moduleSelect.addEventListener('change', updateHomingCardState);
updateHomingCardState();

buildAlphaGrid(displaycharGrid, onDisplayChar);
buildAlphaGrid(homingConfirmGrid, onHomingChar);

// ── Display list ─────────────────────────────────────────────

// ── Manual displays ───────────────────────────────────────────

const MANUAL_KEY = 'manual-displays';

function loadManualDisplays() {
  try { return JSON.parse(localStorage.getItem(MANUAL_KEY) ?? '[]'); } catch { return []; }
}

function saveManualDisplays() {
  const manual = Array.from(displays.values()).filter((d) => d.manual);
  localStorage.setItem(MANUAL_KEY, JSON.stringify(manual));
}

function makeManualDisplay(ip, name) {
  return {
    id: `manual@${ip}`,
    name: name || ip,
    host: ip,
    port: 80,
    addresses: [ip],
    manual: true,
  };
}

// Restore persisted manual displays
for (const display of loadManualDisplays()) {
  displays.set(display.id, display);
  window.splitflap.addManualDisplay(display);
}

const addToggleBtn  = document.getElementById('add-display-toggle');
const addForm       = document.getElementById('add-display-form');
const manualNameEl  = document.getElementById('manual-name');
const manualIpEl    = document.getElementById('manual-ip');
const manualAddBtn  = document.getElementById('manual-add-btn');

addToggleBtn.addEventListener('click', () => {
  const open = addForm.style.display === 'flex';
  addForm.style.display = open ? 'none' : 'flex';
  if (!open) manualIpEl.focus();
});

manualAddBtn.addEventListener('click', addManualDisplay);
manualIpEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') addManualDisplay(); });

function addManualDisplay() {
  const ip = manualIpEl.value.trim();
  if (!ip) return;
  const display = makeManualDisplay(ip, manualNameEl.value.trim());
  displays.set(display.id, display);
  window.splitflap.addManualDisplay(display);
  saveManualDisplays();
  manualNameEl.value = '';
  manualIpEl.value = '';
  addForm.style.display = 'none';
  renderList();
}

function removeManualDisplay(id) {
  displays.delete(id);
  window.splitflap.removeManualDisplay(id);
  saveManualDisplays();
  if (selectedId === id) {
    selectedId = null;
    controlsEl.style.display = 'none';
    noSelectionEl.style.display = '';
    resetHoming();
  }
  renderList();
}

// ── Display list ─────────────────────────────────────────────

function renderList() {
  document.querySelectorAll('.display-item').forEach((el) => el.remove());

  if (displays.size === 0) {
    emptyEl.style.display = '';
  } else {
    emptyEl.style.display = 'none';
    for (const display of displays.values()) {
      const el = document.createElement('div');
      el.className = 'display-item' + (display.id === selectedId ? ' selected' : '');
      el.dataset.id = display.id;
      // name/host can come from mDNS TXT records, which anyone on the LAN can advertise
      const strip = (v) => String(v).replace(/[<>&"']/g, '');
      const hints = [];
      if (display.ver) hints.push(`v${strip(display.ver)}`);
      else if (display.fw) hints.push(`fw ${strip(display.fw)}`);
      if (display.setup) hints.push('setup mode');
      else if (display.disc === 'cloud') hints.push('cloud discoverable');
      el.innerHTML = `<div class="display-name">${strip(display.name)}</div>
                      <div class="display-host">${strip(display.host)}:${strip(display.port)}</div>
                      ${hints.length ? `<div class="display-host">${hints.join(' · ')}</div>` : ''}
                      ${display.manual ? '<button class="remove-btn" title="Remove">×</button>' : ''}`;
      el.addEventListener('click', () => selectDisplay(display.id));
      if (display.manual) {
        el.querySelector('.remove-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          removeManualDisplay(display.id);
        });
      }
      listEl.appendChild(el);
    }
  }

  statusEl.textContent = displays.size === 0
    ? 'Scanning…'
    : `${displays.size} display${displays.size !== 1 ? 's' : ''} found`;
  window.boardView?.displaysChanged();
}

function selectDisplay(id) {
  saveFirmwareState(selectedId);
  selectedId = id;
  window.boardView?.hide();
  renderList();
  noSelectionEl.style.display = 'none';
  controlsEl.style.display = '';
  clearFeedback();
  resetHoming();
  updateHomingCardState();
  restoreFirmwareState(id);
  restoreDeviceLogState(id);
  restoreLayout(id);
  loadTimezone(id);
  showEffects(false);
  loadEffects(id);
  speedSelect.value = '20';
  window.splitflap.sendCommand(id, '@', 'MAXSPEED', '20');
  textInput.focus();
}

// ── Helpers ───────────────────────────────────────────────────

function buildAlphaGrid(container, onClick) {
  for (const ch of ALPHA) {
    const btn = document.createElement('button');
    btn.className = 'alpha-btn';
    btn.textContent = ch === ' ' ? '␣' : ch;
    btn.dataset.char = ch;
    btn.addEventListener('click', () => onClick(ch));
    container.appendChild(btn);
  }
}

function setFeedback(el, result, successMsg = 'Done.') {
  el.textContent = result.ok ? successMsg : (result.error ?? 'Failed.');
  el.className = 'feedback ' + (result.ok ? 'ok' : 'error');
}

function clearFeedback() {
  [sendFeedback, playlistFeedback, displaycharFeedback, homingFeedback, homingConfirmFeedback, firmwareFeedback, deviceLogFeedback, debugFeedback, timezoneFeedback, ledFeedback].forEach((el) => {
    el.textContent = '';
    el.className = 'feedback';
  });
}

function enterHomingConfirmation() {
  homingActive = true;
  moduleCommandsEl.style.display = 'none';
  homingConfirmEl.style.display = 'flex';
  updateHomingConfirmStep();
}

function resetHoming() {
  homingActive = false;
  homingStep = 0;
  moduleCommandsEl.style.display = '';
  homingConfirmEl.style.display = 'none';
  homingFeedback.textContent = '';
  homingFeedback.className = 'feedback';
}

function updateHomingConfirmStep() {
  homingConfirmStep.textContent = `Step ${homingStep + 1} / ${HOMING_STEPS}`;
}

// ── Text layout (blank padding / magic align) ─────────────────

const layoutKey = (id) => `layout.${id}`;

// Dimensions are remembered per display.
function restoreLayout(id) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(layoutKey(id))) ?? {}; } catch { /* use defaults */ }
  layoutCols.value = saved.cols ?? '';
  layoutRows.value = saved.rows ?? '';
  layoutAlign.checked = saved.align ?? false;
  updateSizeHint();
}

function saveLayout() {
  updateSizeHint();
  if (!selectedId) return;
  localStorage.setItem(layoutKey(selectedId), JSON.stringify({
    cols: layoutCols.value, rows: layoutRows.value, align: layoutAlign.checked,
  }));
}

[layoutCols, layoutRows].forEach((el) => el.addEventListener('input', saveLayout));
layoutAlign.addEventListener('change', () => {
  saveLayout();
  if (!layoutAlign.checked) return;
  if (!layoutCols.value) layoutCols.focus();
  else if (!layoutRows.value) layoutRows.focus();
});

// The number fields are empty or invalid until someone enters the size
const layoutSize = () => ({ cols: Number(layoutCols.value), rows: Number(layoutRows.value), align: layoutAlign.checked });

function updateSizeHint() {
  controlsEl.classList.toggle('size-known', moduleCount(layoutSize()) !== null);
}

// ── Send message ──────────────────────────────────────────────

sendBtn.addEventListener('click', async () => {
  if (!selectedId) return;
  const input = textInput.value.trim();
  if (!input) return;

  let command;
  try {
    const effect = effectsOffered ? textEffect : null;
    command = textCommand(layoutText(input, layoutSize(), effect), intervalInput.value.trim(), effect);
  } catch (err) {
    setFeedback(sendFeedback, { ok: false, error: err.message });
    return;
  }

  sendBtn.disabled = true;
  const result = await window.splitflap.sendRaw(selectedId, command);
  sendBtn.disabled = false;
  setFeedback(sendFeedback, result, 'Sent.');
});

textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendBtn.click();
});

// ── Send mode tabs (text / playlist) ────────────────────────────

sendModeTabText.addEventListener('click', () => setSendMode('text'));
sendModeTabPlaylist.addEventListener('click', () => setSendMode('playlist'));

function setSendMode(mode) {
  const isPlaylist = mode === 'playlist';
  sendModeTabText.classList.toggle('active', !isPlaylist);
  sendModeTabPlaylist.classList.toggle('active', isPlaylist);
  textModeEl.style.display = isPlaylist ? 'none' : '';
  playlistModeEl.style.display = isPlaylist ? '' : 'none';
}

// ── Effects ───────────────────────────────────────────────────────

// Rows are parts of one text here, so there is nothing to delay per row
const EFFECT_ROWS = 1;

// Part of the controls that None hides
function addSizeHint(panel) {
  const hint = document.createElement('p');
  hint.className = 'effect-size-hint';
  hint.textContent = `Effects are timed for ${LINE_SIZE} modules. If your display has a different number, enter the display size above.`;
  panel.querySelector('[data-f=set]').appendChild(hint);
}

mountEffectPanel(textEffectEl, { rows: EFFECT_ROWS, onChange: (effect) => { textEffect = effect; } });
addSizeHint(textEffectEl);

function showEffects(offered) {
  if (offered === effectsOffered) return;
  effectsOffered = offered;
  textEffectEl.style.display = offered ? '' : 'none';
  renderPlaylistItems();
}

async function loadEffects(id) {
  const offered = await window.splitflap.offersEffects(id);
  if (id === selectedId) showEffects(offered); // another display may have been picked meanwhile
}

function addEffectControls(el, item) {
  const button = document.createElement('button');
  const label = () => { button.textContent = item.effect ? EFFECT_LABELS[item.effect.type] : 'No effect'; };
  label();
  button.className = 'playlist-item-effect';
  button.title = 'Choose an effect';
  button.setAttribute('aria-expanded', item === openEffectItem);
  button.addEventListener('click', () => {
    openEffectItem = item === openEffectItem ? null : item;
    renderPlaylistItems();
  });
  el.querySelector('.playlist-item-duration').before(button);
  if (item !== openEffectItem) return;

  const panel = document.createElement('div');
  panel.className = 'effect-panel';
  mountEffectPanel(panel, {
    rows: EFFECT_ROWS,
    onChange: (effect) => { item.effect = effect; label(); },
    onApplyToAll: () => {
      playlistItems.forEach((other) => { other.effect = item.effect; });
      renderPlaylistItems();
      setFeedback(playlistFeedback, { ok: true }, 'Effect applied to all frames.');
    },
  })(item.effect);
  addSizeHint(panel);
  el.after(panel);
}

// ── Playlist builder ─────────────────────────────────────────────

function renderPlaylistItems() {
  playlistItemsEl.innerHTML = '';
  playlistEmptyEl.style.display = playlistItems.length ? 'none' : '';

  playlistItems.forEach((item, i) => {
    const el = document.createElement('div');
    el.className = 'playlist-item';
    el.innerHTML = `
      <span class="playlist-item-index">${i + 1}</span>
      <span class="playlist-item-word"></span>
      <span class="playlist-item-duration">${item.duration}s</span>
      <div class="playlist-item-controls">
        <button class="move-up" title="Move up" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
        <button class="move-down" title="Move down" ${i === playlistItems.length - 1 ? 'disabled' : ''}>&#8595;</button>
        <button class="remove" title="Remove">×</button>
      </div>
    `;
    el.querySelector('.playlist-item-word').textContent = item.word;
    el.querySelector('.move-up').addEventListener('click', () => movePlaylistItem(i, -1));
    el.querySelector('.move-down').addEventListener('click', () => movePlaylistItem(i, 1));
    el.querySelector('.remove').addEventListener('click', () => removePlaylistItem(i));
    playlistItemsEl.appendChild(el);
    if (effectsOffered) addEffectControls(el, item);
  });
}

function movePlaylistItem(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= playlistItems.length) return;
  [playlistItems[index], playlistItems[target]] = [playlistItems[target], playlistItems[index]];
  renderPlaylistItems();
}

function removePlaylistItem(index) {
  playlistItems.splice(index, 1);
  renderPlaylistItems();
}

function shufflePlaylistItems() {
  for (let i = playlistItems.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [playlistItems[i], playlistItems[j]] = [playlistItems[j], playlistItems[i]];
  }
  renderPlaylistItems();
}

playlistAddBtn.addEventListener('click', addPlaylistItem);
playlistWordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addPlaylistItem(); });

function addPlaylistItem() {
  const word = playlistWordInput.value.trim();
  if (!word) return;
  if (word.includes('%') || word.includes('|')) {
    setFeedback(playlistFeedback, { ok: false, error: 'Frame text can\'t contain "%" or "|".' });
    return;
  }
  const duration = Math.max(1, parseInt(playlistDurationInput.value, 10) || 5);
  playlistItems.push({ word, duration, effect: null });
  renderPlaylistItems();
  playlistWordInput.value = '';
  playlistWordInput.focus();
  playlistFeedback.textContent = '';
  playlistFeedback.className = 'feedback';
}

playlistShuffleBtn.addEventListener('click', shufflePlaylistItems);

playlistClearBtn.addEventListener('click', () => {
  playlistItems = [];
  renderPlaylistItems();
});

playlistSendBtn.addEventListener('click', async () => {
  if (!selectedId) return;
  if (!playlistItems.length) {
    setFeedback(playlistFeedback, { ok: false, error: 'Add at least one frame.' });
    return;
  }

  let command;
  try {
    command = playlistCommand(playlistItems.map((item) => {
      const effect = effectsOffered ? item.effect : null;
      return { text: layoutText(item.word, layoutSize(), effect), duration: item.duration, effect };
    }), playlistSyncCheckbox.checked ? Math.floor(Date.now() / 1000) : null);
  } catch (err) {
    setFeedback(playlistFeedback, { ok: false, error: err.message });
    return;
  }

  playlistSendBtn.disabled = true;
  const result = await window.splitflap.sendRaw(selectedId, command);
  playlistSendBtn.disabled = false;
  setFeedback(playlistFeedback, result, 'Sent.');
});

renderPlaylistItems();

// ── Actions (reboot / blink) ──────────────────────────────────

const actionsFeedback = document.getElementById('actions-feedback');

document.getElementById('reboot-btn').addEventListener('click', async () => {
  if (!selectedId) return;
  const result = await window.splitflap.sendCommand(selectedId, moduleSelect.value, 'REBOOT', '');
  setFeedback(actionsFeedback, result, 'Rebooting…');
});

document.getElementById('blink-btn').addEventListener('click', async () => {
  if (!selectedId) return;
  const result = await window.splitflap.sendCommand(selectedId, moduleSelect.value, 'BLINK', '');
  setFeedback(actionsFeedback, result, 'Blinking.');
});

document.getElementById('reset-btn').addEventListener('click', async () => {
  if (!selectedId) return;
  if (!confirm('This will wipe the EEPROM config on this module and restart it. Continue?')) return;
  const result = await window.splitflap.sendCommand(selectedId, moduleSelect.value, 'RESET', '');
  setFeedback(actionsFeedback, result, 'Resetting…');
});

// ── Clock ─────────────────────────────────────────────────────

const timezoneSelect   = document.getElementById('timezone-select');
const timezoneStatus   = document.getElementById('timezone-status');
const timezoneSaveBtn  = document.getElementById('timezone-save-btn');
const timezoneFeedback = document.getElementById('timezone-feedback');

const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const timezoneKey = (id) => `timezone.${id}`;
const zoneLabel = (zone) => zone.replace(/_/g, ' ');
let timezoneState = null; // answer of getTimezone for the selected display, null while loading

for (const zone of [...new Set(['UTC', HERE, ...Intl.supportedValuesOf('timeZone')])].sort()) {
  timezoneSelect.appendChild(new Option(zoneLabel(zone), zone));
}

function renderTimezone() {
  const zone = timezoneSelect.value;
  const time = new Date().toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
  const s = timezoneState;
  let status;
  if (!s) status = 'Reading the display…';
  else if (!s.ok) status = `Could not read the display's time zone: ${s.error}`;
  else if (!s.supported) status = 'This display always shows UTC. Update its firmware to 1.1.3 or newer to set a time zone.';
  else if (!s.isSet) status = 'Nothing saved yet, so clocks show UTC.';
  else if (!s.zone) status = 'The display is set to a different time zone.';
  else status = s.zone === zone ? 'Saved on the display.' : `The display is set to ${zoneLabel(s.zone)}.`;
  timezoneStatus.textContent = `It is ${time} in ${zoneLabel(zone)}. ${status}`;
  timezoneSaveBtn.disabled = !s || (s.ok && !s.supported);
}

async function loadTimezone(id) {
  const saved = localStorage.getItem(timezoneKey(id));
  timezoneState = null;
  timezoneSelect.value = HERE;
  renderTimezone();
  const result = await window.splitflap.getTimezone(id, [saved, HERE, 'UTC'].filter(Boolean));
  if (id !== selectedId) return; // another display was picked meanwhile
  timezoneState = result;
  if (result.zone && timezoneSelect.value === HERE) timezoneSelect.value = result.zone;
  renderTimezone();
}

timezoneSelect.addEventListener('change', renderTimezone);

timezoneSaveBtn.addEventListener('click', async () => {
  if (!selectedId) return;
  const id = selectedId;
  const zone = timezoneSelect.value;
  const result = await window.splitflap.setTimezone(id, zone);
  if (result.ok) localStorage.setItem(timezoneKey(id), zone);
  if (id !== selectedId) return;
  if (result.ok) timezoneState = { ok: true, supported: true, isSet: true, zone };
  renderTimezone();
  setFeedback(timezoneFeedback, result, `Time zone set to ${zoneLabel(zone)}.`);
});

// ── Debug logging ─────────────────────────────────────────────

const debugFeedback = document.getElementById('debug-feedback');

async function setDebugMode(on) {
  if (!selectedId) return;
  const target = moduleSelect.value === '@' ? 'all modules' : `module ${moduleSelect.value}`;
  const result = await window.splitflap.sendCommand(selectedId, moduleSelect.value, 'DEBUGMODE', on ? '1' : '0');
  setFeedback(debugFeedback, result,
    on ? `Debug logging on for ${target}. Reproduce the problem, then fetch the device log.`
       : `Debug logging off for ${target}.`);
}

document.getElementById('debug-on-btn').addEventListener('click', () => setDebugMode(true));
document.getElementById('debug-off-btn').addEventListener('click', () => setDebugMode(false));

// ── LED modules ───────────────────────────────────────────────
// Format: DEFINEMAPPING in protocol.md

const ledFeedback   = document.getElementById('led-feedback');
const ledChar       = document.getElementById('led-char');
const ledDefinition = document.getElementById('led-definition');

const LED_PICTURE = '[0-9a-fA-F]{3}(?:x\\d+)?(?:,[0-9a-fA-F]{3}(?:x\\d+)?)*';
const LED_DEFINITION = new RegExp(`^(?:\\d+[=~]${LED_PICTURE};)*(?:\\d+[=~])?${LED_PICTURE}!?$`);

function ledDefinitionError(text) {
  if (!LED_DEFINITION.test(text)) return 'This is not a valid animation. Example: 500=f00;500=00f';
  if ([...text.matchAll(/(\d+)[=~]/g)].some((m) => Number(m[1]) > 3600000)) return 'A step can take at most 3600000 ms (1 hour).';
  if ([...text.matchAll(/x(\d+)/g)].some((m) => m[1] < 1 || m[1] > 255)) return 'x takes 1 to 255.';
  if (`${moduleSelect.value}:DEFINEMAPPING:A:${text}`.length > 255) return 'The animation is too long.';
  return null;
}

async function sendLed(command, content, successMsg, error) {
  if (!selectedId) return;
  const result = error
    ? { ok: false, error }
    : await window.splitflap.sendCommand(selectedId, moduleSelect.value, command, content);
  setFeedback(ledFeedback, result, successMsg);
}

const ledCharError = () => (/^[ -~]$/.test(ledChar.value) ? null : 'Enter one plain character, no accents or emoji.');

document.getElementById('led-save-btn').addEventListener('click', () =>
  sendLed('DEFINEMAPPING', `${ledChar.value}:${ledDefinition.value}`, `Sent the animation for "${ledChar.value}".`,
    ledCharError() ?? ledDefinitionError(ledDefinition.value)));
document.getElementById('led-show-btn').addEventListener('click', () =>
  sendLed('DISPLAYCHAR', ledChar.value, `Sent "${ledChar.value}".`, ledCharError()));
document.getElementById('led-delete-btn').addEventListener('click', () => {
  const target = moduleSelect.value === '@' ? 'all modules' : `module ${moduleSelect.value}`;
  const note = /^[A-Z]$/.test(ledChar.value) ? ' It returns to its default.' : '';
  if (!ledCharError() && !confirm(`Delete the animation for "${ledChar.value}" on ${target}?${note}`)) return;
  sendLed('DEFINEMAPPING', `${ledChar.value}:`, `Deleted the animation for "${ledChar.value}".`, ledCharError());
});
document.getElementById('led-count-btn').addEventListener('click', () => {
  const count = Number(document.getElementById('led-count').value);
  sendLed('LEDCOUNT', String(count), `LED count set to ${count}.`,
    Number.isInteger(count) && count >= 1 && count <= 64 ? null : 'A module can have 1 to 64 LEDs.');
});

// ── Display character ─────────────────────────────────────────

async function onDisplayChar(ch) {
  if (!selectedId) return;
  const result = await window.splitflap.sendCommand(selectedId, moduleSelect.value, 'DISPLAYCHAR', ch);
  setFeedback(displaycharFeedback, result, `Sent "${ch}".`);
}

// ── Smart homing ──────────────────────────────────────────────

startHomingBtn.addEventListener('click', async () => {
  if (!selectedId) return;

  startHomingBtn.disabled = true;
  const result = await window.splitflap.sendCommand(
    selectedId, moduleSelect.value, 'SMARTHOME', String(HOMING_STEPS)
  );
  startHomingBtn.disabled = false;

  if (!result.ok) {
    setFeedback(homingFeedback, result);
    return;
  }

  homingStep = 0;
  enterHomingConfirmation();
});

async function onHomingChar(ch) {
  if (!selectedId || !homingActive) return;

  const result = await window.splitflap.sendCommand(
    selectedId, moduleSelect.value, 'SMARTHOME_CHAR', ch
  );

  if (!result.ok) {
    setFeedback(homingConfirmFeedback, result);
    return;
  }

  homingStep++;
  if (homingStep >= HOMING_STEPS) {
    resetHoming();
    setFeedback(homingFeedback, { ok: true }, 'Homing complete.');
  } else {
    updateHomingConfirmStep();
  }
}

cancelHomingBtn.addEventListener('click', resetHoming);

// ── Max speed ─────────────────────────────────────────────────

const speedSelect = document.getElementById('speed-select');

speedSelect.addEventListener('change', async () => {
  const speed = speedSelect.value;
  if (!speed || !selectedId) return;
  await window.splitflap.sendCommand(selectedId, '@', 'MAXSPEED', speed);
});

// ── Firmware update ───────────────────────────────────────────

let firmwareFilePath = null;
let firmwarePendingAcks = new Set();
let updatingDisplayId = null;
const firmwareStateByDisplay = new Map();

function saveFirmwareState(id) {
  if (!id) return;
  firmwareStateByDisplay.set(id, {
    pendingAcks: new Set(firmwarePendingAcks),
    gridHTML: firmwareModuleGrid.innerHTML,
    labelText: firmwareProgressLabel.textContent,
    showingProgress: firmwareProgress.style.display !== 'none',
  });
}

function restoreFirmwareState(id) {
  const state = firmwareStateByDisplay.get(id);
  if (state) {
    firmwarePendingAcks = new Set(state.pendingAcks);
    firmwareModuleGrid.innerHTML = state.gridHTML;
    firmwareProgressLabel.textContent = state.labelText;
    firmwareForm.style.display = state.showingProgress ? 'none' : '';
    firmwareProgress.style.display = state.showingProgress ? 'flex' : 'none';
  } else {
    firmwarePendingAcks = new Set();
    firmwareModuleGrid.innerHTML = '';
    firmwareProgressLabel.textContent = '';
    firmwareForm.style.display = '';
    firmwareProgress.style.display = 'none';
  }
  loadFirmwareReleases(id);
  refreshFirmwareBtn();
}

const firmwareDropzone   = document.getElementById('firmware-dropzone');
const firmwareFileInfo   = document.getElementById('firmware-file-info');
const firmwareFileName   = document.getElementById('firmware-file-name');
const firmwareClearBtn   = document.getElementById('firmware-clear-btn');
const firmwareUpdateBtn  = document.getElementById('firmware-update-btn');
const firmwareForm       = document.getElementById('firmware-form');
const firmwareProgress   = document.getElementById('firmware-progress');
const firmwareProgressLabel = document.getElementById('firmware-progress-label');
const firmwareModuleGrid = document.getElementById('firmware-module-grid');
const firmwareCancelBtn  = document.getElementById('firmware-cancel-btn');
const firmwareFeedback   = document.getElementById('firmware-feedback');
const firmwareCurrentEl  = document.getElementById('firmware-current');
const firmwareReleaseList = document.getElementById('firmware-release-list');
const firmwareReleaseError = document.getElementById('firmware-release-error');
const firmwareFlavorConfirm = document.getElementById('firmware-flavor-confirm');
const firmwareFlavorCheckbox = document.getElementById('firmware-flavor-checkbox');
const firmwareFlavorConfirmName = document.getElementById('firmware-flavor-confirm-name');
const firmwareOverrideToggle = document.getElementById('firmware-override-toggle');
const firmwareOverride   = document.getElementById('firmware-override');
const firmwareSsid       = document.getElementById('firmware-ssid');
const firmwarePassword   = document.getElementById('firmware-password');
const firmwarePasswordToggle = document.getElementById('firmware-password-toggle');
const firmwareTabFile    = document.getElementById('firmware-tab-file');
const firmwareTabUrl     = document.getElementById('firmware-tab-url');
const firmwareUrlInput   = document.getElementById('firmware-url-input');
const firmwareTestQrImg  = document.getElementById('firmware-test-qr-img');
const firmwareTestLink   = document.getElementById('firmware-test-link');
const firmwareWindowsWarn = document.getElementById('firmware-windows-warn');
const firmwareFirewallBtn = document.getElementById('firmware-firewall-btn');

firmwareFirewallBtn.addEventListener('click', () => {
  window.splitflap.openFirewallPort(18456);
});

let firmwareServerInfo = null;

async function initFirmwareServerInfo() {
  const result = await window.splitflap.getFirmwareServerInfo();
  if (!result.ok) return;
  firmwareServerInfo = result;
  firmwareTestQrImg.src = result.qrDataUrl;
  firmwareTestLink.textContent = result.testUrl;
  firmwareTestLink.onclick = () => window.splitflap.openExternal(result.testUrl);
  const platform = await window.splitflap.platform();
  firmwareWindowsWarn.style.display = platform === 'win32' ? '' : 'none';
}

initFirmwareServerInfo();

let firmwareMode = 'release'; // 'release' | 'file' | 'url'
let firmwareOverrideMode = 'file'; // which override tab is active
let firmwareReleases = [];
let firmwareCurrent = { version: null, flavor: null };
let firmwareSelectedRelease = null;
let firmwareReleasesFor = null;

function setFirmwareMode(mode) {
  firmwareMode = mode;
  firmwareOverride.style.display = mode === 'release' ? 'none' : '';
  document.getElementById('firmware-release-section').style.display = mode === 'release' ? '' : 'none';
  firmwareOverrideToggle.textContent = mode === 'release' ? 'Use a local .bin file instead' : 'Back to official releases';
  refreshFirmwareBtn();
}

firmwareOverrideToggle.addEventListener('click', () => {
  setFirmwareMode(firmwareMode === 'release' ? firmwareOverrideMode : 'release');
});

async function loadFirmwareReleases(id, force = false) {
  if (!id) return;
  firmwareReleasesFor = id;
  firmwareSelectedRelease = null;
  firmwareCurrentEl.textContent = 'Checking for firmware releases…';
  firmwareReleaseList.textContent = '';
  firmwareReleaseError.style.display = 'none';
  refreshFirmwareBtn();
  const result = await window.splitflap.getFirmwareReleases(id, force);
  if (firmwareReleasesFor !== id || selectedId !== id) return; // selection moved on
  firmwareCurrent = result.current ?? { version: null, flavor: null };
  firmwareReleases = result.ok ? result.releases : [];
  renderFirmwareReleases(result.ok ? null : result.error);
}

function renderFirmwareReleases(error) {
  const { version, flavor } = firmwareCurrent;
  firmwareCurrentEl.textContent = '';
  const strong = document.createElement('strong');
  strong.textContent = version ? `v${version}` : 'unknown (older firmware)';
  firmwareCurrentEl.append('Installed: ', strong, flavor ? ` · ${flavor}` : '');

  firmwareReleaseList.textContent = '';
  firmwareFlavorConfirm.style.display = !flavor && firmwareReleases.length ? '' : 'none';
  firmwareFlavorCheckbox.checked = false;
  firmwareReleaseError.style.display = error ? '' : 'none';
  firmwareReleaseError.textContent = error ?? '';

  if (!error && !firmwareReleases.length) {
    const p = document.createElement('p');
    p.className = 'firmware-release-meta';
    p.textContent = flavor ? `No releases published for ${flavor}.` : 'No releases published.';
    firmwareReleaseList.appendChild(p);
  }

  for (const rel of firmwareReleases) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'firmware-release';
    const head = document.createElement('div');
    head.className = 'firmware-release-head';
    const v = document.createElement('span');
    v.className = 'firmware-release-version';
    v.textContent = `v${rel.version}`;
    head.appendChild(v);
    if (!flavor) {
      const f = document.createElement('span');
      f.className = 'firmware-release-meta';
      f.textContent = rel.flavor;
      head.appendChild(f);
    }
    if (rel.date) {
      const d = document.createElement('span');
      d.className = 'firmware-release-meta';
      d.textContent = rel.date;
      head.appendChild(d);
    }
    if (rel.tag) {
      const t = document.createElement('span');
      t.className = `firmware-release-tag ${rel.tag}`;
      t.textContent = rel.tag;
      head.appendChild(t);
    }
    btn.appendChild(head);
    if (rel.notes) {
      const n = document.createElement('div');
      n.className = 'firmware-release-notes';
      n.textContent = rel.notes;
      btn.appendChild(n);
    }
    btn.addEventListener('click', () => {
      firmwareSelectedRelease = rel;
      firmwareReleaseList.querySelectorAll('.firmware-release').forEach((el) => el.classList.toggle('selected', el === btn));
      firmwareFlavorConfirmName.textContent = `${rel.flavor}`;
      refreshFirmwareBtn();
    });
    firmwareReleaseList.appendChild(btn);
  }
  refreshFirmwareBtn();
}

firmwareFlavorCheckbox.addEventListener('change', refreshFirmwareBtn);

firmwareTabFile.addEventListener('click', () => {
  firmwareMode = firmwareOverrideMode = 'file';
  firmwareTabFile.classList.add('active');
  firmwareTabUrl.classList.remove('active');
  firmwareDropzone.style.display = firmwareFilePath ? 'none' : '';
  firmwareFileInfo.style.display = firmwareFilePath ? 'flex' : 'none';
  firmwareUrlInput.style.display = 'none';
  refreshFirmwareBtn();
});

firmwareTabUrl.addEventListener('click', () => {
  firmwareMode = firmwareOverrideMode = 'url';
  firmwareTabUrl.classList.add('active');
  firmwareTabFile.classList.remove('active');
  firmwareDropzone.style.display = 'none';
  firmwareFileInfo.style.display = 'none';
  firmwareUrlInput.style.display = '';
  firmwareUrlInput.focus();
  refreshFirmwareBtn();
});

// WiFi credentials: always sent with the update (every module on any firmware needs them
// in the command; displays before 1.0.0 cannot fill them in). Shared with the device log.
firmwarePasswordToggle.addEventListener('click', () => {
  const isPassword = firmwarePassword.type === 'password';
  firmwarePassword.type = isPassword ? 'text' : 'password';
  firmwarePasswordToggle.title = isPassword ? 'Hide password' : 'Show password';
  firmwarePasswordToggle.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
});

firmwareSsid.value = localStorage.getItem('firmware.ssid') ?? '';
firmwarePassword.value = localStorage.getItem('firmware.password') ?? '';

firmwareSsid.addEventListener('input', () => {
  localStorage.setItem('firmware.ssid', firmwareSsid.value);
  refreshFirmwareBtn();
});
firmwarePassword.addEventListener('input', () => {
  localStorage.setItem('firmware.password', firmwarePassword.value);
});
firmwareUrlInput.addEventListener('input', refreshFirmwareBtn);

function setFirmwareFile(filePath) {
  firmwareFilePath = filePath;
  firmwareFileName.textContent = filePath.split(/[\\/]/).pop();
  firmwareDropzone.style.display = 'none';
  firmwareFileInfo.style.display = 'flex';
  refreshFirmwareBtn();
}

// Click to open native file picker
firmwareDropzone.addEventListener('click', async () => {
  const filePath = await window.splitflap.pickFirmwareFile();
  if (filePath) setFirmwareFile(filePath);
});

// Drag and drop
firmwareDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  firmwareDropzone.classList.add('drag-over');
});
firmwareDropzone.addEventListener('dragleave', () => {
  firmwareDropzone.classList.remove('drag-over');
});
firmwareDropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  firmwareDropzone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file?.path) setFirmwareFile(file.path);
});

firmwareClearBtn.addEventListener('click', () => {
  firmwareFilePath = null;
  firmwareDropzone.style.display = '';
  firmwareFileInfo.style.display = 'none';
  refreshFirmwareBtn();
});

function refreshFirmwareBtn() {
  if (!firmwareSsid.value.trim()) {
    firmwareUpdateBtn.disabled = true;
  } else if (firmwareMode === 'url') {
    firmwareUpdateBtn.disabled = !firmwareUrlInput.value.trim();
  } else if (firmwareMode === 'file') {
    firmwareUpdateBtn.disabled = !firmwareFilePath;
  } else {
    firmwareUpdateBtn.disabled = !firmwareSelectedRelease
      || (!firmwareCurrent.flavor && !firmwareFlavorCheckbox.checked);
  }
}

refreshFirmwareBtn();

firmwareUpdateBtn.addEventListener('click', async () => {
  if (!selectedId) return;
  const ssid = firmwareSsid.value.trim();
  const password = firmwarePassword.value;

  const modules = moduleSelect.value === '@'
    ? Array.from({ length: MODULE_COUNT }, (_, i) => i)
    : [parseInt(moduleSelect.value, 10)];

  if (firmwareMode === 'release') {
    const rel = firmwareSelectedRelease;
    if (!rel) return;
    if (rel.tag === 'older' && !confirm(`Downgrade from v${firmwareCurrent.version} to v${rel.version}?`)) return;
    if (rel.tag === 'installed' && !confirm(`v${rel.version} is already installed. Reinstall it?`)) return;
  }

  firmwareUpdateBtn.disabled = true;
  firmwareFeedback.textContent = '';
  firmwareFeedback.className = 'feedback';

  if (firmwareMode === 'url') {
    const url = firmwareUrlInput.value.trim();
    if (!url) { firmwareUpdateBtn.disabled = false; return; }

    const result = await window.splitflap.sendFirmwareUpdateFromUrl(selectedId, modules, url, ssid, password);
    if (result.ok) {
      setFeedback(firmwareFeedback, result,
        `Update initiated for ${modules.length} module${modules.length !== 1 ? 's' : ''}. Modules will download firmware and reboot automatically.`);
    } else {
      setFeedback(firmwareFeedback, result);
    }
    refreshFirmwareBtn();
    return;
  }

  if (firmwareMode === 'file' && !firmwareFilePath) { firmwareUpdateBtn.disabled = false; return; }

  if (firmwareMode === 'release') {
    const rel = firmwareSelectedRelease;
    firmwareFeedback.textContent = `Downloading v${rel.version}…`;
    const prep = await window.splitflap.prepareFirmwareRelease(rel.version, rel.flavor);
    firmwareFeedback.textContent = '';
    if (!prep.ok) {
      setFeedback(firmwareFeedback, prep);
      firmwareUpdateBtn.disabled = false;
      return;
    }
  } else {
    const started = await window.splitflap.startFirmwareServer(firmwareFilePath);
    if (started && started.ok === false) {
      setFeedback(firmwareFeedback, started);
      firmwareUpdateBtn.disabled = false;
      return;
    }
  }

  if (!firmwareServerInfo) {
    setFeedback(firmwareFeedback, { ok: false, error: 'Server not ready' });
    firmwareUpdateBtn.disabled = false;
    return;
  }

  const { ip, port } = firmwareServerInfo;

  updatingDisplayId = selectedId;
  firmwarePendingAcks = new Set(modules);
  buildFirmwareProgressGrid(modules);
  firmwareProgressLabel.textContent = `Waiting for ${modules.length} module${modules.length !== 1 ? 's' : ''} to confirm…`;
  firmwareForm.style.display = 'none';
  firmwareProgress.style.display = 'flex';

  const result = await window.splitflap.sendFirmwareUpdate(selectedId, modules, ip, port, ssid, password);
  if (!result.ok) {
    setFeedback(firmwareFeedback, result);
    stopFirmwareUpdate();
  }
});

firmwareCancelBtn.addEventListener('click', stopFirmwareUpdate);

function buildFirmwareProgressGrid(modules) {
  firmwareModuleGrid.innerHTML = '';
  for (const mod of modules) {
    const el = document.createElement('div');
    el.className = 'firmware-module-item';
    el.id = `fw-mod-${mod}`;
    el.textContent = mod;
    firmwareModuleGrid.appendChild(el);
  }
}

function stopFirmwareUpdate() {
  window.splitflap.stopFirmwareServer();
  firmwarePendingAcks.clear();
  firmwareStateByDisplay.delete(updatingDisplayId);
  updatingDisplayId = null;
  firmwareForm.style.display = '';
  firmwareProgress.style.display = 'none';
  refreshFirmwareBtn();
}

function applyModuleClassToState(state, index, className) {
  const temp = document.createElement('div');
  temp.innerHTML = state.gridHTML;
  const el = temp.querySelector(`#fw-mod-${index}`);
  if (el) el.className = className;
  state.gridHTML = temp.innerHTML;
}

window.splitflap.onFirmwareRequested(({ index }) => {
  if (updatingDisplayId === selectedId) {
    const el = document.getElementById(`fw-mod-${index}`);
    if (el) el.className = 'firmware-module-item requested';
  } else {
    const state = firmwareStateByDisplay.get(updatingDisplayId);
    if (state) applyModuleClassToState(state, index, 'firmware-module-item requested');
  }
});

window.splitflap.onFirmwareAck(({ index }) => {
  if (updatingDisplayId === selectedId) {
    const el = document.getElementById(`fw-mod-${index}`);
    if (el) el.className = 'firmware-module-item ok';

    firmwarePendingAcks.delete(index);
    firmwareProgressLabel.textContent = firmwarePendingAcks.size === 0
      ? 'All modules updated.'
      : `Waiting for ${firmwarePendingAcks.size} more module${firmwarePendingAcks.size !== 1 ? 's' : ''}…`;

    if (firmwarePendingAcks.size === 0) {
      stopFirmwareUpdate();
      setFeedback(firmwareFeedback, { ok: true }, 'Firmware update complete.');
    }
  } else {
    const state = firmwareStateByDisplay.get(updatingDisplayId);
    if (state) {
      applyModuleClassToState(state, index, 'firmware-module-item ok');
      state.pendingAcks.delete(index);
      state.labelText = state.pendingAcks.size === 0
        ? 'All modules updated.'
        : `Waiting for ${state.pendingAcks.size} more module${state.pendingAcks.size !== 1 ? 's' : ''}…`;
      if (state.pendingAcks.size === 0) {
        state.showingProgress = false;
        window.splitflap.stopFirmwareServer();
        firmwareStateByDisplay.delete(updatingDisplayId);
        updatingDisplayId = null;
      }
    }
  }
});

// ── mDNS events ───────────────────────────────────────────────

window.splitflap.onDisplayFound((display) => {
  displays.set(display.id, display);
  renderList();
  if (display.id === selectedId) loadEffects(display.id);
});

window.splitflap.onDisplayLost((id) => {
  displays.delete(id);
  if (updatingDisplayId === id) {
    window.splitflap.stopFirmwareServer();
    firmwareStateByDisplay.delete(id);
    updatingDisplayId = null;
  }
  if (selectedId === id) {
    selectedId = null;
    controlsEl.style.display = 'none';
    noSelectionEl.style.display = '';
    resetHoming();
    firmwarePendingAcks.clear();
    firmwareForm.style.display = '';
    firmwareProgress.style.display = 'none';
  }
  renderList();
});

document.getElementById('footer-link').addEventListener('click', () => {
  window.splitflap.openExternal('https://www.flipforward.de');
});

// ── Activity log ──────────────────────────────────────────────

const logToggleBtn  = document.getElementById('log-toggle');
const logEntriesEl  = document.getElementById('log-entries');
const logClearBtn   = document.getElementById('log-clear-btn');
let logAutoScroll   = true;

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('en-GB', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function buildLogEntryEl(entry) {
  const el = document.createElement('div');
  el.className = 'log-entry ' + (entry.ok ? 'log-ok' : 'log-err');

  let label, statusText;
  if (entry.direction === 'out') {
    label = `${entry.url}  ${entry.command}`;
    statusText = entry.ok ? `${entry.status ?? 200}` : (entry.error ?? 'error');
  } else {
    label = `← ${entry.method} ${entry.path}`;
    statusText = entry.ok ? `${entry.status}` : `${entry.status} ${entry.error ?? ''}`.trim();
  }

  el.innerHTML =
    `<span class="log-time">${formatTime(entry.ts)}</span>` +
    `<span class="log-dir ${entry.direction === 'out' ? 'out' : 'in'}">${entry.direction === 'out' ? '↑' : '↓'}</span>` +
    `<span class="log-label" title="${label.replace(/"/g, '&quot;')}">${label}</span>` +
    `<span class="log-status">${statusText}</span>`;

  return el;
}

function appendLogEntry(entry) {
  const el = buildLogEntryEl(entry);
  logEntriesEl.appendChild(el);
  if (logAutoScroll) logEntriesEl.scrollTop = logEntriesEl.scrollHeight;
}

logEntriesEl.addEventListener('scroll', () => {
  const { scrollTop, scrollHeight, clientHeight } = logEntriesEl;
  logAutoScroll = scrollHeight - scrollTop - clientHeight < 8;
});

logClearBtn.addEventListener('click', () => {
  logEntriesEl.innerHTML = '';
});

logToggleBtn.addEventListener('click', () => {
  const open = document.body.classList.toggle('log-open');
  logToggleBtn.classList.toggle('active', open);
  if (open) logEntriesEl.scrollTop = logEntriesEl.scrollHeight;
});

window.splitflap.getLogs().then((entries) => {
  for (const entry of entries) appendLogEntry(entry);
});

window.splitflap.onLogEntry((entry) => {
  appendLogEntry(entry);
});

window.splitflap.listDisplays().then((list) => {
  for (const d of list) displays.set(d.id, d);
  renderList();
});

// ── Device log ────────────────────────────────────────────────

const deviceLogFormEl      = document.getElementById('device-log-form');
const deviceLogWaitingEl   = document.getElementById('device-log-waiting');
const deviceLogWaitLabel   = document.getElementById('device-log-wait-label');
const deviceLogWaitGrid    = document.getElementById('device-log-wait-grid');
const deviceLogResultEl    = document.getElementById('device-log-result');
const deviceLogCountEl     = document.getElementById('device-log-result-count');
const deviceLogModuleTabs  = document.getElementById('device-log-module-tabs');
const deviceLogListEl      = document.getElementById('device-log-list');
const deviceLogFeedback    = document.getElementById('device-log-feedback');
const fetchLogBtn          = document.getElementById('fetch-log-btn');
const deviceLogFinishBtn   = document.getElementById('device-log-finish-btn');
const deviceLogRefetchBtn  = document.getElementById('device-log-refetch-btn');
const deviceLogSaveBtn     = document.getElementById('device-log-save-btn');
const deviceLogSsid        = document.getElementById('device-log-ssid');
const deviceLogPassword    = document.getElementById('device-log-password');
const deviceLogPwdToggle   = document.getElementById('device-log-pwd-toggle');

const EVENT_BADGE_LABELS = {
  0x01: 'BOOT',
  0x02: 'OTA START',
  0x03: 'OTA OK',
  0x04: 'OTA FAIL',
  0x05: 'HOMING OK',
  0x07: 'ROTATION',
  0x08: 'WIFI UP',
  0x09: 'WIFI DROP',
  0x0A: 'BAD CMD',
  0x0B: 'WIFI FAIL',
  0x0C: 'NO UPDATE',
  0x10: 'DEBUG MODE',
  0x11: 'CONFIG',
  0x12: 'ALPHABET',
  0x13: 'HALL',
  0x14: 'MOVE',
  0x15: 'CHAR',
  0x16: 'DEBUG LIMIT',
  0x17: 'HOMING FAIL',
  0x18: 'HOMING DETAIL',
  0x19: 'HALL LOOP',
  0x1A: 'STALL',
};

function eventBadgeClass(event) {
  if (event === 0x01) return 'evt-boot';
  if (event === 0x08) return 'evt-wifi-ok';
  if (event === 0x09) return 'evt-wifi-drop';
  if (event === 0x05) return 'evt-homing';
  if (event === 0x07) return 'evt-rotation';
  if ([0x02, 0x03, 0x0C].includes(event)) return 'evt-ota';
  if ([0x04, 0x0A, 0x0B, 0x17, 0x19].includes(event)) return 'evt-error';
  if ((event >= 0x10 && event <= 0x18) || event === 0x1A) return 'evt-debug';
  return 'evt-unknown';
}

function eventDetail(entry) {
  switch (entry.event) {
    case 0x01: return entry.str ? `fw ${entry.str}` : '';
    case 0x02: return [entry.str ? `url: ${entry.str}` : '', entry.value ? `heap: ${entry.value}` : ''].filter(Boolean).join('  ');
    case 0x04: return [entry.str || '', entry.value ? `err ${entry.value}` : ''].filter(Boolean).join('  ');
    case 0x07: return `${entry.value} lifetime rotations`;
    case 0x0A: return entry.str ? `cmd: ${entry.str}` : '';
    case 0x0B: return `wl_status: ${entry.value}`;
    case 0x05: return `saved fo ${entry.value}  ${entry.str}`.trim();
    case 0x10: return entry.str || (entry.value ? 'on' : 'off');
    case 0x11: return `fo ${entry.value}  ${entry.str}`.trim();
    case 0x16: return entry.str || `${entry.value}`;
    case 0x17: return `${entry.value} samples, nothing saved  ${entry.str}`.trim();
    case 0x12: return entry.str ? `"${entry.str}"` : '';
    case 0x13: return `at ${entry.value}  ${entry.str}`.trim();
    case 0x14: return `${entry.value} steps  ${entry.str}`.trim();
    case 0x15: return `target ${entry.value}  ${entry.str}`.trim();
    case 0x1A: return `longest loop pause ${entry.str}`.trim();
    case 0x19: return `move given up (hall resets past target)  ${entry.str}`.trim();
    default:   return entry.str || '';
  }
}

function formatDeviceLogTime(ts) {
  if (!ts) return 'no time';
  const d = new Date(ts * 1000);
  return d.toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildDeviceLogEntryEl(entry) {
  const el = document.createElement('div');
  el.className = 'device-log-entry';
  const label = EVENT_BADGE_LABELS[entry.event] ?? entry.name;
  const badgeClass = eventBadgeClass(entry.event);
  // Device strings can contain any alphabet character, including < and &: escape them.
  const detail = escapeHtml(eventDetail(entry));
  el.innerHTML =
    `<span class="evt-badge ${badgeClass}">${escapeHtml(label)}</span>` +
    `<span class="device-log-num">#${entry.eventNumber}</span>` +
    `<span class="device-log-time">${formatDeviceLogTime(entry.timestamp)}</span>` +
    `<span class="device-log-detail" title="${detail}">${detail}</span>`;
  return el;
}

// deviceLogs: displayId → Map<moduleIndex, entries[]>
const deviceLogs = new Map();
let deviceLogPendingModules = new Set();
let deviceLogFetchingId = null;
let deviceLogActiveModule = null;
function showDeviceLogForm() {
  deviceLogFormEl.style.display = '';
  deviceLogWaitingEl.style.display = 'none';
  deviceLogResultEl.style.display = 'none';
}

function startDeviceLogWaiting(modules) {
  deviceLogFormEl.style.display = 'none';
  deviceLogWaitingEl.style.display = '';
  deviceLogResultEl.style.display = 'none';
  deviceLogWaitGrid.innerHTML = '';
  for (const mod of [...modules].sort((a, b) => a - b)) {
    const el = document.createElement('div');
    el.className = 'device-log-wait-item';
    el.id = `dl-wait-${mod}`;
    el.textContent = mod;
    deviceLogWaitGrid.appendChild(el);
  }
  const count = modules.length;
  deviceLogWaitLabel.textContent = `Waiting for ${count} module${count !== 1 ? 's' : ''} to upload logs…`;
}

function markModuleLogReceived(modIdx) {
  const el = document.getElementById(`dl-wait-${modIdx}`);
  if (el) el.className = 'device-log-wait-item received';
  deviceLogPendingModules.delete(modIdx);
  const remaining = deviceLogPendingModules.size;
  if (remaining > 0) {
    deviceLogWaitLabel.textContent = `Waiting for ${remaining} more module${remaining !== 1 ? 's' : ''}…`;
  } else {
    showDeviceLogResult(deviceLogFetchingId);
  }
}

function showDeviceLogResult(id) {
  const logs = deviceLogs.get(id);
  if (!logs || logs.size === 0) return;

  deviceLogFormEl.style.display = 'none';
  deviceLogWaitingEl.style.display = 'none';
  deviceLogResultEl.style.display = '';

  const moduleIds = [...logs.keys()].sort((a, b) => a - b);

  // Rebuild module tabs
  deviceLogModuleTabs.innerHTML = '';
  if (moduleIds.length > 1) {
    for (const modIdx of moduleIds) {
      const btn = document.createElement('button');
      btn.className = 'device-log-mod-tab';
      btn.textContent = `Module ${modIdx}`;
      btn.dataset.mod = modIdx;
      btn.addEventListener('click', () => renderModuleLog(id, modIdx));
      deviceLogModuleTabs.appendChild(btn);
    }
  }

  // Show previously active module or first available
  if (deviceLogActiveModule === null || !logs.has(deviceLogActiveModule)) {
    deviceLogActiveModule = moduleIds[0];
  }
  renderModuleLog(id, deviceLogActiveModule);
}

function renderModuleLog(id, modIdx) {
  deviceLogActiveModule = modIdx;
  const logs = deviceLogs.get(id);
  const entries = logs?.get(modIdx) ?? [];

  deviceLogModuleTabs.querySelectorAll('.device-log-mod-tab').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.mod, 10) === modIdx);
  });

  deviceLogListEl.innerHTML = '';
  const reversed = [...entries].reverse();
  for (const entry of reversed) deviceLogListEl.appendChild(buildDeviceLogEntryEl(entry));

  const moduleLabel = deviceLogs.get(id)?.size > 1 ? ` · Module ${modIdx}` : '';
  deviceLogCountEl.textContent = `${entries.length} entries${moduleLabel}`;
}

function restoreDeviceLogState(id) {
  deviceLogPendingModules = new Set();
  deviceLogFetchingId = null;
  deviceLogActiveModule = null;
  const saved = deviceLogs.get(id);
  if (saved && saved.size > 0) {
    showDeviceLogResult(id);
  } else {
    showDeviceLogForm();
  }
  deviceLogFeedback.textContent = '';
  deviceLogFeedback.className = 'feedback';
}

deviceLogSsid.value     = localStorage.getItem('firmware.ssid') ?? '';
deviceLogPassword.value = localStorage.getItem('firmware.password') ?? '';

deviceLogSsid.addEventListener('input', () => localStorage.setItem('firmware.ssid', deviceLogSsid.value));
deviceLogPassword.addEventListener('input', () => localStorage.setItem('firmware.password', deviceLogPassword.value));

deviceLogPwdToggle.addEventListener('click', () => {
  const isPwd = deviceLogPassword.type === 'password';
  deviceLogPassword.type = isPwd ? 'text' : 'password';
  deviceLogPwdToggle.title = isPwd ? 'Hide password' : 'Show password';
});

fetchLogBtn.addEventListener('click', async () => {
  if (!selectedId) return;
  const ssid = deviceLogSsid.value.trim();
  if (!ssid) { setFeedback(deviceLogFeedback, { ok: false, error: 'WiFi SSID is required.' }); return; }
  const password = deviceLogPassword.value;
  const modules = moduleSelect.value === '@'
    ? Array.from({ length: MODULE_COUNT }, (_, i) => i)
    : [parseInt(moduleSelect.value, 10)];

  fetchLogBtn.disabled = true;
  deviceLogFeedback.textContent = '';
  deviceLogFeedback.className = 'feedback';

  deviceLogPendingModules = new Set(modules);
  deviceLogFetchingId = selectedId;

  const result = await window.splitflap.fetchDeviceLog(selectedId, modules, ssid, password);
  fetchLogBtn.disabled = false;

  if (!result.ok) {
    setFeedback(deviceLogFeedback, result);
    deviceLogPendingModules = new Set();
    deviceLogFetchingId = null;
    return;
  }

  startDeviceLogWaiting(modules);
});

deviceLogFinishBtn.addEventListener('click', () => {
  deviceLogPendingModules = new Set();
  const logs = deviceLogs.get(deviceLogFetchingId);
  if (logs && logs.size > 0) {
    showDeviceLogResult(deviceLogFetchingId);
    const count = logs.size;
    setFeedback(deviceLogFeedback, { ok: true }, `Showing logs from ${count} module${count !== 1 ? 's' : ''}.`);
  } else {
    showDeviceLogForm();
  }
});

// One line per entry, oldest first: the same text format as the display's own web page
// (Setup → Debug logging → Download log) and SplitFlapNema/tools/decode_log.py.
function deviceLogText(entries) {
  const pad = (s, n, left) => { s = String(s); while (s.length < n) s = left ? ' ' + s : s + ' '; return s; };
  return entries.map((e) => {
    const when = e.timestamp
      ? new Date(e.timestamp * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
      : 'no time';
    const name = /^0x/.test(e.name) ? '0x' + e.name.slice(2).toUpperCase() : e.name.replace(/^EVT_/, '');
    return `#${pad(e.eventNumber, 5, true)}  ${pad(when, 24)}  ${pad(name, 16)}  value=${pad(e.value, 6)}  ${e.str}`;
  }).join('\n') + (entries.length ? '\n' : '');
}

deviceLogSaveBtn.addEventListener('click', () => {
  const id = selectedId ?? deviceLogFetchingId;
  const entries = deviceLogs.get(id)?.get(deviceLogActiveModule);
  if (!entries) return;
  const display = displays.get(id);
  const name = (display?.name ?? id ?? 'display').replace(/[^A-Za-z0-9._-]+/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([deviceLogText(entries)], { type: 'text/plain' }));
  a.download = `log-${name}-module${deviceLogActiveModule}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

deviceLogRefetchBtn.addEventListener('click', () => {
  deviceLogActiveModule = null;
  showDeviceLogForm();
});

window.splitflap.onDeviceLogEntries(({ id, module: modIdx, entries }) => {
  if (!deviceLogs.has(id)) deviceLogs.set(id, new Map());
  deviceLogs.get(id).set(modIdx, entries);

  if (id === deviceLogFetchingId) {
    if (id === selectedId) markModuleLogReceived(modIdx);
    else deviceLogPendingModules.delete(modIdx);

    if (deviceLogPendingModules.size === 0) {
      const total = deviceLogs.get(id).size;
      if (id === selectedId) {
        setFeedback(deviceLogFeedback, { ok: true }, `Fetched logs from ${total} module${total !== 1 ? 's' : ''}.`);
      }
    }
  } else if (id === selectedId) {
    showDeviceLogResult(id);
  }
});
