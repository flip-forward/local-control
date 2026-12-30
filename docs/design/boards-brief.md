# Boards: a playlist of messages, one text each

Design brief, revision 3, 2026-12-30. **Owner: read up to "States" (about 4 minutes).** The rest is for the agents that build it.
Mockup: [boards-mockup.html](boards-mockup.html) (open in a browser, switch states below the window; it sends nothing).

Decided by the owner: every display has firmware 1.2.0. "More than one" means more than one message; a board always plays a playlist.

## The idea

A board has a **list of messages**. Each message is **one text**. The app wraps it, centres it and spreads it over the lines, and the preview board shows the result while the operator types.

- **One message is a list with one entry.** Type, press Send. No time to set, nothing to order.
- **+ Add message** makes it a playlist. The new message takes over effect, time and alignment of the last one, so most operators choose them once.
- **All effects** are there as small moving tiles, with the names of the single-display screen. A click plays the operator's own text with it. No parameters.
- Lines and displays are assigned under **Set up**, once.

The displays run the playlist themselves, also when the app is closed.

## Open question

**Short texts: as few rows as needed, or always spread over all lines?** `HELLO WORLD` in one row in the middle, or in two rows. *Recommendation, and what the mockup does: as few as needed. Enter forces more.*

## The screen (1100 × 680)

1. **Title**, size, **Set up**.
2. **Messages** (left, always visible): number, first row, effect and time. Drag to reorder, ✕ to delete (with Undo in the status line), + Add message below. With one message there is no handle, time or ✕. The list scrolls by itself.
3. **Text** of the selected message (right). It takes all spare height: 6 rows with a board of 3 lines, never less than the board's lines + 2. Below it: alignment, **+ Clock** (inserts `%H:%m`), **Stays 6 s** (4, 6, 10, 20, 60 s; only if there is something to follow).
4. **Effect**: 13 tiles in two rows, all visible, no menu. Standing still, each shows a typical moment; the chosen one and the one under the pointer move. The free place at the end holds **Use for all messages** (effect and time), only if messages differ.
5. **Preview board**: the selected message. Clock digits are blue and show the real time.
6. **Status, Preview, Blank the board, Send.** Preview plays the whole playlist at real speed and selects each message as it comes. Blank the board clears the real board and keeps the messages.

### Text rules

- Enter is kept, a blank line is a blank row. Other text wraps at words. **A blank line no longer starts a new page**, the list does that job.
- As few rows as needed, evenly filled: `WELCOME TO` / `FLIP FORWARD`. Centred vertically.
- **Too long for the board:** the message continues in a second part, with the same effect and the full time for each part. The list says `2 × 6 s`, and "Parts 1 2" under the text switches the preview. Nothing is cut or blocked.
- A word longer than a line is split, with a notice.
- Shown in capitals. Curly quotes and long dashes become plain ones. Characters missing on a line's flaps get a notice.
- Empty messages are skipped when sending.

### Effects

| Tile | What happens on the board | Tokens (all but the first two also `b,g2400-2400`) | Change takes up to |
|---|---|---|---|
| **Normal** (default) | straight to the new text | none | 4 s |
| **Line by line** | each line 1 s after the one above | `w` = 1000 × line | 4 s + 1 s per further line |
| **All at once** | black first, then all together | none | 6 s |
| **Wave**, **Wave back** | diagonal over all lines | `wave` / `back`, `s100`, `w` up to 600 ms | 8 s |
| **Centre out**, **Edges in** | from or to the middle | `center` / `edges` | 8 s |
| **Random** | scattered | `random,s100` | 8 s |
| **Lightning** | quick start from the left, uneven landing | `lightning` | 8 s |
| **Marching band** | all step on one beat, each stops at its letter | `march` | 9 s |
| **Bipolar** | left half of the board, then the right half | `bipolar,d2500`, `s` per line | 8 s |
| **Last flap** | all stop one flap early, then drop together | `tease`, `s` per line | 8 s |
| **Land together** | different speeds, same landing | `land` | 8 s |

- Normal is "None" on the single-display screen. Line by line exists only on boards.
- No parameters. Every effect makes sense with the values above.
- "Stays 6 s" is reading time. The app adds the change, so a slow effect never eats the text.
- Boards always offer the effects, without the `EFFECTS_ENABLED` flag. The single-display screens keep it.

**Across separate lines, compared with one display.** I ran the firmware's own planner on three lines for Marching band, Bipolar, Last flap, Lightning and Land together. With the tokens above, their shared moments fall within 1 ms on all lines. The other effects only need the same start. What remains:

- **All effects:** the lines agree through their internet clocks, not through a cable. Expect offsets of some hundredths of a second between lines. They show most in **Marching band** (one beat for all) and **Last flap** (one drop for all). Inside a line everything stays exact.
- **Last flap with a clock in the text:** the app can't know the digits in advance. Lines can be up to half a second apart.
- **Random and Land together:** each line rolls its own dice from its text. Two lines with the same text, also two empty ones, move alike.
- **28BYJ-48 displays:** they are slower. Lines with very different letters can be up to about 2 s apart in Last flap and Bipolar.

### States

| State | What the operator sees |
|---|---|
| Changed / sent | "Not sent yet." or "Repeats every 46 s." / "On the board since 14:32." |
| Line offline | Row dimmed and tagged. Button: **Send to 2 lines**. |
| Line didn't answer | One automatic retry. Then: "Line 2 (Middle line) didn't answer and still shows its old text." Button: **Try line 2 again**. It sends the same command with the same start time, so the line joins in step. Editing brings back **Send**. |
| Clock in a playlist | Works, with every effect. |
| Clock as the only message | Only Normal: "A clock on its own always flips normally." An effect would replay every minute. |
| Too many messages (about 18 parts with effects) | Send disabled: "Too long for the displays. Remove a message." |
| Line without a display | Tagged "No display", link to Set up. |
| No text | "What should the board say?" Send and Preview disabled. |

**Keyboard:** ⌘/Ctrl+↵ sends from anywhere. In the list ↑/↓ select, Alt+↑/↓ move, ↵ goes to the text, ⌫ deletes. Arrow keys move inside alignment and effects (radio groups). Esc stops the preview. Status is announced; the preview has a text label. With "reduce motion" the preview changes without flipping.

**Set up** is its own screen: name, characters per line, one row per line with display, order, remove, add, and **Show line numbers on the displays**. A new board opens here with all free displays assigned. No device functions.

## What the firmware does

Read in branch `feat/showcontent` (parser, player, dispatcher, `protocol.md`). By its own docs it is **tested in simulation, never on a real module**, and `VERSION` there still says 1.1.3.

| Checked | Result for boards |
|---|---|
| One command for everything | Each line gets one `PLAYCONTENT`, also for a single message. `SHOWWORD`, `PLAYLIST` and `SHOWPERIODIC` are not needed. |
| Start `t` (whole seconds) | Lines with the same `t` run in step, as exactly as their internet clocks. A future `t` waits, a past one joins at the right place. Without internet the lines start about 30 s after sending, roughly together, but don't stay in step after a power cut, and clocks don't work. |
| Rounds `n1` | Plays once and stays on the last frame. A late line shows that frame at once, so a retry works. |
| Rows | The firmware knows no rows. `rowDelay` exists only in `content.js`, which turns it into `w` per line. |
| `g` (how long the slowest drum needs) | A line only knows itself. All lines need the same `g`, or they are up to 2.4 s apart. With `b`, a fixed full turn is right for every text. |
| Marching band | From black, everybody waits at blank already. Same `g` is enough, the beat is the same on all lines. |
| Bipolar, Last flap | `g` covers only the way to black. Each line then waits for its own slowest letter, which put my three test lines 2 to 3 s apart. The app adds the difference to that line's pause `s`, as the admin does. |
| Hold `h` | 1 s to 24 h, counted from the start of the frame, change included. |
| Clock | Filled in once, when the frame begins. To keep it right, the frame is repeated without effect; unchanged flaps don't move. |
| Limits | 255 bytes per frame: 20 characters need about 70. Endless playlists survive a power cut only up to 1024 bytes: 18 parts with effect, 36 without. We don't send longer ones. |

**`content.js` against the firmware:** same format and same byte counting, no conflict found. It doesn't know the 1024-byte limit, so boards check it. Two harmless differences: its upper limit for `g` is lower than the firmware's, and it keeps a `g` with the wrong number of parts, which the firmware ignores.

**Side effect of the single-display screen:** clicking a display sends `MAXSPEED:20`, which interrupts the current frame if that display is part of a running board. The next message is right again. Left as it is.

## Existing code

- **Kept:** sidebar entries, storage, line assignment, Identify, offline tracking; `content.js`, `commands.js`, `effect-panel.js`, `effects.js` and the single-display screens untouched.
- **Changed:** `boards.js`, `board-view.js`, `boards.css` (rewritten), `#board-view` in `index.html`, Boards line in `README.md`.
- **Deleted:** per-line inputs, typing on the flaps, `Boards.spread/layout/command/offset`, "Clear".
- **Migration:** old line texts become one message, joined with line breaks.

## Work packages

A, B and C in parallel, then D, then E. One owner per file. Plain scripts that Node can load too. Never send to real displays.

**A. Text and model** — `boards.js`, `test/boards.test.js`
```js
board   = { id, name, cols, lines: [{ displayId, displayName }], messages: [message] } // at least one
message = { text, effect, seconds, align } // effect: id from BoardCommands.EFFECTS, default 'normal'; seconds 6; align 'center'
Boards.split(message, { cols, rows }) // → { parts: [[string × rows]], splitWords: [string] }
Boards.addMessage(board), removeMessage(board, i), moveMessage(board, from, to)
```
Rows are finished: capitals, aligned, padded to `cols`. `%H %m %S` count as two characters, are never split and keep their case. Empty text gives no parts. Reference: `wrap` and `split` in the mockup. Keep `create`, `parse` (with migration), `addLine`, `removeLine`, `moveLine`, `normalize`.

**B. Commands** — new `board-commands.js`, `test/board-commands.test.js`; two calls in `main.js`/`preload.js`
```js
BoardCommands.EFFECTS // [{ id, label, … }], 13 in the order of the table; labels from EFFECT_LABELS in effect-panel.js
BoardCommands.plan(frames, { lineCount, now, slow, flaps }) // flaps: [alphabet or null per line]
   // frames: [{ rows, effect, seconds }], one per part
// → { commands: [string per line], loopSeconds, problem: null | 'length' | 'invalid' }
window.splitflap.sendBoard(id, command)  // like sendRaw, but without the effects flag
window.splitflap.getFlaps(id)            // { alphabet, flavor } from GET /settings, or null
```
- `playContentCommand(frames, { start, loops, row })` for every line, same durations everywhere, blank rows included. `start` = now + 2. One frame: `loops: 1`. Several: endless.
- `duration` = `seconds` + the change from the effects table.
- Effects from All at once on: `black: 'together'`, `gather: [2400, 2400]` on every line. `stagger` 100 for `wave`, `back`, `random`, else 150, `tease` 1000. `wave` and `back`: `rowDelay` = 600 / (lines − 1), whole ms.
- `bipolar`: `move: 2500` makes the left half take exactly that long, whatever the letters and motor speed. A line whose left half is blank doesn't wait, so if another line's isn't, it gets `stagger: 150 + 2500`.
- `tease`: a line's rush = (most flaps from blank to one of its letters − 1) × 2400 / alphabet length. Its `stagger` = 1000 + longest rush of all lines − own rush, at most 5000. Count flaps on the line's own alphabet (`flaps`, else the firmware's default); unknown characters are the last flap; count a clock digit as `9`.
- Clock in a playlist: the first 10 s after the change with the effect, then the same rows without effect in pieces of up to 10 s.
- Clock as the only message: endless, one frame without effect, `h60000`, `start` = the last full minute. With `%S`: `h1000`.
- `problem`: `contentProblem()` for each command, and more than 1024 bytes after `PLAYCONTENT:` is `'length'`.
- `slow` (any line has flavor `28byj48`): a turn takes up to 6 s there. `gather: [6000, 6000]`, `land` with `move: 12000`, `bipolar` with `move: 6500` (and `stagger` capped at 5000, so a line with a blank left half starts its right half early), `tease` with 6000 instead of 2400. Changes: 8 s for Normal, 8 s + 1 s per line, 20 s for `bipolar` and `land`, 16 s for the rest.

Example, line 3 of 3: `@:PLAYCONTENT:t1798387202|h14000,wave,s100,w600,b,g2400-2400:   IT IS %H:%m      |…`

**C. Preview** — new `board-preview.js`
```js
const preview = mountBoardPreview(canvas, { cols, rows })
preview.show(rows); preview.play(frames, { from, onFrame, onEnd }); preview.stop()
effectTile(effectId) // → element with the moving dots
```
Canvas as in the mockup. Timing follows `src/content_effects.h` in the firmware branch, for all effects.

**D. Screen** — `board-view.js`, `boards.css`, `index.html` (board parts), `README.md`. Needs A to C. Use tokens where one exists.

**E. Check** — an independent agent: `npm test`; screenshots of all states at 1100 × 680 and with 1 and 6 lines, against three local fake displays, without `LOCAL_CONTROL_EFFECTS`; single-display screens unchanged.

Unit tests for B compare Bipolar and Last flap across three lines with the numbers of the firmware planner (`contentPlan()` in `content_effects.h`): right halves and last flaps start within 2 ms of each other.

**On real displays (owner):** the beat of Marching band and the drop of Last flap look good across lines; three lines with Wave start together and still do after 30 minutes; 2400 ms is enough for every line to turn black; Line by line looks right at 1 s; after a power cut the playlist continues in step.
