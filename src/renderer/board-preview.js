// The board preview (split flaps that move like the displays) and the small effect tiles.
// Motion is a port of contentPlan() in SplitFlapNema/src/content_effects.h (firmware 1.2.0),
// with every column of a line as one module, and the tokens boards send (docs/design/boards-brief.md).
// Include after vendor/flip-forward-display.js.
// A plain script that Node can load too.
const { mountBoardPreview, effectTile, boardTimeline } = (() => {

// The firmware's default flaps. Blank is last, and unknown characters give the last flap.
const WHEEL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?0123456789.,!=: ';
const N = WHEEL.length;
const BLANK = N - 1;
const TOP = 25 * N / 60; // flaps per second in a content move
const NORMAL = 14;       // flaps per second otherwise
const FLAP_MS = 1000 / TOP;
const GATHER = 2400;     // g2400-2400: a full turn

const index = (ch) => { const i = WHEEL.indexOf(ch); return i < 0 ? BLANK : i; };
const dist = (from, to) => ((to - from) % N + N) % N;

/** Seconds that the app adds to a frame for the change */
function changeSeconds(effect, rows) {
  if (effect === 'normal') return 4;
  if (effect === 'lines') return 4 + rows - 1;
  return effect === 'together' ? 6 : effect === 'march' ? 9 : 8;
}

/** `%H %m %S` filled in. Returns the text and which columns belong to the clock. */
function fillClock(row, now) {
  const two = (n) => String(n).padStart(2, '0');
  const clock = new Set();
  const text = row.replace(/%([HmS])/g, (token, letter, at) => {
    clock.add(at).add(at + 1);
    return two(letter === 'H' ? now.getHours() : letter === 'm' ? now.getMinutes() : now.getSeconds());
  });
  return { text, clock };
}

// ── Planner ───────────────────────────────────────────────────

/** Dice of the firmware: same text, same numbers */
function dice(text) {
  let seed = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ (text.charCodeAt(i) & 255), 16777619) >>> 0;
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
}

function scattered(text) {
  const roll = dice(text);
  const order = Array.from({ length: text.length }, (_, i) => i);
  for (let i = text.length; i-- > 1;) {
    const j = roll(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

const wait = (ms) => ({ kind: 'wait', flaps: 0, ms });
const rush = (flaps) => ({ kind: 'move', flaps, ms: flaps * FLAP_MS, up: 0, down: 0 });
const EASE = [[0, 0], [0.8, 0], [0, 0.8], [0.5, 0.5]]; // linear, in, out, inout

/** contentMove(): one move in `moveMs` (0 = at `normal` speed) */
function move(flaps, moveMs, ease = 0, normal = NORMAL, top = TOP) {
  let [up, down] = EASE[ease];
  const mean = 1 - (up + down) / 2;
  if (!(flaps > 0)) return { kind: 'move', flaps: 0, ms: 0, up: 0, down: 0 };
  if (moveMs <= 0) return { kind: 'move', flaps, ms: flaps / (normal * mean) * 1000, up, down };
  const shortest = flaps / top * 1000;
  const ms = Math.max(moveMs, shortest);
  const needed = shortest / ms;
  if (needed > mean) {
    const scale = (1 - needed) / (1 - mean);
    up *= scale;
    down *= scale;
  }
  return { kind: 'move', flaps, ms, up, down };
}

/** Longest way from blank to one flap before a letter of this text */
const teaseRush = (text) => Math.max(0, ...[...text].map((ch) => {
  const flaps = dist(BLANK, index(ch));
  return flaps > 0 ? flaps - 1 : 0;
})) * FLAP_MS;

/** The timing of each line, as BoardCommands.plan() writes it */
function lineTimings(effect, texts) {
  const rows = texts.length;
  const rushes = texts.map(teaseRush);
  const leftBlank = texts.map((t) => !t.slice(0, Math.ceil(t.length / 2)).trim());
  return texts.map((text, r) => {
    const t = { effect, wait: 0, stagger: ['wave', 'back', 'random'].includes(effect) ? 100 : 150, move: 0 };
    if (effect === 'lines') t.wait = 1000 * r;
    if ((effect === 'wave' || effect === 'back') && rows > 1) t.wait = Math.round(600 / (rows - 1)) * r;
    if (effect === 'bipolar') {
      t.move = 2500;
      if (leftBlank[r] && leftBlank.includes(false)) t.stagger += 2500;
    }
    if (effect === 'tease') {
      t.move = 2000;
      t.stagger = Math.min(5000, Math.round(1000 + Math.max(...rushes) - rushes[r]));
    }
    if (effect === 'land') t.move = 5000;
    return t;
  });
}

/** contentPlanDirect(): adds the phases of module i to `out` and returns when they start */
function direct(t, text, i, order, from, to, out) {
  const way = dist(from, to);
  const last = text.length - 1;
  const toEnd = Math.min(i, last - i);
  const place = { wave: i, lightning: i, back: last - i, center: Math.floor(last / 2) - toEnd, edges: toEnd, random: order[i] }[t.effect] ?? 0;
  const start = t.wait + place * t.stagger;
  // What the others of this line need first: nothing for march, the own rush for tease
  switch (t.effect) {
    case 'lightning':
      out.push(rush(way));
      return start;
    case 'march': {
      const steps = dist(BLANK, to);
      const beat = Math.max(t.stagger, FLAP_MS);
      out.push(rush(dist(from, BLANK)));
      if (steps > 0) out.push({ kind: 'beat', flaps: steps, ms: (steps - 1) * beat + FLAP_MS, beat });
      return start;
    }
    case 'bipolar': {
      const left = Math.ceil(text.length / 2);
      const most = Math.max(0, ...[...text.slice(0, left)].map((ch) => dist(BLANK, index(ch))));
      out.push(move(way, t.move));
      return i * 2 < text.length ? start : start + move(most, t.move).ms + t.stagger;
    }
    case 'tease': {
      const slow = to === BLANK ? 0 : Math.min(way, 1);
      const fast = way - slow;
      out.push(rush(fast));
      if (slow > 0) {
        out.push(wait(Math.max(0, teaseRush(text) - fast * FLAP_MS) + t.stagger));
        out.push(move(slow, t.move));
      }
      return start;
    }
    case 'land': {
      const total = t.move;
      const roll = dice(text);
      for (let skip = 3 * i; skip > 0; skip--) roll(1);
      let pause = roll(1000) / 1000 * 0.5 * total;
      pause = Math.min(pause, Math.max(0, total - N * FLAP_MS));
      let turns = 1 + roll(3);
      const ease = roll(4);
      turns = Math.min(turns, Math.max(0, Math.floor(((total - pause) / 1000 * TOP - way) / N)));
      out.push(move(way + turns * N, total - pause, ease));
      return start + pause;
    }
    case 'together':
    case 'normal':
    case 'lines':
      out.push(move(way, 0));
      return start;
    default: { // in order: top speed, landing in order. Unchanged characters turn once
      const planned = way || N;
      out.push(move(planned, 0, 0, TOP));
      return start + N * FLAP_MS - planned * FLAP_MS;
    }
  }
}

/** contentPlan() for one module, `from` and `to` as flap numbers */
function modulePlan(t, text, i, order, from, to) {
  const phases = [];
  if (t.effect === 'normal' || t.effect === 'lines') {
    const start = direct(t, text, i, order, from, to, phases);
    return { start, from, to, phases };
  }
  // From black: the old text leaves, everybody waits, then the effect
  const clear = dist(from, BLANK);
  const then = GATHER + direct(t, text, i, order, BLANK, to, phases);
  if (clear === 0) return { start: then, from, to, phases };
  phases.unshift(rush(clear), wait(Math.max(0, then - clear * FLAP_MS)));
  return { start: 0, from, to, phases };
}

/** Flaps turned `ms` after the phase began */
function phaseAt(p, ms) {
  if (p.kind === 'wait' || ms <= 0) return 0;
  if (ms >= p.ms) return p.flaps;
  if (p.kind === 'beat') {
    const beat = Math.floor(ms / p.beat);
    return beat + Math.min(1, (ms - beat * p.beat) / FLAP_MS);
  }
  const t = ms / p.ms;
  const peak = p.flaps / (1 - (p.up + p.down) / 2);
  if (t < p.up) return peak * t * t / (2 * p.up);
  if (t <= 1 - p.down) return peak * (t - p.up / 2);
  return p.flaps - peak * (1 - t) * (1 - t) / (2 * p.down);
}

/** Position on the wheel `ms` after the frame began */
function positionAt(plan, ms) {
  let left = ms - plan.start;
  let pos = plan.from;
  for (const p of plan.phases) {
    pos += phaseAt(p, left);
    left -= p.ms;
  }
  return pos;
}

const planEnd = (plan) => {
  const ms = plan.phases.reduce((sum, p) => sum + p.ms, 0);
  return ms > 0 ? plan.start + ms : 0;
};

/**
 * One change of the whole board. `from` and `to` are one string per line, clock filled in.
 * Returns { cells: [plan], end } with the cells row by row and `end` in ms.
 */
function boardTimeline(effect, from, to) {
  const timings = lineTimings(effect, to);
  const cells = to.flatMap((text, r) => {
    const order = effect === 'random' ? scattered(text) : [];
    return [...text].map((ch, i) => modulePlan(timings[r], text, i, order, index(from[r]?.[i] ?? ' '), index(ch)));
  });
  return { cells, end: Math.max(0, ...cells.map(planEnd)) };
}

// ── Board ─────────────────────────────────────────────────────
// Drawn by the split-flap component of flip forward (vendor/flip-forward-display.js). The planner
// above drives its modules, so the timing is the firmware's.

const reduced = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Flap size 0.375 x 0.5; the component's own grid is wider apart
const PITCH_X = 0.43;
const PITCH_Y = 0.58;
const PADDING = 0.03;
const CLOCK_TINT = '#4a9eff';
const DIM_TINT = '#4a4a4a';

const instances = new Set();
const tinted = new Map(); // "material uuid colour" -> material

/** Tints one module (null = as it is). The component shares materials between modules. */
function tint(module, color) {
  if (module.tintColor === color) return;
  module.tintColor = color;
  for (const flap of [...module.upperSlots, ...module.lowerSlots]) {
    delete flap.refreshMaterial;
    if (color) {
      const plain = Object.getPrototypeOf(flap).refreshMaterial;
      flap.refreshMaterial = function () {
        plain.call(this);
        this.mesh.traverse((mesh) => {
          if (!mesh.material) return;
          const key = `${mesh.material.uuid} ${color}`;
          if (!tinted.has(key)) {
            const copy = mesh.material.clone();
            copy.color.set(color);
            tinted.set(key, copy);
          }
          mesh.material = tinted.get(key);
        });
      };
    }
    flap.refreshMaterial();
  }
}

function createDisplay(canvas, cols, rows) {
  const { SplitFlapDisplay, TextureGenerator } = globalThis.FlipForwardDisplay;
  // Barlow from the app; the texture is 256 x 342
  TextureGenerator.setFont("500 250px 'Barlow'");
  TextureGenerator.setVerticalOffset(34);
  const display = new SplitFlapDisplay({
    canvas,
    moduleCount: cols * rows,
    columns: cols,
    characterSet: [...WHEEL],
    soundEnabled: false,
    backgroundColor: 0x121212,
    fitPadding: PADDING,
    autoStart: true,
  });
  display.getModuleGroup().modules.forEach((module, i) => {
    module.setPosition((i % cols - (cols - 1) / 2) * PITCH_X, ((rows - 1) / 2 - Math.floor(i / cols)) * PITCH_Y, 0);
  });
  display.fitCameraToContent();
  return display;
}

/**
 * A board on `canvas`. It takes the width of its container and sets its own height;
 * with `maxHeight` (CSS px) many lines shrink instead of growing taller.
 */
function mountBoardPreview(canvas, { cols, rows, maxHeight }) {
  // Old ones: the same canvas again, or canvases that are gone
  for (const old of instances) {
    if (old.canvas === canvas) old.destroy();
    else if (!old.canvas.isConnected) old.destroy(true);
  }

  const blankRows = Array.from({ length: rows }, () => ' '.repeat(cols));
  const fit = (list) => blankRows.map((blank, r) => (list?.[r] ?? '').padEnd(cols).slice(0, cols));

  let shown = fit(); // rows with tokens, as given
  let dimmed = new Set();
  let run = 0;
  let timer = 0;
  let movingUntil = 0;
  let onBoard = []; // the characters last given to each module

  const contentWidth = (cols - 1) * PITCH_X + 0.375;
  const contentHeight = (rows - 1) * PITCH_Y + 0.5;
  const setHeight = () => {
    const width = canvas.clientWidth;
    if (!width) return;
    const natural = Math.round(width * contentHeight / contentWidth);
    canvas.style.height = `${maxHeight ? Math.min(natural, maxHeight) : natural}px`;
  };
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.setAttribute('role', 'img');
  setHeight();

  const display = createDisplay(canvas, cols, rows);
  const modules = display.getModuleGroup().modules;
  const filled = (now = new Date()) => shown.map((row) => fillClock(row, now));

  function tintAll(state) {
    modules.forEach((module, i) => {
      const r = Math.floor(i / cols);
      tint(module, dimmed.has(r) ? DIM_TINT : state[r].clock.has(i % cols) ? CLOCK_TINT : null);
    });
    display.invalidate();
  }

  function label(state) {
    canvas.setAttribute('aria-label', `Preview: ${state.map((f) => f.text.trim()).filter(Boolean).join(', ') || 'blank board'}`);
  }

  /** Sets all flaps at once; `changedOnly` leaves settling flaps alone */
  function set(changedOnly) {
    const state = filled();
    const chars = state.flatMap((f) => [...f.text]);
    tintAll(state);
    modules.forEach((module, i) => {
      if (!changedOnly || chars[i] !== onBoard[i]) module.setCharacterImmediate(chars[i]);
    });
    onBoard = chars;
    movingUntil = 0;
    display.invalidate();
    label(state);
  }

  function halt() {
    run++;
    clearTimeout(timer);
    movingUntil = 0;
  }

  // Keeps clock digits current while nothing moves
  const tick = setInterval(() => {
    if (performance.now() < movingUntil || !shown.some((row) => /%[HmS]/.test(row))) return;
    set(true);
  }, 250);

  const resize = new ResizeObserver(setHeight);
  resize.observe(canvas);

  const preview = {
    /** Shows these rows at once. Stops playing. */
    show(list) {
      halt();
      shown = fit(list);
      set();
    },

    /**
     * Plays frames [{ rows, effect, seconds }] once, in real time: each change, then its
     * reading time. With seconds 0 it ends when the flaps stop.
     * `from`: rows the board shows before the first frame (default: what it shows now).
     * onFrame(i) when a frame begins, onEnd() after the last one. stop() calls neither.
     */
    play(frames, { from, onFrame, onEnd } = {}) {
      halt();
      const id = run;
      if (from) shown = fit(from);
      set(); // whatever was moving stands now
      const next = (n) => {
        if (id !== run) return;
        if (n >= frames.length) {
          onEnd?.();
          return;
        }
        const frame = frames[n];
        const effect = frame.effect || 'normal';
        const before = filled().map((f) => f.text);
        shown = fit(frame.rows);
        const state = filled();
        const after = state.map((f) => f.text);
        const timeline = boardTimeline(effect, before, after);
        const change = reduced() ? 0 : timeline.end;
        const total = frame.seconds > 0 ? Math.max(change, changeSeconds(effect, rows) * 1000) + frame.seconds * 1000 : change;
        if (change) {
          tintAll(state);
          const chars = after.flatMap((text) => [...text]);
          const origin = performance.now();
          modules.forEach((module, i) => {
            const plan = timeline.cells[i];
            const duration = plan.phases.reduce((sum, p) => sum + p.ms, 0);
            if (!(duration > 0)) return;
            const distance = plan.phases.reduce((sum, p) => sum + p.flaps, 0);
            const at = (ms) => positionAt(plan, plan.start + ms) - plan.from;
            module.animateTo(chars[i], { start: plan.start, move: () => ({ distance, motion: { duration, late: 0, at } }) }, origin);
          });
          onBoard = chars;
          movingUntil = origin + change;
          // Covers flaps that wait for their start
          display.invalidate(change + 1500);
          label(state);
        } else {
          set();
        }
        timer = setTimeout(next, total, n + 1);
        onFrame?.(n);
      };
      next(0);
    },

    /** Stops playing; the board shows the text of the current frame */
    stop() {
      halt();
      set();
    },

    /** Rows (0-based) drawn dark, e.g. offline lines */
    dim(list) {
      dimmed = new Set(list);
      tintAll(filled());
    },

    /** Vertical middle of a line in CSS px from the canvas top, for tags over it */
    rowCenter(r) {
      const { camera } = display.getScene();
      const perUnit = canvas.clientHeight / (2 * camera.position.z * Math.tan(camera.fov * Math.PI / 360));
      return canvas.clientHeight / 2 + (r - (rows - 1) / 2) * PITCH_Y * perUnit;
    },

    /** Frees everything. `gone`: the canvas won't be used again, so drop its WebGL context too */
    destroy(gone) {
      halt();
      clearInterval(tick);
      resize.disconnect();
      instances.delete(entry);
      // the next renderer may get this context; three can't start with these set
      const gl = display.getScene().renderer.getContext();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      display.dispose();
      if (gone) display.getScene().renderer.forceContextLoss();
    },
  };
  const entry = { canvas, destroy: (gone) => preview.destroy(gone) };
  instances.add(entry);

  set();
  // The textures are drawn again once Barlow is there
  display.ready.then(() => {
    if (!instances.has(entry)) return;
    for (const module of modules) {
      const color = module.tintColor;
      module.tintColor = undefined;
      tint(module, color ?? null);
    }
    display.invalidate();
  });
  return preview;
}

// ── Effect tiles ──────────────────────────────────────────────

const rnd = (c, r) => (Math.sin(c * 12.9898 + r * 78.233) * 43758.5453 % 1 + 1) % 1;

/** Brightness of a dot at u = 0..1 of the loop */
function level(name, c, r, u) {
  const on = (at) => 0.15 + 0.85 * Math.min(1, Math.max(0, (u - at) / 0.05));
  const mid = Math.abs(c - 5.5);
  if (u > 0.94) return name === 'normal' ? 1 : 0.15;
  switch (name) {
    case 'lines': return on(0.1 + r * 0.22);
    case 'together': return 0.15 + 0.85 * Math.min(1, Math.max(0, (u - 0.15) / 0.5));
    case 'wave': return on(0.1 + c * 0.045 + r * 0.06);
    case 'back': return on(0.1 + (11 - c) * 0.045 + r * 0.06);
    case 'center': return on(0.1 + mid * 0.1);
    case 'edges': return on(0.1 + (5.5 - mid) * 0.1);
    case 'random': return on(0.1 + rnd(c, r) * 0.6);
    case 'lightning': return on(0.05 + c * 0.025 + rnd(c, r) * 0.4);
    case 'march': return u > 0.25 + rnd(c, r) * 0.5 ? 1 : Math.floor(u * 24) % 2 ? 0.2 : 0.45;
    case 'bipolar': return on(c < 6 ? 0.12 : 0.5);
    case 'tease': return u > 0.65 ? 1 : 0.15 + 0.35 * Math.min(1, u / (0.15 + rnd(c, r) * 0.2));
    case 'land': return 0.15 + 0.85 * Math.min(1, Math.max(0, (u - rnd(c, r) * 0.5) / (0.75 - rnd(c, r) * 0.5)));
    default: return u < 0.1 ? 0.4 : 1;
  }
}

// The typical moment a resting tile shows
const POSE = { together: 0.4, tease: 0.5, land: 0.5, march: 0.5, bipolar: 0.4, lightning: 0.35 };
const LOOP_MS = 3200;

const tiles = new Set();
let ticking = 0;

function paint(tile, u) {
  const effect = tile.dataset.effect;
  [...tile.children].forEach((dot, i) => {
    dot.style.opacity = level(effect, i % 12, Math.floor(i / 12), u).toFixed(2);
  });
}

// A tile moves while its button is chosen, focused by keyboard or under the pointer
function animateTiles() {
  const still = reduced();
  const u = (performance.now() % LOOP_MS) / LOOP_MS;
  for (const tile of tiles) {
    if (!tile.isConnected) {
      if (tile.seen) tiles.delete(tile);
      continue;
    }
    tile.seen = true;
    const owner = tile.closest('button, [role=radio]') ?? tile;
    const move = !still && !owner.disabled && owner.matches('[aria-checked=true], :hover, :focus-visible');
    if (move) paint(tile, u);
    else if (tile.moving) paint(tile, POSE[tile.dataset.effect] ?? 0.42);
    tile.moving = move;
  }
  if (!tiles.size) {
    clearInterval(ticking);
    ticking = 0;
  }
}

/** The dots of one effect. Put them into the effect's button (styles: board-preview.css). */
function effectTile(effectId) {
  const tile = document.createElement('span');
  tile.className = 'fx-dots';
  tile.dataset.effect = effectId;
  tile.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 36; i++) tile.append(document.createElement('i'));
  paint(tile, POSE[effectId] ?? 0.42);
  tiles.add(tile);
  ticking ||= setInterval(animateTiles, 50);
  return tile;
}

if (typeof module !== 'undefined') module.exports = { mountBoardPreview, effectTile, boardTimeline };
return { mountBoardPreview, effectTile, boardTimeline };
})();
