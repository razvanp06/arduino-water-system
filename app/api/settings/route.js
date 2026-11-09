import { getDb, isAuthorized } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const db = await getDb();
  const { rows: [s] } = await db.query('SELECT dry_threshold, updated_at FROM settings WHERE id = 1');
  return Response.json({ threshold: s.dry_threshold, updatedAt: s.updated_at });
}

// Change the dry threshold from the website. Requires ADMIN_PASSWORD.
// The bridge picks up the new value on its next upload and sends it to the Arduino.
export async function PUT(request) {
  if (!isAuthorized(request, 'ADMIN_PASSWORD')) {
    return Response.json({ error: 'Wrong password' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const threshold = Number(body.threshold);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 1023) {
    return Response.json({ error: 'The threshold must be a whole number between 1 and 1023' }, { status: 400 });
  }

  const db = await getDb();
  const { rows: [old] } = await db.query('SELECT dry_threshold FROM settings WHERE id = 1');
  await db.query('UPDATE settings SET dry_threshold = $1, updated_at = now() WHERE id = 1', [threshold]);
  if (old.dry_threshold !== threshold) {
    await db.query('INSERT INTO events (kind, detail) VALUES ($1, $2)', [
      'threshold_changed',
      `Threshold changed from the site: ${old.dry_threshold} → ${threshold}`,
    ]);
  }

  return Response.json({ ok: true, threshold });
}
