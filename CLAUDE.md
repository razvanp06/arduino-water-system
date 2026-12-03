# Automatic watering system: website + Arduino

A school project. An Arduino Mega 2560 reads soil moisture and switches a relay. The relay drives an LED now and a pump later. This repo is the **website**: it shows the live state, stores everything in a **Postgres database** (the teacher requires a database) and is deployed on **Vercel**. The UI text is in **Romanian**.

## Working rules

- **Arduino sketches are typed by hand and contain no comments.** Keep sketch changes small and readable, and never put comments in `.ino` files.
- UI strings stay in Romanian. Code identifiers and code comments (outside `.ino`) are in English.
- JavaScript, not TypeScript. Next.js App Router, no CSS framework (plain CSS in `app/globals.css`).

## Architecture: how the Arduino reaches the website

The Mega has **no network**, only USB serial. A Node script, the **bridge**, runs on the PC the Arduino is plugged into and relays data both ways:

```
Sensor -> Arduino Mega --USB serial 9600--> bridge/bridge.mjs (PC) --HTTPS--> Next.js API on Vercel --> Postgres (Neon)
                       <-- "120\n" (new threshold) <-- threshold returned in the POST response <--+
```

1. The **Arduino** reads A0 every 500 ms, decides dry/wet, switches the relay on pin 7, and prints one line per reading.
2. The **bridge** reads those lines, POSTs the latest reading to `/api/readings` every 2 s, or immediately when dry/wet changes. It authenticates with `Authorization: Bearer <INGEST_KEY>`.
3. The **API** stores the reading, logs events, and returns the threshold stored in the DB. If the Arduino reports a different threshold, the bridge writes `<n>\n` to serial. It retries at most every 3 s until the Arduino reports the new value.
4. The **page** polls `GET /api/status` every 2 s.

The Arduino always decides the watering itself. The site only observes and sets the threshold, so watering keeps working with the PC, the internet or the site down.

Only one program can hold the serial port: the bridge, Serial Monitor, or an IDE upload. Stop the bridge before uploading a sketch.

## Hardware (current state)

| Part | Connection |
|---|---|
| Red water-level sensor, used as a soil sensor (S/+/−) | S → A0, + → 5V, − → GND |
| Relay module SRD-05VDC-SL-C | IN → D7, VCC → 5V, GND → GND |
| Relay power side | breadboard + rail → COM (middle terminal) → NO → 220Ω → LED → − rail |
| Elegoo MB102 power supply | Not used yet; reserved for a future 5V pump. When it is used, the Arduino's 5V must not share the same rails. |

Sensor calibration (higher = wetter): air **0**, wet soil **≈125**, half in water **240 → 300+**. Default threshold **100**: below it the soil is dry and the relay is ON.

Still unconfirmed on real hardware: whether the LED is wired on NO or NC, and whether the relay is active-HIGH or active-LOW. If it turns out active-LOW, HIGH and LOW are swapped in the sketch. The site still shows the right state because it reports "watering on", not the pin level.

Possible additions: an SSD1331 0.95" RGB OLED (SPI), added alongside the relay to show the value and "Uscat / OK"; and a 5V submersible pump powered from the MB102. With a pump, add hysteresis (two thresholds). With a single threshold the relay chatters when the value hovers around it.

## Serial protocol

The bridge accepts two line formats:

| Sketch | Line | Meaning |
|---|---|---|
| `arduino/udare_web/udare_web.ino` | `87,1,100` | value, watering (1/0), threshold the Arduino is using |
| Original sketch (`Serial.println(value)`) | `87` | value only; the server computes `watering = value < threshold`, and the threshold cannot be pushed to it |

PC → Arduino: the threshold as plain digits plus a newline (`120\n`). The sketch reads it with `Serial.parseInt()` and `Serial.setTimeout(50)`, and accepts 1..1023. The threshold lives in RAM, so the Mega resets to 100 when the port opens (DTR reset). The bridge then re-sends the DB value automatically.

## Files

```
app/
  layout.js              <html lang="ro">, metadata
  page.js                the whole dashboard (client component, polls /api/status every 2 s)
  globals.css            design tokens on :root, dark mode via prefers-color-scheme, responsive grid
  api/readings/route.js  POST: ingest from the bridge
  api/status/route.js    GET: everything the page shows
  api/settings/route.js  GET/PUT: threshold
lib/db.js                pg Pool (lazy, attachDatabasePool for Vercel Fluid), SCHEMA_SQL, auto-migration, isAuthorized()
bridge/
  bridge.mjs             serial <-> HTTP bridge, plus a --simulate mode (fake Arduino)
  package.json           separate package (serialport); NOT deployed to Vercel
  .env.example           SITE_URL, INGEST_KEY, optional SERIAL_PORT, SEND_INTERVAL_MS
arduino/udare_web/udare_web.ino   sketch that reports value,watering,threshold and accepts a threshold
.vercelignore            excludes bridge/ and arduino/
.env.example             DATABASE_URL, INGEST_KEY, ADMIN_PASSWORD
README.md                user-facing docs (Romanian)
```

## Database (Postgres)

The schema lives in `lib/db.js` (`SCHEMA_SQL`). `getDb()` runs it once per instance (`CREATE TABLE IF NOT EXISTS`), so there is no migration step. Driver: `pg` (works with Neon and with a local Postgres). The connection string comes from `DATABASE_URL`, falling back to `POSTGRES_URL`.

| Table | Columns | Notes |
|---|---|---|
| `settings` | `id` (always 1), `dry_threshold` INT 1..1023 default 100, `updated_at` | Single row: the desired threshold |
| `readings` | `id`, `value` INT 0..1023, `threshold` INT (what the Arduino used), `watering` BOOL, `created_at` | Index on `created_at DESC`. Rows older than 30 days are pruned on ~1% of inserts |
| `events` | `id`, `kind`, `detail` (Romanian text), `created_at` | `kind` ∈ `arduino_online` (first reading or >30 s gap), `watering_on`, `watering_off`, `threshold_changed` |

## API

| Method | Route | Auth | Body / params | Returns |
|---|---|---|---|---|
| POST | `/api/readings` | `Bearer INGEST_KEY` | `{ value, watering?, threshold? }` | `{ ok, threshold }` (the desired threshold from the DB) |
| GET | `/api/status` | none | `?range=10m\|1h\|24h\|7d` | see below |
| GET | `/api/settings` | none | — | `{ threshold, updatedAt }` |
| PUT | `/api/settings` | `Bearer ADMIN_PASSWORD` | `{ threshold }` 1..1023 | `{ ok, threshold }` and logs a `threshold_changed` event |

`/api/status` response:
- `threshold`, `thresholdUpdatedAt`
- `online`: last reading less than 10 s old
- `latest { value, threshold, watering, at, ageSeconds }`
- `thresholdSynced`: the Arduino's reported threshold equals the DB threshold
- `stats24h { count, min, max, avg, dry_percent, watering_starts, total_readings }`
- `history[] { t, value, threshold, watering }`: buckets via `date_bin` (10m→5 s, 1h→30 s, 24h→10 min, 7d→1 h)
- `events[]`: last 25

All routes use `dynamic = 'force-dynamic'` and the default Node.js runtime.

## The dashboard (`app/page.js`)

- **Header badge:** Arduino conectat / Deconectat · acum X.
- **Starea solului** (hero): "Solul e uscat — trebuie udat" (orange) or "Solul e umed — nu trebuie udat" (green), a sentence explaining value vs threshold and relay/LED state, and a gauge with a threshold marker. The scale is adaptive, at least 400.
- **Valoare senzor:** big number /1023, plus the calibration table.
- **Tiles:** Prag uscat (with sync status), Releu / LED PORNIT/OPRIT, Ultima citire, Citiri salvate.
- **Istoric umiditate:** hand-made SVG chart with range tabs. Blue line for the value, dashed orange line for the threshold, shaded bands where the relay was on. The line breaks at gaps longer than 3 buckets.
- **Statistici · ultimele 24 h:** average, min, max, number of readings, % of time dry, watering starts.
- **Jurnal evenimente:** table of events with colored pills.
- **Schimbă pragul:** form with the new threshold and the admin password. The password is remembered in localStorage (`udare-admin`).
- **Legături:** wiring table.

## Environment variables

| Where | Variable | Purpose |
|---|---|---|
| Vercel / `.env.local` | `DATABASE_URL` | Postgres; set automatically by the Neon Marketplace integration |
| Vercel / `.env.local` | `INGEST_KEY` | Shared secret with the bridge |
| Vercel / `.env.local` | `ADMIN_PASSWORD` | Required to change the threshold from the site |
| `bridge/.env` | `SITE_URL`, `INGEST_KEY`, `SERIAL_PORT` (optional, auto-detected: vendor 2341 / ttyACM / ttyUSB / usbmodem), `SEND_INTERVAL_MS` (default 2000) | |

`.env`, `.env*.local` and `bridge/.env` are gitignored.

## Running

```bash
# local database
docker run -d --name udare-pg -e POSTGRES_PASSWORD=pg -p 55432:5432 -v udare-pg-data:/var/lib/postgresql/data postgres:17
# .env.local: DATABASE_URL=postgres://postgres:pg@localhost:55432/postgres, INGEST_KEY, ADMIN_PASSWORD
npm install && npm run dev            # http://localhost:3000

cd bridge && npm install
npm start                             # real Arduino
npm run simulate                      # fake Arduino: soil dries slowly, rises fast while "watering"
```

Note: npm 11 blocks serialport's install script. That's fine, because `@serialport/bindings-cpp` ships prebuilt binaries.

## Deploying to Vercel

1. Push to GitHub and import the repo in Vercel (Next.js is auto-detected).
2. Storage → Neon Postgres → Connect (sets `DATABASE_URL`).
3. Add `INGEST_KEY` and `ADMIN_PASSWORD`, then redeploy.
4. On the PC, point `bridge/.env` `SITE_URL` at the Vercel URL, set the same `INGEST_KEY`, and run `npm start`.

## Verified so far

- `next build` passes.
- End-to-end with the simulator against a local Postgres 17: ingest, status, threshold change from the site → bridge → simulated Arduino → reported back as synced, and 401 for a wrong key or password.
- **Not yet tested with the real Arduino.**
