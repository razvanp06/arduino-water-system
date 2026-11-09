import { getDb, isAuthorized } from '@/lib/db';

export const dynamic = 'force-dynamic';

const OFFLINE_GAP_SECONDS = 30;
const KEEP_DAYS = 30;

// Called by the bridge (bridge/bridge.mjs) running on the PC the Arduino is plugged into.
// Body: { value: 0..1023, watering?: boolean, threshold?: number }
// Returns the threshold saved on the site, so the bridge can push it to the Arduino.
export async function POST(request) {
  if (!isAuthorized(request, 'INGEST_KEY')) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const value = Number(body.value);
  if (!Number.isInteger(value) || value < 0 || value > 1023) {
    return Response.json({ error: 'value must be an integer 0..1023' }, { status: 400 });
  }

  const db = await getDb();
  const { rows: [settings] } = await db.query('SELECT dry_threshold FROM settings WHERE id = 1');
  const desired = settings.dry_threshold;

  const reported = Number(body.threshold);
  const threshold = Number.isInteger(reported) && reported > 0 ? reported : desired;
  const watering = typeof body.watering === 'boolean' ? body.watering : value < threshold;

  const { rows: [prev] } = await db.query(
    `SELECT watering, EXTRACT(EPOCH FROM now() - created_at) AS age
       FROM readings ORDER BY created_at DESC LIMIT 1`
  );

  const events = [];
  if (!prev || Number(prev.age) > OFFLINE_GAP_SECONDS) {
    events.push(['arduino_online', `Prima citire: ${value}`]);
  }
  if (!prev || prev.watering !== watering) {
    events.push(watering
      ? ['watering_on', `Sol uscat (${value} < ${threshold}), releu pornit`]
      : ['watering_off', `Sol umed (${value} ≥ ${threshold}), releu oprit`]);
  }

  await db.query(
    'INSERT INTO readings (value, threshold, watering) VALUES ($1, $2, $3)',
    [value, threshold, watering]
  );
  for (const [kind, detail] of events) {
    await db.query('INSERT INTO events (kind, detail) VALUES ($1, $2)', [kind, detail]);
  }

  if (Math.random() < 0.01) {
    await db.query(`DELETE FROM readings WHERE created_at < now() - interval '${KEEP_DAYS} days'`);
  }

  return Response.json({ ok: true, threshold: desired });
}
