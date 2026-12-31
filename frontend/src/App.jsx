import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Database, House, LogOut, Menu, Moon, Shield, Sun, Upload } from 'lucide-react';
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
const STATUS_TONE = { COMPLETED: 'ok', COMPLETED_WITH_ERRORS: 'warn', FAILED: 'bad', ROLLED_BACK: 'warn', PROCESSING: 'run', RECEIVED: 'run' };
const STATUS_TEXT = { COMPLETED: 'Completed', COMPLETED_WITH_ERRORS: 'Completed with errors', FAILED: 'Failed', ROLLED_BACK: 'Rolled back', PROCESSING: 'Processing', RECEIVED: 'Received' };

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
function Dashboard({ onOpenJob, onGoIngest, onRequestReset, optimisticJobs, theme, isAdmin }) {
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
          {isAdmin && (
            <HoldButton
              variant="red"
              holdDuration={1200}
              holdingLabel="Keep holding"
              completeLabel="Cleared"
              onHoldComplete={onRequestReset}
            >
              Hold to reset
            </HoldButton>
          )}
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
function Ingest({ onJobStarted, addUndoToast, onGoDatabase }) {
  const [files, setFiles] = useState([]);
  const [drag, setDrag] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [sourceMode, setSourceMode] = useState('database');
  const fileInputRef = useRef();

  const [db, setDb] = useState({
    jdbcUrl: 'jdbc:postgresql://localhost:5432/ingestion_db',
    username: 'ingest_user',
    password: '',
    query: 'SELECT id, record_key, payload::text AS data FROM ingested_record LIMIT 10',
  });
  const [apiUrl, setApiUrl] = useState(`${window.location.origin}/api/sample/customers`);

  const addFiles = (list) => {
    const picked = Array.from(list || []);
    if (picked.length === 0) return;
    setFiles((prev) => [...prev, ...picked]);
    setPreview(null);
    setMapping({});
  };

  const removeFileAt = (index) => {
    const removed = files[index];
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
    setPreview(null);
    addUndoToast(`Removed ${removed.name}`, () => {
      setFiles((prev) => {
        const copy = [...prev];
        copy.splice(index, 0, removed);
        return copy;
      });
    });
  };

  const runPreview = async (file) => {
    if (!file) return;
    setPreviewing(true);
    setFeedback(null);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch('/api/preview', { method: 'POST', body: fd });
      setPreview(res);
      const initMap = {};
      (res.headers || []).forEach((h) => { initMap[h] = h; });
      setMapping(initMap);
    } catch (e) {
      setFeedback({ ok: false, text: e.message });
    } finally {
      setPreviewing(false);
    }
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
    if (preview && Object.keys(mapping).length > 0) {
      fd.append('mapping', JSON.stringify(mapping));
    }
    try {
      const out = await apiFetch('/api/upload', { method: 'POST', body: fd });
      setFiles([]);
      setPreview(null);
      setMapping({});
      const dupCount = out.filter((o) => o.duplicateOf).length;
      setFeedback({
        ok: true,
        text: dupCount > 0
          ? `Started ${out.length} job(s) (${dupCount} matched an earlier file upload)`
          : `Started ${out.length} ingestion job(s)`,
      });
      out.forEach((o, idx) => {
        if (o.duplicateOf) {
          toast.add({
            title: `Duplicate file detected: ${o.source}`,
            description: `Matches earlier Job #${o.duplicateOf.id} (${o.duplicateOf.source_name})`,
            duration: 6000,
          });
        }
        onJobStarted(o.job_id, o.source, o.type, idx === 0 && out.length === 1);
      });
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
        <button type="button" className="btn hit" onClick={onGoDatabase}>
          <Database size={16} strokeWidth={1.75} />
          <span>View Database</span>
        </button>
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
              disabled={submitting}
              onClick={submitFiles}
            >
              <Icon name="upload" size={16} />
              <span>{submitting ? 'Uploading...' : 'Upload and ingest'}</span>
            </SpecularButton>
            {files.length === 1 && (
              <button
                type="button"
                className="btn hit"
                disabled={previewing || submitting}
                onClick={() => runPreview(files[0])}
              >
                {previewing ? 'Reading preview...' : 'Preview and map columns'}
              </button>
            )}
          </div>

          {preview && (
            <div style={{ marginTop: 20 }}>
              {preview.duplicateOf && (
                <div className="banner" style={{ marginBottom: 12 }}>
                  Duplicate file detected: matches Job #{preview.duplicateOf.id} ({preview.duplicateOf.source_name})
                </div>
              )}
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>
                Column mapping ({preview.totalRows} rows in {preview.fileName})
              </div>
              <div className="table-wrap" style={{ marginBottom: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Source column</th>
                      <th>Target database field</th>
                      <th>Sample value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(preview.headers || []).map((h) => {
                      const val = mapping[h] ?? h;
                      const skipped = val === '__skip__';
                      return (
                        <tr key={h}>
                          <td className="mono">{h}</td>
                          <td>
                            <div className="actions-row" style={{ gap: 8 }}>
                              <input
                                value={skipped ? '' : val}
                                disabled={skipped}
                                placeholder={skipped ? 'Skipped' : 'Target field name'}
                                style={{ height: 34, padding: '0 10px' }}
                                onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setMapping((m) => ({ ...m, [h]: skipped ? h : '__skip__' }))}
                              >
                                {skipped ? 'Include' : 'Skip'}
                              </button>
                            </div>
                          </td>
                          <td className="ellipsis" style={{ color: 'var(--text-muted)' }}>
                            {preview.rows?.[0]?.[h] || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Sample rows</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {(preview.headers || []).filter((h) => mapping[h] !== '__skip__').map((h) => (
                        <th key={h}>{mapping[h] || h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(preview.rows || []).slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {(preview.headers || []).filter((h) => mapping[h] !== '__skip__').map((h) => (
                          <td key={h} className="ellipsis">{r[h] || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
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
function DataView({ isAdmin }) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(50);
  const [q, setQ] = useState('');
  const [jobId, setJobId] = useState('');
  const [live, setLive] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({});
  const path = `/api/data?page=${page}&size=${size}&q=${encodeURIComponent(q)}${jobId ? `&jobId=${jobId}` : ''}`;
  const { data: res, loading, error, revalidate } = useSWR(path, live ? 2500 : 0);

  const rows = res?.rows || [];
  const total = res?.total || 0;
  const pageSize = res?.size || size;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const dynamicCols = res?.columns || [];
  const jobList = res?.jobs || [];
  const activeJobId = jobId || String(res?.activeJobId || '');

  const startEdit = (r) => {
    setEditingId(r._id);
    const copy = {};
    dynamicCols.forEach((c) => { copy[c] = r[c] != null ? String(r[c]) : ''; });
    setDraft(copy);
  };

  const saveEdit = async (id) => {
    try {
      await apiFetch(`/api/data/records/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      setEditingId(null);
      revalidate();
      toast.add({ title: `Updated record #${id}`, description: 'Saved to PostgreSQL', duration: 2500 });
    } catch (e) {
      toast.add({ title: 'Update failed', description: e.message, duration: 4000 });
    }
  };

  const deleteRow = async (id) => {
    try {
      await apiFetch(`/api/data/records/${id}`, { method: 'DELETE' });
      revalidate();
      toast.add({ title: `Deleted record #${id}`, description: 'Removed from PostgreSQL', duration: 2500 });
    } catch (e) {
      toast.add({ title: 'Delete failed', description: e.message, duration: 4000 });
    }
  };

  const deleteCol = async (colName) => {
    try {
      const targetJob = activeJobId || '0';
      await apiFetch(`/api/data/columns?jobId=${targetJob}&name=${encodeURIComponent(colName)}`, { method: 'DELETE' });
      revalidate();
      toast.add({ title: `Deleted column "${colName}"`, description: 'Updated PostgreSQL records', duration: 2500 });
    } catch (e) {
      toast.add({ title: 'Column delete failed', description: e.message, duration: 4000 });
    }
  };

  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Central database records</h1>
          <p className="subline">Live PostgreSQL table explorer across uploaded files</p>
        </div>
        <button
          type="button"
          className={`btn btn-sm ${live ? 'btn-primary' : ''}`}
          onClick={() => setLive((v) => !v)}
        >
          {live ? 'Live sync on' : 'Live sync paused'}
        </button>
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
            {activeJobId === '0' ? (
              <table>
                <thead>
                  <tr>
                    <th>Fields</th>
                    <th>Source</th>
                    <th>Job</th>
                    {isAdmin && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => {
                    const pairs = Object.entries(r).filter(([k]) => !k.startsWith('_'));
                    return (
                      <tr key={r._id || idx}>
                        <td style={{ maxWidth: 680 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
                            {pairs.map(([k, v]) => (
                              <span key={k} style={{ fontSize: 13 }}>
                                <span style={{ color: 'var(--text-muted)' }}>{k}:</span>{' '}
                                <span className="tnum">{v != null && v !== '' ? String(v) : '—'}</span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>{r._source_type}</td>
                        <td className="tnum">#{r._job_id}</td>
                        {isAdmin && (
                          <td>
                            <button type="button" className="btn btn-sm" onClick={() => deleteRow(r._id)}>Delete</button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={isAdmin ? 4 : 3} className="empty-state">No records loaded yet</td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
            <table>
              <thead>
                <tr>
                  {dynamicCols.map((c) => <th key={c}>{c}</th>)}
                  <th>Source</th>
                  <th>Job</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => {
                  const isEditing = editingId === r._id;
                  return (
                    <tr key={r._id || idx}>
                      {dynamicCols.map((c) => (
                        <td key={c} className="ellipsis tnum" title={String(r[c] ?? '')}>
                          {isEditing ? (
                            <div className="actions-row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                              <input
                                value={draft[c] ?? ''}
                                style={{ height: 32, padding: '0 8px', minWidth: 96 }}
                                onChange={(e) => setDraft((d) => ({ ...d, [c]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ padding: '2px 6px', fontSize: 11 }}
                                title="Clear value"
                                onClick={() => setDraft((d) => { const n = { ...d }; delete n[c]; return n; })}
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            r[c] != null && r[c] !== '' ? String(r[c]) : '—'
                          )}
                        </td>
                      ))}
                      <td>{r._source_type}</td>
                      <td className="tnum">#{r._job_id}</td>
                      {isAdmin && (
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {isEditing ? (
                            <div className="actions-row" style={{ gap: 6 }}>
                              <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEdit(r._id)}>Save</button>
                              <button type="button" className="btn btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                            </div>
                          ) : (
                            <div className="actions-row" style={{ gap: 6 }}>
                              <button type="button" className="btn btn-sm" onClick={() => startEdit(r)}>Edit</button>
                              <button type="button" className="btn btn-sm" onClick={() => deleteRow(r._id)}>Delete</button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={Math.max(1, dynamicCols.length + (isAdmin ? 3 : 2))} className="empty-state">No records loaded yet</td>
                  </tr>
                )}
              </tbody>
            </table>
            )}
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
function JobSheet({ jobId, onClose, isAdmin }) {
  const { data: job, loading, revalidate: reloadJob } = useSWR(jobId ? `/api/jobs/${jobId}` : null, 1500);
  const { data: logs, revalidate: reloadLogs } = useSWR(jobId ? `/api/jobs/${jobId}/logs` : null, 1500);
  const { data: failed, revalidate: reloadFailed } = useSWR(jobId ? `/api/jobs/${jobId}/failed` : null, 1500);

  const [dragX, setDragX] = useState(0);
  const [editingFailed, setEditingFailed] = useState(null);
  const [failedDraft, setFailedDraft] = useState({});
  const [retrying, setRetrying] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const startX = useRef(null);
  const fixRef = useRef(null);

  const openFailedEditor = (f) => {
    try {
      const parsed = JSON.parse(f.raw_data);
      setEditingFailed(f.row_no);
      setFailedDraft(parsed);
      setTimeout(() => fixRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 40);
    } catch {
      toast.add({ title: 'Cannot parse row', description: 'Raw payload is not JSON', duration: 3000 });
    }
  };

  const submitRetry = async () => {
    if (editingFailed == null) return;
    setRetrying(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: [{ rowNo: editingFailed, data: failedDraft }] }),
      });
      if (res.stillFailed && res.stillFailed.length > 0) {
        toast.add({
          title: 'Row still invalid',
          description: res.stillFailed[0].reason,
          duration: 5000,
        });
      } else {
        setEditingFailed(null);
        reloadJob();
        reloadLogs();
        reloadFailed();
        toast.add({
          title: 'Row corrected and loaded',
          description: `${res.loaded} loaded, ${res.duplicates} duplicate(s)`,
          duration: 3500,
        });
      }
    } catch (e) {
      toast.add({ title: 'Retry failed', description: e.message, duration: 4000 });
    } finally {
      setRetrying(false);
    }
  };

  const doRollback = async () => {
    setRollingBack(true);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
      reloadJob();
      reloadLogs();
      toast.add({
        title: `Job #${jobId} rolled back`,
        description: `Removed ${res.removed} record(s) from PostgreSQL`,
        duration: 4000,
      });
    } catch (e) {
      toast.add({ title: 'Rollback failed', description: e.message, duration: 4000 });
    } finally {
      setRollingBack(false);
    }
  };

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
            {isAdmin && job && job.loaded_records > 0 && job.status !== 'ROLLED_BACK' && (
              <HoldButton
                variant="red"
                holdDuration={1000}
                holdingLabel="Keep holding"
                completeLabel="Rolled back"
                disabled={running || rollingBack}
                onHoldComplete={doRollback}
              >
                Hold to rollback
              </HoldButton>
            )}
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
            <div className="actions-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Rejected records ({(failed || []).length})</h3>
              {(failed || []).length > 0 && (
                <a className="btn btn-sm" href={`/api/jobs/${jobId}/failed/csv`}>
                  Download failed CSV
                </a>
              )}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Row</th><th>Reason</th><th>Raw payload</th><th></th></tr></thead>
                <tbody>
                  {(failed || []).map((f, i) => (
                    <tr key={i}>
                      <td className="tnum">{f.row_no}</td>
                      <td>{f.error_reason}</td>
                      <td className="mono">{f.raw_data}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-sm" onClick={() => openFailedEditor(f)}>
                          Fix &amp; retry
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(!failed || failed.length === 0) && (
                    <tr><td colSpan="4" className="empty-state">No rejected records</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {editingFailed != null && (
              <div ref={fixRef} style={{ marginTop: 16, padding: 16, borderRadius: 12, background: 'var(--surface-subtle)' }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>
                  Fix row #{editingFailed} and retry
                </div>
                <div className="form-row-2">
                  {Object.keys(failedDraft).map((k) => (
                    <label key={k} className="field" style={{ marginBottom: 8 }}>
                      <span className="field-label">{k}</span>
                      <input
                        style={{ background: 'var(--surface)' }}
                        value={failedDraft[k] ?? ''}
                        onChange={(e) => setFailedDraft((d) => ({ ...d, [k]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
                <div className="actions-row" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-sm btn-primary" disabled={retrying} onClick={submitRetry}>
                    {retrying ? 'Retrying...' : 'Save & retry row'}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setEditingFailed(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

// ---------- Audit Log (Admin) ----------
function AuditView() {
  const { data: logs, loading, error } = useSWR('/api/audit?limit=100', 3000);
  const rows = logs || [];

  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Audit trail</h1>
          <p className="subline">User logins, uploads, row edits, rollbacks, and resets</p>
        </div>
      </div>

      {error && <div className="banner">{error}</div>}

      <div className="surface">
        {loading && rows.length === 0 ? (
          <div className="blurhash-box">
            <div className="skeleton" style={{ height: 22, width: '35%', marginBottom: 14 }} />
            <div className="skeleton" style={{ height: 36, width: '100%' }} />
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>User</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{fmtTime(r.created_at)}</td>
                    <td>{r.username}</td>
                    <td>{r.role}</td>
                    <td className="tnum">{r.action}</td>
                    <td className="mono">{r.target || '—'}</td>
                    <td>{r.details || '—'}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan="6" className="empty-state">No audit events recorded yet</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Legal (Privacy Policy & Terms) ----------
function LegalView() {
  return (
    <div className="surface-stack">
      <div className="hero-head">
        <div>
          <h1 className="headline">Privacy Policy and Terms</h1>
          <p className="subline">Designed with the Digital Personal Data Protection Act, 2023 principles in mind</p>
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
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Data Handling and Accuracy</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Validated fields from uploaded sources are standardized and stored in the central PostgreSQL database. Records that fail format checks are logged with their error reason so operators can audit inaccuracies, correct them, or remove invalid entries.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Security Safeguards and Audit</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Access requires authenticated operator sessions backed by salted password hashing and role-based permissions. External database credentials entered for ingestion are used solely to execute the requested read-only query and are not stored. User actions are recorded in the audit log.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Retention, Rollback, and Erasure</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Ingested records are retained only as long as required for operational processing and reporting. Administrators can roll back individual upload batches or erase all stored records and job history at any time.
          </p>
        </div>
        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Authorized Use and Fiduciary Obligations</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            Operators must verify legal authority before ingesting external files, databases, or APIs, prevent unauthorized disclosure, and handle exported Excel and PDF reports securely.
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------- Login Screen ----------
function LoginScreen({ onSuccess }) {
  const [roleTab, setRoleTab] = useState('ADMIN');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const selectRole = (role) => {
    setRoleTab(role);
    setUsername(role === 'ADMIN' ? 'admin' : 'student');
    setPassword('');
    setErr('');
  };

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
        <h1 className="headline" style={{ fontSize: 22, marginBottom: 16 }}>Sign in</h1>
        <div className="source-tabs" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`btn btn-sm ${roleTab === 'ADMIN' ? 'btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => selectRole('ADMIN')}
          >
            Admin
          </button>
          <button
            type="button"
            className={`btn btn-sm ${roleTab === 'STUDENT' ? 'btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => selectRole('STUDENT')}
          >
            Student
          </button>
        </div>
        {err && <div className="banner" style={{ marginBottom: 14 }}>{err}</div>}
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

  const isAdmin = String(user?.role || '').toUpperCase() === 'ADMIN';

  const menuItems = useMemo(() => [
    { id: 'dashboard', label: 'Dashboard', icon: House },
    { id: 'ingest', label: 'Ingest', icon: Upload },
    { id: 'data', label: 'Database', icon: Database },
    ...(isAdmin ? [{ id: 'audit', label: 'Audit', icon: ClipboardList }] : []),
    { id: 'legal', label: 'Legal', icon: Shield },
    { id: 'signout', label: 'Sign out', icon: LogOut },
  ], [isAdmin]);

  const handleMenuSelect = useCallback((item) => {
    if (['dashboard', 'ingest', 'data', 'audit', 'legal'].includes(item.id)) {
      switchTab(item.id);
      if (item.id === 'data') prefetch('/api/data?page=0&size=50&q=');
      if (item.id === 'audit') prefetch('/api/audit?limit=100');
    } else if (item.id === 'signout') {
      signOut();
    }
  }, [switchTab, signOut]);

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
                type="button"
                className="btn hit"
                style={{ padding: '10px 12px' }}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={(e) => applyThemeToggle(e.currentTarget, theme, setTheme)}
              >
                {theme === 'dark' ? <Sun size={16} strokeWidth={1.75} /> : <Moon size={16} strokeWidth={1.75} />}
              </button>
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
                isAdmin={isAdmin}
              />
            )}
            {tab === 'ingest' && (
              <Ingest
                onJobStarted={handleJobStarted}
                addUndoToast={addUndoToast}
                onGoDatabase={() => { switchTab('data'); prefetch('/api/data?page=0&size=50&q='); }}
              />
            )}
            {tab === 'data' && <DataView isAdmin={isAdmin} />}
            {tab === 'audit' && isAdmin && <AuditView />}
            {tab === 'legal' && <LegalView />}
          </main>

          <JobSheet jobId={jobId} onClose={closeJob} isAdmin={isAdmin} />
          <ToastViewport />
        </div>
      )}
    </MarkingMenu>
  );
}
