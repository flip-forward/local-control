# SplitFlap Protocol Reference

## mDNS / Network Discovery

When connected to a WiFi network the display registers itself via mDNS:

- Hostname: `splitflap-<displayID>.local`
- Service type: `_splitflap._tcp` on port 80
- The display ID is stored in EEPROM and set during provisioning.
- TXT records on `_splitflap._tcp`: `id`, `fw` (git hash), `ver` (semantic version), `flavor` (`tmc2209`, `28byj48` or `ws2812`), `name`, `proto=1`, `disc=cloud|local` (see [Instant discovery](#instant-discovery)). Clients must treat all of them as optional; older firmware sends none.

In access-point / setup mode (no WiFi credentials yet):

- SSID: `flip forward <displayID>` (or value of `CONFIG_DEFAULT_ESSID_KEY`)
- Hostname: `splitflap.local`
- Service type: `_http._tcp` on port 80
- Also advertises `_splitflap._tcp` on port 80 with the same TXT records plus `setup=1`.
- All unknown HTTP requests are redirected to `/` (captive portal).

---

## HTTP API

Base URL: `http://splitflap-<displayID>.local` (or the device IP directly).

All responses include `Access-Control-Allow-Origin: *`.

### Status / UI

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/`  | Returns the HTML status/control page. |
| `GET`  | `/flip` | Health check. Returns `200 flop`. |

### Display control

| Method | Path | Form params | Description |
|--------|------|-------------|-------------|
| `POST` | `/update` | `text` | Show a word on the display. Redirects to `/` on success. |
| `POST` | `/command` | `command` | Send a raw command string (see Command Reference below). Returns `200 Got it!`. |

### Configuration

| Method | Path | Form params | Description |
|--------|------|-------------|-------------|
| `POST` | `/alphabet` | `alphabet` | Set the flap alphabet. Redirects to `/` on success. |
| `POST` | `/pair` | `code` | Save a pairing code and reboot. |
| `POST` | `/wifi-setup` | `ssid`, `password` (optional), `discovery` (optional, `cloud\|local`) | Save WiFi credentials and reboot. Missing `discovery` sets `local`. |
| `POST` | `/hall-debug` | — | Toggle hall-sensor debugging output. Redirects to `/`. |

### Smart homing

| Method | Path | Form params | Description |
|--------|------|-------------|-------------|
| `GET`  | `/homing/status` | — | Returns JSON: `{"active": bool, "sample": int, "total": int, "alphabet": "..."}` |
| `POST` | `/homing/start` | `target` (optional, default `0`) | Start smart homing on the given module index. |
| `POST` | `/homing/confirm` | `char`, `target` (optional, default `0`) | Confirm the currently-visible character during smart homing. |

---

## Instant discovery

Lets `https://play.flipforward.de/instant` list displays on the same network. Full design and privacy model: [docs/instant-discovery.md](docs/instant-discovery.md). Control never goes through the cloud; the list only holds LAN addresses.

Discovery mode is the `dm` preference (namespace `split-flap`): `c` = cloud (announces to play.flipforward.de), `l` = local (mDNS only). Absent = local, so existing installs send nothing new until the owner opts in.

Ways to set it: the setup page checkbox (`discovery=cloud` form field on `/wifi-setup`), `WIFISETUP` 5th field, the `DISCOVERY` command, or the status page toggle (`POST /discovery`).

| Method | Path | Form params | Description |
|--------|------|-------------|-------------|
| `GET`  | `/info` | — | Device info as JSON (STA and AP mode). `mode` is `sta` or `ap`. |
| `POST` | `/discovery` | `mode` (`cloud\|local`) | Set and persist the discovery mode. `200 OK` or `400`. |

`GET /info` example:

```json
{"proto":1,"id":"AB3XY","name":"flip forward AB3XY","fw":"a1b2c3d",
 "version":"1.0.0","flavor":"tmc2209","discovery":"cloud","mode":"sta","ip":"192.168.1.42"}
```

`version` (semver) and `flavor` are present on firmware >= 1.0.0; the app uses them to list matching releases from `https://www.flipforward.de/firmware/manifest.json`.

Cloud announce (`POST https://play.flipforward.de/api/instant/announce`) is sent only in cloud mode while connected in STA mode. Failures are ignored and never block display operation.

---

## MQTT

When a pairing code is configured, the display connects to the cloud broker:

- Broker: `mqtt.flipforward.de:8883` (TLS, certificate not verified)
- Client ID: `<displayID>`
- Credentials: username `display` / password `display`

**On connect**, publishes to `pairing/<pairingCode>`:
```json
{"clientId": "<displayID>"}
```

**Subscribes** to `displays/<displayID>` for incoming commands.

Incoming messages are parsed as JSON (`{"command": "..."}`) or treated as a raw command string if JSON parsing fails.

---

## Serial / Bus Protocol

The display chain communicates over UART using a binary framing protocol.

### Binary frame

```
[0x02] [LENGTH] [INDEX] [PAYLOAD...]
```

| Byte | Value | Description |
|------|-------|-------------|
| `0x02` | STX | Magic byte (ASCII "start of text") |
| `LENGTH` | uint8 | Payload length in bytes |
| `INDEX` | uint8 | Module index; each node increments this by 1 before forwarding |
| `PAYLOAD` | bytes | The command string |

Every node forwards the full frame on UART, incrementing `INDEX`. A node acts on the payload only if the embedded module address matches its own ID (or is `@`).

### Legacy (text) frame

Plain text lines terminated by `\n` are also accepted for backward compatibility:

```
<target>:<COMMAND>[:<args>]
```

A `DEBUG…` prefix is silently ignored. Lines received on the hardware serial port also disable WiFi for the rest of that session.

---

## Command Reference

Commands are addressed either to a specific module index or broadcast:

```
<moduleIndex>:<COMMAND>[:<args>]   # addressed
@:<COMMAND>[:<args>]               # broadcast to all
```

### Display

| Command | Args | Description |
|---------|------|-------------|
| `SHOWWORD:<word>` | word string | Display a word (each module takes its own character by index). Supports time interpolation. |
| `SHOWTIMED:<word>:<durationMs>` | word, duration in ms | Display a word with a timed motor movement. |
| `SHOWPERIODIC:<intervalMs>:<message>` | interval, message | Repeatedly refresh a message on a timer. |
| `PLAYLIST:<items>\|<refTimestamp>` | see below | Play a timed sequence of words synced to a UTC reference time. |
| `DISPLAYCHAR:<char>` | single character | Directly display a character without word indexing. |

**PLAYLIST format:** `WORD1%DURATION1%WORD2%DURATION2%...[|<unixTimestampSec>]`  
Durations are in seconds. The optional `|timestamp` anchors the playlist to wall-clock time.

**Time interpolation** in words: `%H` → hours, `%m` → minutes, `%S` → seconds. Zero-padded, in the time zone set with `TIMEZONE` (default UTC).

### LED modules

Modules with WS2812 LEDs instead of a drum (flavor `ws2812`). Each character stands for an animation; `SHOWWORD`, `SHOWPERIODIC`, `PLAYLIST` and `DISPLAYCHAR` play it. Drum modules and older firmware ignore these commands.

| Command | Args | Description |
|---------|------|-------------|
| `DEFINEMAPPING:<char>:<definition>` | one printable ASCII character (case-sensitive), see below | Sets what the character looks like. An empty definition deletes it; `A` to `Z` then return to their default. Persisted, up to 40 characters per module. An invalid definition is ignored, the old one stays. |
| `LEDCOUNT:<n>` | 1–64 (default 8) | Number of LEDs on the module. Persisted. |

**Definition:** steps separated by `;`, played in a loop.

| Step | Meaning |
|------|---------|
| `<ms>=<picture>` | Switch to the picture and hold it for `ms` (at most 3600000) |
| `<ms>~<picture>` | Fade to the picture over `ms`. The first step fades from whatever is showing. |
| `<picture>` | Stay on it forever. Last step only. |

A picture is a list of colours separated by `,`. A colour is 3 hex digits, `x<n>` puts it on `n` LEDs (1–255): `f00,000x3` is one red LED and three dark ones. The picture repeats along the strip, so `f00` alone fills it. A `!` at the end of the definition plays it once and keeps the last picture.

Examples: `500=f00;500=00f` switches between red and blue, `1000~f00;1000~000` breathes, `100=fff;400~000!` flashes once.

- `A` to `Z` have a built-in default animation. Defaults take no storage and do not count towards the 40. To keep a letter dark, define it as `000`.
- Any other character without a mapping (lower case letters, digits and a space too) turns the LEDs off.
- Showing the character that is already showing does not restart its animation, because clocks resend their word on every refresh. `DISPLAYCHAR` always starts it from the beginning.
- The whole command has to fit into 255 bytes, like every command for the chain.

`GET /mappings` (flavor `ws2812` only) returns `{"leds":8,"chars":"AB"}`, where `chars` are the stored characters without the defaults. `GET /mappings?char=A` returns the definition in use as plain text, `GET /mappings?defaults=1` the default definitions of `A` to `Z`, one per line. All cover only the module that answers; modules further down the chain cannot be read.

### Motion

| Command | Args | Description |
|---------|------|-------------|
| `HOME` | — | Start homing sequence. |
| `SMARTHOME[:<numSamples>]` | 1–5 (default 3) | Start smart homing with N samples. |
| `SMARTHOME_CHAR:<char>` | single char | Confirm current character during smart homing. |
| `STEP[:<n>]` | steps (default 4096) | Step the motor by N steps. |
| `NEXT` | — | Advance to next position during manual homing. |
| `CONFIRM` | — | Confirm position during manual homing. |
| `CONFIRMCHAR:<char>` | character | Confirm a character during manual calibration. |
| `FLAP_POINT_INCREMENT` | — | Increase flap stop offset by 5 steps. |
| `FLAP_POINT_DECREMENT` | — | Decrease flap stop offset by 5 steps. |
| `ENDLESS` | — | Start endless stepping (diagnostic). |
| `REDISPLAY` | — | Re-step and force-update the current character. |

### Configuration

| Command | Args | Description |
|---------|------|-------------|
| `SETUPFLAPS:<alphabet>` | string | Set the flap alphabet string. |
| `MAXPOWER:<0–31>` | integer | Set motor power level. |
| `MAXSPEED:<float>` | float | Set motor max speed. |
| `TIMEZONE:<rule>` | POSIX TZ rule (max 63 chars) or seconds east of UTC | Set the local time shown by `%H %m %S`, e.g. `@:TIMEZONE:STD-1DST,M3.5.0/2,M10.5.0/3` for Berlin. Summer time switches by itself. Persisted; flash is written only when it changes. Send to `@`: every module expands the tokens of a direct `SHOWWORD` itself. Firmware up to 1.1.2 stores a number and ignores it. |
| `WIFISETUP:<ESSID>%<PASSWORD>%<NONCE>%<ID>[%<MODE>]` | see below | Configure WiFi credentials. Fields delimited by `%`. Optional 5th field `MODE` = `cloud\|local`; missing leaves the discovery mode unchanged. |
| `DISCOVERY:<CLOUD\|LOCAL>` | — | Set instant-discovery mode (persisted). Cloud announces immediately; local stops announcing. |
| `PAIR:<code>` | string | Save pairing code and reboot. |
| `FIRMWAREUPDATE:<URL>[%<ESSID>%<PASSWORD>]` | see below | OTA firmware update. Fields delimited by `%`. Firmware >= 1.0.0 fills in its own stored WiFi credentials when `%` is omitted (older firmware requires them). The server may send an `x-MD5` header, which the device verifies. |
| `UPLOADLOG:<URL>[%<ESSID>%<PASSWORD>]` | see below | Upload event log to a remote URL. Credentials are optional on firmware >= 1.0.0 (stored ones are used). |

### System

| Command | Args | Description |
|---------|------|-------------|
| `BLINK` | — | Blink the built-in LED once. |
| `REBOOT` | — | Restart the ESP. |
| `RESET` | — | Wipe EEPROM config and restart. |
| `HALLDEBUGGING` | — | Toggle hall-sensor debug output. |
| `SETTIME:<unixEpoch>` | integer | Set the RTC to a Unix timestamp. |

---

## Event Log

The device maintains a persistent ring-buffer event log in LittleFS (`/sf_log.bin`).  
Capacity: 4096 entries × 64 bytes = 256 KB. Oldest entries are overwritten when full.

Use `UPLOADLOG:<URL>` (credentials optional on firmware >= 1.0.0) to POST the binary log to a server.  
Entries are streamed oldest-first as raw binary (`application/octet-stream`).

### LogEntry binary layout (64 bytes, packed)

| Offset | Size | Field | Description |
|--------|------|-------|-------------|
| 0 | 1 | `magic` | `0xAB` when committed; `0x00` = blank/unused slot |
| 1 | 1 | `event` | Event code (see table below) |
| 2 | 4 | `event_number` | Monotonically increasing across reboots |
| 6 | 4 | `timestamp` | Unix time (UTC); `0` if NTP not yet synced |
| 10 | 4 | `value` | Event-specific numeric payload (see table below) |
| 14 | 1 | `str_len` | Length of string payload; `0` = none |
| 15 | 49 | `str` | String payload (max 48 chars + null terminator) |

### Event codes

| Code | Name | `value` | `str` |
|------|------|---------|-------|
| `0x01` | `EVT_BOOT` | — | Git hash of the running firmware |
| `0x02` | `EVT_OTA_START` | Free heap (bytes) at start of upgrade | URL being downloaded |
| `0x03` | `EVT_OTA_OK` | — | — |
| `0x04` | `EVT_OTA_FAIL` | `ESPhttpUpdate` error code | Error string from `ESPhttpUpdate` |
| `0x05` | `EVT_HOMING_OK` | — | — |
| `0x07` | `EVT_ROTATION` | Cumulative lifetime rotation count | — |
| `0x08` | `EVT_WIFI_CONNECT` | — | — |
| `0x09` | `EVT_WIFI_DROP` | — | — |
| `0x0A` | `EVT_OTA_BAD_CONFIG` | — | Raw command string that failed to parse |
| `0x0B` | `EVT_OTA_WIFI_FAIL` | `wl_status_t` result code (see below) | — |
| `0x0C` | `EVT_OTA_NO_UPDATE` | — | — |

### `wl_status_t` codes (ESP8266 Arduino SDK)

| Value | Constant | Meaning |
|-------|----------|---------|
| `0` | `WL_IDLE_STATUS` | WiFi is idle |
| `1` | `WL_NO_SSID_AVAIL` | SSID not found / out of range |
| `2` | `WL_SCAN_COMPLETED` | Scan completed (not a connect result) |
| `3` | `WL_CONNECTED` | Successfully connected |
| `4` | `WL_CONNECT_FAILED` | Association failed (wrong password or AP rejected) |
| `5` | `WL_CONNECTION_LOST` | Connection lost after being established |
| `6` | `WL_DISCONNECTED` | Disconnected (was connected, now not) |
| `255` | `WL_NO_SHIELD` | WiFi hardware not found |
