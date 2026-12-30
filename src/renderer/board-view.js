// Boards: several single-line displays as one multi-line display, playing a list of messages.
// The model lives in boards.js, the commands in board-commands.js, the preview in board-preview.js;
// this file uses `displays` and the selection from renderer.js.
window.boardView = (() => {

const STORE_KEY = 'boards';
const STAY = [4, 6, 10, 20, 60];
const DEFAULT_FLAPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?0123456789.,!=: ';
const CLOCK = /%[HmS]/;

const $ = (id) => document.getElementById(id);
const panelEl    = $('control-panel');
const viewEl     = $('board-view');
const listEl     = $('board-list');
const composeEl  = $('board-compose');
const setupEl    = $('board-setup');
const messagesEl = $('board-message-list');
const textEl     = $('board-text');
const effectsEl  = $('board-effects');
const allBtn     = $('board-all');
const secondsEl  = $('board-seconds');
const partsEl    = $('board-parts');
const canvas     = $('board-canvas');
const tagsEl     = $('board-tags');
const statusLine = $('board-status');
const playBtn    = $('board-play');
const blankBtn   = $('board-blank');
const sendBtn    = $('board-send');
const nameInput  = $('board-name');
const colsSelect = $('board-cols');
const linesEl    = $('board-lines');
const alignBtns  = Array.from(document.querySelectorAll('#board-align button'));

const boards = Boards.parse(localStorage.getItem(STORE_KEY));
const states = new WeakMap(); // board -> what is not stored: selection, what was sent, undo
const flapsOf = new Map();    // display id -> { alphabet, flavor } or null
let board = null; // the one shown
let editing = false;
let sending = false;
let preview = null;
let mounted = '';  // size the preview was made for
let playing = false;
let dragged = null;

const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(boards));

function state() {
  if (!states.has(board)) states.set(board, { sel: 0, part: 0, touched: false, sent: null, failed: null, undo: null, note: null });
  return states.get(board);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // display names come from the network
  return node;
}

function button(className, text, label, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) {
    node.title = label;
    node.setAttribute('aria-label', label);
  }
  node.addEventListener('click', onClick);
  return node;
}

// ── What the board shows ──────────────────────────────────────

const message = () => board.messages[state().sel];
const size = () => ({ cols: board.cols, rows: board.lines.length });
const blankRows = () => board.lines.map(() => ' '.repeat(board.cols));
const splitOf = (m) => Boards.split(m, size());
const hasClock = (rows) => rows.some((row) => CLOCK.test(row));

/** Every part of every message, as the displays play them */
const allFrames = () => board.messages.flatMap((m, i) =>
  splitOf(m).parts.map((rows, p) => ({ i, p, rows, effect: m.effect, seconds: m.seconds })));

/** A clock as the only thing on the board always flips normally */
const clockAlone = (frames) => frames.length === 1 && hasClock(frames[0].rows);

const lineState = (line) => (!line.displayId ? 'none' : displays.has(line.displayId) ? 'online' : 'offline');
const linesWhere = (test) => board.lines.map((_, i) => i).filter((i) => test(lineState(board.lines[i])));
const onlineLines = () => linesWhere((s) => s === 'online');
const lineName = (i) => `Line ${i + 1}${board.lines[i].displayName ? ` (${board.lines[i].displayName})` : ''}`;
const numbers = (list) => (list.length > 1
  ? `lines ${list.slice(0, -1).map((i) => i + 1).join(', ')} and ${list[list.length - 1] + 1}`
  : `line ${list[0] + 1}`);
const capital = (text) => text[0].toUpperCase() + text.slice(1);

// Changes when something that would be sent changes
const signature = () => JSON.stringify([board.cols, board.messages, board.lines.map((l) => l.displayId)]);

/** Reads each display's flaps once, to tell which characters it lacks */
function readFlaps() {
  for (const line of board.lines) {
    const id = line.displayId;
    if (!id || !displays.has(id) || flapsOf.has(id)) continue;
    flapsOf.set(id, null);
    window.splitflap.getFlaps(id).then((flaps) => {
      flapsOf.set(id, flaps);
      if (board && !editing) renderStatus();
    }).catch(() => {});
  }
}

function missingCharacter(parts) {
  for (const rows of parts) {
    for (let r = 0; r < rows.length; r++) {
      const alphabet = flapsOf.get(board.lines[r].displayId)?.alphabet || DEFAULT_FLAPS;
      const found = [...rows[r].replace(/%[HmS]/g, '')].find((c) => c !== ' ' && !alphabet.includes(c));
      if (found) return `“${found}” is not on the flaps of line ${r + 1}.`;
    }
  }
  return null;
}

// ── Sidebar and selection ─────────────────────────────────────

function renderBoardList() {
  listEl.replaceChildren(...boards.map((b) => {
    const item = button(`board-item${b === board ? ' selected' : ''}`, undefined, '', () => show(b));
    const count = b.lines.length;
    item.append(el('div', 'board-item-name', b.name), el('div', 'board-item-meta', `${count} line${count !== 1 ? 's' : ''}`));
    return item;
  }));
}

function show(next, edit = false) {
  saveFirmwareState(selectedId);
  selectedId = null;
  resetHoming();
  stopPreview(false);
  board = next;
  renderList(); // drops the display highlight
  noSelectionEl.style.display = 'none';
  controlsEl.style.display = 'none';
  viewEl.hidden = false;
  panelEl.scrollTop = 0;
  readFlaps();
  open(edit);
}

/** Switches between the composer and Set up */
function open(edit) {
  stopPreview(false);
  editing = edit;
  composeEl.hidden = edit;
  setupEl.hidden = !edit;
  state().note = null;
  render();
  if (edit) return;
  mountPreview();
  textEl.scrollTop = 0;
  textEl.focus();
}

function hide() {
  stopPreview(false);
  board = null;
  viewEl.hidden = true;
  renderBoardList();
}

function newBoard() {
  const used = new Set(boards.flatMap((b) => b.lines.map((l) => l.displayId)));
  const free = Array.from(displays.values()).filter((d) => !used.has(d.id));
  let n = boards.length + 1;
  while (boards.some((b) => b.name === `Board ${n}`)) n++;
  const created = Boards.create(`Board ${n}`, free.map(({ id, name }) => ({ id, name: String(name) })));
  boards.push(created);
  save();
  show(created, true);
}

function deleteBoard() {
  if (!confirm(`Delete "${board.name}"? The displays keep showing their text.`)) return;
  stopPreview(false);
  boards.splice(boards.indexOf(board), 1);
  save();
  hide();
  noSelectionEl.style.display = '';
}

// ── Rendering ─────────────────────────────────────────────────

function render() {
  renderBoardList();
  const count = board.lines.length;
  $('board-title').textContent = editing ? `Set up ${board.name}` : board.name;
  $('board-size').textContent = editing ? '' : `${count} line${count !== 1 ? 's' : ''} of ${board.cols} characters`;
  $('board-edit').textContent = editing ? 'Done' : 'Set up';
  $('board-edit').className = editing ? 'btn' : 'btn-ghost';
  if (editing) renderSetup();
  else renderComposer();
}

/** Everything but the preview, which would stop playing */
function renderComposer() {
  const s = state();
  const m = message();
  const many = board.messages.length > 1;
  const { parts } = splitOf(m);
  s.part = Math.max(0, Math.min(s.part, parts.length - 1));

  renderMessages();
  if (textEl.value !== m.text) textEl.value = m.text;

  const ticking = clockAlone(allFrames()) && parts.length === 1;
  $('board-stay').hidden = !many && parts.length < 2; // nothing follows
  const options = STAY.includes(m.seconds) ? STAY : [...STAY, m.seconds].sort((a, b) => a - b);
  secondsEl.replaceChildren(...options.map((n) => new Option(`${n} s`, n)));
  secondsEl.value = String(m.seconds);

  partsEl.hidden = parts.length < 2;
  partsEl.replaceChildren('Parts ', ...parts.map((_, p) => {
    const b = button('board-tool', p + 1, `Show part ${p + 1}`, () => {
      stopPreview(false);
      s.part = p;
      showSelected();
      renderComposer();
    });
    b.setAttribute('aria-current', p === s.part);
    return b;
  }));

  for (const b of alignBtns) radio(b, b.dataset.align === m.align);
  const effect = ticking ? 'normal' : m.effect;
  for (const b of effectBtns) {
    radio(b, b.dataset.effect === effect);
    b.disabled = ticking && b.dataset.effect !== 'normal';
  }
  $('board-why').textContent = ticking ? 'A clock on its own always flips normally' : '';
  allBtn.hidden = !many || board.messages.every((o) => o.effect === m.effect && o.seconds === m.seconds);
  renderStatus();
}

function radio(node, checked) {
  node.setAttribute('aria-checked', checked);
  node.tabIndex = checked ? 0 : -1;
}

function firstRow(m) {
  const line = m.text.split('\n').find((l) => l.trim());
  if (!line) return 'New message';
  const now = new Date();
  const time = { H: now.getHours(), m: now.getMinutes(), S: now.getSeconds() };
  return Boards.normalize(line.trim()).replace(/%([HmS])/g, (_, k) => String(time[k]).padStart(2, '0'));
}

function renderMessages() {
  const s = state();
  const many = board.messages.length > 1;
  const focused = messagesEl.contains(document.activeElement);
  const scroll = messagesEl.scrollTop;
  const alone = clockAlone(allFrames());
  messagesEl.classList.toggle('one-message', !many);
  messagesEl.replaceChildren(...board.messages.map((m, i) => {
    const item = el('div', 'board-message');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', i === s.sel);
    item.tabIndex = i === s.sel ? 0 : -1;
    item.draggable = many;
    const parts = splitOf(m).parts.length;
    const label = BoardCommands.EFFECTS.find((e) => e.id === (alone ? 'normal' : m.effect)).label;
    const info = many || parts > 1 ? `${label} · ${parts > 1 ? `${parts} × ` : ''}${m.seconds} s` : label;
    const text = el('div');
    text.append(el('span', '', firstRow(m)), el('small', '', info));
    const remove = button('', '✕', `Delete message ${i + 1}`, (e) => {
      e.stopPropagation();
      removeMessage(i);
    });
    remove.tabIndex = -1;
    item.append(el('b', '', i + 1), text, remove);
    item.addEventListener('click', () => {
      select(i);
      textEl.focus();
    });
    item.addEventListener('keydown', (e) => onListKey(e, i));
    item.addEventListener('dragstart', (e) => {
      stopPreview(); // it would replace the list under the pointer
      dragged = i;
      e.dataTransfer.effectAllowed = 'move';
    });
    item.addEventListener('dragover', (e) => {
      if (dragged === null) return;
      e.preventDefault();
      item.classList.add('dragover');
    });
    item.addEventListener('dragleave', () => item.classList.remove('dragover'));
    item.addEventListener('dragend', () => { dragged = null; });
    item.addEventListener('drop', (e) => {
      e.preventDefault();
      if (dragged !== null) moveMessage(dragged, i);
      dragged = null;
    });
    return item;
  }));
  messagesEl.scrollTop = scroll;
  const selected = messagesEl.children[s.sel];
  if (focused) selected.focus();
  selected.scrollIntoView({ block: 'nearest' });
}

/** The online lines that didn't answer what is on screen now, or null */
function toRetry(current) {
  const { failed } = state();
  const lines = failed?.signature === current ? failed.lines.filter((i) => onlineLines().includes(i)) : [];
  return lines.length ? lines : null;
}

/** Status line, tags on the preview and the buttons */
function renderStatus() {
  const s = state();
  const frames = allFrames();
  const empty = !frames.length;
  const online = onlineLines();
  const notOnline = linesWhere((st) => st !== 'online');
  const gone = linesWhere((st) => st === 'offline');
  const current = signature();
  const failed = toRetry(current);
  // offline while it was sent, back now
  const missed = s.sent?.signature === current ? online.filter((i) => !s.sent.lines.includes(i)) : [];
  const planned = empty ? null : BoardCommands.plan(frames, { lineCount: board.lines.length, now: Date.now() / 1000 });
  const split = splitOf(message());
  const word = split.splitWords[0];
  const missing = missingCharacter(split.parts);

  let kind = '';
  let text = '';
  if (sending) text = 'Sending…';
  else if (s.undo) text = 'Message deleted.';
  else if (failed) {
    kind = 'bad';
    text = failed.length === 1
      ? `${lineName(failed[0])} didn’t answer and still shows its old text.`
      : `${capital(numbers(failed))} didn’t answer and still show their old text.`;
  } else if (planned?.problem) {
    kind = 'warn';
    text = planned.problem === 'length' ? 'Too long for the displays. Remove a message.' : 'This text can’t be sent.';
  } else if (s.note) [kind, text] = s.note;
  else if (word) {
    kind = 'warn';
    text = `“${Boards.normalize(word).slice(0, 14)}…” is longer than a line and was split.`;
  } else if (missing) {
    kind = 'warn';
    text = missing;
  } else if (gone.length) {
    kind = 'warn';
    text = gone.length === 1
      ? `${lineName(gone[0])} is offline and will be left out.`
      : `${capital(numbers(gone))} are offline and will be left out.`;
  } else if (missed.length) {
    kind = 'warn';
    text = `${capital(numbers(missed))} ${missed.length === 1 ? 'hasn’t' : 'haven’t'} got this yet.`;
  } else if (s.sent?.signature === current) {
    kind = 'ok';
    text = `On the board since ${s.sent.at}.`;
  } else if (planned?.loopSeconds) text = `Repeats every ${planned.loopSeconds} s.`;
  else if (s.touched && !empty) text = 'Not sent yet.';

  statusLine.className = kind;
  statusLine.replaceChildren(text);
  statusLine.title = text;
  if (s.undo && !sending) statusLine.append(button('', 'Undo', '', undo));

  playBtn.disabled = empty;
  playBtn.textContent = playing ? '■ Stop' : '▶ Preview';
  blankBtn.disabled = sending || !online.length;
  sendBtn.disabled = sending || empty || !!planned?.problem || !online.length;
  sendBtn.textContent = failed ? `Try ${numbers(failed)} again`
    : notOnline.length && online.length ? `Send to ${online.length} line${online.length !== 1 ? 's' : ''}` : 'Send';

  renderTags(failed ?? []);
}

function renderTags(failed) {
  if (!preview) return;
  const faded = [];
  const tags = board.lines.flatMap((line, i) => {
    const status = lineState(line);
    if (status === 'online' && !failed.includes(i)) return [];
    faded.push(i);
    let tag;
    if (status === 'none') {
      tag = button('board-tag', `Line ${i + 1} · No display`, '', () => open(true));
      tag.append(el('span', '', 'Set up'));
    } else {
      const bad = status === 'online';
      tag = el('div', `board-tag${bad ? ' fail' : ''}`, `Line ${i + 1} ${bad ? 'not updated' : 'offline'}`);
    }
    tag.style.top = `${preview.rowCenter(i)}px`;
    return [tag];
  });
  // keeps a focused tag from being replaced for nothing
  const key = JSON.stringify(tags.map((t) => [t.textContent, t.className, t.style.top]));
  if (tagsEl.dataset.key !== key) {
    tagsEl.dataset.key = key;
    tagsEl.replaceChildren(...tags);
  }
  preview.dim(faded);
}

// ── Preview ───────────────────────────────────────────────────

/**
 * The height left for the preview next to a text field of (lines + 2) rows. With many lines
 * the field gives up rows before the flaps get too small to read.
 */
function layout() {
  const rows = board.lines.length;
  const available = panelEl.clientHeight - 32;
  const left = (textRows) => available - 118 - (textRows * 22 + 151);
  let textRows = Math.max(5, rows + 2);
  while (textRows > 5 && left(textRows) < rows * 30) textRows--;
  const maxHeight = Math.round(Math.min(Math.max(190, rows * 40), Math.max(120, left(textRows))) / 4) * 4;
  return { textRows, maxHeight };
}

/** (Re)makes the preview if the board or the space for it changed */
function mountPreview() {
  if (!board || editing || viewEl.hidden) return;
  const { textRows, maxHeight } = layout();
  $('board-work').style.minHeight = `${textRows * 22 + 151}px`;
  const key = JSON.stringify([board.id, size(), maxHeight]);
  if (key !== mounted) {
    playing = false;
    preview?.stop();
    preview = mountBoardPreview(canvas, { ...size(), maxHeight });
    mounted = key;
  }
  showSelected();
  renderStatus(); // fades the lines without a display
}

function showSelected() {
  preview?.show(splitOf(message()).parts[state().part] ?? blankRows());
}

function stopPreview(restore = true) {
  if (!playing) return;
  playing = false;
  preview?.stop();
  if (restore && board) {
    showSelected();
    renderStatus();
  }
}

/** What the board shows before message `i`: the one before it, in the loop */
function before(i) {
  const count = board.messages.length;
  for (let n = 1; n < count; n++) {
    const parts = splitOf(board.messages[(i + count - n) % count]).parts;
    if (parts.length) return parts[parts.length - 1];
  }
  return blankRows();
}

function play(frames, from) {
  if (!frames.length || !preview) return;
  playing = true;
  preview.play(frames, {
    from,
    onFrame(n) {
      const s = state();
      s.sel = frames[n].i;
      s.part = frames[n].p;
      renderComposer();
    },
    onEnd() {
      playing = false;
      renderStatus();
    },
  });
  renderStatus();
}

/** The chosen effect with the operator's own text */
function playSelected() {
  const i = state().sel;
  const all = allFrames();
  const frames = all.filter((f) => f.i === i);
  play(frames.map((f, n) => ({ ...f, effect: clockAlone(all) ? 'normal' : f.effect, seconds: n < frames.length - 1 ? 2 : 0 })), before(i));
}

// ── Editing ───────────────────────────────────────────────────

/** After any change to the messages */
function changed() {
  const s = state();
  s.touched = true;
  s.undo = null;
  s.note = null;
  save();
}

function refresh() {
  stopPreview(false);
  renderComposer();
  showSelected();
}

function select(i) {
  const s = state();
  s.sel = Math.max(0, Math.min(i, board.messages.length - 1));
  s.part = 0;
  textEl.scrollTop = 0;
  refresh();
}

function moveMessage(from, to) {
  if (to < 0 || to >= board.messages.length || from === to) return;
  Boards.moveMessage(board, from, to);
  changed();
  select(to);
}

function removeMessage(i) {
  if (board.messages.length < 2) return;
  const s = state();
  const removed = board.messages[i];
  Boards.removeMessage(board, i);
  changed();
  s.undo = { message: removed, at: i };
  select(s.sel > i ? s.sel - 1 : s.sel);
}

function undo() {
  const { message: removed, at } = state().undo;
  board.messages.splice(at, 0, removed);
  changed();
  select(at);
}

function onListKey(e, i) {
  if (e.metaKey || e.ctrlKey) return;
  const delta = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (delta) {
    e.preventDefault();
    if (e.altKey) moveMessage(i, i + delta);
    else select(i + delta);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    textEl.focus();
  } else if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    removeMessage(i);
  }
}

// The part under the caret is the one to look at
function followCaret() {
  const upTo = Boards.split({ ...message(), text: textEl.value.slice(0, textEl.selectionStart) }, size()).parts.length;
  state().part = Math.max(0, upTo - 1); // renderComposer() keeps it in range
}

function onText() {
  message().text = textEl.value;
  changed();
  followCaret();
  refresh();
}

textEl.addEventListener('input', onText);

$('board-clock').addEventListener('click', () => {
  textEl.setRangeText('%H:%m', textEl.selectionStart, textEl.selectionEnd, 'end');
  textEl.focus();
  onText();
});

secondsEl.addEventListener('change', () => {
  message().seconds = Number(secondsEl.value);
  changed();
  refresh();
});

function setAlign(value) {
  message().align = value;
  changed();
  refresh();
}

function setEffect(id) {
  message().effect = id;
  changed();
  refresh();
  playSelected();
}

/** Arrow keys move inside a radio group */
function arrows(group, items, choose) {
  group.addEventListener('keydown', (e) => {
    const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    const at = items.indexOf(e.target);
    if (!delta || at < 0) return;
    e.preventDefault();
    const next = items[(at + delta + items.length) % items.length];
    if (next.disabled) return;
    choose(next);
    next.focus();
  });
}

for (const b of alignBtns) b.addEventListener('click', () => setAlign(b.dataset.align));
arrows($('board-align'), alignBtns, (b) => setAlign(b.dataset.align));

const effectBtns = BoardCommands.EFFECTS.map((effect) => {
  const b = button('board-effect', undefined, '', () => setEffect(effect.id));
  b.setAttribute('role', 'radio');
  b.dataset.effect = effect.id;
  b.append(effectTile(effect.id), effect.label);
  return b;
});
allBtn.before(...effectBtns);
arrows(effectsEl, effectBtns, (b) => setEffect(b.dataset.effect));

allBtn.addEventListener('click', () => {
  const { effect, seconds } = message();
  for (const m of board.messages) Object.assign(m, { effect, seconds });
  changed();
  refresh();
});

$('board-add-message').addEventListener('click', () => {
  Boards.addMessage(board);
  changed();
  select(board.messages.length - 1);
  textEl.focus();
});

playBtn.addEventListener('click', () => {
  if (playing) {
    stopPreview();
    return;
  }
  const frames = allFrames();
  const alone = clockAlone(frames);
  play(alone ? frames.map((f) => ({ ...f, effect: 'normal' })) : frames, before(frames[0]?.i ?? 0));
});

// ── Set up ────────────────────────────────────────────────────

function renderSetup() {
  if (nameInput.value.trim() !== board.name) nameInput.value = board.name;
  colsSelect.value = String(board.cols);
  linesEl.replaceChildren(...board.lines.map((line, i) => {
    const row = el('div', 'board-line');
    const select = el('select');
    select.setAttribute('aria-label', `Display for line ${i + 1}`);
    select.addEventListener('change', () => assign(i, select.value));
    const up = button('', '↑', 'Move line up', () => moveLine(i, -1));
    const down = button('', '↓', 'Move line down', () => moveLine(i, 1));
    const remove = button('', '×', 'Remove line', () => {
      Boards.removeLine(board, i);
      changedSetup();
    });
    up.disabled = i === 0;
    down.disabled = i === board.lines.length - 1;
    remove.disabled = board.lines.length === 1;
    row.append(el('b', '', `Line ${i + 1}`), select, el('small'), up, down, remove);
    return row;
  }));
  refreshSetup();
}

/** Names, online state and display choices. Safe to call with a select open. */
function refreshSetup() {
  board.lines.forEach((line, i) => {
    const row = linesEl.children[i];
    if (!row) return;
    fillSelect(row.querySelector('select'), line);
    const status = lineState(line);
    const small = row.querySelector('small');
    small.className = status;
    small.textContent = { none: 'No display', offline: 'Offline', online: 'Online' }[status];
  });
  $('board-identify').disabled = sending || !onlineLines().length;
}

function fillSelect(select, line) {
  const names = Array.from(displays.values(), (d) => String(d.name));
  const options = [['', 'No display']];
  for (const d of displays.values()) {
    const twice = names.filter((n) => n === String(d.name)).length > 1;
    const other = board.lines.findIndex((l) => l !== line && l.displayId === d.id);
    options.push([d.id, `${d.name}${twice ? ` (${d.host})` : ''}${other < 0 ? '' : ` · on line ${other + 1}`}`]);
  }
  if (line.displayId && !displays.has(line.displayId)) {
    options.push([line.displayId, `${line.displayName || line.displayId} (offline)`]);
  }
  // rebuilding would close an open dropdown, so only do it on a change
  const key = JSON.stringify(options);
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  }
  select.value = line.displayId ?? '';
}

function changedSetup() {
  setupStatus('');
  changed();
  readFlaps();
  render();
}

function assign(i, displayId) {
  const line = board.lines[i];
  // a display can only be one line of a board
  for (const other of board.lines) {
    if (other !== line && displayId && other.displayId === displayId) Object.assign(other, { displayId: null, displayName: '' });
  }
  line.displayId = displayId || null;
  line.displayName = displayId ? String(displays.get(displayId)?.name ?? line.displayName) : '';
  changedSetup();
}

function moveLine(i, delta) {
  Boards.moveLine(board, i, delta);
  changedSetup();
}

function setupStatus(text, kind = '') {
  $('board-setup-status').textContent = text;
  $('board-setup-status').className = kind;
}

for (let n = 1; n <= Boards.MAX_COLS; n++) colsSelect.add(new Option(n, n));

colsSelect.addEventListener('change', () => {
  board.cols = Number(colsSelect.value);
  changedSetup();
});

nameInput.addEventListener('input', () => {
  board.name = nameInput.value.trim() || 'Board';
  $('board-title').textContent = `Set up ${board.name}`;
  save();
  renderBoardList();
});

$('board-edit').addEventListener('click', () => {
  setupStatus('');
  open(!editing);
});
$('board-add-line').addEventListener('click', () => {
  Boards.addLine(board);
  changedSetup();
});
$('board-delete').addEventListener('click', deleteBoard);
$('board-new').addEventListener('click', newBoard);

// ── Sending ───────────────────────────────────────────────────

async function post(line, command) {
  try {
    return await window.splitflap.sendBoard(line.displayId, command);
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** The command of every line of `target`, from what its displays say about their flaps */
async function plan(target, frames) {
  const infos = await Promise.all(target.lines.map((line) => (displays.has(line.displayId)
    ? window.splitflap.getFlaps(line.displayId).catch(() => null) : null)));
  return BoardCommands.plan(frames, {
    lineCount: target.lines.length,
    now: Date.now() / 1000,
    slow: infos.some((info) => info?.flavor === '28byj48'),
    flaps: infos.map((info) => info?.alphabet ?? null),
  });
}

/** Sends to `lines` at once, one retry each. Returns the lines that didn't answer. */
async function deliver(target, commands, lines) {
  const ok = await Promise.all(lines.map(async (i) => {
    let result = await post(target.lines[i], commands[i]);
    if (!result.ok) result = await post(target.lines[i], commands[i]);
    return result.ok;
  }));
  return lines.filter((_, n) => !ok[n]);
}

/** Runs one send at a time. `work(target, lines, state)` gets the online lines. */
async function transfer(work) {
  if (sending || !board) return;
  const target = board;
  const lines = onlineLines();
  if (!lines.length) return;
  const s = state();
  sending = true;
  s.undo = null;
  s.note = null;
  if (editing) {
    setupStatus('Sending…');
    refreshSetup();
  } else renderStatus();
  try {
    await work(target, lines, s);
  } catch (err) {
    s.note = ['bad', err.message];
  }
  sending = false;
  if (!board) return;
  if (editing) {
    refreshSetup();
    if (board === target && s.note) setupStatus(s.note[1], s.note[0]);
  } else renderStatus();
}

function send() {
  if (editing || sendBtn.disabled) return;
  transfer(async (target, lines, s) => {
    const current = signature();
    let commands;
    let targets = lines;
    let before = [];
    const retry = toRetry(current);
    if (retry) {
      // the same command with the same start, so the line joins in step
      ({ commands, delivered: before } = s.failed);
      targets = retry;
    } else {
      const planned = await plan(target, allFrames());
      if (planned.problem) throw new Error('Too long for the displays. Remove a message.');
      commands = planned.commands;
    }
    const unanswered = await deliver(target, commands, targets);
    const delivered = [...before, ...targets.filter((i) => !unanswered.includes(i))];
    s.failed = unanswered.length ? { signature: current, commands, lines: unanswered, delivered } : null;
    s.sent = null;
    if (!unanswered.length) {
      s.sent = { signature: current, lines: delivered, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
      s.touched = false;
    }
  });
}

/** Sends one still picture, without effect, and says how it went */
async function sendStill(target, lines, s, rows, done) {
  const { commands } = await plan(target, [{ rows, effect: 'normal', seconds: 6 }]);
  const unanswered = await deliver(target, commands, lines);
  s.sent = null;
  s.failed = null;
  s.note = unanswered.length ? ['bad', `${capital(numbers(unanswered))} didn’t answer.`] : ['ok', done];
}

sendBtn.addEventListener('click', send);

blankBtn.addEventListener('click', () => transfer((target, lines, s) =>
  sendStill(target, lines, s, blankRows(), 'The board is blank.')));

$('board-identify').addEventListener('click', () => transfer((target, lines, s) => {
  const rows = target.lines.map((_, i) => {
    const label = `LINE ${i + 1}`;
    return Boards.split({ text: label.length <= target.cols ? label : String(i + 1), align: 'center' }, { cols: target.cols, rows: 1 }).parts[0][0];
  });
  return sendStill(target, lines, s, rows, 'The displays show their line numbers.');
}));

document.addEventListener('keydown', (e) => {
  if (board && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    send();
  }
}, true);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && playing) stopPreview();
});

// The window or the log panel changed size
new ResizeObserver(() => {
  if (board && !editing && !playing) mountPreview();
}).observe(panelEl);
new ResizeObserver(() => {
  if (board && !editing) renderTags(state().failed?.signature === signature() ? state().failed.lines : []);
}).observe(canvas);

/** Called by renderer.js when displays come and go. Must not lose the focus or stop the preview. */
function displaysChanged() {
  if (!board) return;
  let renamed = false;
  for (const line of board.lines) {
    const display = line.displayId ? displays.get(line.displayId) : null;
    if (display && line.displayName !== String(display.name)) {
      line.displayName = String(display.name);
      renamed = true;
    }
    if (!display && line.displayId) flapsOf.delete(line.displayId); // read again when it is back
  }
  if (renamed) save();
  readFlaps();
  if (editing) refreshSetup();
  else renderStatus();
}

renderBoardList();

return { hide, displaysChanged };
})();
