'use client';

import { useEffect, useRef, useState } from 'react';

const POLL_MS = 2000;

const RANGES = [
  { key: '10m', label: '10 min', span: 600, bucket: 5 },
  { key: '1h', label: '1 hour', span: 3600, bucket: 30 },
  { key: '24h', label: '24 hours', span: 86400, bucket: 600 },
  { key: '7d', label: '7 days', span: 604800, bucket: 3600 },
];

const EVENT_LABELS = {
  watering_on: 'Watering on',
  watering_off: 'Watering off',
  threshold_changed: 'Threshold changed',
  arduino_online: 'Arduino connected',
};

const CALIBRATION = [
  ['Sensor in air', '0'],
  ['Wet soil', '≈ 125'],
  ['Half in water', '240 → 300+'],
];

const WIRING = [
  ['Sensor S', 'A0'],
  ['Sensor + / −', '5V / GND'],
  ['Relay IN (S)', 'Digital pin 7'],
  ['Relay VCC / GND', '5V / GND'],
  ['Relay COM (middle terminal)', '+ rail (5V)'],
  ['Relay NO', '220Ω resistor → LED → − rail'],
];

function fmtTime(iso, withDate = false) {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    ...(withDate ? { day: '2-digit', month: '2-digit' } : {}),
  });
}

function fmtAgo(seconds) {
  if (seconds == null) return '—';
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${Math.round(seconds)} s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

function scaleMax(values) {
  const m = Math.max(400, ...values.filter((v) => Number.isFinite(v)).map((v) => v * 1.15));
  return Math.min(1023, Math.ceil(m / 50) * 50);
}

export default function Dashboard() {
  const [range, setRange] = useState('10m');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  async function load() {
    try {
      const res = await fetch(`/api/status?range=${rangeRef.current}`, { cache: 'no-store' });
      if (!res.ok) throw new Error((await res.text()) || res.statusText);
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(String(e.message || e));
    }
  }

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [range]);

  const latest = data?.latest;
  const online = !!data?.online;
  const threshold = data?.threshold ?? 100;
  const max = scaleMax([latest?.value, threshold, ...(data?.history || []).map((h) => h.value)]);

  let state = 'unknown';
  if (latest) state = latest.watering ? 'dry' : 'wet';

  return (
    <main className="wrap">
      <div className="notice">
        Edit the link and go to <a href="/presentation">/presentation</a> for the PDF presentation, or{' '}
        <a href="/code">/code</a> to check out the code uploaded to the MEGA Board
      </div>

      <header className="top">
        <div>
          <h1>Automatic Watering System</h1>
          <p>Arduino Mega 2560 · sensor on A0 · relay on pin 7 · actuator: LED (later: pump)</p>
        </div>
        <span className="badge" title={latest ? `Last reading: ${fmtTime(latest.at, true)}` : ''}>
          <span className={`dot ${online ? 'on' : ''}`} />
          {online ? 'Arduino connected' : latest ? `Disconnected · ${fmtAgo(latest.ageSeconds)}` : 'Waiting for data'}
        </span>
      </header>

      {error && (
        <div className="banner">
          <strong>Can't read data from the server.</strong> Check that the database (Neon) is connected and
          the <code>DATABASE_URL</code> variable is set.
          <div className="hint" style={{ marginTop: 6 }}>{error.slice(0, 200)}</div>
        </div>
      )}

      <section className="hero">
        <div className={`status ${state}`}>
          <div className="label">Soil status</div>
          <div className="verdict">
            {state === 'dry' && 'The soil is dry — needs watering'}
            {state === 'wet' && 'The soil is moist — no watering needed'}
            {state === 'unknown' && 'No readings yet'}
          </div>
          <div className="sub">
            {latest
              ? latest.watering
                ? `The value ${latest.value} is below the threshold of ${latest.threshold}, so the relay is on and the LED is lit.`
                : `The value ${latest.value} is not below the threshold of ${latest.threshold}, so the relay is off and the LED is off.`
              : 'Start the bridge on the computer the Arduino is plugged into.'}
            {latest && !online && ' (last known state)'}
          </div>
          <div style={{ marginTop: 'auto', paddingTop: 22 }}>
            <div className="gauge" aria-label="Sensor value vs threshold">
              <div
                className="fill"
                style={{
                  width: `${Math.min(100, ((latest?.value ?? 0) / max) * 100)}%`,
                  background: state === 'dry' ? 'var(--dry)' : 'var(--wet)',
                }}
              />
              <div className="marker" style={{ left: `${(threshold / max) * 100}%` }}>
                <span>threshold {threshold}</span>
              </div>
            </div>
            <div className="gauge-legend"><span>0 · dry</span><span>{max} · wet</span></div>
          </div>
        </div>

        <div className="card">
          <h2>Sensor value</h2>
          <div className="big-value">
            {latest ? latest.value : '—'}
            <small>/ 1023</small>
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            For this sensor, a higher value means wetter. Below {threshold} the soil is considered dry.
          </p>
          <table style={{ marginTop: 10 }}>
            <tbody>
              {CALIBRATION.map(([k, v]) => (
                <tr key={k}><td>{k}</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{v}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="tiles">
        <div className="card tile">
          <div className="k">Dry threshold</div>
          <div className="v">{threshold}</div>
          <div className="n">
            {!latest ? 'saved in the database'
              : data.thresholdSynced ? 'Arduino is using this threshold'
              : online ? `Arduino still has ${latest.threshold}, sending…`
              : `Arduino had ${latest.threshold}`}
          </div>
        </div>
        <div className="card tile">
          <div className="k">Relay / LED</div>
          <div className={`v ${latest?.watering ? 'on-text' : 'off-text'}`}>
            {latest ? (latest.watering ? 'ON' : 'OFF') : '—'}
          </div>
          <div className="n">{latest?.watering ? 'watering' : 'idle'}</div>
        </div>
        <div className="card tile">
          <div className="k">Last reading</div>
          <div className="v">{latest ? fmtTime(latest.at) : '—'}</div>
          <div className="n">{latest ? fmtAgo(latest.ageSeconds) : 'no readings'}</div>
        </div>
        <div className="card tile">
          <div className="k">Saved readings</div>
          <div className="v">{data?.stats24h?.total_readings?.toLocaleString('en-GB') ?? '—'}</div>
          <div className="n">in the database (last 30 days)</div>
        </div>
      </section>

      <section className="grid-2">
        <div className="card chart">
          <div className="card-head">
            <h2>Moisture history</h2>
            <div className="tabs" role="tablist">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  role="tab"
                  aria-selected={range === r.key}
                  className={range === r.key ? 'active' : ''}
                  onClick={() => setRange(r.key)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <Chart
            history={data?.range === range ? data.history : []}
            range={RANGES.find((r) => r.key === range)}
            serverTime={data?.serverTime}
            threshold={threshold}
            max={max}
          />
          <div className="legend">
            <span><i style={{ background: 'var(--water)' }} />sensor value</span>
            <span><i style={{ background: 'var(--dry)' }} />dry threshold</span>
            <span><i style={{ background: 'var(--dry)', opacity: 0.3, height: 10 }} />relay on (watering)</span>
          </div>
        </div>

        <div className="card">
          <h2>Statistics · last 24 h</h2>
          <Stats s={data?.stats24h} />
        </div>
      </section>

      <section className="grid-2">
        <div className="card">
          <h2>Event log</h2>
          <div className="scroll">
            {data?.events?.length ? (
              <table>
                <thead><tr><th>Time</th><th>Event</th><th>Details</th></tr></thead>
                <tbody>
                  {data.events.map((e, i) => (
                    <tr key={i}>
                      <td className="time">{fmtTime(e.created_at, true)}</td>
                      <td><span className={`pill ${e.kind}`}>{EVENT_LABELS[e.kind] || e.kind}</span></td>
                      <td>{e.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="empty">No events yet.</div>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <ThresholdForm current={threshold} onSaved={load} />
          <div className="card">
            <h2>Wiring</h2>
            <table>
              <tbody>
                {WIRING.map(([k, v]) => (
                  <tr key={k}><td>{k}</td><td style={{ fontWeight: 600 }}>{v}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <footer>
        Data flows from the Arduino over USB → bridge on the computer → API → Postgres database. The page
        refreshes every {POLL_MS / 1000} seconds.
      </footer>
    </main>
  );
}

function Stats({ s }) {
  const items = [
    ['Average', s?.avg],
    ['Minimum', s?.min],
    ['Maximum', s?.max],
    ['Readings', s?.count?.toLocaleString('en-GB')],
    ['Time with dry soil', s?.dry_percent != null ? `${s.dry_percent}%` : null],
    ['Watering starts', s?.watering_starts],
  ];
  return (
    <div className="stats">
      {items.map(([k, v]) => (
        <div key={k}>
          <div className="k">{k}</div>
          <div className="v">{v ?? '—'}</div>
        </div>
      ))}
    </div>
  );
}

function Chart({ history, range, serverTime, threshold, max }) {
  const W = 720, H = 260, L = 40, R = 10, T = 10, B = 26;
  const iw = W - L - R, ih = H - T - B;
  const end = serverTime ? new Date(serverTime).getTime() : Date.now();
  const start = end - range.span * 1000;
  const x = (t) => L + ((t - start) / (end - start)) * iw;
  const y = (v) => T + ih - (v / max) * ih;
  const bw = Math.max(1, (range.bucket * 1000 / (end - start)) * iw);

  const pts = history.map((h) => ({ t: new Date(h.t).getTime(), v: h.value, w: h.watering }));

  let d = '';
  for (let i = 0; i < pts.length; i++) {
    const gap = i > 0 && pts[i].t - pts[i - 1].t > range.bucket * 1000 * 3;
    d += `${i === 0 || gap ? 'M' : 'L'}${x(pts[i].t).toFixed(1)},${y(pts[i].v).toFixed(1)} `;
  }

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => start + (end - start) * f);
  const longRange = range.span > 86400 / 2;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sensor values chart">
      {yTicks.map((v) => (
        <g key={v}>
          <line className="gridline" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text className="axis" x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text>
        </g>
      ))}
      {xTicks.map((t, i) => (
        <text key={i} className="axis" x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>
          {new Date(t).toLocaleString('en-GB', longRange
            ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
            : { hour: '2-digit', minute: '2-digit' })}
        </text>
      ))}
      {pts.filter((p) => p.w).map((p) => (
        <rect key={p.t} className="band" x={x(p.t)} y={T} width={bw} height={ih} />
      ))}
      <line className="thr" x1={L} x2={W - R} y1={y(threshold)} y2={y(threshold)} />
      {d && <path className="line" d={d} />}
      {pts.length === 0 && (
        <text className="axis" x={L + iw / 2} y={T + ih / 2} textAnchor="middle" style={{ fontSize: 14 }}>
          No readings in this range
        </text>
      )}
    </svg>
  );
}

function ThresholdForm({ current, onSaved }) {
  const [value, setValue] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try { setPassword(localStorage.getItem('udare-admin') || ''); } catch {}
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${password}` },
        body: JSON.stringify({ threshold: Number(value) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Error');
      try { localStorage.setItem('udare-admin', password); } catch {}
      setMsg({ ok: true, text: `Saved. The new threshold (${body.threshold}) will reach the Arduino in a few seconds.` });
      setValue('');
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Change threshold</h2>
      <form className="thr" onSubmit={submit}>
        <label>
          New threshold (now {current})
          <input type="number" min="1" max="1023" required value={value}
                 onChange={(e) => setValue(e.target.value)} placeholder={String(current)} />
        </label>
        <label>
          Admin password
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button disabled={busy}>{busy ? 'Saving…' : 'Save threshold'}</button>
        {msg && <div className={`msg ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
        <p className="hint">The threshold is saved in the database, and the bridge sends it to the Arduino over USB.</p>
      </form>
    </div>
  );
}
