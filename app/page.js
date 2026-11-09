'use client';

import { useEffect, useRef, useState } from 'react';

const POLL_MS = 2000;

const RANGES = [
  { key: '10m', label: '10 min', span: 600, bucket: 5 },
  { key: '1h', label: '1 oră', span: 3600, bucket: 30 },
  { key: '24h', label: '24 ore', span: 86400, bucket: 600 },
  { key: '7d', label: '7 zile', span: 604800, bucket: 3600 },
];

const EVENT_LABELS = {
  watering_on: 'Udare pornită',
  watering_off: 'Udare oprită',
  threshold_changed: 'Prag modificat',
  arduino_online: 'Arduino conectat',
};

const CALIBRATION = [
  ['Senzor în aer', '0'],
  ['Sol umed', '≈ 125'],
  ['Pe jumătate în apă', '240 → 300+'],
];

const WIRING = [
  ['Senzor S', 'A0'],
  ['Senzor + / −', '5V / GND'],
  ['Releu IN (S)', 'Pin digital 7'],
  ['Releu VCC / GND', '5V / GND'],
  ['Releu COM (borna din mijloc)', 'Șina + (5V)'],
  ['Releu NO', 'Rezistor 220Ω → LED → șina −'],
];

function fmtTime(iso, withDate = false) {
  const d = new Date(iso);
  return d.toLocaleString('ro-RO', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    ...(withDate ? { day: '2-digit', month: '2-digit' } : {}),
  });
}

function fmtAgo(seconds) {
  if (seconds == null) return '—';
  if (seconds < 5) return 'chiar acum';
  if (seconds < 60) return `acum ${Math.round(seconds)} s`;
  if (seconds < 3600) return `acum ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `acum ${Math.round(seconds / 3600)} h`;
  return `acum ${Math.round(seconds / 86400)} zile`;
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
      <header className="top">
        <div>
          <h1>Sistem automat de udare</h1>
          <p>Arduino Mega 2560 · senzor pe A0 · releu pe pinul 7 · actuator: LED (viitor: pompă)</p>
        </div>
        <span className="badge" title={latest ? `Ultima citire: ${fmtTime(latest.at, true)}` : ''}>
          <span className={`dot ${online ? 'on' : ''}`} />
          {online ? 'Arduino conectat' : latest ? `Deconectat · ${fmtAgo(latest.ageSeconds)}` : 'Așteaptă date'}
        </span>
      </header>

      {error && (
        <div className="banner">
          <strong>Nu pot citi datele de pe server.</strong> Verifică dacă baza de date (Neon) e conectată și
          variabila <code>DATABASE_URL</code> e setată.
          <div className="hint" style={{ marginTop: 6 }}>{error.slice(0, 200)}</div>
        </div>
      )}

      <section className="hero">
        <div className={`status ${state}`}>
          <div className="label">Starea solului</div>
          <div className="verdict">
            {state === 'dry' && 'Solul e uscat — trebuie udat'}
            {state === 'wet' && 'Solul e umed — nu trebuie udat'}
            {state === 'unknown' && 'Nicio citire încă'}
          </div>
          <div className="sub">
            {latest
              ? latest.watering
                ? `Valoarea ${latest.value} e sub pragul de ${latest.threshold}, deci releul e pornit și LED-ul e aprins.`
                : `Valoarea ${latest.value} nu e sub pragul de ${latest.threshold}, deci releul e oprit și LED-ul e stins.`
              : 'Pornește bridge-ul pe calculatorul la care e conectat Arduino-ul.'}
            {latest && !online && ' (ultima stare cunoscută)'}
          </div>
          <div style={{ marginTop: 'auto', paddingTop: 22 }}>
            <div className="gauge" aria-label="Valoare senzor față de prag">
              <div
                className="fill"
                style={{
                  width: `${Math.min(100, ((latest?.value ?? 0) / max) * 100)}%`,
                  background: state === 'dry' ? 'var(--dry)' : 'var(--wet)',
                }}
              />
              <div className="marker" style={{ left: `${(threshold / max) * 100}%` }}>
                <span>prag {threshold}</span>
              </div>
            </div>
            <div className="gauge-legend"><span>0 · uscat</span><span>{max} · ud</span></div>
          </div>
        </div>

        <div className="card">
          <h2>Valoare senzor</h2>
          <div className="big-value">
            {latest ? latest.value : '—'}
            <small>/ 1023</small>
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            La acest senzor, valoare mai mare înseamnă mai ud. Sub {threshold} solul e considerat uscat.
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
          <div className="k">Prag uscat</div>
          <div className="v">{threshold}</div>
          <div className="n">
            {!latest ? 'salvat în baza de date'
              : data.thresholdSynced ? 'Arduino folosește acest prag'
              : online ? `Arduino are încă ${latest.threshold}, se trimite…`
              : `Arduino avea ${latest.threshold}`}
          </div>
        </div>
        <div className="card tile">
          <div className="k">Releu / LED</div>
          <div className={`v ${latest?.watering ? 'on-text' : 'off-text'}`}>
            {latest ? (latest.watering ? 'PORNIT' : 'OPRIT') : '—'}
          </div>
          <div className="n">{latest?.watering ? 'udare în curs' : 'în repaus'}</div>
        </div>
        <div className="card tile">
          <div className="k">Ultima citire</div>
          <div className="v">{latest ? fmtTime(latest.at) : '—'}</div>
          <div className="n">{latest ? fmtAgo(latest.ageSeconds) : 'nicio citire'}</div>
        </div>
        <div className="card tile">
          <div className="k">Citiri salvate</div>
          <div className="v">{data?.stats24h?.total_readings?.toLocaleString('ro-RO') ?? '—'}</div>
          <div className="n">în baza de date (ultimele 30 zile)</div>
        </div>
      </section>

      <section className="grid-2">
        <div className="card chart">
          <div className="card-head">
            <h2>Istoric umiditate</h2>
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
            <span><i style={{ background: 'var(--water)' }} />valoare senzor</span>
            <span><i style={{ background: 'var(--dry)' }} />prag de uscat</span>
            <span><i style={{ background: 'var(--dry)', opacity: 0.3, height: 10 }} />releu pornit (udare)</span>
          </div>
        </div>

        <div className="card">
          <h2>Statistici · ultimele 24 h</h2>
          <Stats s={data?.stats24h} />
        </div>
      </section>

      <section className="grid-2">
        <div className="card">
          <h2>Jurnal evenimente</h2>
          <div className="scroll">
            {data?.events?.length ? (
              <table>
                <thead><tr><th>Ora</th><th>Eveniment</th><th>Detalii</th></tr></thead>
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
              <div className="empty">Niciun eveniment încă.</div>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <ThresholdForm current={threshold} onSaved={load} />
          <div className="card">
            <h2>Legături</h2>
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
        Datele vin de la Arduino prin USB → bridge pe calculator → API → baza de date Postgres. Pagina se
        actualizează la fiecare {POLL_MS / 1000} secunde.
      </footer>
    </main>
  );
}

function Stats({ s }) {
  const items = [
    ['Medie', s?.avg],
    ['Minim', s?.min],
    ['Maxim', s?.max],
    ['Citiri', s?.count?.toLocaleString('ro-RO')],
    ['Timp cu sol uscat', s?.dry_percent != null ? `${s.dry_percent}%` : null],
    ['Udări pornite', s?.watering_starts],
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
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Grafic valori senzor">
      {yTicks.map((v) => (
        <g key={v}>
          <line className="gridline" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text className="axis" x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text>
        </g>
      ))}
      {xTicks.map((t, i) => (
        <text key={i} className="axis" x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>
          {new Date(t).toLocaleString('ro-RO', longRange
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
          Nicio citire în acest interval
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
      if (!res.ok) throw new Error(body.error || 'Eroare');
      try { localStorage.setItem('udare-admin', password); } catch {}
      setMsg({ ok: true, text: `Salvat. Pragul nou (${body.threshold}) ajunge la Arduino în câteva secunde.` });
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
      <h2>Schimbă pragul</h2>
      <form className="thr" onSubmit={submit}>
        <label>
          Prag nou (acum {current})
          <input type="number" min="1" max="1023" required value={value}
                 onChange={(e) => setValue(e.target.value)} placeholder={String(current)} />
        </label>
        <label>
          Parolă admin
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button disabled={busy}>{busy ? 'Se salvează…' : 'Salvează pragul'}</button>
        {msg && <div className={`msg ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
        <p className="hint">Pragul se salvează în baza de date, iar bridge-ul îl trimite prin USB la Arduino.</p>
      </form>
    </div>
  );
}
