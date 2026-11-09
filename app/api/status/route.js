import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

const ONLINE_SECONDS = 10;

const RANGES = {
  '10m': { span: '10 minutes', bucket: '5 seconds' },
  '1h': { span: '1 hour', bucket: '30 seconds' },
  '24h': { span: '24 hours', bucket: '10 minutes' },
  '7d': { span: '7 days', bucket: '1 hour' },
};

export async function GET(request) {
  const rangeKey = new URL(request.url).searchParams.get('range');
  const range = RANGES[rangeKey] || RANGES['10m'];

  const db = await getDb();

  const [settings, latest, stats, history, events] = await Promise.all([
    db.query('SELECT dry_threshold, updated_at FROM settings WHERE id = 1'),
    db.query(
      `SELECT value, threshold, watering, created_at,
              EXTRACT(EPOCH FROM now() - created_at)::float AS age
         FROM readings ORDER BY created_at DESC LIMIT 1`
    ),
    db.query(
      `SELECT count(*)::int                              AS count,
              min(value)                                 AS min,
              max(value)                                 AS max,
              round(avg(value))::int                     AS avg,
              round(100.0 * avg(watering::int), 1)::float AS dry_percent,
              (SELECT count(*)::int FROM events
                WHERE kind = 'watering_on' AND created_at > now() - interval '24 hours') AS watering_starts,
              (SELECT count(*)::int FROM readings)      AS total_readings
         FROM readings
        WHERE created_at > now() - interval '24 hours'`
    ),
    db.query(
      `SELECT date_bin($2::interval, created_at, TIMESTAMPTZ 'epoch') AS t,
              round(avg(value))::int  AS value,
              max(threshold)          AS threshold,
              bool_or(watering)       AS watering
         FROM readings
        WHERE created_at > now() - $1::interval
        GROUP BY 1 ORDER BY 1`,
      [range.span, range.bucket]
    ),
    db.query('SELECT kind, detail, created_at FROM events ORDER BY created_at DESC LIMIT 25'),
  ]);

  const s = settings.rows[0];
  const l = latest.rows[0] || null;

  return Response.json(
    {
      serverTime: new Date().toISOString(),
      threshold: s.dry_threshold,
      thresholdUpdatedAt: s.updated_at,
      online: !!l && l.age < ONLINE_SECONDS,
      latest: l && {
        value: l.value,
        threshold: l.threshold,
        watering: l.watering,
        at: l.created_at,
        ageSeconds: l.age,
      },
      thresholdSynced: !!l && l.threshold === s.dry_threshold,
      stats24h: stats.rows[0],
      range: rangeKey in RANGES ? rangeKey : '10m',
      history: history.rows,
      events: events.rows,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
