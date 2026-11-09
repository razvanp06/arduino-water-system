// Bridge: Arduino (USB serial) <-> website (API + database).
//
// The Arduino Mega has no network connection, so this script runs on the computer
// the Arduino is plugged into. It reads every line the sketch prints, uploads it to
// the website, and sends the threshold saved on the website back to the Arduino.
//
// Accepted serial line formats:
//   "value,watering,threshold"   e.g. "87,1,100"   (sketch arduino/udare_web)
//   "value"                      e.g. "87"         (the original sketch, still works)
//
// Usage:
//   npm start                    real Arduino (port auto-detected)
//   npm run simulate             fake Arduino, for testing without hardware
//
// Settings (in bridge/.env or as environment variables):
//   SITE_URL=https://your-project.vercel.app
//   INGEST_KEY=the same value as INGEST_KEY on Vercel
//   SERIAL_PORT=/dev/ttyACM0     optional, auto-detected if missing (Windows: COM3, ...)
//   SEND_INTERVAL_MS=2000        optional, how often to upload (changes are sent immediately)

const SITE_URL = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
const INGEST_KEY = process.env.INGEST_KEY || '';
const SEND_INTERVAL_MS = Number(process.env.SEND_INTERVAL_MS || 2000);
const SIMULATE = process.argv.includes('--simulate');
const BAUD = 9600;

if (!INGEST_KEY) {
  console.error('INGEST_KEY lipsește. Pune-l în bridge/.env (aceeași valoare ca pe Vercel).');
  process.exit(1);
}

let device = null;
let latest = null;
let desiredThreshold = null;
let lastSentAt = 0;
let lastSentWatering = null;
let lastThresholdWriteAt = 0;
let inFlight = false;

function log(...args) {
  console.log(new Date().toLocaleTimeString('ro-RO'), ...args);
}

function onLine(raw) {
  const line = raw.trim();
  const parts = line.split(',').map((s) => s.trim());
  if (!/^\d+$/.test(parts[0])) {
    if (line) log('ignorat:', JSON.stringify(line));
    return;
  }

  const reading = { value: Number(parts[0]) };
  if (parts.length >= 3 && /^[01]$/.test(parts[1]) && /^\d+$/.test(parts[2])) {
    reading.watering = parts[1] === '1';
    reading.threshold = Number(parts[2]);
  }
  latest = reading;

  const watering = reading.watering ?? (desiredThreshold != null ? reading.value < desiredThreshold : null);
  log(
    `valoare=${reading.value}`,
    reading.threshold != null ? `prag=${reading.threshold}` : '',
    watering == null ? '' : watering ? 'USCAT -> releu PORNIT' : 'umed -> releu oprit'
  );

  syncThreshold();

  const changed = watering != null && watering !== lastSentWatering;
  if (changed || Date.now() - lastSentAt >= SEND_INTERVAL_MS) {
    upload(watering);
  }
}

async function upload(watering) {
  if (inFlight || !latest) return;
  inFlight = true;
  const reading = latest;
  try {
    const res = await fetch(`${SITE_URL}/api/readings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${INGEST_KEY}` },
      body: JSON.stringify(reading),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${body.error || res.statusText}`);
    lastSentAt = Date.now();
    lastSentWatering = watering;
    if (desiredThreshold !== body.threshold) {
      log(`pragul de pe site: ${body.threshold}`);
      desiredThreshold = body.threshold;
    }
    syncThreshold();
  } catch (err) {
    log('eroare la trimitere:', err.message);
  } finally {
    inFlight = false;
  }
}

function syncThreshold() {
  if (!device || !latest || latest.threshold == null || desiredThreshold == null) return;
  if (latest.threshold === desiredThreshold) return;
  if (Date.now() - lastThresholdWriteAt < 3000) return;
  lastThresholdWriteAt = Date.now();
  log(`trimit pragul ${desiredThreshold} la Arduino (are ${latest.threshold})`);
  device.write(`${desiredThreshold}\n`);
}

async function findPort() {
  if (process.env.SERIAL_PORT) return process.env.SERIAL_PORT;
  const { SerialPort } = await import('serialport');
  const ports = await SerialPort.list();
  const arduino =
    ports.find((p) => p.vendorId?.toLowerCase() === '2341' || /arduino/i.test(p.manufacturer || '')) ||
    ports.find((p) => /ttyACM|ttyUSB|usbmodem|usbserial/i.test(p.path));
  if (arduino) return arduino.path;
  if (ports.length === 1) return ports[0].path;
  throw new Error(
    'Nu găsesc Arduino-ul. Porturi disponibile: ' +
      (ports.map((p) => p.path).join(', ') || 'niciunul') +
      '. Setează SERIAL_PORT în bridge/.env.'
  );
}

async function connectSerial() {
  try {
    const { SerialPort, ReadlineParser } = await import('serialport');
    const path = await findPort();
    const port = new SerialPort({ path, baudRate: BAUD });
    const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));
    port.on('open', () => {
      log(`conectat la ${path} (${BAUD} baud). Serial Monitor din Arduino IDE trebuie să fie închis.`);
      device = port;
    });
    parser.on('data', onLine);
    port.on('close', () => {
      log('portul s-a închis, reîncerc în 3 s');
      device = null;
      setTimeout(connectSerial, 3000);
    });
    port.on('error', (err) => {
      log('eroare port:', err.message);
      if (!port.isOpen) {
        device = null;
        setTimeout(connectSerial, 3000);
      }
    });
  } catch (err) {
    log(err.message, '- reîncerc în 3 s');
    setTimeout(connectSerial, 3000);
  }
}

// Behaves like the real sketch: reads the threshold from "serial", prints "value,watering,threshold"
// every 500 ms. The soil slowly dries; while the relay is on the value rises fast.
function startSimulator() {
  let moisture = 130;
  let threshold = 100;
  device = {
    write(text) {
      const n = parseInt(text, 10);
      if (n > 0 && n < 1024) threshold = n;
    },
  };
  log('SIMULARE: nu se folosește Arduino-ul real');
  setInterval(() => {
    const value = Math.max(0, Math.min(1023, Math.round(moisture + (Math.random() - 0.5) * 3)));
    const watering = value < threshold;
    moisture += watering ? 6 : -0.4;
    onLine(`${value},${watering ? 1 : 0},${threshold}`);
  }, 500);
}

log(`site: ${SITE_URL}`);
if (SIMULATE) startSimulator();
else connectSerial();
