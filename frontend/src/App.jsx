import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Database, FileText, House, LogOut, Menu, Moon, Shield, Sun, Upload } from 'lucide-react';
import { apiFetch, prefetch, useSWR } from './swr';
import SpecularButton from './SpecularButton';
import MagicBento from './MagicBento';
import MarkingMenu from './MarkingMenu';
import HoldButton from './HoldButton';
import { applyThemeToggle } from './themeReveal';
import { toast, ToastViewport } from './toast';

// Consistent 18x18 stroke icons
function Icon({ name, size = 18 }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  switch (name) {
    case 'upload': return <svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>;
    case 'database': return <svg {...p}><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" /><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" /></svg>;
    case 'globe': return <svg {...p}><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>;
    case 'download': return <svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
    case 'x': return <svg {...p}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
    case 'chevron': return <svg {...p}><polyline points="6 9 12 15 18 9" /></svg>;
    default: return null;
  }
}

const fmtTime = (t) => (t ? String(t).replace('T', ' ').slice(0, 19) : '');
const STATUS_TONE = { COMPLETED: 'ok', COMPLETED_WITH_ERRORS: 'warn', FAILED: 'bad', PROCESSING: 'run', RECEIVED: 'run' };
const STATUS_TEXT = { COMPLETED: 'Completed', COMPLETED_WITH_ERRORS: 'Completed with errors', FAILED: 'Failed', PROCESSING: 'Processing', RECEIVED: 'Received' };

function StatusText({ status }) {
  const tone = STATUS_TONE[status] || '';
  return (
    <span className="status-inline">
      <span className={`status-dot ${tone}`} />
      <span>{STATUS_TEXT[status] || status}</span>
    </span>
  );
}

// Amazon safe triangle geometry helper for hover dropdown menu
function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const area = (x1, y1, x2, y2, x3, y3) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = area(px, py, ax, ay, bx, by);
  const d2 = area(px, py, bx, by, cx, cy);
  const d3 = area(px, py, cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function ExportMenu({ label = 'Export report', xlsxHref, pdfHref, disabled }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const lastPos = useRef({ x: 0, y: 0 });
  const closeTimer = useRef(null);

  const onMouseMove = (e) => {
    lastPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseLeave = (e) => {
    if (!menuRef.current) { setOpen(false); return; }
    const rect = menuRef.current.getBoundingClientRect();
    const { x, y } = lastPos.current;
    const inSafeTriangle = pointInTriangle(
      e.clientX, e.clientY,
      x, y,
      rect.left, rect.bottom,
      rect.right, rect.bottom
    );
    if (inSafeTriangle) {
      closeTimer.current = setTimeout(() => setOpen(false), 260);
    } else {
      setOpen(false);
    }
  };

  const cancelClose = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
  };

  useEffect(() => () => cancelClose(), []);

  return (
    <div
      className="menu-wrap"
      ref={wrapRef}
      onMouseMove={onMouseMove}
      onMouseEnter={() => { cancelClose(); if (!disabled) setOpen(true); }}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        className="btn hit"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <Icon name="download" size={16} />
        <span>{label}</span>
      </button>
      {open && (
        <div className="menu-panel" ref={menuRef} onMouseEnter={cancelClose}>
          <a className="menu-item" href={xlsxHref} onClick={() => setOpen(false)}>
            <span>Excel workbook</span>
            <span className="tnum">.xlsx</span>
          </a>
          <a className="menu-item" href={pdfHref} onClick={() => setOpen(false)}>
            <span>PDF summary</span>
            <span className="tnum">.pdf</span>
          </a>
        </div>
      )}
    </div>
  );
}

// ---------- Dashboard ----------
function Dashboard({ onOpenJob, onGoIngest, onRequestReset, optimisticJobs, theme }) {
  const { data: sum, loading: sumLoading, error: sumErr } = useSWR('/api/monitor/summary', 2000);
  const { data: jobs, loading: jobsLoading, error: jobsErr } = useSWR('/api/jobs', 2000);
  const err = sumErr || jobsErr;

  const mergedJobs = useMemo(() => {
    const server = jobs || [];
    const pending = optimisticJobs.filter((oj) => !server.some((sj) => sj.id === oj.id));
    return [...pending, ...server];
  }, [jobs, optimisticJobs]);

  const bentoItems = useMemo(() => [
    {
      id: 'loaded',
      label: 'Loaded records',
      value: sum ? sum.customer_rows : 0,
      detail: sum ? `${sum.total_records} total records read` : '',
      span: 2,
      loading: sumLoading && !sum,
    },
    {
      id: 'jobs',
      label: 'Ingestion jobs',
      value: sum ? sum.total_jobs : 0,
      detail: sum ? `${sum.completed} completed, ${sum.running} active` : '',
      span: 1,
      loading: sumLoading && !sum,
    },
    {
      id: 'rejected',
      label: 'Rejected rows',
      value: sum ? sum.failed_records : 0,
      detail: sum ? `${sum.duplicate_records} duplicates skipped` : '',
      span: 1,
      loading: sumLoading && !sum,
    },
  ], [sum, sumLoading]);

  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Pipeline activity and loaded records</h1>
          <p className="subline">Live ingestion status, validation outcomes, and PostgreSQL row counts</p>
        </div>
        <div className="actions-row">
          <HoldButton
            variant="red"
            holdDuration={1200}
            holdingLabel="Keep holding"
            completeLabel="Cleared"
            onHoldComplete={onRequestReset}
          >
            Hold to reset
          </HoldButton>
          <SpecularButton
            size="md"
            radius={14}
            tint="#18181b"
            tintOpacity={1}
            textColor="#fafafa"
            lineColor="#ffffff"
            baseColor="#3f3f46"
            intensity={1}
            idleIntensity={0.35}
            shineSize={10}
            shineFade={34}
            thickness={1.2}
            glow={1}
            followMouse
            proximity={250}
            onClick={onGoIngest}
          >
            <Icon name="upload" size={16} />
            <span>Ingest data</span>
          </SpecularButton>
        </div>
      </div>

      {err && <div className="banner">Server connection issue: {err}</div>}

      <MagicBento
        items={bentoItems}
        columns={4}
        rowHeight={122}
        gap={12}
        radius={16}
        enableBorderGlow={true}
        enableSpotlight={true}
        spotlightRadius={300}
        clickEffect={true}
        theme={theme}
      />

      <div className="surface">
        {jobsLoading && mergedJobs.length === 0 ? (
          <div className="blurhash-box">
            <div className="skeleton" style={{ height: 18, width: '40%', marginBottom: 14 }} />
            <div className="skeleton" style={{ height: 38, width: '100%', marginBottom: 10 }} />
            <div className="skeleton" style={{ height: 38, width: '100%' }} />
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Read</th>
                  <th>Loaded</th>
                  <th>Rejected</th>
                  <th>Duplicates</th>
                  <th>Started</th>
                </tr>
              </thead>
              <tbody>
                {mergedJobs.map((j) => (
                  <tr
                    key={j.id}
                    className="clickable"
                    onClick={() => onOpenJob(j.id)}
                    onMouseEnter={() => prefetch(`/api/jobs/${j.id}`)}
                  >
                    <td className="tnum">#{j.id}</td>
                    <td className="ellipsis" title={j.source_name}>{j.source_name}</td>
                    <td>{j.source_type}</td>
                    <td><StatusText status={j.status} /></td>
                    <td className="tnum">{j.total_records}</td>
                    <td className="tnum">{j.loaded_records}</td>
                    <td className="tnum">{j.failed_records}</td>
                    <td className="tnum">{j.duplicate_records}</td>
                    <td className="tnum">{fmtTime(j.started_at)}</td>
                  </tr>
                ))}
                {mergedJobs.length === 0 && (
                  <tr>
                    <td colSpan="9" className="empty-state">
                      No ingestion jobs recorded yet — upload a file or run a source to populate PostgreSQL
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Ingest ----------
function Ingest({ onJobStarted, addUndoToast }) {
  const [files, setFiles] = useState([]);
  const [drag, setDrag] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [sourceMode, setSourceMode] = useState('database');
  const fileInputRef = useRef();

  const [db, setDb] = useState({
    jdbcUrl: 'jdbc:postgresql://localhost:5432/ingestion_db',
    username: 'ingest_user',
    password: '',
    query: 'SELECT customer_id, full_name AS name, email, phone, city, amount, order_date FROM customer_data LIMIT 5',
  });
  const [apiUrl, setApiUrl] = useState(`${window.location.origin}/api/sample/customers`);

  const addFiles = (list) => setFiles((prev) => [...prev, ...Array.from(list)]);

  const removeFileAt = (index) => {
    const removed = files[index];
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
    addUndoToast(`Removed ${removed.name}`, () => {
      setFiles((prev) => {
        const copy = [...prev];
        copy.splice(index, 0, removed);
        return copy;
      });
    });
  };

  const submitFiles = async () => {
    if (files.length === 0) {
      setFeedback({ ok: false, text: 'Select at least one CSV, Excel, JSON, TXT, or PDF file' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    try {
      const out = await apiFetch('/api/upload', { method: 'POST', body: fd });
      setFiles([]);
      setFeedback({ ok: true, text: `Started ${out.length} ingestion job(s)` });
      out.forEach((o, idx) => onJobStarted(o.job_id, o.source, o.type, idx === 0 && out.length === 1));
    } catch (e) {
      setFeedback({ ok: false, text: e.message });
    } finally {
      setSubmitting(false);
    }
  };

  const submitSource = async (path, payload, typeLabel) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const out = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setFeedback({ ok: true, text: `Started ${typeLabel} job #${out.job_id}` });
      onJobStarted(out.job_id, out.source, out.type, true);
    } catch (e) {
      setFeedback({ ok: false, text: e.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Ingest data from files, databases, or APIs</h1>
          <p className="subline">Any format is extracted, cleaned, deduplicated, and stored in PostgreSQL</p>
        </div>
      </div>

      {feedback && <div className={`banner ${feedback.ok ? 'ok' : 'bad'}`}>{feedback.text}</div>}

      <div className="ingest-grid">
        {/* Enlarged main feature: file upload */}
        <div className="surface">
          <div
            className={`dropzone ${drag ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
            onClick={() => fileInputRef.current.click()}
          >
            <div className="dropzone-icon">
              <Icon name="upload" size={22} />
            </div>
            <div className="dropzone-title">Drop CSV, Excel, JSON, TXT, or PDF files</div>
            <div className="dropzone-sub">Click to browse local files — multiple files supported</div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              accept=".csv,.xlsx,.xls,.json,.txt,.pdf"
              onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
            />
          </div>

          {files.length > 0 && (
            <ul className="file-list">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="file-item">
                  <span>{f.name} <span className="tnum" style={{ color: 'var(--text-muted)' }}>({Math.ceil(f.size / 1024)} KB)</span></span>
                  <button type="button" className="btn btn-sm hit" onClick={() => removeFileAt(i)} aria-label={`Remove ${f.name}`}>
                    <Icon name="x" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="actions-row" style={{ marginTop: 18 }}>
            <SpecularButton
              size="lg"
              radius={18}
              tint="#18181b"
              tintOpacity={1}
              textColor="#fafafa"
              lineColor="#ffffff"
              baseColor="#3f3f46"
              intensity={1}
              idleIntensity={0.35}
              shineSize={10}
              shineFade={34}
              thickness={1.2}
              glow={1}
              followMouse
              proximity={250}
              disabled={submitting}
              onClick={submitFiles}
            >
              <Icon name="upload" size={16} />
              <span>{submitting ? 'Uploading...' : 'Upload and ingest'}</span>
            </SpecularButton>
          </div>
        </div>

        {/* Secondary sources: Database & REST API */}
        <div className="surface">
          <div className="source-tabs">
            <button
              type="button"
              className={`btn btn-sm ${sourceMode === 'database' ? 'btn-primary' : ''}`}
              onClick={() => setSourceMode('database')}
            >
              <Icon name="database" size={15} />
              <span>PostgreSQL</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${sourceMode === 'api' ? 'btn-primary' : ''}`}
              onClick={() => setSourceMode('api')}
            >
              <Icon name="globe" size={15} />
              <span>REST API</span>
            </button>
          </div>

          {sourceMode === 'database' ? (
            <form onSubmit={(e) => { e.preventDefault(); submitSource('/api/ingest/database', db, 'Database'); }}>
              <label className="field">
                <span className="field-label">JDBC connection string</span>
                <input className="mono" value={db.jdbcUrl} onChange={(e) => setDb({ ...db, jdbcUrl: e.target.value })} />
              </label>
              <div className="form-row-2">
                <label className="field">
                  <span className="field-label">Username</span>
                  <input value={db.username} autoComplete="username" onChange={(e) => setDb({ ...db, username: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Password or token</span>
                  <input
                    type="password"
                    value={db.password}
                    autoComplete="one-time-code"
                    onChange={(e) => setDb({ ...db, password: e.target.value })}
                  />
                </label>
              </div>
              <label className="field">
                <span className="field-label">Read-only SELECT query</span>
                <textarea rows="3" className="mono" value={db.query} onChange={(e) => setDb({ ...db, query: e.target.value })} />
              </label>
              <button type="submit" className="btn btn-primary hit" disabled={submitting}>
                <span>Run query</span>
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); submitSource('/api/ingest/api', { url: apiUrl }, 'API'); }}>
              <label className="field">
                <span className="field-label">JSON endpoint URL</span>
                <input className="mono" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
              </label>
              <p className="subline" style={{ fontSize: 13, marginBottom: 16 }}>
                Pre-filled with the built-in sample endpoint for offline verification
              </p>
              <button type="submit" className="btn btn-primary hit" disabled={submitting}>
                <span>Fetch endpoint</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Database Viewer ----------
function DataView() {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(50);
  const [q, setQ] = useState('');
  const [jobId, setJobId] = useState('');
  const path = `/api/data?page=${page}&size=${size}&q=${encodeURIComponent(q)}${jobId ? `&jobId=${jobId}` : ''}`;
  const { data: res, loading, error } = useSWR(path, 0);

  const rows = res?.rows || [];
  const total = res?.total || 0;
  const pageSize = res?.size || size;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const dynamicCols = res?.columns || [];
  const jobList = res?.jobs || [];
  const activeJobId = jobId || String(res?.activeJobId || '');

  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Central database records</h1>
          <p className="subline">Cleaned, transformed records stored in PostgreSQL</p>
        </div>
      </div>

      {error && <div className="banner">{error}</div>}

      <div className="surface">
        <div className="table-toolbar">
          <div className="table-toolbar-left">
            <input
              className="search-input"
              placeholder="Search any field, ID, or value"
              value={q}
              onChange={(e) => { setPage(0); setQ(e.target.value); }}
            />
            {jobList.length > 0 && (
              <select
                aria-label="Filter by source job"
                className="select-limit"
                style={{ maxWidth: 240 }}
                value={activeJobId}
                onChange={(e) => { setPage(0); setJobId(e.target.value); }}
              >
                {jobList.map((j) => (
                  <option key={j.id} value={String(j.id)}>
                    #{j.id} {j.source_name} ({j.loaded_records})
                  </option>
                ))}
                <option value="0">All sources</option>
              </select>
            )}
            <select
              aria-label="Records per page"
              className="select-limit"
              value={size}
              onChange={(e) => { setPage(0); setSize(Number(e.target.value)); }}
            >
              <option value={20}>Top 20 records</option>
              <option value={50}>Top 50 records</option>
              <option value={100}>Top 100 records</option>
              <option value={200}>Top 200 records</option>
            </select>
          </div>
          <span className="tnum" style={{ color: 'var(--text-muted)', fontSize: 14 }}>
            Showing {rows.length} of {total} records
          </span>
        </div>

        {loading && rows.length === 0 ? (
          <div className="blurhash-box">
            <div className="skeleton" style={{ height: 22, width: '35%', marginBottom: 14 }} />
            <div className="skeleton" style={{ height: 36, width: '100%', marginBottom: 8 }} />
            <div className="skeleton" style={{ height: 36, width: '100%' }} />
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {dynamicCols.map((c) => <th key={c}>{c}</th>)}
                  <th>Source</th>
                  <th>Job</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx}>
                    {dynamicCols.map((c) => (
                      <td key={c} className="ellipsis tnum" title={String(r[c] ?? '')}>
                        {r[c] != null ? String(r[c]) : '—'}
                      </td>
                    ))}
                    <td>{r._source_type}</td>
                    <td className="tnum">#{r._job_id}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={Math.max(1, dynamicCols.length + 2)} className="empty-state">No records loaded yet</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="actions-row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
          <span className="tnum" style={{ fontSize: 13, color: 'var(--text-muted)' }}>Page {page + 1} of {pages}</span>
          <div className="actions-row">
            <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Swipe-to-dismiss Job Sheet ----------
function JobSheet({ jobId, onClose }) {
  const { data: job, loading } = useSWR(jobId ? `/api/jobs/${jobId}` : null, 1500);
  const { data: logs } = useSWR(jobId ? `/api/jobs/${jobId}/logs` : null, 1500);
  const { data: failed } = useSWR(jobId ? `/api/jobs/${jobId}/failed` : null, 1500);

  const [dragX, setDragX] = useState(0);
  const startX = useRef(null);

  const onPointerDown = (e) => {
    if (e.target.closest('button, a, input, textarea')) return;
    startX.current = e.clientX;
  };
  const onPointerMove = (e) => {
    if (startX.current == null) return;
    const dx = Math.max(0, e.clientX - startX.current);
    setDragX(dx);
  };
  const onPointerUp = () => {
    if (dragX > 110) onClose();
    setDragX(0);
    startX.current = null;
  };

  if (!jobId) return null;
  const running = job && (job.status === 'RECEIVED' || job.status === 'PROCESSING');

  return (
    <div className="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside
        className="sheet"
        style={{ transform: dragX ? `translateX(${dragX}px)` : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="sheet-grab" />
        <div className="hero-head" style={{ marginBottom: 18 }}>
          <div>
            <h2 className="headline tnum" style={{ fontSize: 22 }}>
              Job #{jobId} {job && <StatusText status={job.status} />}
            </h2>
            {job && <p className="subline">{job.source_name}</p>}
          </div>
          <div className="actions-row">
            <ExportMenu
              label="Export"
              disabled={running}
              xlsxHref={`/api/jobs/${jobId}/report?format=xlsx`}
              pdfHref={`/api/jobs/${jobId}/report?format=pdf`}
            />
            <button type="button" className="btn btn-sm hit" onClick={onClose}>
              <Icon name="x" size={16} />
              <span>Close</span>
            </button>
          </div>
        </div>

        <div className="surface-stack">
          {loading && !job ? (
            <div className="blurhash-box">
              <div className="skeleton" style={{ height: 64, width: '100%' }} />
            </div>
          ) : job && (
            <>
              <div className="metrics">
                {[
                  ['Read', job.total_records, ''],
                  ['Loaded', job.loaded_records, 'ok'],
                  ['Rejected', job.failed_records, job.failed_records > 0 ? 'bad' : ''],
                  ['Duplicates', job.duplicate_records, job.duplicate_records > 0 ? 'warn' : ''],
                  ['Defaults filled', job.missing_filled, ''],
                ].map(([l, v, t]) => (
                  <div key={l} className="metric">
                    <div className={`metric-val tnum ${t}`}>{v}</div>
                    <div className="metric-lbl">{l}</div>
                  </div>
                ))}
              </div>
              {job.status === 'FAILED' && <div className="banner bad">Job failed: {job.message}</div>}
            </>
          )}

          <div className="surface">
            <h3 style={{ margin: '0 0 10px', fontSize: 16 }}>Pipeline log</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Stage</th><th>Message</th></tr></thead>
                <tbody>
                  {(logs || []).map((l, i) => (
                    <tr key={i}>
                      <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{fmtTime(l.logged_at)}</td>
                      <td>{l.stage}</td>
                      <td>{l.message}</td>
                    </tr>
                  ))}
                  {(!logs || logs.length === 0) && (
                    <tr><td colSpan="3" className="empty-state">Waiting for log entries</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="surface">
            <h3 style={{ margin: '0 0 10px', fontSize: 16 }}>Rejected records ({(failed || []).length})</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Row</th><th>Reason</th><th>Raw payload</th></tr></thead>
                <tbody>
                  {(failed || []).map((f, i) => (
                    <tr key={i}>
                      <td className="tnum">{f.row_no}</td>
                      <td>{f.error_reason}</td>
                      <td className="mono">{f.raw_data}</td>
                    </tr>
                  ))}
                  {(!failed || failed.length === 0) && (
                    <tr><td colSpan="3" className="empty-state">No rejected records</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

// ---------- Privacy Policy & Terms ----------
function PrivacyView() {
  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Privacy Policy</h1>
          <p className="subline">Aligned with the Digital Personal Data Protection Act, 2023</p>
        </div>
      </div>
      <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Notice and Lawful Purpose</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Personal data contained in uploaded files, database queries, or API responses is processed strictly for validation, cleaning, deduplication, and authorized reporting within this system. Operators must ensure valid consent or a legitimate use basis exists before ingesting any personal data.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Data Minimization and Accuracy</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Only the required customer fields are standardized and stored in the central database. Records that fail format checks are logged with their error reason so operators can correct inaccuracies or remove invalid entries.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Security Safeguards</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Access to the application requires authenticated operator sessions backed by salted password hashing. External database credentials entered for ingestion are used solely to execute the requested read-only query and are not stored.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Storage Limitation and Erasure</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Ingested records are retained only as long as required for operational processing and audit reporting. Operators can erase all stored customer records and job history at any time using the Reset data action on the Dashboard.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Data Principal Rights and Grievance Redressal</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Individuals whose data is processed have the right to request access, correction, completion, updating, or erasure of their personal data, and to raise grievances with the designated Data Protection Officer or system administrator.
          </p>
        </div>
      </div>
    </div>
  );
}

function TermsView() {
  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Terms and Conditions</h1>
          <p className="subline">Operational responsibilities and compliance requirements</p>
        </div>
      </div>
      <div className="surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Authorized Use</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            This platform is restricted to authorized operators. Every operator is responsible for verifying that all uploaded files, external database sources, and API endpoints are accessed with proper legal authority and in compliance with the Digital Personal Data Protection Act, 2023.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Data Fiduciary Obligations</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Operators must process personal data only for the specified purpose, maintain data accuracy, prevent unauthorized sharing or disclosure, and promptly honor valid correction or erasure requests.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Source Restrictions</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Database ingestion is limited to read-only queries. Files exceeding configured size limits or containing unsupported formats are automatically rejected during validation.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Audit and Reporting</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            All ingestion runs, validation outcomes, and error logs are recorded for traceability. Exported Excel and PDF reports reflect the system state at the time of download and must be handled securely.
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------- Login Screen ----------
function LoginScreen({ onSuccess }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const user = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      onSuccess(user);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <h1 className="headline" style={{ fontSize: 22, marginBottom: 20 }}>Sign in</h1>
        {err && <div className="banner" style={{ marginBottom: 14, background: '#f4f4f5' }}>{err}</div>}
        <label className="field">
          <span className="field-label">Username</span>
          <input value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <div style={{ marginTop: 18 }}>
          <SpecularButton
            type="submit"
            size="lg"
            radius={18}
            tint="#18181b"
            tintOpacity={1}
            textColor="#fafafa"
            lineColor="#ffffff"
            baseColor="#3f3f46"
            intensity={1}
            idleIntensity={0.35}
            shineSize={10}
            shineFade={34}
            thickness={1.2}
            glow={1}
            followMouse
            proximity={250}
            disabled={busy}
            style={{ width: '100%' }}
          >
            <span>{busy ? 'Signing in...' : 'Sign in'}</span>
          </SpecularButton>
        </div>
      </form>
    </div>
  );
}

// ---------- App Shell ----------
export default function App() {
  const [user, setUser] = useState(undefined);
  const [tab, setTab] = useState('dashboard');
  const [jobId, setJobId] = useState(null);
  const [optimisticJobs, setOptimisticJobs] = useState([]);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('dis-theme');
    if (saved === 'dark') document.documentElement.classList.add('dark');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const menuTriggerRef = useRef(null);

  useEffect(() => {
    apiFetch('/api/auth/me')
      .then((u) => setUser(u))
      .catch(() => setUser(null));
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const switchTab = useCallback((next) => {
    const apply = () => setTab(next);
    if (document.startViewTransition) document.startViewTransition(apply);
    else apply();
  }, []);

  const openJob = useCallback((id) => {
    window.history.pushState({ jobId: id }, '', `#job-${id}`);
    if (document.startViewTransition) document.startViewTransition(() => setJobId(id));
    else setJobId(id);
  }, []);

  const closeJob = useCallback(() => {
    if (window.location.hash.startsWith('#job-')) window.history.back();
    else setJobId(null);
  }, []);

  // Predictive back support
  useEffect(() => {
    const onPop = () => {
      if (!window.location.hash.startsWith('#job-')) setJobId(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && jobId) {
        closeJob();
        return;
      }
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.key === '1') switchTab('dashboard');
      if (e.key === '2') switchTab('ingest');
      if (e.key === '3') switchTab('data');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [jobId, closeJob, switchTab]);

  const addUndoToast = useCallback((message, onUndo, onCommit) => {
    let undone = false;
    const id = toast.add({
      title: message,
      description: 'You can undo this action before it completes',
      actionProps: {
        children: 'Undo',
        onClick: () => {
          undone = true;
          toast.close(id);
          if (onUndo) onUndo();
        },
      },
    });
    setTimeout(() => {
      toast.close(id);
      if (!undone && onCommit) onCommit();
    }, 4500);
  }, []);

  const requestReset = useCallback(async () => {
    await apiFetch('/api/data', { method: 'DELETE' }).catch(() => {});
    setOptimisticJobs([]);
    toast.add({
      title: 'All ingested data cleared',
      description: 'PostgreSQL tables have been reset',
      duration: 4000,
    });
  }, []);

  const trackJobInToast = useCallback((id, source) => {
    const toastId = toast.add({
      title: `Analyzing ${source}`,
      description: `Job #${id} — extracting and validating records...`,
      actionProps: {
        children: 'Inspect',
        onClick: () => openJob(id),
      },
    });

    const poll = setInterval(async () => {
      try {
        const j = await apiFetch(`/api/jobs/${id}`);
        if (j.status === 'RECEIVED' || j.status === 'PROCESSING') {
          toast.update(toastId, {
            title: `Analyzing ${source}`,
            description: `Job #${id} — ${j.status.toLowerCase()}...`,
          });
          return;
        }
        clearInterval(poll);
        toast.update(toastId, {
          title: j.status === 'FAILED' ? `Analysis failed: ${source}` : `Analysis complete: ${source}`,
          description: j.status === 'FAILED'
            ? (j.message || 'Job failed')
            : `${j.total_records} read · ${j.loaded_records} loaded · ${j.failed_records} rejected · ${j.duplicate_records} duplicates`,
          actionProps: {
            children: 'View report',
            onClick: () => {
              openJob(id);
              toast.close(toastId);
            },
          },
        });
        setTimeout(() => toast.close(toastId), 8000);
      } catch {
        clearInterval(poll);
      }
    }, 800);
  }, [openJob]);

  const handleJobStarted = (id, source, type, shouldOpen = false) => {
    setOptimisticJobs((prev) => [{
      id,
      source_name: source,
      source_type: type,
      status: 'RECEIVED',
      total_records: 0,
      loaded_records: 0,
      failed_records: 0,
      duplicate_records: 0,
      started_at: new Date().toISOString(),
    }, ...prev]);
    trackJobInToast(id, source);
    if (shouldOpen) openJob(id);
  };

  const signOut = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  }, []);

  const menuItems = useMemo(() => [
    { id: 'dashboard', label: 'Dashboard', icon: House },
    { id: 'ingest', label: 'Ingest', icon: Upload },
    { id: 'data', label: 'Database', icon: Database },
    { id: 'theme', label: theme === 'dark' ? 'Light' : 'Dark', icon: theme === 'dark' ? Sun : Moon },
    { id: 'privacy', label: 'Privacy', icon: Shield },
    { id: 'terms', label: 'Terms', icon: FileText },
    { id: 'signout', label: 'Sign out', icon: LogOut },
  ], [theme]);

  const handleMenuSelect = useCallback((item, originEl) => {
    if (item.id === 'dashboard' || item.id === 'ingest' || item.id === 'data' || item.id === 'privacy' || item.id === 'terms') {
      switchTab(item.id);
      if (item.id === 'data') prefetch('/api/data?page=0&size=50&q=');
    } else if (item.id === 'theme') {
      applyThemeToggle(originEl || menuTriggerRef.current, theme, setTheme);
    } else if (item.id === 'signout') {
      signOut();
    }
  }, [switchTab, theme, signOut]);

  if (user === undefined) {
    return (
      <div className="auth-wrap">
        <div className="skeleton" style={{ width: 320, height: 220, borderRadius: 18 }} />
      </div>
    );
  }

  if (!user) {
    return <LoginScreen onSuccess={(u) => { setUser(u); setTab('dashboard'); }} />;
  }

  return (
    <MarkingMenu items={menuItems} onSelect={handleMenuSelect} triggerRef={menuTriggerRef}>
      {({ openMenu, menuOpen, menuId }) => (
        <div className="app">
          <header className="topbar">
            <button type="button" className="brand-btn hit" onClick={() => switchTab('dashboard')}>
              Data Ingestion System
            </button>

            <div className="topbar-actions">
              <ExportMenu
                label="Export"
                xlsxHref="/api/reports/summary?format=xlsx"
                pdfHref="/api/reports/summary?format=pdf"
              />
              <button
                ref={menuTriggerRef}
                type="button"
                className="btn hit"
                data-marking-trigger=""
                aria-controls={menuOpen ? menuId : undefined}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={(e) => openMenu(e.currentTarget)}
              >
                <Menu size={16} strokeWidth={1.75} />
                <span>Menu</span>
              </button>
            </div>
          </header>

          <main className="main">
            {tab === 'dashboard' && (
              <Dashboard
                onOpenJob={openJob}
                onGoIngest={() => switchTab('ingest')}
                onRequestReset={requestReset}
                optimisticJobs={optimisticJobs}
                theme={theme}
              />
            )}
            {tab === 'ingest' && <Ingest onJobStarted={handleJobStarted} addUndoToast={addUndoToast} />}
            {tab === 'data' && <DataView />}
            {tab === 'privacy' && <PrivacyView />}
            {tab === 'terms' && <TermsView />}
          </main>

          <JobSheet jobId={jobId} onClose={closeJob} />
          <ToastViewport />
        </div>
      )}
    </MarkingMenu>
  );
}
